import { DEVICES, deviceInfo } from '../catalog'
import type { DeviceInfo } from '../devices/types'
import { SONG_PRESETS } from '../presets/songs'
import type { Asset, DeviceInstance, Layer, Project, Shot } from '../schema'
import { entry } from './forgive'
import { suggest, words } from './help'
import { CommandError } from './types'

/** Lookups that accept what a person would say: an id, a name or a position. */

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function findShot(project: Project, ref: string | undefined, current: string | undefined): Shot {
  const { shots } = project
  if (!shots.length) throw new CommandError('The project has no shots. Use add_shot first.')
  if (ref === undefined) return shots.find((s) => s.id === current) ?? shots[0]
  const hit = shots.find((s) => s.id === ref) ?? shots.find((s) => same(s.name, ref)) ?? shots[Number(ref) - 1]
  if (hit) return hit
  throw new CommandError(
    `There is no shot "${ref}". Shots: ${shots.map((s, i) => `${i + 1} "${s.name}" (${s.id})`).join(', ')}.`,
  )
}

export function findDevice(shot: Shot, ref: string | undefined): DeviceInstance {
  const { devices } = shot
  if (!devices.length) throw new CommandError(`Shot "${shot.name}" has no devices. Use add_device first.`)
  if (ref === undefined) return devices[0]
  const hit =
    devices.find((d) => d.id === ref) ??
    devices.find((d) => d.model === ref || same(deviceInfo(d.model).name, ref)) ??
    devices[Number(ref) - 1]
  if (hit) return hit
  throw new CommandError(
    `There is no device "${ref}" in shot "${shot.name}". Devices: ${devices
      .map((d, i) => `${i + 1} ${deviceInfo(d.model).name} (${d.id})`)
      .join(', ')}.`,
  )
}

export interface Recording {
  shot: Shot
  device: DeviceInstance
  asset: Asset
}

/** The recordings that the main screens of a shot show. */
export const recordingsIn = ({ assets }: Project, shot: Shot): Recording[] =>
  shot.devices.flatMap((device) => {
    const asset = assets.find((a) => a.id === device.screen.assetId)
    return device.visible && asset?.kind === 'video' && asset.width && asset.height ? [{ shot, device, asset }] : []
  })

/** The recording on a device, or on the first one that shows any. */
export function findRecording(project: Project, shot: Shot, ref: string | undefined): Recording {
  const wanted = ref === undefined ? undefined : findDevice(shot, ref)
  const hit = recordingsIn(project, shot).find(({ device }) => !wanted || device === wanted)
  if (hit) return hit
  throw new CommandError(
    `No screen in "${shot.name}" shows a recording${ref === undefined ? '' : ' there'}, so there are no moments to find. Put one on with set_media, or say with areas what the camera should visit.`,
  )
}

export const layerLabel = (l: Layer) => l.name || (l.type === 'text' ? `"${l.text.replace(/\s+/g, ' ').slice(0, 32)}"` : l.type)

const oneLine = (s: string) => s.replace(/\s+/g, ' ')

/** The one layer whose name or words begin like this. Two of them could both be meant. */
function startingWith(layers: Layer[], ref: string): Layer | undefined {
  const start = oneLine(ref).trim().toLowerCase()
  const hits = layers.filter((l) => [l.name, l.type === 'text' ? l.text : ''].some((s) => oneLine(s).toLowerCase().startsWith(start)))
  return start && hits.length === 1 ? hits[0] : undefined
}

export function findLayer(shot: Shot, ref: string): Layer {
  const hit =
    shot.layers.find((l) => l.id === ref) ??
    shot.layers.find((l) => same(l.name, ref) || (l.type === 'text' && same(oneLine(l.text), oneLine(ref)))) ??
    shot.layers[Number(ref) - 1] ??
    startingWith(shot.layers, ref)
  if (hit) return hit
  if (!shot.layers.length) throw new CommandError(`Shot "${shot.name}" has no layers. Use add_text or add_glass first.`)
  throw new CommandError(
    `There is no layer "${ref}" in shot "${shot.name}". Layers: ${shot.layers
      .map((l, i) => `${i + 1} ${layerLabel(l)} (${l.id})`)
      .join(', ')}.`,
  )
}

export function findAsset(project: Project, ref: string, kinds: readonly Asset['kind'][]): Asset {
  const usable = project.assets.filter((a) => kinds.includes(a.kind))
  const hit = usable.find((a) => a.id === ref) ?? usable.find((a) => same(a.name, ref))
  if (hit) return hit
  const wrong = project.assets.find((a) => a.id === ref || same(a.name, ref))
  if (wrong) throw new CommandError(`"${wrong.name}" is ${wrong.kind}, this needs ${kinds.join(' or ')}.`)
  const known = usable.length
    ? `Assets: ${usable.map((a) => `${a.id} "${a.name}"`).join(', ')}.`
    : `The project holds no ${kinds.join(' or ')} yet.`
  const songs = kinds.includes('audio') ? ` Songs that come with Packshot: ${SONG_PRESETS.map((s) => s.name).join(', ')}.` : ''
  throw new CommandError(`"${ref}" is not in this project. ${known} Pass a file path or an https URL to add one.${songs}`)
}

/** Other words people use for the same hardware. */
const SYNONYMS: Record<string, string> = {
  mbp: 'macbook pro',
  mba: 'macbook air',
  notebook: 'laptop',
  mobile: 'phone',
  smartphone: 'phone',
  monitor: 'display',
  desktop: 'display',
  fold: 'foldable',
  samsung: 'galaxy',
  google: 'pixel',
  android: 'pixel',
  windows: 'ultrabook',
  inches: '',
  inch: '',
  in: '',
}

const phrase = (s: string) => words(s).flatMap((w) => words(entry(SYNONYMS, w) ?? w))

/**
 * Finds a device model from loose wording such as "macbook pro 14" or
 * "phone". Every word has to match, then the tightest and newest one wins.
 */
export function findModel(query: string): DeviceInfo {
  const exact = DEVICES.find((d) => d.id === query || same(d.name, query))
  if (exact) return exact
  const wanted = phrase(query)
  const ranked = DEVICES.map((info) => {
    const own = new Set([...words(info.id), ...words(info.name)])
    const all = new Set([...own, info.family, ...info.family.split(' ')])
    const hit = wanted.length > 0 && wanted.every((w) => all.has(w))
    return { info, hit, extra: own.size - wanted.filter((w) => own.has(w)).length }
  }).filter((m) => m.hit)
  // The catalogue lists flagships first, which is what a bare brand or family should mean.
  if (wanted.length > 1) ranked.sort((a, b) => a.extra - b.extra || (b.info.year ?? 0) - (a.info.year ?? 0))
  if (ranked.length) return ranked[0].info
  throw new CommandError(
    `There is no device model "${query}". ${suggest(
      query,
      DEVICES.map((d) => d.id),
    )} list_devices shows them all with their finishes.`,
  )
}

export function findFinish(info: DeviceInfo, query: string): string {
  const wanted = words(query)
  const key = wanted.join(' ')
  const hit =
    info.finishes.find((f) => f.id === query || words(f.name).join(' ') === key || words(f.id).join(' ') === key) ??
    info.finishes.find((f) => wanted.length > 0 && wanted.every((w) => words(f.name).includes(w)))
  if (hit) return hit.id
  throw new CommandError(
    `${info.name} does not come in "${query}". Finishes: ${info.finishes.map((f) => f.id).join(', ')}.`,
  )
}

export const replaceShot = (project: Project, shot: Shot): Project => {
  const i = project.shots.findIndex((s) => s.id === shot.id)
  return project.shots[i] === shot ? project : { ...project, shots: project.shots.with(i, shot) }
}

export const replaceDevice = (shot: Shot, device: DeviceInstance): Shot => ({
  ...shot,
  devices: shot.devices.map((d) => (d.id === device.id ? device : d)),
})
