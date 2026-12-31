/** The rim of a planet seconds before sunrise. */
export const dawn = /* glsl */ `
vec3 shade(vec2 p) {
  const float radius = 1.9;
  vec2 q = p - vec2(0.0, -radius - 0.12);
  float r = length(q);
  float h = r - radius;
  float along = q.x / radius;
  float sun = 0.07 * sin(uPhase);
  float near = exp(-pow((along - sun) * 2.7, 2.0));
  float breath = 1.0 + 0.1 * sin(uPhase * 2.0);
  float air = exp(-max(h, 0.0) * mix(17.0, 5.0, near));
  float band = exp(-max(h, 0.0) * mix(60.0, 24.0, near));
  float px = 1.0 / (uResolution.y * uScale);
  float sky = smoothstep(-px, px, h);
  vec3 c = base() * 0.55;
  c += accent(0.0) * air * (0.12 + 0.75 * near) * sky * uIntensity;
  c += accent(0.55) * band * near * 0.8 * sky * uIntensity;
  c += mix(accent(1.0), vec3(1.0), 0.45) * exp(-max(h, 0.0) * 105.0) * near * near * 1.7 * breath * sky * uIntensity;
  // Light spilling over the edge onto the ground.
  float ground = (1.0 - sky) * exp(h * 10.0);
  float relief = 0.75 + 0.6 * flow(vec2(along * 9.0, h * 26.0), 0.0);
  c += mix(accent(0.0), accent(1.0), exp(h * 40.0)) * ground * near * 0.2 * relief * uIntensity;
  return c;
}
`
