import { z } from 'zod'
import { evaluateShot, sampleKeys, setPath } from '../anim'
import { layerArea } from '../coverage'
import { fitMoves, setLength } from '../edits'
import { cardLeaves } from '../end-card'
import { createId } from '../ids'
import { legible } from '../ink'
import { whileRoom } from '../layer-times'
import { FONT_PRESETS, fontFiles, fontTracking } from '../presets/fonts'
import { LOW, pictureShadow, placePicture } from '../room'
import { GlassLayer, ImageLayer, type Keyframe, type Layer, type Project, type Shot, TextLayer, type Tracks } from '../schema'
import { placeWords } from './covered'
import { cardNote } from './describe'
import { findAsset, findLayer, findShot, layerLabel, replaceShot } from './find'
import { joined, suggest, words } from './help'
import { inkNote } from './ink'
import { describeChange, leaves, patchShape, patchShot } from './patch'
import { copyNote, crossingNote, pictureShape, placeNote, takenIn } from './placement'
import { shotRef } from './project'
import { type CommandContext, CommandError, type CommandResult, defineCommand } from './types'

const base = {
  name: 'Label in the layer list.',
  depth: 'front is over the device, behind is between backdrop and device.',
  x: 'Anchor across the frame, 0 left to 1 right.',
  y: 'Anchor down the frame, 0 top to 1 bottom.',
  rotation: 'Degrees.',
  opacity: '0 to 1.',
  blur: 'Soft focus, 0 to 1. Animate it for a blur-in.',
}

const text = {
  ...base,
  text: 'The words. Use \\n for line breaks. Two to six words read best.',
  font: 'Font family from list_presets with kind "fonts", or the exact name of a font installed on their computer.',
  weight: '100 to 900.',
  size: 'Fraction of the frame height. 0.08 is a headline, 0.03 a caption.',
  width: 'Longest line as a fraction of the frame, where words wrap. 0 for no wrapping. Left out with x and y, new words get as much as there is room for.',
  align: 'left, center or right, relative to the anchor.',
  leading: 'Line height.',
  tracking: 'Letter spacing in em. Leave it out to get what suits the font.',
  color: 'As #rrggbb. Take it from the interface, or leave it out for near black or white, whichever reads better over the backdrop.',
  reveal: '0 to 1, how much of the text has appeared word by word. Animate it from 0 to 1.',
}

const glass = {
  ...base,
  w: 'Width as a fraction of the frame height.',
  h: 'Height as a fraction of the frame height.',
  radius: '0 is square, 1 a full pill.',
  refraction: 'How strongly it bends what is behind it.',
  bevel: 'Width of the curved rim.',
  frost: '0 is clear, 1 frosted.',
  dispersion: 'Rainbow fringing at the rim.',
  tint: 'As #rrggbb.',
  tintAmount: '0 to 1.',
  highlight: 'Light along the rim.',
  shadow: 'Shadow beneath it.',
}

const image = {
  ...base,
  size: 'Height as a fraction of the frame. 0.05 to 0.1 suits a logo.',
  radius: 'Corner rounding, 0 to 1.',
  shadow: 'Soft shadow beneath it, 0 to 1. Left out, a picture gets 0.3 and a logo with transparency none.',
}

const fontSource =
  'A font file to set it in, when their brand has its own: file path, https URL, data URL or asset id of a TTF, OTF, WOFF or WOFF2. It travels with the project.'

/**
 * The family to set a text in, by name or from a file, and the project with the files it needs. Knows what is
 * bundled, what came with the project, what the person added, and what is installed.
 */
function chooseFont(
  project: Project,
  { font: name, source }: { font?: string; source?: string },
  { fonts = [], installed }: CommandContext,
): { project: Project; font?: string } {
  if (source) return { project, font: findAsset(project, source, ['font']).font?.family }
  if (!name) return { project }
  const key = words(name).join(' ')
  const same = (family?: string) => !!family && words(family).join(' ') === key
  const preset = FONT_PRESETS.find((f) => same(f.family))
  if (preset) return { project, font: preset.family }
  const known = [...project.assets, ...fonts].find((a) => same(a.font?.family))?.font?.family
  if (known) {
    const missing = fontFiles(fonts, known).filter((a) => !project.assets.some((b) => b.id === a.id))
    return { project: missing.length ? { ...project, assets: [...project.assets, ...missing] } : project, font: known }
  }
  if (installed?.(name)) return { project, font: name }
  const families = [...new Set([...project.assets, ...fonts].flatMap((a) => a.font?.family ?? []))]
  throw new CommandError(
    `There is no font "${name}". ${suggest(name, [...families, ...FONT_PRESETS.map((f) => f.family)])} Pass a font file as source to add one.`,
  )
}

/** Another picture for an image layer. A name and a shadow that came from the old one follow. */
function swapPicture(project: Project, layer: ImageLayer, source: string): Partial<ImageLayer> {
  const asset = findAsset(project, source, ['image'])
  const old = project.assets.find((a) => a.id === layer.assetId)
  return {
    assetId: asset.id,
    ...(layer.name === old?.name && { name: asset.name }),
    ...(old && layer.shadow === pictureShadow(old) && { shadow: pictureShadow(asset) }),
  }
}

const STACK = ['top', 'up', 'down', 'bottom'] as const

/** Moves a layer over or under the others. */
function restack(shot: Shot, id: string, to: (typeof STACK)[number]): Shot {
  const from = shot.layers.findIndex((l) => l.id === id)
  const end = shot.layers.length - 1
  const at = { top: end, up: Math.min(end, from + 1), down: Math.max(0, from - 1), bottom: 0 }[to]
  return at === from ? shot : { ...shot, layers: shot.layers.toSpliced(from, 1).toSpliced(at, 0, shot.layers[from]) }
}

/**
 * Where a copy goes in the stack of another shot: under what lies over it at home and over what lies under it, as far
 * as the other shot has the same. With nothing to go by it is at the back if it is there at home too, or else in front.
 */
function spotFor(from: Shot, layer: Layer, to: Shot, stack?: (typeof STACK)[number]): number {
  const front = to.layers.length
  if (stack === 'top') return front
  if (stack === 'bottom') return 0
  const at = from.layers.findIndex((l) => l.id === layer.id)
  const same = (group: Layer[]) => (l: Layer) => group.some((o) => o.type === l.type && layerLabel(o) === layerLabel(l))
  const over = to.layers.findIndex(same(from.layers.slice(at + 1)))
  if (over >= 0) return over
  const under = to.layers.findLastIndex(same(from.layers.slice(0, at)))
  if (under >= 0) return under + 1
  return at === 0 && from.layers.length > 1 ? 0 : front
}

const tracksOf = ({ tracks }: Shot, id: string): Tracks =>
  Object.fromEntries(Object.entries(tracks).filter(([path]) => path.startsWith(`layers.${id}.`)))

/** Whether a layer still moves after `duration` seconds. */
const outlasts = (tracks: Tracks, duration: number) => Object.values(tracks).some((keys) => keys.at(-1)!.t > duration + 1e-3)

/** The animation of a layer in a shot of `duration` seconds. In a shorter one than its own it ends with the shot. */
function tracksIn(shot: Shot, id: string, duration: number): Tracks {
  const tracks = tracksOf(shot, id)
  if (!outlasts(tracks, duration)) return tracks
  const shorter = fitMoves(setLength({ ...shot, tracks, compositions: [] }, duration))
  const ended = Object.entries(shorter.tracks).map(([path, keys]): [string, Keyframe[]] => {
    const before = keys.filter((k) => k.t < duration - 1e-3)
    const next = keys[before.length]
    return [path, next ? [...before, { ...next, t: duration, v: sampleKeys(keys, duration, path) ?? next.v }] : keys]
  })
  return Object.fromEntries(ended)
}

/** Names the shots that are too short for the animation a layer brought along. */
function shortNote({ shots }: Project, ids: string[], shot: Shot, { id }: Layer): string {
  const short = shots.filter((s) => ids.includes(s.id) && outlasts(tracksOf(shot, id), s.duration))
  return short.length ? ` Its animation ends sooner in ${joined(short.map((s) => `"${s.name}"`))}, which ${short.length > 1 ? 'are' : 'is'} shorter.` : ''
}

/** Puts a copy of a layer into a shot, with its animation. */
function copyInto(project: Project, from: Shot, layer: Layer, to: Shot, stack?: (typeof STACK)[number]): Project {
  const id = createId('layer')
  const own = `layers.${layer.id}.`
  const moved = Object.entries(tracksIn(from, layer.id, to.duration))
  const tracks = Object.fromEntries(moved.map(([path, keys]) => [`layers.${id}.${path.slice(own.length)}`, keys]))
  return replaceShot(project, { ...to, layers: to.layers.toSpliced(spotFor(from, layer, to, stack), 0, { ...layer, id }), tracks: { ...to.tracks, ...tracks } })
}

const place = (l: Layer) =>
  `at ${l.x}, ${l.y}${l.depth === 'behind' ? ' behind the device' : ''}${l.type === 'text' && l.width ? `, in lines up to ${l.width} wide` : ''}`

/** Where words of a side are held, in room that was found for words of another. */
function anchorOf({ x, width, align }: Pick<TextLayer, 'x' | 'width' | 'align'>, to: TextLayer['align']): number {
  const shares = { left: 0, center: 0.5, right: 1 }
  return Number((x + (shares[to] - shares[align]) * width).toFixed(4))
}

/**
 * Says so when the next shot went on from this one after a split, with the same camera, and does not any more: the picture
 * would jump by a little at the cut.
 */
function jumpNote(project: Project, before: Shot, after: Shot): string {
  const next = project.shots[project.shots.indexOf(before) + 1]
  if (!next || before.transition.type !== 'cut' || Math.abs(next.elapsed - before.elapsed - before.duration) > 1e-3) return ''
  const [end, start] = [evaluateShot(before, before.duration).camera, evaluateShot(next, 0).camera]
  if (CAMERA.some((k) => Math.abs(end[k] - start[k]) > 1e-3)) return ''
  const { zoom, panX, panY, panZ } = after.camera
  return ` "${next.name}" went on from here with the camera as it was, so the picture jumps a little at the cut. set_camera shot "${next.name}" zoom ${zoom}, panX ${panX}, panY ${panY}, panZ ${panZ} keeps them together, or give it another angle.`
}

const CAMERA = ['yaw', 'pitch', 'zoom', 'panX', 'panY', 'panZ'] as const

/** `notes` says what a layer lies on, for a place that may have something on it. */
function add(project: Project, shot: Shot, layer: Layer, notes = false) {
  return {
    project: replaceShot(project, { ...shot, layers: [...shot.layers, layer] }),
    summary: `Added ${layer.type} ${layerLabel(layer)} to "${shot.name}" ${place(layer)}.${notes ? placeNote(project, shot, layer) : ''}${inkNote(shot, layer)}`,
    ids: { shot: shot.id, layer: layer.id },
  }
}

/**
 * Has words that came to one of the shots gone in time where that is the end card of a film that loops. The next change
 * to a shot would see to it otherwise, without a word.
 */
function goneInTime(result: CommandResult, shots: readonly string[]): CommandResult {
  const { project, summary } = result
  if (!shots.includes(project.shots.at(-1)!.id)) return result
  const next = cardLeaves(project, project)
  return { ...result, project: next, summary: summary + cardNote(project, next) }
}

const SKIP = ['id', 'type'] as const
const WORDS = [...SKIP, 'fit', 'colorChosen'] as const
/** A colour that comes with the words is meant. */
const chosen = ({ color }: { color?: string }) => (color ? { colorChosen: true } : {})
/** Fields that change what a layer covers. */
const MOVERS = ['x', 'y', 'size', 'width', 'align', 'text', 'depth', 'leading'] as const

const fit = z
  .boolean()
  .optional()
  .describe(
    'Words too long for their place break and get smaller, down to 60 percent. On for new text. false keeps the size.',
  )

export const layerCommands = [
  defineCommand({
    name: 'add_text',
    title: 'Add text',
    description:
      'Add a headline or caption. Without x and y it goes where the devices leave room, and the camera steps back when there is none. Keep it short, and use one size for headlines across shots.',
    media: ['font'],
    own: true,
    input: z.strictObject({
      shot: shotRef,
      ...patchShape(TextLayer, text, WORDS),
      fit,
      text: z.string().min(1).describe(text.text),
      source: z.string().optional().describe(fontSource),
    }),
    apply(before, { shot: ref, source, fit: fits = true, ...patch }, context) {
      const { project, font } = chooseFont(before, { font: patch.font, source }, context)
      const shot = findShot(project, ref, context.shotId)
      const tracking = patch.tracking ?? (font ? fontTracking(font) : undefined)
      const layer = TextLayer.parse({ color: legible(shot), ...patch, ...chosen(patch), font, tracking, id: createId('layer'), type: 'text' })
      // Somebody who says where it goes has chosen the size for these words. Others get the room that is found for them.
      const placed = patch.x !== undefined || patch.y !== undefined || layer.depth === 'behind'
      if (fits) layer.fit = placed ? layer.text : ''
      if (placed) return goneInTime(add(project, shot, layer, true), [shot.id])
      const { width, height } = project.canvas
      const { shot: framed, x, y, ...set } = placeWords(shot, width / height, layer.size, takenIn(project, shot, width / height))
      const align = patch.align ?? set.align
      const placedAt = { ...layer, x: anchorOf({ x, ...set }, align), y, align, width: patch.width ?? set.width }
      const result = add(project, framed, placedAt, !set.clear)
      const moved = describeChange(shot, framed, leaves(framed.camera).map((path) => `camera.${path}`))
      const jumps = moved ? crossingNote(project, shot, framed) + jumpNote(project, shot, framed) : ''
      const summary = result.summary + (moved && ` Moved the camera to make room: ${moved}.`) + jumps
      const { from, to, back } = set
      if (from === undefined && to === undefined) return goneInTime({ ...result, summary }, [shot.id])
      const timed = whileRoom(result.project.shots.find((s) => s.id === shot.id)!, layer.id, set, project.canvas.fps)
      const time = [from && ` from ${from.toFixed(1)} s on`, to && ` until ${to.toFixed(1)} s`, back && ` and again from ${back.toFixed(1)} s on`].filter(Boolean).join('')
      const said = `${summary} The words are there${time}, while the device leaves room for them.`
      return goneInTime({ ...result, project: replaceShot(result.project, timed), summary: said }, [shot.id])
    },
  }),

  defineCommand({
    name: 'add_glass',
    title: 'Add glass',
    description: 'Add a glass shape that bends what is behind it: a pill behind a label, or a lens over a detail.',
    input: z.strictObject({ shot: shotRef, ...patchShape(GlassLayer, glass, SKIP) }),
    apply(project, { shot: ref, ...patch }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      const y = patch.x === undefined ? LOW : undefined
      return add(project, shot, GlassLayer.parse({ y, ...patch, id: createId('layer'), type: 'glass' }))
    },
  }),

  defineCommand({
    name: 'add_image',
    title: 'Add image',
    description: 'Place a picture over or behind the device, for example a logo with transparency.',
    media: ['image'],
    input: z.strictObject({
      shot: shotRef,
      source: z.string().describe('File path, https URL, data URL or asset id.'),
      ...patchShape(ImageLayer, image, [...SKIP, 'assetId']),
    }),
    apply(project, { shot: ref, source, ...patch }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      const asset = findAsset(project, source, ['image'])
      const look = { name: asset.name, shadow: pictureShadow(asset), ...patch }
      const layer = ImageLayer.parse({ ...look, id: createId('layer'), type: 'image', assetId: asset.id })
      const chosen = patch.x !== undefined || patch.y !== undefined || layer.depth === 'behind'
      if (!chosen) {
        const aspect = project.canvas.width / project.canvas.height
        const size = { w: (layer.size * pictureShape(project, asset.id)) / aspect, h: layer.size }
        const last = shot.layers.findLast((l) => l.type === 'image' && l.visible)
        const beside = last?.type === 'image' ? layerArea(last, aspect, pictureShape(project, last.assetId)) : undefined
        Object.assign(layer, placePicture(shot, aspect, size, takenIn(project, shot, aspect), beside))
      }
      const result = add(project, shot, layer, chosen)
      return { ...result, ids: { ...result.ids, asset: asset.id } }
    },
  }),

  defineCommand({
    name: 'update_layer',
    title: 'Update layer',
    description:
      'Change a text, glass or image layer, put it over or under other layers, or copy it into other shots. Fields depend on its type and match add_text, add_glass and add_image.',
    media: ['font', 'image'],
    own: true,
    input: z.strictObject({
      shot: shotRef,
      layer: z.string().describe('Layer id, name, its text or how that begins, or number.'),
      ...patchShape(GlassLayer, { ...glass, radius: 'Glass and images. Corner rounding, 0 to 1.' }, SKIP),
      ...patchShape(TextLayer, text, WORDS),
      fit,
      size: z.number().min(0.005).max(4).optional().describe('Text and images. Height as a fraction of the frame.'),
      source: z.string().optional().describe(`Images: another picture in its place. Text: ${fontSource[0].toLowerCase()}${fontSource.slice(1)}`),
      stack: z.enum(STACK).optional().describe('Over or under the other layers: all the way, or by one.'),
      copyTo: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('Shots that get a copy of it the way it is after this call, animation and place among the layers included, by id, name or number. For a logo or headline that stays through a film.'),
    }),
    apply(whole, { shot: shotName, layer: ref, source, fit: fits, stack, copyTo = [], ...patch }, context) {
      const shot = findShot(whole, shotName, context.shotId)
      const layer = findLayer(shot, ref)
      const picture = layer.type === 'image' && source !== undefined
      const { project, font } = chooseFont(whole, { font: patch.font, source: picture ? undefined : source }, context)
      if (font) patch.font = font
      const foreign = Object.keys(fits === undefined ? patch : { ...patch, fit: fits }).filter((k) => !(k in layer))
      if (foreign.length)
        throw new CommandError(
          `A ${layer.type} layer has no ${foreign.join(' or ')}. It has: ${Object.keys(layer)
            .filter((k) => !['id', 'type', 'colorChosen'].includes(k))
            .join(', ')}.`,
        )
      // Spacing nobody touched follows the font.
      if (font && layer.type === 'text' && layer.tracking === fontTracking(layer.font)) patch.tracking ??= fontTracking(font)
      const swapped = picture ? swapPicture(project, layer, source) : {}
      const r = patchShot(shot, `layers.${layer.id}`, { ...swapped, ...patch })
      let { shot: next, changes } = r
      if (layer.type === 'text') {
        if (patch.color) next = setPath(next, `layers.${layer.id}.colorChosen`, true)
        // The colour it has may be asked for so that it does not follow the backdrop any more.
        if (patch.color === layer.color && !layer.colorChosen) changes += `${changes && ', '}stays ${layer.color} from now on`
        const fitting = fits ?? layer.fit !== null
        // A size somebody asks for is for the words it has then.
        const chosen = patch.size !== undefined || patch.width !== undefined || layer.fit === null
        next = setPath(next, `layers.${layer.id}.fit`, fitting ? (chosen ? (patch.text ?? layer.text) : layer.fit) : null)
        if (fitting !== (layer.fit !== null)) changes += `${changes && ', '}fit ${fitting ? 'on' : 'off'}`
      }
      if (stack) {
        const moved = restack(next, layer.id, stack)
        if (moved !== next) changes += `${changes && ', '}now ${moved.layers.findIndex((l) => l.id === layer.id) + 1} of ${moved.layers.length} from the back`
        next = moved
      }
      const placed = findLayer(next, layer.id)
      // Moved by hand it is looked at afresh.
      const before = 'x' in patch || 'y' in patch ? undefined : { shot, layer }
      const spot = MOVERS.some((k) => k in patch) ? placeNote(project, next, placed, before) : ''
      const targets = copyTo.map((name) => findShot(project, name, undefined).id)
      const changed = changes ? replaceShot(project, next) : whole
      const copied = targets.reduce((p, id) => copyInto(p, next, placed, p.shots.find((s) => s.id === id)!, stack), changed)
      const said = `Layer ${layerLabel(layer)}: ${changes || (targets.length ? 'as it was' : 'already looks like that')}.${r.note}${spot}${patch.color ? inkNote(next, placed) : ''}${copyNote(changed, targets, placed)}${shortNote(changed, targets, next, placed)}`
      return goneInTime({ project: copied, summary: said, ids: { shot: shot.id, layer: layer.id } }, targets)
    },
  }),

  defineCommand({
    name: 'remove_layer',
    title: 'Remove layer',
    description: 'Remove a text, glass or image layer from a shot, along with its animation.',
    destructive: true,
    input: z.strictObject({ shot: shotRef, layer: z.string().describe('Layer id, name, its text or how that begins, or number.') }),
    apply(project, { shot: shotName, layer: ref }, { shotId }) {
      const shot = findShot(project, shotName, shotId)
      const layer = findLayer(shot, ref)
      const next: Shot = {
        ...shot,
        layers: shot.layers.filter((l) => l !== layer),
        tracks: Object.fromEntries(Object.entries(shot.tracks).filter(([p]) => !p.startsWith(`layers.${layer.id}.`))),
      }
      return {
        project: replaceShot(project, next),
        summary: `Removed ${layerLabel(layer)} from "${shot.name}".`,
        ids: { shot: shot.id },
      }
    },
  }),
]
