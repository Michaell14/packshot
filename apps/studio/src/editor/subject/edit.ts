import {
  type Asset,
  type DeviceInstance,
  type Hardware,
  type Layer,
  type Project,
  type Shot,
  LOW,
  addBeside,
  cardLeaves,
  createDevice,
  createId,
  deviceInfo,
  exchangeDevice,
  fitLength,
  fitSamples,
  Layer as LayerSchema,
  legible,
  legibleOver,
  ScreenSettings,
  pictureShadow,
  placePicture,
  placeText,
  reseated,
  showMedia,
  whileRoom,
} from '@packshot/core'
import { ADD_MEDIA } from '@/lib/media'
import { notify } from '@/lib/notices'
import { getEngine } from '@/store/engine'
import { currentDevice, currentLayer, currentShot, localTime, useEditor } from '@/store/store'
import { removeRow } from '../keep-place'
import { offerUndo } from '../offer-undo'
import { copyLive } from '../shots/small'
import { areaOf, tellCovered, tellTimes } from './words'

/** Changes to what is in the shot, shared by the panel, the shortcuts and the menus. */

export type ScreenSlotName = 'screen' | 'screen2'

/** Adds an asset to the project unless it is already there. */
export function addAsset(p: Project, asset: Asset) {
  if (!p.assets.some((a) => a.id === asset.id)) p.assets.push(asset)
}

/** Rewrites the shot a device is in, wherever that is by now. */
function rewriteShot(deviceId: string, change: (shot: Shot) => Shot, asset: Asset | null) {
  const { project, commit } = useEditor.getState()
  const at = project.shots.findIndex((s) => s.devices.some((d) => d.id === deviceId))
  if (at < 0) return
  const next = change(project.shots[at])
  commit(
    (p) => {
      if (asset) addAsset(p, asset)
      p.shots[at] = next
    },
    { merge: ADD_MEDIA },
  )
}

/** Puts media on a screen or clears it. Framing carries over to a new version of the same picture only. */
export function showOnScreen(deviceId: string, slot: ScreenSlotName, asset: Asset | null) {
  const { assets } = useEditor.getState().project
  const show = (shot: Shot): Shot => {
    const now = shot.devices.find((d) => d.id === deviceId)![slot]
    if (asset) {
      const before = assets.find((a) => a.id === now?.assetId)
      return fitLength(showMedia(shot, deviceId, slot, asset, before), asset, before)
    }
    const { fit, background, brightness, reflection, glow } = now ?? {}
    // A cover display without media of its own mirrors the main screen again.
    const empty = slot === 'screen2' ? undefined : ScreenSettings.parse({ fit, background, brightness, reflection, glow })
    const own = `devices.${deviceId}.${slot}.`
    const tied = slot === 'screen2' ? [''] : ['zoom', 'offsetX', 'offsetY', 'crop']
    return {
      ...shot,
      devices: shot.devices.map((d) => (d.id === deviceId ? { ...d, [slot]: empty } : d)),
      tracks: Object.fromEntries(
        Object.entries(shot.tracks).filter(([path]) => !tied.some((f) => path.startsWith(own + f))),
      ),
    }
  }
  rewriteShot(deviceId, show, asset)
}

/* ---------------------------------------------------------------- devices */

/** The last device of a shot, once it was deleted. The next one takes its place, with its media. */
const gone = new Map<string, DeviceInstance>()

/** The latest picture or recording of the person's own that is not laid over the shot. */
function ownMedia({ layers }: Shot): Asset | undefined {
  const laid = layers.map((l) => l.type === 'image' && l.assetId)
  const { assets } = useEditor.getState().project
  return assets.findLast((a) => !a.src && (a.kind === 'image' || a.kind === 'video') && !laid.includes(a.id))
}

/** Stands another device beside the others, with the camera where it shows all of them. */
export function addDevice(model: string) {
  const { project } = useEditor.getState()
  const shot = currentShot(useEditor.getState())
  const alone = !shot.devices.length
  const last = alone && gone.get(shot.id)
  if (last) {
    const id = createId('dev')
    pick({ id, model })
    const back = { ...shot, devices: [{ ...last, id }] }
    exchangeFor(id, { model }, { ...project, shots: project.shots.map((s) => (s === shot ? back : s)) })
    useEditor.getState().select({ deviceId: id, layerId: null })
    return
  }
  const media = alone ? ownMedia(shot) : undefined
  const device = createDevice({ model, grounded: true, ...(media && { screen: { assetId: media.id } }) })
  pick(device)
  replaceShot((s, aspect) => addBeside(s, device, aspect))
  useEditor.getState().select({ deviceId: device.id, layerId: null })
}

/** Rewrites a shot as a whole, the one on screen unless another is given. */
function replaceShot(change: (shot: Shot, aspect: number) => Shot, asset?: Asset, shotId?: string) {
  const state = useEditor.getState()
  const { width, height } = state.project.canvas
  const shot = state.project.shots.find((s) => s.id === shotId) ?? currentShot(state)
  const next = change(shot, width / height)
  state.commit(
    (p) => {
      if (asset) addAsset(p, asset)
      p.shots[p.shots.findIndex((s) => s.id === next.id)] = next
    },
    asset && { merge: ADD_MEDIA },
  )
}

/** Copies the animation of one device or layer to its duplicate. */
function copyTracks(shot: Shot, from: string, to: string) {
  // Inside a recipe the keys are drafts, which cannot be cloned but may be shared.
  for (const path of Object.keys(shot.tracks))
    if (path.startsWith(from)) shot.tracks[to + path.slice(from.length)] = shot.tracks[path].map((k) => ({ ...k }))
}

export function duplicateDevice(source: DeviceInstance) {
  const id = createId('dev')
  replaceShot((shot, aspect) => {
    const beside = addBeside(shot, { ...structuredClone(source), id }, aspect, true)
    const copy = beside.devices.at(-1)!
    // A copy that floats or stands on something does so as high as its model.
    copy.position[1] = source.position[1]
    const at = shot.devices.findIndex((d) => d.id === source.id)
    const next = { ...beside, devices: shot.devices.toSpliced(at + 1, 0, copy), tracks: { ...beside.tracks } }
    copyTracks(next, `devices.${source.id}.`, `devices.${id}.`)
    // It travels the same way, from where it stands.
    for (const axis of [0, 2]) {
      const keys = next.tracks[`devices.${id}.position.${axis}`]
      const by = copy.position[axis] - source.position[axis]
      if (keys) next.tracks[`devices.${id}.position.${axis}`] = keys.map((k) => ({ ...k, v: (k.v as number) + by }))
    }
    return next
  })
  useEditor.getState().select({ deviceId: id, layerId: null })
}

export function deleteDevice(id: string) {
  const { id: shotId, devices } = currentShot(useEditor.getState())
  if (devices.length === 1 && devices[0].id === id) gone.set(shotId, devices[0])
  useEditor.getState().shot((s) => {
    s.devices = s.devices.filter((d) => d.id !== id)
    s.motion.areas = s.motion.areas.filter((a) => a.deviceId !== id)
    if (s.focus.deviceId === id) {
      s.focus.deviceId = null
      s.focus.target = 'auto'
    }
    for (const path of Object.keys(s.tracks)) if (path.startsWith(`devices.${id}.`)) delete s.tracks[path]
  })
}

/** Devices whose model was picked by hand, with that model. Media that comes later leaves those alone. */
const picked = new Map<string, string>()
export const isPicked = ({ id, model }: DeviceInstance) => picked.get(id) === model
export const pick = ({ id, model }: Pick<DeviceInstance, 'id' | 'model'>) => void picked.set(id, model)

/** Changes the hardware. Media, placement and animation stay, pose and camera follow where the old ones make no sense. */
export function changeModel(id: string, model: string, orientation?: DeviceInstance['orientation']) {
  pick({ id, model })
  exchangeFor(id, { model, orientation })
}

/** Holds a device the other way. What is on its screen is laid out for that, and the camera follows. */
export const turnDevice = ({ id, model }: DeviceInstance, orientation: DeviceInstance['orientation']) =>
  exchangeFor(id, { model, orientation })

function exchangeFor(id: string, hardware: Hardware, project = useEditor.getState().project) {
  const { width, height } = project.canvas
  const shots = project.shots.map((s) => exchangeDevice(s, id, hardware, width / height))
  useEditor.getState().commit(() => reseated(fitSamples({ ...project, shots }, id, project), project, id))
}

/** Sets a device down on the ground of the scene, or lets go of it right where it is. An animated height moves along. */
export function standOnGround(id: string, on: boolean) {
  const lift = getEngine()?.lift(id) ?? 0
  useEditor.getState().shot((s) => {
    const device = s.devices.find((d) => d.id === id)
    if (!device || device.grounded === on) return
    const by = on ? -device.position[1] : lift
    const moved = (y: number) => Number((y + by).toFixed(3))
    device.grounded = on
    device.position[1] = moved(device.position[1])
    for (const key of s.tracks[`devices.${id}.position.1`] ?? []) key.v = moved(key.v as number)
  })
}

/* ----------------------------------------------------------------- layers */

const NAMES = { text: 'Text', glass: 'Glass', image: 'Image' }

/** Heights of a new text and a new picture, in the frame. */
const HEADLINE = 0.08
/** About how wide a short headline is, in heights of its letters. */
const TITLE = 8
const PICTURE = 0.12

/** Near black or white, whichever can be read over the part of the picture that is on screen now. */
function inkOver({ x, y, width, align }: { x: number; y: number; width: number; align: string }): string | null {
  const engine = getEngine()
  engine?.draw()
  const picture = copyLive(useEditor.getState().project)
  if (!picture) return null
  // Only where the words will be, and not all the way to where their lines wrap.
  const wide = Math.min(width, (TITLE * HEADLINE * picture.height) / picture.width)
  const left = align === 'left' ? x : x - wide / 2
  const box = [left * picture.width, (y - HEADLINE / 2) * picture.height, wide * picture.width, HEADLINE * picture.height]
  const [cx, cy, cw, ch] = box.map(Math.round)
  const { data } = picture.getContext('2d')!.getImageData(cx, cy, Math.max(1, cw), Math.max(1, ch))
  const hex = (i: number) => `#${[0, 1, 2].map((k) => data[i + k].toString(16).padStart(2, '0')).join('')}`
  return legibleOver(Array.from({ length: data.length / 4 }, (_, i) => hex(i * 4)))
}

/** The shot with its words gone in time where it is the end card of a film that loops. */
function leavingInTime(shot: Shot): Shot {
  const { project } = useEditor.getState()
  const at = project.shots.findIndex((s) => s.id === shot.id)
  const film = { ...project, shots: project.shots.with(at, shot) }
  return cardLeaves(film, film).shots[at]
}

/**
 * Adds a layer where the shot has room for it: off the devices, and off the
 * other layers. `more` is what it says or looks like. A picture that took a
 * while to read goes to the shot it was meant for, `shotId`.
 */
export function addLayer(type: Layer['type'], asset?: Asset, more: Partial<Layer> = {}, shotId?: string): string {
  const id = createId('lay')
  let room: Room = {}
  const { fps } = useEditor.getState().project.canvas
  replaceShot((shot, aspect) => {
    const put = (fields: Partial<Layer>, on = shot): Shot => {
      const layer = LayerSchema.parse({ id, type, name: NAMES[type], ...fields, ...more })
      return { ...on, layers: [...on.layers, layer] }
    }
    if (type === 'glass') return put({ y: LOW })
    const shown = shot.layers.filter((l) => l.visible)
    const taken = shown.map((l) => areaOf(l, aspect))
    if (type === 'text') {
      const { shot: framed, clear, from, to, back, ...place } = placeText(shot, aspect, HEADLINE, taken, localTime(useEditor.getState()))
      room = { clear, from, to, back, stepped: framed !== shot && Object.keys(shot.tracks).some((path) => path.startsWith('camera.')) }
      const ink = clear ? null : inkOver(place)
      // Words on a device have nothing to do with the backdrop, so a new one leaves them alone.
      const colours = ink ? { color: ink, colorChosen: true } : { color: legible(shot) }
      const placed = whileRoom(put({ ...place, size: HEADLINE, fit: '', ...colours }, framed), id, room, fps)
      // They were placed for this format, so the first letter does not lay the shot out from another one again.
      return { ...leavingInTime(placed), fitted: false }
    }
    const last = shown.findLast((l) => l.type === 'image')
    const w = (PICTURE * (asset?.width && asset.height ? asset.width / asset.height : 1)) / aspect
    const place = placePicture(shot, aspect, { w, h: PICTURE }, taken, last && areaOf(last, aspect))
    const name = asset?.name.replace(/\.\w+$/, '') || NAMES.image
    return put({ ...place, name, size: PICTURE, shadow: asset ? pictureShadow(asset) : 0, assetId: asset?.id ?? null })
  }, asset, shotId)
  // Nothing is selected in a shot that is not on screen.
  if (!currentShot(useEditor.getState()).layers.some((l) => l.id === id)) return id
  useEditor.getState().select({ layerId: id })
  lookAt(room)
  tellRoom(id, room)
  return id
}

/** Seconds after which new words stand still. */
const SETTLED = 0.8

/** Goes to where new words are, so that nobody types into a picture without them. */
function lookAt({ from = 0, to = Number.POSITIVE_INFINITY }: Room) {
  const state = useEditor.getState()
  const now = localTime(state)
  const there = Math.min(from ? from + SETTLED : 0, (from + Math.min(to, currentShot(state).duration)) / 2)
  if (now < there || now >= to) state.setTime(state.time - now + there, state.shotId)
}

/** What was done to a move so that new words have room in it. */
interface Room {
  from?: number
  to?: number
  back?: number
  stepped?: boolean
  /** False when the words lie on a device. */
  clear?: boolean
}

/** Says what is different from a text that is simply there. A camera that stands still is seen to step back. */
function tellRoom(id: string, { from, to, back, stepped, clear }: Room) {
  if (clear === false) tellCovered(id)
  else if (from !== undefined || to !== undefined) tellTimes([{ id, from, to, back }])
  else if (stepped) offerUndo('headline', 'The camera steps back all along its way to make room.')
}

export function deleteLayer(id: string) {
  useEditor.getState().shot((s) => {
    s.layers = s.layers.filter((l) => l.id !== id)
    for (const path of Object.keys(s.tracks)) if (path.startsWith(`layers.${id}.`)) delete s.tracks[path]
  })
}

export function duplicateLayer(source: Layer) {
  const id = createId('lay')
  useEditor.getState().shot((s) => {
    const at = s.layers.findIndex((l) => l.id === source.id)
    s.layers.splice(at + 1, 0, { ...structuredClone(source), id, x: source.x + 0.02, y: source.y + 0.03 })
    copyTracks(s as Shot, `layers.${source.id}.`, `layers.${id}.`)
  })
  useEditor.getState().select({ layerId: id })
}

/** Moves a layer to a place in the stack. 0 is the back. */
export function moveLayer(id: string, to: number) {
  useEditor.getState().shot((s) => {
    const from = s.layers.findIndex((l) => l.id === id)
    if (from < 0 || from === to) return
    const [layer] = s.layers.splice(from, 1)
    s.layers.splice(Math.min(Math.max(0, to), s.layers.length), 0, layer)
  })
}

/** Layers read as text, so people see their words in the list instead of a type. */
export function layerTitle(l: Layer): string {
  const words = l.type === 'text' ? l.text.replace(/\s+/g, ' ').trim() : ''
  return words || l.name || NAMES[l.type]
}

/* -------------------------------------------------------------- selection */

/** Deletes the selected layer or device. An empty shot is rarely what a single key was meant for, so that asks first. */
export function deleteSelection() {
  const s = useEditor.getState()
  const [layer, device] = [currentLayer(s), currentDevice(s)]
  if (layer) deleteLayer(layer.id)
  else if (device && currentShot(s).devices.length > 1) deleteDevice(device.id)
  else if (device)
    notify({
      id: 'only-device',
      text: `The ${deviceInfo(device.model).name} is the only device in this shot.`,
      actions: [{ label: 'Delete it', onSelect: () => removeRow('device', device.id, () => deleteDevice(device.id)) }],
      seconds: 10,
    })
}

export function duplicateSelection() {
  const s = useEditor.getState()
  const layer = currentLayer(s)
  if (layer) {
    duplicateLayer(layer)
    return
  }
  const device = currentDevice(s)
  if (device) duplicateDevice(device)
}
