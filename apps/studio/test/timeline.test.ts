import { type FocusArea, type Shot, changedByHand, createProject, createShot, segments, shotFraming } from '@packshot/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clockParts, readClock, spokenTime, typedClock } from '@/editor/timeline/clock'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('window', { addEventListener: () => {} })
vi.stubGlobal('document', { documentElement: { addEventListener: () => {} }, addEventListener: () => {} })
vi.stubGlobal('requestAnimationFrame', () => 1)
vi.stubGlobal('cancelAnimationFrame', () => {})

const { useEditor } = await import('@/store/store')
const { grownHeight, keepHeight, openingHeight, useView } = await import('@/editor/timeline/view')
const { allKeys, keyId, nudgeKeys, reselect, scaleKeys, select, selection, deleteKeys } = await import('@/editor/timeline/keys')
const { describeKeys, momentsOf } = await import('@/editor/timeline/spoken-keys')
const { dropTime, lengthAt } = await import('@/editor/timeline/ShotStrip')
const { fitted, leftOut, moves, recordingLength } = await import('@/editor/timeline/recording')
const { missing, nearest, withNew } = await import('@/editor/timeline/film')
const { blocksOf, handworkIn, pinned, planned, reachOf } = await import('@/editor/overlays/motion')
const { playPart } = await import('@/editor/playback')
const { trialTime } = await import('@/editor/timeline/rehearse')
const { rowsOf, trackName } = await import('@/editor/timeline/names')

const FPS = 60
const key = (t: number, v = t) => ({ t, v, ease: 'smooth' as const })
const shot = () => useEditor.getState().project.shots[0]
const times = () => shot().tracks['camera.yaw'].map((k) => Number(k.t.toFixed(4)))

beforeEach(() => {
  const project = createProject({ name: 'Test' })
  project.canvas.fps = FPS
  project.shots = [{ ...project.shots[0], duration: 4, tracks: { 'camera.yaw': [key(1), key(1.05), key(2)] } }]
  useEditor.getState().replace(project)
  useEditor.setState({ past: [], future: [] })
  // A hundred pixels a second, so a magnet reaches 0.07 seconds.
  useView.setState({ scale: 100, selected: new Set() })
})

describe('moving keys with the arrows', () => {
  it('passes a neighbour without taking it along, and undoes as one step', () => {
    select([keyId('camera.yaw', 1)])
    for (let i = 0; i < 6; i++) nudgeKeys(1 / FPS)
    expect(times()).toEqual([1.05, 1.1, 2])
    expect(useEditor.getState().past).toHaveLength(1)
    useEditor.getState().undo()
    expect(times()).toEqual([1, 1.05, 2])
  })

  it('stops at the ends of the shot', () => {
    select([keyId('camera.yaw', 2)])
    nudgeKeys(90)
    expect(times().at(-1)).toBe(4)
    nudgeKeys(-1 / FPS)
    expect(times().at(-1)).toBeCloseTo(4 - 1 / FPS, 3)
  })

  it('starts over after anything else happened', () => {
    select([keyId('camera.yaw', 1)])
    nudgeKeys(3 / FPS)
    expect(times()).toEqual([1.05, 2])
    useEditor.getState().commit((p) => void (p.name = 'Other'))
    nudgeKeys(3 / FPS)
    expect(times()).toEqual([1.1, 2])
  })

  it('takes keys after the end of a shorter shot along, and loses none', () => {
    const all = [0, 0.5, 2, 5, 6]
    useEditor.getState().commit((p) => void (p.shots[0].tracks['camera.yaw'] = all.map((t) => key(t))))
    select(allKeys(shot()))
    nudgeKeys(-1)
    expect(times()).toEqual(all)
    nudgeKeys(1)
    expect(times()).toEqual([1, 1.5, 3, 6, 7])
    nudgeKeys(9)
    expect(times()).toEqual([2, 2.5, 4, 7, 8])
    nudgeKeys(-2)
    expect(times()).toEqual(all)
    // Those out there alone only come in.
    select([keyId('camera.yaw', 5), keyId('camera.yaw', 6)])
    nudgeKeys(1)
    expect(times()).toEqual(all)
    nudgeKeys(-2)
    expect(times()).toEqual([0, 0.5, 2, 3, 4])
  })
})

describe('pulling keys apart', () => {
  const pull = (pivot: number, by: number) => {
    const { project, commit } = useEditor.getState()
    select(scaleKeys({ project, set: (recipe) => commit(recipe) }, selection(), pivot, by))
  }

  it('scales them around the other end, on whole frames', () => {
    select([keyId('camera.yaw', 1), keyId('camera.yaw', 1.05), keyId('camera.yaw', 2)])
    pull(1, 2)
    expect(times()).toEqual([1, 1.1, 3])
    expect(selection().size).toBe(3)
  })

  it('stays in the shot, and never lays one key on another', () => {
    select([keyId('camera.yaw', 1), keyId('camera.yaw', 1.05), keyId('camera.yaw', 2)])
    pull(1, 9)
    expect(times().at(-1)).toBe(4)
    pull(1, 0.0001)
    expect(shot().tracks['camera.yaw']).toHaveLength(3)
  })

  it('counts from the last one in the shot, however many come after it', () => {
    useEditor.getState().commit((p) => void (p.shots[0].tracks['camera.yaw'] = [0, 2, 5].map((t) => key(t))))
    select(allKeys(shot()))
    pull(0, 1.5)
    expect(times()).toEqual([0, 3, 7.5])
    pull(0, 9)
    expect(times()).toEqual([0, 4, 10])
  })
})

it('says which keys are selected, and which of them it is', () => {
  const tracks = { 'camera.yaw': [key(0, 1), key(2.5, 3)], 'camera.zoom': [key(0, 1.2), key(2.5, 1.23)] }
  const s = createShot({ duration: 4, tracks })
  const both = Object.keys(tracks)
  const at = (t: number, paths = both) => describeKeys(s, paths.map((p) => keyId(p, t)), paths, 60)
  expect(at(0)).toBe('Camera turn and zoom, 0 seconds, first of 2')
  expect(at(2.5)).toBe('Camera turn and zoom, 2 seconds, 30 frames, last of 2')
  expect(at(2.5, ['camera.zoom'])).toBe('Camera zoom, 1.23×, 2 seconds, 30 frames, last of 2')
  expect(describeKeys(s, [], both, 60)).toBe('No keyframe selected')
  expect(momentsOf(s, both)).toEqual([0, 2.5])
})

it('brings the selection back when keys come back', () => {
  const chosen = [keyId('camera.yaw', 1), keyId('camera.yaw', 2)]
  select(chosen)
  deleteKeys(selection())
  expect(times()).toEqual([1.05])
  useEditor.getState().undo()
  reselect(shot())
  expect([...selection()]).toEqual(chosen)
})

describe('dragging a shot', () => {
  const [a, b] = [createShot({ duration: 2 }), createShot({ duration: 3 })]
  const at = (shots: Shot[], id: string, to: number) => dropTime(segments(shots), { id, to })

  it('lands between the others, or after them', () => {
    expect(at([a, b], b.id, 0)).toBe(0)
    expect(at([a, b], a.id, 1)).toBe(5)
  })

  it('has a place although it is the only one', () => {
    expect(at([a], a.id, 0)).toBe(0)
  })
})

describe('trimming a shot', () => {
  const calm = { playhead: 0, recording: null, free: false }
  const plain = (tracks = {}): Shot => createShot({ duration: 3.4, tracks })

  it('lands its end on whole seconds of the film, whichever edge moves', () => {
    const start = 2.4333
    // The end is at 5.8333, and is pulled to 6.
    const end = lengthAt(plain(), start, 'end', 0.12, calm)
    expect(start + end.length).toBeCloseTo(6, 5)
    expect(end.guide).toBeCloseTo(6, 5)
    const cut = lengthAt(plain(), start, 'start', 0.8, calm)
    expect(start + cut.length).toBeCloseTo(5, 5)
  })

  it('finds keyframes, the playhead and the end of the recording', () => {
    const keyed = plain({ 'camera.yaw': [key(0.5), key(2.62)] })
    expect(lengthAt(keyed, 0, 'end', -0.74, calm).length).toBe(2.62)
    // Trimmed up to the first key.
    expect(lengthAt(keyed, 0.21, 'start', 0.46, calm).length).toBeCloseTo(2.9, 5)
    expect(lengthAt(plain(), 10.2, 'end', -0.05, { ...calm, playhead: 13.52 }).length).toBeCloseTo(3.32, 5)
    expect(lengthAt(plain(), 0, 'end', 0.12, { ...calm, recording: 3.55 }).length).toBe(3.55)
  })

  it('lands on the beats of the music, also on those after the end of the film', () => {
    const wave = { id: 'song', kind: 'audio' as const, name: 'Song', duration: 20 }
    const beat = { tempo: 100, at: 0, bar: 4 }
    const project = createProject({ assets: [wave], shots: [{ duration: 3.4 }], soundtrack: { assetId: 'song', beat } })
    useEditor.getState().replace(project)
    // Every 0.6 seconds, and no longer on whole seconds.
    expect(lengthAt(project.shots[0], 0, 'end', 0.17, calm).length).toBe(3.6)
    expect(lengthAt(project.shots[0], 0, 'end', 0.77, calm).length).toBe(4.2)
    expect(lengthAt(project.shots[0], 0, 'end', 0.6, calm).guide).toBeNull()
  })

  it('keeps to frames when nothing is near, or when asked to', () => {
    expect(lengthAt(plain(), 0, 'end', 0.1, calm)).toEqual({ length: 3.5, guide: null })
    expect(lengthAt(plain(), 0, 'end', 0.58, { ...calm, free: true }).length).toBeCloseTo(239 / 60, 6)
    expect(lengthAt(plain(), 0, 'end', -30, calm).length).toBe(0.2)
  })
})

it('knows how long the recording of a shot plays', () => {
  const project = createProject({ name: 'Test' })
  const video = { id: 'v', kind: 'video' as const, name: 'v', mime: 'video/mp4', src: '', width: 9, height: 16, duration: 7.51, bytes: 1 }
  const [device] = project.shots[0].devices
  const showing = (patch: object): Shot => ({
    ...project.shots[0],
    devices: [{ ...device, screen: { ...device.screen, assetId: 'v', ...patch } }],
  })
  const all = { canvas: { ...project.canvas, fps: 30 }, assets: [video] }
  expect(recordingLength(all, project.shots[0])).toBeNull()
  expect(recordingLength(all, showing({}))).toBe(7.5)
  expect(recordingLength(all, showing({ videoStart: 1.51, videoSpeed: 2 }))).toBe(3)
  // It waits half a second before it starts.
  expect(recordingLength(all, showing({ videoStart: -0.5 }))).toBe(8)
})

describe('a move that is played once', () => {
  let now = 0
  let draw = () => {}
  const film = () => useEditor.getState()

  beforeEach(() => {
    now = 0
    vi.stubGlobal('performance', { now: () => now })
    vi.stubGlobal('requestAnimationFrame', (next: () => void) => {
      draw = next
      return 1
    })
  })
  afterEach(() => void vi.stubGlobal('requestAnimationFrame', () => 1))
  /** Frames of a screen until so many seconds have passed. */
  const pass = (seconds: number) => {
    for (const end = now + seconds * 1000; now < end; now += 20) if (film().playing) draw()
  }

  it('stops at its end, short of the end of the film', () => {
    expect(playPart(1, 2)).toBe(true)
    pass(0.5)
    expect(film().time).toBeCloseTo(1.5, 1)
    pass(3)
    expect(film()).toMatchObject({ playing: false, time: 2 })
  })

  it('goes on as usual for whoever went elsewhere meanwhile', () => {
    playPart(1, 2)
    pass(0.2)
    film().setTime(3)
    pass(0.5)
    expect(film().playing).toBe(true)
    expect(film().time).toBeGreaterThan(3)
    film().setPlaying(false)
  })
})

describe('the clock', () => {
  it('shows seconds and frames, and minutes only when there are any', () => {
    expect(clockParts(9 + 12 / 60, 60)).toEqual(['9', '.12'])
    expect(clockParts(62 + 4 / 30, 30)).toEqual(['1:02', '.04'])
    expect(clockParts(1 / 240, 240)).toEqual(['0', '.001'])
  })

  it('finds the same frame in what the field holds', () => {
    for (const fps of [24, 30, 60])
      for (const t of [0, 1 / fps, 2.5, 59 + (fps - 1) / fps, 61])
        expect(Math.round(readClock(typedClock(t), fps)! * fps)).toBe(Math.round(t * fps))
    expect(spokenTime(1 + 1 / 30, 30)).toBe('1 second, 1 frame')
  })

  it('reads what people type, and nothing else', () => {
    expect(readClock('2.5', 30)).toBe(2.5)
    expect(readClock('2,5 s', 30)).toBe(2.5)
    expect(readClock('1:30', 30)).toBe(90)
    expect(readClock('15f', 30)).toBe(0.5)
    for (const text of ['', 'soon', '1:2:3:4', '-3']) expect(readClock(text, 30)).toBeNull()
  })
})

describe('the end of a recording', () => {
  const [device] = createShot({ devices: [{ id: 'd' }] }).devices
  const asset = { id: 'v', kind: 'video' as const, name: 'v', mime: 'video/mp4', src: '', width: 9, height: 16, duration: 20, bytes: 1 }
  const showing = (duration: number, screen: object = {}, rest: Partial<Shot> = {}): Shot => ({
    ...createShot({ duration }),
    devices: [{ ...device, screen: { ...device.screen, assetId: 'v', ...screen } }],
    ...rest,
  })
  const files = (...shots: Shot[]) => ({ assets: [asset], shots })

  it('is left out when the shot is too short for it, and only when that can be noticed', () => {
    const short = showing(12)
    expect(leftOut(files(short), short)).toBe(8)
    const enough = showing(19.9)
    expect(leftOut(files(enough), enough)).toBe(0)
  })

  it('is not lost when the next shot goes on with it', () => {
    const [first, second, again] = [showing(12), showing(8, { videoStart: 12 }), showing(8)]
    expect(leftOut(files(first, second), first)).toBe(0)
    expect(leftOut(files(first, again), first)).toBe(8)
  })

  it('fits once it plays faster, without starting over', () => {
    const short = showing(12)
    const next = fitted(files(short), short)!
    expect(leftOut(files(next), next)).toBe(0)
    expect(next.devices[0].screen.videoSpeed * 12).toBeLessThanOrEqual(20)
    expect(next.devices[0].screen.videoSpeed).toBeCloseTo(20 / 12, 3)
  })

  it('takes the focus areas that wait for a moment of it along', () => {
    const area = (id: string, at: number | null, deviceId = 'd') => ({ id, deviceId, x: 0, y: 0, w: 0.5, h: 0.5, hold: 1, at })
    const short = showing(5, {}, { motion: { areas: [area('a', 2), area('b', 9), area('c', null), area('e', 2, 'other')] } })
    const { motion, devices } = fitted(files(short), short)!
    expect(devices[0].screen.videoSpeed).toBe(4)
    expect(motion.areas.map((a) => a.at)).toEqual([0.5, 2.25, null, 2])
  })

  it('has no such speed when it is too long, or changes speed already', () => {
    expect(fitted(files(), showing(1))).toBeNull()
    expect(fitted(files(), showing(12, {}, { tracks: { 'devices.d.screen.videoSpeed': [key(0, 1)] } }))).toBeNull()
    expect(fitted(files(), showing(30))).toBeNull()
  })

  it('makes a shot one that moves', () => {
    expect(moves(files(), showing(4))).toBe(true)
    expect(moves(files(), createShot({}))).toBe(false)
    expect(moves(files(), createShot({ tracks: { 'camera.yaw': [key(0), key(1)] } }))).toBe(true)
  })
})

describe('pictures along a shot', () => {
  const [now, before] = [createShot({ duration: 4 }), createShot({ duration: 4 })]
  const frame = (of: Shot, time: number) => ({ of, time, canvas: {} as HTMLCanvasElement })
  const wanted = { times: [0, 1, 2], step: 1 }

  it('are asked for where there is none near enough', () => {
    expect(missing(now, [], wanted.times, 1)).toBe(0)
    expect(missing(now, [frame(now, 0), frame(now, 1.4), frame(before, 2)], wanted.times, 1)).toBe(2)
    expect(missing(now, [frame(now, 0.5), frame(now, 1.5)], wanted.times, 1)).toBeNull()
  })

  it('stand in for one another, however old', () => {
    expect(nearest([frame(before, 0), frame(before, 3)], 2)?.time).toBe(3)
    expect(nearest([], 2)).toBeUndefined()
  })

  it('replace older ones as they come, and all of them in the end', () => {
    const old = [0, 1, 2, 3].map((t) => frame(before, t))
    const some = withNew(old, frame(now, 0), wanted)
    expect(some.map((f) => [f.of === now, f.time])).toEqual([[false, 1], [false, 2], [false, 3], [true, 0]])
    const all = [1, 2].reduce((list, t) => withNew(list, frame(now, t), wanted), some)
    expect(all.map((f) => [f.of === now, f.time])).toEqual([[true, 0], [true, 1], [true, 2]])
  })
})

it('knows what was changed in a planned move by hand, and keeps it in the next plan', async () => {
  const areas = [0, 1].map((i): FocusArea => ({ id: `a${i}`, deviceId: 'd', x: 0.1, y: 0.1 + i / 2, w: 0.5, h: 0.2, hold: 1, at: null }))
  const film = createShot({ duration: 9, devices: [{ id: 'd', model: 'slab' }], motion: { areas } })
  const region = (y: number) => ({
    center: [-0.1, y, 0] as [number, number, number],
    normal: [0, 0, 1] as [number, number, number],
    up: [0, 1, 0] as [number, number, number],
    width: 0.4,
    height: 0.2,
    hold: 1,
    deviceId: 'd',
    screen: { center: [0, 0, 0] as [number, number, number], width: 0.7, height: 1.4 },
  })
  const measured = (y: number) => ({ framing: { ...shotFraming(film, 1.6), fps: 60 }, regions: [region(y), region(-0.4)] })
  const open = () => useEditor.getState().project.shots[0]
  useEditor.getState().replace(createProject({ shots: [film] }))
  useEditor.getState().commit((p) => void (p.shots[0] = planned(open(), measured(0.4))))
  expect(await handworkIn(open())).toBeNull()

  const keys = () => open().tracks['camera.zoom']
  const at = keys().findIndex((k) => k.t > 6)
  const before = keys()[at].v as number
  useEditor.getState().setTime(keys()[at].t)
  useEditor.getState().setValue('camera.zoom', before * 1.3)
  const handwork = await handworkIn(open())
  if (!handwork || handwork === 'lost') throw new Error('not found')
  expect(changedByHand(handwork.tracks, handwork.was)).toEqual(['camera.zoom'])
  useEditor.getState().commit((p) => void (p.shots[0] = planned(open(), measured(0.2), undefined, handwork)))
  expect(keys()[at].v as number).toBeCloseTo(before * 1.3, 3)
  // It counts as by hand the next time as well, until an undo takes it back.
  expect(await handworkIn(open())).not.toBeNull()
  for (let i = 0; i < 2; i++) useEditor.getState().undo()
  expect(await handworkIn(open())).toBeNull()
})

describe('focus areas in the timeline', () => {
  const area = (id: string, at: number | null, hold = 1): FocusArea => ({ id, deviceId: 'd', x: 0, y: 0, w: 1, h: 1, hold, at })
  const stop = (from: number, to: number, hurried = false) => ({ from, to, hurried })
  const visiting = (...areas: FocusArea[]): Shot => {
    const shot = createShot({ duration: 12 })
    return { ...shot, motion: { ...shot.motion, areas } }
  }

  it('keep the times they have when one of them gets its own', () => {
    const [a, b, c] = pinned([area('a', null), area('b', 6, 2), area('c', null, 0.5)], [stop(1, 3), stop(6, 8), stop(9, 11)] as never)
    expect(a).toMatchObject({ at: 1, hold: 1 })
    expect(b).toEqual(area('b', 6, 2))
    expect(c).toMatchObject({ at: 9, hold: 0.5 })
    expect(pinned([area('a', null)], null)).toEqual([area('a', null)])
  })

  it('are blocks that end with the rest somebody asked for', () => {
    const shot = visiting(area('a', 2, 1), area('b', null), area('c', 9))
    const schedule = { motion: { ...shot.motion, areas: shot.motion.areas.slice(0, 2) }, stops: [stop(2, 5), stop(6, 8, true)] }
    expect(blocksOf(shot, schedule as never)).toEqual([
      { from: 2, to: 3, leaves: 5, hurried: false },
      { from: 6, to: 8, leaves: 8, hurried: true },
      // Not worked out yet, so it is where it is meant to be.
      { from: 9, to: 10, leaves: 10, hurried: false },
    ])
    expect(blocksOf(visiting(area('a', null)), null)).toEqual([null])
  })

  it('stop at their neighbours and at the ends of the shot', () => {
    const blocks = [{ from: 1, to: 2 }, { from: 5, to: 7 }, { from: 9, to: 10 }]
    const { from, to } = reachOf({ duration: 12 }, blocks, 1)
    expect(from[0]).toBeGreaterThan(2)
    expect(from[1] + 2).toBeLessThan(9)
    expect(to[0]).toBeGreaterThan(5)
    expect(to[1]).toBeLessThan(9)
    expect(reachOf({ duration: 12 }, blocks, 2).to[1]).toBe(12)
  })
})

it('opens the timeline as high as its rows need, up to a share of the window', () => {
  vi.stubGlobal('innerHeight', 1000)
  expect(openingHeight(4)).toBeGreaterThan(openingHeight(0))
  expect(openingHeight(40)).toBeLessThanOrEqual(400)
  vi.stubGlobal('innerHeight', 500)
  expect(openingHeight(40)).toBeLessThan(openingHeight(4) + 1)
})

it('makes room for rows that are added, once, and never against a height somebody chose', () => {
  vi.stubGlobal('innerHeight', 1000)
  const [small, large] = [openingHeight(0), openingHeight(40)]
  expect(grownHeight(small, 3)).toBe(small)
  expect(grownHeight(small, 5)).toBe(large)
  expect(grownHeight(large, 40)).toBe(large)
  expect(grownHeight(large + 90, 40)).toBe(large + 90)
  keepHeight(150)
  expect(grownHeight(150, 40)).toBe(150)
  expect(openingHeight(40)).toBe(150)
})

it('writes the long names of devices above their rows', () => {
  const [shot] = createProject({ shots: [{ devices: [{ model: 'browser' }] }] }).shots
  const [{ id }] = shot.devices
  const key = [{ t: 0, v: 0, ease: 'smooth' as const }]
  const labels = (...paths: string[]) =>
    rowsOf({ ...shot, tracks: Object.fromEntries(paths.map((p) => [p, key])) }, new Set()).map((row) =>
      row.kind === 'group' ? row.name : row.label,
    )
  expect(labels(`devices.${id}.screen.scroll`)).toEqual(['Browser window', 'Scroll'])
  expect(labels(`devices.${id}.position.1`, `devices.${id}.screen.zoom`)).toEqual(['Browser window', 'Up and down', 'Screen zoom'])
  expect(labels('camera.zoom')).toEqual(['Camera zoom'])
})

it('plays a move that is tried out from its first key to its last, waits there, and starts over', () => {
  const trial = { from: 1, to: 3 }
  expect([0, 1, 2, 2.4].map((t) => trialTime(trial, t))).toEqual([1, 2, 3, 3])
  expect(trialTime(trial, 2.7)).toBeCloseTo(1.1)
})

it('names rows in the words of the panels', () => {
  const [shot] = createProject().shots
  const named = (path: string) => trackName(shot, path).field
  expect(named('background.gradient.stops.0.pos')).toBe('colour 1 position')
  expect(named('background.animated.colors.2')).toBe('colour 3')
  expect(named('lighting.gobo.offsetX')).toBe('pattern across')
  expect(named('effects.grain.size')).toBe('grain size')
})
