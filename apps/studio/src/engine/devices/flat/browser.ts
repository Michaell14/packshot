import * as THREE from 'three'
import type { BuildContext, DeviceModel } from '../../contracts'
import type { MaterialKit } from '../../materials'
import { Assembly, finishOf } from '../kit/assembly'
import { COATED } from '../kit/coated-glass'
import { type Outline, circle, facet, fill, inset, loft, mm, place, polygon, screenSurface } from '../kit/geometry'
import { softEdge, softRect, stadium } from '../kit/housing'

interface WindowFinish {
  id: string
  shell: string
  bar: string
  field: string
  line: string
  dot: string
  glyph: string
  faint: string
}

const FINISHES: WindowFinish[] = [
  {
    id: 'light',
    shell: '#dfdfe3',
    bar: '#f4f4f6',
    field: '#e6e6ea',
    line: '#dadade',
    dot: '#c9c9ce',
    glyph: '#5d5e65',
    faint: '#a9aab1',
  },
  {
    id: 'dark',
    shell: '#2c2c30',
    bar: '#28282b',
    field: '#38383d',
    line: '#18181a',
    dot: '#56565c',
    glyph: '#c3c4ca',
    faint: '#7d7e86',
  },
]

/** Height of the bar above the page, and the ground front edge of the window. */
const BAR = 11.6
const EDGE = 0.8
const CORNER = 5.6

/** Self-lit glass, so the window's own controls match the page under any light and in any look. */
const pixels = (kit: MaterialKit, color: string) =>
  kit.custom(`window:${color}`, () => {
    const material = new THREE.MeshPhysicalMaterial({ color: '#000000', emissive: color, roughness: 0.05, ior: COATED })
    material.userData.ownLook = true
    return material
  })

/** The part of an outline above (1) or below (-1) a horizontal line. */
function half(o: Outline, y: number, side: 1 | -1): Outline {
  const points: THREE.Vector2[] = []
  o.points.forEach((a, i) => {
    const b = o.points[(i + 1) % o.points.length]
    if ((a.y - y) * side > 0) points.push(a)
    if ((a.y - y) * (b.y - y) < 0) points.push(new THREE.Vector2(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y), y))
  })
  return polygon(points)
}

/** Round-capped line through a list of points. */
function stroke(width: number, ...path: [number, number][]): THREE.BufferGeometry[] {
  return path.slice(1).map(([x1, y1], i) => {
    const [x0, y0] = path[i]
    const length = Math.hypot(x1 - x0, y1 - y0)
    return place(
      fill(stadium(length + width, width, 6)),
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      0,
      0,
      0,
      Math.atan2(y1 - y0, x1 - x0),
    )
  })
}

/** Outlined rounded square. */
const frame = (size: number, radius: number, width: number, w = size) => {
  const outer = softRect(w, size, radius, radius * 1.2, 8)
  return fill(outer, 0, 1, [inset(outer, width)])
}

/** A floating browser window. The page is the screen. */
export function buildBrowser({ info, kit }: BuildContext, finish: string): DeviceModel {
  const [w, h, d] = info.size
  const a = new Assembly(kit, finishOf(FINISHES, finish))
  const front = d / 2
  const outline = softRect(w, h, CORNER, CORNER * 1.4, 28)
  const face = inset(outline, EDGE)
  const fold = h / 2 - BAR

  a.add(
    [
      loft(outline, [
        ...softEdge(EDGE * 0.76, EDGE, front, 1, 10),
        ...facet(0, front - EDGE, 0, EDGE - front),
        ...softEdge(EDGE * 0.76, EDGE, -front, -1, 10),
      ]),
      fill(face, -front, -1),
    ],
    (f) => kit.plastic({ color: f.shell, roughness: 0.3, coat: 0.5 }),
  )
  a.add(fill(half(face, fold, 1), front), (f) => pixels(kit, f.bar))
  // Backs the seam between bar and page.
  a.add(fill(inset(outline, EDGE * 1.5), front - 0.3), kit.void())

  const middle = fold + (h / 2 - fold) / 2
  const draw = (parts: THREE.BufferGeometry[], color: (f: WindowFinish) => string, level = 1) =>
    a.add(parts.map((g) => g.translate(0, middle, front + level * 0.025)), (f) => pixels(kit, color(f)))
  const left = -w / 2
  const line = 0.3

  // Hairline between bar and page.
  draw([place(fill(softRect(w - 2 * EDGE, 0.14, 0.01, 0.01, 1)), 0, fold - middle + 0.07)], (f) => f.line)
  draw([0, 1, 2].map((i) => place(fill(circle(1.2, 40)), left + 7 + i * 4)), (f) => f.dot)

  const back = left + 32
  const field = { w: 104, h: 6.4 }
  draw([fill(softRect(field.w, field.h, 1.9, 2.6, 10))], (f) => f.field)
  draw(
    [
      place(frame(2.7, 0.65, line, 3.5), left + 23.4),
      ...stroke(line, [left + 22.75, -1.1], [left + 22.75, 1.1]),
      ...stroke(line, [back + 0.6, 1.3], [back - 0.7, 0], [back + 0.6, -1.3]),
      ...plus(-left - 14.8, line),
      ...tabs(-left - 8, line),
      ...share(-left - 21.6, line),
    ],
    (f) => f.glyph,
  )
  draw(
    [
      ...stroke(line, [back + 6.1, 1.3], [back + 7.4, 0], [back + 6.1, -1.3]),
      ...padlock(-14.6),
      place(fill(stadium(24, 1.15, 8)), 0.8),
      ...reload(field.w / 2 - 4, line * 0.85),
    ],
    (f) => f.faint,
    2,
  )

  const page = half(face, fold, -1)
  const pageHeight = fold + h / 2 - EDGE
  const centre = fold - pageHeight / 2
  const flat = polygon(page.points.map((p) => new THREE.Vector2(p.x, p.y - centre)))
  const screen = a.screen(screenSurface(flat, w - 2 * EDGE, pageHeight, front), w - 2 * EDGE, pageHeight, a.root, {
    ior: COATED,
  })
  screen.mesh.position.y = mm(centre)
  return {
    root: a.root,
    screens: [screen],
    setPose() {},
    setFinish: (id) => a.repaint(finishOf(FINISHES, id)),
    dispose: () => a.dispose(),
  }
}

const plus = (x: number, line: number) => [
  ...stroke(line, [x - 1.35, 0], [x + 1.35, 0]),
  ...stroke(line, [x, -1.35], [x, 1.35]),
]

const tabs = (x: number, line: number) => [
  place(frame(2.3, 0.6, line), x - 0.35, -0.35),
  ...stroke(line, [x - 0.5, 1.45], [x + 1.1, 1.45], [x + 1.45, 1.1], [x + 1.45, -0.5]),
]

const share = (x: number, line: number) => [
  ...stroke(
    line,
    [x - 0.75, 0.35],
    [x - 1.2, 0.35],
    [x - 1.2, -1.5],
    [x + 1.2, -1.5],
    [x + 1.2, 0.35],
    [x + 0.75, 0.35],
  ),
  ...stroke(line, [x, -0.6], [x, 1.7]),
  ...stroke(line, [x - 0.75, 1], [x, 1.75], [x + 0.75, 1]),
]

function padlock(x: number) {
  const shackle = Array.from({ length: 9 }, (_, i): [number, number] => {
    const t = (i / 8) * Math.PI
    return [x + Math.cos(t) * 0.5, 0.45 + Math.sin(t) * 0.5]
  })
  return [
    place(fill(softRect(1.65, 1.3, 0.3, 0.4, 6)), x, -0.45),
    ...stroke(0.24, [x + 0.5, 0.1], ...shackle, [x - 0.5, 0.1]),
  ]
}

function reload(x: number, line: number) {
  const arc = Array.from({ length: 25 }, (_, i): [number, number] => {
    const t = Math.PI * (0.42 + (i / 24) * 1.62)
    return [x + Math.cos(t) * 1.1, Math.sin(t) * 1.1]
  })
  const [tx, ty] = arc[0]
  return [...stroke(line, ...arc), ...stroke(line, [tx - 0.62, ty + 0.62], [tx, ty], [tx - 0.62, ty - 0.55])]
}
