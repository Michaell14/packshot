/** Liquid metal in slow, wide folds that mirror a soft light over a dark room. It stands behind a black polished floor. */
export const chrome = /* glsl */ `
/** Where the wall meets the floor. */
#define FOOT -0.2
float surface(vec2 p) {
  vec2 q = turn(p, 0.5) * vec2(0.62, 1.15);
  q += 0.42 * vec2(flow(q * 1.1), flow(q * 1.1 + 13.0));
  return flow(q * 1.3 + 3.0) + 0.05 * flow(q * 2.6 + 7.0);
}
// What the metal sees at a height of -1..1. A line where dark meets light is what makes it read as chrome. This one
// lies far out of focus, so that nothing behind the device is as sharp as the device.
vec3 room(float h) {
  vec3 dark = mix(base() * 0.3, ramp(0.3), pow(max(-h, 0.0), 1.5));
  vec3 lamp = mix(vec3(1.0), accent(1.0), 0.2) * (0.3 + 0.45 * uIntensity);
  vec3 sky = mix(lamp, ramp(0.36), smoothstep(0.0, 0.9, h));
  return mix(dark, sky, smoothstep(-0.55, 0.45, h));
}
// Up and down at an even pace. A sine would linger at both ends and leave flat patches.
float bounce(float t) { return asin(0.985 * sin(t)) * 4.0 / TAU; }
vec3 metal(vec2 p) {
  const float e = 0.004;
  float h = surface(p);
  vec2 slope = vec2(surface(p + vec2(e, 0.0)) - h, surface(p + vec2(0.0, e)) - h) / e;
  vec3 n = normalize(vec3(-slope, 1.0));
  return room(bounce(3.4 * (n.y + 0.45 * n.x) + 2.8 * h + 1.1 * p.y)) * (0.4 + 0.6 * n.z);
}
vec3 shade(vec2 p) {
  float down = FOOT - p.y;
  vec3 c = metal(vec2(p.x, FOOT + abs(down)));
  return c * mix(1.0, 0.05 + 0.24 * exp(-max(down, 0.0) * 6.0), smoothstep(-0.01, 0.01, down));
}
`
