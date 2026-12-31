/** Slow flight through a star field with a faint band of dust. */
export const stars = /* glsl */ `
vec3 shade(vec2 p) {
  vec2 q = turn(p, 0.5);
  float cloud = flow(q * vec2(1.1, 2.4), 0.0);
  float wisps = flow(q * vec2(3.0, 5.0) + 5.0, 0.0);
  float band = exp(-q.y * q.y * 6.0) * smoothstep(0.2, 1.1, 0.5 + 0.7 * cloud + 0.35 * wisps);
  vec3 c = base() * (0.55 + 0.5 * exp(-dot(p, p) * 1.5));
  c += accent(0.3 + 0.5 * q.x + 0.5 * wisps) * band * 0.36 * uIntensity;
  float px = 1.0 / (uResolution.y * uScale);
  vec3 cool = mix(vec3(1.0), accent(0.0), 0.5), warm = mix(vec3(1.0), accent(1.0), 0.5);
  vec3 light = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float k = float(i);
    // Every layer flies from far to near once per loop, at an even stagger.
    float z = fract(k / 5.0 + uPhase / TAU);
    float cells = mix(27.0, 7.0, z);
    vec2 g = turn(p, k * 1.3) * cells + k * 19.7;
    vec2 cell = floor(g);
    // One hash holds brightness, place and colour.
    uint h = scramble(ivec2(cell) + i * 57);
    float power = float(h & 0x3FFu) / 1023.0;
    power *= power * power;
    power *= power * power;
    vec2 d = g - cell - 0.35 - 0.3 * vec2((h >> 10) & 0xFFu, (h >> 18) & 0xFFu) / 255.0;
    float phase = float(h >> 26) / 63.0;
    float r = length(d);
    float size = (0.0006 + 0.0013 * power) * (0.6 + z);
    // A star smaller than a pixel keeps its size there and loses brightness instead.
    float drawn = max(size, px * 0.7);
    float shine = exp(-r * r / (cells * cells * drawn * drawn)) * size * size / (drawn * drawn);
    float halo = max(1.0 - r * 2.9, 0.0);
    halo *= halo;
    float fade = smoothstep(0.0, 0.25, z) * smoothstep(1.0, 0.8, z);
    float twinkle = 0.8 + 0.2 * sin(uPhase * 5.0 + phase * TAU);
    light += mix(cool, warm, phase) * (shine + 0.09 * power * halo * halo) * (0.35 + 2.6 * power) * fade * twinkle;
  }
  return c + light * uIntensity;
}
`
