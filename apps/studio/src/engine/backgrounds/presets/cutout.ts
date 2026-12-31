/** Sheets of coloured paper cut in waves and stacked, each casting a soft shadow on the next. */
export const cutout = /* glsl */ `
// Height of an edge and its slope.
vec2 cut(float x, float k) {
  float s = x * 3.0 + k * 2.0 + uPhase;
  return vec2(0.36 - 0.155 * k, 0.0) + wave(x * 1.05 + k * 3.1, k) * vec2(0.27, 0.28) + vec2(0.035 * sin(s), 0.105 * cos(s));
}
vec3 shade(vec2 p) {
  p = turn(p, -0.18);
  float px = 1.0 / (uResolution.y * uScale);
  vec3 c = vec3(0.0);
  // From the top sheet down. What is left over is the light that reaches the sheet below.
  float left = 1.0;
  for (int i = 5; i >= 0; i--) {
    float k = float(i);
    vec2 edge = cut(p.x, k);
    float bend = 1.0 / sqrt(1.0 + edge.y * edge.y);
    float d = (p.y - edge.x) * bend;
    vec3 sheet = ramp(1.0 - (k + 1.0) / 6.0);
    sheet *= 0.94 + 0.1 * smoothstep(-0.5, 0.0, d);
    sheet += mix(sheet, vec3(1.0), 0.4) * 0.3 * smoothstep(0.0045, 0.0, -d);
    float cover = smoothstep(px, -px, d);
    c += sheet * cover * left;
    // The light sits up and to the left, so the shadow reaches further on one side.
    float fall = d - 0.02 * edge.y * bend;
    left *= 1.0 - cover;
    left *= 1.0 - 0.5 * uIntensity * exp(-max(fall, 0.0) * 17.0);
    left *= 1.0 - 0.25 * uIntensity * exp(-max(d, 0.0) * 70.0);
    if (left < 0.004) break;
  }
  return (c + ramp(1.0) * left) * (1.0 + 0.05 * flow(p * 110.0, 0.0));
}
`
