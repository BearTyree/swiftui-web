// Split computed background layers or gradient arguments without splitting
// the commas in rgb() and rgba() colors.
function parts(css: string) {
  const result: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "(") depth++;
    if (css[i] === ")") depth--;
    if (!depth && css[i] === ",") {
      result.push(css.slice(start,i).trim());
      start = i + 1;
    }
  }
  result.push(css.slice(start).trim());
  return result;
}

function distance(value: string, length: number) {
  if (value.endsWith("%")) return parseFloat(value) * length / 100;
  if (value.endsWith("px") || value === "0") return parseFloat(value);
  return NaN;
}

function linear(direction: string, w: number, h: number) {
  let dx = 0, dy = 1;
  if (direction.endsWith("deg")) {
    const radians = parseFloat(direction) * Math.PI / 180;
    dx = Math.sin(radians);
    dy = -Math.cos(radians);
  } else if (direction) {
    if (!/^to (?:left|right|top|bottom)(?: (?:left|right|top|bottom))?$/.test(direction)) return;
    // Corner directions are perpendicular to the other diagonal.
    const x = direction.includes("left") ? -h : direction.includes("right") ? h : 0;
    const y = direction.includes("top") ? -w : direction.includes("bottom") ? w : 0;
    dx = x / Math.hypot(x,y);
    dy = y / Math.hypot(x,y);
  }
  const length = Math.abs(dx) * w + Math.abs(dy) * h;
  const x = (w - dx * length) / 2, y = (h - dy * length) / 2;
  return { length, reach:length, scale:1,
    create: (ctx:CanvasRenderingContext2D, a:number, b:number) =>
      ctx.createLinearGradient(x + dx*a,y + dy*a,x + dx*b,y + dy*b) };
}

function centered(shape: string, w: number, h: number, conic: boolean) {
  const [size = "", position = "50% 50%"] = shape.split(/\bat /);
  const [px = "", py = ""] = position.split(" ");
  const x = distance(px,w), y = distance(py,h);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (conic) {
    if (size && !/^from \S+deg$/.test(size.trim())) return;
    // CSS starts at twelve o'clock, canvas at three.
    const from = size ? parseFloat(size.slice(5)) : 0;
    if (!Number.isFinite(from)) return;
    return { length:360, reach:360, scale:1, create: (ctx:CanvasRenderingContext2D) =>
      ctx.createConicGradient((from - 90) * Math.PI / 180,x,y) };
  }
  const farX = Math.max(Math.abs(x),Math.abs(w-x)), farY = Math.max(Math.abs(y),Math.abs(h-y));
  const extent = size.replace(/^(circle|ellipse)\b/,"").trim();
  let rx: number, ry: number;
  if (!extent || /^(closest|farthest)-(corner|side)$/.test(extent)) {
    const near = extent.startsWith("closest");
    const side = extent.endsWith("side");
    const dx = near ? Math.min(Math.abs(x),Math.abs(w-x)) : farX;
    const dy = near ? Math.min(Math.abs(y),Math.abs(h-y)) : farY;
    if (size.startsWith("circle")) {
      rx = ry = side ? (near ? Math.min(dx,dy) : Math.max(dx,dy)) : Math.hypot(dx,dy);
    } else {
      rx = dx * (side ? 1 : Math.SQRT2);
      ry = dy * (side ? 1 : Math.SQRT2);
    }
  } else {
    const [a = "", b] = extent.split(" ");
    rx = distance(a,w);
    ry = b ? distance(b,h) : rx;
  }
  if (!(rx > 0 && ry > 0)) return;
  const scale = ry / rx;
  return { length:rx, reach:Math.hypot(farX,farY/scale), scale,
    create: (ctx:CanvasRenderingContext2D, a:number, b:number) =>
      ctx.createRadialGradient(x,y/scale,a,x,y/scale,b) };
}

function paintLayer(ctx: CanvasRenderingContext2D, css: string, w: number, h: number) {
  const match = /^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/.exec(css);
  if (!match) return false;
  const args = parts(match[3]!);
  const direction = /^[a-z-]+\(/.test(args[0]!) ? "" : args.shift()!;
  const conic = match[2] === "conic";
  const axis = match[2] === "linear" ? linear(direction,w,h) : centered(direction,w,h,conic);
  if (!axis || args.length < 2) return false;
  // Computed CSS expands double-position color stops into two entries.
  // Clamp decreasing stops, then space each run of unplaced stops evenly.
  const stops: {color:string, at:number}[] = [];
  let prev = 0;
  for (let i = 0; i < args.length; i++) {
    const stop = /^([a-z-]+\([^()]*\))(?: (\S+))?$/.exec(args[i]!);
    if (!stop) return false;
    const at = !stop[2] ? (i === args.length-1 ? axis.length : 0) :
      conic && stop[2].endsWith("deg") ? parseFloat(stop[2]) : distance(stop[2],axis.length);
    if (!Number.isFinite(at)) return false;
    stops.push({color:stop[1]!, at});
    if (!i || (!stop[2] && i < args.length-1)) continue;
    const start = stops[prev]!.at;
    const span = Math.max(0,at-start);
    for (let j = prev + 1; j <= i; j++) stops[j]!.at = start + span * (j-prev)/(i-prev);
    prev = i;
  }
  // CSS interpolates premultiplied colors. Canvas interpolates straight
  // channels, so a transparent stop should take its neighbors' hues.
  for (let i = stops.length - 1; i >= 0; i--) {
    const {color, at} = stops[i]!;
    if (!/^rgba\(.*, 0\)$/.test(color)) continue;
    const hues = [stops[i-1],stops[i+1]].flatMap(neighbor => {
      const rgb = neighbor?.color.match(/^rgba?\((\d+, \d+, \d+)/);
      return rgb ? [{at,color:`rgba(${rgb[1]}, 0)`}] : [];
    });
    if (hues.length) stops.splice(i,1,...hues);
  }
  const first = stops[0]!.at, last = stops[stops.length-1]!.at, period = last-first;
  let a = Math.min(first,0), b = Math.max(last,axis.length), count = 1;
  if (match[1]) {
    if (!period) return false;
    a = first - Math.ceil(first/period) * period;
    count = Math.ceil((axis.reach-a)/period);
    if (count * stops.length > 4096) return false;
    b = a + count * period;
  }
  if (match[2] === "radial" && a < 0) return false;
  // Canvas always paints a full turn. Let CSS handle clipped revolutions.
  if (conic && (a !== 0 || b !== 360 || !ctx.createConicGradient)) return false;
  ctx.scale(1,axis.scale);
  const gradient = axis.create(ctx,a,b);
  for (let i = 0; i < count; i++) {
    const shift = match[1] ? a-first + i*period : 0;
    for (const stop of stops) {
      gradient.addColorStop(Math.max(0,Math.min(1,(stop.at+shift-a)/(b-a))),stop.color);
    }
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,w,h/axis.scale);
  return true;
}

/** Paint computed, element-sized gradient layers in CSS stacking order.
 * Discard the tile if any layer needs browser-only compositing. */
export function paintGradient(ctx: CanvasRenderingContext2D, css: string, width: number, height: number): boolean {
  for (const layer of parts(css).reverse()) {
    ctx.save();
    try {
      if (!paintLayer(ctx,layer,width,height)) return false;
    } catch { return false; }
    finally { ctx.restore(); }
  }
  return true;
}
