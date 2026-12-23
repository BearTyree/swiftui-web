import type { GlassLayer } from "./glass.js";
import type { GlassField } from "./optics.js";
import type { GlassInk } from "./material.js";
import { refractShader, blurShader, finishShader } from "./glass-shaders.js";

const vertexShader = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

/** One detached surface per document. Keep the public canvases 2D so an
 * unavailable or lost GPU can fall back without replacing the host node. */
export function createGlassGPU(doc: Document) {
  const canvas = doc.createElement("canvas");
  canvas.width = canvas.height = 1;
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", {
      antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true,
    });
    if (gl) return renderer(canvas, gl);
  } catch {
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return undefined;
}

function renderer(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
  function shader(type: number, code: string) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, code);
    gl.compileShader(s);
    return s;
  }
  const vertex = shader(gl.VERTEX_SHADER, vertexShader);
  function pass(code: string) {
    const program = gl.createProgram()!;
    const fragment = shader(gl.FRAGMENT_SHADER, code);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Glass shader link failed");
    const location = (key: string) => gl.getUniformLocation(program, key);
    gl.useProgram(program);
    // Unused uniforms have null locations, ignored by WebGL.
    gl.uniform1i(location("lens"), 0);
    gl.uniform1i(location("image0"), 1);
    gl.uniform1i(location("image1"), 2);
    gl.uniform1i(location("source"), 3);
    return {
      program, size: location("size"), taps: location("taps[0]"),
      stepCSS: location("stepCSS"), bounds1: location("bounds1"),
      mapping0: location("mapping0"), mapping1: location("mapping1"),
      clarity: location("clarity"), ink: location("ink"), brightness: location("brightness"),
    };
  }
  const refract = pass(refractShader), blur = pass(blurShader), finish = pass(finishShader);
  gl.deleteShader(vertex);
  gl.disable(gl.DITHER);
  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const target = gl.TEXTURE_2D;
  // A filtered sample at the weighted center of two adjacent texels gives
  // both taps in one fetch. 9 pairs per side cover a 3 pt sigma at 2×.
  const taps = new Float32Array(20);
  function setTaps(weights: Float64Array) {
    taps[0] = weights[0]! / 256;
    for (let i = 1; i < 10; i++) {
      const first = i * 2 - 1;
      const second = weights[first + 1] ?? 0;
      const total = (weights[first] ?? 0) + second;
      taps[2*i] = total / 256;
      taps[2*i+1] = total ? first + second / total : 0;
    }
  }
  const photos = new Map<Uint8ClampedArray, WebGLTexture>();
  const lenses = new Map<GlassField, WebGLTexture>();
  let allocated = false, disposed = false;

  function texture(linear: boolean) {
    const tex = gl.createTexture()!;
    gl.bindTexture(target, tex);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  // Bounded LRU caches. Decoded pixel identity changes on an image reload,
  // even if multiple lenses share one image and its URL stays the same.
  function bind<K>(cache: Map<K, WebGLTexture>, key: K, capacity: number, unit: number) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    let tex = cache.get(key);
    if (tex) {
      cache.delete(key);
      cache.set(key, tex);
      gl.bindTexture(target, tex);
      return true;
    }
    if (cache.size >= capacity) {
      const oldest = cache.keys().next().value!;
      gl.deleteTexture(cache.get(oldest)!);
      cache.delete(oldest);
    }
    tex = texture(unit !== 0);
    cache.set(key, tex);
    return false;
  }

  function photo(layer: GlassLayer, unit: number, mapping: WebGLUniformLocation | null) {
    const { width, height, data, x, y, scaleX, scaleY } = layer;
    if (!bind(photos, data, 3, unit)) {
      gl.texImage2D(target, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      if (gl.getError() !== gl.NO_ERROR) throw new Error("Glass photo unavailable");
    }
    gl.uniform4f(mapping, x, y, scaleX / width, scaleY / height);
  }

  function lens(field: GlassField) {
    if (bind(lenses, field, 12, 0)) return;
    // Bound retained field RAM as well as texture count for large panels.
    let pixels = 0;
    for (const f of lenses.keys()) pixels += f.width * f.height;
    while (pixels > 1_048_576 && lenses.size > 1) {
      const oldest = lenses.keys().next().value!;
      pixels -= oldest.width * oldest.height;
      gl.deleteTexture(lenses.get(oldest)!);
      lenses.delete(oldest);
    }
    const { width, height, offsets, highlights, reflections } = field;
    const packed = new Float32Array(width * height * 4);
    for (let i = 0; i < highlights.length; i++) {
      packed[4*i] = offsets[2*i]!;
      packed[4*i+1] = offsets[2*i+1]!;
      packed[4*i+2] = highlights[i]!;
      packed[4*i+3] = reflections?.[i] ?? 0;
    }
    gl.texImage2D(target, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, packed);
    if (gl.getError() !== gl.NO_ERROR) throw new Error("Glass field unavailable");
  }

  const intermediate = () => ({ buffer: gl.createFramebuffer()!, color: texture(true) });
  const targets = [intermediate(), intermediate()] as const;
  const [rays, horizontal] = targets;
  function resize(width: number, height: number) {
    let w = Math.max(width, canvas.width), h = Math.max(height, canvas.height);
    // A very wide lens followed by a very tall one should not allocate
    // an intermediate surface the size of their entire bounding rectangle.
    if (w * h > 1_048_576) { w = width; h = height; }
    canvas.width = w;
    canvas.height = h;
    for (const { buffer, color } of targets) {
      gl.bindTexture(target, color);
      gl.texImage2D(target, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, target, color, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error("Glass framebuffer unavailable");
    }
    allocated = true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const cache of [photos, lenses]) {
      for (const tex of cache.values()) gl.deleteTexture(tex);
      cache.clear();
    }
    for (const { buffer, color } of targets) {
      gl.deleteFramebuffer(buffer);
      gl.deleteTexture(color);
    }
    for (const p of [refract, blur, finish]) gl.deleteProgram(p.program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  function draw(ctx: CanvasRenderingContext2D, field: GlassField, layers: readonly GlassLayer[],
    box: DOMRect, weights: Float64Array, clarity: number, ink: GlassInk | undefined, brightness: number) {
    const { width, height } = field;
    if (disposed || gl.isContextLost() || weights.length > taps.length - 1 ||
        width > limit || height > limit || !layers.length || layers.length > 2 ||
        layers.some(l => l.width > limit || l.height > limit)) return false;
    try {
      if (!allocated || width > canvas.width || height > canvas.height) resize(width, height);
      gl.viewport(0, 0, width, height);
      const a = layers[0]!, b = layers[1] ?? a;
      gl.bindFramebuffer(gl.FRAMEBUFFER, rays.buffer);
      gl.useProgram(refract.program);
      lens(field);
      photo(a, 1, refract.mapping0);
      photo(b, 2, refract.mapping1);
      gl.uniform4f(refract.bounds1, b.left, b.top, b.right, b.bottom);
      gl.uniform2f(refract.stepCSS, box.width / width, box.height / height);
      gl.uniform2f(refract.size, width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      setTaps(weights);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, horizontal.buffer);
      gl.bindTexture(target, rays.color);
      gl.useProgram(blur.program);
      gl.uniform2f(blur.size, width, height);
      gl.uniform2fv(blur.taps, taps);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(target, horizontal.color);
      gl.useProgram(finish.program);
      gl.uniform2f(finish.size, width, height);
      gl.uniform2fv(finish.taps, taps);
      gl.uniform1f(finish.clarity, clarity);
      gl.uniform1f(finish.brightness, brightness);
      gl.uniform1i(finish.ink, ink === "white" ? 1 : ink === "black" ? 2 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Copy the bottom-left viewport directly, without a pixel readback.
      ctx.save();
      try {
        ctx.resetTransform();
        ctx.globalCompositeOperation = "copy";
        ctx.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height);
      } finally {
        ctx.restore();
      }
      return !gl.isContextLost();
    } catch {
      dispose();
      return false;
    }
  }
  return { draw, dispose };
}
