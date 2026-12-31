/** Drops landing on dark water. Rings spread, cross and fade under a soft sky. */
export const ripples = /* glsl */ `
vec3 shade(vec2 p) {
  vec2 q = vec2(p.x, p.y * 1.55 - 0.1);
  float aspect = uResolution.x / uResolution.y;
  vec2 slope = 0.05 * vec2(flow(q * 2.2), flow(q * 2.2 + 8.0));
  for (int i = 0; i < 6; i++) {
    float k = float(i);
    float life = fract(uPhase / TAU + k / 6.0 + 0.04 * k);
    // Even spacing with a little chance, so no two drops share a spot.
    vec2 at = fract(vec2(k * 0.618 + 0.17, k * 0.755 + 0.39)) - 0.5 + (rand2(vec2(k, 1.0)) - 0.5) * 0.2;
    at *= vec2(aspect, 1.45);
    vec2 d = q - at;
    float r = length(d) + 1e-4;
    float front = life * 1.35;
    float wave = exp(-pow((r - front) * mix(9.0, 3.6, life), 2.0));
    float fade = smoothstep(0.0, 0.04, life) * pow(1.0 - life, 1.4);
    slope += d / r * cos((r - front) * 62.0) * wave * fade * 0.62;
  }
  vec3 n = normalize(vec3(-slope * uIntensity, 1.0));
  // The water mirrors a sky that is brightest near the top of the frame.
  float y = p.y + n.y * 0.85 + 0.05 * n.x;
  vec3 c = mix(base() * 0.8, ramp(0.42), smoothstep(-0.55, 0.55, y));
  c = mix(c, ramp(0.72), smoothstep(0.25, 0.85, y));
  c = mix(c, ramp(1.0), smoothstep(0.6, 1.1, y));
  c += ramp(1.0) * pow(max(dot(n, normalize(vec3(-0.3, 0.42, 1.0))), 0.0), 90.0) * 0.12;
  return c;
}
`
