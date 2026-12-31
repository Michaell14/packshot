/** A printed dot screen that swells and shrinks with a slow gradient. */
export const halftone = /* glsl */ `
float screen(vec2 p, float cells, float angle, float amount) {
  vec2 q = turn(p, angle) * cells;
  float d = length(fract(q) - 0.5);
  float r = 0.72 * sqrt(clamp(amount, 0.0, 1.0));
  float px = cells / (uResolution.y * uScale);
  return smoothstep(px, -px, d - r) * smoothstep(0.0, 0.06, amount);
}
float field(vec2 p, float k) {
  return 0.5 + 0.75 * flow(p * 0.85 + k * 7.7) + 0.55 * dot(p, vec2(0.35, -0.62));
}
vec3 shade(vec2 p) {
  const float cells = 46.0;
  // Reading the gradient once per dot keeps every dot a true circle.
  vec2 a = turn((floor(turn(p, 0.26) * cells) + 0.5) / cells, -0.26);
  vec2 b = turn((floor(turn(p, 1.31) * cells) + 0.5) / cells, -1.31);
  float fa = field(a, 0.0), fb = field(b, 1.0);
  vec3 c = mix(base(), accent(0.0), 0.12 + 0.2 * smoothstep(0.2, 1.0, field(p, 0.0)));
  c = mix(c, accent(0.15 + 0.4 * fa), screen(p, cells, 0.26, fa * uIntensity * 0.95 - 0.1));
  return mix(c, accent(1.0), screen(p, cells, 1.31, (fb - 0.52) * uIntensity * 1.3) * 0.94);
}
`
