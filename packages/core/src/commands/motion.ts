import { z } from 'zod'
import { evaluateShot, getPath, inTime, setPath, upsertKey } from '../anim'
import { deviceInfo } from '../catalog'
import { groundHeight, shotFraming } from '../framing'
import type { Bezier } from '../curves'
import { createId } from '../ids'
import { applyLayerMove } from '../layer-times'
import { motionLength, settledAt, withAutoMotion, withoutAnimation } from '../motion'
import { LAYER_MOVES, MOVES, MOVE_ROOM, applyMove, cameraLost, layerMoveApplies, moveApplies, stillWritten } from '../moves'
import { MOTION_STYLES } from '../presets/motion'
import { EaseName, type FocusArea, type Keyframe, Motion, Shot } from '../schema'
import { timeWords } from '../word-times'
import { filmNote } from './describe'
import { findDevice, findLayer, findRecording, findShot, layerLabel, replaceShot } from './find'
import { entry } from './forgive'
import { counted, explain, joined, pickPreset, suggest } from './help'
import { areaShape, measureArea } from './measure'
import { foundNote, momentsOf, nothingNote } from './moments'
import { patchShape, show } from './patch'
import { crossingNote, timedNote } from './placement'
import { shotRef } from './project'
import { CommandError, defineCommand } from './types'

const { device: _, ...DETAIL_SHAPE } = areaShape

const isColor = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const canAnimate = (v: unknown) => typeof v === 'number' || isColor(v)

/** The parts of a shot that move. Everything else about it holds from its first frame to its last. */
const MOVING = ['camera', 'focus', 'devices', 'layers', 'background', 'lighting', 'set', 'effects'] as const

/** Every path of a shot that keyframes can drive, with elements named by id. */
export function animatablePaths(shot: Shot): string[] {
  const walk = (node: unknown, path: string): string[] => {
    if (canAnimate(node)) return [path]
    if (!node || typeof node !== 'object') return []
    if (Array.isArray(node)) return node.flatMap((e, i) => walk(e, `${path}.${e?.id ?? i}`))
    return Object.entries(node).flatMap(([k, v]) => walk(v, `${path}.${k}`))
  }
  return MOVING.flatMap((root) => walk(shot[root], root))
}

const DEVICE_FIELDS = ['screen', 'screen2', 'pose', 'position', 'rotation', 'scale']
const AXES: Record<string, string> = { x: '0', y: '1', z: '2' }

/** Who changes the parts that do not. */
const SETTERS: Record<string, string> = {
  name: 'update_shot',
  duration: 'update_shot',
  transition: 'set_transition',
  motion: 'auto_motion',
}

const isMoving = (path: string) => MOVING.some((root) => path === root || path.startsWith(`${root}.`))

/** Turns what a model is likely to write into the exact path: `screen.scroll`, `devices.0.pose.lid`, `position.x`. */
function exactPath(shot: Shot, given: string): string {
  let parts = given.split('.')
  if (DEVICE_FIELDS.includes(parts[0])) parts = ['devices', findDevice(shot, undefined).id, ...parts]
  if (parts[0] === 'devices' && parts[1])
    parts[1] = (shot.devices[Number(parts[1])] ?? findDevice(shot, parts[1])).id
  if (parts[0] === 'layers' && parts[1]) parts[1] = (shot.layers[Number(parts[1])] ?? findLayer(shot, parts[1])).id
  parts = parts.map((p, i) => (/^(position|rotation)$/.test(parts[i - 1]) ? (AXES[p] ?? p) : p))
  return parts.join('.')
}

function resolvePath(shot: Shot, given: string): string {
  const path = exactPath(shot, given)
  if (isMoving(path) && canAnimate(getPath(shot, path))) return path
  const setter = entry(SETTERS, path.split('.')[0])
  throw new CommandError(`"${given}" cannot be animated. ${setter ? `Use ${setter} to change it.` : suggest(path, animatablePaths(shot))}`)
}

/** The same for whoever wants a whole group of them, such as `camera`, `devices.0` or `position`. */
function resolveGroup(shot: Shot, given: string): string {
  const path = exactPath(shot, given)
  return isMoving(path) && typeof getPath(shot, path) === 'object' ? path : resolvePath(shot, given)
}

function checkKeys(shot: Shot, path: string, keys: Keyframe[]) {
  const color = isColor(getPath(shot, path))
  for (const key of keys) {
    if (isColor(key.v) !== color)
      throw new CommandError(`"${path}" takes ${color ? '#rrggbb colours' : 'numbers'}, got ${JSON.stringify(key.v)}.`)
    if (key.t > shot.duration + 1e-6)
      throw new CommandError(
        `The key at ${show(key.t)} s is after the end of "${shot.name}", which lasts ${show(shot.duration)} s. Times are relative to the shot. Move the key or raise the duration with update_shot.`,
      )
    const probe = setPath(shot, path, key.v)
    const { error } = Shot.safeParse(probe)
    if (error) throw new CommandError(explain(error.issues[0], Shot, probe))
  }
}

/** Keys closer together than this are at one moment. */
const MOMENT = 1e-3

/**
 * Keys in order of time, with jumps made explicit. Two values at one moment
 * are the usual way to write one, but a track holds a single key there. So the
 * first gives way: to a hold when the key before it says the same, or else by
 * moving one `frame` ahead.
 */
function writeJumps(keys: Keyframe[], frame: number): { keys: Keyframe[]; jumps: number[] } {
  const sorted = keys.toSorted((a, b) => a.t - b.t)
  const out: Keyframe[] = []
  const jumps: number[] = []
  sorted.forEach((key, i) => {
    const next = sorted[i + 1]
    if (!next || next.t - key.t > MOMENT) {
      out.push(key)
      return
    }
    const last = out.at(-1)
    if (!last || key.v === next.v) return
    jumps.push(next.t)
    if (last.v === key.v) out[out.length - 1] = { ...last, ease: 'hold' }
    else if (key.t - frame > last.t + MOMENT) out.push({ ...key, t: key.t - frame, ease: 'hold' })
  })
  return { keys: out, jumps: [...new Set(jumps)] }
}

export const motionCommands = [
  defineCommand({
    name: 'animate',
    title: 'Animate',
    description:
      'Keyframe any number or colour of a shot. One slow idea per shot reads as premium: a 20 to 40 degree orbit, a push in, or a scroll. Two keys are usually enough.',
    input: z.strictObject({
      shot: shotRef,
      tracks: z
        .array(
          z.strictObject({
            path: z
              .string()
              .describe(
                'Field to animate, for example camera.yaw, camera.zoom, focus.strength, lighting.rotation, screen.scroll, pose.lid, rotation.y, devices.<id>.position.x, layers.<id>.reveal.',
              ),
            keys: z
              .array(
                z.strictObject({
                  t: z.number().min(0).describe('Seconds from the start of the shot.'),
                  v: z.union([z.number(), z.string()]).describe('Number, or #rrggbb for colours.'),
                  ease: z
                    .union([EaseName, z.array(z.number()).length(4)])
                    .optional()
                    .describe('Curve towards the next key. smooth is the default and rests at both keys. flow runs on through keys that lead the same way. Four numbers make a cubic bezier.'),
                }),
              )
              .min(1),
          }),
        )
        .min(1)
        .max(64),
      merge: z.boolean().optional().describe('Add to the keys a path already has instead of replacing them.'),
    }),
    apply(project, { shot: ref, tracks, merge }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      const next = { ...shot.tracks }
      const done = tracks.map((track) => {
        const path = resolvePath(shot, track.path)
        const given = track.keys.map(({ ease = 'smooth', ...k }) => {
          return { ...k, ease: typeof ease === 'string' ? ease : inTime(ease as Bezier) } as Keyframe
        })
        checkKeys(shot, path, given)
        const { keys, jumps } = writeJumps(given, 1 / project.canvas.fps)
        next[path] = keys.reduce<Keyframe[]>((all, k) => upsertKey(all, k), merge ? (next[path] ?? []) : [])
        const from = next[path][0]
        const to = next[path].at(-1)!
        const jump = jumps.length ? ` with a jump at ${jumps.map((t) => `${show(t)} s`).join(' and ')}` : ''
        return `${path} ${show(from.v)} to ${show(to.v)} over ${show(to.t - from.t)} s${jump}`
      })
      const animated = { ...shot, tracks: next }
      return {
        project: replaceShot(project, animated),
        summary: `Animated in "${shot.name}": ${done.join(', ')}.${crossingNote(project, shot, animated)}`,
        ids: { shot: shot.id },
      }
    },
  }),

  defineCommand({
    name: 'auto_motion',
    title: 'Auto motion',
    description:
      'Film parts of the interface: the camera visits them in order and pulls focus along. On a recording pass find true, and the editor finds up to four moments where something happens and answers with their time and place. On a screenshot, or to correct what was found, pass one to four areas. Replaces the camera animation of the shot.',
    measures: true,
    finds: true,
    input: z.strictObject({
      shot: shotRef,
      find: z
        .boolean()
        .optional()
        .describe('Look through the recording for the moments worth visiting, instead of areas. Takes seconds, up to a minute on a slow computer.'),
      device: z.string().optional().describe('With find: the device whose recording to look through. Defaults to the first that shows one.'),
      areas: z
        .array(
          z.strictObject({
            ...areaShape,
            hold: z.number().min(0).max(30).optional().describe('Seconds to rest here. Default 1.'),
            at: z
              .number()
              .min(0)
              .optional()
              .describe('Second of the shot by which the camera is here, as when something happens in a recording. Leave out to space them evenly.'),
          }),
        )
        .max(12)
        .optional()
        .describe('Areas to visit, in order. Leave out to reuse the ones the shot has.'),
      ...patchShape(
        Motion,
        {
          style: 'Camera style id from list_presets with kind "motion".',
          fill: 'Share of the picture an area takes up.',
          drama: 'How far the camera leans off-axis, 0 to 1.',
          pullOut: 'End on the opening composition, which also loops well. On unless the shot was told otherwise.',
        },
        ['areas'],
      ),
      keepDuration: z.boolean().optional().describe('Fit the move into the current length instead of extending the shot.'),
    }),
    apply(project, { shot: ref, find, device: seen, areas, keepDuration, ...patch }, context) {
      const shot = findShot(project, ref, context.shotId)
      const style = pickPreset(patch.style ?? shot.motion.style, MOTION_STYLES, 'motion style', 'motion')
      if (find && areas) throw new CommandError('Pass find or areas, not both. find works the areas out from the recording.')
      if (seen !== undefined && !find) throw new CommandError('device goes with find. An area names its device itself: {"device": ..., "x": ...}.')
      const recording = find ? findRecording(project, shot, seen) : null
      const moments = recording && momentsOf(project, recording, context.findings)
      if (moments && !moments.found.length)
        return { project, summary: nothingNote(recording, moments.hidden), ids: { shot: shot.id } }
      const visited: FocusArea[] =
        moments?.found.map(({ still: _, ...area }) => area) ??
        areas?.map(({ device, hold = 1, at = null, ...area }) => ({
          ...area,
          id: createId('area'),
          deviceId: findDevice(shot, device).id,
          hold,
          at,
        })) ??
        shot.motion.areas
      if (!visited.length)
        throw new CommandError('Pass areas: one to four rectangles on the screen, in fractions from its top left.')
      const planned = { ...shot, motion: { ...shot.motion, ...patch, style: style.id, areas: visited } }
      const { width, height, fps } = project.canvas
      const regions = visited.map((a) => measureArea(shot, { ...a, device: a.deviceId }, context, a))
      const floor = regions[0].floor ?? groundHeight(evaluateShot(shot, settledAt(shot)))
      const framing = { ...shotFraming(shot, width / height), floor, fps }
      const needed = motionLength(planned, framing, regions)
      // What was found is timed to the recording, which would start over in a longer shot.
      const duration = keepDuration || moments ? shot.duration : Math.max(shot.duration, needed)
      const longer = duration > shot.duration ? ` The shot now lasts ${show(duration)} s.` : ''
      const calmer = moments ? 'Fewer areas give each more time' : 'update_shot duration, or fewer areas, gives each more time'
      const rushed = duration < needed * 0.9 ? ` The shot lasts ${show(duration)} s, and to rest on all of it takes ${show(needed)} s. ${calmer}.` : ''
      const words = timeWords(shot, withAutoMotion({ ...planned, duration }, framing, regions), width / height, { fps })
      const filmed = words.shot
      const next = replaceShot(project, filmed)
      return {
        project: next,
        summary: [
          `${style.name} move over ${counted(visited.length, 'area')} in "${shot.name}".${longer}${filmNote(project, next)}${rushed}${timedNote(words)}${crossingNote(project, shot, filmed)}`,
          ...(moments ? [foundNote(recording, moments.found, moments.hidden)] : []),
        ].join('\n'),
        ids: { shot: shot.id },
      }
    },
  }),

  defineCommand({
    name: 'add_move',
    title: 'Add move',
    description:
      'Animate the shot with a ready-made move around the composition as it stands, so set that up first. push-in suits any shot. list_presets with kind "moves" says what each one does. For parts of the interface use auto_motion.',
    input: z.strictObject({
      shot: shotRef,
      move: z.string().describe(`Camera or device: ${MOVES.map((m) => m.id).join(', ')}. With layer: ${LAYER_MOVES.map((m) => m.id).join(', ')}.`),
      device: z.string().optional().describe('Device to move, by id or number. Defaults to the first.'),
      layer: z.string().optional().describe('Text, glass or image layer to bring in, by id, name, its text, or number.'),
      at: z.number().min(0).optional().describe('Second of the shot where a move that does not fill it starts. Default 0. The picture holds the start of the move until then.'),
      length: z.number().min(0.2).optional().describe('Seconds such a move lasts. Leave out for its own pace.'),
      detail: z
        .strictObject(DETAIL_SHAPE)
        .optional()
        .describe('For reveal: the part of the screen it begins on, the one thing worth seeing up close. Without it that is the first focus area, or a spot that may cut words in half.'),
    }),
    apply(project, { shot: ref, move: wanted, device: which, layer: name, at, length, detail }, context) {
      const { shotId } = context
      const shot = findShot(project, ref, shotId)
      const layer = name === undefined ? null : findLayer(shot, name)
      const move = pickPreset(wanted, layer ? LAYER_MOVES : [...MOVES, ...LAYER_MOVES], 'move', 'moves')
      if (!layer && move.group === 'Layer')
        throw new CommandError(`"${move.name}" brings in a text or picture. Say which one with layer.`)
      if (layer && !layerMoveApplies(layer, move.id))
        throw new CommandError(`"${move.name}" needs a text, and ${layerLabel(layer)} is ${layer.type === 'image' ? 'an image' : 'glass'}.`)
      const device = layer ? null : findDevice(shot, which)
      if (device && !moveApplies(shot, move.id, device.id))
        throw new CommandError(`"${move.name}" needs another kind of device than ${deviceInfo(device.model).name}.`)
      if (at && shot.duration - at <= MOVE_ROOM) {
        const latest = Math.max(0, Math.floor((shot.duration - MOVE_ROOM - 1e-6) * 10) / 10)
        throw new CommandError(
          `"${shot.name}" lasts ${show(shot.duration)} s, which leaves no room for a move from ${show(at)} s. Start it by ${show(latest)} s, or raise the duration with update_shot.`,
        )
      }
      const { width, height, fps } = project.canvas
      const area = move.id === 'reveal' && (detail ?? shot.motion.areas.find((a) => a.deviceId === device?.id))
      const begins = area && (detail || context.measure) ? measureArea(shot, { ...area, device: device!.id }, context) : null
      const moved = layer
        ? applyLayerMove(shot, move.id, layer.id, { at, fps })
        : applyMove(shot, move.id, { aspect: width / height, deviceId: device!.id, at, fps, length, detail: begins })
      const words = layer ? null : timeWords(shot, moved, width / height, { fps })
      const next = words ? stillWritten(moved, words.shot) : moved
      const written = Object.keys(moved.tracks).filter((path) => moved.tracks[path] !== shot.tracks[path])
      const what = layer ? ` for ${layerLabel(layer)}` : ''
      const lost = layer ? [] : cameraLost(shot, moved)
      const taken = lost.length
        ? ` The camera animation there was (${joined(lost)}) is gone: with this move on top of it the device would have left the picture. undo brings it back.`
        : ''
      return {
        project: replaceShot(project, next),
        summary: `${move.name}${what} in "${shot.name}", ${show(shot.duration)} s: ${written.join(', ')}.${taken}${words ? timedNote(words) + crossingNote(project, shot, next) : ''}`,
        ids: { shot: shot.id, device: device?.id, layer: layer?.id },
      }
    },
  }),

  defineCommand({
    name: 'clear_animation',
    title: 'Clear animation',
    description: 'Remove keyframes from a shot: all of them, or only some fields.',
    destructive: true,
    input: z.strictObject({
      shot: shotRef,
      paths: z
        .array(z.string())
        .optional()
        .describe('Fields or groups, for example "camera.yaw" or "camera". Leave out to clear everything.'),
    }),
    apply(project, { shot: ref, paths }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      const all = Object.keys(shot.tracks)
      const wanted = paths?.map((p) => (all.some((t) => t === p || t.startsWith(`${p}.`)) ? p : resolveGroup(shot, p)))
      const gone = all.filter((t) => !wanted || wanted.some((p) => t === p || t.startsWith(`${p}.`)))
      if (!gone.length)
        return {
          project,
          summary: `Nothing to clear in "${shot.name}".${all.length ? ` Animated: ${all.join(', ')}.` : ''}`,
          ids: { shot: shot.id },
        }
      const tracks = Object.fromEntries(Object.entries(shot.tracks).filter(([p]) => !gone.includes(p)))
      const areas = !wanted && shot.motion.areas.length > 0
      return {
        project: replaceShot(project, wanted ? { ...shot, tracks } : withoutAnimation(shot)),
        summary: `Cleared animation in "${shot.name}": ${gone.join(', ')}.${areas ? ' The focus areas are gone as well.' : ''}`,
        ids: { shot: shot.id },
      }
    },
  }),
]
