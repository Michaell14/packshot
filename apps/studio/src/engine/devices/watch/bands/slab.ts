import * as THREE from 'three'
import { type ProfilePoint, loft, polygon } from '../../kit/geometry'
import { type Opening, Sheet, type Surface, gridLines, skin, steps } from '../../kit/surface'

/**
 * A flat strap: any width along its length, soft edges, a rounded tip and
 * holes that go all the way through. Lives in flat strap space (see strap.ts).
 */
export interface SlabSpec {
  /** Where it starts. Below 0 is inside the case. */
  from: number
  to: number
  /** Half width at a distance along the strap. */
  halfW(s: number): number
  /** Length of the rounded tip. */
  tip: number
  /** How far the rounding reaches in from each side. The full half width unless set. */
  tipReach?: number
  thickness(s: number): number
  /** How far the rounding reaches in from the edge, and how full it is. */
  edge: { reach: number; p: number }
  /** Height of the gentle arch that the outside has across its width. */
  crown?(s: number): number
  /** Spacing of rows along the strap. */
  step: number
  /** Extra rows, for tight folds. */
  rows?: number[]
  holes?: { x: number; s: number; a: number; b: number; r?: number; lip: number; margin?: number }[]
  /** Width of a border kept in its own sheet, with texture coordinates that count from the edge. */
  trim?: number
  /** Occlusion on the side that faces the wrist. */
  underside?: number
}

export interface Slab {
  body: Sheet
  /** Rounded sides, plus the border when there is one. */
  edge: THREE.BufferGeometry
  trim: Sheet
}

const TIP_ROWS = 12

export function slab(o: SlabSpec): Slab {
  const shoulder = o.to - o.tip
  const wide = o.halfW(shoulder)
  const reach = Math.min(wide, o.tipReach ?? wide)
  // Rows run along the strap, then sweep around the tip.
  const outline = (v: number) => {
    if (v <= shoulder) return { x: o.halfW(v), y: v }
    if (v > o.to) return { x: 0, y: o.to }
    const a = ((v - shoulder) / o.tip) * (Math.PI / 2)
    return { x: wide - reach * (1 - Math.cos(a)), y: shoulder + o.tip * Math.sin(a) }
  }
  const core = o.halfW((o.from + shoulder) / 2) - o.edge.reach
  const holes: Opening[] = (o.holes ?? []).map((h) => ({
    u: -h.x,
    v: h.s,
    // Columns fan out where the strap widens, so holes there shrink to match.
    a: (h.a * core) / (o.halfW(h.s) - o.edge.reach),
    b: h.b,
    r: h.r,
    lip: h.lip,
    margin: h.margin ?? 0.6,
    depth: 0,
    floor: false,
    light: 0.12,
    detail: 7,
  }))
  const straight = gridLines(steps(o.from, shoulder, o.step), holes, 'v', o.rows)
  const around = Array.from({ length: TIP_ROWS }, (_, i) => shoulder + ((i + 1) / TIP_ROWS) * o.tip)
  const vs = [...straight, ...around, ...(reach < wide ? [o.to + 1] : [])]

  const right = vs.map(outline)
  const ring = polygon([
    ...right.map((p) => new THREE.Vector2(p.x, p.y)),
    ...right.slice(0, -1).toReversed().map((p) => new THREE.Vector2(-p.x, p.y)),
  ])
  // The root is cut straight, so its corner must not pull the first row inwards.
  ring.normals[0].set(1, 0)
  ring.normals[ring.normals.length - 1].set(-1, 0)
  ring.normals[vs.length - 1].set(0, 1)
  if (reach < wide) {
    ring.normals[vs.length - 2].set(0, 1)
    ring.normals[vs.length].set(0, 1)
  }

  const edge = loft(ring, softEdge(o.edge.reach, o.edge.p, o.thickness((o.from + shoulder) / 2) / 2))
  const position = edge.getAttribute('position')
  const flatten = (s: number) => o.thickness(THREE.MathUtils.clamp(s, o.from, o.to)) / 2
  const light = new Float32Array(position.count * 3)
  const below = o.underside ?? 0.8
  const uv = edge.getAttribute('uv')
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i) * flatten(y)
    position.setZ(i, z)
    const over = Math.abs(x) + (flatten(y) - z) * 0.8
    if (o.trim) uv.setXY(i, over - wide, y)
    else uv.setXY(i, Math.sign(x) * over, y)
    light.fill(THREE.MathUtils.lerp(below, 1, THREE.MathUtils.smoothstep(z / flatten(y), -1, 0.4)), i * 3, i * 3 + 3)
  }
  edge.setAttribute('color', new THREE.BufferAttribute(light, 3))
  // Inside the case nothing closes the strap. An end cap there is all needles, and depth is so far off inside of a
  // needle that specks of it shine through the display.
  if (o.from < 0) {
    const index = Array.from(edge.getIndex()!.array)
    const inside = (i: number) => position.getY(index[i]) <= o.from + 1e-4
    edge.setIndex(index.filter((_, i) => ![0, 1, 2].every((k) => inside(i - (i % 3) + k))))
  }

  // Faces start exactly where the rounded edge ends, row by row.
  const inner = right.map((p, i) => ({
    x: p.x - ring.normals[i].x * o.edge.reach,
    y: p.y - ring.normals[i].y * o.edge.reach,
  }))
  const border = (v: number) => {
    let i = 1
    while (i < vs.length - 1 && vs[i] < v) i++
    const t = (v - vs[i - 1]) / (vs[i] - vs[i - 1])
    const a = inner[i - 1]
    const b = inner[i]
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
  }
  const face =
    (sign: 1 | -1): Surface =>
    (u, v, p, n) => {
      const b = border(v)
      const half = Math.max(0, b.x)
      const side = (-sign * u) / core
      // Level where it meets the edge, and lower towards the tip, where the strap is narrow.
      const arch = sign > 0 && o.crown ? o.crown(b.y) * (half / core) ** 2 : 0
      const flat = 1 - side * side
      p.set(side * half, b.y, sign * flatten(b.y) + arch * flat * flat)
      n.set(half ? (4 * arch * side * flat) / half : 0, 0, sign).normalize()
    }
  const trimAt = o.trim ? core + o.edge.reach - o.trim : Number.POSITIVE_INFINITY
  const keep = o.trim ? [-trimAt, trimAt] : []
  const trim = new Sheet()
  const sheet = (u: number) => (Math.abs(u) > trimAt ? trim : undefined)
  const body = new Sheet()
  for (const sign of [1, -1] as const) {
    const cuts = holes.map((h) => {
      const at = new THREE.Vector3()
      face(sign)(sign * h.u, h.v, at, new THREE.Vector3())
      // Those from either side meet halfway through the strap.
      return { ...h, u: sign * h.u, depth: Math.abs(at.z), axis: new THREE.Vector3(0, 0, sign) }
    })
    const us = gridLines(steps(-core, core, 3.2), cuts, 'u', keep)
    body.append(skin(face(sign), us, vs, cuts, { light: () => (sign === 1 ? 1 : below), sheet }))
  }
  body.planar()
  trim.planar((x, y) => [Math.abs(x) - wide, y])
  return { body, edge, trim }
}

/** Edge from the top face around to the bottom one. Heights are shares of the half thickness, normals are true. */
function softEdge(reach: number, p: number, half: number, count = 5): ProfilePoint[] {
  const out: ProfilePoint[] = []
  for (let i = 0; i <= count * 2; i++) {
    const a = Math.PI / 2 - (i / count) * (Math.PI / 2)
    const c = Math.max(0, Math.cos(a))
    const s = Math.sin(a)
    const x = c ** (2 / p)
    const z = Math.sign(s) * Math.abs(s) ** (2 / p)
    const gx = x ** (p - 1) / reach
    const gz = (Math.sign(z) * Math.abs(z) ** (p - 1)) / half
    const len = Math.hypot(gx, gz) || 1
    out.push({ inset: reach * (1 - x), z, nx: gx / len, nz: gz / len })
  }
  return out
}
