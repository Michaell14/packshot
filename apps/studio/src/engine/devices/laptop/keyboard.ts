import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import {
  type Outline,
  type ProfilePoint,
  arc,
  circle,
  fill,
  inset,
  merge,
  mesh,
  mm,
  place,
  plate,
  roundedRect,
  translate,
  turned,
} from '../kit/geometry'
import { grid } from '../kit/mesh'
import { pocket } from '../kit/walls'
import type { LaptopFinish } from './finishes'
import { type Atlas, atlasFor, legendPaint, marks } from './legends'
import * as paint from './paints'
import type { LaptopSpec } from './specs'

/** Centre-to-centre spacing and the gap between caps. */
const PITCH = { x: 19, y: 18.5 }
const GAP = 2.5
const CAP = { height: 16, radius: 2, edge: 0.42, dish: 0.22, above: 0.1, skirt: 2 }
/** Height of the print above its cap, just enough to clear the coarser facets of the dish. */
const PRINT = 0.03
/** Depth of the web between the keys, and of the dark space under it. */
const WEB = 1.4
const FLOOR = 2.8

export interface Key {
  code: string
  x: number
  y: number
  w: number
  h: number
}

/** Places a layout around the centre of the keyboard well. */
export function layout(rows: LaptopSpec['keyboard']['rows']): Key[] {
  const keys: Key[] = []
  rows.forEach((row, r) => {
    const parsed = row.map((k) => {
      const [, code, units] = /^(.+?)(?::([\d.]+))?$/.exec(k)!
      return { code, units: Number(units ?? 1) }
    })
    const y = ((rows.length - 1) / 2 - r) * PITCH.y
    let x = (-parsed.reduce((sum, k) => sum + k.units, 0) * PITCH.x) / 2
    for (const { code, units } of parsed) {
      if (code === 'arrows') {
        const w = PITCH.x - GAP
        const h = CAP.height / 2 - 0.2
        const at = (i: number) => x + (i + 0.5) * PITCH.x
        const low = y - (CAP.height - h) / 2
        keys.push(
          { code: 'left', x: at(0), y: low, w, h },
          { code: 'up', x: at(1), y: y + (CAP.height - h) / 2, w, h },
          { code: 'down', x: at(1), y: low, w, h },
          { code: 'right', x: at(2), y: low, w, h },
        )
      } else keys.push({ code, x: x + (units * PITCH.x) / 2, y, w: units * PITCH.x - GAP, h: CAP.height })
      x += units * PITCH.x
    }
  })
  return keys
}

/** Height and slope of the finger dish. Wide keys are only hollow from front to back. */
function dish(w: number, h: number, x: number, y: number): [z: number, dx: number, dy: number] {
  const p = w > h * 1.3 ? 8 : 2
  const u = Math.min(1, Math.abs(x) / (w / 2))
  const v = Math.min(1, Math.abs(y) / (h / 2))
  const a = 1 - u ** p
  const b = 1 - v * v
  return [
    -CAP.dish * a * b,
    (CAP.dish * p * u ** (p - 1) * Math.sign(x) * b) / (w / 2),
    (CAP.dish * a * 2 * v * Math.sign(y)) / (h / 2),
  ]
}

/** One key cap with its top at z = 0. `hole` leaves room for a sensor. */
function cap(w: number, h: number, hole = 0): THREE.BufferGeometry {
  const e = CAP.edge
  const outline = roundedRect(w, h, CAP.radius, 0.4, 7)
  const n = outline.points.length
  // `k` shrinks a ring towards the middle, `shade` darkens the skirt between the keys.
  const rows: (ProfilePoint & { k: number; shade: number })[] = [
    ...(hole ? [] : [0, 0.45, 0.8].map((k) => ({ inset: e, z: 0, nx: 0, nz: 1, k, shade: 1 }))),
    ...arc(e, -e, e, 90, 4, 4).map((p) => ({ ...p, k: 1, shade: 1 })),
    { inset: -0.06, z: -CAP.skirt, nx: 1, nz: 0.05, k: 1, shade: 0.12 },
  ]
  const color: number[] = []
  const g = grid(n + 1, rows.length, (c, r, position, normal) => {
    const { inset: d, z, nx, nz, k, shade } = rows[r]
    const p = outline.points[c % n]
    const out = outline.normals[c % n]
    const x = (p.x - out.x * d) * k
    const y = (p.y - out.y * d) * k
    const [sink, dx, dy] = hole ? [0, 0, 0] : dish(w, h, x, y)
    position.set(x, y, z + sink)
    normal.set(out.x * nx - dx * nz, out.y * nx - dy * nz, nz).normalize()
    color.push(shade, shade, shade)
  })
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
  if (!hole) return g
  const face = fill(inset(outline, e), 0, 1, [circle(hole, 48)])
  const white = new Float32Array(face.getAttribute('position').count * 3).fill(1)
  face.setAttribute('color', new THREE.BufferAttribute(white, 3))
  return merge([g, face])
}

const scaled = (g: THREE.BufferGeometry) => g.scale(mm(1), mm(1), mm(1))

/** Printed marks for all keys in one mesh, laid onto the curve of each cap. */
function legends(keys: Key[], atlas: Atlas, style: 'mac' | 'pc'): THREE.BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (const key of keys) {
    for (const m of marks(key.code, key.w, key.h, style)) {
      const r = atlas.region(m)
      const cols = Math.max(1, Math.ceil(r.w / 2.5))
      const rows = Math.max(1, Math.ceil(r.h / 1.6))
      const start = pos.length / 3
      for (let j = 0; j <= rows; j++) {
        for (let i = 0; i <= cols; i++) {
          const x = m.x + r.dx + (i / cols - 0.5) * r.w
          const y = m.y + r.dy + (0.5 - j / rows) * r.h
          const [z, dx, dy] = dish(key.w, key.h, x, y)
          pos.push(key.x + x, key.y + y, CAP.above + z + PRINT)
          nor.push(-dx, -dy, 1)
          uv.push(r.uv[0] + (r.uv[2] - r.uv[0]) * (i / cols), r.uv[1] + (r.uv[3] - r.uv[1]) * (j / rows))
          if (i < cols && j < rows) {
            const a = start + j * (cols + 1) + i
            const b = a + cols + 1
            idx.push(a, b, a + 1, a + 1, b, b + 1)
          }
        }
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

/** Fingerprint reader: a satin disc sunk into its key inside a thin polished ring. */
function sensor(key: Key, diameter: number) {
  const r = diameter / 2
  const at = (g: THREE.BufferGeometry) => place(g, key.x, key.y, CAP.above)
  return {
    hole: r,
    ring: at(
      turned([
        [r - 0.3, -0.25],
        [r - 0.26, -0.05],
        [r - 0.08, -0.03],
        [r, -0.1],
      ]),
    ),
    disc: at(fill(circle(r - 0.3, 48), -0.22)),
  }
}

export interface Keyboard {
  root: THREE.Group
  repaint(finish: LaptopFinish): void
  dispose(): void
}

/**
 * The whole keyboard with the deck plane at z = 0. The deck needs a hole of
 * `wellHole` around it.
 */
export function keyboard(spec: LaptopSpec['keyboard'], kit: MaterialKit, finish: LaptopFinish): Keyboard {
  const root = new THREE.Group()
  const painted: { part: THREE.Mesh; paint: (f: LaptopFinish) => THREE.Material }[] = []
  const add = (part: THREE.Mesh, make: (f: LaptopFinish) => THREE.Material) => {
    part.material = make(finish)
    painted.push({ part, paint: make })
    root.add(part)
  }
  const put = (g: THREE.BufferGeometry, make: (f: LaptopFinish) => THREE.Material) =>
    add(mesh(scaled(g), make(finish), 'receive'), make)

  const keys = layout(spec.rows)
  const outline = roundedRect(spec.well.w, spec.well.h, spec.well.radius, 0.4, 10)
  const cut = (k: Key): Outline => translate(roundedRect(k.w + 0.7, k.h + 0.7, CAP.radius + 0.3, 0.4, 4), k.x, k.y)
  // The two vertical arrows share one cut-out.
  const holes = keys
    .filter((k) => k.code !== 'down')
    .map((k) => cut(k.code === 'up' ? { ...k, y: k.y - (CAP.height - k.h) / 2, h: CAP.height } : k))
  put(pocket(outline, WEB, 0.25), (f) => paint.well(kit, f))
  put(fill(outline, -WEB, 1, holes), (f) => paint.web(kit, f))
  put(fill(outline, -FLOOR), () => paint.black(kit))

  const groups = new Map<string, Key[]>()
  for (const k of keys) {
    const id = k.code === 'touchid' ? k.code : `${k.w}x${k.h}`
    groups.set(id, [...(groups.get(id) ?? []), k])
  }
  const matrix = new THREE.Matrix4()
  const keyPaint = (f: LaptopFinish) => paint.key(kit, f)
  for (const [id, list] of groups) {
    const reader = id === 'touchid' ? sensor(list[0], spec.sensor ?? 10) : undefined
    const caps = new THREE.InstancedMesh(scaled(cap(list[0].w, list[0].h, reader?.hole)), keyPaint(finish), list.length)
    list.forEach((k, i) => caps.setMatrixAt(i, matrix.makeTranslation(mm(k.x), mm(k.y), mm(CAP.above))))
    caps.castShadow = caps.receiveShadow = true
    add(caps, keyPaint)
    if (reader) {
      put(reader.ring, (f) => paint.sensorRing(kit, f))
      put(reader.disc, (f) => paint.sensorDisc(kit, f))
    }
  }

  const homing = keys
    .filter((k) => k.code === 'f' || k.code === 'j')
    .map((k) => {
      const bar = plate(roundedRect(3.4, 0.9, 0.45, 0, 6), 0.4, 0.16, 0.05, 4)
      return place(bar, k.x, k.y - 5.1, CAP.above + dish(k.w, k.h, 0, -5.1)[0])
    })
  put(merge(homing), (f) => paint.bar(kit, f))

  const atlas = atlasFor(spec.legends, () => keys.flatMap((k) => marks(k.code, k.w, k.h, spec.legends)))
  const print = mesh(scaled(legends(keys, atlas, spec.legends)), paint.black(kit), 'receive')
  add(print, (f) => legendPaint(kit, atlas, spec.legends, f.keys.legend, f.keys.glow ?? 0))

  return {
    root,
    repaint(f) {
      for (const p of painted) p.part.material = p.paint(f)
    },
    dispose() {
      for (const { part } of painted) if (part instanceof THREE.InstancedMesh) part.dispose()
    },
  }
}
