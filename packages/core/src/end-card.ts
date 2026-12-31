import { seenFrom } from './angles'
import { deviceInfo } from './catalog'
import { screenTiming, sourceTime } from './clip'
import { layerArea } from './coverage'
import { createShot } from './create'
import { shapeOf } from './formats'
import { isClosed } from './framing'
import { createId } from './ids'
import { contrast, legible } from './ink'
import { layerSpan, setLayerSpan } from './layer-times'
import { heldAt } from './limits'
import { END_CARD, renumbered } from './names'
import { fontWeights } from './presets/fonts'
import {
  type DeviceInstance,
  DevicePose,
  type Project,
  type ScreenSettings,
  type Shot,
  TextLayer,
  type Transition,
} from './schema'
import { skyKept } from './skyline'
import { approached, shifted, tidied } from './swap'
import { overlap, returning } from './timeline'
import { givenName, headlineOf } from './title'
import { clamp } from './vec'

/** The last shot of a film: its name and one line over the device, which looks up from the foot of the picture. */

/** Seconds. Long enough to read a name and a line, and to look at them for a moment. */
const LENGTH = 3
/** Where the device begins, from the top. A higher picture has more room below that. */
const TOP = { wide: 0.54, tall: 0.51 }
/** The largest a device gets: across, and in heights of the picture. A watch is short, and half of one is a strap. */
const ACROSS = 0.66
const HIGH = { wide: 0.98, tall: 0.84, watch: 0.66 }
/** Degrees that something people hold is turned. What stands on a desk faces whoever reads the words. */
const TURN = 18
/** How far below its place the device starts, in halves of the picture, and when it is there. */
const RISE = 0.42
const RISEN = 1.3
/** When the name comes, and how long the line waits after it. */
const SPOKEN = 0.3
/** How much closer the camera is in the end. */
const PUSH = 1.035
/** Size of the line below the name, as a share of the name. */
const LINE = 0.35
/** The smallest letters a text can have, for a sliver of a picture. */
const TINY = 0.005
/** What large letters need to be read. */
const READABLE = 3

export interface EndCardWords {
  name?: string
  line?: string
}

type Style = Pick<TextLayer, 'font' | 'weight' | 'italic' | 'tracking' | 'color' | 'colorChosen'>

/** How the last headline of a film is set. */
function styleOf(shots: readonly Shot[]): Partial<Style> {
  for (const { layers } of shots.toReversed()) {
    const [first] = layers.flatMap((l) => (l.type === 'text' && l.visible ? [l] : [])).toSorted((a, b) => b.size - a.size)
    if (!first) continue
    const { font, weight, italic, tracking, color, colorChosen } = first
    return { font, weight, italic, tracking, color, colorChosen }
  }
  return {}
}

/** A device as the last shot leaves it, with what is on its screen at that moment all but standing still. */
function left(last: Shot, id: string, { assets }: Project): DeviceInstance {
  const device = heldAt(last, last.duration).devices.find((d) => d.id === id)!
  const held = (slot: 'screen' | 'screen2', s: ScreenSettings): ScreenSettings => {
    const { kind, duration = 0 } = assets.find((a) => a.id === s.assetId) ?? {}
    if (kind !== 'video') return s
    const timing = screenTiming(last, `devices.${id}.${slot}`, s, last.duration - 0.05)
    const videoStart = Number(sourceTime(timing, duration).toFixed(3))
    return { ...s, videoStart, videoLoopStart: null, videoSpeed: 0.1, videoLoop: false }
  }
  return {
    ...device,
    rotation: [0, 0, 0],
    pose: isClosed(device) ? DevicePose.parse({}) : device.pose,
    screen: held('screen', device.screen),
    screen2: device.screen2 && held('screen2', device.screen2),
  }
}

/** Moves the camera until the device begins at its height, in the middle, and as large as it may be. */
function placed(shot: Shot, aspect: number, top: number): Shot {
  const { family } = deviceInfo(shot.devices[0].model)
  const high = family === 'watch' ? HIGH.watch : aspect < 1 ? HIGH.tall : HIGH.wide
  const next = approached(shot, aspect, 12, {
    larger: ({ halfWidth, halfHeight }) => Math.min(ACROSS / halfWidth, high / halfHeight),
    off: ({ x, y, halfHeight }, zoom) => [x * zoom, (y + halfHeight) * zoom - (1 - 2 * top)],
  })
  return tidied(next)
}

/** The name and the line below it, if there is one, in the middle of the room above the device. */
function written(
  { name, line }: { name: string; line: string | null },
  style: Partial<Style>,
  aspect: number,
  top: number,
  project: Project,
): TextLayer[] {
  const base = { ...style, type: 'text', align: 'center', x: 0.5 } as const
  const set = (fields: Partial<TextLayer>) => TextLayer.parse({ ...base, ...fields, id: createId('lay') })
  const size = Math.max(TINY, Math.min(0.13, 0.19 * aspect))
  const title = set({ name: 'Name', text: name, fit: name, size, width: 0.88 })
  // A name on one line is a name. One that is far too long for that gets two.
  const wide = layerArea({ ...title, width: 0 }, aspect)
  title.size = Math.max(TINY, Number((size * clamp(title.width / (wide.x1 - wide.x0), 0.6, 1)).toFixed(4)))
  const [lightest] = fontWeights(title.font, project.assets)
  const below = line !== null && set({
    name: 'Line',
    text: line,
    fit: line,
    size: Math.max(TINY, Number((Math.min(0.13, 0.22 * aspect) * LINE).toFixed(4))),
    width: 0.8,
    weight: Math.max(lightest, Math.min(400, title.weight)),
    tracking: Math.max(-0.01, title.tracking),
    leading: 1.2,
    opacity: 0.8,
  })
  const high = (l: TextLayer) => {
    const { y0, y1 } = layerArea(l, aspect)
    return y1 - y0
  }
  const [first, second, gap] = [high(title), below ? high(below) : 0, below ? title.size * 0.22 : 0]
  const from = top * 0.48 - (first + gap + second) / 2
  title.y = Number((from + first / 2).toFixed(4))
  if (!below) return [title]
  below.y = Number((from + first + gap + second / 2).toFixed(4))
  return [below, title]
}

/** Heights of the picture where the words are. */
const LEVELS = [0.15, 0.25, 0.35]

/** The backdrop behind the words. A sky can be dark up there and bright at the horizon. */
function above({ background }: Shot): Pick<Shot, 'background'> {
  const { type, gradient } = background
  if (type !== 'gradient' || gradient.kind !== 'linear' || Math.abs(gradient.angle) !== 180) return { background }
  const off = (y: number, { pos }: { pos: number }) => Math.abs(pos - y)
  const stops = LEVELS.map((y) => gradient.stops.reduce((best, s) => (off(y, s) < off(y, best) ? s : best)))
  return { background: { ...background, gradient: { ...gradient, stops } } }
}

/** The transition the cuts of a film have. Without any it is a cut: a blend would show the same device twice. */
const intoCard = ({ shots }: Project): Transition =>
  shots.at(-2)?.transition ?? { ...shots.at(-1)!.transition, type: 'cut' }

/**
 * A film with a card at its end, in the look of the shot before it. What nobody says is taken from the project: the
 * name somebody gave it, and the first headline of the film. Words of a new text ask for the one that is missing. Where
 * both are, there is only the name, as asking for two things in the same words helps nobody.
 */
export function withEndCard(project: Project, words: EndCardWords = {}): Project {
  const last = project.shots.at(-1)!
  const now = heldAt(last, last.duration)
  const aspect = shapeOf(project.canvas)
  const top = aspect < 1 ? TOP.tall : TOP.wide
  const { text: sample } = TextLayer.parse({ id: 'new', type: 'text' })
  const name = words.name ?? (givenName(project) || sample)
  const headline = headlineOf(project)
  const said = headline && headline !== name ? headline : null
  const line = words.line ?? said ?? (name === sample ? null : sample)

  const found = now.devices.find((d) => d.visible)
  const devices = found ? [left(last, found.id, project)] : []
  const { family } = found ? deviceInfo(found.model) : {}
  const held = family === 'phone' || family === 'foldable' || family === 'tablet' || family === 'watch'
  const yaw = held ? (now.camera.yaw > 0 ? TURN : -TURN) : 0
  const { background, lighting, set, effects } = now
  const look = { background, lighting, set, effects, elapsed: last.elapsed + last.duration }
  let card: Shot = { ...createShot({ name: END_CARD, duration: LENGTH }), ...look, devices }
  if (devices.length) card = placed(seenFrom(card, { camera: { yaw, pitch: 4 } }, aspect), aspect, top)
  card = skyKept({ shot: now, aspect }, { shot: card, aspect })

  const style = styleOf(project.shots)
  const behind = above(card)
  const kept = !!style.color && contrast(style.color, behind) >= READABLE
  const ink = kept ? {} : { color: legible(behind), colorChosen: false }
  const layers = written({ name, line }, { ...style, ...ink }, aspect, top, project)
  card = { ...card, layers }
  if (devices.length) card = rising(card, aspect)
  const before = { ...last, transition: intoCard(project) }
  // Two headlines in one place cannot be read, so these wait until the last shot is gone.
  const from = Math.max(SPOKEN, overlap(before, card))
  const { fps } = project.canvas
  layers.toReversed().forEach(({ id }, i) => {
    card = setLayerSpan(card, id, { from: from + i * SPOKEN, enter: 'fade-rise' }, fps)
  })
  return cardLeaves(project, { ...project, shots: renumbered([...project.shots.slice(0, -1), before, card]) })
}

/** Seconds that two times can be apart and be the same frame. */
const SAME = 0.02

/**
 * The film with the words of its end card gone before the first picture comes up through them, where it loops, and there
 * to the end where it stops. For whatever changes how a film ends or how long the card is. Times that somebody chose stay.
 */
export function cardLeaves(before: Project, after: Project): Project {
  const card = after.shots.at(-1)
  if (card?.name !== END_CARD) return after
  const was = before.shots.at(-1)
  const [lead, led] = [returning(after), returning(before)]
  let next = card
  for (const { id, type } of card.layers) {
    if (type !== 'text') continue
    const old = was?.id === card.id && was.layers.some((l) => l.id === id) ? layerSpan(was, id) : null
    const stayed = !old || (old.leave === 'cut' && old.to > was!.duration - SAME)
    if (!stayed && !(led && old.leave === 'fade' && Math.abs(old.to - (was!.duration - led)) < SAME)) continue
    if (stayed && !lead) continue
    const end = lead ? { to: card.duration - lead, leave: 'fade' as const } : { to: card.duration, leave: 'cut' as const }
    next = setLayerSpan(next, id, end, after.canvas.fps)
  }
  return next === card ? after : { ...after, shots: after.shots.with(-1, next) }
}

/** The film with other shots, or in another order. An end card that comes last again has its words gone in time. */
export function withShots(project: Project, shots: Shot[]): Project {
  const next = { ...project, shots: renumbered(shots) }
  return shots.at(-1)?.id === project.shots.at(-1)?.id ? next : cardLeaves(next, next)
}

/** The camera comes down to its place, so the device rises into the picture whatever it stands on, and moves on slowly. */
function rising(shot: Shot, aspect: number): Shot {
  const { camera } = shot
  const high = shifted(shot, aspect, 0, RISE).camera
  const tracks: Shot['tracks'] = {
    'camera.zoom': [
      { t: 0, v: camera.zoom, ease: 'linear' },
      { t: shot.duration, v: Number((camera.zoom * PUSH).toFixed(4)), ease: 'linear' },
    ],
  }
  for (const field of ['panX', 'panY', 'panZ'] as const) {
    if (Math.abs(high[field] - camera[field]) < 1e-3) continue
    tracks[`camera.${field}`] = [
      { t: 0, v: Number(high[field].toFixed(4)), ease: [0.16, 0.84, 0.3, 1] },
      { t: RISEN, v: camera[field], ease: 'smooth' },
    ]
  }
  return { ...shot, tracks }
}
