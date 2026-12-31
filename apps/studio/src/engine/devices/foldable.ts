import * as THREE from 'three'
import type { DeviceBuilder, ScreenSlot } from '../contracts'
import { Bendable, FoldCurve } from './foldable/fold'
import { coverScreen } from './foldable/back'
import { displayBorder, rimCaps, softRim } from './foldable/border'
import { punchHole } from './foldable/details'
import { buildHalf } from './foldable/half'
import { buildHinge } from './foldable/hinge'
import { foldingSheet } from './foldable/sheet'
import { FOLDABLE_SPECS } from './foldable/specs'
import { Assembly, finishOf } from './kit/assembly'
import { COATED } from './kit/coated-glass'
import { mm, roundedRect } from './kit/geometry'

const QUARTER = Math.PI / 2

/** Below this much opening a book starts turning its cover display towards the viewer. */
const TURN_FROM = 0.62
/** Between these a flip phone rests on its base and holds up its lid, the way it stands on a table. */
const LAID_FROM = 0.3
const LAID_TO = 0.65

/**
 * Turn of the whole device around its hinge line. Open it faces the viewer,
 * closed it shows its cover display, and in between it stands the way people
 * set it down: a book on its lower edge, a flip phone on its base.
 */
function stance(flip: boolean, unfold: number, angle: number): number {
  const { smootherstep } = THREE.MathUtils
  if (!flip) return QUARTER * smootherstep(TURN_FROM - unfold, 0, TURN_FROM)
  return angle - QUARTER * smootherstep(unfold, 0, LAID_FROM) * (1 - smootherstep(unfold, LAID_TO, 1))
}

/**
 * Folding phones: two rigid halves, a hinge between them and a display that
 * bends across it.
 *
 * The scene is `rig > hinge > halves`. `rig` lays the fold frame of a flip
 * phone upright, `hinge` keeps the device centred and turns it, and the halves
 * are placed on the ends of the bent display (see `foldable/fold.ts`).
 */
export const build: DeviceBuilder = ({ info, kit }, finish) => {
  const spec = FOLDABLE_SPECS.find((s) => s.id === info.id) ?? FOLDABLE_SPECS[0]
  const assembly = new Assembly(kit, finishOf(spec.finishes, finish))
  const { inner, hinge: h } = spec
  const flip = spec.axis === 'flip'

  const rig = new THREE.Group()
  const hinge = new THREE.Group()
  rig.rotation.z = flip ? -QUARTER : 0
  assembly.root.add(rig)
  rig.add(hinge)

  const ctx = { spec, kit, assembly }
  const base = buildHalf(ctx, 'base')
  const cover = buildHalf(ctx, 'cover')
  const { group: spine, support } = buildHinge(ctx)
  hinge.add(base, cover, spine)

  /* ------------------------------------------------------ bending display */

  const half = spec.back.flat + spec.back.depth
  const curve = new FoldCurve({
    free: mm(h.free),
    gap: mm(h.gap + spec.rim.top - inner.z),
    flat: mm(half + inner.z - h.sink),
    setback: mm(h.setback),
  })
  const bending: Bendable[] = []

  // On a flip phone the screen's own right and up run along and across the hinge.
  const [width, height] = flip ? [inner.along, inner.across] : [inner.across, inner.along]
  const screen = assembly.screen(
    foldingSheet(roundedRect(inner.across, inner.along, inner.corner, spec.smoothing, 18), {
      free: h.free,
      crease: inner.crease,
      uv: (across, along) =>
        flip ? [along / width + 0.5, 0.5 - across / height] : [across / width + 0.5, along / height + 0.5],
    }),
    width,
    height,
    hinge,
    { roughness: inner.roughness, ior: COATED },
  )
  screen.mesh.rotation.z = flip ? QUARTER : 0
  bending.push(new Bendable(screen.mesh.geometry, curve, flip))

  const margin = spec.rim.from + 0.12
  const border = assembly.add(
    foldingSheet(
      roundedRect((spec.reach - margin) * 2, spec.span - margin * 2, spec.corner - margin, spec.smoothing, 18),
      { free: h.free, height: -0.03 },
    ),
    displayBorder(kit, inner.roughness),
    hinge,
  )
  const caps = assembly.add(rimCaps(spec), softRim(kit), hinge)
  caps.castShadow = false
  bending.push(new Bendable(border.geometry, curve), new Bendable(caps.geometry, curve))

  /* ----------------------------------------------------------- cutouts */

  const eye = punchHole(kit, inner.camera.diameter, inner.camera.hidden)
  const side = inner.camera.x < 0 ? cover : base
  const flipSide = inner.camera.x < 0 ? -1 : 1
  for (const m of eye) {
    m.position.set(mm(Math.abs(inner.camera.x)), mm(inner.camera.along * flipSide), mm(inner.z) + m.position.z)
    side.add(m)
  }
  screen.cutouts = eye
  const outside = coverDisplay()
  const upright = outside.mesh.quaternion.clone()
  const inverted = upright.clone().multiply(new THREE.Quaternion(0, 0, 1, 0))

  function coverDisplay(): ScreenSlot {
    const { geometry, width: w, height: t } = coverScreen(spec)
    const slot = assembly.screen(geometry, w, t, cover, { ior: COATED })
    slot.mesh.position.set(mm(spec.cover.x), 0, -mm(half))
    // Faces away from the inner display, with the hinge on the left of a book and on top of a flip phone.
    slot.mesh.quaternion.setFromRotationMatrix(
      flip
        ? new THREE.Matrix4().makeBasis(
            new THREE.Vector3(0, -1, 0),
            new THREE.Vector3(-1, 0, 0),
            new THREE.Vector3(0, 0, -1),
          )
        : new THREE.Matrix4().makeRotationX(Math.PI),
    )
    const camera = spec.cover.camera
    if (camera) {
      slot.cutouts = punchHole(kit, camera.diameter)
      for (const m of slot.cutouts) {
        m.position.set(mm(camera.x - spec.cover.x), mm(camera.along), m.position.z)
        slot.mesh.add(m)
      }
    }
    return slot
  }

  /** The back of the base half, which leans another way than the cover display does. */
  const rear = new THREE.Object3D()
  rear.position.set(mm((spec.seam + spec.reach) / 2), 0, -mm(half))
  rear.rotation.set(0, Math.PI, flip ? -QUARTER : 0)
  rear.scale.set(mm(spec.reach - spec.seam) / 2, mm(spec.span) / 2, 1)
  if (flip) rear.scale.set(rear.scale.y, rear.scale.x, 1)
  base.add(rear)

  /* -------------------------------------------------------------- pose */

  const origin = new THREE.Vector3()
  return {
    root: assembly.root,
    screens: [screen, outside],
    panels: [rear],
    setPose({ unfold }) {
      const angle = (1 - unfold) * QUARTER
      curve.set(angle)
      for (const b of bending) b.update()
      support.position.z = curve.height
      curve.place(mm(inner.z), origin)
      base.position.copy(origin)
      base.rotation.set(0, -angle, 0)
      cover.position.set(-origin.x, 0, origin.z)
      cover.rotation.set(0, angle, Math.PI, 'YXZ')
      // Halves fold towards the viewer, so step back by the middle of their depth.
      const middle = origin.z + (mm(spec.reach) / 2 - mm(h.setback) / 2) * Math.sin(angle)
      const turn = stance(flip, unfold, angle)
      hinge.rotation.y = turn
      hinge.position.set(-middle * Math.sin(turn), 0, -middle * Math.cos(turn))
      // Like the real thing, a flip phone keeps its cover display the right way up when the lid swings over.
      outside.mesh.quaternion.copy(flip && Math.cos(turn + angle) > 0.01 ? inverted : upright)
    },
    setFinish: (id) => assembly.repaint(finishOf(spec.finishes, id)),
    dispose: () => assembly.dispose(),
  }
}
