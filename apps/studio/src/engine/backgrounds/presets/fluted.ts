/** Reeded glass in front of soft coloured light. Every flute is a small lens. */
export const fluted = /* glsl */ `
vec3 glow(vec2 p) {
  float a = 0.5 + 0.95 * flow(p * 0.75 + 3.0);
  float b = 0.5 + 0.95 * flow(p * 0.65 + 19.0);
  float c = 0.5 + 0.95 * flow(p * 0.9 + 37.0);
  vec3 light = mix(base(), accent(0.0), smoothstep(0.2, 0.9, a));
  light = mix(light, accent(0.5), 0.9 * smoothstep(0.42, 1.0, b));
  return mix(light, accent(1.0), 0.95 * smoothstep(0.5, 1.0, c + 0.3 * p.y));
}
vec3 shade(vec2 p) {
  const float flutes = 15.0;
  float x = p.x * flutes;
  float cell = floor(x);
  float u = (x - cell) * 2.0 - 1.0;
  float px = 2.0 * flutes / (uResolution.y * uScale);
  // Slope of a circular rib, eased where two ribs meet.
  float slope = u / sqrt(1.15 - u * u);
  vec3 c = glow(vec2((cell + 0.5) / flutes - slope * 0.13 * uIntensity, p.y + 0.015 * slope));
  float rim = smoothstep(0.55, 1.0, abs(u));
  c *= 1.0 - 0.3 * rim * rim;
  c *= 1.0 + 0.55 * smoothstep(0.34 + px, 0.0, abs(u + 0.55)) * uIntensity;
  c += 0.03 * smoothstep(0.1 + px, 0.0, abs(u + 0.6)) * uIntensity;
  return c * (1.0 + 0.25 * smoothstep(0.2 + px, 0.0, abs(u - 0.8)) * uIntensity);
}
`
