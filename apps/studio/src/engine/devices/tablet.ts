import type { DeviceBuilder } from '../contracts'
import { Assembly, finishOf } from './kit/assembly'
import { type Paints, buildFront, buildHousing } from './tablet/body'
import { buildRear, rearHoles } from './tablet/rear'
import { TABLET_SPECS } from './tablet/specs'
import { boreMetal } from './kit/holes'

/** Slate tablets: blasted aluminium shell, flush cover glass, camera on the back. */
export const build: DeviceBuilder = ({ info, kit }, finish) => {
  const spec = TABLET_SPECS[info.id]
  const a = new Assembly(kit, finishOf(spec.finishes, finish))
  const paint: Paints = {
    body: (f) => kit.metal(f.body),
    bore: (f) => boreMetal(kit, f.body.color),
    plastic: (f) => kit.plastic({ color: f.plastic, roughness: 0.5 }),
  }
  buildHousing(a, kit, paint, spec, info.size, rearHoles(spec))
  buildRear(a, kit, paint, spec, info.size[2])
  const screen = buildFront(a, kit, spec, info.size)
  return {
    root: a.root,
    screens: [screen],
    setPose() {},
    setFinish: (id) => a.repaint(finishOf(spec.finishes, id)),
    dispose: () => a.dispose(),
  }
}
