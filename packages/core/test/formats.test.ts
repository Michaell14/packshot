import { describe, expect, it } from 'vitest'
import {
  type Fit,
  type Project,
  type Shot,
  DeviceInstance,
  TextLayer,
  Project as ProjectSchema,
  cloneShot,
  compositionOf,
  createProject,
  cropIn,
  cropOf,
  keepComposed,
  layoutSource,
  recompose,
  repairProject,
  runCommand,
  trimStart,
  withCrop,
} from '../src'

/** Stands in for the real layout: everything half as large and at the top, so it is easy to tell apart. */
const fit: Fit = (shot) => ({
  ...shot,
  camera: { ...shot.camera, zoom: shot.camera.zoom / 2 },
  layers: shot.layers.map((l) => (l.type === 'text' ? { ...l, y: 0.1, size: l.size / 2 } : l)),
  tracks: Object.fromEntries(
    Object.entries(shot.tracks).map(([path, keys]) => [
      path,
      path === 'camera.zoom' ? keys.map((k) => ({ ...k, v: (k.v as number) / 2 })) : keys,
    ]),
  ),
})

const WIDE = { width: 1920, height: 1080 }
const TALL = { width: 1080, height: 1920 }
/** The size a new project has. */
const DESK = { width: 1920, height: 1200 }

const title = TextLayer.parse({ id: 'title', type: 'text', text: 'Hello', x: 0.3, y: 0.5, size: 0.1 })

function start(patch: Partial<Shot> = {}): Project {
  const project = createProject()
  const [shot] = project.shots
  return {
    ...project,
    canvas: { ...project.canvas, ...WIDE },
    shots: [{ ...shot, camera: { ...shot.camera, zoom: 1 }, layers: [title], ...patch }],
  }
}

/** One edit, the way the store makes it. */
const edit = (p: Project, change: (shot: Shot) => Partial<Shot>, begun?: Project) =>
  keepComposed(p, { ...p, shots: p.shots.map((s, i) => (i ? s : { ...s, ...change(s) })) }, fit, begun)

const size = (p: Project, to: { width: number; height: number }, begun?: Project) =>
  keepComposed(p, { ...p, canvas: { ...p.canvas, ...to } }, fit, begun)

const text = (p: Project) => p.shots[0].layers.find((l) => l.id === 'title') as typeof title
const place = (p: Project) => compositionOf(p.shots[0], 1)

describe('formats', () => {
  it('lays a shot out for another shape and brings it back exactly', () => {
    const wide = start({ tracks: { 'camera.zoom': [{ t: 0, v: 1, ease: 'smooth' }, { t: 2, v: 2, ease: 'smooth' }] } })
    const tall = size(wide, TALL)
    expect(text(tall)).toMatchObject({ y: 0.1, size: 0.05 })
    expect(tall.shots[0].tracks['camera.zoom'].map((k) => k.v)).toEqual([0.5, 1])
    const back = size(tall, WIDE)
    expect(back.shots[0]).toEqual({ ...wide.shots[0], compositions: [], fitted: false })
  })

  it('keeps a camera that is as far away as it can be within its limits', () => {
    const far = start({ tracks: { 'camera.zoom': [{ t: 0, v: 0.06, ease: 'smooth' }, { t: 2, v: 1, ease: 'smooth' }] } })
    const tall = size(edit(far, ({ camera }) => ({ camera: { ...camera, zoom: 0.08 } })), TALL)
    expect(tall.shots[0].camera.zoom).toBe(0.05)
    expect(tall.shots[0].tracks['camera.zoom'].map((k) => k.v)).toEqual([0.05, 0.5])
    expect(ProjectSchema.safeParse(tall).success).toBe(true)
  })

  it('is not misled by a layer with a name that every object knows', () => {
    const odd = { ...title, id: 'constructor', fit: 'Hello' }
    const home = { ...compositionOf(start().shots[0], TALL.width / TALL.height), layers: { constructor: { y: 0.8 } }, fits: undefined }
    const tall = size(start({ layers: [odd], compositions: [home] }), TALL)
    expect(tall.shots[0].layers).toEqual([{ ...odd, y: 0.8 }])
    expect(size(start({ layers: [odd], compositions: [{ ...home, layers: {} }] }), TALL).shots[0].layers[0]).toMatchObject({ fit: 'Hello' })
  })

  it('leaves everything alone when only the resolution changes', () => {
    const wide = start()
    expect(size(wide, { width: 1280, height: 720 }).shots).toBe(wide.shots)
  })

  it('fits from the composition somebody made, however many formats are visited', () => {
    let p = start()
    for (const to of [TALL, { width: 1440, height: 1440 }, { width: 1440, height: 1800 }, TALL]) p = size(p, to)
    expect(text(p).size).toBe(0.05)
    expect(p.shots[0].compositions).toHaveLength(1)
    expect(place(size(p, WIDE))).toEqual(place(start()))
  })

  it('fits from the format it was seen in, not from an older one that is a little closer', () => {
    // Zoomed and written on in 16:9, long after 3:2 was left.
    const old = start()
    const begun = size({ ...old, canvas: { ...old.canvas, width: 1800, height: 1200 } }, WIDE)
    const wide = edit(begun, (s) => ({ camera: { ...s.camera, zoom: 3 } }))
    expect(size(wide, TALL).shots[0].camera.zoom).toBe(1.5)
    expect(layoutSource(edit(size(wide, TALL), (s) => ({ camera: { ...s.camera, zoom: 9 } })))).toBeCloseTo(16 / 9)
    // Every step that follows starts there too.
    expect(size(size(wide, TALL), { width: 1440, height: 1800 }).shots[0].camera.zoom).toBe(1.5)
  })

  it('fits from a format that is clearly closer where one is up to date', () => {
    const wide = edit(size(start(), TALL), (s) => ({ camera: { ...s.camera, zoom: 5 } }))
    expect(size(wide, DESK).shots[0].camera.zoom).toBe(0.5)
    // A layer that format has no place for would stay where it was in another one.
    const more = edit(wide, (s) => ({ layers: [...s.layers, { ...title, id: 'sub' }] }))
    expect(size(more, DESK).shots[0].camera.zoom).toBe(2.5)
    // Neither would words on a device that came since.
    const second = DeviceInstance.parse({ id: 'd', model: 'iphone-17-pro', position: [0, 0, 0] })
    const met = edit(size(start({ devices: [], layers: [{ ...title, x: 0.5 }] }), TALL), (s) => ({
      camera: { ...s.camera, zoom: 0.4 },
      devices: [second],
      layers: [{ ...title, x: 0.5, y: 0.05, size: 0.04 }],
    }))
    expect(size(met, DESK).shots[0].camera.zoom).toBe(0.2)
  })

  it('makes room for words in a format that was framed before there were any', () => {
    const device = DeviceInstance.parse({ id: 'd', model: 'iphone-17-pro' })
    const bare = start({ devices: [device], layers: [] })
    const above = { ...title, x: 0.5, y: 0.05, size: 0.04, align: 'center' as const }
    const tall = edit(size(bare, TALL), (s) => ({ camera: { ...s.camera, zoom: 0.4 }, layers: [above] }))
    const low: Fit = (s, from, to) => ({ ...fit(s, from, to), layers: s.layers.map((l) => ({ ...l, y: 0.05 })) })
    const back = keepComposed(tall, { ...tall, canvas: { ...tall.canvas, ...WIDE } }, low).shots[0]
    expect(back).toMatchObject({ fitted: false, camera: { zoom: 0.2 } })
    // One that has room keeps its framing.
    const small = start({ devices: [device], layers: [], camera: { ...bare.shots[0].camera, zoom: 0.5 } })
    const same = edit(size(small, TALL), (s) => ({ camera: { ...s.camera, zoom: 0.4 }, layers: [above] }))
    expect(keepComposed(same, { ...same, canvas: { ...same.canvas, ...WIDE } }, low).shots[0].camera.zoom).toBe(0.5)
  })

  it('keeps what is placed by hand in a format there', () => {
    const tall = edit(size(start(), TALL), () => ({ layers: [{ ...title, x: 0.5, y: 0.8, size: 0.07 }] }))
    expect(tall.shots[0].fitted).toBe(false)
    const wide = size(tall, WIDE)
    expect(text(wide)).toMatchObject({ x: 0.3, y: 0.5, size: 0.1 })
    expect(text(size(wide, TALL))).toMatchObject({ x: 0.5, y: 0.8, size: 0.07 })
  })

  it('shares words and colours between all formats', () => {
    const tall = edit(size(start(), TALL), (s) => ({ layers: s.layers.map((l) => ({ ...l, text: 'New words' }) as typeof l) }))
    expect(tall.shots[0].fitted).toBe(true)
    expect(text(size(tall, WIDE))).toMatchObject({ text: 'New words', x: 0.3, size: 0.1 })
  })

  it('finds a place for layers added in another format, and forgets deleted ones', () => {
    const sub = { ...title, id: 'sub', y: 0.9 }
    const tall = edit(size(start(), TALL), (s) => ({ layers: [...s.layers, sub] }))
    const wide = size(tall, WIDE)
    expect(wide.shots[0].layers.map((l) => l.id)).toEqual(['title', 'sub'])
    expect(text(wide)).toMatchObject({ y: 0.5, size: 0.1 })
    const gone = edit(size(start(), TALL), () => ({ layers: [] }))
    expect(size(gone, WIDE).shots[0].layers).toEqual([])
  })

  it('repeats movement added in one format in the others, relative to how they are framed', () => {
    const tall = edit(size(start(), TALL), () => ({
      tracks: { 'camera.zoom': [{ t: 0, v: 0.5, ease: 'smooth' }, { t: 2, v: 1, ease: 'smooth' }] },
    }))
    expect(size(tall, WIDE).shots[0].tracks['camera.zoom'].map((k) => k.v)).toEqual([1, 2])
  })

  it('moves keys everywhere but keeps the values each format has', () => {
    const keys = (a: number, b: number, t = 2) => ({
      tracks: { 'camera.zoom': [{ t: 0, v: a, ease: 'smooth' as const }, { t, v: b, ease: 'smooth' as const }] },
    })
    const tall = edit(edit(size(start(keys(1, 2)), TALL), () => keys(0.5, 4)), () => keys(0.5, 4, 3))
    const wide = size(tall, WIDE)
    expect(wide.shots[0].tracks['camera.zoom'].map(({ t, v }) => [t, v])).toEqual([[0, 1], [3, 2]])
  })

  it('compares a drag with where it began', () => {
    const begun = size(start(), TALL)
    // The first move adds a key, the next ones change its value: the other format has to follow all of it.
    const key = (v: number) => () => ({ tracks: { 'layers.title.x': [{ t: 1, v, ease: 'smooth' as const }] } })
    const dragged = edit(edit(begun, key(0.4)), key(0.6), begun)
    expect(size(dragged, WIDE).shots[0].tracks['layers.title.x'][0].v).toBeCloseTo(0.6)
  })

  it('lays out again when a size is dragged in tiny steps', () => {
    const begun = start()
    let p = begun
    for (let width = 1919; width >= 1080; width--) p = size(p, { width, height: 1080 }, begun)
    expect(text(p).size).toBe(0.05)
    for (let width = 1081; width <= 1920; width++) p = size(p, { width, height: 1080 }, begun)
    expect(p.shots[0]).toEqual(begun.shots[0])
  })

  it('carries compositions along when a shot is copied or trimmed', () => {
    const wide = start({
      duration: 4,
      tracks: { 'layers.title.x': [{ t: 1, v: 0.1, ease: 'smooth' }, { t: 3, v: 0.2, ease: 'smooth' }] },
    })
    const tall = size(wide, TALL)
    const copy = cloneShot(tall.shots[0])
    const both = keepComposed(tall, { ...tall, shots: [...tall.shots, copy] }, fit)
    const back = size(both, WIDE).shots[1]
    expect(back.layers[0]).toMatchObject({ x: 0.3, size: 0.1 })
    expect(Object.keys(back.tracks)).toEqual([`layers.${back.layers[0].id}.x`])
    const trimmed = size(edit(tall, (s) => trimStart(s, 1)), WIDE)
    expect(trimmed.shots[0].tracks['layers.title.x'].at(-1)).toMatchObject({ t: 2, v: 0.2 })
  })

  it('remembers which words the size of a text was chosen for, in each format', () => {
    // What was typed since is longer, and is drawn as large as the first words allow.
    const own = { ...title, text: 'A good deal more to say', fit: 'Hello' }
    const settled: Fit = (s, from, to) => {
      const next = fit(s, from, to)
      return { ...next, layers: next.layers.map((l) => (l.type === 'text' && l.fit !== null ? { ...l, fit: l.text } : l)) }
    }
    const to = (p: Project, format: object) => keepComposed(p, { ...p, canvas: { ...p.canvas, ...format } }, settled)
    const wide = start({ layers: [own] })
    const tall = to(wide, TALL)
    expect(text(tall)).toMatchObject({ size: 0.05, fit: own.text })
    expect(text(to(tall, WIDE))).toEqual(own)
    const copy = { ...tall, shots: [cloneShot(tall.shots[0])] }
    expect(to(copy, WIDE).shots[0].layers[0]).toMatchObject({ size: 0.1, fit: 'Hello' })
    // Whether words shrink at all is the same everywhere.
    const off = { ...tall, shots: tall.shots.map((s) => ({ ...s, layers: [{ ...text(tall), fit: null }] })) }
    expect(text(to(off, WIDE)).fit).toBeNull()
  })

  it('remembers no more formats than a file may hold, and never forgets the one a shot was made in', () => {
    let p = start()
    const tall = (i: number) => ({ width: 1000 + i * 40, height: 3000 })
    for (let i = 0; i < 40; i++) p = edit(size(p, tall(i)), (s) => ({ camera: { ...s.camera, zoom: 1 + i / 10 }, layers: [title] }))
    expect(ProjectSchema.safeParse(p).error).toBeUndefined()
    expect(p.shots[0].compositions).toHaveLength(32)
    expect(size(p, tall(30)).shots[0].camera.zoom).toBe(4)
    expect(size(p, WIDE).shots[0].camera.zoom).toBe(1)
  })

  it('gives up a layout made by hand when asked to', () => {
    const tall = edit(size(start(), TALL), () => ({ layers: [{ ...title, y: 0.8, size: 0.07 }] }))
    expect(layoutSource(tall)).toBeCloseTo(16 / 9)
    const again = keepComposed(tall, recompose(tall), fit)
    expect(text(again)).toMatchObject({ y: 0.1, size: 0.05 })
    expect(layoutSource(again)).toBeNull()
  })

  it('opens projects from before there were formats', () => {
    const { shots, ...rest } = createProject()
    const old = { ...rest, shots: shots.map(({ compositions: _, fitted: __, turned: ___, ...s }) => s) }
    expect(ProjectSchema.parse(old).shots[0]).toMatchObject({ compositions: [], fitted: false, turned: false })
  })
})

describe('the turn of the camera', () => {
  /** A tall frame needs the camera 20 degrees further round. */
  const around: Fit = (shot, from, to) => {
    const by = to < 1 && from > 1 ? 20 : 0
    const { 'camera.yaw': keys, ...tracks } = shot.tracks
    const turned = keys && { 'camera.yaw': keys.map((k) => ({ ...k, v: (k.v as number) + by })) }
    return { ...shot, camera: { ...shot.camera, yaw: shot.camera.yaw + by }, tracks: { ...tracks, ...turned } }
  }
  const go = (p: Project, to: { width: number; height: number }) => keepComposed(p, { ...p, canvas: { ...p.canvas, ...to } }, around)
  const turn = (p: Project, camera: Partial<Shot['camera']>, begun?: Project) =>
    keepComposed(p, { ...p, shots: p.shots.map((s) => ({ ...s, camera: { ...s.camera, ...camera } })) }, around, begun)
  const move = (p: Project, layer: Partial<typeof title>) =>
    keepComposed(p, { ...p, shots: p.shots.map((s) => ({ ...s, layers: [{ ...title, ...layer }] })) }, around)
  const film = (p: Project, ...values: number[]) =>
    keepComposed(
      p,
      { ...p, shots: p.shots.map((s) => ({ ...s, tracks: { 'camera.yaw': values.map((v, t) => ({ t, v, ease: 'smooth' as const })) } })) },
      around,
    )
  const yaw = (p: Project) => p.shots[0].camera.yaw
  const keys = (p: Project) => p.shots[0].tracks['camera.yaw'].map((k) => k.v)
  const wide = () => turn(start(), { yaw: -30, pitch: 28 })
  const fresh = (): Project => ({ ...start(), canvas: { ...start().canvas, ...DESK } })

  it('belongs to the format that needs it, and the others keep theirs', () => {
    const begun = wide()
    const tall = go(begun, TALL)
    expect(yaw(tall)).toBe(-10)
    expect(go(tall, WIDE).shots[0]).toEqual({ ...begun.shots[0], compositions: [], fitted: false })
    // Placed by hand, the format keeps the turn that was found for it.
    const placed = go(move(tall, { y: 0.8 }), WIDE)
    expect(yaw(placed)).toBe(-30)
    expect(yaw(go(placed, TALL))).toBe(-10)
  })

  it('is nothing of its own where it is the same', () => {
    const placed = edit(size(start(), TALL), () => ({ layers: [{ ...title, y: 0.8 }] }))
    expect(Object.keys(placed.shots[0].compositions[0].camera).sort()).toEqual(['panX', 'panY', 'panZ', 'zoom'])
  })

  it('goes along when somebody turns the camera in the format the shot was made in', () => {
    const placed = go(move(go(wide(), TALL), { y: 0.8 }), WIDE)
    const turned = turn(placed, { yaw: -20, roll: 3 })
    expect(turned.shots[0].camera).toMatchObject({ yaw: -20, roll: 3 })
    expect(go(turned, TALL).shots[0].camera).toMatchObject({ yaw: 0, pitch: 28, roll: 3 })
    // Also when the other format has none of its own.
    const plain = size(edit(size(start(), TALL), () => ({ layers: [{ ...title, y: 0.8 }] })), WIDE)
    expect(yaw(size(edit(plain, (s) => ({ camera: { ...s.camera, yaw: 12 } })), TALL))).toBe(12)
  })

  it('stays with the format somebody turned it for', () => {
    const tall = turn(go(wide(), TALL), { yaw: 5 })
    expect(tall.shots[0]).toMatchObject({ fitted: false, turned: true })
    const back = go(tall, WIDE)
    expect(yaw(back)).toBe(-30)
    const again = go(turn(back, { yaw: 40 }), TALL)
    expect(yaw(again)).toBe(5)
    expect(yaw(go(again, WIDE))).toBe(40)
  })

  it('goes along with a format close to the one of a new project, where nobody had turned it yet', () => {
    const begun = go(fresh(), WIDE)
    let p = begun
    for (const v of [15, 30, 40]) p = turn(p, { yaw: v }, begun)
    expect(p.shots[0]).toMatchObject({ compositions: [], turned: true })
    expect(yaw(go(p, TALL))).toBe(60)
    expect(go(p, DESK).shots[0]).toMatchObject({ fitted: true, turned: false, camera: { yaw: 40 } })
    // From then on every other format has turns of its own.
    const alone = turn(go(p, DESK), { yaw: 5 })
    expect(yaw(go(alone, WIDE))).toBe(40)
    expect(yaw(go(turn(go(alone, WIDE), { yaw: 50 }), DESK))).toBe(5)
  })

  it('stays with that format where somebody had turned it before', () => {
    const chosen = go(turn(fresh(), { yaw: 10 }), WIDE)
    expect(chosen.shots[0].turned).toBe(false)
    expect(yaw(go(turn(chosen, { yaw: 40 }), DESK))).toBe(10)
    expect(yaw(go(turn(go(start(), TALL), { yaw: 40 }), WIDE))).toBe(0)
  })

  it('does not count what comes with another device as a turn', () => {
    const [shot] = start().shots
    const p = { ...start(), shots: [{ ...shot, devices: [DeviceInstance.parse({ id: 'd', model: 'iphone-17-pro' })] }] }
    const next = { ...p.shots[0], devices: [{ ...p.shots[0].devices[0], model: 'macbook-pro-14' }], camera: { ...shot.camera, yaw: 9 } }
    expect(keepComposed(p, { ...p, shots: [next] }, around).shots[0].turned).toBe(false)
    expect(turn(p, { yaw: 9 }).shots[0].turned).toBe(true)
  })

  it('is laid out again on request', () => {
    const tall = turn(go(wide(), TALL), { yaw: 5 })
    const again = keepComposed(tall, recompose(tall), around)
    expect(again.shots[0]).toMatchObject({ fitted: true, turned: false })
    expect(yaw(again)).toBe(-10)
    expect(yaw(go(turn(go(again, WIDE), { yaw: 0 }), TALL))).toBe(20)
  })

  it('keeps a move that turns, and moves all formats by what is added to it', () => {
    const tall = go(film(wide(), -30, -10), TALL)
    expect(keys(tall)).toEqual([-10, 10])
    const placed = go(move(tall, { y: 0.8 }), WIDE)
    expect(keys(placed)).toEqual([-30, -10])
    const longer = film(placed, -30, 0, 30)
    expect(keys(longer)).toEqual([-30, 0, 30])
    expect(keys(go(longer, TALL))).toEqual([-10, 20, 50])
  })

  it('shares a move that was written in another format, and its angle stays', () => {
    const made = film(go(wide(), TALL), -10, 30)
    expect(made.shots[0].turned).toBe(false)
    expect(keys(go(made, WIDE))).toEqual([-30, 10])
  })

  it('counts a drag from where it began', () => {
    const begun = go(move(go(wide(), TALL), { y: 0.8 }), WIDE)
    let p = begun
    for (const v of [-29, -25, -22, -20]) p = turn(p, { yaw: v }, begun)
    expect(yaw(go(p, TALL))).toBeCloseTo(0)
  })

  it('follows the shot in a file from before a format could have its own', () => {
    const { compositions, ...shot } = go(move(go(wide(), TALL), { y: 0.8 }), WIDE).shots[0]
    const { yaw: _, pitch: __, roll: ___, ...camera } = compositions[0].camera
    const file = { ...wide(), shots: [{ ...shot, compositions: [{ aspect: compositions[0].aspect, camera, layers: compositions[0].layers, tracks: {} }] }] }
    const opened = ProjectSchema.parse(JSON.parse(JSON.stringify(file)))
    expect(yaw(go(opened, TALL))).toBe(-30)
    expect(yaw(go(turn(opened, { yaw: 8 }), TALL))).toBe(8)
  })

  it('takes the layout in such a file along, and does not make another', () => {
    const chosen = go(fresh(), WIDE)
    const file = { ...chosen, shots: chosen.shots.map((s) => ({ ...s, compositions: s.compositions.map((c) => ({ ...c, home: false })) })) }
    const turned = turn(file, { yaw: 40 })
    expect(turned.shots[0].compositions).toHaveLength(1)
    expect(go(turned, DESK).shots[0]).toMatchObject({ fitted: false, camera: { yaw: 40, zoom: 1 } })
  })

  it('goes with a copy of the shot, which is turned by itself', () => {
    const tall = turn(go(wide(), TALL), { yaw: 5 })
    const both = keepComposed(tall, { ...tall, shots: [...tall.shots, cloneShot(tall.shots[0])] }, around)
    const back = go(both, WIDE)
    expect(back.shots.map((s) => s.camera.yaw)).toEqual([-30, -30])
    expect(go(back, TALL).shots.map((s) => s.camera.yaw)).toEqual([5, 5])
  })

  it('is one format only for an assistant that sets the camera there', () => {
    const run = (p: Project, name: string, input: object) => {
      const result = runCommand(p, name, input, { shotId: p.shots[0].id })
      return keepComposed(p, result.project, around)
    }
    const tall = run(wide(), 'set_canvas', { format: '9:16' })
    expect(yaw(tall)).toBe(-10)
    const set = run(tall, 'set_camera', { yaw: 15 })
    expect(yaw(run(set, 'set_canvas', { format: '16:9' }))).toBe(-30)
    const home = run(run(set, 'set_canvas', { format: '16:9' }), 'set_camera', { yaw: 60 })
    expect(yaw(run(home, 'set_canvas', { format: '9:16' }))).toBe(15)
    expect(yaw(run(home, 'set_canvas', { format: '9:16', relayout: true }))).toBe(80)
  })
})

describe('closer or whole', () => {
  const PORTRAIT = { width: 1080, height: 1350 }
  const laptop = DeviceInstance.parse({ id: 'mac', model: 'macbook-pro-14' })
  const wide = () => start({ devices: [laptop], layers: [] })
  const [story, portrait] = [TALL, PORTRAIT].map(({ width, height }) => width / height)
  /** Stands in for the layout: whole is small, and closer, which is what it does unasked, has the right side outside. */
  const lay: Fit = (shot, _, to) => {
    const whole = cropIn(shot, to) === 'whole' || to > 1
    return { ...shot, camera: { ...shot.camera, zoom: whole ? 0.5 : 1.6, panX: whole ? 0 : 0.7 } }
  }
  const go = (p: Project, to: { width: number; height: number }) =>
    keepComposed(p, { ...p, canvas: { ...p.canvas, ...to } }, lay)
  const choose = (p: Project, as: 'closer' | 'whole') => keepComposed(p, withCrop(p, as, [p.shots[0].id]), lay)

  it('is known where a wide device was laid out for a tall frame, and nowhere else', () => {
    const p = wide()
    expect(cropOf(p.shots[0], story)).toBeNull()
    const tall = go(p, TALL)
    expect(cropOf(tall.shots[0], story)).toBe('closer')
    expect(cropOf(go(tall, WIDE).shots[0], 16 / 9)).toBeNull()
    const phone = DeviceInstance.parse({ id: 'd', model: 'iphone-17-pro' })
    for (const devices of [[phone], [laptop, phone]]) {
      expect(cropOf(go(start({ devices, layers: [] }), TALL).shots[0], story)).toBeNull()
    }
  })

  it('is remembered for the format it was chosen in, wherever somebody goes', () => {
    const whole = choose(go(wide(), TALL), 'whole')
    expect(cropOf(whole.shots[0], story)).toBe('whole')
    expect(cropOf(go(whole, PORTRAIT).shots[0], portrait)).toBe('closer')
    const back = go(go(whole, WIDE), TALL)
    expect(back.shots[0].camera.zoom).toBe(0.5)
    const saved = ProjectSchema.parse(JSON.parse(JSON.stringify(back)))
    expect(go(go(saved, WIDE), TALL).shots[0].camera.zoom).toBe(0.5)
    expect(choose(back, 'closer').shots[0].crops).toHaveLength(1)
    expect(cropOf(choose(back, 'closer').shots[0], story)).toBe('closer')
  })

  it('outlives new words, and gives up what was placed by hand only in the shot it is chosen for', () => {
    const whole = choose(go(wide(), TALL), 'whole')
    const more = keepComposed(whole, { ...whole, shots: whole.shots.map((s) => ({ ...s, layers: [title] })) }, lay)
    expect(more.shots[0].camera.zoom).toBe(0.5)
    const tall = go({ ...wide(), shots: [wide().shots[0], { ...wide().shots[0], id: 'two' }] }, TALL)
    const byHand = keepComposed(tall, { ...tall, shots: tall.shots.map((s) => ({ ...s, camera: { ...s.camera, zoom: 1.7 } })) }, lay)
    expect(choose(byHand, 'whole').shots.map((s) => s.camera.zoom)).toEqual([0.5, 1.7])
  })

  it('leaves the format a shot was made in as it is', () => {
    const tall = { ...wide(), canvas: { ...wide().canvas, ...TALL } }
    const back = go(go(tall, WIDE), TALL)
    expect(cropOf(back.shots[0], story)).toBeNull()
    expect(withCrop(back, 'whole', [back.shots[0].id]).shots[0]).toBe(back.shots[0])
    const there = go(tall, WIDE)
    expect(withCrop(there, 'whole', [there.shots[0].id], story).shots[0]).toBe(there.shots[0])
  })

  it('is an answer to relayout, which says what is outside', () => {
    const run = (p: Project, input: object) => {
      const result = runCommand(p, 'set_canvas', input, { shotId: p.shots[0].id })
      return { ...result, project: keepComposed(p, result.project, lay) }
    }
    const whole = run(wide(), { format: '9:16', relayout: 'whole' })
    expect(cropOf(whole.project.shots[0], story)).toBe('whole')
    const closer = run(whole.project, { relayout: 'closer' })
    expect(closer.summary).toContain('laid out for this format again')
    expect(cropOf(closer.project.shots[0], story)).toBe('closer')
    expect(run(start(), { format: '9:16', relayout: 'whole' }).summary).toContain('There is no choice between "closer" and "whole"')
    expect(run(wide(), { relayout: 'whole' }).summary).toContain('There is no choice')
  })
})

describe('set_canvas', () => {
  const run = (p: Project, input: Record<string, unknown>) => {
    const result = runCommand(p, 'set_canvas', input, { shotId: p.shots[0].id })
    return { ...result, project: keepComposed(p, result.project, fit) }
  }

  it('says what happens to the layout', () => {
    const tall = run(start(), { format: '9:16' })
    expect(tall.summary).toContain('laid out for the new shape')
    expect(run(tall.project, { format: '16:9' }).summary).toContain('the way it was left in this format')
    expect(run(start(), { width: 1280, height: 720 }).summary).not.toContain('laid out')
  })

  it('lays out again on request', () => {
    const tall = edit(run(start(), { format: '9:16' }).project, () => ({ layers: [{ ...title, y: 0.8 }] }))
    const again = run(tall, { relayout: true })
    expect(text(again.project).y).toBe(0.1)
    expect(again.summary).toContain('laid out for this format again')
    expect(run(start(), { relayout: true }).summary).toContain('nothing to lay out again')
    const wide = run(tall, { format: '16:9' }).project
    expect(text(run(wide, { format: '9:16', relayout: true }).project).y).toBe(0.1)
  })

  it('lays out the format a project was made in again as well, from the one it is in', () => {
    const tall = run(start(), { format: '9:16' }).project
    const again = run(tall, { format: '16:9', relayout: true })
    expect(again.summary).toContain('laid out for the new shape')
    expect(text(again.project).size).toBe(text(tall).size / 2)
    expect(text(run(again.project, { format: '9:16' }).project).size).toBe(text(tall).size)
  })

  it('goes on to any format from one that became the home when its camera move was planned again', () => {
    const measure = () => ({ center: [0, 0, 0], normal: [0, 0, 1], up: [0, 1, 0], width: 0.3, height: 0.2 }) as never
    const call = (p: Project, name: string, input: object) =>
      keepComposed(p, runCommand(p, name, input, { measure }).project, fit)
    const planned = call({ ...start({ layers: [] }), canvas: { ...start().canvas, ...DESK } }, 'auto_motion', {
      areas: [{ x: 0.1, y: 0.1, w: 0.4, h: 0.2 }],
    })
    const corrected = call(planned, 'animate', { tracks: [{ path: 'camera.roll', keys: [{ t: 0, v: 4 }, { t: 1.5, v: 0 }] }] })
    const again = call(call(corrected, 'set_canvas', { format: '16:9' }), 'auto_motion', {})
    expect(again.shots[0]).toMatchObject({ fitted: false, compositions: [] })
    const [home] = call(again, 'set_canvas', { format: '9:16' }).shots[0].compositions
    expect(home).toMatchObject({ aspect: 16 / 9, home: true })
    // A file saved before this was so holds a shot that was fitted from nowhere.
    const stuck = { ...again, shots: [{ ...again.shots[0], fitted: true }] }
    const read = repairProject(JSON.parse(JSON.stringify(stuck)))!
    expect(read.project.shots[0].fitted).toBe(false)
    expect(read.mended).toBe(false)
    expect(size(stuck, TALL).shots[0].compositions).toHaveLength(1)
  })
})
