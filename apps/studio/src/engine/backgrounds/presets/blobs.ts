/** Large matte spheres, out of focus, drifting past each other. */
export const blobs = /* glsl */ `
vec3 shade(vec2 p) {
  float aspect = uResolution.x / uResolution.y;
  vec3 c = mix(base(), accent(0.0), 0.22 * smoothstep(-0.6, 0.7, p.y + p.x * 0.4));
  for (int i = 0; i < 6; i++) {
    float k = float(i);
    vec2 r = rand2(vec2(k, 3.0));
    float size = 0.15 + 0.3 * fract(r.x * 5.3 + k * 0.382);
    // Even spacing across the frame, then a little chance.
    vec2 at = vec2((fract(k * 0.618 + 0.13) - 0.5) * aspect * 1.05, (fract(k * 0.755 + 0.31) - 0.5) * 0.95);
    at += (r - 0.5) * 0.25 + 0.075 * vec2(cos(uPhase + r.x * TAU), sin(uPhase * (k < 3.0 ? 1.0 : -1.0) + r.y * TAU));
    float focus = mix(0.012, 0.16, fract(k * 0.41 + 0.2));
    vec2 q = (p - at) / size;
    float d2 = dot(q, q);
    float z = sqrt(max(1.0 - d2, 0.0));
    vec3 n = vec3(q, z);
    float lit = 0.5 + 0.5 * dot(n, normalize(vec3(-0.45, 0.7, 0.55)));
    vec3 tint = accent(k / 5.0);
    // Shade by the colour itself: a shaded side that stays saturated reads as light inside the material.
    vec3 ball = tint * mix(tint * 0.55 + 0.05, vec3(1.04), smoothstep(0.1, 1.0, lit));
    ball += (1.0 - ball) * pow(lit, 10.0) * 0.4 * uIntensity;
    // Bounce light from the floor side.
    ball += accent(1.0) * tint * pow(1.0 - z, 3.0) * smoothstep(0.1, -1.0, n.y) * 0.5 * uIntensity;
    c = mix(c, ball, smoothstep(1.0 + focus, 1.0 - focus, sqrt(d2)));
  }
  return c;
}
`
