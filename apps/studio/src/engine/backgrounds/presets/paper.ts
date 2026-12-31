/** Late sun on a plaster wall: window panes and the moving shadow of a branch. */
export const paper = /* glsl */ `
// Coverage of one leaf. Blur is the penumbra, relative to the leaf.
float leaf(vec2 p, vec2 at, float angle, float size, float blur) {
  vec2 q = turn(p - at, -angle) / size;
  float width = 0.27 * (1.0 - q.x * q.x) * (1.0 - 0.3 * q.x);
  return smoothstep(blur, -blur, abs(q.y) - width) * smoothstep(1.0 + blur, 1.0 - blur, abs(q.x));
}
float branch(vec2 p, float seed, float blur) {
  float open = 1.0;
  for (int i = 0; i < 9; i++) {
    float k = float(i);
    float s = (k + 0.6) / 9.0;
    vec2 r = rand2(vec2(k, seed));
    vec2 stem = vec2(-1.0 * s, -0.28 * s * s - 0.05 * s);
    float side = mod(k, 2.0) * 2.0 - 1.0;
    float angle = 3.3 + 0.35 * s + side * (0.95 - 0.35 * s + 0.35 * (r.x - 0.5)) + 0.07 * sin(uPhase * 2.0 + k * 1.9 + seed);
    float size = (0.155 - 0.055 * s) * (0.85 + 0.35 * r.y);
    open *= 1.0 - 0.92 * leaf(p, stem + vec2(cos(angle), sin(angle)) * size, angle, size, blur);
  }
  float stem = abs(p.y + 0.28 * p.x * p.x - 0.05 * p.x) - 0.004;
  return open * (1.0 - 0.6 * smoothstep(0.014, -0.004, stem) * step(-1.0, p.x) * step(p.x, 0.0));
}
vec3 shade(vec2 p) {
  // The sun is low and to the side, so the window lands on the wall at a slant.
  vec2 w = turn(p, -0.14);
  w.x += w.y * 0.36;
  float blur = 0.022 + 0.03 * smoothstep(0.5, -0.5, w.y);
  vec2 pane = abs(w - vec2(-0.02, 0.02)) - vec2(0.66, 0.44);
  float light = smoothstep(blur, -blur, pane.x) * smoothstep(blur, -blur, pane.y);
  light *= smoothstep(-blur, blur, abs(w.x) - 0.018) * smoothstep(-blur, blur, abs(w.y - 0.13) - 0.018);
  float sway = 0.035 * sin(uPhase) + 0.015 * sin(uPhase * 2.0 + 1.0);
  light *= branch(turn(p - vec2(0.72, 0.46), sway + 0.12), 1.0, 0.12);
  light *= branch(turn(p - vec2(0.86, 0.1), 0.25 - sway * 0.8) * 1.15, 4.0, 0.2);

  // Bounce from the lit patch keeps the shaded wall from going flat.
  float bounce = smoothstep(1.3, 0.0, length(p));
  vec3 shaded = mix(base(), accent(0.0), 0.15 + 0.3 * bounce);
  vec3 lit = mix(accent(0.5), accent(1.0), smoothstep(-0.7, 0.4, p.y - 0.4 * p.x));
  float tooth = 0.6 * flow(p * 62.0, 0.0) + 0.5 * flow(p * 140.0, 0.0);
  return mix(shaded, lit * (0.75 + 0.35 * uIntensity), light) * (1.0 + tooth * (0.07 + 0.06 * light));
}
`
