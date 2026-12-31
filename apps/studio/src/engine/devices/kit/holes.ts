import * as THREE from 'three'
import type { MaterialKit, MetalOptions } from '../../materials'
import { GRAIN_TILE } from './assembly'
import { fill, merge, place, plate, polygon } from './geometry'
import { clampColors, socket, softRect, stadium } from './housing'

/** Drilled holes, ports and perforated grilles. Dimensions in millimetres. */

/** Inside of a drilled hole or port. Pairs with the vertex colours written by `socket`. */
export const boreMetal = (kit: MaterialKit, color: string) =>
  kit.custom(
    `bore:${color}`,
    () =>
      clampColors(
        new THREE.MeshPhysicalMaterial({
          color,
          vertexColors: true,
          metalness: 1,
          roughness: 0.5,
          envMapIntensity: 0.7,
        }),
      ),
  )

/** Plastic deep inside a port, where little of the studio gets in. */
export const portPlastic = (kit: MaterialKit) =>
  kit.custom(
    'port-plastic',
    () => new THREE.MeshPhysicalMaterial({ color: '#060607', roughness: 0.45, envMapIntensity: 0.3 }),
  )

export const portContacts = (kit: MaterialKit) => kit.metal({ color: '#8a6d3a', roughness: 0.4 })

/** What sits in a USB-C port, for housings that sink the port themselves. */
export const usbTongue = () => ({
  tongue: place(plate(softRect(6.7, 0.7, 0.2, 0.2, 3), 5.4, 0.12, 0.12, 2), 0, 0, -3.7),
  contacts: merge(
    [-1, 1].flatMap((side) =>
      Array.from({ length: 12 }, (_, i) =>
        place(new THREE.BoxGeometry(0.26, 0.02, 2.6), (i - 5.5) * 0.5, side * 0.355, -2.6),
      ),
    ),
  ),
})

/** USB-C receptacle facing +Z. `shape` is the opening to cut into the housing. */
export function usbC() {
  const shape = stadium(8.8, 3.02)
  return { shape, ...socket(shape, 0.13, 6.5), ...usbTongue() }
}

/** Staggered rows of round holes in a strip with round ends. */
export interface Grille {
  columns: number
  rows: number
  /** Centre distance along and across the rows. */
  pitch: [number, number]
  diameter: number
}

export const grilleSize = (g: Grille): [number, number] => [g.columns * g.pitch[0], g.rows * g.pitch[1]]

/** Flat strip that carries a grille, centred on the origin and facing +Z. */
export function grilleStrip(g: Grille): THREE.BufferGeometry {
  const [w, h] = grilleSize(g)
  const corner = (x: number, y: number) => new THREE.Vector2((x * w) / 2, (y * h) / 2)
  const strip = fill(polygon([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]))
  const uv = strip.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + w / 2, uv.getY(i) + h / 2)
  // Interpolated positions are too coarse on a long strip to derive a frame from.
  const tangents = Array.from({ length: uv.count }, () => [1, 0, 0, 1]).flat()
  strip.setAttribute('tangent', new THREE.Float32BufferAttribute(tangents, 4))
  return strip
}

const GRILLE_PARS = /* glsl */ `
uniform vec4 uGrille;
uniform vec2 uGrilleCells;
varying vec2 vGrilleUv;
float grilleHole = 0.0;
float grilleDepth = 0.0;
`

/**
 * Finds the hole under this pixel, follows the view ray into it, and tilts the
 * normal around the rim. Thousands of holes cost two triangles, stay crisp in a
 * macro shot and fade to their average tone before a row gets too fine to draw.
 * The normal map of the grain is what makes three provide the tangent frame.
 */
const GRILLE_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec2 pitch = uGrille.xy;
  float radius = uGrille.z;
  float row = floor(vGrilleUv.y / pitch.y);
  float shift = 0.5 * mod(row, 2.0);
  float column = floor(vGrilleUv.x / pitch.x - shift);
  vec2 p = vGrilleUv - (vec2(column + shift, row) + 0.5) * pitch;
  vec2 reach = 0.5 * uGrilleCells * pitch;
  vec2 cell = abs((vec2(column + shift, row) + 0.5) * pitch - reach);
  float drilled = step(length(vec2(max(cell.x - reach.x + reach.y, 0.0), cell.y)), reach.y - 0.25 * pitch.y);

  vec3 along = normalize(vTangent);
  vec3 across = normalize(vBitangent);

  float d = length(p);
  float pixel = max(length(dFdx(vGrilleUv)), length(dFdy(vGrilleUv)));
  float share = 3.14159 * radius * radius / (pitch.x * pitch.y);
  float far = smoothstep(0.2, 0.48, pixel / min(pitch.x, pitch.y));
  grilleHole = drilled * mix(1.0 - smoothstep(radius - pixel * 0.7, radius + pixel * 0.7, d), share, far);

  vec3 ray = normalize(vViewPosition);
  vec2 slope = -vec2(dot(ray, along), dot(ray, across)) / max(dot(ray, normal), 0.05);
  float a = max(dot(slope, slope), 1e-5);
  float b = dot(p, slope);
  float run = (-b + sqrt(max(b * b + a * (radius * radius - d * d), 0.0))) / a;
  grilleDepth = mix(run / radius, 2.0, far);

  float rim = drilled * (1.0 - smoothstep(radius, radius * 1.16, d)) * (1.0 - grilleHole) * (1.0 - far);
  vec2 inward = -p / max(d, 1e-5);
  normal = normalize(normal + (along * inward.x + across * inward.y) * rim * 0.7);
}
`

const GRILLE_SHADE = /* glsl */ `
outgoingLight = mix(outgoingLight, outgoingLight * 0.36 * exp(-2.2 * grilleDepth), grilleHole);
#include <opaque_fragment>
`

/** Metal or paint with a drilled grille. Only for geometry from `grilleStrip`. */
export function grilleMetal(kit: MaterialKit, g: Grille, metal: MetalOptions) {
  return kit.custom(`grille:${JSON.stringify([g, metal])}`, () => {
    // A copy, because the solid parts keep the plain version of the same metal.
    const base = kit.metal(metal)
    const m = new THREE.MeshPhysicalMaterial({
      color: base.color,
      metalness: base.metalness,
      roughness: base.roughness,
      normalMap: base.normalMap,
      normalScale: base.normalScale,
    })
    m.onBeforeCompile = (shader) => {
      const [x, y] = g.pitch.map((v) => v / GRAIN_TILE)
      shader.uniforms.uGrille = { value: new THREE.Vector4(x, y, g.diameter / 2 / GRAIN_TILE, 0) }
      shader.uniforms.uGrilleCells = { value: new THREE.Vector2(g.columns, g.rows) }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGrilleUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrilleUv = uv;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${GRILLE_PARS}`)
        .replace('#include <normal_fragment_maps>', GRILLE_NORMAL)
        .replace('#include <opaque_fragment>', GRILLE_SHADE)
    }
    m.customProgramCacheKey = () => 'grille'
    return m
  })
}
