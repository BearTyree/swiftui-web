// Standard deviation in points. The bare material uses a SwiftUI gray
// step probe. The control estimate comes from texture attenuation over
// branches and rock edges in the Hurricane Ridge and Zion references.
// Both scatter the image before adding the thin rim.
const bareSigma = 1.18, controlSigma = 3;

// Quantize symmetric weights to sum to 256. Each RGB byte then needs only
// 16 bits of accumulator space. A JS number holds all three lanes exactly.
export function scatterKernel(scale: number, control = false) {
  const s = (control ? controlSigma : bareSigma) * scale;
  const radius = Math.max(5, Math.min(64, Math.round(3 * s)));
  const weights = new Float64Array(radius + 1);
  let total = 1;
  for (let i = 1; i <= radius; i++) {
    weights[i] = Math.exp(-0.5 * (i / s) ** 2);
    total += 2 * weights[i]!;
  }
  // Round cumulative mass so truncation cannot skew the center weight.
  let previous = 0, mass = 0;
  for (let i = radius; i > 0; i--) {
    mass += weights[i]! * 256 / total;
    weights[i] = Math.round(mass) - previous;
    previous = Math.round(mass);
  }
  weights[0] = 256 - 2 * previous;
  return weights;
}

/** Returns an in-place, separable RGB filter for one fixed-size lens.
 * Width and height are physical pixels. Scale is pixels per CSS px.
 * The source is unpremultiplied RGBA and coverage stays unchanged. */
export function glassScatter(width: number, height: number, scale: number, control = false) {
  if (![width, height].every(Number.isSafeInteger) || width <= 0 || height <= 0 ||
      !Number.isFinite(scale) || scale <= 0) throw new RangeError("Invalid glass raster");
  const weights = scatterKernel(scale, control);
  const r = weights.length - 1;
  const a = weights[0]!, b = weights[1]!, c = weights[2]!, d = weights[3]!, e = weights[4]!, f = weights[5]!;
  const row = new Float64Array(width + 2 * r);
  const tmp = new Float64Array(width * (height + 2 * r));
  let mass: Float64Array | undefined;

  // The common 1–1.5x cases fit the first five pairs of symmetric taps.
  function sample(line: Float64Array, i: number, step: number) {
    let sum = a * line[i]!
      + b * (line[i - step]! + line[i + step]!)
      + c * (line[i - 2 * step]! + line[i + 2 * step]!)
      + d * (line[i - 3 * step]! + line[i + 3 * step]!)
      + e * (line[i - 4 * step]! + line[i + 4 * step]!)
      + f * (line[i - 5 * step]! + line[i + 5 * step]!);
    for (let k = 6; k <= r; k++) sum += weights[k]! * (line[i - step * k]! + line[i + step * k]!);
    return sum;
  }

  function extendRow() {
    row.fill(row[r]!, 0, r);
    row.fill(row[width + r - 1]!, width + r);
  }
  function extendColumns() {
    for (let y = 0; y < r; y++) {
      tmp.copyWithin(y * width, r * width, (r + 1) * width);
      tmp.copyWithin((height + r + y) * width, (height + r - 1) * width, (height + r) * width);
    }
  }

  // Normalize each channel by the blurred alpha. At an image gap, fully
  // transparent pixels may contain stale RGB from a prior frame.
  function scatterMasked(data: Uint8ClampedArray) {
    mass ??= new Float64Array(width * height);
    for (let channel = 3; channel >= 0; channel--) {
      for (let y = 0; y < height; y++) {
        for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
          row[x + r] = data[i + 3]! * (channel === 3 ? 1 : data[i + channel]!);
        }
        extendRow();
        for (let x = 0, i = (y + r) * width; x < width; x++, i++) {
          tmp[i] = sample(row, x + r, 1);
        }
      }
      extendColumns();
      for (let i = 0, p = r * width; i < data.length; i += 4, p++) {
        if (!data[i + 3]) continue;
        const sum = sample(tmp, p, width);
        if (channel === 3) mass[i / 4] = sum;
        else if (mass[i / 4]) data[i + channel] = sum / mass[i / 4]!;
      }
    }
  }

  return (data: Uint8ClampedArray): void => {
    if (data.length !== width * height * 4) throw new RangeError("Unexpected glass raster length");
    const alpha = data[3]!;
    for (let i = 7; i < data.length; i += 4) {
      if (data[i] !== alpha) {
        return scatterMasked(data);
      }
    }
    if (alpha === 0) return;
    // Duplicate edge samples rather than introducing a transparent border.
    for (let y = 0; y < height; y++) {
      for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
        row[x + r] = data[i]! + data[i + 1]! * 65536 + data[i + 2]! * 4294967296;
      }
      extendRow();
      for (let x = 0, i = (y + r) * width; x < width; x++, i++) {
        const sum = sample(row, x + r, 1) + 0x008000800080;
        // Drop the low byte of each rounded 16-bit sum and repack.
        tmp[i] = (sum >>> 8 & 255) + (sum >>> 24) * 65536 + Math.floor(sum / 2 ** 40) * 4294967296;
      }
    }
    extendColumns();
    for (let i = 0, p = r * width; i < data.length; i += 4, p++) {
      const sum = sample(tmp, p, width) + 0x008000800080;
      data[i] = sum >>> 8 & 255;
      data[i + 1] = sum >>> 24;
      data[i + 2] = Math.floor(sum / 2 ** 40);
    }
  };
}
