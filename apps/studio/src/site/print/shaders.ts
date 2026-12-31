/**
 * The passes that put a photograph back together. Colour is linear and
 * premultiplied until the last one. The formulas are the studio's own: lens
 * blur from `core/camera.ts`, paper from `engine/sets/kit/surface-shader.ts`
 * and the tone curve from `engine/pipeline/shaders.ts`.
 */

export const TRIANGLE = /* glsl */ `#version 300 es
in vec2 corner;
out vec2 vUv;
void main() { vUv = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }`

const PARS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 outColor;
#define GOLDEN 2.39996323
`

const LENS = /* glsl */ `
/** x: strength, y: distance in focus, z: depth that stays sharp around it. */
uniform vec3 uFocus;
uniform float uAspect;
uniform float uHeight;
uniform int uTaps;
/** Blur as a share of frame height, from one over the depth. */
float blurOf(float inverse) {
  float beyond = max(0.0, abs(1.0 - uFocus.y * inverse) - uFocus.z * 0.5 * inverse);
  return min(beyond * uFocus.x * 0.02, 0.14);
}
/** Offset of one tap on the aperture, in frame units from -1 to 1. */
vec2 tap(int i, float radius) {
  float r = sqrt((float(i) + 0.5) / float(uTaps)) * radius * 2.0;
  float a = float(i) * GOLDEN;
  return vec2(cos(a) * r / uAspect, sin(a) * r);
}
/** How far apart the taps are in pixels, which decides how smooth a picture they should read. */
float spacing(float radius) { return max(1.0, radius * uHeight * 1.9 / sqrt(float(uTaps))); }
`

/** Fades between two positions of the light, adds what the paper throws back and files the outline in alpha. */
export const EXPOSE = /* glsl */ `${PARS}
uniform sampler2D tFrom;
uniform sampler2D tTo;
uniform sampler2D tBounce;
uniform sampler2D tMatte;
uniform float uMix;
/** The light of the paper next to that of white paper. */
uniform vec3 uGlow;
void main() {
  vec3 lit = mix(texture(tFrom, vUv).rgb, texture(tTo, vUv).rgb, uMix);
  outColor = vec4(lit + texture(tBounce, vUv).rgb * uGlow, texture(tMatte, vUv).r);
}`

export const SHADOW_VERTEX = /* glsl */ `#version 300 es
in vec2 corner;
uniform vec3 uArea;
void main() { gl_Position = vec4((corner - uArea.xy) / uArea.z, 0.0, 1.0); }`

/** One direction of the light. \`shadow.ts\` says why it is three steps. */
export const SHADOW = /* glsl */ `#version 300 es
precision mediump float;
out vec4 outColor;
void main() { outColor = vec4(3.0 / 255.0); }`

export const GROUND = /* glsl */ `${PARS}
${LENS}
uniform vec3 uEye;
uniform mat3 uRays;
uniform float uGround;
uniform vec3 uPaper;
uniform sampler2D tShadow;
/** Centre and half extent of the shadow map on the ground. */
uniform vec3 uArea;
/** x: strength of the shadow, y: of the shade at the contact, z: share of the light that comes from the lamp. */
uniform vec3 uShade;
/** Slopes below the horizon between which the paper melts into the backdrop. */
uniform vec2 uHorizon;
/** x: how bright the paper is next to the backdrop, y: how much of the room it mirrors. */
uniform vec2 uSurface;
/** Towards the lamp. */
uniform vec3 uLamp;

float hash1(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float softNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash1(i), hash1(i + vec2(1.0, 0.0)), f.x), mix(hash1(i + vec2(0.0, 1.0)), hash1(i + 1.0), f.x), f.y);
}
/** Roughness of the matte surface, to the fourth power. */
#define ROUGH 0.255
vec2 groundAt(vec2 at) {
  vec3 ray = uRays * vec3(at, 1.0);
  return uEye.xz + ray.xz * ((uGround - uEye.y) / min(ray.y, -1e-4));
}
float lightAt(vec2 at, float smoother) {
  vec2 uv = (groundAt(at) - uArea.xy) / uArea.z * 0.5 + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 1.0;
  vec4 s = 1.0 - textureLod(tShadow, uv, smoother);
  vec2 edge = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - uv);
  float key = 1.0 - (1.0 - s.r * s.g) * edge.x * edge.y * uShade.x;
  float sky = 1.0 - (1.0 - s.b * s.a) * edge.x * edge.y * uShade.y;
  return mix(sky * mix(1.0, key, 0.55), key, uShade.z);
}
/** The lamp mirrored in rough paper, which is what lifts it when the light comes from behind. */
float sheen(vec3 toEye) {
  vec3 halfway = normalize(uLamp + toEye);
  float nh = halfway.y, nl = uLamp.y, nv = max(toEye.y, 1e-3);
  float d = nh * nh * (ROUGH - 1.0) + 1.0;
  float v = 0.5 / (nl * sqrt(ROUGH + (1.0 - ROUGH) * nv * nv) + nv * sqrt(ROUGH + (1.0 - ROUGH) * nl * nl));
  float f = 0.0375 + 0.9625 * exp2((-5.55473 * dot(toEye, halfway) - 6.98316) * dot(toEye, halfway));
  return f * v * ROUGH / (d * d) * uShade.z;
}
void main() {
  vec2 at = vUv * 2.0 - 1.0;
  vec3 ray = uRays * vec3(at, 1.0);
  outColor = vec4(uPaper, 1.0);
  if (ray.y > -1e-4) return;
  float inverse = ray.y / (uGround - uEye.y);
  float radius = blurOf(inverse);
  vec2 texel = (groundAt(at + vec2(2.0 / (uHeight * uAspect), 0.0)) - groundAt(at)) / uArea.z * 0.5 * float(textureSize(tShadow, 0).x);
  float smoother = max(0.0, log2(length(texel) * spacing(radius)));
  float light = 0.0;
  if (radius * uHeight < 0.5) light = lightAt(at, smoother);
  else {
    for (int i = 0; i < uTaps; i++) light += lightAt(at + tap(i, radius), smoother);
    light /= float(uTaps);
  }
  vec2 xz = groundAt(at);
  float clouds = 0.955 + 0.05 * softNoise(xz * 0.31) + 0.04 * softNoise(xz * 0.83 + 4.0);
  float cover = smoothstep(uHorizon.x, uHorizon.y, -ray.y / max(length(ray.xz), 1e-4));
  outColor.rgb = light * (uPaper * mix(1.0, clouds * uSurface.x, cover) + (uSurface.y + sheen(-normalize(ray))) * cover);
}`

export const BODY = /* glsl */ `${PARS}
${LENS}
uniform sampler2D tPlate;
uniform sampler2D tScreen;
/** From the frame to the plate, for up to two planes the body is made of. */
uniform mat3 uPlate[2];
uniform mat3 uPanel;
uniform vec3 uInverse[2];
uniform int uPlanes;
/** Part of the plate that shows this body. */
uniform vec4 uBox;
/** 1 where the first plane carries a screen. */
uniform float uScreen;
/** Room around the picture in the screen texture. */
uniform vec2 uMargin;

vec2 flat2(vec3 v) { return v.xy / v.z; }
int nearest(vec3 at) { return uPlanes > 1 && dot(uInverse[1], at) > dot(uInverse[0], at) ? 1 : 0; }

void main() {
  vec3 at = vec3(vUv * 2.0 - 1.0, 1.0);
  int own = nearest(at);
  float radius = blurOf(dot(uInverse[own], at));
  bool sharp = radius * uHeight < 0.5;
  // Reading a smoother version of the picture fills the gaps between taps. Where nothing is blurred, letters want one
  // that is a little sharper than their size on the display asks for.
  float reach = sharp ? 0.7 : spacing(radius);
  vec3 stepX = vec3(2.0 / (uHeight * uAspect), 0.0, 0.0), stepY = vec3(0.0, 2.0 / uHeight, 0.0);
  vec2 plateX[2], plateY[2];
  for (int i = 0; i < 2; i++) {
    vec2 center = flat2(uPlate[i] * at);
    plateX[i] = (flat2(uPlate[i] * (at + stepX)) - center) * reach;
    plateY[i] = (flat2(uPlate[i] * (at + stepY)) - center) * reach;
  }
  // Most of the frame is too far away for this body to blur into it.
  vec2 middle = flat2(uPlate[own] * at);
  vec2 far = (abs(plateX[own]) + abs(plateY[own])) / reach * (radius * uHeight + 1.0);
  outColor = vec4(0.0);
  if (any(lessThan(middle, uBox.xy - far)) || any(greaterThan(middle, uBox.zw + far))) return;
  vec2 panel = flat2(uPanel * at);
  vec2 panelX = (flat2(uPanel * (at + stepX)) - panel) * reach;
  vec2 panelY = (flat2(uPanel * (at + stepY)) - panel) * reach;

  vec4 sum = vec4(0.0);
  int taps = sharp ? 1 : uTaps;
  for (int i = 0; i < taps; i++) {
    vec3 p = sharp ? at : at + vec3(tap(i, radius), 0.0);
    int k = nearest(p);
    vec3 place = uPlate[k] * p;
    vec2 uv = place.xy / place.z;
    if (place.z <= 0.0 || any(lessThan(uv, uBox.xy)) || any(greaterThan(uv, uBox.zw))) continue;
    // Plates are exposed one stop down, so that highlights keep their shape.
    vec4 c = textureGrad(tPlate, uv, plateX[k], plateY[k]) * vec4(2.0, 2.0, 2.0, 1.0);
    if (uScreen > 0.5 && k == 0) {
      vec2 s = flat2(uPanel * p) * (1.0 - 2.0 * uMargin) + uMargin;
      if (s == clamp(s, 0.0, 1.0)) c.rgb += textureGrad(tScreen, s, panelX, panelY).rgb * c.a;
    }
    sum += c;
  }
  outColor = sum / float(taps);
}`

export const PRESENT = /* glsl */ `${PARS}
uniform sampler2D tFrame;
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 tone(vec3 c) {
  const float a = 0.8;
  float m = max(c.r, max(c.g, c.b));
  if (m <= a) return c;
  float t = (m - a) / (1.0 - a);
  float k = a + (1.0 - a) * t / pow(1.0 + t * t * t, 1.0 / 3.0);
  return mix(c * (k / m), vec3(k), 1.0 - 1.0 / (1.0 + 0.12 * max(m - 1.0, 0.0)));
}
void main() {
  vec3 c = clamp(tone(texture(tFrame, vUv).rgb), 0.0, 1.0);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  c += (hash12(gl_FragCoord.xy) + hash12(gl_FragCoord.xy + 71.0) - 1.0) / 255.0;
  outColor = vec4(c, 1.0);
}`
