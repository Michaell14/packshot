/** A fine grid running out to a glowing horizon. */
export const horizon = /* glsl */ `
// Coverage of thin lines at every whole number, averaged over the pixel so the far grid fades instead of flickering.
float lines(float x, float width, float footprint) {
  float w = max(width, footprint);
  float d = abs(fract(x - 0.5) - 0.5);
  float a = smoothstep(w * 0.5 + footprint, max(w * 0.5 - footprint, 0.0), d);
  return mix(a * width / w, width, smoothstep(0.3, 1.0, footprint));
}
vec3 shade(vec2 p) {
  float y = p.y + 0.06;
  float px = 1.0 / (uResolution.y * uScale);
  float across = p.x * 0.72;
  float glow = exp(-abs(y) * 7.0) * exp(-across * across * 1.7);
  float wide = exp(-abs(y) * 2.2) * exp(-across * across * 0.7);
  vec3 c = base() + accent(0.25) * wide * 0.22 * uIntensity;
  c += mix(accent(0.5), accent(1.0), exp(-abs(y) * 16.0)) * glow * (y > 0.0 ? 0.8 : 0.45) * uIntensity;
  if (y < 0.0) {
    float z = 0.34 / max(-y, 1e-4);
    vec2 g = vec2(p.x * z * 1.9 + 0.5, z * 2.4 + uPhase / TAU * 4.0);
    float rate = z * z / 0.34;
    vec2 foot = vec2(length(vec2(z, p.x * rate)) * 1.9, rate * 2.4) * px;
    float grid = max(lines(g.x, 0.013, foot.x), lines(g.y, 0.013, foot.y));
    float fade = exp(-z * 0.075) * smoothstep(0.0, 0.05, -y);
    vec3 ink = mix(accent(0.0), accent(0.75), exp(-across * across * 2.0) * smoothstep(-0.5, 0.0, y));
    c += ink * grid * fade * 1.5 * uIntensity;
  }
  c += mix(accent(1.0), vec3(1.0), 0.5) * exp(-abs(y) * 260.0) * exp(-across * across * 5.0) * uIntensity;
  return c;
}
`
