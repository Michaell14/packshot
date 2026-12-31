import { type Shot, deviceInfo } from '@packshot/core'
import { layerTitle } from '../subject/edit'

/** Plain names for animated fields, in the words the panels use. */

const FIELDS: Record<string, string> = {
  'camera.yaw': 'turn',
  'camera.pitch': 'height',
  'camera.roll': 'roll',
  'camera.zoom': 'zoom',
  'camera.lens': 'lens',
  'camera.panX': 'pan across',
  'camera.panY': 'pan up or down',
  'camera.panZ': 'pan in depth',
  'camera.shake': 'handheld shake',
  'focus.enabled': 'focus',
  'focus.mode': 'blur type',
  'focus.target': 'focus on',
  'focus.deviceId': 'device in focus',
  'focus.point': 'point in focus',
  'focus.blades': 'aperture blades',
  'focus.strength': 'blur',
  'focus.range': 'sharp depth',
  'focus.distance': 'distance',
  'focus.angle': 'angle',
  'focus.size': 'clear area',
  'focus.centerX': 'centre across',
  'focus.centerY': 'centre down',
  'focus.point.0': 'point across',
  'focus.point.1': 'point up or down',
  'focus.point.2': 'point in depth',
  'background.type': 'kind',
  'background.color': 'colour',
  'background.gradient.kind': 'shape',
  'background.gradient.stops': 'colours',
  'background.gradient.angle': 'angle',
  'background.gradient.centerX': 'centre across',
  'background.gradient.centerY': 'centre down',
  'background.gradient.radius': 'radius',
  'background.animated.preset': 'pattern',
  'background.animated.colors': 'colours',
  'background.animated.speed': 'speed',
  'background.animated.scale': 'scale',
  'background.animated.intensity': 'intensity',
  'background.animated.seed': 'variation',
  'background.image.assetId': 'image',
  'background.image.zoom': 'zoom',
  'background.image.offsetX': 'image across',
  'background.image.offsetY': 'image up or down',
  'background.blur': 'blur',
  'background.brightness': 'brightness',
  'lighting.rig': 'rig',
  'lighting.followCamera': 'follows the camera',
  'lighting.key.enabled': 'key light',
  'lighting.gobo.pattern': 'pattern',
  'lighting.shadow.enabled': 'shadow',
  'lighting.rotation': 'rotation',
  'lighting.elevation': 'tilt',
  'lighting.brightness': 'brightness',
  'lighting.temperature': 'temperature',
  'lighting.ambient': 'fill',
  'lighting.sheen': 'glass reflection',
  'lighting.bounce': 'room colour',
  'lighting.key.azimuth': 'key direction',
  'lighting.key.elevation': 'key height',
  'lighting.key.color': 'key colour',
  'lighting.key.intensity': 'key intensity',
  'lighting.key.softness': 'key softness',
  'lighting.gobo.strength': 'pattern strength',
  'lighting.gobo.scale': 'pattern size',
  'lighting.gobo.rotation': 'pattern angle',
  'lighting.gobo.softness': 'pattern softness',
  'lighting.gobo.offsetX': 'pattern across',
  'lighting.gobo.offsetY': 'pattern up or down',
  'lighting.shadow.opacity': 'shadow',
  'lighting.shadow.contact': 'contact shadow',
  'lighting.shadow.color': 'shadow colour',
  'set.id': 'set',
  'set.surface': 'surface',
  'set.color': 'colour',
  'set.reflection': 'reflection',
  'set.gap': 'space below the devices',
  'set.roughness': 'roughness',
  'set.scale': 'scale',
  'set.rotation': 'rotation',
  'effects.tone': 'tone',
  'effects.exposure': 'exposure',
  'effects.contrast': 'contrast',
  'effects.saturation': 'saturation',
  'effects.temperature': 'warmth',
  'effects.tint': 'tint',
  'effects.bloom.enabled': 'bloom',
  'effects.bloom.strength': 'bloom',
  'effects.bloom.threshold': 'bloom start',
  'effects.bloom.radius': 'bloom spread',
  'effects.grain.enabled': 'grain',
  'effects.grain.amount': 'grain',
  'effects.grain.size': 'grain size',
  'effects.vignette.enabled': 'vignette',
  'effects.vignette.amount': 'vignette',
  'effects.vignette.softness': 'vignette softness',
  'effects.shutter': 'shutter',
  'effects.halation.enabled': 'halation',
  'effects.halation.amount': 'halation',
  'effects.chromatic.enabled': 'colour fringe',
  'effects.chromatic.amount': 'colour fringe',
}

const DEVICE_FIELDS: Record<string, string> = {
  model: 'model',
  finish: 'finish',
  look: 'look',
  orientation: 'orientation',
  visible: 'visibility',
  grounded: 'standing on the ground',
  cutout: 'camera cutout',
  position: 'position',
  rotation: 'rotation',
  'position.0': 'position across',
  'position.1': 'position up and down',
  'position.2': 'position in depth',
  'rotation.0': 'tilt',
  'rotation.1': 'turn',
  'rotation.2': 'roll',
  scale: 'scale',
  'pose.lid': 'lid angle',
  'pose.unfold': 'unfold',
  'pose.strap': 'strap',
  'pose.tilt': 'stand tilt',
  'screen.scroll': 'screen scroll',
  'screen.zoom': 'screen zoom',
  'screen.offsetX': 'screen across',
  'screen.offsetY': 'screen up or down',
  'screen.brightness': 'screen brightness',
  'screen.glow': 'screen glow',
  'screen.reflection': 'reflections',
  'screen.assetId': 'picture on the screen',
  'screen.fit': 'screen fit',
  'screen.crop': 'crop',
  'screen.background': 'colour behind the picture',
  'screen.videoStart': 'start of the recording',
  'screen.videoLoopStart': 'start of the loop',
  'screen.videoSpeed': 'speed of the recording',
  'screen.videoLoop': 'loop',
  'screen.sound': 'sound',
  screen2: 'picture on the cover',
  clayColor: 'clay colour',
}

const LAYER_FIELDS: Record<string, string> = {
  x: 'across',
  y: 'down',
  w: 'width',
  h: 'height',
  size: 'size',
  rotation: 'rotation',
  name: 'name',
  visible: 'visibility',
  depth: 'depth',
  opacity: 'opacity',
  blur: 'blur',
  text: 'words',
  font: 'font',
  weight: 'weight',
  italic: 'italic',
  width: 'wrap',
  fit: 'shrinking to fit',
  align: 'alignment',
  leading: 'line height',
  tracking: 'letter spacing',
  color: 'colour',
  colorChosen: 'colour',
  reveal: 'reveal',
  radius: 'roundness',
  refraction: 'refraction',
  bevel: 'rim',
  frost: 'frost',
  dispersion: 'colour fringe',
  tint: 'tint',
  tintAmount: 'tint strength',
  highlight: 'highlight',
  shadow: 'shadow',
  assetId: 'picture',
}

const GROUPS: Record<string, string> = {
  camera: 'Camera',
  focus: 'Focus',
  lighting: 'Light',
  background: 'Backdrop',
  set: 'Set',
  effects: 'Effects',
}

/** One colour out of several in a backdrop, counted from 1 as the panel does: "colour 2 position". */
const nthColour = (path: string) => {
  const [, n, pos] = /^background\.(?:gradient\.stops|animated\.colors)\.(\d+)(\.pos)?/.exec(path) ?? []
  return n && `colour ${+n + 1}${pos ? ' position' : ''}`
}

/** `tintAmount` or `bloom.threshold` as words, for fields without a name of their own. */
const words = (field: string) =>
  field
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('.', ' ')
    .toLowerCase()

/** The word for a field, or nothing where it has none. A test walks all of the project and asks for each. */
export function fieldName(path: string): string | undefined {
  const [root, , ...rest] = path.split('.')
  const field = rest.join('.').replace(/^screen2\./, 'screen.')
  if (root === 'devices') return DEVICE_FIELDS[field.replace(/^(screen\.crop)\..+/, '$1')]
  if (root === 'layers') return LAYER_FIELDS[field]
  return FIELDS[path] ?? nthColour(path)
}

/** Short device name: "MacBook Pro 14" is "MacBook" in a narrow column. */
const deviceName = (shot: Shot, id: string) => {
  const device = shot.devices.find((d) => d.id === id)
  if (!device) return 'Device'
  const { name } = deviceInfo(device.model)
  return /^(MacBook|iPhone|iPad|iMac)/.exec(name)?.[0] ?? name
}

export interface TrackName {
  /** Rows with the same group belong together. */
  group: string
  groupName: string
  /** The field on its own: "lid angle". */
  field: string
}

export function trackName(shot: Shot, path: string): TrackName {
  const [root, id, ...rest] = path.split('.')
  if (root === 'devices') {
    const field = rest.join('.')
    const name = fieldName(path) ?? words(field)
    return {
      group: `devices.${id}`,
      groupName: deviceName(shot, id),
      field: field.startsWith('screen2.') ? `cover ${name}` : name,
    }
  }
  if (root === 'layers') {
    const layer = shot.layers.find((l) => l.id === id)
    const field = rest.join('.')
    return {
      group: `layers.${id}`,
      groupName: layer ? layerTitle(layer) : 'Layer',
      field: fieldName(path) ?? words(field),
    }
  }
  const field = fieldName(path) ?? words([id, ...rest].join('.'))
  return { group: root, groupName: GROUPS[root] ?? root, field }
}

/* ------------------------------------------------------------------- rows */

export interface TrackRow {
  kind: 'track'
  path: string
  /** Full name: "Camera zoom". */
  name: string
  /** What the row shows. Without the group when a header above already says it. */
  label: string
  nested: boolean
}

export interface GroupRow {
  kind: 'group'
  id: string
  name: string
  paths: string[]
  open: boolean
}

export type Row = TrackRow | GroupRow

export const pathsOf = (row: Row) => (row.kind === 'track' ? [row.path] : row.paths)
export const rowId = (row: Row) => (row.kind === 'track' ? row.path : row.id)

/** Under the name of a device there is only one thing that goes up and down, and one that scrolls. */
const brief = (field: string) => {
  const short = field.replace(/^(position|screen(?= scroll$)) /, '')
  return short[0].toUpperCase() + short.slice(1)
}

const ORDER = ['camera', 'focus', 'devices', 'layers', 'lighting', 'background', 'set', 'effects']
const FIELD_ORDER = Object.keys(FIELDS)

/** Timeline rows for a shot: groups in a fixed order, folded into one line when `closed`. */
export function rowsOf(shot: Shot, closed: ReadonlySet<string>): Row[] {
  const groups = new Map<string, { name: string; tracks: { path: string; field: string }[] }>()
  for (const path in shot.tracks) {
    if (!shot.tracks[path].length) continue
    const { group, groupName, field } = trackName(shot, path)
    if (!groups.has(group)) groups.set(group, { name: groupName, tracks: [] })
    groups.get(group)!.tracks.push({ path, field })
  }
  const rank = (id: string) => ORDER.indexOf(id.split('.')[0])
  return [...groups]
    .sort(([a], [b]) => rank(a) - rank(b))
    .flatMap(([id, { name, tracks }]): Row[] => {
      tracks.sort((a, b) => FIELD_ORDER.indexOf(a.path) - FIELD_ORDER.indexOf(b.path))
      // The names of devices and layers are too long to share a row with anything.
      const nested = tracks.length > 1 || /^(devices|layers)\./.test(id)
      const rows = tracks.map(
        ({ path, field }): Row => ({
          kind: 'track',
          path,
          name: `${name} ${field}`,
          label: nested ? brief(field) : `${name} ${field}`,
          nested,
        }),
      )
      if (!nested) return rows
      const open = !closed.has(id)
      return [{ kind: 'group', id, name, paths: tracks.map((t) => t.path), open }, ...(open ? rows : [])]
    })
}
