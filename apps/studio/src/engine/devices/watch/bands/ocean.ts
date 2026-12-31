import * as THREE from 'three'
import { loft, roundedRect } from '../../kit/geometry'
import { type Opening, Sheet, type Surface, gridLines, skin, steps, surface } from '../../kit/surface'
import { Parts, smooth, wire } from '../parts'
import type { StrapSpec } from '../specs'
import { type Loop, ROOT } from '../strap'
import type { BandDesign, BandSlot } from './index'
import { flare } from './sport'

/** Distance from tube to tube. */
const PITCH = 6.6
/** Middle of the first tube. */
const FIRST = 9.4
const HALF_W = 12.05
/** Half thickness outwards and towards the wrist, at a tube and in the valley between two. */
const OUT = { rib: 2.1, web: 1 }
const IN = { rib: 1.85, web: 0.95 }
/** Rounding of the long edges along the tubes. The lug is a full round, like the slot it slides into. */
const FILLET = 0.45
/** Radius of the open tubes. */
const BORE = 1.3

const { smoothstep } = THREE.MathUtils

interface Tubes {
  count: number
  slots: number[]
}

function tubes(strap: StrapSpec, { count, slots }: Tubes): Sheet {
  const last = FIRST + (count - 1) * PITCH
  const end = last + OUT.rib
  const width = flare(strap, HALF_W, 12, 2.3)
  const lug = strap.lug.thickness / 2

  /** 0 in a valley, 1 on top of a tube. The surface is one soft wave that starts at the lug. */
  const rib = (s: number) => {
    const start = FIRST - PITCH
    const turn = s < start ? 0 : s < FIRST - PITCH / 2 ? (s - start) / PITCH : (s - FIRST) / PITCH
    return ((1 + Math.cos(turn * Math.PI * 2)) / 2) ** 0.8
  }
  const round = (s: number) => FILLET + (lug * 0.97 - FILLET) * (1 - smoothstep(s, -3, 5))
  const fillet = (s: number, h: number) => Math.min(round(s), h * 0.97)
  const height = (s: number, side: typeof OUT) => {
    // The last tube closes in a full round.
    if (s > last) return Math.max(0.03, side.rib * Math.sqrt(Math.max(0, 1 - ((s - last) / OUT.rib) ** 2)))
    const base = lug + (side.rib - lug) * smoothstep(s, -4, 4)
    return side.web + (base - side.web) * rib(s)
  }
  const halfW = (s: number) => width(s) - 0.3 * (1 - rib(Math.min(s, last))) - 0.7 * smoothstep(s, last + 0.8, end) ** 2

  const holes = slots.map(
    (s): Opening => ({
      u: 0,
      v: s,
      a: 2.2,
      b: 0.92,
      margin: 0.45,
      lip: 0.12,
      depth: OUT.web,
      axis: new THREE.Vector3(0, 0, 1),
      floor: false,
      light: 0.15,
      detail: 4,
    }),
  )
  const rows = [
    ...steps(-ROOT, FIRST - PITCH, 1.2),
    ...steps(FIRST - PITCH, last, PITCH / 10).slice(1),
    ...[0.25, 0.48, 0.68, 0.84, 0.94, 0.99].map((t) => last + t * OUT.rib),
    end,
  ]
  const tubes = Array.from({ length: count }, (_, k) => FIRST + k * PITCH)
  const borders = tubes.flatMap((s) => [s - BORE - 0.35, s + BORE + 0.35])
  const vs = gridLines(rows, holes, 'v', borders)

  // Occlusion: the valleys see less of the studio.
  const light = (s: number) => 0.72 + 0.28 * smoothstep(rib(Math.min(s, last)), 0, 0.7)
  const core = HALF_W - FILLET
  const bend = FILLET * (Math.PI / 2)
  const out = new Sheet()
  const face = (sign: 1 | -1, side: typeof OUT): Surface =>
    surface((u, s, p) => {
      const w = halfW(s)
      const h = height(s, side)
      const f = fillet(s, h)
      const over = Math.abs(u) - core
      let x = (Math.min(Math.abs(u), core) / core) * (w - round(s))
      let z = h
      if (over > 0) {
        const a = Math.min(1, over / bend) * (Math.PI / 2)
        x += round(s) * Math.sin(a)
        z = h - f * (1 - Math.cos(a)) - Math.max(0, over - bend)
      }
      p.set(-sign * Math.sign(u) * x, s, sign * z)
    })
  const across = [...steps(0, 1, 1 / 4).map((t) => core + t * bend).slice(1)]
  for (const [sign, side] of [
    [1, OUT],
    [-1, IN],
  ] as const) {
    const cuts = holes.map((h) => ({ ...h, depth: side.web, axis: new THREE.Vector3(0, 0, sign) }))
    const us = gridLines(steps(-core, core, 7), cuts, 'u')
    const all = [...across.map((v) => -v).reverse(), ...us, ...across]
    out.append(skin(face(sign, side), all, vs, cuts, { light: (_u, s) => light(s) * (sign === 1 ? 1 : 0.75) }))
  }

  // Side walls, with the open ends of the tubes.
  const tall = OUT.rib + IN.rib - 2 * FILLET
  const wall = (sign: 1 | -1): Surface =>
    surface((u, v, p) => {
      const s = sign * u
      const top = height(s, OUT)
      const low = height(s, IN)
      const a = top - fillet(s, top)
      const b = -low + fillet(s, low)
      p.set(sign * halfW(s), s, a + (b - a) * (v / tall + 0.5))
    })
  const ends = Array.from(
    { length: count },
    (_, k): Opening => ({
      u: FIRST + k * PITCH,
      v: 0,
      a: BORE,
      b: BORE,
      margin: [0.35, 0.18],
      lip: 0.12,
      depth: 7,
      light: 0,
      detail: 5,
    }),
  )
  const high = gridLines(steps(-tall / 2, tall / 2, 0.9), ends, 'v')
  out.append(skin(wall(1), vs, high, ends, { light }))
  const mirrored = ends.map((e) => ({ ...e, u: -e.u }))
  out.append(skin(wall(-1), vs.map((v) => -v).reverse(), high, mirrored, { light: (u) => light(-u) }))
  return out
}

/** Moulded band of hollow tubes with a wire buckle and a matching keeper. */
export function oceanBand(strap: StrapSpec, loop: Loop): BandDesign {
  const upper = 8
  // The buckle's wire runs through the last tube of the short half.
  const hinge = FIRST + (upper - 1) * PITCH
  const reach = 8.8
  const keeper = hinge - PITCH * 2.5

  const top = new Parts<BandSlot>().add('strap', tubes(strap, { count: upper, slots: [] }))
  const tilt = 0.33
  const lean = (g: THREE.BufferGeometry) =>
    g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, tilt, 1, -tilt * hinge + 0.15, 0, 0, 0, 1))
  const r = 1.2
  const frame = wire(roundedRect(28.8, reach, 3.9, 0.3, 14), r, 1, 16).translate(0, hinge + reach / 2, 0)
  top.add('hardware', lean(frame))
  const prong = new THREE.CapsuleGeometry(0.95, reach - 0.6, 6, 16).translate(0, hinge + reach / 2 + 0.3, 1.15)
  top.add('hardware', lean(prong))
  const barrel = smooth([[0.5, 1.85], [0.1, 1.7], [0, 1.3], [0, -1.3], [0.1, -1.7], [0.5, -1.85]])
  top.add('hardware', lean(loft(roundedRect(4, 2.6, 1.1, 0.3, 6), barrel).translate(0, hinge, 0)))
  const ring = wire(roundedRect(27.4, 9, 3.4, 0.3, 14), 0.9, 1, 14).rotateX(Math.PI / 2).translate(0, keeper, 1.95)
  top.add('hardware', ring)

  // The slot under the prong decides where the other slots fall.
  const under = loop.length - hinge - reach * 0.5
  const phase = FIRST + PITCH / 2
  const count = Math.round((loop.length - keeper + 5 - FIRST) / PITCH)
  const shift = under - phase - Math.round((under - phase) / PITCH) * PITCH
  const slots = Array.from({ length: count - 1 }, (_, k) => phase + k * PITCH).filter((s) => s > under - 6 * PITCH)
  const bottom = new Parts<BandSlot>().add('strap', tubes(strap, { count, slots }))

  const far = loop.length - hinge - reach - shift
  return {
    top: { parts: top, length: hinge + reach + 3, rise: () => 0 },
    bottom: {
      parts: bottom,
      length: FIRST + count * PITCH,
      rise: (s) => -0.35 * smoothstep(s, far - 14, far - 2) + 4.05 * smoothstep(s, far + 0.6, far + reach + 1.2),
    },
  }
}
