/**
 * Tone curves on linear light.
 *
 * `natural` is the identity up to 0.8, then a smooth shoulder that lands white
 * on 0.96. An interface keeps its exact colours, only studio highlights bend.
 *
 * `photo` develops the picture like a studio photograph: a long shoulder that
 * keeps form in highlights, a little more depth below mid grey, and slightly
 * richer colour. Screens go through `unphoto` first, so after the curve they
 * still show what `natural` would.
 *
 * Paper, paint and backdrops are colours somebody picked, white included. What
 * `undeveloped` makes of them comes out of either curve exactly as picked.
 */
export const FILM = /* glsl */ `
#define SHOULDER 0.6
#define SHOULDER_POWER 2.4
// Light that comes out as paper white, and how far the shoulder has risen there.
#define WHITE 1.6
#define RISEN 0.95713
#define DEPTH 0.16
#define RICHNESS 0.07

float brightest(vec3 c) { return max(c.r, max(c.g, c.b)); }
float brightness709(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// Light brighter than \`from\` drifts to white, as film and sensors do.
vec3 bend(vec3 c, float m, float k, float from) {
  return mix(c * (k / m), vec3(k), 1.0 - 1.0 / (1.0 + 0.12 * max(m - from, 0.0)));
}

vec3 natural(vec3 c) {
  float m = brightest(c);
  if (m <= 0.8) return c;
  float t = (m - 0.8) * 5.0;
  return bend(c, m, 0.8 + 0.2 * t / pow(1.0 + t * t * t, 1.0 / 3.0), 1.0);
}

vec3 photo(vec3 c) {
  float m = brightest(c);
  if (m > SHOULDER) {
    float t = (m - SHOULDER) / (1.0 - SHOULDER);
    float k = t * pow(1.0 + pow(t, SHOULDER_POWER), -1.0 / SHOULDER_POWER) / RISEN;
    c = bend(c, m, SHOULDER + (1.0 - SHOULDER) * min(k, 1.0), WHITE);
  }
  vec3 e = sqrt(c);
  e += (e * e * (3.0 - 2.0 * e) - e) * DEPTH;
  e = max(mix(vec3(brightness709(e)), e, 1.0 + RICHNESS), 0.0);
  return e * e;
}

/** The light that \`photo\` turns into \`c\`. */
vec3 unphoto(vec3 c) {
  vec3 y = sqrt(c);
  y = mix(vec3(brightness709(y)), y, 1.0 / (1.0 + RICHNESS));
  vec3 e = y;
  for (int i = 0; i < 2; i++)
    e -= (e + (e * e * (3.0 - 2.0 * e) - e) * DEPTH - y) / (1.0 - DEPTH + 6.0 * DEPTH * e * (1.0 - e));
  c = e * e;
  float m = brightest(c);
  if (m <= SHOULDER) return c;
  float u = min((m - SHOULDER) / (1.0 - SHOULDER), 1.0) * RISEN;
  float t = u * pow(1.0 - pow(u, SHOULDER_POWER), -1.0 / SHOULDER_POWER);
  return c * ((SHOULDER + (1.0 - SHOULDER) * t) / m);
}

/** The light that \`natural\` turns into \`c\`. Strong colours stop short of full brightness, where they would fade. */
vec3 unnatural(vec3 c) {
  float m = brightest(c);
  if (m <= 0.8) return c;
  float u = min((m - 0.8) * 5.0, mix(0.794, 0.985, smoothstep(0.8, 0.97, min(c.r, min(c.g, c.b)))));
  return c * ((0.8 + 0.2 * u / pow(1.0 - u * u * u, 1.0 / 3.0)) / m);
}
`

/** For everything that is drawn before the curve and has to come out in the colour it was given. */
export const UNDEVELOPED = /* glsl */ `
${FILM}
uniform float uPhoto;
vec3 undeveloped(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return uPhoto > 0.5 ? unphoto(c) : unnatural(c);
}
/** What is left of \`c\`, which is undeveloped already, once \`light\` has dimmed the colour it stands for. */
vec3 dimmed(vec3 c, vec3 light) {
  // Only the shoulder is far from a straight line.
  float bent = smoothstep(0.5, 0.7, brightest(c));
  if (bent <= 0.0) return light;
  vec3 seen = uPhoto > 0.5 ? photo(c) : natural(c);
  return mix(light, min(undeveloped(seen * light) / max(c, 1e-3), 1.0), bent);
}
`
