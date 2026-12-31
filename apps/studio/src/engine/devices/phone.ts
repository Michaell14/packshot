import * as THREE from 'three'
import type { DeviceBuilder } from '../contracts'
import { disposeTree, mm, roundedRect } from './kit/geometry'
import { mirrored } from './kit/profile'
import { type Shell, bandEdges, edgeProfile, fittings, frame, openings } from './phone/body'
import { PHONE_FINISHES } from './phone/finishes'
import { front } from './phone/front'
import { phoneMaterial } from './phone/materials'
import { Parts, type Role } from './phone/parts'
import { antennaWindow, stylusCap } from './phone/ports'
import { rear } from './phone/rear'
import { Seats, divide } from './phone/seats'
import { PHONE_SPECS } from './phone/specs'

/** One builder for every phone. All differences live in `phone/specs.ts`. */
export const build: DeviceBuilder = ({ info, kit }, finish) => {
  const spec = PHONE_SPECS[info.id]
  const finishes = PHONE_FINISHES[info.id]
  const [w, h] = [mm(spec.width), mm(spec.height)]
  const cuts = openings(spec)
  const edge = edgeProfile(spec.edge.front, spec.depth)
  const parts = new Parts()
  const shell: Shell = {
    spec,
    parts,
    seats: new Seats(w, h, mm(spec.depth)),
    outline: divide(roundedRect(w, h, mm(spec.corner), spec.smoothing, 28), bandEdges(spec), cuts, mm(8)),
    front: edge,
    back: mirrored(spec.edge.back ? edgeProfile(spec.edge.back, spec.depth) : edge),
    half: mm(spec.depth / 2),
  }

  const screen = front(parts, spec.front, shell.outline, edge, { w, h }, kit)
  frame(shell, cuts)
  fittings(shell)
  rear(shell)
  if (spec.antenna) {
    const { length, width } = spec.antenna
    antennaWindow(parts, mm(length), mm(width), h / 2, [shell.front, shell.back])
  }
  if (spec.stylus) stylusCap(parts, spec.stylus, shell.outline)

  const material = (id: string) => {
    const look = finishes[id] ?? finishes[info.finishes[0].id]
    return (role: Role) => phoneMaterial(kit, role, look, spec.surface)
  }
  const meshes = parts.build(material(finish))
  const display = screen.mesh.material as THREE.Material
  const root = new THREE.Group()
  root.add(...meshes.values(), screen.mesh, ...(screen.cutouts ?? []))

  return {
    root,
    screens: [screen],
    setPose() {},
    setFinish(id) {
      const next = material(id)
      for (const [role, mesh] of meshes) mesh.material = next(role)
    },
    dispose() {
      disposeTree(root)
      display.dispose()
    },
  }
}
