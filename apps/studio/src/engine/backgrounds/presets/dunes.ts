/** Ranges of sand at dusk, each with a sunlit face, a shaded face and a crisp crest between them. */
export const dunes = /* glsl */ `
vec3 shade(vec2 p) {
  vec3 c = vec3(0.0);
  float open = 1.0;
  float px = 1.0 / (uResolution.y * uScale);
  // Nearest range first, so most pixels are done after one or two.
  for (int i = 4; i >= 0; i--) {
    float k = float(i);
    float near = k / 4.0;
    float x = p.x * mix(1.5, 0.75, near) + k * 7.3;
    float d = 0.16 - 0.17 * k + 0.3 * mix(0.5, 1.0, near) * wave(x, k).x + 0.06 * wave(x * 2.6, k + 8.0).x - p.y;
    if (d < -px) continue;
    // The crest line wanders down the near side and splits light from shade.
    float crest = flow(vec2(x * 1.1 + d * (1.2 + 1.4 * near), k * 11.0 + d * 0.8));
    float lit = smoothstep(-0.02, 0.05 + 0.25 * d, crest + 0.06);
    float ripple = sin((d * 60.0 + 5.0 * flow(vec2(x * 3.0, d * 6.0))) * mix(1.6, 0.8, near));
    ripple *= smoothstep(0.5, 0.0, d) * near;
    vec3 shadow = mix(base() * 0.7, ramp(0.35), 0.4 * (1.0 - near));
    vec3 sun = mix(ramp(0.5), ramp(1.0), 0.75 - 0.45 * near);
    vec3 sand = mix(shadow, sun, lit * (0.85 + 0.1 * ripple) * exp(-d * 1.4) * uIntensity);
    sand += sun * 0.25 * smoothstep(0.012, 0.0, d) * lit;
    // Air between the ranges.
    sand = mix(sand, ramp(0.8), 0.5 * (1.0 - near) * (1.0 - near) + 0.12 * smoothstep(0.0, 0.5, d) * (1.0 - near));
    float cover = smoothstep(-px, px, d);
    c += sand * cover * open;
    open *= 1.0 - cover;
    if (open < 0.004) break;
  }
  vec3 sky = mix(ramp(0.95), ramp(0.55), smoothstep(-0.05, 0.6, p.y));
  float grain = 1.0 + 0.05 * (rand(gl_FragCoord.xy) - 0.5) * (1.0 - open);
  return (c + sky * open) * grain;
}
`
