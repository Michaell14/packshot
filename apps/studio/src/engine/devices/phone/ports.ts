import * as THREE from 'three'
import {
  type Outline,
  type ProfilePoint,
  arc,
  circle,
  facet,
  fill,
  holeWall,
  inset,
  loft,
  merge,
  mm,
  place,
  plate,
  polygon,
  roundedRect,
} from '../kit/geometry'
import { grilleStrip } from '../kit/holes'
import { atHeight } from '../kit/profile'
import { MESH } from './materials'
import type { Parts, Role } from './parts'

/**
 * Everything that is cut into or set into the frame. Parts are modelled facing
 * +Z with the surface at z = 0 and take a matrix that seats them on a wall.
 */

export const pill = (length: number, width: number, segments = 12): Outline =>
  roundedRect(length, width, width / 2, 0, segments)

/** Bevel around an opening. A hidden flange runs under the wall, so nothing glints through the join. */
const bevelled = (o: Outline, bevel: number) =>
  loft(o, [...facet(bevel, -bevel, 0, 0), { inset: mm(-0.06), z: mm(-0.02), nx: 0, nz: 1 }])

/** Countersunk hole: a bright bevel, a wall that falls into shadow and a dark floor. */
export function bore(parts: Parts, o: Outline, at: THREE.Matrix4, bevel: number, depth: number, rim: Role = 'frame') {
  const inner = inset(o, bevel)
  parts.add(rim, bevelled(o, bevel), at)
  parts.add('bore', holeWall(inner, -bevel, -depth), at)
  parts.add('void', fill(inner, -depth), at)
}

/** Speaker or microphone slot: a short bore closed by a woven screen. */
export function slot(parts: Parts, o: Outline, size: [number, number], at: THREE.Matrix4) {
  const bevel = mm(0.1)
  const floor = mm(-0.4)
  const pitch: [number, number] = [mm(MESH.pitch[0]), mm(MESH.pitch[1])]
  const [columns, rows] = size.map((v, i) => Math.ceil(v / pitch[i] / 2) * 2)
  const screen = grilleStrip({ ...MESH, columns, rows, pitch })
  // One material serves slots of every size, so each takes its piece from the middle of a large sheet.
  const uv = screen.getAttribute('uv')
  const [u, v] = [(MESH.columns - columns) / 2, (MESH.rows - rows) / 2]
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + u * pitch[0], uv.getY(i) + v * pitch[1])
  parts.add('frame', bevelled(o, bevel), at)
  parts.add('bore', holeWall(inset(o, bevel), -bevel, floor), at)
  parts.add('mesh', place(screen, 0, 0, floor), at)
}

/** Raised key with softened edges, standing in a dark clearance gap. */
export function button(parts: Parts, length: number, width: number, height: number, at: THREE.Matrix4) {
  const o = pill(length, width)
  const r = mm(0.32)
  const wall = (z: number) => ({ inset: 0, z, nx: 1, nz: 0 })
  parts.add('button', [fill(inset(o, r), height), loft(o, [...arc(r, height - r, r, 90, 0, 6), wall(mm(-0.05))])], at)
  parts.add('gasket', loft(o, [wall(mm(-0.05)), wall(mm(-0.8))]), at)
}

/** Flush sapphire key: a polished collar around a slightly dished glass face. */
export function glassKey(parts: Parts, length: number, width: number, at: THREE.Matrix4) {
  const o = pill(length, width)
  const collar = mm(0.26)
  const face = inset(o, collar)
  const r = mm(0.08)
  const top = -r - mm(0.01)
  parts.add('button', loft(o, [...arc(collar, top, r, 160, 90, 4), ...arc(r, top, r, 90, 0, 4)]), at)
  parts.add('void', loft(o, facet(collar + mm(0.05), mm(-0.2), collar - mm(0.02), mm(-0.2))), at)
  parts.add('key', place(plate(inset(face, mm(0.04)), mm(0.4), mm(0.06), mm(0.06), 3), 0, 0, mm(-0.25)), at)
}

/** Socket with a centre tongue and its contacts, deep enough to look into. */
export function usb(parts: Parts, length: number, width: number, at: THREE.Matrix4) {
  const o = pill(length, width, 16)
  const depth = mm(6.4)
  bore(parts, o, at, mm(0.24), depth)
  const tongue = roundedRect(length * 0.74, mm(0.72), mm(0.3), 0, 4)
  const top = mm(-0.9)
  parts.add('gasket', [fill(tongue, top), loft(tongue, facet(0, top, 0, -depth))], at)
  const pins: THREE.BufferGeometry[] = []
  const pitch = mm(0.5)
  for (let i = 0; i < 12; i++) {
    for (const s of [1, -1]) {
      const pin = fill(roundedRect(mm(0.28), mm(3.4), mm(0.05), 0, 1))
      // Pins lie along the tongue's two faces, running into the socket.
      pins.push(place(pin, (i - 5.5) * pitch, s * mm(0.37), top - mm(2), s > 0 ? -Math.PI / 2 : Math.PI / 2))
    }
  }
  parts.add('contact', merge(pins), at)
}

/** Five-lobed star, traced once and reused as a hole and as its wall. */
function star(r: number): Outline {
  const points: THREE.Vector2[] = []
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2
    const k = r * (0.8 + 0.2 * Math.cos(a * 5))
    points.push(new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k))
  }
  return polygon(points)
}

/** Pentalobe screw, sunk a little below the wall. */
export function screw(parts: Parts, diameter: number, at: THREE.Matrix4) {
  const o = circle(diameter / 2, 32)
  const head = inset(o, mm(0.07))
  const z = mm(-0.16)
  const drive = star(diameter * 0.27)
  parts.add('frame', loft(o, facet(mm(0.05), mm(-0.05), 0, 0)), at)
  parts.add('bore', holeWall(inset(o, mm(0.05)), mm(-0.05), mm(-0.5)), at)
  const r = mm(0.08)
  parts.add('steel', [fill(inset(head, r), z, 1, [drive]), loft(head, arc(r, z - r, r, 90, 0, 3))], at)
  parts.add('bore', holeWall(drive, z, z - mm(0.5)), at)
  parts.add('void', [fill(drive, z - mm(0.5)), fill(o, mm(-0.45), 1, [drive])], at)
}

/** Flush tray: a hairline seam and its eject hole. */
export function tray(parts: Parts, length: number, width: number, at: THREE.Matrix4) {
  const o = pill(length, width)
  const face = inset(o, mm(0.09))
  const r = mm(0.05)
  const hole = circle(mm(0.525), 20)
  const x = length / 2 - width / 2
  const seat = hole.points.map((p) => new THREE.Vector2(p.x + x, p.y))
  const outline = polygon(seat)
  parts.add('frame', [fill(inset(face, r), 0, 1, [outline]), loft(face, arc(r, -r, r, 90, 0, 3))], at)
  parts.add('bore', holeWall(outline, 0, mm(-1)), at)
  parts.add('void', [fill(outline, mm(-1)), loft(o, facet(mm(0.14), mm(-0.2), 0, mm(-0.2)))], at)
}

/** Flush plastic window in the middle of the top edge, laid over the frame and following its curve. */
export function antennaWindow(parts: Parts, length: number, width: number, top: number, edges: ProfilePoint[][]) {
  const columns = 40
  const rows = 12
  const r = width / 2
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= columns; i++) {
    const x = (-Math.cos((i / columns) * Math.PI) * length) / 2
    const cap = Math.max(0, Math.abs(x) - (length / 2 - r))
    const half = Math.sqrt(Math.max(0, r * r - cap * cap))
    for (let k = 0; k <= rows; k++) {
      const z = half * ((k / rows) * 2 - 1)
      const p = atHeight(z > 0 ? edges[0] : edges[1], z)
      pos.push(x, top - p.inset + mm(0.012), z)
      nor.push(0, p.nx, p.nz)
      uv.push(x, z)
      if (i === columns || k === rows) continue
      const a = i * (rows + 1) + k
      idx.push(a, a + 1, a + rows + 1, a + rows + 1, a + 1, a + rows + 2)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  parts.add('band', g)
}

/**
 * Stylus cap on the bottom edge. It wraps around the corner, so it is built
 * from slices of the body outline instead of a flat plate.
 */
export function stylusCap(
  parts: Parts,
  s: { x: number; width: number; height: number; proud: number },
  body: Outline,
) {
  const across = 24
  const x0 = mm(s.x - s.width / 2)
  const reach = mm(s.width)
  const low = body.points.map((p, i) => ({ p, n: body.normals[i] })).filter(({ p, n }) => p.y < 0 && n.y < -0.2)
  low.sort((a, b) => a.p.x - b.p.x)
  const sample = (x: number) => {
    const i = Math.max(1, low.findIndex((q) => q.p.x >= x))
    const [a, b] = [low[i - 1], low[i]]
    const t = (x - a.p.x) / (b.p.x - a.p.x)
    return { p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize() }
  }
  const slab = (grow: number, proud: number, soft: number) => {
    const pos: number[] = []
    const nor: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    const rows = [-1, -0.94, -0.8, 0, 0.8, 0.94, 1]
    const half = mm(s.height / 2) + grow
    const r = half * 0.72
    for (let i = 0; i <= across; i++) {
      const f = 0.5 - 0.5 * Math.cos((i / across) * Math.PI)
      const x = x0 - grow + (reach + grow * 2) * f
      const { p, n } = sample(x)
      const end = Math.min(x - (x0 - grow), x0 + reach + grow - x)
      // Rounded ends: the slab narrows along a quarter circle.
      const z = half - r + (end >= r ? r : Math.sqrt(Math.max(0, r * r - (r - end) ** 2)))
      const side = end < soft ? 1 - end / soft : 0
      const dir = f < 0.5 ? -1 : 1
      for (const v of rows) {
        const edge = Math.abs(v) > 0.8 ? (Math.abs(v) - 0.8) / 0.2 : 0
        const sink = soft * Math.max(edge * edge, side * side)
        const out = proud - sink
        const lean = dir * side * 0.8
        const tilt = new THREE.Vector3(n.x - lean * n.y, n.y + lean * n.x, Math.sign(v) * edge * 1.2)
        tilt.normalize()
        pos.push(p.x + n.x * out, p.y + n.y * out, v * z)
        nor.push(tilt.x, tilt.y, tilt.z)
        uv.push(x, v * z)
      }
    }
    const cols = rows.length
    for (let i = 0; i < across; i++)
      for (let k = 0; k < cols - 1; k++) {
        const a = i * cols + k
        idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1)
      }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    return g
  }
  parts.add('void', slab(mm(0.12), mm(0.02), mm(0.001)))
  parts.add('stylus', slab(0, mm(s.proud), mm(0.25)))
}
