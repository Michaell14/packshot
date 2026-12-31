/** A topographic map of a landscape that never settles. */
export const contours = /* glsl */ `
vec3 shade(vec2 p) {
  vec3 land = flowd(p * 1.15, uPhase) * vec3(1.0, 1.15, 1.15) + flowd(p * 2.6 + 9.0, uPhase) * vec3(0.3, 0.78, 0.78);
  float h = land.x;
  vec2 slope = land.yz;
  float px = 1.0 / (uResolution.y * uScale);
  float steep = max(length(slope), 0.12);
  // Distance to the nearest level in frame units, so lines keep one weight on any slope.
  float level = h * 22.0;
  float d = abs(fract(level) - 0.5) / (22.0 * steep);
  float major = step(0.5, abs(mod(floor(level), 5.0) - 2.0) < 0.5 ? 1.0 : 0.0);
  float width = mix(0.00085, 0.0019, major);
  float line = smoothstep(width + px * 0.8, max(width - px * 0.8, 0.0), d);
  float t = clamp(h * 0.95 + 0.5, 0.0, 1.0);
  vec3 ground = mix(base(), accent(t), 0.05 + 0.2 * t * t);
  ground *= 1.0 + 0.35 * dot(slope, vec2(0.4, -0.55)) * 0.35;
  line *= mix(0.6, 1.0, major) * min(uIntensity, 1.0) * smoothstep(0.1, 0.5, length(slope) + 0.12);
  return mix(ground, accent(t), line);
}
`
