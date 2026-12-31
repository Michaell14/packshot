import { type Project, type Shot, deviceInfo, getPath, layerSpan, totalDuration, wayName } from '@packshot/core'
import { layerTitle } from './subject/edit'
import { trackName } from './timeline/names'

/** What a step did to the project, in a few words for people who listen: "backdrop colour", "transition at 3 cuts". */
export function describeStep(from: Project, to: Project): string {
  // A whole template brings shots of its own, and often another size with them.
  if (from.shots.every((a) => to.shots.every((b) => a.id !== b.id))) return 'whole scene'
  if (from.canvas !== to.canvas && !same(from.canvas, to.canvas)) return 'size of the picture'
  const list = listed(from.shots, to.shots, 'shot')
  if (list) return list
  // The words of an end card come and go in step with it.
  if (!same(from.loop, to.loop)) return 'end of the film'
  const changed = to.shots.flatMap((shot, i) => (shot === from.shots[i] ? [] : [[from.shots[i], shot] as const]))
  if (changed.length) {
    const what = changed.length > 1 ? describeShots(changed, from, to) : describeShot(...changed[0])
    return from.soundtrack?.assetId === to.soundtrack?.assetId ? what : `music and ${what}`
  }
  if (!same(from.soundtrack, to.soundtrack)) return 'music'
  if (!same(from.markers, to.markers)) return 'markers'
  if (from.name !== to.name) return 'project name'
  return 'project'
}

/** What belongs to a shot as a whole, by the first word of its path. */
const OF_SHOT: Record<string, string> = {
  duration: 'length of the shot',
  motion: 'camera move',
  transition: 'transition',
}

/** What makes the look of a shot. Taking one over is a single wish. */
const LOOK = ['background', 'lighting', 'set', 'effects']

/** What changed in several shots at once: "camera turn in 2 shots", "place of the cuts". */
function describeShots(changed: (readonly [Shot, Shot])[], from: Project, to: Project): string {
  const paths = changed.map((pair) => changes(...pair).filter((p) => !UNSPOKEN.test(p)))
  const parts = new Set(paths.flat().map((p) => p.split('.')[0]))
  const only = (...names: string[]) => [...parts].every((p) => names.includes(p))
  const shots = `${changed.length} shots`
  if (parts.has('transition') && only('transition', 'duration')) {
    const cuts = paths.filter((all) => all.some((p) => p.startsWith('transition'))).length
    return cuts > 1 ? `transition at ${cuts} cuts` : 'transition'
  }
  // Areas have times too, and keep up with a cut that goes elsewhere.
  if (parts.has('duration') && only('duration', 'motion')) {
    const moved = Math.abs(totalDuration(from) - totalDuration(to)) < 1e-3
    return !moved ? `length of ${shots}` : changed.length > 2 ? 'place of the cuts' : 'place of the cut'
  }
  if (parts.size > 1 && only(...LOOK)) return `look of ${shots}`
  const said = new Set(changed.map((pair) => describeShot(...pair)))
  return `${said.size > 1 ? 'several settings' : [...said][0]} in ${shots}`
}

function describeShot(from: Shot, to: Shot): string {
  if (from.motion.areas.length > 1 && !to.motion.areas.length && !Object.keys(to.tracks).length) return 'animation removed'
  const lists =
    listed(from.devices, to.devices, 'device') ??
    listed(from.layers, to.layers, 'layer') ??
    // The shot gets longer with them.
    listed(from.motion.areas, to.motion.areas, 'focus area')
  if (lists) return lists
  const paths = changes(from, to)
  // Words that turn white with the backdrop are part of that, and so is a shadow in a tone of it.
  const ground = paths.some((p) => /^(background|set\.color)/.test(p))
  const own = ground ? paths.filter((p) => !/^(layers\..+|lighting\.shadow)\.color/.test(p)) : paths
  const fields = own.filter((p) => !UNSPOKEN.test(p))
  if (!fields.length) {
    if (!paths.some((p) => p.startsWith('tracks'))) return 'name of the shot'
    const ofLayers = retracked(from, to).every((p) => p.startsWith('layers.'))
    return ofLayers && passages(from, to) ? 'how a layer comes and goes' : 'keyframes'
  }
  if (fields.join() === 'motion.areas') return 'focus areas'
  // The camera and the words go along.
  if (fields.includes('crops')) return 'how close the device is'
  const [part, ...others] = new Set(fields.map((p) => p.split('.')[0]))
  if (!others.length && part in OF_SHOT) return OF_SHOT[part]
  const names = fields.map((p) => trackName(to, p))
  const groups = [...new Map(names.map((n) => [n.group, spoken(n)])).values()]
  for (const [path, words] of CHOICES) {
    const at = fields.findIndex((p) => path.test(p))
    if (at >= 0 && (groups.length === 1 || fields[at].startsWith('devices.'))) return words.replace('@', spoken(names[at]))
  }
  if (names.length === 1) {
    const now = getPath(to, fields[0])
    if (typeof now === 'boolean') return switched(fields[0], now, groups[0], names[0].field)
    return `${groups[0]} ${names[0].field}`
  }
  if (groups.length < 3) return groups.join(' and ')
  return 'several settings'
}

/** Kept about a shot, and nothing that a person has set. */
const UNSPOKEN = /^(tracks|name|compositions|fitted|turned|elapsed)(\.|$)/

/** Choices that bring other settings along. The first of them that changed says it all. */
const CHOICES: [RegExp, string][] = [
  [/^devices\.[^.]+\.model$/, 'model of the @'],
  [/^devices\.[^.]+\.screen\.assetId$/, 'picture on the @'],
  [/^devices\.[^.]+\.screen2(\.assetId)?$/, 'picture on the cover of the @'],
  [/^set\.id$/, 'set'],
  [/^lighting\.rig$/, 'light rig'],
  [/^lighting\.gobo\.pattern$/, 'pattern in the light'],
  [/^background\.type$/, 'kind of backdrop'],
  [/^background\.animated\.preset$/, 'pattern of the backdrop'],
  // Setting it by hand is a choice of its own.
  [/^focus\.distance$/, 'focus distance'],
  [/^focus\.target$/, 'what the focus is on'],
]

/** "key light off", "iPhone hidden", "iPhone sound on". */
function switched(path: string, on: boolean, group: string, field: string): string {
  if (path.endsWith('.visible')) return `${group} ${on ? 'shown' : 'hidden'}`
  return `${path.endsWith('.enabled') ? field : `${group} ${field}`} ${on ? 'on' : 'off'}`
}

/** The parts of a shot are common words. Devices and layers keep their names as they are written. */
const spoken = ({ group, groupName }: { group: string; groupName: string }) =>
  group.includes('.') ? groupName : groupName.toLowerCase()

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function listed(from: { id: string }[], to: { id: string }[], what: string): string | null {
  const [before, after] = [from, to].map((list) => list.map((x) => x.id).join())
  if (before === after) return null
  if (from.length === to.length) return [...from].every((x) => to.some((y) => y.id === x.id)) ? `order of the ${what}s` : what
  const [more, less] = [to.length - from.length, from.length - to.length]
  return more > 0 ? `${what}${more > 1 ? 's' : ''} added` : `${what}${less > 1 ? 's' : ''} removed`
}

const isBag = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Dotted paths of everything that differs. Devices and layers go by their ids, as keyframes do. */
function changes(from: unknown, to: unknown, path = ''): string[] {
  if (from === to || same(from, to)) return []
  const at = (key: string) => (path ? `${path}.${key}` : key)
  if (path === 'devices' || path === 'layers')
    return (to as { id: string }[]).flatMap((x, i) => changes((from as unknown[])[i], x, at(x.id)))
  if (!isBag(from) || !isBag(to) || path === 'tracks') return [path]
  return [...new Set([...Object.keys(from), ...Object.keys(to)])].flatMap((key) => changes(from[key], to[key], at(key)))
}

/* ----------------------------------------------------------------- actions */

const PLACES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
const place = (i: number) => PLACES[i] ?? `number ${i + 1}`
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

/** Where somebody is in the project, so that of two things that changed places the right one is named. */
interface Here {
  shotId: string
  layerId?: string | null
}

/**
 * What a person has just added, removed, moved or hidden: "Shot 2 added". Null for everything else. What comes along
 * with it, such as the keyframes for a new area, goes without saying.
 */
export function describeAction(from: Project, to: Project, { shotId, layerId }: Here): string | null {
  const shots = inList(from.shots, to.shots, 'shot', (s) => s.name, shotId)
  if (shots) return shots
  const [was, is] = [from, to].map((p) => p.soundtrack?.assetId)
  // A template can bring music as well, and is more than that.
  if (was !== is && from.shots === to.shots) return `Music ${!was ? 'added' : is ? 'changed' : 'removed'}`
  const [before, after] = [from, to].map((p) => p.shots.find((s) => s.id === shotId))
  if (!before || !after || before === after) return null
  const nameOf = (d: Shot['devices'][number]) => deviceInfo(d.model).name
  const device = inList(before.devices, after.devices, 'device', nameOf)
  // It is about the devices, so how many there are now matters more than which shot this is.
  if (device) return after.devices.length ? `${device}, ${count(after.devices.length, 'device')}` : device
  const upwards = [before, after].map(({ layers }) => [...layers].reverse())
  const layer = inList(upwards[0], upwards[1], 'layer', layerTitle, layerId)
  if (layer) return layer
  const eye = seen(before.devices, after.devices, nameOf) ?? seen(before.layers, after.layers, layerTitle)
  if (eye) return eye
  const areas = [before, after].map(({ motion }) => motion.areas.map((a, i) => ({ id: a.id, name: `Area ${i + 1}` })))
  return inList(areas[0], areas[1], 'area', (a) => a.name) ?? passages(before, after)
}

/** Settings that have other keyframes than before. */
const retracked = (from: Shot, to: Shot) =>
  Object.keys({ ...from.tracks, ...to.tracks }).filter((p) => from.tracks[p] !== to.tracks[p])

/** How layers come and go now, where that changed: "Headline comes: Fade and rise". */
function passages(from: Shot, to: Shot): string | null {
  if (from.tracks === to.tracks) return null
  const paths = retracked(from, to)
  const said = to.layers.flatMap((layer) => {
    if (!paths.some((p) => p.startsWith(`layers.${layer.id}.`))) return []
    const [was, is] = [from, to].map((s) => layerSpan(s, layer.id))
    const always = [is.enter === 'cut' && !is.from, is.leave === 'cut' && is.to === to.duration]
    const comes = always[0] ? 'is there from the start' : `comes: ${wayName(is.enter, false)}`
    const goes = always[1] ? 'stays until the end' : `goes: ${wayName(is.leave, true)}`
    const returns = !was.away && is.away && 'goes and comes back'
    const news = [was.enter !== is.enter && comes, was.leave !== is.leave && goes, returns].filter(Boolean)
    return news.map((does) => `${layerTitle(layer)} ${does}`)
  })
  return said.join('. ') || null
}

/** What happened to a list. Null when it still has the same things in the same order. */
function inList<T extends { id: string }>(from: T[], to: T[], what: string, nameOf: (x: T) => string, current?: string | null) {
  const missing = (list: T[], other: T[]) => list.filter((x) => !other.some((y) => y.id === x.id))
  const [came, went] = [missing(to, from), missing(from, to)]
  if (came.length && went.length) return null
  if (came.length > 1) return `${count(came.length, what)} added`
  if (went.length > 1) return `${count(went.length, what)} deleted`
  if (came.length) return `${nameOf(came[0])} ${COPIED.has(what) && isCopy(from, came[0]) ? 'duplicated' : 'added'}`
  if (went.length) return `${nameOf(went[0])} deleted`
  const moved = (id: string) => from.findIndex((x) => x.id === id) !== to.findIndex((x) => x.id === id)
  const one = current && moved(current) ? current : to.find((x) => moved(x.id))?.id
  if (!one) return null
  // By the name it had. Shots nobody named are called by their place, and that has just changed.
  return `${nameOf(from.find((x) => x.id === one)!)} is now ${place(to.findIndex((x) => x.id === one))}`
}

/** What disappeared from the picture or came back, one of several. */
function seen<T extends { visible: boolean }>(from: T[], to: T[], nameOf: (x: T) => string) {
  const [one, ...others] = to.filter((x, i) => x.visible !== from[i].visible)
  return one && !others.length ? `${nameOf(one)} ${one.visible ? 'shown' : 'hidden'}` : null
}

/** Whether something was there before under another id. Copies are set down beside what they were made from. */
function isCopy(all: { id: string }[], one: { id: string }): boolean {
  const look = (x: object) => JSON.stringify({ ...x, id: '', position: '', name: '', x: '', y: '', grounded: '' })
  return all.some((x) => look(x) === look(one))
}
const COPIED = new Set(['device', 'layer'])
