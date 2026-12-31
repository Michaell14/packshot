import * as THREE from 'three'
import { type Outline, circle, fill, inset, merge, place, plate, polygon, roundedRect } from '../kit/geometry'
import { pocket } from '../kit/walls'
import type { PortKind } from './specs'

/**
 * Sockets, modelled looking straight into them: x to the right, y up, z out of
 * the case with the wall at z = 0. Each has a machined lip, a liner, a floor
 * and the parts inside, so they hold up when a macro shot looks in at an angle.
 */

/** Steel, gold and plastic carry vertex colours that fade towards the bottom of the socket. */
export type PortPaint = 'body' | 'contact' | 'steel' | 'gold' | 'plastic' | 'black'

export interface PortModel {
  /** Hole needed in the wall. */
  hole: Outline
  parts: [PortPaint, THREE.BufferGeometry][]
}

const LIP = 0.16

/** Polygon with circular corners, one radius per point. */
export function roundPolygon(points: [number, number][], radii: number[], steps = 6): Outline {
  const out: THREE.Vector2[] = []
  points.forEach(([x, y], i) => {
    const p = new THREE.Vector2(x, y)
    const prev = new THREE.Vector2(...points[(i + points.length - 1) % points.length]).sub(p)
    const next = new THREE.Vector2(...points[(i + 1) % points.length]).sub(p)
    const half = Math.abs(prev.angleTo(next)) / 2
    const r = radii[i]
    if (r <= 0) {
      out.push(p)
      return
    }
    const a = p.clone().addScaledVector(prev.normalize(), r / Math.tan(half))
    const b = p.clone().addScaledVector(next.normalize(), r / Math.tan(half))
    const centre = p.clone().addScaledVector(prev.clone().add(next).normalize(), r / Math.sin(half))
    const from = a.clone().sub(centre).angle()
    let sweep = b.clone().sub(centre).angle() - from
    if (sweep > Math.PI) sweep -= Math.PI * 2
    if (sweep < -Math.PI) sweep += Math.PI * 2
    for (let k = 0; k <= steps; k++) {
      const t = from + (sweep * k) / steps
      out.push(new THREE.Vector2(centre.x + Math.cos(t) * r, centre.y + Math.sin(t) * r))
    }
  })
  return polygon(out)
}

/** Case wall, then a sheet-metal sleeve `gap` smaller that runs down to a dark floor. */
function sleeve(outline: Outline, gap: number, start: number, depth: number, liner: PortPaint): PortModel {
  const inner = inset(outline, gap)
  return {
    hole: inset(outline, -LIP),
    parts: [
      ['body', pocket(outline, start, LIP, 4)],
      [
        liner,
        merge([
          fill(outline, -start, 1, [inset(inner, -0.06)]),
          place(pocket(inner, depth - start, 0.06, 2, 5), 0, 0, -start),
        ]),
      ],
      ['black', fill(inner, -depth)],
    ],
  }
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.05) =>
  place(plate(roundedRect(w, h, r, 0, 2), d, 0.03, 0.03, 1), x, y, z)

/** Spring contact. Too small to show a rounded edge. */
const contact = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z)

/** Evenly spaced copies along x. */
const row = (n: number, pitch: number, make: (x: number) => THREE.BufferGeometry) =>
  merge(Array.from({ length: n }, (_, i) => make((i - (n - 1) / 2) * pitch)))

const MODELS: Record<PortKind, (size?: [w: number, h: number]) => PortModel> = {
  'usb-c': ([w, h] = [8.6, 2.77]) => {
    const m = sleeve(roundedRect(w, h, h / 2 - 0.005, 0, 12), 0.2, 0.55, 6, 'steel')
    m.parts.push(
      ['plastic', box(6.6, 0.7, 4.6, 0, 0, -3.5, 0.2)],
      ['gold', merge([0.36, -0.36].map((y) => row(12, 0.5, (x) => contact(0.24, 0.04, 3.6, x, y, -3.8))))],
    )
    return m
  },
  magsafe: () => {
    const outline = roundedRect(17.6, 3.3, 1.65, 0, 14)
    const island = roundedRect(11.05, 1.2, 0.6, 0, 10)
    const depth = 1.75
    return {
      hole: inset(outline, -LIP),
      parts: [
        ['body', merge([pocket(outline, depth, LIP, 4), fill(outline, -depth, 1, [inset(island, -0.08)])])],
        ['contact', place(plate(island, 0.7, 0.12), 0, 0, -depth)],
        ['black', fill(inset(island, -0.08), -depth - 0.3)],
        ['steel', row(5, 2.05, (x) => place(plate(circle(0.3, 16), 0.3, 0.12, 0.12, 3), x, 0, -depth + 0.36))],
      ],
    }
  },
  audio: ([d] = [4, 4]) => {
    const outline = circle(d / 2, 48)
    const m = sleeve(outline, 0.24, 0.7, 9, 'plastic')
    const ring = circle(d / 2 - 0.22, 48)
    m.parts.push(['steel', place(pocket(inset(ring, 0.06), 0.5, 0.03), 0, 0, -2.2)])
    return m
  },
  hdmi: () => {
    const outline = roundPolygon(
      [
        [7.2, -0.55],
        [7.2, 2.35],
        [-7.2, 2.35],
        [-7.2, -0.55],
        [-5.35, -2.35],
        [5.35, -2.35],
      ],
      [0.7, 0.55, 0.55, 0.7, 0.7, 0.7],
    )
    const m = sleeve(outline, 0.28, 0.6, 8, 'steel')
    m.parts.push(
      ['plastic', box(10.4, 1.05, 5.6, 0, 0.35, -4.4, 0.15)],
      ['gold', row(10, 0.98, (x) => contact(0.42, 0.05, 4.2, x, -0.2, -3.9))],
    )
    return m
  },
  sd: () => {
    const m = sleeve(roundedRect(26.6, 2.5, 0.85, 0, 8), 0.12, 0.5, 9, 'plastic')
    m.parts.push(['steel', row(9, 2.55, (x) => contact(1.1, 0.12, 2.4, x, 0.72, -3.4))])
    return m
  },
  'usb-a': () => {
    const m = sleeve(roundedRect(13.2, 5.2, 0.5, 0, 5), 0.3, 0.45, 9, 'steel')
    m.parts.push(
      ['plastic', box(11, 1.75, 7, 0, 0.95, -5.1, 0.12)],
      ['gold', row(4, 2.35, (x) => contact(1.2, 0.08, 5.6, x, 0.06, -4.7))],
    )
    return m
  },
}

/** Light that still reaches a point `z` below the wall. */
const daylight = (z: number) => 0.06 + 0.94 * Math.exp(Math.min(0, z + 0.4) * 0.55)

export function port(kind: PortKind, size?: [w: number, h: number]): PortModel {
  const model = MODELS[kind](size)
  for (const [name, g] of model.parts) {
    if (name !== 'steel' && name !== 'gold' && name !== 'plastic') continue
    const p = g.getAttribute('position')
    const color = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) color.fill(daylight(p.getZ(i)), i * 3, i * 3 + 3)
    g.setAttribute('color', new THREE.BufferAttribute(color, 3))
  }
  return model
}
