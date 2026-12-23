/** A clear SwiftUI capsule measured in sRGB. See GlassMaterialReference.swift.
 * The two appearances produced the same swatches in ImageRenderer. */
export type GlassInk = "black" | "white";

/** The smooth interior and the extremely thin specular rim have different
 * responses. This transform does not depend on refraction displacement. */
function channel(value: number, y: number, light: number) {
  const base = 31.77 + 0.95562 * y + 1.0637 * (value - y);
  if (!light) return base;
  return base + Math.min(255 - base, 52 + 0.27 * base) * light;
}

/** Select foreground ink from the actual lens contents. Hysteresis keeps
 * adjacent samples near the crossover from alternating during slow drags. */
export function glassInk(data: Uint8ClampedArray, width: number, height: number, previous?: GlassInk, brightness = 1): GlassInk {
  let sum = 0, count = 0;
  for (let y = height >> 2; y < height * .75; y += 4) {
    for (let x = width >> 4; x < width * .94; x += 4) {
      const p = (y * width + x) * 4;
      if (!data[p + 3]) continue;
      sum += .2126 * data[p]! + .7152 * data[p + 1]! + .0722 * data[p + 2]!;
      count++;
    }
  }
  const crossover = previous === "black" ? 87 : previous === "white" ? 101 : 94;
  return count && sum * brightness > count * crossover ? "black" : "white";
}

// Fit to 60 background/control patch pairs in three scenes. Work in
// encoded sRGB. Transmission and color separation are independent, so a
// blue sky keeps its hue while overcast gray loses some brightness.
// Equivalent to 33 + .60 * y + 1.08 * (value - y).
export function darkControlChannel(value: number, y: number) {
  return Math.max(0, Math.min(255, 33 + 1.08 * value - .48 * y));
}

// The glint sits above the transmitted image and the contrast adjustment.
function reflected(c: number, light: number) {
  return c + (70 + .64 * c) * light;
}

/** Finish the scattered image. Apply a host's scrim once, before contrast
 * and reflection. Keep this transform in sync with glass-shaders.ts. */
export function finishClearGlass(data: Uint8ClampedArray, lights: Float32Array, ink?: GlassInk, brightness = 1) {
  for (let i = 0, p = 0; p < data.length; i++, p += 4) {
    if (!data[p + 3]) continue;
    const r = data[p]! * brightness, g = data[p + 1]! * brightness, b = data[p + 2]! * brightness;
    const y = .2126 * r + .7152 * g + .0722 * b;
    const light = lights[i]!;
    if (ink === "white") {
      const red = darkControlChannel(r, y);
      const green = darkControlChannel(g, y);
      const blue = darkControlChannel(b, y);
      // A per-pixel shoulder for white text on bright regions. The small
      // peak contribution compensates for saturated colors where RMS alone
      // underestimates relative luminance. Never retint the entire control.
      const rms = Math.sqrt(.2126 * red * red + .7152 * green * green + .0722 * blue * blue);
      const level = rms + .08 * (Math.max(red, green, blue) - rms);
      const excess = level - 102;
      const gain = excess > 0 ? (102 + 16 * excess / (16 + excess)) / level : 1;
      data[p] = reflected(red * gain, light);
      data[p + 1] = reflected(green * gain, light);
      data[p + 2] = reflected(blue * gain, light);
      continue;
    }
    // Monotonic shadow lift beneath black ink. The unlabeled SwiftUI
    // reference uses the original measured transformation without a lift.
    const tone = 31.77 + .95562 * y;
    let bias = 0;
    if (ink === "black" && tone < 170) {
      const t = (tone - 31.77) / (170 - 31.77);
      bias = 124 + 46 * t * t * t - tone;
    }
    data[p] = channel(r, y, light) + bias;
    data[p + 1] = channel(g, y, light) + bias;
    data[p + 2] = channel(b, y, light) + bias;
  }
}
