import * as THREE from 'three'
import type { BuildContext, DeviceModel } from '../../contracts'
import type { MetalOptions } from '../../materials'
import { type PanelSpec, buildPanel } from '../display/panel'
import { extrude, upright } from '../display/stands'
import { Assembly, finishOf } from '../kit/assembly'
import { mm, place, plate } from '../kit/geometry'
import { filleted, softRect } from '../kit/housing'
import { milky } from '../kit/oxide'

const FINISHES = [
  { id: 'graphite', color: '#4b4c50', metalness: 1 },
  { id: 'silver', ...milky('#d9dadc') },
]

const skin = ({ color, metalness }: (typeof FINISHES)[number]): MetalOptions => ({
  color,
  metalness,
  roughness: 0.38,
  grain: 0.1,
})

const PANEL: PanelSpec = {
  w: 1450.6,
  h: 821,
  thickness: 12,
  corner: { radius: 4, extent: 5.5 },
  active: { w: 1439, h: 809.4, radius: 0.4 },
  front: { kind: 'frame', lip: 1.5 },
  backEdge: 3,
  housing: {
    w: 960,
    h: 520,
    radius: 26,
    height: 20,
    flare: 14,
    y: -70,
    grille: { columns: 170, rows: 4, pitch: [4.4, 3.8], diameter: 2.6 },
  },
  ports: [330, 348, 366].map((x) => ({ x, y: -210 })),
}

/** Height of the panel above the floor. */
const LIFT = 62

/** Side view of one foot: a blade that runs under the panel and up its back. x is depth, y starts at the floor. */
const FOOT = filleted([
  [-128, 0, 1.4],
  [168, 0, 1.4],
  [168, 5.5, 2.4],
  [22, 17, 30],
  [20.5, LIFT + 58, 3],
  [PANEL.thickness, LIFT + 58, 1],
  [PANEL.thickness, 15, 26],
  [-128, 5.5, 2.4],
])

/** Slim television on two blade feet. */
export function buildTv({ kit }: BuildContext, finish: string): DeviceModel {
  const a = new Assembly(kit, finishOf(FINISHES, finish))
  const body = new THREE.Group()
  body.position.z = mm(PANEL.thickness / 2)
  a.root.add(body)
  const screen = buildPanel(a, kit, PANEL, skin, body)
  a.add(
    [-1, 1].map((side) => place(upright(extrude(FOOT, 9)), side * 520, -PANEL.h / 2 - LIFT)),
    (f) => kit.metal(skin(f)),
    body,
  )
  // Receiver for the remote, tucked under the frame.
  a.add(
    place(plate(softRect(54, 7, 2, 2.6, 8), 7, 1.2), 0, -PANEL.h / 2 - 2, -6),
    kit.plastic({ color: '#0c0c0d', roughness: 0.25, coat: 0.6 }),
    body,
  )
  return {
    root: a.root,
    screens: [screen],
    setPose() {},
    setFinish: (id) => a.repaint(finishOf(FINISHES, id)),
    dispose: () => a.dispose(),
  }
}
