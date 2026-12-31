import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import type { LaptopFinish, Skin } from './finishes'

/** Materials of a laptop, one function per kind of part. */

/**
 * Bead-blasted aluminium under a sealed oxide skin. The dye sits in the metal
 * and the skin on top stays clear, so dark colours keep white highlights.
 * Tight radii come out of the blasting smoother than faces, which is why real
 * edges catch the light as a line.
 */
function aluminium(kit: MaterialKit, { oxide, ...metal }: Skin): THREE.MeshPhysicalMaterial {
  const m = kit.metal(metal).clone()
  m.clearcoat = oxide
  m.clearcoatRoughness = 0.3
  if (m.normalMap) {
    m.normalMap = m.normalMap.clone()
    m.normalMap.repeat.setScalar(0.5)
    m.clearcoatNormalMap = m.normalMap
    m.clearcoatNormalScale.copy(m.normalScale)
  }
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
#include <roughnessmap_fragment>
// Curvature in world units: 100 is a radius of 1 mm.
vec2 turn = vec2(length(dFdx(vNormal)), length(dFdy(vNormal)));
vec2 travel = vec2(length(dFdx(vViewPosition)), length(dFdy(vViewPosition)));
vec2 bend = turn / max(travel, 1e-6);
roughnessFactor *= 1.0 - 0.55 * smoothstep(60.0, 180.0, max(bend.x, bend.y));`,
    )
  }
  m.customProgramCacheKey = () => 'aluminium'
  return m
}

const anodised = (kit: MaterialKit, skin: Skin) =>
  kit.custom(`anodised:${JSON.stringify(skin)}`, () => aluminium(kit, skin))

export const body = (kit: MaterialKit, f: LaptopFinish) => anodised(kit, f.body)
export const deck = (kit: MaterialKit, f: LaptopFinish) => anodised(kit, f.deck ?? f.body)

/** Etched glass over a layer of body colour. It answers light like the metal around it, only without the grain. */
export const trackpad = (kit: MaterialKit, f: LaptopFinish) => {
  const { metalness, oxide } = f.deck ?? f.body
  return anodised(kit, { ...f.trackpad, metalness, oxide })
}

/** Moulded parts sit deep in the case, so they get less of the sky than a loose part would. */
const recessed = (kit: MaterialKit, color: string, roughness: number, gloss: number, vertexColors = false) =>
  kit.custom(
    `laptop-recessed:${color}:${roughness}:${gloss}:${vertexColors}`,
    () => new THREE.MeshPhysicalMaterial({ color, roughness, specularIntensity: gloss, vertexColors }),
  )

export const key = (kit: MaterialKit, f: LaptopFinish) => recessed(kit, f.keys.cap, 0.55, 0.6, true)
export const bar = (kit: MaterialKit, f: LaptopFinish) => recessed(kit, f.keys.cap, 0.42, 0.7)

const shaded = (color: string, k: number) => `#${new THREE.Color(color).multiplyScalar(k).getHexString()}`

export const well = (kit: MaterialKit, f: LaptopFinish) =>
  kit.metal({ color: shaded(f.keys.well, 0.7), roughness: 0.5 })
export const web = (kit: MaterialKit, f: LaptopFinish) => recessed(kit, shaded(f.keys.well, 0.5), 0.7, 0.3)

export const sensorRing = (kit: MaterialKit, f: LaptopFinish) => kit.metal({ color: f.keys.ring, roughness: 0.35 })
export const sensorDisc = (kit: MaterialKit, f: LaptopFinish) =>
  kit.plastic({ color: shaded(f.keys.cap, 0.7), roughness: 0.3 })

export const foot = (kit: MaterialKit, f: LaptopFinish) => kit.plastic(f.feet)
export const contact = (kit: MaterialKit, f: LaptopFinish) => kit.metal({ color: f.contact, roughness: 0.4 })

export const black = (kit: MaterialKit) => kit.plastic({ color: '#070708', roughness: 0.8 })
export const rubber = (kit: MaterialKit) => kit.plastic({ color: '#0c0c0d', roughness: 0.72 })
/** Moulded cover over the hinge. */
export const cover = (kit: MaterialKit) => recessed(kit, '#0d0d0e', 0.6, 0.4)

const inSocket = (kit: MaterialKit, name: string, color: string, roughness: number, metalness: number) =>
  kit.custom(`socket:${name}`, () => {
    const m = new THREE.MeshPhysicalMaterial({ color, roughness, metalness, vertexColors: true, specularIntensity: 0.4 })
    m.defines = { ...m.defines, ENCLOSED: '' }
    return m
  })
export const steel = (kit: MaterialKit) => inSocket(kit, 'steel', '#74767a', 0.34, 1)
export const gold = (kit: MaterialKit) => inSocket(kit, 'gold', '#d2ae70', 0.3, 1)
export const socketPlastic = (kit: MaterialKit) => inSocket(kit, 'plastic', '#101011', 0.6, 0)
export const screw = (kit: MaterialKit, f: LaptopFinish) =>
  kit.metal({ color: shaded(f.body.color, 0.8), roughness: 0.3 })
/** Cover glass around the active display. Matches the gloss of `kit.screen()`. */
export const glass = (kit: MaterialKit) => kit.glass({ color: '#050506', roughness: 0.05 })

/**
 * Metal sheet with a grid of round holes. Geometry supplies `cell`, a position
 * in units of the hole pitch. Up close a ray is followed into each hole to
 * light its far wall; from a distance the grid dissolves into its average tone
 * before it can shimmer. All of it is a share of the light on the metal around
 * it, so no angle and no lamp sets the sheet apart as a patch of its own.
 */
export const perforated = (kit: MaterialKit, skin: Skin, radius: number, staggered = false) =>
  kit.custom(`perforated:${JSON.stringify(skin)}:${radius}:${staggered}`, () => {
    const m = aluminium(kit, skin)
    const solid = m.onBeforeCompile
    m.onBeforeCompile = (shader, renderer) => {
      solid.call(m, shader, renderer)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 cell;\nvarying vec2 vCell;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = cell;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCell;')
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
#include <opaque_fragment>
{
  const float R = ${radius.toFixed(4)};
  vec2 grid = vCell;
  ${staggered ? 'grid.x += 0.5 * mod(floor(grid.y), 2.0);' : ''}
  vec2 p = fract(grid) - 0.5;
  vec2 dx = dFdx(vCell);
  vec2 dy = dFdy(vCell);
  float footprint = max(length(dx), length(dy));
  float mean = PI * R * R;
  float edge = max(length(vec2(dot(dx, normalize(p + 1e-5)), dot(dy, normalize(p + 1e-5)))), 1e-4);
  float hole = clamp((R - length(p)) / edge + 0.5, 0.0, 1.0);
  hole = mix(hole, mean, smoothstep(0.35, 0.8, footprint));
  // View ray in cell space, from how the surface maps to the screen.
  vec3 view = normalize(vViewPosition);
  vec3 px = dFdx(-vViewPosition);
  vec3 py = dFdy(-vViewPosition);
  float det = dx.x * dy.y - dx.y * dy.x;
  vec3 tu = (px * dy.y - py * dx.y) / det;
  vec3 tv = (py * dx.x - px * dy.x) / det;
  float unit = dot(tu, tu);
  vec2 k = -vec2(dot(view, tu), dot(view, tv)) / unit;
  float down = max(dot(view, normalize(vNormal)), 0.05) / sqrt(unit);
  float kk = max(dot(k, k), 1e-6);
  float pk = dot(p, k);
  float t = (-pk + sqrt(max(pk * pk + kk * (R * R - dot(p, p)), 0.0))) / kk;
  // Light falls off down a hole. A pixel that holds many holes gets the average over all rays that enter one.
  float near = exp(-t * down / (R * 0.8));
  float all = 1.0 / (1.0 + 1.06 * down / sqrt(kk));
  gl_FragColor.rgb *= 1.0 - hole * (1.0 - mix(0.08, 0.62, mix(near, all, smoothstep(0.3, 0.7, footprint))));
}`,
        )
    }
    m.customProgramCacheKey = () => `perforated:${radius}:${staggered}`
    return m
  })
