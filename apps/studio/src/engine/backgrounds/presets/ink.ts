/** Ink sinking through still water in slow billows. */
export const ink = /* glsl */ `
vec3 shade(vec2 p) {
  vec2 q = p * vec2(1.15, 0.85);
  vec2 a = vec2(flow(q * 1.2), flow(q * 1.2 + 17.0));
  vec2 b = vec2(flow(q * 1.9 + a * 2.1 + 5.0), flow(q * 1.9 + a * 2.1 + 29.0));
  vec2 r = q * 1.6 + a * 0.9 + b * 1.25;
  float body = 0.5 + 0.95 * flow(r + 41.0);
  float wisps = 0.5 + 0.8 * flow(r * 2.6 + b * 2.0 + 3.0);
  float d = smoothstep(0.22, 0.95, body + 0.22 * (wisps - 0.5));
  // Thin at the border, dense inside: the edge glows, the core stays rich.
  float edge = smoothstep(0.0, 0.35, d) * (1.0 - smoothstep(0.35, 1.0, d));
  vec3 dye = accent(0.45 + 1.1 * b.x + 0.5 * a.y);
  vec3 deep = accent(0.15 + 0.7 * b.y);
  vec3 c = mix(base() * (0.9 + 0.5 * smoothstep(-0.5, 0.6, p.y)), mix(deep, dye, wisps), d * 0.9);
  c += dye * edge * (0.25 + 0.7 * wisps * wisps) * uIntensity;
  return c * (0.7 + 0.45 * wisps);
}
`
