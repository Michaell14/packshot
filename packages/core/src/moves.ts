import { ease, getPath } from './anim'
import { resolveCamera } from './camera'
import { deviceInfo } from './catalog'
import { coverage, reach } from './coverage'
import { type Bezier, fitEase } from './curves'
import type { DeviceInfo } from './devices/types'
import { compositionOf, isApart, sharedTurn, withComposition } from './formats'
import { type MotionRegion, deviceToWorld, facing, frameRegion, lowest, shotFraming, standing, worldToDevice } from './framing'
import { looks, zoomToKeep } from './inside'
import { heldAt } from './limits'
import type { Preset } from './presets/types'
import type { DeviceInstance, Ease, Keyframe, Layer, Shot, Tracks, Vec3 } from './schema'
import { clamp, lerp } from './vec'

/**
 * One-click moves. Each writes plain keyframes around the shot as it stands,
 * so the composition someone made is always where the move starts, ends or
 * passes through. A camera move takes nothing out of the picture that was
 * wholly in it, and starts further out where it has to.
 */

export interface MovePreset extends Preset {
  group: 'Camera' | 'Device' | 'Entrance' | 'Layer'
}

export interface MoveTarget {
  /** Frame aspect ratio. */
  aspect: number
  /** Device to move. The first one by default. */
  deviceId?: string | null
  /** Where timed moves begin, in seconds from the start of the shot. */
  at?: number
  fps?: number
  /** Seconds a timed move takes, instead of its own pace. */
  length?: number
  /** Part of a screen that a move begins on, for the ones that begin on a detail. */
  detail?: MotionRegion | null
}

interface Context {
  /** The shot as it looks at `at`. */
  now: Shot
  duration: number
  /** Start and length of a timed move. */
  at: number
  fit(seconds: number): number
  device: DeviceInstance
  info: DeviceInfo
  /** Path of a field on the device. */
  own(field: string): string
  aspect: number
  detail?: MotionRegion | null
  /** Way from one value to where a move lands, which then goes on a little until the shot ends. */
  land(path: string, from: number, end: number, curve: Bezier): Key[]
  /** Closes the lens until `end` for a composition that is sharp all over. A move that needs its blur lands there too. */
  sharpen(end: number, curve: Ease): Written
  /** The same little for a move that leaves the camera alone. Nothing where that is animated already. */
  creep(field: 'yaw' | 'zoom'): Written
}

type Key = [t: number, v: number, ease?: Ease]
type Written = Record<string, Key[]>

interface Move extends MovePreset {
  needs?: 'lid' | 'unfold'
  /** Seconds a timed move takes at a comfortable pace. */
  length?: number
  /** For what moves all through the shot: where it passes the composition, in shares of the shot. */
  passes?: number | 'loop'
  build(c: Context): { tracks: Written; focus?: Partial<Shot['focus']> }
}

const SOFT: Bezier = [0.4, 0.12, 0.6, 0.88]
const SETTLE: Bezier = [0.5, 0, 0.12, 1]
/** What comes in starts quickly and lands softly. It is seen to move for most of its time, or a move would feel shorter than it says. */
const LAND: Bezier = [0.24, 0.72, 0.62, 1]
/** A lid in somebody's hand: slow to begin and to arrive, and about as fast all the way in between. */
const OPENS: Bezier = [0.36, 0.1, 0.5, 0.96]
const SINE: Bezier = [0.37, 0, 0.63, 1]
const SINE_OUT: Bezier = [0.61, 1, 0.88, 1]
const SINE_IN: Bezier = [0.12, 0, 0.39, 0]

/** Degrees between a camera angle and looking straight at the front or the back, whichever is closer. */
function offAxis(yaw: number): number {
  const turn = yaw - 360 * Math.round(yaw / 360)
  return Math.abs(turn) > 90 ? turn - 180 * Math.sign(turn) : turn
}

/** Whether anything in the picture shows where the ground is. Water and sky among the moving backdrops bring one along. */
const hasGround = ({ set, lighting, background }: Shot) =>
  set.id !== 'none' || lighting.shadow.enabled || background.type === 'animated'

/* ------------------------------------------------------------------ creep */

/**
 * What goes on once a move has landed, or the rest of the shot would be a still: turn in degrees, zoom as a share, each
 * for a second and at the most. The composition somebody made is the last frame.
 */
const CREEP = { turn: [0.5, 2], zoom: [0.008, 0.03] } as const
/** Seconds that have to be left for it to be worth it. */
const REST = 0.5

const creepOf = (kind: keyof typeof CREEP, seconds: number) => Math.min(CREEP[kind][1], CREEP[kind][0] * seconds)
const onlyZoom = (path: string) => path === 'camera.zoom'

/** Whether nobody has animated a field after a moment, or at all. */
const isFree = ({ tracks }: Shot, path: string, after = -1) => !tracks[path]?.some((k) => k.t > after + 1e-3)

/** The two or three keys of a move that lands without stopping: it is as fast at the end as what goes on from there. */
function landing(path: string, from: number, to: number, [at, end, last]: [number, number, number], curve: Bezier, free: boolean): Key[] {
  const rest = last - end
  if (rest < REST || !free || from === to)
    return [
      [at, from, curve],
      [end, to],
    ]
  const zooms = onlyZoom(path)
  const by = creepOf(zooms ? 'zoom' : 'turn', rest)
  const way = Math.sign(from - to)
  const via = zooms ? to * (1 + by) ** way : to + way * by
  const far = (a: number, b: number) => (zooms ? Math.log(b / a) : b - a)
  const slope = far(via, to) / rest / (far(from, via) / (end - at))
  const [x1, y1, x2] = curve
  return [
    [at, from, [x1, y1, x2, 1 - clamp(slope, 0, 1) * (1 - x2)]],
    [end, via, 'linear'],
    [last, to],
  ]
}

/** How much closer a push in gets. */
const CLOSER = 1.28

/** Where a pull into focus begins, as a share of the way to the lens. */
const NEARER = 0.7
/**
 * What is out of focus is blurred by k / (1 - k), with the focus that share of the way in front of it. The eye sees
 * blur by ratio, so it gets less by the same ratio all the time, until there is nothing left to see.
 */
const SHARPENS = (() => {
  const most = NEARER / (1 - NEARER)
  const share = (x: number) => {
    const blur = most * 0.02 ** x
    return blur / (1 + blur)
  }
  return fitEase((x) => (share(0) - share(x)) / (share(0) - share(1)))
})()

/** How much of the frame the detail fills that a move begins on. */
const DETAIL = 0.7

/** Upper right of the middle of the device, for whoever cannot see what is on its screen. */
function spotOn(now: Shot, info: DeviceInfo, device: DeviceInstance) {
  const { anchor, radius } = shotFraming(now, 1)
  const [w, h] = info.size
  const spot = deviceToWorld(placed(now, device), [info.anchor[0] + w * 0.0018, info.anchor[1] + h * 0.0022, info.anchor[2]])
  const [panX, panY] = [0, 1].map((i) => (spot[i] - anchor[i]) / radius)
  return { zoom: now.camera.zoom * 5, panX, panY, panZ: now.camera.panZ }
}

const MOVES_LIST: Move[] = [
  {
    id: 'push-in',
    name: 'Slow push in',
    description: 'Moves closer over the whole shot. It starts further out where the device would leave the picture, or where the framing is close already.',
    group: 'Camera',
    passes: 0,
    build: ({ now: { camera }, duration }) => ({
      tracks: {
        'camera.zoom': [
          [0, camera.zoom, SOFT],
          [duration, camera.zoom * CLOSER],
        ],
        'camera.yaw': [
          [0, camera.yaw, SOFT],
          [duration, camera.yaw - clamp(offAxis(camera.yaw) * 0.3, -10, 10)],
        ],
      },
    }),
  },
  {
    id: 'orbit',
    name: 'Orbit',
    description: 'Circles past your composition, from one side to the other.',
    group: 'Camera',
    passes: 0.5,
    build: ({ now: { camera }, duration }) => ({
      tracks: {
        'camera.yaw': [
          [0, camera.yaw - 20, SOFT],
          [duration, camera.yaw + 20],
        ],
        'camera.pitch': [
          [0, camera.pitch, SINE],
          [duration / 2, Math.min(85, camera.pitch + 4), SINE],
          [duration, camera.pitch],
        ],
      },
    }),
  },
  {
    id: 'reveal',
    name: 'Reveal from macro',
    description: 'Starts on a detail of the screen and pulls back to your composition.',
    group: 'Camera',
    length: 3.4,
    build: ({ now, info, device, at, fit, aspect, detail, land, sharpen }) => {
      const { camera } = now
      const framing = shotFraming(now, aspect)
      const end = at + fit(3.4)
      // From the side it is seen best from. Seen past the edge, a detail is only a line.
      const off = detail ? camera.yaw - facing(detail, camera.yaw).yaw : offAxis(camera.yaw)
      const yaw = camera.yaw + (Math.abs(off + 28) > 45 ? -28 : 28)
      const start = detail ? frameRegion(detail, framing, { ...camera, yaw }, DETAIL) : spotOn(now, info, device)
      const zoom = Math.max(start.zoom, camera.zoom * 1.3)
      const zooms = land('camera.zoom', zoom, end, SETTLE)
      const r = zoom / zooms[1][1]
      const [, , curve] = zooms[0]
      // Zoom eases by ratio, so the target covers less ground while close in.
      const pan = fitEase((x) => (r ** ease(curve!, x) - 1) / (r - 1), [0, 0])
      const pans = (['panX', 'panY', 'panZ'] as const).filter((field) => start[field] !== camera[field])
      return {
        focus: { enabled: true, mode: 'lens' },
        tracks: {
          'camera.zoom': zooms,
          ...Object.fromEntries(
            pans.map((field): [string, Key[]] => [
              `camera.${field}`,
              [
                [at, start[field], pan],
                [end, camera[field]],
              ],
            ]),
          ),
          'camera.yaw': land('camera.yaw', yaw, end, SETTLE),
          ...sharpen(end, SETTLE),
        },
      }
    },
  },
  {
    id: 'dolly-zoom',
    name: 'Dolly zoom',
    description: 'Keeps the device the same size while the space around it stretches.',
    group: 'Camera',
    passes: 1,
    build: ({ now: { camera }, duration }) => ({
      tracks: {
        'camera.lens': [
          [0, 24, [0.4, 0, 0.5, 1]],
          [duration, Math.max(105, camera.lens)],
        ],
      },
    }),
  },
  {
    id: 'parallax',
    name: 'Parallax drift',
    description: 'Slides sideways while turning back, so near and far move apart.',
    group: 'Camera',
    passes: 0.5,
    build: ({ now: { camera }, duration }) => {
      // The same slide looks larger from close up, where there is also less room beside what was framed.
      const slide = 0.12 / Math.max(1, camera.zoom) ** 1.5
      return {
        tracks: {
          'camera.panX': [
            [0, camera.panX - slide, SOFT],
            [duration, camera.panX + slide],
          ],
          'camera.yaw': [
            [0, camera.yaw + 8, SOFT],
            [duration, camera.yaw - 8],
          ],
        },
      }
    },
  },
  {
    id: 'float',
    name: 'Float',
    description: 'Hovers gently and loops.',
    group: 'Device',
    build: ({ duration, device, info, own }) => {
      const cycles = Math.max(1, Math.round(duration / 4))
      const half = duration / cycles / 2
      const [rx, ry, rz] = device.rotation
      // Swaying lowers a corner. The bottom of the bob leaves that much room to whatever the device stands on.
      const reach = [-1.2, 1.2].map((z) => lowest({ ...device, rotation: [rx + 1.5, ry, rz + z] }))
      const low = device.position[1] + Math.max(0, lowest(device) - Math.min(...reach))
      const lift = info.radius * device.scale * 0.1
      const swing = (from: number, to: number): Key[] =>
        Array.from({ length: cycles * 2 + 1 }, (_, i) => [i * half, i % 2 ? to : from, SINE])
      // Sway runs a quarter turn behind the bob, which is what makes it feel weightless.
      const sway: Key[] = [[0, rz, SINE_OUT]]
      for (let i = 0; i < cycles * 2; i++) sway.push([(i + 0.5) * half, rz + (i % 2 ? -1.2 : 1.2), SINE])
      sway[sway.length - 1][2] = SINE_IN
      sway.push([duration, rz])
      return {
        tracks: {
          [own('position.1')]: swing(low, low + lift),
          [own('rotation.0')]: swing(rx + 1.5, rx - 1.5),
          [own('rotation.2')]: sway,
        },
      }
    },
  },
  {
    id: 'turntable',
    name: 'Turntable loop',
    description: 'One full turn at constant speed. Loops without a seam.',
    group: 'Device',
    passes: 'loop',
    build: ({ duration, device, own }) => ({
      tracks: {
        [own('rotation.1')]: [
          [0, device.rotation[1], 'linear'],
          [duration, device.rotation[1] + 360],
        ],
      },
    }),
  },
  {
    id: 'scroll',
    name: 'Screen scroll',
    description: 'Scrolls a tall screenshot the way a thumb does, with pauses to read.',
    group: 'Device',
    build: ({ duration, own }) => {
      const flicks = Math.min(5, Math.max(1, Math.round(duration / 1.7)))
      const beat = duration / (flicks + 0.4)
      const keys: Key[] = []
      for (let i = 0; i < flicks; i++) {
        const start = (i + 0.4) * beat
        keys.push([start, i / flicks, [0.35, 0, 0.12, 1]], [start + beat * 0.62, (i + 1) / flicks, 'linear'])
      }
      return { tracks: { [own('screen.scroll')]: keys } }
    },
  },
  {
    id: 'rise',
    name: 'Rise and settle',
    description: 'Glides into place and levels out.',
    group: 'Entrance',
    length: 1.6,
    build: ({ now, at, fit, device, info, own, creep }) => {
      const [rx, ry, rz] = device.rotation
      const reach = info.radius * device.scale
      /** How far something reaches further down when it leans back. */
      const dip = (lean: number) => Math.max(0, lowest(device) - lowest({ ...device, rotation: [rx - lean, ry - 18, rz] }))
      // Nothing comes up through a ground. There the device is set down from above, clear of it as it levels out. One
      // with a deep foot leans back less, or it would start out of the picture and show its underside.
      const down = hasGround(now)
      const lean = down ? ([24, 16, 10].find((a) => dip(a) < reach * 0.15) ?? 5) : 24
      const from = down ? reach * 0.35 + dip(lean) : reach * -1.7
      return {
        tracks: {
          [own('position.1')]: [
            [at, device.position[1] + from, LAND],
            [at + fit(down ? 1.6 : 1.3), device.position[1]],
          ],
          [own('rotation.0')]: [
            [at, rx - lean, LAND],
            [at + fit(1.45), rx],
          ],
          [own('rotation.1')]: [
            [at, ry - 18, LAND],
            [at + fit(1.6), ry],
          ],
          ...creep('yaw'),
        },
      }
    },
  },
  {
    id: 'lid-open',
    name: 'Lid open',
    description: 'Opens the laptop and wakes the screen.',
    group: 'Entrance',
    needs: 'lid',
    length: 2.4,
    build: ({ now, at, fit, device, own, land }) => {
      const open = device.pose.lid > 60 ? device.pose.lid : 108
      const glow = device.screen.brightness || 1
      return {
        tracks: {
          [own('pose.lid')]: [
            [at, 4, OPENS],
            [at + fit(2.4), open],
          ],
          [own('screen.brightness')]: [
            [at + fit(0.7), 0, 'out'],
            [at + fit(1.5), glow],
          ],
          'camera.pitch': land('camera.pitch', Math.min(85, now.camera.pitch + 9), at + fit(2.4), SETTLE),
        },
      }
    },
  },
  {
    id: 'unfold',
    name: 'Unfold',
    description: 'Opens a foldable flat.',
    group: 'Entrance',
    needs: 'unfold',
    length: 2.2,
    build: ({ now, at, fit, own, land }) => ({
      tracks: {
        [own('pose.unfold')]: [
          [at, 0, [0.5, 0, 0.15, 1]],
          [at + fit(1.8), 1],
        ],
        'camera.yaw': land('camera.yaw', now.camera.yaw - 16, at + fit(2.2), SETTLE),
      },
    }),
  },
  {
    id: 'blur-in',
    name: 'Blur in',
    description: 'Starts out of focus and pulls sharp.',
    group: 'Entrance',
    length: 1.4,
    build: ({ now, at, fit, device, info, aspect, creep, sharpen }) => {
      // The focus point starts most of the way to the lens and travels back to the device.
      const { anchor, radius } = shotFraming(now, aspect)
      const eye = worldToDevice(placed(now, device), resolveCamera(now.camera, anchor, radius, aspect).position)
      const end = at + fit(1.4)
      const pinned = now.focus.target === 'point' && now.focus.deviceId === device.id
      const point: Vec3 = pinned ? now.focus.point : info.anchor
      const tracks: Written = { ...creep('zoom'), ...sharpen(end, 'linear') }
      for (const i of [0, 1, 2]) {
        tracks[`focus.point.${i}`] = [
          [at, lerp(point[i], eye[i], NEARER), SHARPENS],
          [end, point[i]],
        ]
      }
      return { tracks, focus: { enabled: true, mode: 'lens', target: 'point', deviceId: device.id, point } }
    },
  },
]

export const MOVES: MovePreset[] = MOVES_LIST.map(({ id, name, description, group }) => ({
  id,
  name,
  description,
  group,
}))

/** The device where it really is, also when it stands on the ground. */
const placed = (shot: Shot, d: DeviceInstance) => standing(shot).find((s) => s.id === d.id) ?? d

const targetDevice = (shot: Shot, id?: string | null) => shot.devices.find((d) => d.id === id) ?? shot.devices[0]

/** Seconds the slowest timed move takes. */
const LONGEST = 3.4

/** With this much of a shot left or less, a timed move starts from the top instead. */
export const MOVE_ROOM = 0.8

/** Whether keys change anything before a moment. */
const movesBefore = ({ tracks }: Shot, t: number) =>
  Object.values(tracks).some((keys) => keys.some((k, i) => i > 0 && keys[i - 1].t < t && keys[i - 1].v !== k.v))

/**
 * Where a timed move starts for somebody with the playhead at `at`. Until its first key a move holds the picture it
 * starts from, so with nothing else going on before the playhead it starts with the shot.
 */
export const moveStart = (shot: Shot, at: number): number =>
  shot.duration - at > MOVE_ROOM && movesBefore(shot, at) ? at : 0

/** Whether a move makes sense for the device: only laptops have lids. */
export function moveApplies(shot: Shot, id: string, deviceId?: string | null): boolean {
  const move = MOVES_LIST.find((m) => m.id === id)
  const device = targetDevice(shot, deviceId)
  return !!move && !!device && (!move.needs || !!deviceInfo(device.model).pose?.includes(move.needs))
}

/** Shots as they were before a move was written, by the keys they have since. */
const origins = new WeakMap<Tracks, { move: string; before: Shot; after: Shot }>()

/**
 * The shot without a move that is about to be written again, with another length for example. It would land on what it
 * began with itself otherwise. Once somebody has changed a key it is theirs.
 */
function unwritten(shot: Shot, move: string): Shot {
  const known = origins.get(shot.tracks)
  if (known?.move !== move) return shot
  const { before, after } = known
  return {
    ...shot,
    tracks: before.tracks,
    focus: shot.focus === after.focus ? before.focus : shot.focus,
    compositions: shot.compositions === after.compositions ? before.compositions : shot.compositions,
  }
}

/**
 * The shot with a move written into it, in every format it has been composed for. Keys outside the time the move covers
 * are kept.
 */
export function applyMove(now: Shot, id: string, to: MoveTarget): Shot {
  const move = MOVES_LIST.find((m) => m.id === id)
  const target = targetDevice(now, to.deviceId)
  if (!move || !target || !moveApplies(now, id, to.deviceId)) return now
  const name = `${id} ${target.id} ${to.at ?? 0}`
  const shot = unwritten(now, name)
  const after = everywhere(shot, move, target, to)
  origins.set(after.tracks, { move: name, before: shot, after })
  return after
}

/** A move stays the one that can be written again when words were timed to it. */
export function stillWritten(after: Shot, next: Shot): Shot {
  const known = origins.get(after.tracks)
  if (known && next !== after) origins.set(next.tracks, { ...known, after: next })
  return next
}

function everywhere(shot: Shot, move: Move, target: DeviceInstance, to: MoveTarget): Shot {
  const next = moved(shot, move, target.id, to)
  // Two moves of one camera can add up to a third that looks past everything. Then the new one takes over.
  if (move.passes !== undefined && loses(shot, next, to.aspect)) return everywhere(withStillCamera(shot, to.at ?? 0), move, target, to)
  const compositions = shot.compositions.map((c) => {
    const { tracks } = compositionOf(moved(withComposition(shot, c), move, target.id, { ...to, aspect: c.aspect }), c.aspect)
    const apart = isApart(c)
    const camera = Object.entries(tracks).filter(([path]) => path.startsWith('camera.') && apart(path))
    return { ...c, tracks: { ...c.tracks, ...Object.fromEntries(camera) } }
  })
  return compositions.length ? { ...next, compositions } : next
}

/** Seconds a move takes in a shot when it starts at a moment, or null for one that takes all of the shot anyway. */
export function moveLength(shot: Pick<Shot, 'duration'>, id: string, at = 0, wanted?: number): number | null {
  const own = MOVES_LIST.find((m) => m.id === id)?.length
  if (!own) return null
  const room = shot.duration - (shot.duration - at > MOVE_ROOM ? at : 0)
  // Timed moves are written for a comfortable pace and hurry only when there is no room.
  return wanted ? Math.min(room, wanted) : own * Math.min(1, room / LONGEST)
}

function moved(shot: Shot, move: Move, deviceId: string, { aspect, at = 0, fps = 60, length, detail }: MoveTarget): Shot {
  const start = shot.duration - at > MOVE_ROOM ? at : 0
  const pace = move.length ? moveLength(shot, move.id, at, length)! / move.length : 1
  const { duration } = shot
  const now = heldAt(shot, start)
  const device = targetDevice(now, deviceId)
  const { tracks, focus } = move.build({
    now,
    duration,
    at: start,
    fit: (seconds) => seconds * pace,
    device,
    info: deviceInfo(device.model),
    own: (field) => `devices.${deviceId}.${field}`,
    aspect,
    detail,
    land: (path, from, end, curve) => {
      const to = getPath(now, path) as number
      return landing(path, from, to, [start, end, duration], curve, isFree(shot, path, end))
    },
    sharpen: (end, curve) => {
      const { enabled, mode, strength } = shot.focus
      const open = enabled && mode === 'lens'
      const keys: Key[] = [
        [start, strength, curve],
        [end, 0],
      ]
      return open || !strength || !isFree(shot, 'focus.strength') ? {} : ({ 'focus.strength': keys } as Written)
    },
    creep: (field) => {
      const path = `camera.${field}`
      const seconds = duration - start
      if (seconds < REST || !isFree(shot, path)) return {}
      const { yaw, zoom } = now.camera
      const [from, to] = field === 'zoom' ? [zoom / (1 + creepOf('zoom', seconds)), zoom] : [yaw + creepOf('turn', seconds), yaw]
      return {
        [path]: [
          [start, from, 'linear'],
          [duration, to],
        ],
      }
    },
  })
  const known = Object.fromEntries(Object.entries(tracks).filter(([path]) => getPath(shot, path) !== undefined))
  const next = { ...shot, focus: { ...shot.focus, ...focus }, tracks: written(shot.tracks, known, fps) }
  if (move.passes === undefined) return next
  const zoom = steppedBack(shot, next, move.passes, aspect)
  return zoom ? { ...next, tracks: written(next.tracks, { 'camera.zoom': zoom }, fps) } : next
}

const isCamera = (path: string) => path.startsWith('camera.')

/** Whether devices that were wholly in the picture leave it because the camera was animated already. */
const loses = (before: Shot, after: Shot, aspect: number) =>
  Object.keys(before.tracks).some(isCamera) &&
  looks(before).some((t) => reach(coverage(before, aspect, t)) <= 1 && reach(coverage(after, aspect, t)) > 1.02)

/**
 * The animated camera fields that a move took away, because both together would have looked past the devices. One that
 * the move wrote itself before, and does not need any more, is none of them.
 */
export function cameraLost(before: Shot, after: Shot): string[] {
  const from = origins.get(after.tracks)?.before.tracks ?? {}
  const gone = Object.keys(before.tracks).filter((path) => isCamera(path) && from[path] && !after.tracks[path])
  return gone.map((path) => path.slice('camera.'.length))
}

/** The shot with its camera standing where it is at a moment, in every format. */
function withStillCamera(shot: Shot, t: number): Shot {
  const still = (tracks: Tracks) => Object.fromEntries(Object.entries(tracks).filter(([path]) => !isCamera(path)))
  const next = { ...shot, camera: heldAt(shot, t).camera, tracks: still(shot.tracks) }
  const compositions = shot.compositions.map((c) => {
    const { camera } = compositionOf(heldAt(withComposition(shot, c), t), c.aspect)
    return sharedTurn({ ...c, camera, tracks: still(c.tracks) }, next)
  })
  return { ...next, compositions }
}

/**
 * Zoom keys that keep in the picture what was wholly in it, or null when the move does so by itself. A push in starts
 * further out by as much as it takes, so it keeps its strength, and a loop stays there. The others come back to the
 * composition as they pass it, unless their own tilt leaves no room for that.
 */
function steppedBack(before: Shot, after: Shot, passes: number | 'loop', aspect: number): Key[] | null {
  const { duration, camera } = before
  const keep = (times: number[], least: number) =>
    zoomToKeep({ shot: before, aspect }, { shot: after, aspect }, times, least)
  const own = after.tracks['camera.zoom']
  if (own !== before.tracks['camera.zoom']) {
    // A framing that cuts into the device was chosen for what it shows, so it is where the move ends.
    const close = looks(before).every((t) => reach(coverage(before, aspect, t)) > 1)
    const k = close ? 1 / CLOSER : keep(looks(before), 1 / CLOSER)
    return k < 1 ? own.map((key): Key => [key.t, (key.v as number) * k, key.ease]) : null
  }
  // Somebody who animated the zoom already has the last word.
  if (own) return null
  const from = (t: number) => {
    if (passes === 'loop') return keep(looks(before), 0.6)
    const there = passes * duration
    // The zoom has hardly changed a quarter of the way, so that much has to be in the picture too.
    const near = looks(before).filter((look) => Math.abs(look - t) <= Math.abs(there - t) / 4)
    return keep(near.length ? near : [t], 0.6)
  }
  const times = passes === 'loop' ? [0, duration] : [...new Set([0, passes * duration, duration])]
  const keys = times.map((t): Key => [t, camera.zoom * from(t), SINE])
  return keys.some(([, v]) => v !== camera.zoom) ? keys : null
}

/** Tracks with the keys of a move in them, on whole frames. A frame has one key, of what there was before as well. */
function written(tracks: Tracks, move: Written, fps: number): Tracks {
  const merged: Tracks = { ...tracks }
  const apart = 1 / fps - 1e-3
  for (const path in move) {
    const keys = move[path].map(
      ([t, v, curve]): Keyframe => ({
        t: Math.round(t * fps) / fps,
        v: Math.round(v * 1e5) / 1e5,
        ease: curve ?? 'smooth',
      }),
    )
    const single = keys.filter((k, i) => keys[i + 1]?.t !== k.t)
    const [from, to] = [keys[0].t, keys[keys.length - 1].t]
    const kept = (tracks[path] ?? []).filter((k) => k.t < from - apart || k.t > to + apart)
    // What comes or goes within a frame needs the value on either side of it.
    merged[path] = [...kept, ...(single.length > 1 ? single : keys)].sort((a, b) => a.t - b.t)
  }
  return merged
}

/* ------------------------------------------------------ text and pictures */

interface LayerMove extends MovePreset {
  only?: Layer['type']
  /** Written from zero on, for a layer that sits at `y`, which differs from format to format. */
  build(layer: Layer, y: number): Written
}

const LAYER_MOVES_LIST: LayerMove[] = [
  {
    id: 'words',
    name: 'Word by word',
    description: 'The words of a text appear one after the other.',
    group: 'Layer',
    only: 'text',
    build: (layer) => {
      const words = layer.type === 'text' ? layer.text.split(/\s+/).filter(Boolean).length : 1
      return {
        reveal: [
          [0, 0, SINE_OUT],
          [Math.min(2.4, 0.5 + words * 0.16), 1],
        ],
      }
    },
  },
  {
    id: 'fade-rise',
    name: 'Fade and rise',
    description: 'A text or picture fades in while it drifts up into place.',
    group: 'Layer',
    build: ({ opacity }, y) => ({
      opacity: [
        [0, 0, LAND],
        [0.5, opacity || 1],
      ],
      y: [
        [0, y + 0.035, LAND],
        [0.8, y],
      ],
    }),
  },
  {
    id: 'focus-in',
    name: 'Come into focus',
    description: 'A text or picture appears out of a blur.',
    group: 'Layer',
    build: ({ opacity, blur }) => ({
      opacity: [
        [0, 0, LAND],
        [0.45, opacity || 1],
      ],
      blur: [
        [0, Math.min(1, blur + 0.7), LAND],
        [0.9, blur],
      ],
    }),
  },
]

/** Entrances for text, glass and pictures. */
export const LAYER_MOVES: MovePreset[] = LAYER_MOVES_LIST.map(({ id, name, description, group }) => ({
  id,
  name,
  description,
  group,
}))

const layerMove = (id: string, layer: Layer) =>
  LAYER_MOVES_LIST.find((m) => m.id === id && (!m.only || m.only === layer.type))

export const layerMoveApplies = (layer: Layer, id: string) => !!layerMove(id, layer)

/** Seconds a layer has to be there for even the slowest of them to take its time. */
const LONGEST_LAYER = 2.4

/** What leaves is on its way out sooner than it came: the eye is somewhere else by then. */
const LEAVES = 0.7

/** The curve of a movement that runs backwards. */
const reversed = (curve: Ease): Ease => {
  if (Array.isArray(curve)) return [1 - curve[2], 1 - curve[3], 1 - curve[0], 1 - curve[1]]
  return curve === 'in' ? 'out' : curve === 'out' ? 'in' : curve
}

interface Passage {
  /** Height in the frame, which differs from format to format. */
  y: number
  /** When the layer begins to come, or is gone. */
  at: number
  /** The most seconds it may take. */
  room: number
  /** Takes it away the way it would have come. */
  out: boolean
  fps: number
}

export type LayerWay = 'fade' | 'fade-rise' | 'words' | 'focus-in'

const fade = ({ opacity }: Layer): Written => ({
  opacity: [
    [0, 0],
    [0.5, opacity || 1],
  ],
})

/** Keyframes that bring a layer into the picture or take it away. */
export function layerKeys(way: LayerWay, layer: Layer, { y, at, room, out, fps }: Passage): Tracks {
  const build = layerMove(way, layer)?.build ?? fade
  const move = build(layer, y)
  const own = Math.max(...Object.values(move).flatMap((keys) => keys.map(([t]) => t)))
  // Half of a short time is for coming, and what goes gets as much of the rest as it needs.
  const pace = Math.min(1, room / Math.min(LONGEST_LAYER, own * 2)) * (out ? LEAVES : 1)
  const timed = Object.entries(move).map(([field, keys]): [string, Key[]] => {
    if (!out) return [field, keys.map(([t, v, curve]) => [at + t * pace, v, curve])]
    // A curve belongs to the key before it, which is the one after it when time runs the other way.
    return [field, keys.map(([t, v], i): Key => [at - t * pace, v, i ? reversed(keys[i - 1][2] ?? 'smooth') : undefined]).reverse()]
  })
  return written({}, Object.fromEntries(timed.map(([field, keys]) => [`layers.${layer.id}.${field}`, keys])), fps)
}
