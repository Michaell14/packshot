import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import { bands } from '../kit/coated-glass'
import { arc, circle, fill, holeWall, inset, loft, mm, polygon, translate } from '../kit/geometry'
import { stadium } from '../kit/housing'
import { lensGlass, lensMaterial } from '../kit/lens'
import type { LensSpec } from './specs'

/** Small parts in millimetres, modelled facing +Z with their mounting surface at z = 0. */

/** Key with softened edges. It continues below the surface, into its slot. */
export function key(length: number, width: number, proud: number, r = 0.34): THREE.BufferGeometry[] {
  const o = stadium(length, width, 12)
  return [fill(inset(o, r), proud), loft(o, [...arc(r, proud - r, r, 90, 0, 6), { inset: 0, z: -0.7, nx: 1, nz: 0 }])]
}

/** Flush touch-sensitive key: a metal collar around a slightly sunken glass face. */
export function glassKey(length: number, width: number, proud: number) {
  const o = stadium(length, width, 12)
  const collar = 0.3
  const r = 0.07
  const face = inset(o, collar + 0.03)
  const top = proud - 0.05
  return {
    collar: loft(o, [
      { inset: collar, z: -0.3, nx: -1, nz: 0 },
      ...arc(collar - r, proud - r, r, 180, 90, 4),
      ...arc(r, proud - r, r, 90, 0, 4),
      { inset: 0, z: -0.7, nx: 1, nz: 0 },
    ]),
    face: [
      fill(inset(face, 0.08), top),
      loft(face, [...arc(0.08, top - 0.08, 0.08, 90, 0, 4), { inset: 0, z: -0.3, nx: 1, nz: 0 }]),
    ],
  }
}

/** Head of a five-lobed screw with a real recess. */
export function screwHead(diameter: number) {
  const o = circle(diameter / 2, 32)
  const z = -0.18
  const star = polygon(
    Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2
      const k = diameter * 0.27 * (0.8 + 0.2 * Math.cos(a * 5))
      return new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k)
    }),
  )
  return {
    head: [
      fill(inset(o, 0.08), z, 1, [star]),
      loft(o, arc(0.08, z - 0.08, 0.08, 90, 0, 3)),
      holeWall(star, z, z - 0.35),
    ],
    recess: fill(star, z - 0.35),
  }
}

/** Metal ring of a camera and the glass in it. */
export function lens({ ring, bore, glass, height, optics }: LensSpec) {
  const outer = circle(ring / 2, 96)
  const lip = (ring - bore) / 2
  const soft = 0.22
  return {
    ring: loft(outer, [
      { inset: lip, z: height - 0.8, nx: -1, nz: 0 },
      ...arc(lip - 0.07, height - 0.07, 0.07, 180, 90, 4),
      ...arc(soft, height - soft, soft, 90, 0, 8),
      { inset: 0, z: 0.34, nx: 1, nz: 0 },
      // Shallow foot where the ring is seated in the panel around it.
      ...flare(0, 0.34, 0.28),
    ]),
    /** Black seal between the ring and the glass. */
    seal: fill(circle(bore / 2, 96), height - 0.42, 1, [circle(glass / 2 - 0.1, 72)]),
    cover: lensGlass({ glass, edge: 0.2, optics }).translate(0, 0, height - 0.06),
  }
}

/** Concave quarter turn from a wall at inset `i` out onto the surface at z = 0. */
function flare(i: number, z: number, reach: number) {
  return Array.from({ length: 6 }, (_, k) => {
    const a = (k / 5) * (Math.PI / 2)
    return { inset: i - reach * (1 - Math.cos(a)), z: z * (1 - Math.sin(a)), nx: Math.cos(a), nz: Math.sin(a) }
  })
}

/** Warm emitter in a silver tray, under a clear moulded diffuser. */
export function flash(diameter: number) {
  const r = diameter / 2
  const tray = r - 0.2
  const profile: [number, number][] = []
  for (let i = 0; i < 6; i++) profile.push([tray * (i / 6), 0.03], [tray * ((i + 0.8) / 6), 0.15])
  profile.push([tray, 0.03])
  const stops: [number, string][] = [
    [tray * 0.38, '#f6e3a4'],
    [tray * 0.46, '#b9ab82'],
    [tray * 0.9, '#d9d5ca'],
    [tray, '#a9a59b'],
  ]
  return {
    emitter: bands(stops, 0.02),
    diffuser: ridges(profile),
    bezel: loft(circle(r, 48), [...arc(0.2, 0.02, 0.05, 180, 90, 3), ...arc(0.05, 0.02, 0.05, 90, 0, 3)]),
  }
}

/** Turned part with smooth normals along its [radius, height] profile, for moulded rings. */
function ridges(profile: [number, number][]): THREE.BufferGeometry {
  const points = profile.map(([r, z]) => new THREE.Vector2(r, z)).reverse()
  return new THREE.LatheGeometry(points, 48).rotateX(Math.PI / 2)
}

const GAUZE = 0.34

/** Perforated cover of a microphone or speaker. Holes sit on a square grid inside the pill. */
export function gauze(length: number, width: number) {
  const holes: THREE.BufferGeometry[] = []
  const straight = Math.max(0, (length - width) / 2)
  const columns = Math.floor(length / 2 / GAUZE)
  const rows = Math.floor(width / 2 / GAUZE)
  for (let j = -rows; j <= rows; j++) {
    for (let i = -columns; i <= columns; i++) {
      const [x, y] = [i * GAUZE, j * GAUZE]
      if (Math.hypot(Math.max(0, Math.abs(x) - straight), y) + 0.14 > width / 2) continue
      holes.push(fill(translate(circle(0.1, 10), x, y), 0.012))
    }
  }
  return { plate: fill(stadium(length, width, 12)), holes }
}

/** Soft lip around a flush part. */
export const lip = (length: number, width: number) =>
  loft(stadium(length, width, 12), arc(0.03, 0.012, 0.03, 180, 0, 6))

/**
 * Camera opening in a display, as meshes that sit just above the screen. Under
 * a `hidden` one the pixels keep going, so it is only a faint disc.
 */
export function punchHole(kit: MaterialKit, diameter: number, hidden = false): THREE.Mesh[] {
  const r = diameter / 2
  const layer = (g: THREE.BufferGeometry, material: THREE.Material, z: number) => {
    const m = new THREE.Mesh(g.scale(mm(1), mm(1), mm(1)), material)
    m.position.z = mm(z)
    m.receiveShadow = true
    return m
  }
  if (hidden)
    return [layer(fill(circle(r, 48)), kit.glass({ color: '#050506', roughness: 0.4, transparency: 0.97 }), 0.03)]
  const optics = { mouth: diameter * 0.6, element: diameter * 0.36, depth: 0.8, bulge: 0.5, stop: 0.4, tone: 0.6 }
  return [layer(lensGlass({ glass: diameter, optics, segments: 64 }), lensMaterial(kit), 0.03)]
}
