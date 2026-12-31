/** Curtains of light over a dark sky: a bright folded hem, soft rays above it. */
export const aurora = /* glsl */ `
vec3 shade(vec2 p) {
  vec3 sky = mix(base(), accent(0.0), 0.07 * smoothstep(0.2, -0.7, p.y)) * (0.8 + 0.5 * smoothstep(0.5, -0.6, p.y));
  vec3 light = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    // Sliding along x bunches the rays where the curtain folds over.
    float lean = p.x + 0.12 * p.y * (k - 0.6);
    float fold = flow(vec2(lean * 1.5 + k * 5.3, 0.25 * p.y + k * 2.1));
    float x = lean + 0.42 * fold;
    float hem = -0.3 + k * 0.2 + 0.26 * flow(vec2(x * 1.1 + k * 4.3, k * 9.1)) + 0.1 * fold;
    float h = p.y - hem;
    float rays = clamp(0.5 + 0.8 * flow(vec2(x * 8.0 + k * 17.0, p.y * 0.25 + k)), 0.0, 1.0);
    float threads = 0.8 + 0.45 * flow(vec2(x * 27.0, p.y * 0.3 + k * 3.0));
    float swell = smoothstep(-0.4, 0.45, flow(vec2(x * 0.8 - k * 3.0, 4.0 + k)) + 0.12);
    float tall = 0.05 + 0.2 * rays * swell;
    float up = max(h, 0.0);
    float body = smoothstep(-0.035, 0.03, h);
    float power = body * (exp(-up / tall) + 0.9 * exp(-up * 24.0)) * (0.3 + rays) * threads * swell;
    light += accent(up * 1.15 + 0.08 * k) * power * (1.0 - 0.22 * k);
  }
  return sky + light * 2.1 * uIntensity;
}
`
