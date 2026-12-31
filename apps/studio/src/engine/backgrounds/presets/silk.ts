/** Satin draped in long diagonal folds, lit from the upper left. */
export const silk = /* glsl */ `
float drape(vec2 p) {
  vec2 q = turn(p, 0.55);
  q.y += 0.42 * flow(q * vec2(0.9, 1.2)) + 0.12 * flow(q * vec2(1.6, 3.0) + 9.0);
  float fold = sin(q.y * 8.0 + 1.6 * flow(q * vec2(0.6, 1.1) + 21.0));
  return 0.1 * fold + 0.03 * sin(q.y * 21.0 + q.x * 2.0 + fold);
}
vec3 shade(vec2 p) {
  const float e = 0.006;
  float h = drape(p);
  vec2 slope = vec2(drape(p + vec2(e, 0.0)) - h, drape(p + vec2(0.0, e)) - h) / e;
  vec3 n = normalize(vec3(-slope * 1.5, 1.0));
  float lit = dot(n, normalize(vec3(-0.45, 0.65, 0.6)));
  float soft = smoothstep(-0.35, 1.0, lit);
  // Satin shines along the crest of each fold rather than at a point.
  float sheen = pow(max(dot(n, normalize(vec3(-0.25, 0.42, 0.87))), 0.0), 22.0);
  vec3 c = ramp(0.04 + 0.72 * soft + 0.9 * h);
  c *= 0.35 + 0.85 * soft;
  return c + mix(ramp(1.0), vec3(1.0), 0.35) * sheen * 0.42 * uIntensity;
}
`
