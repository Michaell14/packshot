import * as THREE from 'three'
import type { ScreenSlot } from '../../contracts'
import type { MaterialKit } from '../../materials'
import type { Assembly, Paint } from '../kit/assembly'
import { bulge } from '../kit/bulge'
import {
  type Outline,
  arc,
  fill,
  inset,
  loft,
  place,
  plate,
  polygon,
  roundedRect,
  screenSurface,
  translate,
} from '../kit/geometry'
import { bandGlass, bands, coatedElement, dome } from '../kit/coated-glass'
import { tessellate } from '../kit/mesh'
import { softArc, softReach } from '../kit/profile'
import { divide, shell } from '../kit/walls'
import type { LaptopFinish } from './finishes'
import * as paint from './paints'
import { roundPolygon } from './ports'
import type { LaptopSpec } from './specs'

/**
 * The upper half, modelled upright: x to the right, y up from the centre of
 * the lid, and the metal rim around the display at z = 0 facing +Z.
 */

/** Distance of the pivot from the rear edge. Half the barrel, so it stays inside the footprint at every angle. */
export const pivotInset = (spec: LaptopSpec) => spec.hinge.depth / 2 - 0.15

/** Bow of the lid in degrees. Lids are thin and give a little more than the body. */
const BOW = 4

/** Camera notch hanging from the top of the active area, with flared shoulders. */
function notchOutline({ w, h, radius, flare }: NonNullable<LaptopSpec['display']['notch']>): Outline {
  const x = w / 2
  // Reaches past the edge of the display, where it disappears against the black border.
  const above = 0.4
  return roundPolygon(
    [
      [x + flare, above],
      [-x - flare, above],
      [-x - flare, 0],
      [-x, 0],
      [-x, -h],
      [x, -h],
      [x, 0],
      [x + flare, 0],
    ],
    [0, 0, 0, flare * 0.96, radius, radius, flare * 0.96, 0],
    8,
  )
}

/** Lens under the cover glass: tinted rings that read as a barrel, and a coated element that glints. */
function camera(lens: number, aperture: number, z: number) {
  const r = lens / 2
  const a = aperture / 2
  return {
    rings: bands(
      [
        [a * 0.42, '#020203'],
        [a * 0.6, '#0a0d18'],
        [a * 0.74, '#04050a'],
        [a, '#0c0e13'],
        [a * 1.1, '#34363c'],
        [a * 1.24, '#060607'],
        [r, '#0b0b0d'],
        [r * 1.05, '#050506'],
      ],
      z,
    ),
    element: dome(a * 0.56, a * 0.11, z + 0.02, 32),
  }
}

/** Barrel and the neck that carries the lid, extruded along the hinge. */
function hinge(spec: LaptopSpec) {
  const r = pivotInset(spec)
  const reach = spec.hinge.drop + spec.lid.gap
  const section: THREE.Vector2[] = [new THREE.Vector2(-r, 0), new THREE.Vector2(r, 0)]
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI
    section.push(new THREE.Vector2(Math.cos(a) * r, reach + Math.sin(a) * r))
  }
  const axes = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, 0, 0),
  )
  const y = -spec.depth / 2 + r
  const segment = (x0: number, x1: number) =>
    tessellate(plate(polygon(section), x1 - x0, 0.18, 0.18, 2), 24)
      .applyMatrix4(axes)
      .translate((x0 + x1) / 2, y, 0)
  const half = spec.hinge.width / 2 - 0.3
  const { cap } = spec.hinge
  const inner = half - (cap ? cap + 0.25 : 0)
  return {
    cover: segment(-inner, inner),
    caps: cap ? [segment(-half, -half + cap), segment(half - cap, half)] : [],
  }
}

export function lid(
  asm: Assembly<LaptopFinish>,
  parent: THREE.Group,
  kit: MaterialKit,
  spec: LaptopSpec,
): ScreenSlot {
  const { width: w, depth: d, display } = spec
  const { thickness: t, backEdge, rim, gasket } = spec.lid
  const add = (g: THREE.BufferGeometry | THREE.BufferGeometry[], p: Paint<LaptopFinish>) => asm.add(g, p, parent)
  const front = 0.22
  const across = softReach(backEdge)
  const down = softReach(backEdge, t - front - 0.1)

  const body = shell({
    width: w,
    height: d,
    ...spec.corner,
    profile: [
      { inset: rim, z: -0.5, nx: -1, nz: 0 },
      { inset: rim, z: -0.08, nx: -1, nz: 0 },
      { inset: rim, z: -0.08, nx: -0.7, nz: 0.7 },
      { inset: rim - 0.08, z: 0, nx: 0, nz: 1 },
      ...arc(front, -front, front, 90, 0, 5),
      ...softArc(-t + down, across, down, 0, -90),
    ],
  })
  const back = tessellate(fill(inset(body.outline, across), -t, -1))
  add([body.geometry, back].map((g) => bulge(g, w / 2, BOW)), (f) => paint.body(kit, f))

  /* Display stack: rubber gasket, cover glass, active area, hinge cover strip. */
  const r = gasket / 2
  const seal = loft(body.outline, [
    { inset: rim + gasket, z: -0.4, nx: -1, nz: 0 },
    ...arc(rim + r, 0.02, r, 180, 0, 8),
    { inset: rim, z: -0.4, nx: 1, nz: 0 },
  ])
  // Along the hinge the gasket sits low, otherwise it would brush the deck as the lid turns.
  const points = seal.getAttribute('position')
  for (let i = 0; i < points.count; i++) {
    const low = 1 - THREE.MathUtils.smoothstep(points.getY(i) + d / 2, rim + gasket, spec.corner.radius)
    points.setZ(i, points.getZ(i) - (r + 0.12) * low)
  }
  add(seal, () => paint.rubber(kit))
  const plane = -0.06
  const [sw, sh] = display.active
  const { top, bottom } = display.corner
  const active = divide(roundedRect(sw, sh, [top, top, bottom, bottom], 0.6, 16), 14)
  const glass = inset(body.outline, rim + gasket - 0.08)
  add(tessellate(fill(glass, plane, 1, [translate(active, 0, display.y)])), () => paint.glass(kit))

  const slot = asm.screen(screenSurface(active, sw, sh, plane), sw, sh, parent)
  slot.mesh.position.y = display.y / 100

  const stripTop = display.y - sh / 2 - display.chin.top
  const stripBottom = -d / 2 + display.chin.bottom
  const stripWidth = w - (rim + gasket + 0.35) * 2
  const strip = divide(roundedRect(stripWidth, stripTop - stripBottom, [0.2, 0.2, 2.6, 2.6], 0.2, 8), 14)
  add(place(plate(strip, 0.3, 0.08, 0.02, 3), 0, (stripTop + stripBottom) / 2, plane), () => paint.cover(kit))

  const barrel = hinge(spec)
  add(barrel.cover, () => paint.cover(kit))
  if (barrel.caps.length) add(barrel.caps, (f) => paint.body(kit, f))

  /* Camera */
  const cutouts: THREE.Object3D[] = []
  const { notch, camera: cam } = display
  // Thinner steps than these flicker against the screen when the whole laptop is in view.
  const step = 0.07
  const lift = notch ? step + 0.04 : step
  if (notch) {
    const shape = translate(notchOutline(notch), 0, display.y + sh / 2)
    cutouts.push(add(tessellate(fill(shape, plane + step), 4), () => paint.glass(kit)))
  }
  const { rings, element } = camera(cam.lens, cam.aperture, 0)
  const at = (g: THREE.BufferGeometry) => place(g, 0, cam.y, plane + lift)
  const eye = [add(at(rings), () => bandGlass(kit)), add(at(element), () => coatedElement(kit, '#6f7cff'))]
  if (notch) cutouts.push(...eye)
  return { ...slot, cutouts }
}
