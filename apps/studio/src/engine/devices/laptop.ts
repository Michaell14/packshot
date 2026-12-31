import * as THREE from 'three'
import type { DeviceBuilder } from '../contracts'
import { Assembly, finishOf } from './kit/assembly'
import { mm } from './kit/geometry'
import { base } from './laptop/base'
import { LAPTOP_FINISHES, type LaptopFinish } from './laptop/finishes'
import { keyboard } from './laptop/keyboard'
import { lid, pivotInset } from './laptop/lid'
import { LAPTOP_SPECS } from './laptop/specs'

/**
 * Every laptop comes from this one builder. To add a model, describe it in
 * `laptop/specs.ts`, paint it in `laptop/finishes.ts` and list it in the core
 * catalogue under the same id.
 */
export const build: DeviceBuilder = ({ info, kit }, finish) => {
  const spec = LAPTOP_SPECS[info.id]
  const finishes = LAPTOP_FINISHES[info.id]
  const start = finishOf(finishes, finish)
  const asm = new Assembly<LaptopFinish>(kit, start)
  const deckHeight = spec.base.thickness + spec.base.feetHeight
  const pivot = pivotInset(spec)

  const lower = new THREE.Group()
  lower.rotation.x = -Math.PI / 2
  lower.position.set(0, mm(deckHeight), mm(spec.depth / 2 - pivot))
  base(asm, lower, kit, spec)
  const keys = keyboard(spec.keyboard, kit, start)
  keys.root.position.y = mm(spec.keyboard.y)
  lower.add(keys.root)

  // The barrel turns in place: the lid hangs off its axis by the drop of the hinge.
  const swing = new THREE.Group()
  swing.position.y = mm(deckHeight - spec.hinge.drop)
  const upper = new THREE.Group()
  upper.position.set(0, mm(spec.depth / 2 - pivot), -mm(spec.hinge.drop + spec.lid.gap))
  swing.add(upper)
  const screen = lid(asm, upper, kit, spec)
  asm.root.add(lower, swing)

  return {
    root: asm.root,
    screens: [screen],
    setPose(pose) {
      swing.rotation.x = THREE.MathUtils.degToRad(90 - THREE.MathUtils.clamp(pose.lid, 0, spec.hinge.maxAngle))
    },
    setFinish(id) {
      const next = finishOf(finishes, id)
      asm.repaint(next)
      keys.repaint(next)
    },
    dispose() {
      keys.dispose()
      asm.dispose()
    },
  }
}
