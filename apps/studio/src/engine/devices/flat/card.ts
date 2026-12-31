import type { MeshPhysicalMaterial } from 'three'
import type { BuildContext, DeviceModel } from '../../contracts'
import { Assembly, finishOf } from '../kit/assembly'
import { bulge } from '../kit/bulge'
import { facet, fill, inset, loft, screenSurface } from '../kit/geometry'
import { softEdge, softRect } from '../kit/housing'
import { printed } from './print'

/** Paper glued to both sides, and the board between them that the cut lays open. */
const FINISHES = [
  { id: 'white', sheet: '#f3f1ec', core: '#e2dacb' },
  { id: 'black', sheet: '#19191a', core: '#2d2c2c' },
]

/** Thickness of the paper, and the edge that a blade leaves. */
const SHEET = 0.32
const EDGE = 0.07
/** The cut runs a hair deeper through the softer board. */
const SUNK = 0.05
const CORNER = 0.7
/** Board is never quite flat. In degrees at the upper and lower edge. */
const BOW = 4

/** Heavy matte board for posters and store art. */
export function buildCard({ info, kit }: BuildContext, finish: string): DeviceModel {
  const [w, h, d] = info.size
  const a = new Assembly(kit, finishOf(FINISHES, finish))
  const outline = softRect(w, h, CORNER, CORNER, 8)
  const [pw, ph] = [w - 2 * EDGE, h - 2 * EDGE]
  const front = d / 2
  // Uncoated stock: light only leaves a soft sheen on the ink.
  const sheet = bulge(screenSurface(inset(outline, EDGE), pw, ph, front), h / 2, BOW)
  const screen = a.screen(sheet, pw, ph, a.root, { roughness: 0.72, ior: 1.38 })
  printed(screen.mesh.material as MeshPhysicalMaterial)

  const fold = front - SHEET
  a.add(
    [
      loft(outline, [
        ...softEdge(EDGE * 0.8, EDGE, front, 1, 3),
        ...facet(0, front - EDGE, 0, fold),
        ...facet(0, fold, SUNK, fold),
      ]),
      loft(outline, [
        ...facet(SUNK, -fold, 0, -fold),
        ...facet(0, -fold, 0, EDGE - front),
        ...softEdge(EDGE * 0.8, EDGE, -front, -1, 3),
      ]),
      fill(inset(outline, EDGE), -front, -1),
    ],
    (f) => kit.metal({ color: f.sheet, metalness: 0, roughness: 0.88, grain: 0.12 }),
  )
  a.add(loft(outline, facet(SUNK, fold, SUNK, -fold)), (f) =>
    kit.metal({ color: f.core, metalness: 0, roughness: 0.95, grain: 0.7 }),
  )
  return {
    root: a.root,
    screens: [screen],
    setPose() {},
    setFinish: (id) => a.repaint(finishOf(FINISHES, id)),
    dispose: () => a.dispose(),
  }
}
