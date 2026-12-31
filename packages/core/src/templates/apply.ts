import { setPath } from '../anim'
import { usedAssets } from '../assets'
import { fitSamples, sampleOf } from '../bundled'
import { deviceInfo } from '../catalog'
import { createProject } from '../create'
import { cloneShot } from '../edits'
import { isClosed, screenSize } from '../framing'
import { type LookPart, SHARED_LOOK, applyLook } from '../look'
import { fitLength, showMedia, withinWhite } from '../media'
import { UNNAMED, projectName } from '../names'
import type { Asset, DeviceInstance, ImageLayer, Project, ScreenSettings, Shot } from '../schema'
import { lengthOn, seated, windowFor } from '../seat'
import { type Size, type Suit, suitFor } from '../suit'
import { sharpened, swapDevice, takePlace } from '../swap'
import { locate, segments } from '../timeline'
import { MOVES, plainBehind } from './backdrop'
import { ALIKE, type Own, SLOTS, type Slot, deal, isOwn, isWide, ownScreens, placesOf, shapeOf, shown, suited, together } from './places'
import { type Template, exchanges } from './types'
import { ownWords, withWords } from './words'

interface Mark {
  /** Where in the film it is, 0 for the first shot and 1 for the last. */
  at: number
  layer: ImageLayer
}

/** Logos and pictures of their own that people placed in the frame. */
function ownMarks({ shots, assets }: Project): Mark[] {
  return shots.flatMap(({ layers }, i) =>
    layers.flatMap((layer) =>
      layer.type === 'image' && isOwn(assets.find((a) => a.id === layer.assetId))
        ? [{ at: shots.length > 1 ? i / (shots.length - 1) : 0, layer }]
        : [],
    ),
  )
}

/** A template names its samples by file only, so what the panels call them is said in one place. */
const named = ({ project }: Template) =>
  createProject({ ...project, assets: project.assets?.map((a) => ({ name: sampleOf(a)?.name, ...a })) })

/** Other words than those of the template are to fit where those were. */
const roomForWords = (shot: Shot): Shot => ({
  ...shot,
  layers: shot.layers.map((l) => (l.type === 'text' ? { ...l, fit: l.fit ?? l.text } : l)),
})

/**
 * Other hardware for a picture that would not do on the designed one. Devices that share a shot are the design, so there
 * a phone only makes way for another phone. Anything wide has room for a website, a window or a page.
 */
function better(size: Size, device: DeviceInstance, alone: boolean): Suit | null {
  const suit = suitFor(size, device)
  if (!suit) return null
  const [from, to] = [device, suit].map((d) => deviceInfo(d.model).family)
  if (!alone) return from === to && suit.orientation === device.orientation ? suit : null
  const screen = screenSize(device)
  const off = Math.abs(Math.log(shapeOf(size) / shapeOf(screen)))
  const page = to === 'laptop' && !isWide(size)
  const forDesk = to === 'laptop' || to === 'display'
  return forDesk && from !== to && isWide(screen) && (page || off < Math.log(ALIKE)) ? null : suit
}

/** Lays a picture on a screen of a template: whole, or the part where most happens where that would leave it small. */
function placed({ asset, screen }: Own, device: DeviceInstance, slot: Slot): Partial<ScreenSettings> {
  const chosen = screen.fit === 'contain' ? screen.background : undefined
  const sides = asset.sides ?? (chosen ? [chosen] : undefined)
  const seat = seated({ ...asset, sides, size: asset, crop: screen.crop, device, second: slot === 'screen2', most: ALIKE })
  const ground = seat.fit === 'inset' || seat.fit === 'split'
  return chosen && !ground ? { ...seat, background: chosen } : seat
}

/** Screens a page has to fill for a film to travel down it. */
const LONG = 2

/** How much closer the camera gets to a page that has nowhere to scroll, over the length of a film. */
const CLOSER = 1.12

/**
 * How a page scrolls that is not the one the shot was made for. A still picture shows its top: where the sample had
 * scrolled to says nothing about another page. In a film it travels, less far when it is short, and the camera moves
 * where a page cannot.
 */
function scrolled(shot: Shot, id: string, slot: Slot, length: number): Shot {
  const path = `devices.${id}.${slot}.scroll`
  const { [path]: keys, ...tracks } = shot.tracks
  if (keys && length >= LONG) return shot
  const still = length < MOVES
  const { zoom } = shot.camera
  const closer: Shot['tracks'][string] = [
    { t: 0, v: Number((zoom / CLOSER).toFixed(3)), ease: 'smooth' },
    { t: shot.duration, v: zoom, ease: 'smooth' },
  ]
  const moved = keys && !tracks['camera.zoom'] ? { ...tracks, 'camera.zoom': closer } : tracks
  return setPath(still ? { ...shot, tracks: moved } : shot, path, 0)
}

interface Exchange {
  /** Devices may make way for others at all. Up close the hardware is the subject: an edge, a crown, a row of keys. */
  exchange: boolean
  /** Whether somebody chose a device of theirs by hand. */
  isPicked(device: DeviceInstance): boolean
}

/** What a picture is shown on instead of `device`: the hardware somebody chose for it when it is the same kind, or what suits it better. */
function hardwareFor(own: Own, size: Size, device: DeviceInstance, alone: boolean, { isPicked }: Exchange): Suit | null {
  const suit = better(size, device, alone)
  const { model } = own.device
  const kindOf = (id: string) => deviceInfo(id).family
  if (!isPicked(own.device) || kindOf(model) !== kindOf(suit?.model ?? device.model)) return suit
  const chosen = { model, orientation: suit?.orientation ?? device.orientation }
  return model === device.model && chosen.orientation === device.orientation ? null : chosen
}

/**
 * Shows a picture the way its owner had cut it. A device makes way for the hardware the picture was made for, in the
 * place the designer gave it at `t`.
 */
function dress(
  shot: Shot,
  dealt: Map<string, Own>,
  assets: Asset[],
  { aspect, t, ...rules }: { aspect: number; t: number } & Exchange,
): Shot {
  let next = shot
  const alone = shot.devices.length === 1
  for (const d of shot.devices)
    for (const slot of SLOTS) {
      const designed = d[slot]
      const own = designed?.assetId ? dealt.get(designed.assetId) : undefined
      if (!designed || !own) continue
      const size = shown(own)
      const suit = rules.exchange && shot.devices.length <= 2 && !d.screen2 && hardwareFor(own, size, d, alone, rules)
      if (suit) next = sharpened(swapDevice(next, d.id, suit, aspect), d.model, suit.model)
      if (suit && alone) next = takePlace(shot, next, d.id, aspect, t)
      const held = { ...d, ...suit }
      const window = !rules.isPicked(own.device) && windowFor(held.model, own.asset)
      if (window) next = setPath(next, `devices.${d.id}.finish`, window)
      const seat = placed(own, held, slot)
      const length = lengthOn(size, screenSize(held, slot === 'screen2' || isClosed(held)), seat.fit)
      next = plainBehind(next, d.id, own.asset, length)
      // Framing and timing of the sample go, and so does light that was turned up for it.
      next = showMedia(withinWhite(next, d.id, slot), d.id, slot, own.asset, undefined)
      const { sound, videoStart, videoLoopStart, videoSpeed, videoLoop } = own.screen
      const mine: Partial<ScreenSettings> = {
        scroll: designed.scroll,
        ...{ sound, videoStart, videoLoopStart, videoSpeed, videoLoop },
        ...seat,
      }
      next = { ...next, devices: next.devices.map((x) => (x.id === d.id ? { ...x, [slot]: { ...x[slot]!, ...mine } } : x)) }
      next = scrolled(next, d.id, slot, length)
      const before = assets.find((a) => a.id === designed.assetId)
      if (d === shot.devices[0] && slot === 'screen') next = fitLength(next, own.asset, before)
    }
  return next
}

/** A recording that fills several shots runs on across the cuts: another camera, not another take. */
function runOn(shots: Shot[], assets: Asset[]): Shot[] {
  const first = new Map<string, number>()
  return segments(shots).map(({ shot, start }) => {
    const wind = (screen: ScreenSettings): ScreenSettings => {
      const asset = assets.find((a) => a.id === screen.assetId)
      if (asset?.kind !== 'video') return screen
      const since = first.get(asset.id)
      if (since === undefined) first.set(asset.id, start)
      if (since === undefined || since === start) return screen
      const { videoStart, videoSpeed, videoLoopStart } = screen
      return {
        ...screen,
        videoStart: videoStart + (start - since) * videoSpeed,
        videoLoopStart: videoLoopStart ?? Math.max(0, videoStart),
      }
    }
    const devices = shot.devices.map((d) => ({
      ...d,
      screen: wind(d.screen),
      ...(d.screen2 && { screen2: wind(d.screen2) }),
    }))
    return { ...shot, devices }
  })
}

/**
 * The shots of a template with somebody's pictures in it, played again until every picture that suits it has its place.
 * A shot is judged at the moment `poster` that stands for the template, or halfway.
 */
function filled(base: Project, all: Own[], rules: Exchange, poster = 0): Shot[] {
  const places = placesOf(base.shots, rules.exchange)
  const assets = [...base.assets, ...all.map((o) => o.asset)]
  if (!all.length || !places.length) return base.shots.map(cloneShot)
  const aspect = base.canvas.width / base.canvas.height
  const own = suited(places, all)
  const out: Shot[] = []
  for (let left = own; left.length; ) {
    const batch = together(places, left)
    const dealt = deal(places, batch, own)
    const shownNow = new Set(dealt.values())
    const again = left !== own
    const fresh = (shot: Shot) =>
      shot.devices.some((d) => SLOTS.some((slot) => left.includes(dealt.get(d[slot]?.assetId ?? '')!)))
    // The last time round, only as much of the film as there is something new to show.
    const shots = again ? base.shots.filter(fresh) : base.shots
    const chosen = locate(base, poster)?.from
    const judged = (s: Shot) => (base.shots[chosen?.index ?? 0] === s ? chosen!.t : s.duration / 2)
    const lap = runOn(
      shots.map((s) => dress(cloneShot(s), dealt, assets, { aspect, t: judged(s), ...rules })),
      assets,
    )
    out.push(...lap.map((s) => (again ? { ...s, name: `Shot ${out.length + 1 + lap.indexOf(s)}` } : s)))
    left = left.filter((o) => !shownNow.has(o))
  }
  return out
}

/** Puts logos back where they were. One that was in every shot is in every shot again. */
function marked(shots: Shot[], marks: Mark[], from: number, assets: Asset[]): Shot[] {
  if (!marks.length) return shots
  const count = (m: Mark) => new Set(marks.filter((x) => x.layer.assetId === m.layer.assetId).map((x) => x.at)).size
  const once = marks.filter((m, i) => marks.findIndex((x) => x.layer.assetId === m.layer.assetId) === i)
  return shots.map((shot, i) => {
    // A template with a place for a logo knows better where one looks good.
    const place = (l: Shot['layers'][number]) =>
      l.type === 'image' && !isOwn(assets.find((a) => a.id === l.assetId)) ? { ...l, assetId: once[0].layer.assetId } : l
    if (shot.layers.some((l) => l.type === 'image')) return { ...shot, layers: shot.layers.map(place) }
    const here = marks.filter((m) =>
      count(m) >= from ? once.includes(m) : Math.round(m.at * (shots.length - 1)) === i,
    )
    if (!here.length) return shot
    // Through a copy, which gives them ids of their own.
    const { layers } = cloneShot({ ...shot, devices: [], tracks: {}, compositions: [], layers: here.map((m) => m.layer) })
    return { ...shot, layers: [...shot.layers, ...layers] }
  })
}

/** What the project a template is applied to does not tell by itself. */
export interface Known {
  /** Templates whose words are samples. Without them no words are taken for those of a person. */
  samples?: readonly Template[]
  /** Whether somebody chose a device by hand. It stays where the template has the same kind of device. */
  isPicked?(device: DeviceInstance): boolean
}

/**
 * Turns a template into a project. What people brought to `current` stays: every picture on their screens gets a place,
 * in as many shots as that takes and on the hardware it was made for or that they chose, their words go where the
 * template has some, and their logo and music come along. Their pictures never replace a backdrop or a logo, and those
 * never land on a device.
 */
export function applyTemplate(template: Template, current?: Project, { samples, isPicked = () => false }: Known = {}): Project {
  const base = named(template)
  const own = current ? ownScreens(current) : []
  const song = current?.soundtrack && current.assets.find((a) => a.id === current.soundtrack!.assetId)
  const soundtrack = (isOwn(song ?? undefined) && current?.soundtrack) || base.soundtrack || current?.soundtrack || null
  const known = [...base.assets, ...(current?.assets ?? []).filter((a) => !base.assets.some((b) => b.id === a.id))]
  const rules = { exchange: exchanges(template), isPicked }
  const laid = filled(base, own, rules, template.poster).map(roomForWords)
  const written = current && samples ? withWords(laid, ownWords(current, samples)) : laid
  const shots = marked(written, current ? ownMarks(current) : [], current?.shots.length ?? 0, known)
  const next = {
    ...base,
    id: current?.id ?? base.id,
    // After the work, never after the template: a hundred people have one called like that.
    name: projectName(current?.name ?? UNNAMED, own[0]?.asset.name),
    shots,
    soundtrack,
    assets: known,
  }
  return fitSamples({ ...next, assets: usedAssets(next) })
}

/** The moment that stands for a template, in a project that was made from it. */
export function posterOf(template: Template, project: Project): { shotId: string; time: number } {
  const base = named(template)
  const at = locate(base, template.poster ?? 0)?.from
  // Shots that were added for more pictures come after those of the template.
  const shot = project.shots[at?.index ?? 0] ?? project.shots[0]
  return { shotId: shot.id, time: Math.min(at?.t ?? 0, shot.duration) }
}

/**
 * Says what of a project's pictures a template would show: those on its screens as they are cut, on which hardware when
 * somebody chose that, and the logos. Two projects that say the same fill every template with the same pictures.
 */
export function ownPictures(project: Project, isPicked: Known['isPicked'] = () => false): string {
  const screens = ownScreens(project).map((o) => (isPicked(o.device) ? [o.screen, o.device.model] : o.screen))
  const marks = ownMarks(project)
  return screens.length || marks.length ? JSON.stringify([screens, marks, marks.length ? project.shots.length : 0]) : ''
}

/**
 * Only the look of a template, for the shots somebody has. Their pictures,
 * words, camera and length stay. Shots take turns when the template has fewer.
 */
export function applyTemplateLook(
  template: Template,
  current: Project,
  parts: readonly LookPart[] = SHARED_LOOK,
): Project {
  const base = named(template)
  const segs = segments(base.shots)
  const poster = locate(base, template.poster ?? 0)?.from
  const looks = segs.map(({ shot }) => ({
    shot,
    // What the gallery shows, or a moment when everything has arrived.
    time: shot === poster?.shot ? poster.t : template.kind === 'video' ? shot.duration / 2 : 0,
  }))
  const [from, aspect] = [base, current].map(({ canvas }) => canvas.width / canvas.height)
  // A picture shows the best the template has.
  const lead = Math.max(0, looks.findIndex((l) => l.shot === poster?.shot))
  const shots = current.shots.map((target, i) => {
    const { shot, time } = looks[current.shots.length === 1 ? lead : i % looks.length]
    return applyLook(shot, target, parts, { aspect, from, time })
  })
  if (shots.every((s, i) => s === current.shots[i])) return current
  const next = { ...current, shots, assets: [...current.assets, ...base.assets] }
  const kept = new Set(current.assets.map((a) => a.id))
  const used = usedAssets(next)
  const added = base.assets.filter((a) => !kept.has(a.id) && used.includes(a))
  return { ...next, assets: added.length ? [...current.assets, ...added] : current.assets }
}
