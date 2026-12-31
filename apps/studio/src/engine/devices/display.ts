import * as THREE from 'three'
import type { MetalOptions } from '../materials'
import type { DeviceBuilder } from '../contracts'
import { buildPanel } from './display/panel'
import { type DisplayFinish, DISPLAY_SPECS } from './display/specs'
import { buildStand } from './display/stands'
import { Assembly, finishOf } from './kit/assembly'
import { mm } from './kit/geometry'

const skin = (f: DisplayFinish): MetalOptions =>
  f.painted
    ? { color: f.color, roughness: 0.48, grain: 0.06, metalness: 0 }
    : { color: f.color, roughness: 0.36, grain: 0.12, metalness: f.metalness }

/** Desktop displays. Specs count depth from the front glass, the model is centred on the panel. */
export const build: DeviceBuilder = ({ info, kit }, finish) => {
  const spec = DISPLAY_SPECS[info.id]
  const a = new Assembly(kit, finishOf(spec.finishes, finish))
  const desk = new THREE.Group()
  const tilt = new THREE.Group()
  const panel = new THREE.Group()
  const { y, depth, range } = spec.hinge
  desk.position.z = mm(spec.panel.thickness / 2)
  tilt.position.set(0, mm(y), mm(-depth))
  panel.position.copy(tilt.position).negate()
  a.root.add(desk.add(tilt.add(panel)))

  const metal = (f: DisplayFinish) => kit.metal(skin(f))
  const screen = buildPanel(a, kit, spec.panel, skin, panel)
  buildStand((parts, paint, moving) => a.add(parts, paint, moving ? panel : desk), kit, spec, metal)
  return {
    root: a.root,
    screens: [screen],
    setPose(pose) {
      tilt.rotation.x = -THREE.MathUtils.degToRad(THREE.MathUtils.clamp(pose.tilt, ...range))
    },
    setFinish: (id) => a.repaint(finishOf(spec.finishes, id)),
    dispose: () => a.dispose(),
  }
}
