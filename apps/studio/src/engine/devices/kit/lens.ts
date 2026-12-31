import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import { COATED } from './coated-glass'
import { arc, circle, fill, inset, loft, merge } from './geometry'

/**
 * Camera lenses: one flat piece of black glass that shows what lies behind it.
 *
 * What makes a lens look like one is a stack of curved, coated surfaces that
 * each mirror the lights of the room at another size and place, seen through a
 * barrel that only lets the brightest of them in. The shader follows the view
 * ray through that stack. Modelling it would take a dozen transparent layers
 * and still not hide the walls of the studio from the glass.
 *
 * Dimensions in millimetres, facing +Z.
 */
export interface Optics {
  /** Clear opening in the black print under the cover glass. */
  mouth: number
  /** Diameter of the front element. */
  element: number
  /** From the print down to the rim of the front element. */
  depth: number
  /** Height of the front element as a share of its radius. */
  bulge?: number
  /** Opening of the stop as a share of the front element. */
  stop?: number
  /** Blades of a visible aperture. Omit for a round stop. */
  blades?: number
  /** Colour of the coatings, from blue-green at 0 to amber at 1. */
  tone?: number
}

/** Small, steep element at the bottom of a wide bowl. */
export const ultraWide = (mouth: number, element: number): Optics => ({
  mouth,
  element,
  depth: mouth * 0.2,
  bulge: 0.62,
  stop: 0.36,
  tone: 0.8,
})

export const wide = (mouth: number, element: number, blades?: number): Optics => ({
  mouth,
  element,
  depth: mouth * 0.19,
  stop: 0.5,
  blades,
  tone: 0.35,
})

/** Large, nearly flat element close to the cover glass. */
export const tele = (mouth: number, element: number): Optics => ({
  mouth,
  element,
  depth: mouth * 0.15,
  bulge: 0.3,
  stop: 0.56,
})

/** Window onto the mirror of a folded lens. */
export interface Prism {
  width: number
  height: number
  corner: number
  depth: number
}

export interface LensGlass {
  /** Diameter of the cover glass. */
  glass: number
  optics?: Optics
  /** Radius of the ground rim. Omit for a disc set into a larger pane. */
  edge?: number
  /** Curve of the glass around it, for a disc set into a larger pane. */
  curve?: Curve
  segments?: number
}

/** A slight dome over a flat piece of glass. `tilt` is the slope it gains per millimetre away from (x, y). */
export interface Curve {
  x: number
  y: number
  tilt: number
}

/**
 * Real cover glass is flat, but its lights hang a hand's breadth away and fade
 * across every single lens. Ours hang on the walls of the studio, so the glass
 * bends by this many radians from rim to rim instead.
 */
const LEAN = 0.16

export const curveOf = (size: number, x = 0, y = 0): Curve => ({ x, y, tilt: LEAN / size })

/** Black cover glass with the optics below it drawn on. Its face is at z = 0. */
export function lensGlass({ glass, optics, edge = 0, curve = curveOf(glass), segments = 96 }: LensGlass) {
  const o = circle(glass / 2, segments)
  const face = paint(fill(inset(o, edge)), curve, optics && layout(optics))
  return edge ? merge([face, paint(loft(o, arc(edge, -edge, edge, 90, 0, 5)), undefined, GROUND)]) : face
}

/** Plain black glass that shares a material with lenses. */
export const blackGlass = (g: THREE.BufferGeometry, curve?: Curve) => paint(g, curve)

/** Window of a folded lens, centred on the origin and set into a larger pane. */
export const prismGlass = (g: THREE.BufferGeometry, p: Prism, curve: Curve) =>
  paint(g, curve, [p.width / 2, p.height / 2, p.depth, p.corner, 0, PRISM, 0])

/** Stands for the number of blades in what the shader reads. */
const PRISM = -1

/**
 * Glass without a barrel has no stop, so its place holds how much rougher it
 * is. A ground rim shows one soft line where a polished one breaks into sparks.
 */
const GROUND = [0, 0, 0, 0, 0.3, 0, 0]

const layout = ({ mouth, element, depth, bulge = 0.42, stop = 0.46, blades = 0, tone = 0 }: Optics) => [
  mouth / 2,
  element / 2,
  depth,
  bulge,
  stop,
  blades,
  tone,
]

/** Writes what the shader needs to know. Every vertex carries it, so that lenses can be merged. */
function paint(g: THREE.BufferGeometry, curve: Curve = { x: 0, y: 0, tilt: 0 }, optics = [0, 0, 0, 0, 0, 0, 0]) {
  const at = g.getAttribute('position')
  const every = (name: string, value: (x: number, y: number) => number[]) => {
    const all = Array.from({ length: at.count }, (_, i) => value(at.getX(i), at.getY(i)))
    g.setAttribute(name, new THREE.Float32BufferAttribute(all.flat(), all[0].length))
  }
  every('lensAt', (x, y) => [x, y, (x - curve.x) * curve.tilt, (y - curve.y) * curve.tilt])
  every('lensBarrel', () => optics.slice(0, 4))
  every('lensStop', () => optics.slice(4))
  // Turned along with the lens when it is put in its place.
  every('tangent', () => [1, 0, 0, 1])
  return g
}

const VERTEX = /* glsl */ `
#ifndef USE_TANGENT
  attribute vec4 tangent;
#endif
attribute vec4 lensAt, lensBarrel;
attribute vec3 lensStop;
varying vec4 vLensAt, vLensBarrel;
varying vec3 vLensStop, vLensRight;
`

const PARS = /* glsl */ `
varying vec4 vLensAt, vLensBarrel;
varying vec3 vLensStop, vLensRight;

mat3 lensFrame(vec3 axis) {
  vec3 right = normalize(vLensRight - axis * dot(axis, vLensRight));
  return mat3(right, cross(axis, right), axis);
}

/** Light that a surface mirrors out of the barrel. Dim walls drop out, because the barrel hides most of them. */
vec3 lensGlint(mat3 frame, vec3 p, vec3 d, vec3 n, float mouth, float roughness) {
  vec3 r = reflect(d, n);
  if (r.z <= 0.0) return vec3(0.0);
  float exit = length(p.xy + r.xy * (-p.z / r.z)) / mouth;
  float seen = 1.0 - smoothstep(0.75, 1.15, exit);
  vec3 light = vec3(0.0);
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
    light = getIBLRadiance(-(frame * d), frame * n, roughness);
    float level = dot(light, vec3(0.3333));
    light *= uLightTint * level / (level + 0.5 * envMapIntensity);
  #endif
  #if NUM_DIR_LIGHTS > 0
    vec3 lamp = directionalLights[0].direction * frame;
    float alpha = roughness * roughness + uKeySize;
    float lobe = D_GGX(alpha, max(dot(n, normalize(lamp - d)), 0.0));
    light += directionalLights[0].color * max(dot(n, lamp), 0.0) * 0.25 * lobe;
  #endif
  light += lensLamp(frame, r, roughness);
  return light * seen;
}

/** Thin line on a turned part, as wide as a pixel at least and dimmer in turn. */
float lensLine(float r, float at, float width, float px) {
  float w = max(width, px);
  return width / w * (1.0 - smoothstep(0.5 * w, w, abs(r - at)));
}

/** The slanted mirror behind a rectangular window, which turns the light of a folded lens sideways. */
vec3 lensPrism(mat3 frame, vec3 q, vec3 d, float px) {
  vec2 half2 = vLensBarrel.xy;
  float corner = vLensBarrel.w;
  vec2 past = abs(q.xy) - half2 + corner;
  float away = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - corner;
  float open = 1.0 - smoothstep(-px, 0.0, away);
  if (open <= 0.0) return vec3(0.0);
  vec3 p = q + d * (vLensBarrel.z / max(-d.z, 0.05));
  vec2 inner = abs(p.xy) - half2 * 0.86;
  float pane = 1.0 - smoothstep(-px, 0.0, max(inner.x, inner.y));
  float lip = lensLine(away, -0.22, 0.12, px);
  vec3 light = lensGlint(frame, p, d, vec3(0.0, 0.0, 1.0), half2.y, 0.12) * vec3(0.8, 0.9, 0.62) * 0.02 * pane;
  light += lensGlint(frame, q, d, normalize(vec3(-sign(q.xy) * step(vec2(0.0), past), 1.6)), 1e3, 0.4) * 0.03 * lip;
  return light * open;
}

vec3 lensInside(mat3 frame, vec3 d) {
  float mouth = vLensBarrel.x, element = vLensBarrel.y, depth = vLensBarrel.z, bulge = vLensBarrel.w;
  vec2 at = vLensAt.xy;
  float px = length(fwidth(at));
  float down = 1.0 / max(-d.z, 0.05);
  // The print sits on the underside of the glass.
  vec3 q = vec3(at + d.xy * down * 0.25, 0.0);
  if (vLensStop.y < 0.0) return lensPrism(frame, q, d, px);
  float open = 1.0 - smoothstep(mouth - px, mouth, length(q.xy));
  if (open <= 0.0) return vec3(0.0);

  vec3 teal = mix(vec3(0.22, 0.62, 0.72), vec3(0.3, 0.42, 0.95), vLensStop.z);
  vec3 amber = mix(vec3(1.0, 0.6, 0.3), vec3(0.95, 0.5, 0.42), vLensStop.z);
  float seat = min(element * 1.14, mouth * 0.96);

  // Front element: a cap of a sphere that rises from its rim.
  float rise = element * bulge;
  float radius = (element * element + rise * rise) / (2.0 * rise);
  vec3 c = vec3(0.0, 0.0, rise - depth - radius);
  float b = dot(q - c, d);
  float h = b * b - dot(q - c, q - c) + radius * radius;
  float cap = h > 0.0 ? -b - sqrt(h) : -1.0;
  if (cap <= 0.0 || q.z + d.z * cap < -depth) cap = 1e6;

  // Barrel: a cone from the mouth down to the seat of the element.
  float k = (mouth - seat) / depth;
  float qa = dot(d.xy, d.xy) - k * k * d.z * d.z;
  float qb = dot(q.xy, d.xy) - mouth * k * d.z;
  float qc = dot(q.xy, q.xy) - mouth * mouth;
  float root = qb + sqrt(max(qb * qb - qa * qc, 0.0));
  float cone = root > 1e-5 ? -qc / root : 1e6;
  float ground = depth * down;

  vec3 light = vec3(0.0);
  if (cone < min(cap, ground)) {
    vec3 p = q + d * cone;
    float r = length(p.xy);
    vec2 out2 = p.xy / max(r, 1e-4);
    float along = (mouth - r) / (mouth - seat);
    // Turned steps break the wall up into fine rings.
    float fine = px / (mouth - seat);
    float ring = lensLine(along, 0.05, 0.05, fine) + 0.7 * lensLine(along, 0.62, 0.04, fine);
    vec3 n = normalize(vec3(-out2 * depth, mouth - seat));
    n = normalize(mix(n, vec3(-out2 * 0.7, 0.7), ring * 0.6));
    vec3 tint = mix(vec3(0.95, 0.8, 0.8), vec3(0.72, 0.68, 1.0), 0.5 + 0.5 * dot(out2, vec2(0.8, 0.6)));
    light = lensGlint(frame, p, d, n, mouth, 0.6) * tint * (0.03 + 0.06 * ring) * mix(1.0, 0.45, along);
  } else if (cap > 1e5) {
    // Retaining ring around the element.
    vec2 p = q.xy + d.xy * ground;
    float r = length(p);
    float ridge = lensLine(r, mix(element, seat, 0.55), 0.08, px);
    vec3 n = normalize(vec3(p / max(r, 1e-4) * 0.6 * ridge, 1.0));
    light = lensGlint(frame, vec3(p, -depth), d, n, mouth, 0.3) * (0.006 + 0.04 * ridge);
  } else {
    vec3 p = q + d * cap;
    vec3 n = (p - c) / radius;
    float r = length(p.xy) / element;
    float fresnel = 0.05 + 0.6 * pow(1.0 - clamp(dot(n, -d), 0.0, 1.0), 5.0);
    float edge = 1.0 - smoothstep(0.93, 0.98, r);
    light = lensGlint(frame, p, d, n, mouth, 0.05) * mix(teal, amber, smoothstep(0.35, 0.95, r)) * fresnel * edge;

    // Every further surface is smaller, bends the other way and carries another coating.
    vec3 t = refract(d, n, 0.65);
    float sink = 1.0 / max(-t.z, 0.2);
    vec3 s = p + t * max(p.z + depth + 0.2 * element, 0.0) * sink;
    float rs = length(s.xy) / element;
    light += lensGlint(frame, s, d, normalize(vec3(s.xy * (-0.55 / element), 1.0)), mouth, 0.1)
      * amber * 0.036 * (1.0 - smoothstep(0.7, 0.74 + px / element, rs)) * edge;
    s += t * 0.22 * element * sink;
    rs = length(s.xy) / element;
    light += lensGlint(frame, s, d, normalize(vec3(s.xy * (1.2 / element), 1.0)), mouth, 0.12)
      * teal * 0.034 * (1.0 - smoothstep(0.54, 0.58 + px / element, rs)) * edge;

    // The stop, and what little comes back from the sensor behind it.
    s += t * 0.2 * element * sink;
    float a = atan(s.y, s.x);
    rs = length(s.xy) / element;
    float blades = vLensStop.y;
    if (blades > 2.0) {
      float part = PI2 / blades;
      rs *= mix(1.0, cos(mod(a, part) - 0.5 * part) / cos(0.5 * part), 0.85);
    }
    float hole = 1.0 - smoothstep(vLensStop.x - px / element, vLensStop.x + 0.02, rs);
    float rim = lensLine(rs, vLensStop.x + 0.03, 0.025, px / element) + 0.6 * lensLine(rs, 0.72, 0.03, px / element);
    vec3 blade = lensGlint(frame, s, d, normalize(vec3(s.xy * (-0.9 / element), 1.0)), mouth, 0.5);
    light += blade * edge * ((0.006 + 0.05 * rim) * (1.0 - hole) + hole * 0.004 * teal);
  }
  return light * open;
}
`

const SHADE = /* glsl */ `
if (vLensBarrel.x > 0.0) outgoingLight += lensInside(lensAxes, normalize(-geometryViewDir * lensAxes));
#include <opaque_fragment>
`

/** Black glass that draws the optics written by `lensGlass`, the only geometry it fits. */
export const lensMaterial = (kit: MaterialKit) =>
  kit.custom('lens-glass', () => {
    const m = new THREE.MeshPhysicalMaterial({ color: '#010102', roughness: 0.05, ior: COATED })
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX}`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vLensAt = lensAt;
          vLensStop = lensStop;
          vLensBarrel = lensBarrel;
          vLensRight = normalMatrix * tangent.xyz;`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${PARS}\nvoid main() {`)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          if (vLensBarrel.x == 0.0) roughnessFactor += vLensStop.x;`,
        )
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          mat3 lensAxes = lensFrame(normal);
          normal = normalize(normal + lensAxes * vec3(vLensAt.zw, 0.0));`,
        )
        .replace('#include <opaque_fragment>', SHADE)
    }
    m.customProgramCacheKey = () => 'lens-glass'
    return m
  })
