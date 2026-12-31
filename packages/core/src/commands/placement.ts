import { deviceInfo } from '../catalog'
import { type Area, SLIGHT, isSeen, layerArea, layersOnDevices, moves, onDevices, pageCut, seenDevices, shared } from '../coverage'
import { HAIR, cropIn, cropOf, shapeOf } from '../formats'
import { zoomToKeep } from '../inside'
import { type TextPlace, placePicture } from '../room'
import type { ImageLayer, Layer, Project, Shot, TextLayer } from '../schema'
import type { TimedWords } from '../word-times'
import { placeWords } from './covered'
import { layerLabel } from './find'
import { joined } from './help'
import { show } from './patch'

/** Where layers lie, in words, for callers who set numbers and do not see the picture. */

/** What the visible layers of a shot cover, for whatever joins them. */
export const takenIn = (project: Project, shot: Shot, aspect: number) =>
  shot.layers
    .filter((l) => l.visible)
    .map((l) => layerArea(l, aspect, l.type === 'image' ? pictureShape(project, l.assetId) : 1))

export function pictureShape(project: Project, id: string | null) {
  const asset = project.assets.find((a) => a.id === id)
  return asset?.width && asset.height ? asset.width / asset.height : 1
}

const near = (v: number) => show(Number(v.toFixed(2)))
const spread = ({ x0, y0, x1, y1 }: Area) => `${near(x0)} to ${near(x1)} across, ${near(y0)} to ${near(y1)} down`

/** Words behind a device are there to be cut into. Beyond this much nobody can read them. */
const HIDDEN = 0.6

/** What is in the way of a layer, by kind: the edge of the picture, a device, another layer. */
function clashes(project: Project, shot: Shot, layer: TextLayer | ImageLayer): Record<string, string> {
  const aspect = project.canvas.width / project.canvas.height
  const areaOf = (l: Layer) => layerArea(l, aspect, l.type === 'image' ? pictureShape(project, l.assetId) : 1)
  const area = areaOf(layer)
  const found: Record<string, string> = {}
  if (area.x0 < -0.02 || area.x1 > 1.02 || area.y0 < -0.02 || area.y1 > 1.02) found.edge = 'past the edge of the picture'
  const met = onDevices(shot, aspect, area)
  const behind = layer.depth === 'behind'
  if (met && met.share > (behind ? HIDDEN : SLIGHT)) {
    const how = behind ? `${Math.round(met.share * 100)} percent behind the device` : 'on the device'
    found.device = `${how} (${spread(met.devices)}${met.t ? `, at ${show(met.t)} s` : ''})`
  }
  const other = shot.layers.find((l) => {
    if (l.id === layer.id || l.type === 'glass' || !l.visible || l.depth !== layer.depth) return false
    const { x0, y0, x1, y1 } = areaOf(l)
    return Math.min(x1, area.x1) - Math.max(x0, area.x0) > 0.01 && Math.min(y1, area.y1) - Math.max(y0, area.y0) > 0.01
  })
  if (other) found.layer = `on layer ${layerLabel(other)}`
  return found
}

/**
 * What somebody who places a layer by numbers cannot see: that it lies on something, and where there is room. What was
 * so with the layer `before` is meant to be.
 */
export function placeNote(project: Project, shot: Shot, layer: Layer, before?: { shot: Shot; layer: Layer }): string {
  if (layer.type === 'glass' || !layer.visible) return ''
  const known = before && before.layer.type !== 'glass' ? clashes(project, before.shot, before.layer) : {}
  const news = Object.entries(clashes(project, shot, layer)).flatMap(([kind, text]) => (kind in known ? [] : [text]))
  if (!news.length) return ''
  const aspect = project.canvas.width / project.canvas.height
  const picture = layer.type === 'image' ? pictureShape(project, layer.assetId) : 1
  const what = layer.type === 'text' ? 'The words take' : 'The picture takes'
  const others = { ...shot, layers: shot.layers.filter((l) => l.id !== layer.id) }
  return ` ${what} up about ${spread(layerArea(layer, aspect, picture))}. That is ${joined(news)}. ${freePlace(project, others, layer, aspect, picture)}`
}

/** The place the layer would have got without x and y, when that is really free. */
function freePlace(project: Project, others: Shot, layer: TextLayer | ImageLayer, aspect: number, picture: number): string {
  const taken = takenIn(project, others, aspect)
  const words = (size: number) => {
    const place = placeWords(others, aspect, size, taken)
    return place.clear ? place : placeWords(others, aspect, size, taken, true)
  }
  const { shot, clear: _, from, to, back, ...place }: Partial<TextPlace> & Pick<TextPlace, 'shot'> =
    layer.type === 'text'
      ? words(layer.size)
      : { shot: others, clear: true, ...placePicture(others, aspect, { w: (layer.size * picture) / aspect, h: layer.size }, taken) }
  const area = layerArea({ ...layer, ...place }, aspect, picture)
  if (onDevices(shot, aspect, area) || taken.some((o) => shared(o, area))) return 'No part of the picture is free.'
  const at = Object.entries(place).map(([key, value]) => `${key} ${typeof value === 'number' ? near(value) : value}`)
  const time = [from && ` from ${near(from)} s on`, to && ` until ${near(to)} s`, back && ` and again from ${near(back)} s on`].filter(Boolean).join('')
  if (shot === others) return `Free${time}: ${at.join(', ')}.`
  if (shot.tracks !== others.tracks) return `Without x and y the camera steps back to make room${time}.`
  const { zoom, panX, panY, panZ } = shot.camera
  return `There is room once the camera steps back: set_camera zoom ${zoom}, panX ${panX}, panY ${panY}, panZ ${panZ}, then ${at.join(', ')}.`
}

/** Names the shots that got a copy, and what is in its way there. */
export function copyNote(project: Project, ids: string[], layer: Layer): string {
  if (!ids.length) return ''
  const shots = ids.map((id) => project.shots.find((s) => s.id === id)!)
  const met = shots.flatMap((s) => {
    const found = layer.type === 'glass' ? [] : Object.values(clashes(project, s, layer))
    return found.length ? [` In "${s.name}" it is ${joined(found)}.`] : []
  })
  return ` Copied it to ${joined(shots.map((s) => `"${s.name}"`))}.${met.join('')}`
}

/** Says which words come later or go sooner because of a move, and how to have them all the time. */
export function timedNote({ shot, timed }: TimedWords): string {
  if (!timed.length) return ''
  const ends = timed.map(({ id, from, to, back }) => {
    const name = layerLabel(shot.layers.find((l) => l.id === id)!)
    if (from !== undefined) return `${name} comes at ${near(from)} s`
    return `${name} goes at ${near(to!)} s${back === undefined ? '' : ` and is back at ${near(back)} s`}`
  })
  const paths = timed.map(({ id }) => `"layers.${id}"`).join(', ')
  return ` ${joined(ends)}, while the device leaves room for ${timed.length > 1 ? 'them' : 'it'}. clear_animation with paths [${paths}] keeps ${timed.length > 1 ? 'them' : 'it'} all the time.`
}

/**
 * Says so when a camera or device that moved brought the device under words or pictures it was off before, at any
 * moment of the shot.
 */
export function crossingNote(project: Project, before: Shot, after: Shot): string {
  const aspect = project.canvas.width / project.canvas.height
  const met = after.layers.flatMap((layer) => {
    if (layer.type === 'glass' || !layer.visible || layer.depth === 'behind') return []
    const area = layerArea(layer, aspect, layer.type === 'image' ? pictureShape(project, layer.assetId) : 1)
    const now = onDevices(after, aspect, area, isSeen(after, layer.id))
    if (!now || now.share <= SLIGHT || (onDevices(before, aspect, area)?.share ?? 0) > SLIGHT) return []
    return [{ layer, ...now }]
  })
  if (!met.length) return ''
  const [{ layer, devices, t }] = met
  const others = { ...after, layers: after.layers.filter((l) => l !== layer) }
  const picture = layer.type === 'image' ? pictureShape(project, layer.assetId) : 1
  const names = joined(met.map((m) => layerLabel(m.layer)))
  return ` The device is under ${names} now (${spread(devices)}${t ? `, at ${show(t)} s` : ''}). ${freePlace(project, others, layer, aspect, picture)}`
}

/** A device counts as whole in the picture, and as cut off, with this much of it inside: its outline is a guess. */
const WHOLE = 0.98
const CUT = 0.93

/**
 * Says so when a device that was wholly in the picture is cut off by its edge now, and how far back the camera would
 * have to go. With `most` only when at least that much of it is gone, for a camera that somebody took closer.
 */
export function leavingNote(project: Project, before: Shot, after: Shot, most = 1 - CUT): string {
  const aspect = project.canvas.width / project.canvas.height
  const times = moves(after) ? [0, 0.25, 0.5, 0.75, 1].map((k) => k * after.duration) : [0]
  const lost = times.flatMap((t) => {
    const was = seenDevices(before, aspect, Math.min(t, before.duration))
    return seenDevices(after, aspect, t)
      .filter(({ device, share }) => 1 - share > most && (was.find((o) => o.device.id === device.id)?.share ?? 0) >= WHOLE)
      .map((d) => ({ ...d, t }))
  })
  if (!lost.length) return ''
  const { device, share, t } = lost.reduce((a, b) => (b.share < a.share ? b : a))
  const name = deviceInfo(device.model).name
  const how = share < 0.02 ? 'out of the picture' : `cut off by the edge of the picture, with about ${Math.round((1 - share) * 100)} percent of it outside`
  const zoom = after.tracks['camera.zoom'] ? 1 : zoomToKeep({ shot: before, aspect }, { shot: after, aspect }, times, 0.4)
  const fix = zoom < 1 && zoom > 0.4 ? ` set_camera zoom ${near(after.camera.zoom * zoom)} shows all of it.` : ''
  return ` ${name} is ${how} now${t ? `, at ${show(t)} s` : ''}.${fix}`
}

/** What lies on a device in one shape of the project, and was off it in another. */
function crowded(before: Project, after: Project, ids: readonly string[]) {
  const met = (project: Project, shot?: Shot) =>
    shot ? layersOnDevices(shot, shapeOf(project.canvas), (l) => (l.type === 'image' ? pictureShape(project, l.assetId) : 1)) : []
  return ids.flatMap((id) => {
    const [was, shot] = [before, after].map((p) => p.shots.find((s) => s.id === id))
    const old = met(before, was).map((l) => l.id)
    const layers = met(after, shot).filter((l) => !old.includes(l.id))
    return shot && layers.length ? [{ shot, layers }] : []
  })
}

/** Says which part of a page a format leaves out that was in the picture before, and where a wish for that had no room. */
function cropNote(before: Project, after: Project, ids: readonly string[], open: boolean): string {
  const [was, is] = [before, after].map(({ canvas }) => shapeOf(canvas))
  const found = after.shots.filter((s) => ids.includes(s.id)).map((shot) => {
    const cut = cropOf(shot, is) && pageCut(shot, is)
    const old = before.shots.find((s) => s.id === shot.id)
    const had = old && pageCut(old, was)
    const sides = (['left', 'right', 'top', 'bottom'] as const).filter((k) => cut && cut[k] > (had?.[k] ?? 0) + HAIR)
    return { shot, cut, sides, tight: cropIn(shot, is) === 'closer' && cropOf(shot, is) === 'whole' }
  })
  const where = (shot: Shot) => (after.shots.length > 1 ? ` in "${shot.name}"` : '')
  const outside = found.flatMap(({ shot, cut, sides }) =>
    sides.length ? [`the ${joined(sides.map((k) => `${k} ${Math.round(cut![k] * 100)} percent`))} of the page${where(shot)}`] : [],
  )
  const tight = found.filter((f) => f.tight)
  const said = [
    outside.length && `In this format the device is so close that ${joined(outside)} ${outside.length > 1 ? 'are' : 'is'} outside the picture. ${open ? 'relayout "whole"' : `ratio "${is < 0.7 ? '9:16' : '4:5'} whole"`} shows all of it.`,
    tight.length && `There is no room to come closer${where(tight[0].shot)}, so all of the page is in the picture.`,
  ]
  return said.map((s) => (s ? ` ${s}` : '')).join('')
}

export const NO_CROP =
  'There is no choice between "closer" and "whole" here. It is there for shots with one wide device and no auto_motion move, in frames of 4:5 and taller that were laid out from another format.'

/**
 * What another shape of the picture does that nobody asked for: a part of the page is outside, or a device is under words
 * or pictures that they were clear of. For the format the project is in now it also says where there is room. `asked` is
 * for a wish how close the device stands.
 */
export function formatNote(
  before: Project,
  after: Project,
  { shots = after.shots.map((s) => s.id), open = false, asked = false } = {},
): string {
  const none = asked && !after.shots.some((s) => shots.includes(s.id) && cropOf(s, shapeOf(after.canvas)))
  const crop = none ? ` ${NO_CROP}` : cropNote(before, after, shots, open)
  const met = crowded(before, after, shots)
  if (!met.length) return crop
  const names = met.map(({ shot, layers }) => `${joined(layers.map(layerLabel))}${after.shots.length > 1 ? ` in "${shot.name}"` : ''}`)
  const said = `${crop} The device is under ${joined(names)} in this format.`
  const [{ shot, layers: [layer] }] = met
  if (!open || layer.type === 'glass')
    return `${said} Go to it with set_canvas and move the words or the camera there. The other formats stay as they are.`
  const aspect = shapeOf(after.canvas)
  const others = { ...shot, layers: shot.layers.filter((l) => l !== layer) }
  return `${said} ${freePlace(after, others, layer, aspect, layer.type === 'image' ? pictureShape(after, layer.assetId) : 1)}`
}
