import type { GlassLayer, Shot } from '@packshot/core'
import * as THREE from 'three'
import { BICUBIC } from '../backgrounds/blur'
import { BOX_VERTEX, ENCODE, Quad, boxUniforms } from './quad'
import { BOX_SHADOW, castShadow, towardsLight } from './shadow'

/**
 * Liquid glass. The pane is a slab with a curved rim: its height follows a
 * superellipse from the edge to a flat top. A ray going straight in refracts
 * at that surface and lands some way towards the middle, so the rim squeezes
 * and bends what lies behind while the centre leaves it alone.
 *
 * All lengths are frame pixels, all colour is linear until the last line.
 */
const FRAGMENT = /* glsl */ `
in vec2 vLocal;
in vec2 vUv;
uniform vec2 uFrame;
uniform vec2 uHalf;
uniform vec2 uTurn;
uniform sampler2D tUnder;
uniform sampler2D tFrost;
uniform float uFrosted;
uniform float uFrost;
uniform float uRadius;
uniform float uBevel;
uniform float uCorner;
uniform float uDepth;
uniform float uDispersion;
uniform vec3 uTint;
uniform float uTintAmount;
uniform float uHighlight;
uniform float uHairline;
uniform vec2 uLight;
uniform float uSoft;
uniform float uOpacity;
#define TAPS 9
${BICUBIC}
${BOX_SHADOW}
${ENCODE}

vec4 under(vec2 uv) {
  vec4 c = texture(tUnder, uv);
  return uEncode > 0.5 && c.a > 0.0 ? vec4(toLinear(c.rgb / c.a) * c.a, c.a) : c;
}

// What is behind the glass at a point of its own plane.
vec4 behind(vec2 p) {
  vec2 d = vec2(uTurn.x * p.x - uTurn.y * p.y, uTurn.y * p.x + uTurn.x * p.y);
  vec2 uv = vUv + vec2(d.x, -d.y) / uFrame;
  uv = 1.0 - abs(1.0 - abs(uv));
  return uFrosted > 0.5 ? bicubic(tFrost, uv) : under(uv);
}

// How far up the bevel a point is, 1 at the edge and 0 on the flat top, and which way is out.
vec3 rimAt(vec2 p, vec3 box) {
  if (uCorner <= 2.0) return vec3(clamp(1.0 + box.x / uBevel, 0.0, 1.0), box.yz);
  // A bevel wider than the corner radius would show a mitre. A superellipse turns the corner smoothly.
  vec2 k = clamp(1.0 - (uHalf - abs(p)) / uBevel, 0.0, 1.0);
  vec2 kn = pow(k, vec2(uCorner));
  float r = pow(kn.x + kn.y, 1.0 / uCorner);
  return vec3(min(r, 1.0), normalize(pow(k, vec2(uCorner - 1.0)) + 1e-6) * sign(p));
}

void main() {
  vec4 base = texelFetch(tUnder, ivec2(gl_FragCoord.xy), 0);

  float shade = boxShadow(vLocal, uHalf, uRadius) * uOpacity;
  vec4 ground = vec4(base.rgb * (1.0 - shade), base.a + shade * (1.0 - base.a));

  vec3 box = roundedBox(vLocal, uHalf, uRadius);
  float cover = clamp(0.5 - box.x / uSoft, 0.0, 1.0) * uOpacity;
  if (cover <= 0.0) {
    outColor = ground;
    return;
  }

  vec3 bevel = rimAt(vLocal, box);
  float r = bevel.x, r3 = r * r * r;
  vec2 outward = bevel.yz;
  float slope = r3 / pow(max(1.0 - r3 * r, 0.004), 0.75);
  vec3 n = normalize(vec3(outward * slope, 1.0));
  vec3 ray = refract(vec3(0.0, 0.0, -1.0), n, 1.0 / 1.5);
  vec2 bend = ray.xy / -ray.z * uDepth;

  vec4 c;
  float shift = length(bend) * uDispersion;
  if (shift < 0.4) c = behind(bend);
  else {
    // Short waves bend more. Each tap stands for one band of the spectrum.
    vec4 sum = vec4(0.0);
    vec4 total = vec4(0.0);
    for (int i = 0; i < TAPS; i++) {
      float w = (float(i) + 0.5) / float(TAPS);
      vec4 band = vec4(smoothstep(0.62, 0.1, w), max(1.0 - abs(w - 0.5) * 3.0, 0.0), smoothstep(0.38, 0.9, w), 1.0);
      sum += behind(bend * (1.0 + uDispersion * (w - 0.5))) * band;
      total += band;
    }
    c = sum / total;
  }

  // Frosted panes scatter light, which reads as a little more colour in the blur.
  float grey = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  c.rgb = max(mix(vec3(grey), c.rgb, 1.0 + 0.25 * uFrost), 0.0);
  // Tint in a perceptual space, so a few percent look the same on black and on white.
  float a = mix(c.a, 1.0, uTintAmount);
  vec3 body = c.a > 1e-4 ? c.rgb / c.a : uTint;
  body = mix(sqrt(body), sqrt(uTint), uTintAmount / max(a, 1e-4));
  c = vec4(body * body * a, a);

  float facing = dot(outward, uLight);
  float lit = max(facing, 0.0), away = max(-facing, 0.0);
  float fresnel = r3 * r * (1.0 - n.z);
  float calm = 1.0 / uSoft;
  // Light enters on the near side, crosses the slab and leaves through the far rim.
  c.rgb *= 1.0 - 0.32 * uShadow.w * r3 * (0.35 + 0.65 * lit);
  float rim = smoothstep(-uHairline * 1.6, -uHairline * 0.4, box.x);
  float glint = rim * calm * (0.1 + 1.0 * lit * lit + 0.7 * away * away * away);
  float glow = fresnel * (0.1 + 0.5 * lit * lit + 0.34 * away * away);
  float shine = clamp((glint + glow) * uHighlight, 0.0, 1.0);
  c = mix(c, vec4(1.0), shine);

  vec4 glass = encode(c);
  if (uFrosted > 0.5) {
    // A blurred backdrop is smoother than eight bits can show.
    vec2 k = floor(gl_FragCoord.xy);
    float noise = fract(52.9829189 * fract(dot(k, vec2(0.06711056, 0.00583715))));
    glass.rgb += (noise - 0.5) / 255.0 * uEncode * glass.a;
  }
  outColor = mix(ground, glass, cover);
}
`

export function createGlass() {
  const uniforms = {
    ...boxUniforms(),
    tUnder: { value: null as THREE.Texture | null },
    tFrost: { value: null as THREE.Texture | null },
    uFrosted: { value: 0 },
    uFrost: { value: 0 },
    uRadius: { value: 0 },
    uBevel: { value: 1 },
    /** Exponent of the superellipse that follows the corner. 2 is a circle. */
    uCorner: { value: 2 },
    uDepth: { value: 0 },
    uDispersion: { value: 0 },
    uTint: { value: new THREE.Color() },
    uTintAmount: { value: 0 },
    uHighlight: { value: 0 },
    uHairline: { value: 1 },
    /** Towards the light, in the plane of the pane, y down. */
    uLight: { value: new THREE.Vector2(0, -1) },
    /** Offset, standard deviation and strength. */
    uShadow: { value: new THREE.Vector4() },
    uSoft: { value: 1 },
    uOpacity: { value: 1 },
    uEncode: { value: 0 },
  }
  const quad = new Quad(BOX_VERTEX, FRAGMENT, uniforms, true)
  return {
    uniforms,
    /** `soft` is the layer's own blur in pixels. */
    prepare(l: GlassLayer, shot: Shot, height: number, soft: number, half: THREE.Vector2) {
      const u = uniforms
      half.set(l.w, l.h).multiplyScalar(height / 2)
      const side = Math.min(half.x, half.y)
      u.uRadius.value = l.radius * side
      u.uBevel.value = Math.max(1, side * (0.08 + 0.92 * l.bevel))
      const round = Math.max(0.04, u.uRadius.value / u.uBevel.value)
      u.uCorner.value = round < 1 ? Math.LN2 / -Math.log(1 - 0.2929 * round) : 2
      u.uDepth.value = side * l.refraction * 1.1
      u.uDispersion.value = l.dispersion * 0.5
      u.uTint.value.set(l.tint)
      u.uTintAmount.value = l.tintAmount
      u.uHighlight.value = l.highlight
      u.uHairline.value = Math.max(1, height * 0.0013)
      u.uFrost.value = l.frost
      u.uSoft.value = 1 + soft * 2.5
      u.uOpacity.value = l.opacity

      // The rim answers to the key light, seen from the current camera.
      const light = towardsLight(shot, l.rotation, u.uLight.value)
      u.uPad.value = Math.max(2 + soft * 2, castShadow(u.uShadow.value, light, l.shadow, height, soft))
    },
    render: quad.render.bind(quad),
    dispose: () => quad.dispose(),
  }
}
