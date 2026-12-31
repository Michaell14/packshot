import * as THREE from 'three'
import { type Outline, type ProfilePoint, circle, facet, fill, inset, loft } from '../kit/geometry'
import { Sheet, type Surface, boss, skin, steps, surface } from '../kit/surface'
import type { CaseSlot } from './case'
import { type Parts, darkInset, smooth } from './parts'
import { type CaseShape, rollDepth } from './shape'
import type { BackSpec, WatchSpec } from './specs'

/** Everything that faces the wrist. The side of the case ends at depth `end`. */
export function buildBack(parts: Parts<CaseSlot>, spec: WatchSpec, shape: CaseShape, outline: Outline, end: number) {
  const { back } = spec
  const c = spec.case
  const { reach } = c.back
  const roll = (from: number, count: number): ProfilePoint[] =>
    Array.from({ length: count + 1 }, (_, i) => {
      const d = from + ((reach - from) * i) / count
      const a = (1 - d / reach) ** (c.back.p - 1) / reach
      const b = rollDepth(c.back, d) ** (c.back.p - 1) / (c.depth - c.waist)
      const len = Math.hypot(a, b)
      return { inset: d, z: shape.z(shape.backAt(d)), nx: a / len, nz: -b / len }
    })
  const start = shape.insetAt(end)
  const plate = back.crystal === undefined ? 'metal' : 'ceramic'
  if (plate === 'metal') parts.add(plate, loft(outline, roll(start, 10)))
  else {
    // The metal turns in at the seam and the crystal starts just behind it.
    const z = shape.z(end)
    parts.add('metal', loft(outline, facet(start, z, start + 0.1, z + 0.3)), 0.2)
    const edge = start + 0.06
    parts.add(plate, loft(outline, [...facet(edge, z + 0.2, edge, z), ...roll(edge, 10)]))
  }
  const flat = shape.z(c.depth)
  const rim = circle(back.dome.r, 96)
  parts.add(plate, fill(inset(outline, reach), flat, -1, [rim]))
  buildDome(parts, back, rim, flat)

  const metal = new Sheet()
  if (back.release) {
    const { a, b, y } = back.release
    const plug = smooth([[b, 0.02], [0.35, 0.02], [0.12, -0.02], [0, -0.1], [0, -0.3]])
    for (const v of [y, -y]) {
      boss(metal, shape.back, { u: 0, v, a: a + 0.1, b: b + 0.1 }, darkInset(b + 0.1))
      boss(metal, shape.back, { u: 0, v, a, b }, plug)
    }
  }
  if (back.screws) {
    const { r, at } = back.screws
    const head = smooth([[r, 0.05], [0.25, 0.05], [0.08, 0.02], [0, -0.05], [0, -0.2]])
    for (const [u, v] of at) {
      const seat = shape.backNear(u, v)
      boss(metal, seat, { u, v, a: r + 0.12, b: r + 0.12 }, darkInset(r + 0.12), 32)
      boss(metal, seat, { u, v, a: r, b: r }, head, 32)
      socket(metal, seat, u, v, r)
    }
  }
  parts.add('metal', metal)
}

/** Sensor glass with its electrodes, windows and lights. */
function buildDome(parts: Parts<CaseSlot>, back: BackSpec, rim: Outline, flat: number) {
  const { dome } = back
  const height = (r: number) => dome.step + (dome.rise - dome.step) * Math.max(0, 1 - (r / dome.r) ** 2) ** dome.e
  const rows = 16
  const rings: [number, number][] = [
    [0, flat + 0.3],
    [0, flat - dome.step * 0.55],
    [0.08, flat - dome.step * 0.8],
  ]
  for (let i = 1; i <= rows; i++) {
    const r = i === rows ? 0 : dome.r * Math.cos((i / rows) * (Math.PI / 2)) - 0.1
    rings.push([dome.r - r, flat - height(r)])
  }
  parts.add('sensor', loft(rim, smooth(rings)))

  const over = (lift: number) => surface((x, y, p) => p.set(x, y, flat - height(Math.hypot(x, y)) - lift))
  const bulge = over(0)
  // The windows share the glass around them, only lit a little from within.
  const glass = new Sheet()
  const { r: pupil } = back.windows
  const pane = smooth([[pupil, 0.03], [0.26, 0.03], [0.2, 0.022], [0, 0.015]]).map((k, i) => ({
    ...k,
    light: i < 2 ? 5 : 11,
  }))
  for (const [u, v] of back.windows.at) boss(glass, bulge, { u, v, a: pupil, b: pupil }, pane, 40)
  parts.add('sensor', glass)

  const chips = new Sheet()
  const { r } = back.leds
  const chip = smooth([[r, 0.04], [r * 0.4, 0.04], [0, 0.02]]).map((k, i) => ({ ...k, light: i < 2 ? 1.7 : 0.7 }))
  for (const [u, v] of back.leds.at) boss(chips, bulge, { u, v, a: r, b: r }, chip, 20)
  parts.add('electrode', chips)

  const { inner, outer, split, tab } = back.electrodes
  // A strip of even width runs between the halves, and their corners are round.
  const corner = Math.min(1.3, (outer - inner) * 0.3)
  const gap = (r: number) => {
    const d = Math.max(0, corner - Math.min(r - inner, outer - r))
    return Math.asin(split / 2 / r) + (corner - Math.sqrt(Math.max(0, corner ** 2 - d ** 2))) / r
  }
  const plate = over(0.03)
  /** Distances from the round edge of an electrode. */
  const fine = [0, 0.04, 0.14, 0.3, 0.6, 1, 1.35]
  const radii = [
    ...fine.map((d) => outer - d),
    ...steps(inner + 1.35, outer - 1.35, 1.2).slice(1, -1).reverse(),
    ...fine.map((d) => inner + d).reverse(),
  ]
  for (const turn of [0, Math.PI]) {
    const half: Surface = (u, v, p, n) => {
      const r = radii[v]
      const a = turn + THREE.MathUtils.lerp(gap(r), Math.PI - gap(r), u)
      plate(Math.cos(a) * r, Math.sin(a) * r, p, n)
    }
    parts.add('electrode', skin(half, steps(0, 1, 1 / 48), radii.map((_, i) => i)))
    if (!tab) continue
    const strip: Surface = (u, v, p, n) => {
      const t = v / 6
      const w = tab + 1.2 * (1 - t) ** 5
      const y = outer - 0.15 + t * (back.dome.r - 0.35 - outer)
      const s = turn === 0 ? 1 : -1
      plate(-s * u * w, s * y, p, n)
    }
    parts.add('electrode', skin(strip, [-1, -0.5, 0, 0.5, 1], [6, 5, 4, 3, 2, 1, 0]))
  }
}

/** Five-lobed recess in the head of a screw, as a dark inset. */
function socket(sheet: Sheet, seat: Surface, x: number, y: number, r: number) {
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  const spot = (u: number, v: number) => {
    seat(u, v, p, n)
    return sheet.vertex(p.addScaledVector(n, 0.056), n, u, v, 0.03)
  }
  const hub = spot(x, y)
  const rim = Array.from({ length: 40 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2
    const k = r * (0.4 + 0.09 * Math.cos(5 * a))
    return spot(x + Math.cos(a) * k, y + Math.sin(a) * k)
  })
  for (let i = 0; i < rim.length; i++) sheet.triangle(hub, rim[(i + 1) % rim.length], rim[i])
}
