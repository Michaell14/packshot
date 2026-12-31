/** Shafts of light falling through haze from a source above the frame. */
export const beams = /* glsl */ `
vec3 shade(vec2 p) {
  vec2 q = p - vec2(-0.55, 0.95);
  float reach = length(q);
  float angle = atan(q.x, -q.y);
  float wide = 1.3 * wave(angle * 5.0, 2.0).x;
  float mid = flow(vec2(angle * 13.0, 7.0 + reach * 0.15));
  float fine = flow(vec2(angle * 31.0, 11.0 + reach * 0.2));
  // Shafts blur with distance, as a source with some width makes them.
  float shaft = 0.42 + 0.95 * wide + 0.6 * mid + 0.3 * fine * exp(-reach * 0.7);
  shaft = smoothstep(0.1, 1.15, shaft);
  float haze = 0.75 + 0.6 * flow(p * vec2(1.6, 2.2) + 31.0);
  float fall = exp(-reach * 1.25) * 2.4;
  float cone = smoothstep(1.5, 0.15, abs(angle - 0.42));
  vec3 tint = accent(clamp(0.5 + angle * 0.75 - 0.25, 0.0, 1.0));
  vec3 c = base() * (0.7 + 0.5 * exp(-reach));
  c += tint * shaft * fall * haze * cone * 1.5 * uIntensity;
  c += mix(tint, vec3(1.0), 0.25) * exp(-reach * reach * 3.2) * 0.9 * uIntensity;
  return c;
}
`
