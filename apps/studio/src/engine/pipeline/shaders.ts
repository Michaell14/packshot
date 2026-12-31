import { WALL_LIGHT_PARS } from '../lighting/wall-light'
import { FILM, UNDEVELOPED } from './film'
import { FOCUSED } from './lens-blur'

/** Shared GLSL. Colour is linear and premultiplied until the grade. */

export const COMMON = /* glsl */ `
#define PI 3.14159265359
#define GOLDEN 2.39996323
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
`

/**
 * Blur that depends on where a pixel is in the frame: radial, directional and
 * tilt (MODE 1..3). FILL is a second, soft pass over the first one that closes
 * the space between its taps. Output 1 is how much of the blur to use.
 */
export const SCREEN_BLUR = /* glsl */ `
layout(location = 1) out vec4 outMask;
uniform sampler2D tColor;
uniform vec2 uTexel;
uniform float uHeight;
uniform float uMaxRadius;
uniform int uTaps;
uniform vec4 uShape;
uniform float uAngle;
uniform float uAspect;
uniform vec4 uRegion;
#define GOLDEN 2.39996323

// Blur radius in pixels of the full-size frame.
float radiusAt(vec2 uv) {
  vec2 p = (uv * uRegion.xy + uRegion.zw - uShape.xy) * vec2(uAspect, 1.0);
  float k;
#if MODE == 1
  k = smoothstep(uShape.z, uShape.z + 0.75, length(p));
#elif MODE == 2
  k = smoothstep(uShape.z - 0.5, uShape.z + 0.6, dot(p, vec2(cos(uAngle), sin(uAngle))));
#else
  k = smoothstep(uShape.z * 0.5, uShape.z * 0.5 + 0.45, abs(dot(p, vec2(-sin(uAngle), cos(uAngle)))));
#endif
  return min(k * uShape.w * uHeight, uMaxRadius);
}

void main() {
  float radius = radiusAt(vUv);
  float taps = float(uTaps);
#ifdef FILL
  float reach = radius * min(0.5, 2.0 / sqrt(taps));
#else
  float reach = radius;
#endif
  vec4 sum = textureLod(tColor, vUv, 0.0);
  float total = 1.0;
  if (reach > 0.3) for (int i = 0; i < uTaps; i++) {
    float q = (float(i) + 0.5) / taps;
    float a = float(i) * GOLDEN;
#ifdef FILL
    float w = 1.0 - q;
#else
    float w = 1.0;
#endif
    sum += textureLod(tColor, vUv + vec2(cos(a), sin(a)) * sqrt(q) * reach * uTexel, 0.0) * w;
    total += w;
  }
  outColor = sum / total;
  outMask = vec4(smoothstep(0.35, 1.4, radius));
}
`

/** A backdrop is a colour somebody picked, so it has to come out of the curve unchanged. A MOVING one glows as well. */
export const UNDEVELOP = /* glsl */ `
uniform sampler2D tInput;
${UNDEVELOPED}
void main() {
  vec4 c = texelFetch(tInput, ivec2(gl_FragCoord.xy), 0);
#ifdef MOVING
  c.rgb = natural(max(c.rgb, 0.0));
#endif
  outColor = vec4(undeveloped(c.rgb), c.a);
}
`

/**
 * Puts the scene over the backdrop. With LENS it blends in the lens blur first.
 * With MEAN the result goes straight into the running mean of the sub-samples:
 * new = previous + (sample - previous) * weight.
 */
export const COMPOSITE = /* glsl */ `
uniform sampler2D tBackground;
uniform sampler2D tScene;
uniform vec4 uRegion;
uniform vec3 uRayMiddle, uRayRight, uRayUp;
${WALL_LIGHT_PARS}
${UNDEVELOPED}
#ifdef LENS
${FOCUSED}
#endif
#ifdef MEAN
uniform sampler2D tPrevious;
uniform float uWeight;
#endif
void main() {
  vec4 s = texelFetch(tScene, ivec2(gl_FragCoord.xy), 0);
#ifdef LENS
  s = focused(s);
#endif
  s.a = clamp(s.a, 0.0, 1.0);
  vec2 at = vUv * uRegion.xy + uRegion.zw;
  vec4 back = texture(tBackground, at);
  vec3 light = wallLight(uRayMiddle + uRayRight * (at.x * 2.0 - 1.0) + uRayUp * (at.y * 2.0 - 1.0));
  if (light != vec3(1.0)) back.rgb *= dimmed(back.rgb, light);
  outColor = s + back * (1.0 - s.a);
#ifdef MEAN
  vec4 before = uWeight < 1.0 ? texelFetch(tPrevious, ivec2(gl_FragCoord.xy), 0) : vec4(0.0);
  // One broken sub-sample must not poison the average, and a negative one may not eat its neighbours.
  if (any(isnan(outColor)) || any(isinf(outColor))) outColor = before;
  outColor = mix(before, clamp(outColor, vec4(0.0), vec4(64.0, 64.0, 64.0, 1.0)), uWeight);
#endif
}
`

export const MIX_BLUR = /* glsl */ `
uniform sampler2D tSharp;
uniform sampler2D tBlur;
uniform sampler2D tMask;
void main() { outColor = mix(texture(tSharp, vUv), texture(tBlur, vUv), texture(tMask, vUv).r); }
`

/** Fades from one picture to another. */
export const FADE = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tOther;
uniform float uFade;
void main() {
  outColor = texture(tInput, vUv);
  if (uFade > 0.0) outColor = mix(outColor, texture(tOther, vUv), uFade);
}
`

export const COPY = /* glsl */ `
uniform sampler2D tInput;
void main() { outColor = texture(tInput, vUv); }
`

export const BLOOM_PREFILTER = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uThreshold;
void main() {
  vec3 c = vec3(0.0);
  float w = 0.0;
  // Karis average keeps single hot pixels from flickering.
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 s = min(texture(tInput, vUv + vec2(x, y) * uTexel).rgb, vec3(32.0));
    float k = 1.0 / (1.0 + max(s.r, max(s.g, s.b)));
    c += s * k; w += k;
  }
  c /= w;
  float l = max(c.r, max(c.g, c.b));
  // Starts well above a white backdrop, which would lay a veil over everything in front of it.
  float knee = max(uThreshold * 0.3, 1e-3);
  float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee);
  outColor = vec4(c * max(soft, l - uThreshold) / max(l, 1e-4), 1.0);
}
`

export const BLOOM_DOWN = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
vec3 s(float x, float y) { return texture(tInput, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 0.125;
  c += (s(-1.0, 1.0) + s(1.0, 1.0) + s(-1.0, -1.0) + s(1.0, -1.0)) * 0.125;
  c += (s(-2.0, 2.0) + s(2.0, 2.0) + s(-2.0, -2.0) + s(2.0, -2.0)) * 0.03125;
  c += (s(0.0, 2.0) + s(0.0, -2.0) + s(2.0, 0.0) + s(-2.0, 0.0)) * 0.0625;
  outColor = vec4(c, 1.0);
}
`

export const BLOOM_UP = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tBase;
uniform vec2 uTexel;
uniform float uRadius;
vec3 s(float x, float y) { return texture(tInput, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 4.0;
  c += (s(-1.0, 0.0) + s(1.0, 0.0) + s(0.0, 1.0) + s(0.0, -1.0)) * 2.0;
  c += s(-1.0, 1.0) + s(1.0, 1.0) + s(-1.0, -1.0) + s(1.0, -1.0);
  outColor = vec4(mix(texture(tBase, vUv).rgb, c / 16.0, uRadius), 1.0);
}
`

/** Everything that happens after light leaves the lens. Outputs encoded sRGB, premultiplied. */
export const GRADE = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tBloom;
uniform vec2 uResolution;
uniform float uBloom;
uniform float uHalation;
uniform float uExposure;
uniform int uTone;
uniform float uContrast;
uniform float uSaturation;
uniform vec2 uBalance;
uniform vec2 uVignette;
uniform vec2 uGrain;
uniform float uChromatic;
uniform float uSeed;
uniform vec4 uRegion;
uniform vec4 uPlace;
uniform vec2 uOrigin;
${COMMON}

// Lens effects need to know where a pixel sits in the whole frame, which a tile only covers in part.
vec4 source(vec2 uv) { return texture(tInput, (uv - uRegion.zw) / uRegion.xy); }

${FILM}
vec3 toneFilmic(vec3 c) {
  c *= 0.72;
  const mat3 i = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 o = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = i * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(o * c * 1.06, 0.0, 1.0);
}

vec3 tone(vec3 c) {
  if (uTone == 1) return toneFilmic(c);
  if (uTone == 2) {
    c = natural(c);
    float l = luma(c);
    c = max(mix(vec3(l), c, 1.14), 0.0);
    vec3 e = sqrt(clamp(c, 0.0, 1.0));
    e = mix(e, e * e * (3.0 - 2.0 * e), 0.45);
    return e * e;
  }
  if (uTone == 3) return clamp(c, 0.0, 1.0);
  if (uTone == 4) return photo(c);
  return natural(c);
}

void main() {
  vec2 uv = vUv * uPlace.xy + uPlace.zw;
  vec2 pixel = gl_FragCoord.xy + uOrigin;
  vec2 q = uv - 0.5;
  vec4 src;
  if (uChromatic > 0.0) {
    vec2 d = q * dot(q, q) * uChromatic * 0.06;
    src = source(uv);
    vec3 acc = vec3(0.0), w = vec3(0.0);
    for (int i = 0; i < 7; i++) {
      float t = float(i) / 6.0;
      vec3 k = vec3(smoothstep(0.35, 1.0, t), 1.0 - abs(t - 0.5) * 2.0, smoothstep(0.65, 0.0, t)) + 1e-3;
      acc += source(uv - d * (t * 2.0 - 1.0)).rgb * k;
      w += k;
    }
    src.rgb = acc / w;
  } else {
    src = source(uv);
  }
  vec3 c = src.rgb;
  float a = clamp(src.a, 0.0, 1.0);
  if (uBloom > 0.0 || uHalation > 0.0) {
    vec3 b = texture(tBloom, uv).rgb;
    c += b * uBloom;
    c += b * vec3(1.0, 0.22, 0.05) * uHalation;
    a = clamp(a + luma(b) * (uBloom + uHalation) * (1.0 - a), 0.0, 1.0);
  }
  c *= exp2(uExposure);
  c *= vec3(1.0 + uBalance.x * 0.22 + uBalance.y * 0.06, 1.0 - uBalance.y * 0.12, 1.0 - uBalance.x * 0.22 + uBalance.y * 0.06);

  // Grade un-premultiplied so edges on transparent exports stay clean.
  vec3 u = a > 1e-4 ? c / a : vec3(0.0);
  u = tone(max(u, 0.0));
  float l = luma(u);
  u = max(mix(vec3(l), u, 1.0 + uSaturation), 0.0);
  vec3 e = toSrgb(u);
  if (uContrast != 0.0) {
    vec3 s = e * e * (3.0 - 2.0 * e);
    e = uContrast > 0.0 ? mix(e, s, uContrast) : mix(e, vec3(0.5) + (e - 0.5) * 0.5, -uContrast);
  }
  if (uVignette.x > 0.0) {
    vec2 p = q * vec2(uResolution.x / uResolution.y, 1.0);
    float r = length(p) / length(vec2(uResolution.x / uResolution.y, 1.0) * 0.5);
    // A white studio background stays white into the corners.
    float white = pow(min(luma(e), 1.0), 12.0);
    e *= 1.0 - uVignette.x * (1.0 - white) * smoothstep(1.0 - uVignette.y, 1.15, r);
  }
  if (uGrain.x > 0.0) {
    vec2 cell = pixel / uGrain.y;
    float n = hash12(floor(cell) + uSeed * 61.7) + hash12(floor(cell) + 113.0 + uSeed * 37.1) - 1.0;
    float weight = 0.35 + 0.65 * (1.0 - abs(2.0 * luma(e) - 1.0));
    e += n * uGrain.x * 0.16 * weight;
  }
  // Triangular dither: no banding in soft gradients, even at 8 bits.
  float n1 = hash12(pixel + uSeed);
  float n2 = hash12(pixel + 71.0 + uSeed);
  e += (n1 + n2 - 1.0) / 255.0;
  outColor = vec4(clamp(e, 0.0, 1.0) * a, a);
}
`

/**
 * How the two sides of a transition move. Both go the same way, so it reads as one camera that goes through: the first
 * comes closer faster and faster, the second arrives from further back, and they change places when both are fastest.
 * Blur on one row, or away from the middle, takes two passes: a few steps between each two of the wide ones leave
 * neither grain nor stripes.
 */
const PASSAGE = /* glsl */ `
#define WHIP 3
#define THROUGH 5
#define FINE 8
uniform float uMix;
uniform int uType;
const float TAPS[2] = float[2](24.0, 16.0);
/** Sizes grow by ratio, so these are logarithms: 1.6 for the first at the end of the change, 0.7 for the second halfway. */
const float PUSH = 1.44;
float changed() { return uType == THROUGH ? smoothstep(0.425, 0.575, uMix) : smoothstep(0.35, 0.65, uMix); }
/** Width of the blur: a share of the picture across, or of its size. */
float smear() {
  if (uType == WHIP) return sin(uMix * PI) * 0.35;
  return 0.24 * mix(uMix, 1.0 - uMix, changed());
}
/** Past its edge a picture goes on as in a mirror. */
vec2 mirrored(vec2 uv) { return 1.0 - abs(1.0 - mod(uv, 2.0)); }
vec2 sized(vec2 uv, float by) { return mirrored((uv - 0.5) * exp(-by) + 0.5); }
vec2 aside(vec2 uv, float by) { return clamp(uv + vec2(by, 0.0), 0.001, 0.999); }
`

export const TRANSITION = /* glsl */ `
uniform sampler2D tFrom;
uniform sampler2D tTo;
uniform vec3 uColor;
uniform float uAspect;
${COMMON}
${PASSAGE}
/** Both sides where they are, blurred across one step of the second pass. */
vec4 joined() {
  bool through = uType == THROUGH;
  float gap = smear() / TAPS[through ? 1 : 0];
  vec4 from = vec4(0.0);
  vec4 to = vec4(0.0);
  for (int i = 0; i < FINE; i++) {
    float by = ((float(i) + 0.5) / float(FINE) - 0.5) * gap;
    from += texture(tFrom, through ? sized(vUv, PUSH * uMix * uMix + by) : aside(vUv, by));
    to += texture(tTo, through ? sized(vUv, by - PUSH * (1.0 - uMix) * (1.0 - uMix)) : aside(vUv, by));
  }
  return mix(from, to, changed()) / float(FINE);
}
void main() {
  float k = uMix * uMix * (3.0 - 2.0 * uMix);
  if (uType == 1) {
    outColor = mix(texture(tFrom, vUv), texture(tTo, vUv), k);
  } else if (uType == 2) {
    vec4 solid = vec4(uColor, 1.0);
    outColor = uMix < 0.5 ? mix(texture(tFrom, vUv), solid, smoothstep(0.0, 1.0, uMix * 2.0))
                          : mix(solid, texture(tTo, vUv), smoothstep(0.0, 1.0, uMix * 2.0 - 1.0));
  } else if (uType == 4) {
    float x = vUv.x + k;
    outColor = x < 1.0 ? texture(tFrom, vec2(vUv.x + k * 0.35, vUv.y)) * (1.0 - 0.35 * k) : texture(tTo, vec2(x - 1.0, vUv.y));
  } else {
    outColor = joined();
  }
}
`

/** The second pass, over what the first one joined. */
export const SMEAR = /* glsl */ `
uniform sampler2D tJoined;
${COMMON}
${PASSAGE}
void main() {
  bool through = uType == THROUGH;
  float taps = TAPS[through ? 1 : 0];
  float amount = smear();
  vec4 c = vec4(0.0);
  for (float i = 0.5; i < taps; i++) {
    float by = (i / taps - 0.5) * amount;
    c += texture(tJoined, through ? sized(vUv, by) : aside(vUv, by));
  }
  outColor = c / taps;
}
`
