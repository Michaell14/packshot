import * as THREE from 'three'
import type { BuildContext, DeviceModel, ScreenSlot } from '../../contracts'
import type { MaterialKit } from '../../materials'
import { Assembly, finishOf } from '../kit/assembly'
import {
  type Outline,
  type ProfilePoint,
  disposeTree,
  fill,
  inset,
  loft,
  merge,
  mesh,
  mm,
  screenSurface,
} from '../kit/geometry'
import { clampColors, softRect } from '../kit/housing'
import { tessellate } from '../kit/mesh'
import { divide } from '../kit/walls'
import { laminate } from './laminate'

interface GlassFinish {
  id: string
  /** `backed`: the picture sits between clear glass and a solid sheet. `clear`: it floats in a clear pane. */
  build: 'backed' | 'clear'
  color: string
}

const FINISHES: GlassFinish[] = [
  { id: 'black', build: 'backed', color: '#070709' },
  { id: 'clear', build: 'clear', color: '#e9ebe8' },
  { id: 'white', build: 'backed', color: '#e9e9e5' },
]

const CORNER = 7
/** Width of the polished bevel at the front, and of the one at the back. */
const BEVEL = 1.5
const BACK = 0.8
/** The two edges of a bevel are just broken, which is where a light turns into a line. */
const ARRIS = 0.3
/** Clear glass between the front and the picture. */
const COVER = 2.7
/** Clear glass around the picture of the clear finish. */
const MARGIN = 8
/** Polished sides bulge by this much at their rims, so that a light runs along them and does not flood them. */
const BULGE = THREE.MathUtils.degToRad(9)
const UNIT = mm(1)

/** Flat ground bevel from the front (1) or back (-1) face to the side. */
function bevel(width: number, z: number, side: 1 | -1): ProfilePoint[] {
  const s = Math.SQRT1_2
  const bit = ARRIS * s
  const points: ProfilePoint[] = [
    { inset: width + ARRIS, z, nx: 0, nz: side },
    { inset: width - bit, z: z - side * bit, nx: s, nz: side * s },
    { inset: bit, z: z - side * (width - bit), nx: s, nz: side * s },
    { inset: 0, z: z - side * (width + ARRIS), nx: 1, nz: 0 },
  ]
  return side === 1 ? points : points.reverse()
}

/** Side wall between two heights, tilted at `top` and `bottom` as if it were a barrel of the whole thickness. */
function polished(top: number, bottom: number, thickness: number): ProfilePoint[] {
  return [top, (top + bottom) / 2, bottom].map((z) => {
    const a = (z / (thickness / 2)) * BULGE
    return { inset: 0, z, nx: Math.cos(a), nz: Math.sin(a) }
  })
}

/**
 * Clear glass seen on edge: bottle green where light has travelled furthest,
 * paler towards the ground corners. It stays glass in every look.
 */
const pane = (kit: MaterialKit) =>
  kit.custom('slab-pane', () => {
    const m = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.03,
      ior: 1.52,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    })
    m.userData.ownLook = true
    return clampColors(m)
  })
const PANE = { core: new THREE.Color('#17332a'), rim: new THREE.Color('#6f897d') }

/** Clear face of a pane: a breath of green, and the full reflection of glass. */
const face = (kit: MaterialKit) =>
  kit.custom('slab-face', () => {
    const m = new THREE.MeshPhysicalMaterial({
      color: '#16302a',
      roughness: 0.03,
      ior: 1.6,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
    })
    m.blending = THREE.CustomBlending
    m.blendSrc = THREE.OneFactor
    m.blendDst = THREE.OneMinusSrcAlphaFactor
    m.userData.ownLook = true
    return m
  })

/** Sides and bevels of a clear pane. The far ones show through the margin, so both faces are drawn. */
function paneSides(outline: Outline, thickness: number): THREE.BufferGeometry {
  const z = thickness / 2
  const lip = z - BEVEL - ARRIS
  const g = loft(outline, [
    ...bevel(BEVEL, z, 1),
    ...polished(lip, BACK + ARRIS - z, thickness),
    ...bevel(BACK, -z, -1),
  ])
  const p = g.getAttribute('position')
  const colors = Array.from({ length: p.count }, (_, i) =>
    PANE.core
      .clone()
      .lerp(PANE.rim, Math.abs(p.getZ(i) / z) ** 3)
      .toArray(),
  )
  return g.setAttribute('color', new THREE.Float32BufferAttribute(colors.flat(), 3))
}

/** What differs between a picture on a solid sheet and one inside a clear pane. */
interface Body {
  group: THREE.Group
  /** Surface that shows the picture, in world units. */
  front: THREE.BufferGeometry
  /** Height at which the picture lies. */
  z: number
}

/** A frameless sheet of glass: the interface itself, with real thickness. */
export function buildSlab({ info, kit }: BuildContext, finish: string): DeviceModel {
  const [w, h, d] = info.size
  const top = d / 2
  const start = finishOf(FINISHES, finish)
  const a = new Assembly(kit, start)

  const backed = (): Body => {
    const group = new THREE.Group()
    const outline = softRect(w, h, CORNER, CORNER * 1.45, 36)
    const mount = top - COVER
    a.add(
      [
        loft(outline, [...polished(mount, BACK + ARRIS - top, d), ...bevel(BACK, -top, -1)]),
        fill(inset(outline, BACK + ARRIS), -top, -1),
      ],
      (f) => kit.glass({ color: f.color, roughness: 0.06 }),
      group,
    )
    const sides = loft(outline, [...bevel(BEVEL, top, 1), ...polished(top - BEVEL - ARRIS, mount, d)])
    // Picture coordinates by place, which is what picking asks for on bevel and sides as well.
    const uv = sides.getAttribute('uv')
    const p = sides.getAttribute('position')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5)
    const front = merge([screenSurface(inset(outline, BEVEL + ARRIS), w, h, top), sides])
    return { group, front: front.scale(UNIT, UNIT, UNIT), z: mount }
  }

  const clear = (): Body => {
    const group = new THREE.Group()
    const outline = divide(softRect(w + 2 * MARGIN, h + 2 * MARGIN, CORNER + 3, (CORNER + 3) * 1.45, 36), 14)
    const print = divide(softRect(w, h, 2.4, 3.2, 16), 14)
    // Seen through glass, the picture seems closer than it is.
    const mount = top - COVER / 1.5
    // The print has no edge: a white line thinner than a pixel would break up into dots.
    a.add(fill(print, mount - 0.05, -1), (f) => kit.plastic({ color: f.color, roughness: 0.6 }), group)
    a.add(paneSides(outline, d), pane(kit), group)
    // Light passes through the faces of a pane, and only its edges cast a shadow.
    const sheets = [fill(inset(outline, BEVEL + ARRIS), top, 1, [print]), fill(inset(outline, BACK + ARRIS), -top, -1)]
    for (const sheet of sheets) a.add(tessellate(sheet), face(kit), group).castShadow = false
    return { group, front: screenSurface(print, w, h, mount).scale(UNIT, UNIT, UNIT), z: mount }
  }

  const bodies = { backed: backed(), clear: clear() }
  const material = Object.assign(kit.screen(), { ior: 1.5 })
  const mount = laminate(material)
  const screen = mesh(bodies.backed.front, material) as ScreenSlot['mesh']
  a.root.add(screen)

  const wear = (f: GlassFinish) => {
    const { group, front, z } = bodies[f.build]
    a.root.remove(bodies.backed.group, bodies.clear.group)
    a.root.add(group)
    screen.geometry = front
    mount({ w: mm(w), h: mm(h), z: mm(z) })
  }
  wear(start)

  return {
    root: a.root,
    screens: [{ mesh: screen, width: mm(w), height: mm(h) }],
    setPose() {},
    setFinish(id) {
      const next = finishOf(FINISHES, id)
      a.repaint(next)
      wear(next)
    },
    dispose() {
      a.dispose()
      for (const { group, front } of Object.values(bodies)) {
        disposeTree(group)
        front.dispose()
      }
      material.dispose()
    },
  }
}
