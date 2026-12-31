/**
 * Slope of calm water: rings that leave the devices, over a breeze.
 *
 * Eight wave lengths from different directions never line up, so a reflection
 * breaks into streaks instead of even bands. The short waves carry most of the
 * slope, long ones alone would tear it into blocks. Waves too small for a pixel do not
 * vanish, they blur what the water mirrors, which draws it out with distance.
 */
export const WAVES = /* glsl */ `
/** Half the space that the devices take up on the water. */
uniform vec2 uShore;
/** x: strength of the rings, y: strength of the breeze. Without a breeze the rings are closer. */
uniform vec2 uWaves;
/** Seconds since the shot began, and how long it is. */
uniform vec2 uClock;

/** How far a wave has travelled. Long ones are faster, and by the end of the shot each is where it began. */
float travelled(float number) {
  float turns = max(1.0, floor(uClock.y * 0.055 * sqrt(number) + 0.5));
  return 6.2831853 * turns * fract(uClock.x / max(uClock.y, 1e-3));
}

struct Waves { vec2 slope; float lost; float far; };

void addWave(inout Waves w, vec2 p, vec2 way, float number, float phase, float steep, float pixel) {
  float seen = 1.0 / (1.0 + pow(pixel * number * 0.8, 2.0));
  w.slope += way * cos(dot(p, way) * number + phase - travelled(number)) * steep * seen;
  w.lost += steep * steep * (1.0 - seen * seen);
}

Waves wavesAt(vec2 p) {
  vec2 grain = fwidth(p);
  float pixel = max(grain.x, grain.y);
  vec2 away = p - clamp(p, -uShore, uShore);
  float far = length(away);
  Waves w = Waves(vec2(0.0), 0.0, far);
  vec2 q = p + 0.9 * vec2(softNoise(p * 0.45), softNoise(p * 0.45 + 9.0)) + 0.16 * softNoise(p * 2.1);
  // The breeze comes in patches.
  float gust = uWaves.y * (0.35 + 1.1 * softNoise(p * 0.38 + 3.0));
  addWave(w, q, vec2(0.80, 0.60), 1.9, 0.0, 0.007 * gust, pixel);
  addWave(w, q, vec2(-0.45, 0.89), 3.3, 1.7, 0.010 * gust, pixel);
  addWave(w, q, vec2(0.98, -0.20), 5.7, 4.0, 0.012 * gust, pixel);
  addWave(w, q, vec2(0.26, 0.97), 9.1, 2.2, 0.015 * gust, pixel);
  addWave(w, q, vec2(-0.86, 0.51), 14.9, 5.1, 0.017 * gust, pixel);
  addWave(w, q, vec2(0.62, -0.78), 25.3, 0.7, 0.018 * gust, pixel);
  addWave(w, q, vec2(0.41, 0.91), 43.0, 3.1, 0.014 * gust, pixel);
  addWave(w, q, vec2(-0.95, -0.31), 71.0, 1.2, 0.010 * gust, pixel);
  // The water is quiet right at the device and rises to the first ring.
  float ring = uWaves.x * smoothstep(0.0, 0.22, far) * exp(-far * 1.3) * (0.7 + 0.6 * softNoise(p * 1.3));
  w.slope += away / max(far, 1e-3) * cos(far * (mix(24.0, 15.0, uWaves.y) - 2.5 * far) - 0.6 - travelled(20.0)) * ring / (1.0 + pow(pixel * 9.0, 2.0));
  return w;
}
`

/** Goes into the surface hook. Needs `WAVES` and leaves the slope in `setNormal` and the blur in `setRough`. */
export const WAVES_BODY = /* glsl */ `
Waves waves = wavesAt(vSurface.xz);
setNormal = normalize(vec3(-waves.slope.x, 1.0, -waves.slope.y));
setRough = max(setRough, sqrt(sqrt(waves.lost) * 2.4) / max(uGrain.z, 1e-3));
`
