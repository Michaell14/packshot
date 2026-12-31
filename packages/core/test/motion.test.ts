import { describe, expect, it } from 'vitest'
import {
  type Camera,
  type DeviceInput,
  type Fit,
  type Keyframe,
  type MotionFraming,
  type MotionRegion,
  type Project,
  type Shot,
  type ShotInput,
  type Vec3,
  EASES,
  MOTION_STYLES,
  MOVES,
  Shot as ShotSchema,
  LAYER_MOVES,
  type TextLayer,
  applyLayerMove,
  applyMove,
  layerMoveApplies,
  autoMotion,
  coverage,
  createProject,
  createShot,
  deviceToWorld,
  ease,
  evaluateShot,
  fitEase,
  groundHeight,
  handles,
  isMotionPath,
  keepComposed,
  lowest,
  motionLength,
  motionStops,
  moveApplies,
  moveLength,
  projectRegion,
  reach,
  resolveCamera,
  sampleKeys,
  settledAt,
  shotFraming,
  type Plan,
  changedByHand,
  withAutoMotion,
  withHandwork,
  withoutAnimation,
  worldToDevice,
} from '../src'

/* ----------------------------------------------------------------- set-up */

interface Screen {
  width: number
  height: number
  /** Degrees the screen leans back inside the device, like a laptop lid. */
  lean?: number
}
type Uv = [x: number, y: number, w: number, h: number]

/** What the engine's `region()` returns, for a flat screen centred on its device. */
function onScreen(shot: Shot, screen: Screen, [x, y, w, h]: Uv, hold = 1): MotionRegion {
  const d = shot.devices[0]
  const c = Math.cos(((screen.lean ?? 0) * Math.PI) / 180)
  const s = Math.sin(((screen.lean ?? 0) * Math.PI) / 180)
  const at = (u: number, v: number) => {
    const [px, py] = [(u - 0.5) * screen.width, (0.5 - v) * screen.height]
    return deviceToWorld(d, [px, py * c + 0.04 * s, 0.04 * c - py * s])
  }
  const direction = (p: Vec3) =>
    deviceToWorld(d, p).map((v, i) => (v - d.position[i]) / d.scale) as Vec3
  return {
    center: at(x + w / 2, y + h / 2),
    normal: direction([0, s, c]),
    up: direction([0, c, -s]),
    width: w * screen.width * d.scale,
    height: h * screen.height * d.scale,
    hold,
    deviceId: d.id,
    screen: { center: at(0.5, 0.5), width: screen.width * d.scale, height: screen.height * d.scale },
  }
}

interface Scene {
  screen: Screen
  device?: DeviceInput
  areas: Uv[]
  aspect?: number
  shot?: ShotInput
  floor?: number
}

const PHONE: Screen = { width: 0.68, height: 1.48 }
const WIDE: Screen = { width: 2.8, height: 1.75 }

const SCENES: Record<string, Scene> = {
  'a wide screen': {
    screen: WIDE,
    areas: [
      [0.18, 0.1, 0.2, 0.15],
      [0.7, 0.3, 0.25, 0.4],
      [0.2, 0.7, 0.4, 0.25],
    ],
  },
  'a portrait phone in a landscape frame': {
    screen: PHONE,
    areas: [
      [0.05, 0.05, 0.9, 0.12],
      [0.1, 0.4, 0.8, 0.5],
      [0.7, 0.9, 0.25, 0.08],
    ],
  },
  'a wide screen in a portrait frame': {
    screen: WIDE,
    aspect: 0.5625,
    areas: [
      [0.1, 0.2, 0.5, 0.2],
      [0.6, 0.5, 0.2, 0.4],
    ],
  },
  'a tilted device': {
    screen: PHONE,
    device: { rotation: [-24, 38, 14], position: [0.4, 0.2, -0.3], scale: 1.4 },
    areas: [
      [0.1, 0.1, 0.8, 0.2],
      [0.1, 0.6, 0.5, 0.15],
    ],
  },
  'a leaning laptop lid above a desk': {
    screen: { ...WIDE, lean: 20 },
    floor: -1.05,
    areas: [
      [0, 0, 0.3, 0.2],
      [0.55, 0.75, 0.45, 0.25],
    ],
  },
  'a phone lying on its back': {
    screen: PHONE,
    device: { rotation: [-90, 0, 0] },
    floor: -0.05,
    areas: [
      [0.1, 0.1, 0.8, 0.2],
      [0.1, 0.7, 0.8, 0.2],
    ],
  },
  'areas in every corner': {
    screen: WIDE,
    areas: [
      [0, 0, 0.2, 0.2],
      [0.8, 0, 0.2, 0.2],
      [0.8, 0.8, 0.2, 0.2],
      [0, 0.8, 0.2, 0.2],
    ],
  },
}

function setUp(scene: Scene, style = 'glide', motion: ShotInput['motion'] = {}) {
  const shot = createShot({
    duration: 12,
    camera: { yaw: 20, pitch: 8, zoom: 0.9 },
    ...scene.shot,
    devices: [{ id: 'd', model: 'slab', ...scene.device }],
    motion: { style, ...motion },
  })
  const framing: MotionFraming = { ...shotFraming(shot, scene.aspect ?? 1.6), floor: scene.floor }
  const regions = scene.areas.map((a) => onScreen(shot, scene.screen, a))
  return { shot, framing, regions }
}

const extent = (cam: Camera, framing: MotionFraming, region: MotionRegion) => {
  const b = projectRegion(cam, framing, region)
  return { size: Math.max(b.right - b.left, b.top - b.bottom) / 2, box: b }
}
const cameraAt = (shot: Shot, t: number) => evaluateShot(shot, t).camera
const positionAt = (shot: Shot, f: MotionFraming, t: number) =>
  resolveCamera(cameraAt(shot, t), f.anchor, f.radius, f.aspect, t).position
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

const styles = MOTION_STYLES.map((s) => s.id)

/* ------------------------------------------------------------------ curves */

describe('fitEase', () => {
  it.each(['linear', 'smooth', 'in', 'out', 'expo', 'back'])('recovers the handles of %s', (name) => {
    const curve = fitEase(EASES[name])
    for (let x = 0; x <= 1; x += 0.02) expect(ease(curve, x)).toBeCloseTo(EASES[name](x), 2)
  })

  it('keeps end speeds exact', () => {
    const [x1, y1, x2, y2] = fitEase((x) => x * x * (3 - 2 * x) + x * (1 - x) ** 2, [1, 0])
    expect(y1 / x1).toBeCloseTo(1, 2)
    expect(y2).toBeCloseTo(1, 9)
    expect(x2).toBeLessThan(1)
  })

  it('describes constant speed as a straight line', () => {
    const line = handles(1, 1)
    for (const x of [0.1, 0.5, 0.8]) expect(ease(line, x)).toBeCloseTo(x, 4)
  })
})

/* ------------------------------------------------------------- auto-motion */

describe('auto-motion', () => {
  it.each(styles)('%s has one key on a frame, however little time there is', (style) => {
    for (const duration of [0.3, 0.7, 0.8, 1.1])
      for (const fps of [12, 60]) {
        const scene = { ...SCENES['areas in every corner'], shot: { duration } }
        const { shot, framing, regions } = setUp(scene, style)
        for (const [path, keys] of Object.entries(autoMotion(shot, { ...framing, fps }, regions))) {
          expect(keys.every((k) => Number.isFinite(k.v)), `${path} in ${duration} s at ${fps} fps`).toBe(true)
          for (let i = 1; i < keys.length; i++) expect(keys[i].t, `${path} in ${duration} s`).toBeGreaterThan(keys[i - 1].t)
        }
      }
  })

  it('offers at least six styles with names and descriptions', () => {
    expect(styles.length).toBeGreaterThanOrEqual(6)
    expect(new Set(styles).size).toBe(styles.length)
    for (const s of MOTION_STYLES) expect(s.name && s.description).toBeTruthy()
  })

  describe.each(Object.keys(SCENES))('with %s', (name) => {
    it.each(styles)('%s frames every area at the requested size', (style) => {
      for (const fill of [0.5, 0.75]) {
        const { shot, framing, regions } = setUp(SCENES[name], style, { fill })
        const out = withAutoMotion(shot, framing, regions)
        motionStops(shot, framing, regions).forEach(({ from, to }, i) => {
          const middle = extent({ ...cameraAt(out, (from + to) / 2), shake: 0 }, framing, regions[i])
          expect(middle.size).toBeGreaterThan(fill * 0.95)
          expect(middle.size).toBeLessThan(fill * 1.05)
          for (const t of [from, to]) {
            const { size, box } = extent({ ...cameraAt(out, t), shake: 0 }, framing, regions[i])
            expect(Math.abs(size / fill - 1)).toBeLessThan(0.08)
            // All of it, not just the right size.
            expect(Math.min(box.left, box.bottom)).toBeGreaterThan(-1.001)
            expect(Math.max(box.right, box.top)).toBeLessThan(1.001)
          }
        })
      }
    })

    it.each(styles)('%s stays a valid, smooth, editable move', (style) => {
      const { shot, framing, regions } = setUp(SCENES[name], style)
      const out = withAutoMotion(shot, framing, regions)
      expect(ShotSchema.safeParse(out).error).toBeUndefined()
      for (const keys of Object.values(out.tracks)) {
        keys.forEach((k, i) => {
          expect(k.t * 60).toBeCloseTo(Math.round(k.t * 60), 6)
          expect(k.t).toBeLessThanOrEqual(shot.duration)
          if (i) expect(k.t).toBeGreaterThan(keys[i - 1].t)
        })
        // Sparse enough to work with by hand.
        expect(keys.length).toBeLessThanOrEqual(6 * (regions.length + 1) + 2)
      }
      let last = positionAt(out, framing, 0)
      for (let t = 1 / 60; t <= shot.duration; t += 1 / 60) {
        const next = positionAt(out, framing, t)
        expect(distance(next, last)).toBeLessThan(distance(next, framing.anchor) * 0.35)
        if (framing.floor !== undefined) expect(next[1]).toBeGreaterThan(framing.floor)
        last = next
      }
    })
  })

  it('opens on the composition of the shot and can return to it', () => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    const loop = withAutoMotion(shot, framing, regions)
    const stay = withAutoMotion(shot, framing, regions, { pullOut: false })
    for (const field of ['yaw', 'pitch', 'roll', 'zoom', 'panX', 'panY', 'panZ', 'lens'] as const) {
      expect(cameraAt(loop, 0)[field]).toBeCloseTo(shot.camera[field], 4)
      expect(cameraAt(loop, shot.duration)[field]).toBeCloseTo(shot.camera[field], 4)
    }
    expect(extent(cameraAt(stay, shot.duration), framing, regions[2]).size).toBeGreaterThan(0.65)
    expect([loop, stay].map((s) => s.motion.pullOut)).toEqual([true, false])
    // The choice is part of the shot: planning again without options keeps it.
    expect(withAutoMotion(stay, framing, regions).tracks).toEqual(stay.tracks)
  })

  describe('what was corrected by hand', () => {
    const scene = SCENES['a wide screen']
    /** The move for some of the areas, by their place in the scene, with one of them somewhere else. */
    const plan = (ids: number[], moved?: { id: number; to: Uv }, hold = 1): Plan => {
      const { shot, framing } = setUp(scene)
      const regions = ids.map((i) => onScreen(shot, scene.screen, moved?.id === i ? moved.to : scene.areas[i], i ? 1 : hold))
      return {
        tracks: withAutoMotion(shot, framing, regions).tracks,
        areas: ids.map((i) => ({ id: `a${i}` })),
        stops: motionStops(shot, framing, regions),
        duration: shot.duration,
      }
    }
    const value = (tracks: Shot['tracks'], path: string, t: number) => sampleKeys(tracks[path], t, path) as number
    /** Turned a little and closer while the camera rests on the last area. */
    const corrected = (was: Plan) => {
      const { from, to } = was.stops[2]
      const during = (t: number) => t > from - 0.4 && t < to + 0.4
      const change = (path: string, by: (v: number) => number) =>
        was.tracks[path].map((k) => (during(k.t) ? { ...k, v: by(k.v as number) } : k))
      return { ...was.tracks, 'camera.yaw': change('camera.yaw', (v) => v + 9), 'camera.zoom': change('camera.zoom', (v) => v * 1.2) }
    }
    const middle = (p: Plan, i: number) => (p.stops[i].from + p.stops[i].to) / 2
    const turnedBy = (tracks: Shot['tracks'], was: Plan, i: number) =>
      value(tracks, 'camera.yaw', middle(was, i)) - value(was.tracks, 'camera.yaw', middle(was, i))

    it('is told apart from the plan', () => {
      const was = plan([0, 1, 2])
      expect(changedByHand(was.tracks, was)).toEqual([])
      expect(changedByHand(corrected(was), was).sort()).toEqual(['camera.yaw', 'camera.zoom'])
    })

    it('stays with its area when another one moves, and comes later when that rests longer', () => {
      const was = plan([0, 1, 2])
      for (const next of [plan([0, 1, 2], { id: 0, to: [0.3, 0.2, 0.2, 0.15] }), plan([0, 1, 2], undefined, 2.5)]) {
        const out = withHandwork(next, corrected(was), was)
        const [there, other] = [middle(next, 2), middle(next, 0)]
        expect(value(out, 'camera.yaw', there) - value(next.tracks, 'camera.yaw', there)).toBeCloseTo(turnedBy(corrected(was), was, 2), 1)
        expect(value(out, 'camera.zoom', there) / value(next.tracks, 'camera.zoom', there)).toBeCloseTo(1.2, 2)
        expect(value(out, 'camera.yaw', other)).toBeCloseTo(value(next.tracks, 'camera.yaw', other), 1)
        expect(out['camera.panX']).toEqual(next.tracks['camera.panX'])
      }
    })

    it('stays with its area when another one comes or goes', () => {
      for (const [from, to] of [[[0, 1, 2], [0, 2]], [[0, 2, 1], [0, 2]]] as const) {
        const [was, next] = [plan([...from]), plan([...to])]
        const at = from.indexOf(2)
        const { from: a, to: b } = was.stops[at]
        const tracks = {
          ...was.tracks,
          'camera.yaw': was.tracks['camera.yaw'].map((k) => (k.t > a - 0.6 && k.t < b + 0.6 ? { ...k, v: (k.v as number) + 9 } : k)),
        }
        const there = middle(next, 1)
        const out = withHandwork(next, tracks, was)
        expect(Math.abs(value(out, 'camera.yaw', there) - value(next.tracks, 'camera.yaw', there) - turnedBy(tracks, was, at))).toBeLessThan(1)
      }
    })

    it('can be a key more, a key less, or a field without its animation', () => {
      const was = plan([0, 1, 2])
      const next = plan([0, 1, 2], { id: 0, to: [0.3, 0.2, 0.2, 0.15] })
      const extra = { t: middle(was, 1) + 0.13, v: 77, ease: 'linear' as const }
      const { 'camera.pitch': _, ...tracks } = was.tracks
      const out = withHandwork(next, { ...tracks, 'camera.yaw': [...was.tracks['camera.yaw'], extra].sort((a, b) => a.t - b.t) }, was)
      expect(out['camera.pitch']).toBeUndefined()
      expect(out['camera.yaw']).toHaveLength(next.tracks['camera.yaw'].length + 1)
      expect(Math.max(...out['camera.yaw'].map((k) => k.v as number))).toBeGreaterThan(50)
      // The same plan at other times has a counterpart for every key.
      const less = withHandwork(was, { ...was.tracks, 'camera.yaw': was.tracks['camera.yaw'].toSpliced(2, 1) }, was)
      expect(less['camera.yaw']).toHaveLength(was.tracks['camera.yaw'].length - 1)
    })
  })

  it('plans the same move twice, and keeps an opening frame changed by hand', () => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    const once = withAutoMotion(shot, framing, regions)
    expect(withAutoMotion(once, framing, regions).tracks).toEqual(once.tracks)
    const turned = structuredClone(once)
    turned.tracks['camera.yaw'][0].v = -40
    const again = withAutoMotion(turned, framing, regions)
    expect(cameraAt(again, 0).yaw).toBeCloseTo(-40, 4)
    expect(cameraAt(again, shot.duration).yaw).toBeCloseTo(-40, 4)
  })

  it('opens each format on the angle it has, and turns them all with the one the shot was made in', () => {
    const { areas: marked } = SCENES['a wide screen']
    const areas = marked.map(([x, y, w, h], i) => ({ id: `${i}`, deviceId: 'd', x, y, w, h }))
    const { shot, framing, regions } = setUp(SCENES['a wide screen'], 'glide', { areas })
    const around: Fit = (s, from, to) => {
      const by = to < 1 && from > 1 ? 20 : 0
      const keys = s.tracks['camera.yaw'].map((k) => ({ ...k, v: (k.v as number) + by }))
      return { ...s, camera: { ...s.camera, yaw: s.camera.yaw + by }, tracks: { ...s.tracks, 'camera.yaw': keys } }
    }
    const project = createProject({ canvas: { width: 1600, height: 1000 }, shots: [shot] })
    const tall = { ...project.canvas, width: 1000, height: 1600 }
    const plan = (p: Project, s: Shot): Project => keepComposed(p, { ...p, shots: [withAutoMotion(s, framing, regions)] }, around)
    const go = (p: Project, canvas: Project['canvas']) => keepComposed(p, { ...p, canvas }, around)
    const yaw = (p: Project) => evaluateShot(p.shots[0], 0).camera.yaw

    const upright = go(plan(project, shot), tall)
    const planned = plan(upright, upright.shots[0])
    expect(yaw(planned)).toBeCloseTo(shot.camera.yaw + 20)
    const placed = { ...planned, shots: planned.shots.map((s) => ({ ...s, fitted: false })) }
    const back = go(placed, project.canvas)
    const home = plan(back, back.shots[0])
    expect(yaw(home)).toBeCloseTo(shot.camera.yaw)

    const [now] = home.shots
    const { 'camera.yaw': keys } = now.tracks
    const turned = { ...now, tracks: { ...now.tracks, 'camera.yaw': keys.with(0, { ...keys[0], v: shot.camera.yaw - 15 }) } }
    const again = plan(home, turned)
    expect(yaw(again)).toBeCloseTo(shot.camera.yaw - 15)
    expect(yaw(go(again, tall))).toBeCloseTo(shot.camera.yaw + 5)
  })

  it('zooms at an even pace by ratio', () => {
    const { shot, framing, regions } = setUp({ screen: WIDE, areas: [[0.45, 0.45, 0.1, 0.1]] }, 'front')
    const out = withAutoMotion(shot, framing, regions)
    const [{ from, to }] = motionStops(shot, framing, regions)
    const [near, far] = [cameraAt(out, from).zoom, shot.camera.zoom]
    expect(near / far).toBeGreaterThan(5)
    // Halfway by ratio should come at the same point going in as pulling out.
    const half = Math.sqrt(near * far)
    const crossing = (a: number, b: number) => {
      const wide = cameraAt(out, a).zoom < half
      let t = a
      while (t < b && cameraAt(out, t).zoom < half === wide) t += 0.005
      return (t - a) / (b - a)
    }
    const keys = out.tracks['camera.zoom'].map((k) => k.t)
    const goingIn = crossing(keys[1], from)
    const pullingOut = crossing(to, keys.at(-2)!)
    expect(Math.abs(goingIn - pullingOut)).toBeLessThan(0.05)
  })

  it('never jolts: speed is continuous across keys', () => {
    for (const style of ['glide', 'macro', 'orbit']) {
      const { shot, framing, regions } = setUp(SCENES['a wide screen'], style)
      const { tracks } = withAutoMotion(shot, framing, regions)
      const at = (t: number, path: string) => evaluateShot({ ...shot, tracks }, t).camera[path as 'yaw']
      for (const path of ['yaw', 'pitch', 'zoom', 'panX', 'panY']) {
        const keys = tracks[`camera.${path}`]
        const span = Math.max(...keys.map((k) => k.v as number)) - Math.min(...keys.map((k) => k.v as number))
        for (const k of keys.slice(1, -1)) {
          const e = 2e-3
          const before = (at(k.t, path) - at(k.t - e, path)) / e
          const after = (at(k.t + e, path) - at(k.t, path)) / e
          expect(Math.abs(after - before) / span, `${style} ${path} at ${k.t}`).toBeLessThan(0.25)
        }
      }
    }
  })

  it('moves in arcs', () => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    const out = withAutoMotion(shot, framing, regions)
    const [a, b] = motionStops(shot, framing, regions)
    const [p, q] = [positionAt(out, framing, a.to), positionAt(out, framing, b.from)]
    const chord = distance(p, q)
    let off = 0
    for (let k = 0.1; k < 1; k += 0.1) {
      const m = positionAt(out, framing, a.to + (b.from - a.to) * k)
      const along = p.reduce((sum, v, i) => sum + (m[i] - v) * (q[i] - v), 0) / chord ** 2
      off = Math.max(off, distance(m, p.map((v, i) => v + (q[i] - v) * along) as Vec3))
    }
    expect(off / chord).toBeGreaterThan(0.1)
  })

  it('gives every style its own character', () => {
    const run = (style: string) => {
      const { shot, framing, regions } = setUp(SCENES['a wide screen'], style)
      const out = withAutoMotion(shot, framing, regions)
      const stops = motionStops(shot, framing, regions)
      const path = Array.from({ length: 60 }, (_, i) => cameraAt(out, (i / 59) * shot.duration))
      return { out, stops, path, natural: motionLength(shot, framing, regions) }
    }
    const all = Object.fromEntries(styles.map((s) => [s, run(s)]))
    const differ = (a: Camera[], b: Camera[]) =>
      Math.sqrt(a.reduce((s, x, i) => s + (x.yaw - b[i].yaw) ** 2 + (x.pitch - b[i].pitch) ** 2, 0) / a.length)
    for (const a of styles)
      for (const b of styles) if (a < b) expect(differ(all[a].path, all[b].path)).toBeGreaterThan(3)

    const middle = ({ out, stops }: ReturnType<typeof run>, i: number) =>
      cameraAt(out, (stops[i].from + stops[i].to) / 2)
    expect(all.punch.natural).toBeLessThan(all.glide.natural * 0.85)
    expect(all.macro.natural).toBeGreaterThan(all.glide.natural)
    expect(middle(all.front, 1).yaw).toBeCloseTo(0, 3)
    expect(middle(all.macro, 1).lens).toBeGreaterThan(90)
    expect(middle(all.flyover, 1).lens).toBeLessThan(40)
    expect(middle(all.flyover, 1).pitch).toBeLessThan(-15)
    expect(all.handheld.path[0].shake).toBeGreaterThan(0.2)
    // An orbit keeps turning, one way, through every rest.
    all.orbit.path.forEach((c, i) => i && expect(c.yaw).toBeLessThan(all.orbit.path[i - 1].yaw))
  })

  it('leans further with more drama and not at all without', () => {
    const lean = (drama: number) => {
      const { shot, framing, regions } = setUp(SCENES['a wide screen'], 'glide', { drama })
      const out = withAutoMotion(shot, framing, regions)
      const [{ from, to }] = motionStops(shot, framing, regions)
      return Math.abs(cameraAt(out, (from + to) / 2).yaw)
    }
    expect(lean(0)).toBeCloseTo(0, 3)
    expect(lean(1)).toBeGreaterThan(lean(0.5) * 1.6)
  })

  it('keeps thin areas in the corners in frame at the steepest angles', () => {
    const corners: Uv[] = [[0, 0, 0.2, 0.08], [0.8, 0, 0.2, 0.08], [0, 0.92, 0.2, 0.08], [0.8, 0.92, 0.2, 0.08]]
    for (const area of corners) {
      for (const style of styles) {
        const { shot, framing, regions } = setUp({ screen: WIDE, areas: [area], aspect: 16 / 9 }, style, { drama: 1 })
        const out = withAutoMotion(shot, framing, regions)
        const [{ from, to }] = motionStops(shot, framing, regions)
        for (const t of [from, (from + to) / 2, to]) {
          const { size, box } = extent({ ...cameraAt(out, t), shake: 0 }, framing, regions[0])
          expect(size, `${style} ${area}`).toBeGreaterThan(0.6)
          expect(Math.min(box.left, box.bottom)).toBeGreaterThan(-1.001)
          expect(Math.max(box.right, box.top)).toBeLessThan(1.001)
        }
      }
    }
  })

  it('pulls focus to each area just after the camera', () => {
    const { shot, framing, regions } = setUp(SCENES['a tilted device'])
    const out = withAutoMotion(shot, framing, regions)
    expect(out.focus).toMatchObject({ enabled: true, mode: 'lens', target: 'point', deviceId: 'd' })
    const stops = motionStops(shot, framing, regions)
    stops.forEach(({ from, to }, i) => {
      const { point } = evaluateShot(out, from + (to - from) * 0.6).focus
      worldToDevice(shot.devices[0], regions[i].center).forEach((v, axis) => expect(point[axis]).toBeCloseTo(v, 3))
    })
    const arrival = (path: string) => out.tracks[path].map((k) => k.t).find((t) => t >= stops[0].from - 1e-6)!
    expect(arrival('focus.point.1')).toBeGreaterThan(stops[0].from)
    expect(arrival('focus.point.1') - stops[0].from).toBeLessThan(0.4)
  })

  it('opens and ends sharp on the screen, not on what the camera turns around', () => {
    // A lid that stands well behind the middle of the laptop.
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    const back = (r: MotionRegion): MotionRegion => {
      const away = (p: Vec3): Vec3 => [p[0], p[1], p[2] - 1]
      return { ...r, center: away(r.center), screen: { ...r.screen!, center: away(r.screen!.center) } }
    }
    const out = withAutoMotion(shot, framing, regions.map(back))
    for (const t of [0, out.duration]) {
      const { focus } = evaluateShot(out, t)
      const [x, y, z] = deviceToWorld(shot.devices[0], focus.point).map((v, i) => v - back(regions[0]).screen!.center[i])
      const { normal, up, screen } = back(regions[0])
      expect(x * normal[0] + y * normal[1] + z * normal[2]).toBeCloseTo(0, 3)
      expect(Math.abs(x * up[0] + y * up[1] + z * up[2])).toBeLessThanOrEqual(screen!.height * 0.3 + 1e-3)
      expect(focus.range).toBeGreaterThan(0)
    }
    // Up close the blur is part of the picture.
    const near = withAutoMotion({ ...shot, camera: { ...shot.camera, zoom: 5 } }, framing, regions.map(back))
    expect(evaluateShot(near, 0).focus.range).toBe(shot.focus.range)
  })

  it('rests for as long as asked, and squeezes only when it must', () => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    const held = regions.map((r, i) => ({ ...r, hold: 0.5 + i }))
    motionStops({ ...shot, duration: 14 }, framing, held).forEach(({ from, to }, i) => {
      expect(to - from).toBeCloseTo(held[i].hold, 1)
    })
    const short = { ...shot, duration: 1.5 }
    const stops = motionStops(short, framing, held)
    expect(stops.at(-1)!.to).toBeLessThan(1.5)
    expect(ShotSchema.safeParse(withAutoMotion(short, framing, held)).success).toBe(true)
  })

  /** Areas of a wide screen with a time for each, or none. */
  const timed = (times: (number | null)[], duration = 12, style = 'glide', motion: ShotInput['motion'] = {}) => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'], style, motion)
    return { shot: { ...shot, duration }, framing: { ...framing, fps: 30 }, regions: regions.slice(0, times.length).map((r, i) => ({ ...r, at: times[i] })) }
  }

  it.each(styles)('%s reaches an area by the second it is given', (style) => {
    const { shot, framing, regions } = timed([4.5, 8.2], 12, style)
    const out = withAutoMotion(shot, framing, regions)
    expect(ShotSchema.safeParse(out).error).toBeUndefined()
    const stops = motionStops(shot, framing, regions)
    expect(stops.map((s) => s.from)).toEqual([4.5, 8.2])
    for (const [i, { from, to, hurried }] of stops.entries()) {
      expect(hurried).toBe(false)
      expect(to - from).toBeGreaterThanOrEqual(0.99)
      const { size, box } = extent(cameraAt(out, from), framing, regions[i])
      expect(size).toBeGreaterThan(shot.motion.fill * 0.85)
      expect(size).toBeLessThan(shot.motion.fill * 1.15)
      expect(Math.max(-box.left, box.right, -box.bottom, box.top)).toBeLessThan(1.05)
    }
    // It has not left yet a while before, and is back by the end.
    expect(cameraAt(out, 0.5).zoom / shot.camera.zoom).toBeCloseTo(1, 1)
    expect(cameraAt(out, 12).zoom).toBeCloseTo(shot.camera.zoom, 3)
  })

  it('shows the whole picture between areas that are far apart', () => {
    const { shot, framing, regions } = timed([3, 14], 20)
    const out = withAutoMotion(shot, framing, regions)
    expect(cameraAt(out, 8).zoom / shot.camera.zoom).toBeCloseTo(1, 1)
    expect(motionStops(shot, framing, regions)[0].to).toBeCloseTo(4, 1)
  })

  it('says which move is too short, and still arrives in time', () => {
    const { shot, framing, regions } = timed([4, 5.4, 9])
    const [first, second, third] = motionStops(shot, framing, regions)
    expect([first.hurried, second.hurried, third.hurried]).toEqual([false, true, false])
    expect(second.from).toBeCloseTo(5.4, 1)
    // With no gap at all the rest before it gives way.
    const [before, after] = motionStops(shot, framing, timed([4, 4.5]).regions)
    expect(after.from - before.to).toBeCloseTo(0.3, 1)
    expect(ShotSchema.safeParse(withAutoMotion(shot, framing, timed([0, 0, 0]).regions)).error).toBeUndefined()
  })

  it('leaves out what comes after the end, and stays where there is no time to go back', () => {
    const { shot, framing, regions } = timed([2, 9], 6)
    expect(cameraAt(withAutoMotion(shot, framing, regions), 6).zoom).toBeCloseTo(shot.camera.zoom, 3)
    expect(motionStops(shot, framing, regions)[1]).toEqual({ from: 9, to: 10, hurried: false })
    const late = timed([4.8], 6)
    const out = withAutoMotion(late.shot, late.framing, late.regions)
    expect(extent(cameraAt(out, 6), late.framing, late.regions[0]).size).toBeGreaterThan(0.6)
    // Nothing to see at all is a still picture.
    const none = timed([9], 6)
    expect(cameraAt(withAutoMotion(none.shot, none.framing, none.regions), 3).zoom).toBeCloseTo(shot.camera.zoom, 1)
  })

  it('puts an area without a time after the one before it', () => {
    const { shot, framing, regions } = timed([5, null])
    const [first, second] = motionStops(shot, framing, regions)
    expect(second.from).toBeGreaterThan(first.to + 0.5)
    expect(motionLength(shot, framing, regions)).toBeGreaterThan(second.to)
  })

  it('knows how long a shot should be', () => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    expect(motionLength(shot, framing, [])).toBe(0)
    const one = motionLength(shot, framing, regions.slice(0, 1))
    expect(motionLength(shot, framing, regions)).toBeGreaterThan(one + 2)
    expect(motionLength(shot, framing, regions.slice(0, 1), { pullOut: false })).toBeLessThan(one)
  })

  it('copes with a dot and with an area bigger than the screen', () => {
    for (const area of [[0.5, 0.5, 0.0005, 0.0005], [-1, -1, 3, 3]] as Uv[]) {
      const { shot, framing, regions } = setUp({ screen: PHONE, areas: [area] })
      const out = withAutoMotion(shot, framing, regions)
      expect(ShotSchema.safeParse(out).error).toBeUndefined()
      for (const k of out.tracks['camera.zoom']) expect(k.v).toBeLessThanOrEqual(33)
    }
  })

  it('replaces only its own tracks, and cleans up after itself', () => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    shot.tracks = {
      'devices.d.screen.scroll': [{ t: 0, v: 0, ease: 'smooth' }],
      'camera.yaw': [{ t: 0, v: 99, ease: 'smooth' }],
    }
    const out = withAutoMotion(shot, framing, regions)
    expect(out.tracks['devices.d.screen.scroll']).toBe(shot.tracks['devices.d.screen.scroll'])
    expect(out.tracks['camera.yaw'][0].v).not.toBe(99)
    const cleared = withAutoMotion(out, framing, [])
    expect(Object.keys(cleared.tracks)).toEqual(['devices.d.screen.scroll'])
    expect(cleared.focus.target).toBe('auto')
    expect(isMotionPath('camera.zoom') && isMotionPath('focus.point.2')).toBe(true)
    expect(isMotionPath('devices.d.pose.lid')).toBe(false)
  })

  it('leaves lens blur off once someone turned it off', () => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    const first = withAutoMotion(shot, framing, regions)
    const off = { ...first, focus: { ...first.focus, enabled: false } }
    expect(withAutoMotion(off, framing, regions).focus.enabled).toBe(false)
  })

  it('returns nothing without areas', () => {
    const { shot, framing } = setUp(SCENES['a wide screen'])
    expect(autoMotion(shot, framing, [])).toEqual({})
  })

  it('waits for moving devices before measuring', () => {
    const shot = createShot({ duration: 5 })
    expect(settledAt(shot)).toBe(0)
    shot.tracks = {
      'devices.x.pose.lid': [{ t: 0, v: 0, ease: 'smooth' }, { t: 2, v: 100, ease: 'smooth' }],
      'devices.x.screen.scroll': [{ t: 4, v: 1, ease: 'smooth' }],
    }
    expect(settledAt(shot)).toBe(2)
  })
})

/* ------------------------------------------------------------------- moves */

describe('moves', () => {
  const shot = createShot({
    duration: 6,
    devices: [{ id: 'd', model: 'slab', position: [0.2, 0.1, 0], rotation: [0, 15, 0] }],
    camera: { yaw: 18, pitch: 6, zoom: 1.1 },
  })
  const usable = MOVES.map((m) => m.id).filter((id) => moveApplies(shot, id))

  it('offers lids and folds only to devices that have them', () => {
    expect(moveApplies(shot, 'lid-open')).toBe(false)
    expect(moveApplies(shot, 'unfold')).toBe(false)
    expect(usable).toContain('push-in')
    expect(applyMove(shot, 'lid-open', { aspect: 1.6 })).toBe(shot)
    expect(applyMove(shot, 'nonsense', { aspect: 1.6 })).toBe(shot)
  })

  it.each(usable)('%s writes valid keyframes that visibly move', (id) => {
    const out = applyMove(shot, id, { aspect: 1.6 })
    expect(ShotSchema.safeParse(out).error).toBeUndefined()
    const tracks = Object.values(out.tracks)
    expect(tracks.length).toBeGreaterThan(0)
    for (const keys of tracks) {
      expect(new Set(keys.map((k) => k.v)).size).toBeGreaterThan(1)
      expect(keys.at(-1)!.t).toBeLessThanOrEqual(6)
      keys.forEach((k, i) => i && expect(k.t).toBeGreaterThan(keys[i - 1].t))
    }
  })

  it.each(MOVES.map((m) => m.id))('%s has one key on a frame, whatever was there and however short the shot is', (id) => {
    const key = (t: number, v: number): Keyframe => ({ t, v, ease: 'smooth' })
    for (const duration of [0.705, 1.2, 2.885, 4.286]) {
      const old = [key(0.004, 0.7), key(duration / 2, 0.8), key(duration - 0.003, 0.7)]
      const tracks = Object.fromEntries(['zoom', 'yaw', 'panX'].map((field) => [`camera.${field}`, old]))
      const out = applyMove({ ...shot, duration, tracks }, id, { aspect: 1.6 })
      for (const [path, keys] of Object.entries(out.tracks))
        for (let i = 1; i < keys.length; i++) expect(keys[i].t - keys[i - 1].t, `${path} in ${duration} s`).toBeGreaterThan(0.01)
    }
  })

  it('takes over from a move it would look past the device with', () => {
    const way = (...values: [number, number][]): Keyframe[] => values.map(([t, v]) => ({ t, v, ease: 'smooth' }))
    // Backs away until the whole studio is in the picture, and turns to its middle.
    const back = { 'camera.zoom': way([0, 0.68], [6, 0.14]), 'camera.panX': way([0, -0.9], [6, -3.4]) }
    const pullBack = { ...shot, camera: { ...shot.camera, zoom: 0.68, panX: -0.9 }, tracks: back }
    const out = applyMove(pullBack, 'push-in', { aspect: 1.6 })
    expect(out.tracks['camera.panX']).toBeUndefined()
    for (const t of [0, 3, 6]) expect(reach(coverage(out, 1.6, t))).toBeLessThanOrEqual(1)
    // One that still shows it adds to what is there.
    const turning = { ...shot, tracks: { 'camera.pitch': way([0, 6], [6, 12]) } }
    expect(applyMove(turning, 'push-in', { aspect: 1.6 }).tracks['camera.pitch']).toBe(turning.tracks['camera.pitch'])
  })

  it.each(['reveal', 'rise', 'blur-in'])('%s lands on the composition it started from', (id) => {
    const out = evaluateShot(applyMove(shot, id, { aspect: 1.6 }), 6)
    expect(out.camera).toEqual(shot.camera)
    expect(out.devices).toEqual(shot.devices)
  })

  it.each(['float', 'turntable'])('%s loops', (id) => {
    const out = applyMove(shot, id, { aspect: 1.6 })
    const [a, b] = [evaluateShot(out, 0).devices[0], evaluateShot(out, 6).devices[0]]
    expect(b.position).toEqual(a.position)
    b.rotation.forEach((v, i) => expect((v - a.rotation[i]) % 360).toBeCloseTo(0, 6))
  })

  it.each(['float', 'rise'])('%s stays above the ground of a set', (id) => {
    for (const model of ['iphone-17-pro', 'macbook-pro-14', 'studio-display', 'apple-watch-ultra-3']) {
      for (const rotation of [[0, 30, 0], [-90, 0, 0], [-15, 20, 5]] as Vec3[]) {
        const standing = createShot({ duration: 6, set: { id: 'plinth' }, devices: [{ model, rotation }] })
        const out = applyMove(standing, id, { aspect: 1.6 })
        for (let t = 0; t <= 6; t += 0.05)
          expect(lowest(evaluateShot(out, t).devices[0])).toBeGreaterThan(groundHeight(standing) - 1e-4)
      }
    }
  })

  it.each(MOVES.map((m) => m.id))('%s keeps a new shot above the ground its shadow lies on', (id) => {
    for (const model of ['iphone-17-pro', 'macbook-pro-14', 'iphone-duo', 'slab']) {
      // Upright, and lying back like the device in the first scene.
      for (const rotation of [[0, 0, 0], [-72, 0, 0]] as Vec3[]) {
        const fresh = createShot({ devices: [{ model, rotation }] })
        const out = applyMove(fresh, id, { aspect: 1.6 })
        for (let t = 0; t <= fresh.duration; t += 0.05)
          expect(lowest(evaluateShot(out, t).devices[0])).toBeGreaterThan(groundHeight(fresh) - 1e-4)
      }
    }
  })

  it('rises into frame where nothing is in the way', () => {
    const floating = { ...shot, lighting: { ...shot.lighting, shadow: { ...shot.lighting.shadow, enabled: false } } }
    const { position } = evaluateShot(applyMove(floating, 'rise', { aspect: 1.6 }), 0).devices[0]
    expect(position[1]).toBeLessThan(shot.devices[0].position[1] - 2)
  })

  it.each([[20, 14], [-20, -14], [80, 70], [90, 80], [180, 180], [170, 173], [370, 367]])(
    'push-in from yaw %s ends at %s, still on the side it was composed for',
    (yaw, end) => {
      const out = applyMove({ ...shot, camera: { ...shot.camera, yaw } }, 'push-in', { aspect: 1.6 })
      expect(out.tracks['camera.yaw'].at(-1)!.v).toBeCloseTo(end, 6)
    },
  )

  it('starts timed moves at the playhead and keeps keys outside them', () => {
    const before = { ...shot, tracks: { 'camera.zoom': [{ t: 0.5, v: 2, ease: 'smooth' as const }] } }
    const out = applyMove(before, 'reveal', { aspect: 1.6, at: 2 })
    expect(out.tracks['camera.zoom'].map((k) => k.t)).toEqual([0.5, 2, 5.4, 6])
    // No room left: run from the top instead.
    expect(applyMove(shot, 'reveal', { aspect: 1.6, at: 5.9 }).tracks['camera.zoom'][0].t).toBe(0)
  })

  it.each(['push-in', 'reveal', 'dolly-zoom'])('%s never leaves the range between its keys', (id) => {
    const out = applyMove(shot, id, { aspect: 1.6 })
    for (const path of ['zoom', 'lens', 'panX', 'panY'] as const) {
      const values = out.tracks[`camera.${path}`]?.map((k) => k.v as number)
      if (!values) continue
      for (let t = 0; t <= 6; t += 0.05) {
        const v = evaluateShot(out, t).camera[path]
        expect(v).toBeGreaterThanOrEqual(Math.min(...values) - 1e-6)
        expect(v).toBeLessThanOrEqual(Math.max(...values) + 1e-6)
      }
    }
  })

  const titled = createShot({
    duration: 4,
    devices: [{ model: 'slab' }],
    layers: [
      { id: 't', type: 'text', text: 'Three short words', y: 0.2, opacity: 0.8, blur: 0.1 },
      { id: 'i', type: 'image', y: 0.3 },
    ],
    compositions: [{ aspect: 1, layers: { t: { y: 0.4 } } }],
  })

  it.each(LAYER_MOVES.map((m) => m.id))('%s brings a text in and leaves it as it is set', (id) => {
    const out = applyLayerMove(titled, id, 't')
    expect(ShotSchema.safeParse(out).error).toBeUndefined()
    expect(evaluateShot(out, 4).layers).toEqual(titled.layers)
    const [text, image] = evaluateShot(out, 0).layers
    expect((text as TextLayer).reveal * text.opacity).toBe(0)
    expect(image).toEqual(titled.layers[1])
  })

  it('brings a text in to its own place in every format', () => {
    const out = applyLayerMove(titled, 'fade-rise', 't')
    expect(out.tracks['layers.t.y'].at(-1)!.v).toBe(0.2)
    expect(out.compositions[0].tracks['layers.t.y'].at(-1)!.v).toBe(0.4)
  })

  it('replaces one entrance with another and keeps what was animated by hand', () => {
    const drifting = { ...titled, tracks: { 'layers.t.x': [0, 4].map((t) => ({ t, v: 0.5 + t / 100, ease: 'smooth' as const })) } }
    const out = applyLayerMove(applyLayerMove(drifting, 'words', 't'), 'focus-in', 't', { at: 1 })
    expect(Object.keys(out.tracks).sort()).toEqual(['layers.t.blur', 'layers.t.opacity', 'layers.t.x'])
    expect(out.tracks['layers.t.blur'][0].t).toBe(1)
  })

  it('has no words to show one by one in a picture', () => {
    expect(layerMoveApplies(titled.layers[1], 'words')).toBe(false)
    expect(applyLayerMove(titled, 'words', 'i')).toBe(titled)
    expect(applyLayerMove(titled, 'fade-rise', 'gone')).toBe(titled)
  })

  it.each(['reveal', 'lid-open', 'unfold', 'rise', 'blur-in'])('%s goes on a little until the shot ends, without a stop', (id) => {
    const model = { 'lid-open': 'macbook-pro-14', unfold: 'iphone-duo' }[id] ?? 'slab'
    const still = createShot({ duration: 7, devices: [{ id: 'd', model }], camera: { yaw: 18, pitch: 6, zoom: 1.1 } })
    const out = applyMove(still, id, { aspect: 1.6 })
    const at = (t: number) => evaluateShot(out, t).camera
    /** How fast the camera is, in degrees and in percent of zoom a second. */
    const speed = (t: number) => {
      const [a, b] = [at(t - 0.01), at(t + 0.01)]
      return Math.hypot(b.yaw - a.yaw, b.pitch - a.pitch, 100 * Math.log(b.zoom / a.zoom)) / 0.02
    }
    const lands = moveLength(still, id)!
    for (let t = lands; t < 6.9; t += 0.1) expect(speed(t)).toBeGreaterThan(0.25)
    // As fast right before it lands as right after.
    expect(Math.abs(speed(lands - 0.02) - speed(lands + 0.02))).toBeLessThan(0.3)
    expect(at(7).yaw).toBeCloseTo(18, 4)
    expect(at(7).zoom).toBeCloseTo(1.1, 4)
  })

  it.each(['rise', 'fade-rise', 'focus-in'])('%s starts quickly, and is seen to move for most of the time it takes', (id) => {
    const still = createShot({ ...titled, duration: 6 })
    const out = id === 'rise' ? applyMove(still, id, { aspect: 1.6 }) : applyLayerMove(still, id, 't')
    const [path, keys] = Object.entries(out.tracks)
      .filter(([p]) => !p.startsWith('camera.'))
      .reduce((a, b) => (b[1].at(-1)!.t > a[1].at(-1)!.t ? b : a))
    const [first, last] = [keys[0], keys.at(-1)!]
    const done = (k: number) => {
      const v = sampleKeys(keys, first.t + k * (last.t - first.t), path) as number
      return (v - (first.v as number)) / ((last.v as number) - (first.v as number))
    }
    expect(done(0.25)).toBeGreaterThan(0.45)
    expect(done(0.5)).toBeLessThan(0.85)
    expect(done(0.9)).toBeGreaterThan(0.98)
  })

  it('leaves the camera to whoever animated it already', () => {
    const pushed = applyMove(shot, 'push-in', { aspect: 1.6 })
    expect(applyMove(pushed, 'blur-in', { aspect: 1.6 }).tracks['camera.zoom']).toEqual(pushed.tracks['camera.zoom'])
    expect(applyMove(pushed, 'rise', { aspect: 1.6 }).tracks['camera.yaw']).toEqual(pushed.tracks['camera.yaw'])
  })

  it('takes as long as it is asked to', () => {
    const last = (keys: Keyframe[]) => keys.findLast((k) => k.ease === 'linear' || k.t < 6)!.t
    for (const length of [1.5, 5]) {
      const out = applyMove(shot, 'reveal', { aspect: 1.6, length })
      expect(last(out.tracks['camera.zoom'])).toBeCloseTo(length, 2)
      expect(moveLength(shot, 'reveal', 0, length)).toBe(length)
    }
    expect(moveLength(shot, 'reveal', 4, 5)).toBe(2)
    expect(moveLength(shot, 'orbit')).toBeNull()
  })

  it('begins on the detail it is told, all of it in the frame', () => {
    const { anchor, radius } = shotFraming(shot, 1.6)
    const detail = { center: [anchor[0] - 0.3 * radius, anchor[1] + 0.4 * radius, anchor[2]] as Vec3, normal: [0.25, 0, 0.97] as Vec3, up: [0, 1, 0] as Vec3, width: 0.5, height: 0.2, hold: 0 }
    const out = applyMove(shot, 'reveal', { aspect: 1.6, detail })
    const box = projectRegion(evaluateShot(out, 0).camera, shotFraming(shot, 1.6), detail)
    const reach = Math.max(-box.left, box.right, -box.bottom, box.top)
    expect(reach).toBeGreaterThan(0.6)
    expect(reach).toBeLessThan(0.75)
    expect(evaluateShot(out, 6).camera).toEqual(shot.camera)
  })

  it('pulls into focus evenly to the eye', () => {
    const out = applyMove(createShot({ duration: 6, devices: [{ id: 'd', model: 'slab' }] }), 'blur-in', { aspect: 1.6 })
    const keys = out.tracks['focus.point.2']
    const [from, to] = [keys[0].v as number, keys[1].v as number]
    /** How blurred the device is, by the share of the way the focus is in front of it. */
    const blur = (x: number) => {
      const k = (0.7 * (Number(sampleKeys(keys, x * 1.4)) - to)) / (from - to)
      return k / (1 - k)
    }
    // It halves within the first quarter, and there is still some to see late in the pull.
    expect(blur(0.25) / blur(0)).toBeGreaterThan(0.3)
    expect(blur(0.75) / blur(0)).toBeGreaterThan(0.03)
    expect(out.focus.point).toEqual([0, 1, 2].map((i) => out.tracks[`focus.point.${i}`][1].v))
  })

  it.each(['reveal', 'blur-in'])('%s ends as sharp as the composition was', (id) => {
    expect(evaluateShot(applyMove(shot, id, { aspect: 1.6 }), 6).focus.strength).toBe(0)
    const open = { ...shot, focus: { ...shot.focus, enabled: true, strength: 3 } }
    const { tracks, focus } = applyMove(open, id, { aspect: 1.6 })
    expect(tracks['focus.strength']).toBeUndefined()
    expect(focus.strength).toBe(3)
  })

  it('takes its own place when it is chosen again, until somebody has changed it', () => {
    const once = (from: Shot, length?: number) => applyMove(from, 'reveal', { aspect: 1.6, length })
    const long = once(shot, 3)
    expect(once(long, 1)).toEqual(once(shot, 1))
    expect(once(once(long, 1), 3)).toEqual(long)
    // The camera went elsewhere in the meantime, and that is where it lands.
    const lower = { ...long, camera: { ...long.camera, pitch: 20 } }
    expect(once(lower, 1).camera.pitch).toBe(20)
    const own = structuredClone(long)
    own.tracks['camera.yaw'][0].v = 80
    expect(once(own, 1).tracks['camera.zoom']).not.toEqual(once(shot, 1).tracks['camera.zoom'])
    // Another moment is another move.
    expect(applyMove(long, 'reveal', { aspect: 1.6, at: 4 }).tracks['camera.zoom'].length).toBeGreaterThan(long.tracks['camera.zoom'].length)
  })

  it('takes the blur along that was switched on for the areas', () => {
    const { shot, framing, regions } = setUp(SCENES['a wide screen'])
    const sharp = { ...shot, focus: { ...shot.focus, enabled: false } }
    const soft = { ...shot, focus: { ...shot.focus, enabled: true } }
    const once = (from: Shot) => withAutoMotion(from, framing, regions)
    for (const [before, enabled] of [[sharp, false], [soft, true]] as const) {
      const planned = withAutoMotion(once(before), framing, regions)
      expect(planned.focus.enabled).toBe(true)
      expect(withoutAnimation(planned).focus.enabled).toBe(enabled)
      expect(withAutoMotion(planned, framing, []).focus).toMatchObject({ target: 'auto', enabled })
    }
  })

  it('leaves the shot as it was before when all animation is removed', () => {
    const blurred = applyMove(shot, 'blur-in', { aspect: 1.6 })
    expect(blurred.focus.target).toBe('point')
    expect(withoutAnimation(blurred)).toMatchObject({ tracks: {}, focus: { target: 'auto', enabled: false } })
    // Somebody had the focus on a spot of their own.
    const own: Shot = { ...shot, focus: { ...shot.focus, target: 'point', deviceId: 'd', point: [0.2, 0.4, 0.01] } }
    expect(withoutAnimation(applyMove(own, 'blur-in', { aspect: 1.6 })).focus).toMatchObject({ target: 'point', point: [0.2, 0.4, 0.01] })
    const visited = { ...shot, focus: { ...shot.focus, target: 'point' as const, deviceId: 'd' }, tracks: { 'focus.point.0': [{ t: 0, v: 1, ease: 'smooth' as const }] } }
    const areas = [{ id: 'a', deviceId: 'd', x: 0, y: 0, w: 1, h: 1, hold: 1, at: null }]
    expect(withoutAnimation({ ...visited, motion: { ...shot.motion, areas } })).toMatchObject({ focus: { target: 'auto' }, motion: { areas: [] } })
  })

  it('fits short shots', () => {
    const out = applyMove({ ...shot, duration: 1 }, 'reveal', { aspect: 1.6 })
    expect(out.tracks['camera.zoom'].at(-1)!.t).toBeCloseTo(1, 1)
  })
})
