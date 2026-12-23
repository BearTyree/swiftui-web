interface Contour {
  path: string;
  width: number;
  height: number;
  maps: { width: number; height: number; offsets: Float32Array }[];
}

const contours = new WeakMap<HTMLElement, Contour>();

/** Stable identity for consumers caching a projection of this geometry. */
export function unionContour(host: HTMLElement): object | undefined {
  return contours.get(host);
}

/** The container supplies its clip in local CSS pixels. */
export function setUnionContour(host: HTMLElement, path: string, width: number, height: number): void {
  if (!path || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    contours.delete(host);
    return;
  }
  const old = contours.get(host);
  if (old?.path === path && old.width === width && old.height === height) return;
  contours.set(host, { path, width, height, maps: [] });
}

// Sweep the distance from the exposed boundary into the glass. With unit
// pixels the upwind equation is (d-a)^2 + (d-b)^2 = 1, using just the nearer
// neighbor when the other is already at least one pixel farther away.
function distances(alpha: Uint8ClampedArray, w: number, h: number, bevel: number) {
  const stride = w + 2;
  const field = new Float32Array(stride * (h + 2)).fill(-.5);
  let covered = false;
  for (let y = 1, p = 3; y <= h; y++) {
    for (let i = y * stride + 1, end = i + w; i < end; i++, p += 4) {
      const a = alpha[p]!;
      if (a >= 128) covered = true;
      // Preserve fractional edge coverage. A fully transparent pixel just
      // outside a flush edge has its center half a pixel outside the lens.
      field[i] = a === 255 ? bevel + 2 : a / 255 - .5;
    }
  }
  if (!covered) return;
  function sweep(dx: number, dy: number) {
    const start = dx > 0 ? 1 : w;
    for (let y = dy > 0 ? 1 : h; y >= 1 && y <= h; y += dy) {
      for (let i = y * stride + start, n = 0; n < w; n++, i += dx) {
        const d = field[i]!;
        if (d < .5) continue;
        const a = field[i - dx]!, b = field[i - dy * stride]!;
        if (a >= d && b >= d) continue;
        const diff = a - b;
        const next = Math.abs(diff) >= 1 ? Math.min(a, b) + 1 : (a + b + Math.sqrt(2 - diff * diff)) / 2;
        if (next < d) field[i] = next;
      }
    }
  }
  sweep(1, 1);
  sweep(-1, 1);
  sweep(-1, -1);
  sweep(1, -1);
  return field;
}

// A live join can change its path every frame. Reuse the readback surface
// within each document without retaining any view or its projected image.
const scratch = new WeakMap<Document, HTMLCanvasElement>();

function raster(host: HTMLElement, contour: Contour, w: number, h: number) {
  const doc = host.ownerDocument;
  const Path = doc.defaultView?.Path2D;
  const sx = w / contour.width, sy = h / contour.height;
  if (!Path || !Number.isFinite(sx) || !Number.isFinite(sy)) return;
  let canvas = scratch.get(doc);
  if (!canvas) {
    canvas = doc.createElement("canvas");
    scratch.set(doc,canvas);
  }
  // Alternating between tall and wide surfaces must not allocate the
  // product of the two longest edges.
  if (Math.max(canvas.width,w) * Math.max(canvas.height,h) > 512_000) {
    canvas.width = 0;
    canvas.height = h;
  }
  if (canvas.width < w) canvas.width = w;
  if (canvas.height < h) canvas.height = h;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  context.resetTransform();
  context.clearRect(0,0,w,h);
  context.scale(sx, sy);
  // A single nonzero fill removes all of the internal body/bridge seams.
  context.fill(new Path(contour.path), "nonzero");
  const pixels = context.getImageData(0, 0, w, h);

  const short = Math.min(contour.width, contour.height);
  const scale = Math.min(w, h) / short;
  // Match the clear SwiftUI profile in glassField, including its panel caps.
  const bevel = Math.min(19.47, short * .3504) * scale;
  const amplitude = Math.min(short, 64) * .62456 * scale;
  const field = distances(pixels.data, w, h, bevel);
  if (!field) return;
  const offsets = new Float32Array(w * h * 2);
  const stride = w + 2;
  for (let y = 1, p = 0; y <= h; y++) {
    for (let i = y * stride + 1, end = i + w; i < end; i++, p += 2) {
      const d = field[i]!;
      if (d <= 0 || d >= bevel) continue;
      // Sobel gradient suppresses stair steps while following concave rims.
      const diagonal = field[i + stride + 1]! - field[i - stride - 1]!;
      const other = field[i - stride + 1]! - field[i + stride - 1]!;
      const nx = 2 * (field[i + 1]! - field[i - 1]!) + diagonal + other;
      const ny = 2 * (field[i + stride]! - field[i - stride]!) + diagonal - other;
      const length = Math.sqrt(nx * nx + ny * ny);
      if (!length) continue;
      const amount = amplitude * (1 - (d / bevel) ** .58854) ** 1.75033 / length;
      offsets[p] = nx * amount;
      offsets[p + 1] = ny * amount;
    }
  }
  return offsets;
}

/** Interleaved backdrop sampling deltas, in pixels of the requested raster. */
export function unionOffsets(host: HTMLElement, width: number, height: number): Float32Array | undefined {
  const contour = contours.get(host);
  if (!contour || !Number.isInteger(width) || !Number.isInteger(height) ||
      width <= 0 || height <= 0 || width * height > 512_000 || Math.max(width, height) > 8192) return;
  const cached = contour.maps.find(map => map.width === width && map.height === height);
  if (cached) return cached.offsets;
  try {
    const offsets = raster(host, contour, width, height);
    if (!offsets) return;
    // Only retain the artwork and SVG displacement resolutions.
    contour.maps.unshift({ width, height, offsets });
    if (contour.maps.length > 2) contour.maps.pop();
    return offsets;
  } catch {
    // Canvas readback can be unavailable under browser privacy settings.
    return;
  }
}
