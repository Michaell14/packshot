/** Sunlight split by cut glass: bright slivers on a wall, each fringed by the palette. */
export const prism = /* glsl */ `
vec3 shade(vec2 p) {
  vec3 c = mix(base() * 0.75, mix(base(), accent(0.0), 0.09) * 1.25, smoothstep(-0.9, 0.9, dot(p, vec2(-0.4, 0.7))));
  vec3 tints[5];
  for (int j = 0; j < 5; j++) tints[j] = accent(float(j) / 4.0);
  for (int i = 0; i < 5; i++) {
    float k = float(i);
    vec2 r = rand2(vec2(k, 5.0));
    float way = mod(k, 2.0) * 2.0 - 1.0;
    float angle = 0.62 + 0.5 * (r.y - 0.5) + (k > 3.0 ? -1.35 : 0.0) + 0.05 * way * sin(uPhase + r.y * TAU);
    vec2 q = turn(p, angle);
    float x = q.x - (k - 2.0) * 0.33 - 0.16 * (r.x - 0.5) - 0.05 * sin(uPhase * way + r.x * TAU);
    x += 0.12 * q.y * q.y * way;
    // The sliver opens like a wedge along its length.
    float open = 0.35 + 0.75 * smoothstep(-0.8, 0.8, q.y * way);
    float width = (0.018 + 0.05 * r.x) * open;
    float spread = 0.075 * open * way;
    float soft = 0.012 + 0.03 * open;
    float along = smoothstep(-0.85, -0.2, q.y + 0.3 * (r.x - 0.5)) * smoothstep(0.95, 0.15, q.y + 0.3 * (r.y - 0.5));
    along *= 0.75 + 0.6 * 1.3 * wave(q.y * 2.0, k).x;
    vec3 light = vec3(0.0);
    for (int j = 0; j < 5; j++) {
      float lane = spread * (float(j) / 4.0 - 0.5);
      light += tints[j] * smoothstep(width + soft, width - soft, abs(x - lane));
    }
    c += light * 0.34 * max(along, 0.0) * uIntensity;
  }
  return c * (1.0 + 0.05 * flow(p * 90.0, 0.0));
}
`
