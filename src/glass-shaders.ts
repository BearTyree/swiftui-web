// All intermediate textures use top-down, byte-encoded sRGB. Only the
// final output is flipped for the WebGL canvas and premultiplied.
const header = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec2 size;
out vec4 color;
`;

export const refractShader = header + `
uniform sampler2D lens, image0, image1;
uniform vec4 mapping0, mapping1, bounds1;
uniform vec2 stepCSS;

void main() {
  vec2 offset = texelFetch(lens, ivec2(gl_FragCoord.xy), 0).xy;
  vec2 p = (gl_FragCoord.xy + offset) * stepCSS;
  // Select after displacement so adjacent images meet at the refracted seam.
  bool front = all(greaterThanEqual(p, bounds1.xy)) && all(lessThan(p, bounds1.zw));
  vec3 rgb = front
    ? textureLod(image1, (p - mapping1.xy) * mapping1.zw, 0.).rgb
    : textureLod(image0, (p - mapping0.xy) * mapping0.zw, 0.).rgb;
  color = vec4(rgb, 1.);
}`;

// Separable convolution. The two targets can be larger than this lens,
// so duplicate its last row/column explicitly instead of sampling old data.
const scatter = `
uniform sampler2D source;
uniform vec2 taps[10]; // weight and fractional texel offset
vec3 blurred(ivec2 p, ivec2 axis) {
  vec3 sum = texelFetch(source, p, 0).rgb * taps[0].x;
  vec2 center = vec2(p) + .5;
  vec2 texel = 1. / vec2(textureSize(source, 0));
  for (int i = 1; i < 10; ++i) {
    if (taps[i].x == 0.) continue;
    vec2 d = vec2(axis) * taps[i].y;
    vec2 a = max(center - d, vec2(.5)) * texel;
    vec2 b = min(center + d, size - .5) * texel;
    sum += taps[i].x * (textureLod(source, a, 0.).rgb + textureLod(source, b, 0.).rgb);
  }
  return sum;
}`;

export const blurShader = header + scatter + `
void main() {
  color = vec4(blurred(ivec2(gl_FragCoord.xy), ivec2(1,0)), 1.);
}`;

// Corresponds to finishClearGlass in material.ts. The parity tests exercise
// both implementations over the same photos, including subpixel motion.
export const finishShader = header + scatter + `
uniform sampler2D lens;
uniform float brightness, clarity;
uniform int ink;
const vec3 luma = vec3(.2126, .7152, .0722);
vec3 finishGlass(vec3 rgb, float light) {
  float y = dot(rgb, luma);
  if (ink == 1) {
    vec3 c = clamp(33. + 1.08 * rgb - .48 * y, 0., 255.);
    float rms = sqrt(dot(c * c, luma));
    float level = mix(rms, max(max(c.r, c.g), c.b), .08);
    float excess = level - 102.;
    if (excess > 0.) c *= (102. + 16. * excess / (16. + excess)) / level;
    return c + (70. + .64 * c) * light;
  }
  float tone = 31.77 + .95562 * y;
  vec3 base = tone + 1.0637 * (rgb - y);
  base += min(255. - base, 52. + .27 * base) * light;
  if (ink == 2 && tone < 170.) {
    float t = (tone - 31.77) / (170. - 31.77);
    base += 124. + 46. * t * t * t - tone;
  }
  return base;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 light = texelFetch(lens, p, 0).zw;
  vec3 raw = floor(blurred(p, ivec2(0,1)) * 255. + .5);
  vec3 rgb = finishGlass(raw * brightness, ink == 0 ? light.x : light.y);
  float alpha = mix(clarity, 1., max(0., light.x));
  color = vec4(clamp(rgb / 255., 0., 1.) * alpha, alpha);
}`;
