import {
  type Camera,
  type DeviceInstance,
  type Fit,
  type Keyframe,
  type Layer,
  type Measure,
  type Shot,
  type Vec3,
  coverage,
  cropIn,
  deviceInfo,
  evaluateShot,
  groundKept,
  isLying,
  isPlanned,
  isTall,
  looks,
  meetsGround,
  reach,
  settledAt,
  standing,
  zoomToKeep,
} from '@packshot/core'
import { MathUtils } from 'three'
import { OPEN, ZERO, freedomOf, inRoom, sightsOf, turnedBy } from './angle'
import {
  type Arrangement,
  type Half,
  type Item,
  LINE,
  ON,
  type Placed,
  type Rect,
  aligned,
  arrange,
  spansFrame,
} from './arrange'
import { fitText } from './fit'
import { type MeasureText, layerBounds } from './layout'
import { type Picture, isCentred, neededFor, readsLeftward } from './page'
import { ABOVE_IT, type Below, CUT, EMPTY, HIGHEST, KEEPS, blockOf, closeColumn, columnOf, isCorner, sharesFrom } from './tall'
import { type Turn, bestTurn } from './turn'
import {
  type Presence,
  aim,
  bodyOf,
  boundsOf,
  clipped,
  covered,
  halfOf,
  hasFoot,
  hull,
  lens,
  outlinesOf,
  pageOf,
  partsOf,
  presence,
  surfaceOf,
  turn,
} from './view'
import { ALIKE, groupsOf, hangOf, leaning, merged, plainText, setRigid, setText } from './words'

export { hull, outlinesOf, partsOf } from './view'

/**
 * Composes a shot for another shape of frame. Text is set again, larger where
 * there is room and on more lines where there is not, and the camera makes
 * space for it. The words and the light stay as they are, and so does the angle
 * unless it leaves a single device lost in the frame. A wide device in a tall
 * one comes so close that the far side of its page leaves the picture, unless
 * the page is about what would be lost.
 */

const { clamp, DEG2RAD } = MathUtils
const tidy = (v: number) => Math.round(v * 1e5) / 1e5

/* --------------------------------------------------------------- moments */

const MOMENTS = 12

/** When the text can be read best. The middle of the shot if that is always. */
function telling(shot: Shot): number {
  const from = settledAt(shot)
  const middle = (from + shot.duration) / 2
  if (!Object.keys(shot.tracks).some((p) => p.startsWith('layers.'))) return middle
  const times = [middle, ...Array.from({ length: MOMENTS + 1 }, (_, i) => (shot.duration * i) / MOMENTS)]
  const seen = (t: number) =>
    evaluateShot(shot, t).layers.reduce((sum, l) => {
      const inFrame = l.x > -0.2 && l.x < 1.2 && l.y > -0.2 && l.y < 1.2
      return sum + (l.visible && inFrame ? l.opacity * (l.type === 'text' ? l.reveal : 1) * (1 - l.blur) : 0)
    }, 0)
  return times.map((t) => ({ t, seen: seen(t) })).reduce((a, b) => (b.seen > a.seen + 1e-3 ? b : a)).t
}

/* ----------------------------------------------------------------- room */

/** Share of the width a device may take in a tall frame, and of the height. */
const FULL = { w: 0.92, h: 0.6 }
/** The share of the width for several that stand side by side. */
const ABREAST = 0.95
/** Most it grows, in a frame as tall as the screen of a phone. In a square it stays as it is. */
const GROWTH = 0.2
/** Space words keep from the edge of the frame when they make way. */
const EDGE = 0.2

/**
 * A device that lies there, or is wide, leaves most of a tall frame empty. It grows towards the width of the frame, and
 * the words make way for it. They keep their size and how far they are from it.
 */
function roomy(subject: Rect, arranged: Arrangement, to: Half): Arrangement {
  const { subject: at, items } = arranged
  if (!at) return arranged
  const [w, h] = [(subject.x1 - subject.x0) * at.scale, (subject.y1 - subject.y0) * at.scale]
  const most = 1 + GROWTH * clamp((to.h / to.w - 1) / 0.75, 0, 1)
  const k = Math.min(most, (FULL.w * 2 * to.w) / w, (FULL.h * 2 * to.h) / h)
  const over = (i: Placed) => i.y + i.h / 2 <= at.y - h / 2
  const under = (i: Placed) => i.y - i.h / 2 >= at.y + h / 2
  // Something on the device, beside it or behind it was put there for a reason.
  if (k <= 1 || !items.every((i) => over(i) || under(i))) return arranged
  const more = (h * (k - 1)) / 2
  const moved = items.map((i) => ({ ...i, y: i.y + (over(i) ? -more : more) }))
  if (moved.some((i) => Math.abs(i.y) + i.h / 2 > to.h - EDGE)) return arranged
  const side = 0.96 * to.w - (w * k) / 2
  return { subject: { x: clamp(at.x, -side, side), y: at.y, scale: at.scale * k }, items: moved }
}

/**
 * Devices side by side in a tall frame, or a wide one without words: `most` of its width, and low in it, where things
 * stand, with the words over them. They were arranged as high as `subject` is, and are `h` high for that width there.
 * `alone` is the share of the room above them without words. A painted sky holds them where they are.
 */
function grounded(
  subject: Rect,
  h: number,
  arranged: Arrangement,
  to: Half,
  { most, alone, held }: { most: number; alone: number; held: boolean },
): Arrangement {
  const { subject: at, items } = arranged
  const w = subject.x1 - subject.x0
  const edge = at!.y - ((subject.y1 - subject.y0) * at!.scale) / 2
  if (items.some((i) => i.y + i.h / 2 > edge)) return arranged
  const over = items.length ? edge - blockOf(items).y0 : 0
  const scale = Math.max(at!.scale, Math.min((most * 2 * to.w) / w, (FULL.h * 2 * to.h) / h))
  const side = Math.max(0, most * to.w - (w * scale) / 2)
  const free = 2 * to.h - over - h * scale
  const low = (items.length ? ABOVE_IT.words : alone) * free + over - to.h
  // What stood lower still stays there, while it is in the frame.
  const top = held ? at!.y - (h * scale) / 2 : Math.max(low, Math.min(edge, to.h - EDGE - h * scale))
  return {
    subject: { x: clamp(at!.x, -side, side), y: top + (h * scale) / 2, scale },
    items: items.map((i) => ({ ...i, y: i.y + top - edge })),
  }
}

/** Least of its size that a device keeps in a frame of almost the same shape, or nothing is moved. */
const KEPT = 0.9

/** Everything where it is, in a frame that is only a little wider or narrower. */
function alike(subject: Rect, items: Item[], from: Half, to: Half): Arrangement | null {
  const [kx, ky] = [to.w / from.w, to.h / from.h]
  if (Math.abs(Math.log(kx / ky)) > ALIKE) return null
  const scale = Math.min(kx, ky)
  const place = ({ x0, y0, x1, y1 }: Rect) => ({ x: ((x0 + x1) / 2) * kx, y: ((y0 + y1) / 2) * ky, scale })
  const sizes = ({ x0, y0, x1, y1 }: Rect) => ({ w: (x1 - x0) * scale, h: (y1 - y0) * scale, wrap: -1 })
  const placed = items.map(({ box }) => ({ ...place(box), ...sizes(box) }))
  return { subject: place(subject), items: aligned(items, placed, to) }
}

/* ------------------------------------------------------------------ turn */

/** Share of the height that is there for a device without words. */
const ALONE = 0.8
/** A change of shape from here on can call for another angle. */
const RESHAPED = 0.35
/** With less of the frame covered a device looks lost in it. */
const LOST = 1 / 3
/** What another angle has to gain to be worth it: in area, and along the side where most room is left. */
const WORTH = { area: 1.25, side: 1.15 }

const WHOLE: Presence['leaves'] = [false, false, false, false]

/* --------------------------------------------------------------- closer */

/** From here on a page is wide, and a part of it can be worth more in a tall frame than all of it. */
const WIDE = 1.25
/** A frame narrower than that for its height had no more room for a device than a tall one has, so there it is as large. */
const SQUARE = 1.2
/** Room between a name in a corner and the words it joins, for its height. */
const NAME = 0.7
/** Room beside a page that leaves the frame on the other side. */
const SIDE = 0.1
/** Share of a page that has to be in the picture for it to be what the picture is of. */
const ALL = 0.98
/** With less of a page in the picture it is of a part of it. */
const PART = 0.6
/** What stays of it at any moment of a film, from the side it is read from. */
const HALF = 0.5
/** How far that side may be outside where a film starts or ends, and while it is on its way. */
const OUT = { ends: 0.1, way: 0.3 }

/** Says where a spot of a page is, in shares of it from its lower left corner. */
const spotsOn = (d: DeviceInstance) => {
  const [corner, right, up] = pageOf(d)
  return (x: number, y: number) => corner.map((c, k) => c + (right[k] - c) * x + (up[k] - c) * y) as Vec3
}

/** The corners of a part of a page, between two shares of its width. */
const cornersIn = (spot: (x: number, y: number) => Vec3, x0: number, x1: number) => [
  spot(x0, 0),
  spot(x1, 0),
  spot(x1, 1),
  spot(x0, 1),
]

/** What a film comes from or ends on is what people see of it. There a device may be that much smaller than on the way. */
const REST = 0.6
/** Degrees the camera goes round until something looks like another picture. */
const SAME_SIDE = 10

/** Which moments to compose, the best first, by how large something is then: the largest, or before that the end it leads to. */
function tellingOf<T extends { at: number; size: number; now: Shot }>(moments: T[], { duration }: Shot): T[] {
  const most = moments.reduce((a, b) => (b.size > a.size ? b : a))
  const round = ({ now }: T) => Math.hypot(now.camera.yaw - most.now.camera.yaw, now.camera.pitch - most.now.camera.pitch)
  const ends = moments.filter((m) => (!m.at || m.at === duration) && round(m) < SAME_SIDE && m.size > REST * most.size)
  return [...ends.toSorted((a, b) => b.size - a.size), ...(ends.includes(most) ? [] : [most])]
}

/* ------------------------------------------------------------------ shot */

/** What stays in the picture of the old frame all through a move is not to leave the new one halfway. */
const LEAST = 0.6
/** Closer than this many times the zoom that counts, a camera is still on its way back. */
const CLOSE = 1.15

/** Changes a field and its keyframes alike. */
function rewrite(shot: Shot, path: string, change: (v: number, t: number) => number) {
  const keys = shot.tracks[path]
  if (keys) shot.tracks[path] = keys.map((k): Keyframe => ({ ...k, v: tidy(change(k.v as number, k.t)) }))
}

/** A shot whose texts have the size they are drawn in, which is what the new frame starts from. */
function settled(shot: Shot, aspect: number, measure: MeasureText): Shot {
  const next = { ...shot, tracks: { ...shot.tracks } }
  next.layers = shot.layers.map((l) => {
    if (l.type !== 'text' || l.fit === null) return l
    const { size, width, y } = fitText(l, aspect, measure)
    if (size !== l.size) rewrite(next, `layers.${l.id}.size`, (v) => (v * size) / l.size)
    if (y !== l.y) rewrite(next, `layers.${l.id}.y`, (v) => v + y - l.y)
    return { ...l, size, width, y, fit: l.text }
  })
  return next
}

/** What a layout is made for. */
interface Main {
  /** Points in the world that have to be in the box. */
  main: Vec3[][]
  leaves: Presence['leaves']
  /** The moment they are there. */
  at: number
  /**
   * How many times closer than then a film is at another moment, on the scale of logarithms to 2. From twice as close it
   * shows what it did, in the middle. Without this the whole film steps back until nothing is lost that was in it.
   */
  nearer: (t: number) => number
}

/** A moment that shows a page. */
interface View {
  at: number
  /** The shot then. */
  now: Shot
  device: DeviceInstance
  /** Where a spot of the page is, in shares of it. */
  spot: ReturnType<typeof spotsOn>
  /** How large the page is in the picture, as the side of a square. */
  size: number
  /** Its width over its height. */
  shape: number
}

export interface FitHost {
  measure: MeasureText
  /** Width over height of a picture. */
  imageAspect(assetId: string | null): number
  /** Where something is on a picture, as `Asset.detail` says it. Left out where nobody has looked. */
  detail?(assetId: string | null): string | undefined
}

export const createFit = ({ measure, imageAspect, detail }: FitHost): Fit => {
  const placeOf = (l: Layer, aspect: number) =>
    layerBounds(l, aspect, measure, l.type === 'image' ? imageAspect(l.assetId) : 1)
  const places: Measure = ({ layers }, aspect) =>
    layers.map((l) => {
      if (!l.visible || l.opacity < 0.05) return null
      const { x, y, w, h } = placeOf(l, aspect)
      return { x0: x, y0: y, x1: x + w, y1: y + h }
    })
  return (stored, fromAspect, toAspect) => {
    const shot = settled(stored, fromAspect, measure)
    const [from, to] = [halfOf(fromAspect), halfOf(toAspect)]
    // A planned move starts and ends on the opening frame, so that is the one to compose.
    const planned = isPlanned(shot)
    const readable = telling(shot)
    const t = planned ? 0 : readable
    const layers = evaluateShot(shot, readable).layers
    const scene = evaluateShot(shot, t)

    const moves = !planned && Object.keys(shot.tracks).some((path) => /^(camera|devices)\./.test(path))

    const parts = standing(scene).flatMap((d) => (d.visible ? [partsOf(d)] : []))
    const see = lens(shot, scene.camera, fromAspect, t)
    const outlines = outlinesOf(scene, fromAspect, t)
    const outlined = (some: Vec3[][]) => some.map((points) => hull(points.map(see)))
    const seen = (some: Vec3[][]) => presence(outlined(some), from)
    const screens = parts.map((p) => p[0])
    // From close up a keyboard reaches past the camera. The screen is what the picture is about then.
    const about = parts.length && spansFrame(seen(parts.flat()).box, from) ? screens : parts.flat()
    // While the camera is with the words alone, the picture is one without devices.
    const isShown = outlined(about).some((o) => clipped(o, from).length > 0)
    const { box: subject, leaves } = isShown ? seen(about) : { box: null, leaves: null }
    const alone = ABOVE_IT[scene.set.id === 'shelf' || standing(scene).every(isLying) ? 'middle' : 'standing']

    const boxes = layers.map((l): Rect => {
      const b = placeOf(l, fromAspect)
      const [w, h] = [b.w * from.w, b.h * from.h]
      const [x, y] = [(2 * b.x + b.w - 1) * from.w, (2 * b.y + b.h - 1) * from.h]
      const [c, s] = [Math.abs(Math.cos(l.rotation * DEG2RAD)), Math.abs(Math.sin(l.rotation * DEG2RAD))]
      const [rw, rh] = [w * c + h * s, w * s + h * c]
      return { x0: x - rw, y0: y - rh, x1: x + rw, y1: y + rh }
    })
    const groups = groupsOf(layers, boxes, from)
    const items = groups.map(({ layers: own, boxes: at }): Item => {
      const box = merged(at)
      const text = plainText(own)
      return {
        box,
        hang: text ? hangOf(text) : own.length === 1 ? 0 : leaning(box, from),
        covers: outlines.length ? covered(box, outlines) : 0,
        callout: !text && own.some((l) => l.type !== 'text'),
        fit: text ? setText(text, from, to, measure) : setRigid(box),
      }
    })

    const plain = composed(shot, scene.camera, ...layOut(subject, shot, scene.camera))
    if (!subject) return plain
    const best = anotherAngle(subject) ?? plain
    if (!isTall(toAspect)) return best
    const wanted = cropIn(shot, toAspect)
    const whole = wanted ? wanted === 'whole' : isBack()
    // A planned move goes to parts of the page, so it begins with all of it.
    const near = planned || whole ? null : closer(subject, wanted === 'closer')
    return near ?? standingLow(subject, best, whole) ?? best

    /** Where the devices and the words go, for a `camera` that sees them in `box`. With the box as the new frame has it. */
    function layOut(box: Rect | null, base: Shot, camera: Camera): [Rect | null, Arrangement] {
      const arranged = arrange(box, items, from, to)
      if (!box || leaves!.some(Boolean)) return [box, arranged]
      const same = alike(box, items, from, to)
      if (same && arranged.subject!.scale < KEPT * same.subject!.scale) return [box, same]
      const roomier = roomy(box, arranged, to)
      const abreast = parts.length > 1
      const wide = isTall(toAspect) && box.x1 - box.x0 > box.y1 - box.y0
      if (!wide || (!abreast && items.length) || standing(scene).every(isLying)) return [box, roomier]
      const held = meetsGround(shot, fromAspect, t)
      let [real, best] = [box, roomier]
      for (let i = 0; i < 2; i++) {
        const { x, y, scale } = best.subject!
        const half = ((box.x1 - box.x0) * scale) / 2
        const { y0, y1 } = boundsOf(about.flat().map(widened(base, camera, about, t, x - half, x + half, y)))
        real = { ...box, y1: box.y0 + (y1 - y0) / scale }
        best = grounded(box, real.y1 - real.y0, roomier, to, { most: abreast ? ABREAST : FULL.w, alone, held })
      }
      return best === roomier ? [box, roomier] : [real, best]
    }

    /**
     * The new frame with something as wide in it as between two edges, around a height. How high it is there has to be
     * measured, because perspective changes with how close the camera is and how far above.
     */
    function widened(base: Shot, camera: Camera, main: Vec3[][], at: number, x0: number, x1: number, y = 0) {
      const wide = { box: { x0, x1, y0: y - 99, y1: y + 99 }, leaves: WHOLE }
      return lens(base, aim(base, camera, from, to, at, main, wide, 1), toAspect, at)
    }

    /** The shot from where the device fills the frame better, if it looks lost in it and that makes up for the change. */
    function anotherAngle(before: Rect): Shot | null {
      const free = freedomOf(scene)
      const reshaped = Math.abs(Math.log(toAspect / fromAspect)) >= RESHAPED
      // What was written on the device points at something there.
      if (!free || !reshaped || leaves!.some(Boolean) || items.some((i) => i.covers > 0)) return null
      const was = bare(before, surfaceOf(outlines))
      if (was.area >= LOST) return null
      const sights = sightsOf(shot, fromAspect, moves ? [t, ...looks(shot)] : [t])
      const tall = items.some((i) => !i.callout) ? FULL.h : ALONE
      const by = bestTurn(sights, [FULL.w * 2 * to.w, tall * 2 * to.h], free)
      if (!by) return null
      const [{ box, area }] = sights(by)
      const turned = turnedShot(by)
      // It takes the place it had among the words, no wider or higher than before.
      const k = Math.min((before.x1 - before.x0) / (box.x1 - box.x0), (before.y1 - before.y0) / (box.y1 - box.y0))
      const [x, y] = [(before.x0 + before.x1) / 2, (before.y0 + before.y1) / 2]
      const [w, h] = [((box.x1 - box.x0) * k) / 2, ((box.y1 - box.y0) * k) / 2]
      const place = { x0: x - w, y0: y - h, x1: x + w, y1: y + h }
      const is = bare(place, area * k * k)
      if (is.area < WORTH.area * was.area || is.side < WORTH.side * was.side) return null
      const camera = turnedBy(scene.camera, by)
      const next = composed(turned, camera, ...layOut(place, turned, camera))
      // Words can take so much of the frame that nothing is left to gain.
      const [then, now] = [plain, next].map((s) => surfaceOf(outlinesOf(evaluateShot(s, t), toAspect, t)))
      return now > then ? next : null
    }

    /**
     * Share of the new frame that a device of some outline would cover without words, and of its width or height, whichever
     * is emptier. Another angle for every word somebody writes would make the picture jump.
     */
    function bare(box: Rect, area: number) {
      const { scale = 1 } = roomy(box, arrange(box, [], from, to), to).subject ?? {}
      const side = Math.min((box.x1 - box.x0) / to.w, (box.y1 - box.y0) / to.h)
      return { area: (area * scale * scale) / (4 * to.w * to.h), side: (side * scale) / 2 }
    }

    /** The shot from another angle. */
    function turnedShot(by: Turn): Shot {
      const turned: Shot = { ...shot, camera: turnedBy(shot.camera, by), tracks: { ...shot.tracks } }
      for (const field of ['yaw', 'pitch', 'roll'] as const)
        rewrite(turned, `camera.${field}`, (v) => turnedBy({ ...ZERO, [field]: v }, by)[field])
      return turned
    }

    /* ------------------------------------------------------------- closer */

    /** The page of the only device at a moment, if it faces whoever looks and at least `least` of it is in the picture. */
    function pageAt(at: number, least = ALL): View | null {
      const now = at === t ? scene : evaluateShot(shot, at)
      const [device, second] = standing(now).filter((d) => d.visible)
      if (!device || second) return null
      const [corner, right, up] = pageOf(device)
      const lengths = [right, up].map((p) => Math.hypot(...p.map((v, k) => v - corner[k])))
      const spot = spotsOn(device)
      const quad = cornersIn(spot, 0, 1).map(lens(shot, now.camera, fromAspect, at))
      const size = surfaceOf([quad])
      if (turn(quad[0], quad[1], quad[2]) >= 0 || surfaceOf([clipped(quad, from)]) < least * size) return null
      return { at, now, device, spot, size: Math.sqrt(size), shape: lengths[0] / lengths[1] }
    }

    /** Whether a film steps back from a part of the page. It does that to show all of it, and has shown it from close up. */
    function isBack(): boolean {
      if (!moves || planned) return false
      const times = looks(shot)
      return !!pageAt(times.at(-1)!) && times.some((at) => pageAt(at, 0) && !pageAt(at, PART))
    }

    /**
     * A wide device from so close that the far side of its page leaves the frame, which is how a page gets large enough to
     * be read on a phone. Null where that would lose what the page is about. When somebody `asked` for it, that is theirs
     * to judge.
     */
    function closer(before: Rect, asked: boolean): Shot | null {
      const views = (moves ? looks(shot) : [t]).flatMap((at) => pageAt(at) ?? [])
      if (!views.length) return null
      for (const main of tellingOf(views, shot)) {
        const next = closerAt(main, views, before, asked)
        if (next) return next
      }
      return null
    }

    /** The same, composed for one of the moments somebody sees the page. */
    function closerAt({ at, now, device, spot, shape }: View, views: View[], before: Rect, asked: boolean): Shot | null {
      const leftward = readsLeftward(shot)
      const needed = neededFor(shot, device, leftward)
      const most = asked ? KEEPS.asked : KEEPS.most
      if (!asked) {
        // A foldable is about its fold, which is in the middle. The page of a phone has large letters for its width.
        const { family } = deviceInfo(device.model)
        if (shape < WIDE || family === 'foldable' || family === 'phone' || needed > most) return null
        if (fromAspect < SQUARE || Math.log(fromAspect / toAspect) < RESHAPED) return null
        // What was written on the device points at something there, and a painted sky ends where the ground does.
        if (items.some((i) => i.covers > ON) || meetsGround(shot, fromAspect, at)) return null
        const { assetId } = device.screen
        const picture: Picture = { aspect: assetId ? imageAspect(assetId) : shape, detail: detail?.(assetId) }
        if (isCentred(device, picture, leftward)) return null
      } else if (shape < 1.05) return null

      const free = freedomOf(now)
      const partOf = (share: number, on = spot) => cornersIn(on, leftward ? 1 - share : 0, leftward ? 1 : share)
      const [x0, x1] = leftward ? [-to.w, to.w - SIDE] : [SIDE - to.w, to.w]
      const sights = sightsOf(shot, fromAspect, views.map((v) => v.at), (d) => partOf(KEEPS.least, spotsOn(d)))
      const by = free && bestTurn(sights, [x1 - x0, 99], free)
      const [base, camera] = by ? [turnedShot(by), turnedBy(now.camera, by)] : [shot, now.camera]
      const below: Below = deviceInfo(device.model).family === 'laptop' ? 'deck' : hasFoot(device) ? 'foot' : 'nothing'
      const lying = isLying(device)
      const full = 2 * to.h
      const nearer = nearerThan(now)

      // Large words leave less of the height. Whoever asks for the page to be closer means it more than them.
      for (const set of asked ? [larger(), items] : [larger()]) {
        const { items: placed, over, under, foot, on, clear } = stacked(arrange(before, set, from, to), before)
        if (on.length && !asked) return null
        const beneath = [...under, ...foot]
        const [above, last] = [over, beneath].map((some) => blockOf(some.map((k) => placed[k])))
        for (const [share, high] of sharesFrom(needed, most)) {
          const part = [partOf(share)]
          const look = widened(base, camera, part, at, x0, x1)
          const { y0, y1 } = boundsOf(part[0].map(look))
          const seen = bodyOf(device).flatMap((points) => clipped(hull(points.map(look)), { w: to.w, h: 99 }))
          const rest = below === 'nothing' ? 0 : Math.max(0, boundsOf(seen).y1 - y1)
          const column = closeColumn({ full, over: above.h, under: last.h, page: y1 - y0, rest, below, lying, taken: clear, high })
          if (!column) continue
          const half = (y1 - y0) / 2
          const arranged = {
            subject: { x: (x0 + x1) / 2, y: column.page + half - to.h, scale: 1 },
            items: placed.map((i, k) => {
              if (over.includes(k)) return { ...i, y: i.y - above.y0 + column.over - to.h }
              return beneath.includes(k) ? { ...i, y: i.y - last.y0 + column.under - to.h } : i
            }),
          }
          const box = { x0, x1, y0: -half, y1: half }
          const next = composed(base, camera, box, arranged, { main: part, leaves: WHOLE, at, nearer })
          if (views.every((v) => holds(next, v.at))) return next
        }
      }
      return null

      /** Whether enough of the page is in the new frame at some moment, from the side it is read from. */
      function holds(next: Shot, at: number): boolean {
        if (!moves) return true
        const { camera } = evaluateShot(next, at)
        const view = pageAt(at)!
        const look = lens(next, camera, toAspect, at)
        const quad = cornersIn(view.spot, 0, 1).map(look)
        if (surfaceOf([clipped(quad, to)]) <= HALF * surfaceOf([quad])) return false
        // In a page that leans the corner over its title can be outside while most of that side is not.
        const out = at > 0 && at < shot.duration ? OUT.way : OUT.ends
        return [0.5, 1].every((up) => Math.abs(look(view.spot(leftward ? 1 : 0, up))[0]) < to.w + out)
      }
    }

    /** The items with text set as large as the frame lets it. */
    function larger(): Item[] {
      return groups.map(({ layers: own }, i): Item => {
        const text = plainText(own)
        return text ? { ...items[i], fit: setText(text, from, to, measure, true) } : items[i]
      })
    }

    /**
     * Which items go over the device, which under it and what stays at the foot of the frame. Small print in an upper
     * corner joins the words it stands in line with, and keeps `clear` room at the top otherwise.
     */
    function stacked({ subject: at, items: all }: Arrangement, before: Rect) {
      const placed = [...all]
      // From close up a device is a backdrop, and nothing is over or under that.
      const [middle, edge] = at ? [at.y, ((before.y1 - before.y0) * at.scale) / 2] : [0, 99]
      const small = items.map((i) => isCorner(i.box, from))
      const which = (test: (i: Placed) => boolean, corner = false) =>
        placed.flatMap((i, k) => (small[k] === corner && test(i) ? [k] : []))
      const over = which((i) => i.y + i.h / 2 <= middle - edge)
      const under = which((i) => i.y - i.h / 2 >= middle + edge)
      const on = which(() => true).filter((k) => !over.includes(k) && !under.includes(k))
      const block = [...over]
      let clear = 0
      for (const k of which((i) => i.y <= 0, true)) {
        const i = placed[k]
        const { hang } = items[k]
        const line = (p: Placed) => p.x + (hang * p.w) / 2
        if (!over.some((o) => Math.abs(line(placed[o]) - line(i)) < LINE)) clear = Math.max(clear, i.y + i.h / 2 + to.h)
        else {
          placed[k] = { ...i, y: blockOf(block.map((o) => placed[o])).y0 - (NAME + 0.5) * i.h }
          block.push(k)
        }
      }
      return { items: placed, over: block, under, foot: which((i) => i.y > 0, true), on, clear }
    }

    /**
     * What is wide leaves most of a tall frame empty from any angle. There it can stand low, as wide as the frame and
     * turned to whoever reads its page, under words that fill the rest. Null if that is not clearly better than `old`.
     */
    function standingLow(before: Rect, old: Shot, asked: boolean): Shot | null {
      const laptop = parts.length === 1 && parts[0].length > 1
      const cropped = leaves!.some(Boolean)
      if (!asked && Math.log(fromAspect / toAspect) < RESHAPED) return null
      // A keyboard may run out of the frame. Whatever else does was cropped for a reason, until somebody asks for all of it.
      if (cropped && !asked && (!laptop || moves || !pageAt(t))) return null
      const was = shares(old)
      if (was.page >= EMPTY && !(asked && cropped)) return null

      // A film that is close to its device in the middle most likely shows all of it at the beginning or at the end.
      const [at, now] = (cropped && moves && wholeAt()) || [t, scene]
      const free = freedomOf(now)
      const room = [FULL.w * 2 * to.w, (items.length ? FULL.h : ALONE) * 2 * to.h] as const
      const sights = sightsOf(shot, fromAspect, moves ? [at, ...looks(shot)] : [at])
      const by = free && bestTurn((turn) => sights(turn).map((s) => inRoom(s, room)), room, free)
      const [base, camera] = by ? [turnedShot(by), turnedBy(now.camera, by)] : [shot, now.camera]
      const words = stacked(arrange(before, larger(), from, to), before)
      const bodies = standing(now).filter((d) => d.visible).flatMap(bodyOf)

      const cuts = laptop && !asked && (cropped || (items.length > 0 && !moves && OPEN.has(scene.set.id)))
      const cut = cuts ? low(screens, bodies) : null
      const whole = cropped && cut ? null : low(bodies)
      const [a, b] = [whole, cut].map((s) => s && shares(s))
      const [next, is] = b && (!a || b.page > CUT.gain * a.page) ? [cut, b] : [whole, a]
      if (!is || (asked && cropped)) return next
      const louder = was.words > 0 && is.words >= WORTH.area ** 2 * was.words
      return is.page >= (louder ? 1 : WORTH.area) * was.page ? next : null

      /** The layout with `main` as wide as the frame. The rest of `all` may run out of it at the bottom. */
      function low(main: Vec3[][], all?: Vec3[][]): Shot | null {
        const reach = all ? CUT.w : FULL.w
        const look = widened(base, camera, main, at, -reach, reach)
        const { y0, y1 } = boundsOf(main.flat().map(look))
        const height = y1 - y0
        const deck = all ? boundsOf(all.flat().map(look)).y1 - y1 : 0
        const most = 2 * Math.max(HIGHEST.wide * reach, HIGHEST.tall * to.h)
        if (all ? deck < 0.2 * height : height > most) return null

        const { items: placed, over, under, foot, on, clear } = words
        // Something on the device or beside it was put there for a reason.
        if (on.length || (all && under.length)) return null
        const [above, below] = [over, under].map((some) => blockOf(some.map((k) => placed[k])))
        const column = columnOf(2 * to.h, above.h, height, below.h, deck, alone)
        if (column.scale < 0.5) return null
        const middle = column.middle - to.h
        const [w, h] = [reach * column.scale, (height * column.scale) / 2]
        const first = over.length ? column.over : column.middle - h
        const last = under.length ? column.under + below.h : all ? 2 * to.h : column.middle + h
        if (clear > first || foot.some((k) => placed[k].y - placed[k].h / 2 + to.h < last)) return null
        const arranged = {
          subject: { x: 0, y: middle, scale: 1 },
          items: placed.map((i, k) => {
            if (over.includes(k)) return { ...i, y: i.y - above.y0 + column.over - to.h }
            return under.includes(k) ? { ...i, y: i.y - below.y0 + column.under - to.h } : i
          }),
        }
        const view = { main, leaves: WHOLE, at, nearer: at === t ? undefined : nearerThan(now) }
        return composed(base, camera, { x0: -w, x1: w, y0: -h, y1: h }, arranged, view)
      }

      /** When all of the devices are in the picture, and how the shot is then. */
      function wholeAt(): [number, Shot] | null {
        const moments = looks(shot).flatMap((time) => {
          const box = coverage(shot, fromAspect, time)
          return reach(box) > 1 ? [] : [{ at: time, size: box.halfWidth, now: evaluateShot(shot, time) }]
        })
        if (!moments.length) return null
        const [best] = tellingOf(moments, shot)
        return [best.at, best.now]
      }
    }

    /** How many times closer than at some moment a film is at others, as `Main` has it. */
    function nearerThan({ camera }: Shot): Main['nearer'] {
      return (time) => Math.log2(evaluateShot(shot, time).camera.zoom / camera.zoom)
    }

    /** What pages and words cover in the new frame, as shares of it. */
    function shares(next: Shot) {
      const now = evaluateShot(next, t)
      const look = lens(next, now.camera, toAspect, t)
      const pages = standing(now).filter((d) => d.visible).map((d) => pageOf(d).map(look))
      const texts = now.layers.filter((l) => l.type === 'text').map((l) => placeOf(l, toAspect))
      return {
        page: pages.reduce((sum, [corner, right, top]) => sum + Math.abs(turn(corner, right, top)), 0) / (4 * to.w * to.h),
        words: texts.reduce((sum, { w, h }) => sum + w * h, 0),
      }
    }

    /** `base` in the new frame, where `camera` is its own at the moment that counts and `main` has to be in it. */
    function composed(
      base: Shot,
      camera: Camera,
      box: Rect | null,
      { subject: at, items: placed }: Arrangement,
      { main = about, leaves: out = leaves!, at: moment = t, nearer }: Partial<Main> = {},
    ): Shot {
      const next: Shot = { ...base, camera: { ...base.camera }, layers: [...shot.layers], tracks: { ...base.tracks } }

      if (box && at) {
        const [w, h] = [((box.x1 - box.x0) * at.scale) / 2, ((box.y1 - box.y0) * at.scale) / 2]
        const wanted = { x0: at.x - w, y0: at.y - h, x1: at.x + w, y1: at.y + h }
        const cam = aim(base, camera, from, to, moment, main, { box: wanted, leaves: out }, at.scale)
        const depth = nearer ? (time: number) => clamp(nearer(time), 0, 1) : () => 0
        const [far, near] = [cam.zoom / camera.zoom, nearer ? plain.camera.zoom / shot.camera.zoom : 1]
        const zoom = (v: number, time: number) => clamp(v * far * (near / far) ** depth(time), 0.05, 40)
        next.camera.zoom = tidy(zoom(shot.camera.zoom, moment))
        rewrite(next, 'camera.zoom', zoom)
        for (const axis of ['panX', 'panY', 'panZ'] as const) {
          const path = `camera.${axis}`
          const by = cam[axis] - camera[axis]
          const pan = (v: number, time: number) => v + by * (1 - depth(time)) * 2 ** -depth(time)
          next.camera[axis] = tidy(pan(shot.camera[axis], moment))
          // A camera that only comes closer has to come back to the middle on the way.
          const steps = next.tracks['camera.zoom']
          if (steps?.some((k) => depth(k.t))) next.tracks[path] ??= steps.map((k) => ({ ...k, v: shot.camera[axis] }))
          rewrite(next, path, pan)
        }
      }

      groups.forEach((group, i) => {
        const { box: own } = items[i]
        for (const layer of group.layers) next.layers = withPlace(next, layer, own, placed[i])
      })

      if (moves && !nearer) {
        // Under a painted sky the camera is so low that a wide frame has all of a device before it has stepped back. A
        // narrow one that had to as well would leave it small for the rest of the film.
        const low = meetsGround(shot, fromAspect, t)
        const back = (at: number) => evaluateShot(shot, at).camera.zoom < scene.camera.zoom * CLOSE
        const times = low ? looks(shot).filter(back) : looks(shot)
        const k = zoomToKeep({ shot, aspect: fromAspect }, { shot: next, aspect: toAspect }, times, LEAST, { measure: places })
        next.camera.zoom = tidy(next.camera.zoom * k)
        rewrite(next, 'camera.zoom', (v) => v * k)
      }
      return groundKept({ shot, aspect: fromAspect }, { shot: next, aspect: toAspect }, moment)
    }

    /** Writes the new place of a layer that stood in `box` when it was judged. */
    function withPlace(target: Shot, layer: Layer, box: Rect, place: Placed): Layer[] {
      const path = `layers.${layer.id}`
      const { scale } = place
      const home = { x: (layer.x - 0.5) * 2 * from.w, y: (layer.y - 0.5) * 2 * from.h }
      const alone = place.wrap >= 0
      const there = alone
        ? { x: place.x + (hangOf(layer) * place.w) / 2, y: place.y }
        : {
            x: place.x + (home.x - (box.x0 + box.x1) / 2) * scale,
            y: place.y + (home.y - (box.y0 + box.y1) / 2) * scale,
          }
      const x = (v: number) => (there.x + ((v - 0.5) * 2 * from.w - home.x) * scale) / (2 * to.w) + 0.5
      const y = (v: number) => (there.y + ((v - 0.5) * 2 * from.h - home.y) * scale) / (2 * to.h) + 0.5
      const size = (v: number) => (v * scale * from.h) / to.h
      const limited = (v: number) => clamp(size(v), 0.005, 4)
      const letters = (v: number) => clamp(size(v), 0.005, 1)
      const wrap = (v: number) =>
        clamp(alone ? place.wrap / (2 * to.w) : (v * scale * from.w) / to.w, 0, 2)
      const fields: Record<string, (v: number) => number> = {
        x,
        y,
        ...(layer.type === 'text' ? { size: letters, width: wrap } : {}),
        ...(layer.type === 'glass' ? { w: limited, h: limited } : {}),
        ...(layer.type === 'image' ? { size: limited } : {}),
      }
      for (const [field, change] of Object.entries(fields)) rewrite(target, `${path}.${field}`, change)
      return target.layers.map((l) => {
        if (l.id !== layer.id) return l
        const patch = Object.entries(fields).map(([k, change]) => [k, tidy(change((l as unknown as Record<string, number>)[k]))])
        return { ...l, ...Object.fromEntries(patch) }
      })
    }
  }
}
