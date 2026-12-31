/** Sunlight on the floor of a pool: a bright net that stretches, snaps and closes again. */
export const caustics = /* glsl */ `
// Distance to the nearest of a set of points that circle in their cells. Large
// along the borders between points, which is where refracted rays gather.
float gap(vec2 p, float spin) {
  vec2 cell = floor(p), f = p - cell;
  float best = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y);
    vec2 r = rand2(cell + o) * TAU;
    vec2 d = o + 0.5 + 0.4 * vec2(cos(r.x + uPhase * spin), sin(r.y + uPhase * spin)) - f;
    best = min(best, dot(d, d));
  }
  return sqrt(best);
}
vec3 shade(vec2 p) {
  // The floor is seen at a shallow angle, so the net tightens towards the top.
  float far = 1.0 / (1.15 - 0.5 * p.y);
  vec2 q = vec2(p.x, p.y * 1.25) * far * 1.15;
  q += 0.11 * vec2(flow(q * 2.6), flow(q * 2.6 + 11.0));
  float a = gap(q * 5.2, 2.0);
  float b = gap(turn(q, 0.7) * 6.6 + 7.0, -2.0);
  float broad = pow(a * 1.2, 4.0);
  float crisp = pow(a * 1.22, 12.0) + pow(b * 1.18, 12.0);
  float light = 0.3 * broad + 0.55 * crisp + 1.6 * pow((a + b) * 0.62, 11.0);
  light = 1.7 * (1.0 - exp(-light));
  float sun = smoothstep(-0.95, 0.75, p.y + 0.35 * p.x + 0.4 * flow(p * 0.8 + 3.0));
  vec3 water = mix(base(), accent(0.0), 0.12 + 0.55 * sun);
  vec3 glint = mix(accent(0.25 + 0.75 * sun), vec3(1.0), smoothstep(0.5, 1.8, light) * 0.75);
  return water * (0.8 + 0.25 * broad) + glint * light * (0.25 + 0.75 * sun) * uIntensity;
}
`
