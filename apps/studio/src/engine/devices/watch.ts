import * as THREE from 'three'
import type { DeviceBuilder } from '../contracts'
import { mm } from './kit/geometry'
import { Band, type BandId } from './watch/bands'
import { type CaseSlot, buildCase } from './watch/case'
import { type CrownSlot, buildCrown } from './watch/crown'
import { screenGeometry } from './watch/front'
import { caseMetal, crystal, inlay } from './watch/materials'
import { sunken } from './watch/panel'
import { CaseShape } from './watch/shape'
import { type FinishSpec, SPECS } from './watch/specs'

/**
 * Watches: a soft case lofted around a superellipse, plus a band that bends
 * between lying open and being worn. Geometry is in millimetres under a scaled
 * group, because half of it is thinner than a rounding error in world units.
 */
export const build: DeviceBuilder = ({ info, kit }, finish) => {
  const spec = SPECS.find((s) => s.id === info.id) ?? SPECS[0]
  const finishOf = (id: string) => spec.finishes.find((f) => f.id === id) ?? spec.finishes[0]
  let current = finishOf(finish)
  let strap = 1

  const root = new THREE.Group()
  const body = new THREE.Group()
  body.scale.setScalar(mm(1))
  root.add(body)

  const paint = (slot: CaseSlot | CrownSlot, f: FinishSpec): THREE.Material => {
    switch (slot) {
      case 'metal':
        return caseMetal(kit, f.metal)
      case 'crown':
        return caseMetal(kit, f.metal, true)
      case 'polymer':
        return inlay(kit, f.polymer ?? f.metal.color)
      case 'accent':
        return f.accent ? inlay(kit, f.accent, 0.34, 0.45) : caseMetal(kit, f.metal)
      case 'ceramic':
        return crystal(kit, f.ceramic)
      case 'sensor':
        return crystal(kit, '#08080a')
      case 'electrode':
        return inlay(kit, '#8a8784', 0.22, 1)
      case 'crystal':
        return crystal(kit)
    }
  }

  const shape = new CaseShape(spec.case)
  const { parts, outline } = buildCase(spec, shape)
  const shell = [...parts.build((s) => paint(s, current))]
  for (const [, m] of shell) body.add(m)

  const crown = new THREE.Group()
  crown.rotation.y = Math.PI / 2
  crown.position.set(spec.crown.face, spec.crown.y, shape.z(spec.crown.z))
  const wheel = [...buildCrown(spec.crown).build((s) => paint(s, current))]
  for (const [, m] of wheel) crown.add(m)
  body.add(crown)

  const display = new THREE.Mesh(screenGeometry(shape, outline), sunken(kit.screen(), spec.case))
  display.castShadow = display.receiveShadow = true
  body.add(display)

  const origin = { y: spec.case.halfH - shape.insetAt(spec.strap.z), z: shape.z(spec.strap.z) }
  const bands = new Map<BandId, Band>()
  let worn: Band | undefined
  /** Bands are built the first time a finish asks for them and then kept. */
  const wear = (f: FinishSpec) => {
    let band = bands.get(f.band)
    if (!band) bands.set(f.band, (band = new Band(kit, f, spec.strap, origin)))
    band.paint(f)
    if (band === worn) return
    if (worn) body.remove(...worn.halves.map((h) => h.group))
    band.bend(strap)
    body.add(...band.halves.map((h) => h.group))
    worn = band
  }
  wear(current)

  return {
    root,
    screens: [{ mesh: display, width: mm(spec.case.active.w), height: mm(spec.case.active.h) }],
    setPose(pose) {
      strap = THREE.MathUtils.clamp(pose.strap, 0, 1)
      worn?.bend(strap)
    },
    setFinish(id) {
      current = finishOf(id)
      for (const [slot, m] of [...shell, ...wheel]) m.material = paint(slot, current)
      wear(current)
    },
    dispose() {
      for (const [, m] of [...shell, ...wheel]) m.geometry.dispose()
      display.geometry.dispose()
      display.material.dispose()
      for (const b of bands.values()) b.dispose()
    },
  }
}
