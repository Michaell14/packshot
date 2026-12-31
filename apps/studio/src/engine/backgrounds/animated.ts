import { BACKDROP_LOOP_SECONDS, type Background } from '@packshot/core'
import * as THREE from 'three'
import { Fullscreen } from '../pipeline/fullscreen'
import { FROM_OKLAB, toOklab } from './oklab'
import { BACKDROPS } from './presets'

const MAX_COLORS = 5

/**
 * What every preset can use. A preset defines `vec3 shade(vec2 p)`, where `p`
 * has its origin in the centre of the frame, y up, and a frame height of 1.
 *
 * Time only ever enters as `uPhase`, which runs from 0 to 2 pi. Motion built
 * from whole multiples of it closes into a perfect loop.
 */
const COMMON = /* glsl */ `
#define TAU 6.28318530718
uniform vec2 uResolution;
uniform float uPhase;
uniform float uScale;
uniform float uIntensity;
uniform float uGain;
uniform uint uSeed;
uniform vec3 uLab[${MAX_COLORS}];
uniform int uCount;
${FROM_OKLAB}

vec3 blend(float t, int from) {
  float x = clamp(t, 0.0, 1.0) * float(uCount - 1 - from);
  int i = min(int(x), uCount - 2);
  return fromOklab(mix(uLab[from + i], uLab[min(from + i + 1, uCount - 1)], smoothstep(0.0, 1.0, x - float(i))));
}
// 0..1 across the whole palette.
vec3 ramp(float t) { return blend(t, 0); }
// 0..1 across every colour but the first, which is the base.
vec3 accent(float t) { return blend(t, 1); }
vec3 base() { return fromOklab(uLab[0]); }

vec2 turn(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

uint scramble(ivec2 v) {
  uint h = uint(v.x) * 0x9E3779B1u ^ uint(v.y) * 0x85EBCA77u ^ uSeed;
  h = (h ^ (h >> 15)) * 0xC2B2AE3Du;
  return h ^ (h >> 13);
}
float rand(vec2 cell) { return float(scramble(ivec2(cell)) >> 8) / 16777216.0; }
vec2 rand2(vec2 cell) {
  uint h = scramble(ivec2(cell));
  return vec2(h & 0xFFFFu, h >> 16) / 65536.0;
}

// Slope at one lattice point, turned by the phase. Half of them turn the other way.
vec2 slopeAt(vec2 cell, vec2 spin) {
  uint h = scramble(ivec2(cell));
  vec2 g = vec2(h & 0xFFFu, (h >> 12) & 0xFFFu) / 1575.0 - 1.3;
  float s = (h >> 31) == 0u ? spin.y : -spin.y;
  return vec2(spin.x * g.x - s * g.y, s * g.x + spin.x * g.y);
}
// Gradient noise, about -0.7..0.7, with its derivative in yz. The gradients
// themselves turn with a, so the pattern churns in place and is back where it
// began after one loop.
vec3 flowd(vec2 p, float a) {
  vec2 spin = vec2(cos(a), sin(a));
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = slopeAt(i, spin), gb = slopeAt(i + vec2(1.0, 0.0), spin);
  vec2 gc = slopeAt(i + vec2(0.0, 1.0), spin), gd = slopeAt(i + 1.0, spin);
  float va = dot(ga, f), vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0)), vd = dot(gd, f - 1.0);
  float k = va - vb - vc + vd;
  return vec3(va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k,
              mix(mix(ga, gb, u.x), mix(gc, gd, u.x), u.y) + du * (u.yx * k + vec2(vb, vc) - va));
}
float flow(vec2 p, float a) { return flowd(p, a).x; }
float flow(vec2 p) { return flowd(p, uPhase).x; }
// The same along a line, for ridges and edges. The row picks an independent curve.
vec2 wave(float x, float row) {
  vec2 spin = vec2(cos(uPhase), sin(uPhase));
  float i = floor(x), f = x - i;
  float u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float ga = 1.3 * slopeAt(vec2(i, row), spin).x, gb = 1.3 * slopeAt(vec2(i + 1.0, row), spin).x;
  float va = ga * f, vb = gb * (f - 1.0);
  return vec2(mix(va, vb, u), mix(ga, gb, u) + 30.0 * f * f * (f * (f - 2.0) + 1.0) * (vb - va));
}
`

const MAIN = /* glsl */ `
void main() {
  vec2 p = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0) / uScale;
  outColor = vec4(max(shade(p), 0.0) * uGain, 1.0);
}
`

export function createAnimated() {
  const uniforms = {
    uResolution: { value: new THREE.Vector2() },
    uPhase: { value: 0 },
    uScale: { value: 1 },
    uIntensity: { value: 1 },
    uGain: { value: 1 },
    uSeed: { value: 0 },
    uLab: { value: Array.from({ length: MAX_COLORS }, () => new THREE.Vector3()) },
    uCount: { value: 2 },
  }
  // Compiled the first time a preset is shown. All programs share one set of uniforms.
  const programs = new Map<string, Fullscreen<typeof uniforms>>()

  return {
    set(b: Background, width: number, height: number, time: number) {
      const a = b.animated
      const id = a.preset in BACKDROPS ? a.preset : 'aurora'
      const { glsl, scale } = BACKDROPS[id]
      let pass = programs.get(id)
      if (!pass) programs.set(id, (pass = new Fullscreen(`${COMMON}\n${glsl}\n${MAIN}`, uniforms)))
      uniforms.uResolution.value.set(width * scale, height * scale)
      uniforms.uPhase.value = ((time * a.speed) / BACKDROP_LOOP_SECONDS % 1) * Math.PI * 2
      uniforms.uScale.value = a.scale
      uniforms.uIntensity.value = a.intensity
      uniforms.uGain.value = b.brightness
      uniforms.uSeed.value = Math.round(a.seed * 7919) >>> 0
      uniforms.uCount.value = a.colors.length
      a.colors.forEach((c, i) => toOklab(c, uniforms.uLab.value[i]))
      return { pass, scale }
    },
    dispose() {
      for (const p of programs.values()) p.dispose()
    },
  }
}
