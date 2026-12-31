import * as THREE from 'three'
import type { Paint } from '../kit/assembly'
import { bandGlass, borderGlass, clearGlass } from '../kit/coated-glass'
import { anodised, etchedGlass } from '../kit/finishes'
import { type Outline, circle, fill, inset, polygon, roundedRect, screenSurface, translate } from '../kit/geometry'
import { lensMaterial } from '../kit/lens'
import { tessellate } from '../kit/mesh'
import { divide } from '../kit/walls'
import { deck } from './deck'
import { flash, gauze, lens, lip } from './details'
import { fluted } from './flutes'
import { type Row, arcAt, clip, edgeRows, run, stations, sweep } from './frame'
import type { Half, Parts } from './half'
import type { FinishSpec, FoldableSpec } from './specs'

/** Half of the groove between the cover display and the band below it. */
const GROOVE = 0.07

const mirrored = (o: Outline) => polygon(o.points.map((p) => new THREE.Vector2(-p.x, p.y)).reverse())

/**
 * Everything on the outside of a half. Parts are placed in a frame that faces
 * outwards: x runs towards the hinge, y stays and z is the height above the
 * middle of the half.
 */
export function buildBack(half: Half) {
  const { spec: s, kit, assembly, outlines, height, turn, name, group, ours, detail } = half
  const behind = new THREE.Group()
  behind.rotation.y = Math.PI
  group.add(behind)
  const spot = (x: number, along: number) => new THREE.Vector2(-x, along * turn)
  const face = mirrored(outlines.back)
  const lenses = ours(s.lenses)
  const tinted = (f: FinishSpec) => etchedGlass(kit, f.back)

  let stand = height
  const raised = s.deck?.half === name ? deck(s.deck, face, spot(s.deck.x, s.deck.along), height) : null
  // Cameras reach into the body, so the panel they stand on is open below them.
  const wells = lenses.map((l) => translate(circle(l.bore / 2, 48), ...spot(l.x, l.along).toArray()))

  if (raised && s.deck) {
    assembly.add([pane(half), fill(face, height, 1, [raised.foot]), raised.slope], tinted, behind)
    assembly.add([raised.top(wells), raised.edge], (f) => kit.glass(f.gloss), behind)
    stand += s.deck.rise
  } else if (name === 'cover') {
    const { chin } = s.cover
    const above = chin ? clip(face, -chin + GROOVE, 1) : face
    const edge = pane(half, undefined, chin && chin - GROOVE)
    // The glass is open where the display is. A sheet behind it would shine through wherever depth is too coarse.
    assembly.add([edge, tessellate(fill(above, height, 1, [behindCover(s)]))], borderGlass(kit), behind)
    if (chin) {
      const below = clip(face, -chin - GROOVE, -1)
      assembly.add([pane(half, chin + GROOVE), fill(below, height, 1, wells)], tinted, behind)
    }
  } else if (s.flutes) {
    const ribbed = [pane(half), fluted(face, height, s.flutes)]
    assembly.add(ribbed, (f) => (f.shell ? anodised(kit, f.shell, 0.3, 0.12) : tinted(f)), behind)
  } else assembly.add([pane(half), fill(face, height)], tinted, behind)
  // Closes the slit between frame and panel.
  detail(fill(inset(mirrored(outlines.body), 0.55), height - 0.7, 1, raised ? [] : wells), kit.void(), behind)

  const onBack = (parts: Parts, x: number, along: number, z = stand) => {
    const p = spot(x, along)
    return [parts].flat().map((g) => g.translate(p.x, p.y, z))
  }
  if (lenses.length) {
    const built = lenses.map((l) => ({ l, ...lens(l) }))
    const paintRing = (f: FinishSpec) => kit.metal(f.ring)
    assembly.add(built.flatMap(({ l, ring }) => onBack(ring, l.x, l.along)), paintRing, behind)
    detail(built.flatMap(({ l, seal }) => onBack(seal, l.x, l.along)), kit.void(), behind)
    detail(built.flatMap(({ l, cover }) => onBack(cover, l.x, l.along)), lensMaterial(kit), behind)
  }
  if (s.flash.half === name) {
    const { x, along, diameter } = s.flash
    const { emitter, diffuser, bezel } = flash(diameter)
    detail(onBack(emitter, x, along), bandGlass(kit), behind)
    detail(onBack(diffuser, x, along), clearGlass(kit, '#ffffff', 0.05), behind)
    detail(onBack(bezel, x, along), (f) => kit.metal(f.ring), behind)
  }
  if (s.microphone?.half === name) {
    const { x, along, length, width } = s.microphone
    const { plate, holes } = gauze(length, width)
    const steel: Paint<FinishSpec> = (f) => kit.metal({ color: f.ring.color, roughness: 0.35 })
    detail([...onBack(plate.translate(0, 0, 0.012), x, along), ...onBack(lip(length, width), x, along)], steel, behind)
    detail(onBack(holes.map((g) => g.translate(0, 0, 0.012)), x, along), kit.void(), behind)
  }
  if (name === 'cover' && s.cover.earpiece) {
    const { x, length } = s.cover.earpiece
    const slit = fill(roundedRect(length, 0.26, 0.12, 0, 6))
    const y = s.span / 2 - s.back.inset * s.back.glass + 0.03
    detail(slit.translate(-x, y * turn, height - 0.03), kit.plastic({ color: '#1a1b1d', roughness: 0.6 }), behind)
  }
}

/** Rounded edge of the panel, all around or between two distances from the hinge. */
function pane({ spec: s, outlines, height }: Half, from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY) {
  const { body, front, back } = outlines
  const [first, ...rows] = edgeRows(s.back, -1, s.back.glass, 1)
  const wall: Row = { ...first, dt: 0, dz: -1 }
  const section = [{ ...wall, z: 0.6 - height }, wall, first, ...rows]
  const cuts = [from, to].filter(Number.isFinite)
  const y = s.span / 2
  let track = stations(body, front, back, cuts.flatMap((x) => [arcAt(body, x, y), arcAt(body, x, -y)]))
  if (cuts.length) {
    track = run(track, ({ outer }) => outer.x >= from - 1e-4 && outer.x <= to + 1e-4)
    const last = track.length - 1
    // Straight across, to run in line with the cut through the flat part.
    track = track.map((st, i) => (i % last ? st : { ...st, back: new THREE.Vector2(st.outer.x, st.back.y) }))
  }
  // Swept in the frame of the half, so bring it over to the one that faces outwards.
  return sweep(track, section).rotateY(Math.PI)
}

/** Active area of the cover display, with x pointing right on the screen. */
function coverOutline(s: FoldableSpec) {
  const { across, along, corner, hingeCorner } = s.cover
  const [width, height] = s.axis === 'book' ? [across, along] : [along, across]
  // The hinge is on the left of a closed book and on top of a closed flip phone.
  const radii: [number, number, number, number] =
    s.axis === 'book' ? [corner, hingeCorner, hingeCorner, corner] : [hingeCorner, hingeCorner, corner, corner]
  return { outline: divide(roundedRect(width, height, radii, s.smoothing, 16), 14), width, height }
}

/** The same in the frame of `behind`. */
function behindCover(s: FoldableSpec): Outline {
  const turn = s.axis === 'book' ? Math.PI : -Math.PI / 2
  const { points } = coverOutline(s).outline
  return translate(polygon(points.map((p) => p.clone().rotateAround(new THREE.Vector2(), turn))), -s.cover.x, 0)
}

export function coverScreen(s: FoldableSpec): { geometry: THREE.BufferGeometry; width: number; height: number } {
  const { outline, width, height } = coverOutline(s)
  return { geometry: screenSurface(outline, width, height), width, height }
}
