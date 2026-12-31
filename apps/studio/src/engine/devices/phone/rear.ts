import type * as THREE from 'three'
import {
  type Outline,
  arc,
  circle,
  facet,
  fill,
  holeWall,
  inset,
  loft,
  mm,
  roundedRect,
  translate,
} from '../kit/geometry'
import { blackGlass, curveOf, lensGlass, prismGlass } from '../kit/lens'
import { at, between, gap, mirrored, rimOut } from '../kit/profile'
import type { Shell } from './body'
import { flash, lens, sensor } from './camera'
import { type DeckShape, blockDeck, deckOutline, flaredDeck, tucked } from './deck'
import type { Role } from './parts'
import { bore } from './ports'
import type { PhoneSpec } from './specs'

/** Converts a distance from the top-left corner of the back into back-frame millimetres. */
const centred = <T extends { x: number; y: number }>(spec: PhoneSpec, p: T): T => ({
  ...p,
  x: p.x - spec.width / 2,
  y: spec.height / 2 - p.y,
})

/** Back glass or metal shell, camera deck, lenses, flash and sensors. */
export function rear(shell: Shell) {
  const { spec, parts, seats, outline, back, half } = shell
  const spot = (p: { x: number; y: number }, out = 0) => seats.back(mm(p.x), mm(p.y), out)
  const punch = (p: { x: number; y: number }, radius: number, segments = 72) =>
    translate(circle(mm(radius), segments), mm(p.x), mm(p.y))

  const lenses = spec.lenses.map((l) => centred(spec, l))
  const light = centred(spec, spec.flash)
  const eye = spec.sensor && centred(spec, spec.sensor)
  const mic = spec.mic && centred(spec, spec.mic)
  const windows = [light, ...(eye ? [eye] : [])]
  const holesOn = (on: 'deck' | 'back') => [
    ...lenses.filter((l) => l.on === on).map((l) => punch(l, l.ring / 2 - 0.5)),
    ...windows.filter((w) => w.on === on).map((w) => punch(w, w.diameter / 2 + 0.03, 56)),
  ]
  const deckRise = spec.deck ? mm(spec.deck.rise) : 0

  // The back face is a glass pane, or a metal shell with a window let into it.
  const faceInset = back[back.length - 1].inset
  const flat = (holes: Outline[]) => fill(inset(outline, faceInset), 0, 1, holes)
  if (spec.back.seam) {
    const [metal, glass] = spec.back.seam.map(mm)
    const face = mirrored(back)
    const pane = rimOut(between(face, faceInset, glass), mm(0.05))
    parts.add('back', [flat(holesOn('back')).applyMatrix4(seats.back()), loft(outline, mirrored(tucked(pane)))])
    const seam = fill(inset(outline, metal - mm(0.06)), 0, 1, [inset(outline, glass + mm(0.1))])
    parts.add('gasket', loft(outline, mirrored(gap(pane, 'out', mm(0.4)))))
    parts.add('gasket', seam, seats.back(0, 0, at(face, metal).z - half - mm(0.12)))
  }
  if (spec.back.window) {
    const w = spec.back.window
    const c = centred(spec, { x: w.left + w.width / 2, y: w.top + w.height / 2 })
    const o = translate(roundedRect(mm(w.width), mm(w.height), mm(w.corner), 0.42, 24), mm(c.x), mm(c.y))
    const face = inset(o, mm(0.06))
    // Wide enough for the light on it to reach the next pixel. A thinner edge breaks into dots that wander in a film.
    const r = mm(0.18)
    parts.add('frame', flat([o]), seats.back())
    // Dark, because a wall of bare metal would sparkle through a gap that is thinner than a pixel.
    parts.add('gasket', holeWall(o, 0, mm(-0.4)), seats.back())
    parts.add('void', loft(o, facet(mm(0.12), mm(-0.3), 0, mm(-0.3))), seats.back())
    const pane = arc(r, -r, r, 90, 0, 4)
    parts.add('back', [fill(inset(face, r), 0), loft(face, pane)], seats.back())
    parts.add('gasket', loft(face, gap(pane, 'out', mm(0.4))), seats.back())
  }

  if (spec.deck) deck(shell, holesOn('deck'), mic)
  for (const l of lenses) lens(parts, l, spot(l, l.on === 'deck' ? deckRise : 0))
  flash(parts, light.diameter, spot(light, light.on === 'deck' ? deckRise : 0))
  if (eye) sensor(parts, eye.diameter, spot(eye, eye.on === 'deck' ? deckRise : 0), eye.tone)
}

/** The raised camera deck with its openings. */
function deck(shell: Shell, holes: Outline[], mic?: { x: number; y: number; diameter: number }) {
  const { spec, parts, seats, outline, back, half } = shell
  const d = spec.deck!
  const shape: DeckShape = centred(spec, d)
  const role: Role = d.material === 'metal' ? 'frame' : 'deck'
  const rise = mm(d.rise)
  const openings = [...holes]
  if (mic) {
    const o = circle(mm(mic.diameter / 2), 28)
    openings.push(translate(o, mm(mic.x), mm(mic.y)))
    bore(parts, o, seats.back(mm(mic.x), mm(mic.y), rise), mm(0.1), mm(1.2), role)
  }
  const visor = d.visor && centred(spec, d.visor)
  if (visor) openings.push(deckOutline(visor))

  if (d.flare) {
    const meets = spec.bands.find((b) => b.side === 'left' && Math.abs(b.at - d.y) < d.height / 2)
    const skirt = flaredDeck(shape, d.flare, { outline, back, half }, openings, {
      blend: d.material === 'glass',
      crossing: d.flare.cove && meets && { y: spec.height / 2 - meets.at, width: meets.width },
    })
    parts.add(role, skirt.top, seats.back())
    parts.add(d.material === 'glass' ? 'skirt' : role, skirt.body, seats.back())
    if (skirt.band) parts.add('band', skirt.band, seats.back())
  }
  if (d.block) parts.add(role, blockDeck(shape, d.block.edge, openings, d.block.lip), seats.back())
  if (visor && spec.behindVisor) visorGlass(shell, visor, rise)
}

/** Black glass set into the deck, with a view of the cameras behind it. */
function visorGlass({ spec, parts, seats }: Shell, visor: DeckShape, rise: number) {
  const { round, periscope, mic } = spec.behindVisor!
  const add = (g: THREE.BufferGeometry, p = { x: 0, y: 0 }) =>
    parts.add('lens', g.scale(mm(1), mm(1), mm(1)), seats.back(mm(p.x), mm(p.y), rise))
  /** One curve runs through the pane and everything set into it, seen from `p`. */
  const curve = (p = { x: 0, y: 0 }) => curveOf(visor.width, visor.x - p.x, visor.y - p.y)

  const lenses = round.map((c) => centred(spec, c))
  for (const l of lenses) add(lensGlass({ glass: l.rim, optics: l.optics, curve: curve(l), segments: 64 }), l)
  const openings = lenses.map((l) => translate(circle(l.rim / 2, 64), l.x, l.y))
  if (periscope) {
    const p = centred(spec, periscope)
    const window = roundedRect(p.width + 1, p.height + 1, p.corner, 0, 8)
    openings.push(translate(window, p.x, p.y))
    add(prismGlass(fill(window), p, curve(p)), p)
  }
  const edge = 0.12
  const o = roundedRect(visor.width - 0.1, visor.height - 0.1, visor.corner - 0.05, visor.smoothing, 28)
  const face = translate(o, visor.x, visor.y)
  add(blackGlass(fill(inset(face, edge), 0, 1, openings), curve()))
  add(blackGlass(loft(face, arc(edge, -edge, edge, 90, 0, 5))))
  parts.add('trim', loft(deckOutline(visor), facet(mm(0.05), mm(-0.2), 0, 0)), seats.back(0, 0, rise))
  if (mic) {
    const c = centred(spec, mic)
    parts.add('void', fill(circle(mm(mic.diameter / 2), 24)), seats.back(mm(c.x), mm(c.y), rise + mm(0.006)))
  }
}
