import { describe, expect, it } from 'vitest'
import {
  ANIMATED_PRESETS,
  CAMERA_ANGLES,
  COMMANDS,
  type CommandContext,
  DEVICES,
  type ImageLayer,
  Project,
  RIG_PRESETS,
  SET_PRESETS,
  Shot,
  type TextLayer,
  createProject,
  createShot,
  coverage,
  evaluateShot,
  fontTracking,
  getPath,
  groundHeight,
  layerSpan,
  pairingLink,
  readPairing,
  resolveCamera,
  runCommand,
  shotFraming,
} from '../src'

const image = { id: 'home', kind: 'image' as const, name: 'home.png', width: 1206, height: 2622 }
const page = { id: 'page', kind: 'image' as const, name: 'long page.png', width: 1206, height: 9000 }
const song = { id: 'song', kind: 'audio' as const, name: 'song.mp3', duration: 90 }

const start = () => createProject({ assets: [image, page, song], shots: [{ name: 'Hero' }] })

/** Pretends every screen is 1 by 2 units, centred on the origin and facing the camera. */
const measure: CommandContext['measure'] = (_, { x, y, w, h }) => ({
  center: [x + w / 2 - 0.5, 1 - 2 * (y + h / 2), 0],
  normal: [0, 0, 1],
  up: [0, 1, 0],
  width: w,
  height: 2 * h,
  screen: { center: [0, 0, 0], width: 1, height: 2 },
})

/** Runs several commands in a row, the way a session does. */
function session(project = start()) {
  const run = (name: string, input: unknown = {}, context: CommandContext = {}) => {
    const result = runCommand(project, name, input, { measure, ...context })
    project = result.project
    return result
  }
  return {
    run,
    get project() {
      return project
    },
    get shot() {
      return project.shots[0]
    },
  }
}

const fail = (name: string, input: unknown, project = start()) => {
  try {
    runCommand(project, name, input, { measure })
  } catch (error) {
    expect((error as Error).name).toBe('CommandError')
    return (error as Error).message
  }
  throw new Error(`${name} should have failed`)
}

describe('registry', () => {
  it('has unique names and descriptions a model can choose by', () => {
    expect(new Set(COMMANDS.map((c) => c.name)).size).toBe(COMMANDS.length)
    for (const c of COMMANDS) expect(c.description.length, c.name).toBeGreaterThan(20)
  })

  it('never mutates its input and keeps the document valid', () => {
    const s = session()
    const steps: [string, unknown][] = [
      ['add_device', { model: DEVICES[0].id }],
      ['set_media', { source: 'home' }],
      ['set_camera', { angle: 'macro', roll: 4 }],
      ['set_focus', { on: { x: 0.5, y: 0.2 }, strength: 9 }],
      ['set_backdrop', { gradient: { stops: [{ color: '#111111', pos: 0 }, { color: '#222222', pos: 1 }] } }],
      ['set_lighting', { rotation: 30, gobo: { pattern: 'window' } }],
      ['set_effects', { grain: { amount: 0.1 } }],
      ['add_text', { text: 'Hello' }],
      ['add_glass', { w: 0.5 }],
      ['add_image', { source: 'home.png', size: 0.06 }],
      ['auto_motion', { areas: [{ x: 0.1, y: 0.1, w: 0.4, h: 0.1 }] }],
      ['set_soundtrack', { source: 'song' }],
      ['duplicate_shot', {}],
      ['set_transition', { shot: '1', type: 'fade' }],
      ['add_move', { move: 'float' }],
    ]
    for (const [name, input] of steps) {
      const before = s.project
      const copy = JSON.stringify(before)
      const { project } = s.run(name, input)
      expect(JSON.stringify(before), name).toBe(copy)
      expect(project, name).not.toBe(before)
      expect(Project.parse(project), name).toEqual(project)
    }
  })

  it('returns the same project when nothing changes', () => {
    const project = start()
    for (const [name, input] of [
      ['set_camera', { yaw: 0 }],
      ['set_backdrop', {}],
      ['set_canvas', { width: 1920 }],
      ['reorder_shots', { order: ['1'] }],
      ['get_project', {}],
    ] as const)
      expect(runCommand(project, name, input).project, name).toBe(project)
  })
})

describe('advice', () => {
  it.each([
    ['unknown command', 'set_cam', {}, 'Did you mean set_camera'],
    ['unknown field', 'set_camera', { zom: 2 }, '"zom" is not an input. Did you mean zoom'],
    ['field that every object has', 'set_camera', { constructor: 2 }, '"constructor" is not an input. Choose one of: '],
    ['model that every object has', 'add_device', { model: 'constructor' }, 'There is no device model "constructor".'],
    ['path that every object has', 'animate', { tracks: [{ path: 'constructor', keys: [{ t: 0, v: 1 }] }] }, '"constructor" cannot be animated. Choose one of: '],
    ['unknown nested field', 'set_lighting', { key: { azimut: 2 } }, '"key.azimut" is not an input. Did you mean azimuth'],
    ['field of a group', 'set_backdrop', { preset: 'aurora' }, '"preset" is not an input. It belongs in animated'],
    ['field of two groups', 'set_lighting', { softness: 1 }, 'It belongs in key or gobo'],
    ['word for a group', 'set_effects', { bloom: 'soft' }, '"bloom" must be an object with any of enabled, strength'],
    ['number too large for a group', 'set_effects', { bloom: 40 }, '"bloom.strength" is 40, the largest allowed value is 3'],
    ['value above the range', 'set_camera', { pitch: 200 }, 'the largest allowed value is 89.9'],
    ['word where true or a word goes', 'set_canvas', { relayout: 'close' }, '"relayout" is "close", use one of: true, closer, whole. Closest: closer.'],
    ['place out of this world', 'transform_device', { position: [1e300, 0, 0] }, '"position.0" is 1e+300, the largest allowed value is 1000000'],
    ['new device out of this world', 'add_device', { model: 'ipad', position: [0, -1e300, 0] }, 'the smallest allowed value is -1000000'],
    ['value below the range', 'set_effects', { exposure: -9 }, 'the smallest allowed value is -5'],
    ['wrong choice', 'set_effects', { tone: 'filmc' }, 'Closest: filmic'],
    ['missing field', 'add_text', {}, '"text" is required'],
    ['wrong colour', 'set_backdrop', { color: 'sky blue' }, '#rrggbb'],
    ['unknown preset', 'set_lighting', { rig: 'sftbox' }, 'Did you mean softbox'],
    ['unknown shot', 'update_shot', { shot: 'Outro', duration: 2 }, 'Shots: 1 "Hero"'],
    ['unknown layer', 'update_layer', { layer: 'x', x: 0 }, 'Use add_text'],
    ['unknown media', 'set_media', { source: 'nope' }, 'home "home.png"'],
    ['wrong kind of media', 'set_media', { source: 'song' }, 'is audio'],
    ['last shot', 'delete_shot', { shot: '1' }, 'only shot'],
    ['cover screen on a slab', 'set_screen', { screen: 'cover', zoom: 2 }, 'has one screen'],
    ['late key', 'animate', { tracks: [{ path: 'camera.yaw', keys: [{ t: 9, v: 1 }] }] }, 'update_shot'],
    ['wrong path', 'animate', { tracks: [{ path: 'camera.jaw', keys: [{ t: 0, v: 1 }] }] }, 'Did you mean camera.yaw'],
    ['key out of range', 'animate', { tracks: [{ path: 'camera.zoom', keys: [{ t: 0, v: 90 }] }] }, 'largest allowed'],
    ['colour key on a number', 'animate', { tracks: [{ path: 'camera.zoom', keys: [{ t: 0, v: '#ffffff' }] }] }, 'takes numbers'],
  ])('%s', (_, name, input, advice) => {
    expect(fail(name, input)).toContain(advice)
  })

  it('forgives what is unambiguous', () => {
    const s = session()
    s.run('set_camera', { yaw: '30', zoom: '1.5' })
    expect(s.shot.camera).toMatchObject({ yaw: 30, zoom: 1.5 })
    s.run('set_backdrop', { color: '#ABC' })
    expect(s.shot.background.color).toBe('#aabbcc')
    s.run('set_effects', { bloom: '{"strength":0.4}' })
    expect(s.shot.effects.bloom).toMatchObject({ enabled: true, strength: 0.4 })
  })

  it('knows other words for an input', () => {
    const s = session()
    s.run('set_set', { set: 'cyclorama' })
    expect(s.shot.set.id).toBe('cyclorama')
    s.run('set_lighting', { preset: 'softbox' })
    expect(s.shot.lighting.rig).toBe('softbox')
    s.run('set_focus', { blur: 8 })
    expect(s.shot.focus.strength).toBe(8)
    s.run('add_text', { title: 'Hello', font_size: 0.1, colour: '#fff' })
    expect(s.shot.layers[0]).toMatchObject({ text: 'Hello', size: 0.1, color: '#ffffff' })
    s.run('animate', { tracks: { path: 'camera.yaw', keys: [{ time: 0, value: 0 }, { time: 1, value: 9 }] } })
    expect(s.shot.tracks['camera.yaw']).toMatchObject([{ t: 0, v: 0 }, { t: 1, v: 9 }])
    // What was given by its right name stays.
    expect(fail('set_set', { set: 'cyclorama', id: 'none' })).toContain('Did you mean id?')
  })

  it('takes one value for a group of them', () => {
    const s = session()
    s.run('set_effects', { bloom: 0.4, grain: '0.2', chromatic: true, vignette: false })
    const { bloom, grain, chromatic, vignette } = s.shot.effects
    expect([bloom.strength, grain.amount, chromatic.enabled, vignette.enabled]).toEqual([0.4, 0.2, true, false])
    s.run('set_lighting', { gobo: 'Leaves', shadow: 0.3 })
    expect(s.shot.lighting).toMatchObject({ gobo: { pattern: 'leaves' }, shadow: { opacity: 0.3 } })
    s.run('set_lighting', { gobo: false })
    expect(s.shot.lighting.gobo.pattern).toBe('none')
    s.run('set_backdrop', { gradient: ['#fff', '#808080', '#000'] })
    expect(s.shot.background.gradient.stops.map((stop) => [stop.color, stop.pos])).toEqual([
      ['#ffffff', 0],
      ['#808080', 0.5],
      ['#000000', 1],
    ])
    s.run('add_device', { model: 'iphone-17-pro', position: { x: 2, y: 0, z: 0 } })
    expect(s.shot.devices[1].position).toEqual([2, 0, 0])
  })
})

describe('reading and cutting', () => {
  it('names the curve of a key where it is not the usual one', () => {
    const s = session()
    const keys = [{ t: 0, v: 0, ease: 'out' }, { t: 1, v: 5 }, { t: 2, v: 9, ease: [0.2, 0, 0.1, 1] }, { t: 3, v: 0 }]
    s.run('animate', { tracks: [{ path: 'camera.yaw', keys }] })
    expect(s.run('get_project').summary).toContain('camera.yaw (0s 0 out, 1s 5, 2s 9 [0.2 0 0.1 1], 3s 0)')
  })

  it('cuts off the beginning of a shot', () => {
    const s = session()
    s.run('animate', { tracks: [{ path: 'camera.yaw', keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 20 }] }] })
    s.run('update_shot', { cutStart: 1 })
    expect(s.shot.duration).toBe(3)
    expect(evaluateShot(s.shot, 0).camera.yaw).toBeCloseTo(10, 1)
    expect(() => s.run('update_shot', { cutStart: 5 })).toThrow('at most 2.8 s')
  })

  it('says which focus areas a shorter shot has no more time for', () => {
    const area = (at: number) => ({ id: `a${at}`, deviceId: 'd', x: 0, y: 0, w: 1, h: 1, at })
    const areas = [area(0.5), area(1), area(2), area(6)]
    const p = createProject({ shots: [{ name: 'Tour', duration: 8, devices: [{ id: 'd' }], motion: { areas } }] })
    const cut = runCommand(p, 'update_shot', { cutStart: 2.5, duration: 3 })
    expect(cut.summary).toBe(
      'Shot "Tour": the first 2.5 s cut off, duration 8 to 3. The focus areas at 0.5 s and 1 s are gone with it. The focus area at 3.5 s is after the end now.',
    )
    expect(cut.project.shots[0].motion.areas.map((a) => [a.at, a.hold])).toEqual([[0, 0.5], [3.5, 1]])
    expect(runCommand(p, 'update_shot', { cutStart: 2.5, splitAt: 2 }).summary).toContain('are gone with it. Split "Tour"')
    expect(runCommand(p, 'update_shot', { cutStart: 0.6 }).summary).not.toContain('focus area')
    expect(runCommand(p, 'update_shot', { cutStart: 2, duration: 8 }).summary).toContain('the first 2 s cut off')
  })

  it('says so as well when the music takes the time from an area', () => {
    const assets = [
      { id: 'film', kind: 'video' as const, name: 'demo.mp4', duration: 20 },
      { id: 'song', kind: 'audio' as const, name: 'song.mp3', duration: 60 },
    ]
    const areas = [5.2, 7].map((at) => ({ id: `a${at}`, deviceId: 'd', x: 0, y: 0, w: 1, h: 1, at, hold: 0.3 }))
    const shot = { name: 'Tour', duration: 10, devices: [{ id: 'd', screen: { assetId: 'film' } }], motion: { areas } }
    const s = session(createProject({ assets, shots: [shot], soundtrack: { assetId: 'song', beat: { tempo: 60, at: 1.6 } } }))
    s.run('update_shot', { splitAt: 5 })
    const { summary } = s.run('set_soundtrack', { cutsOnBeat: true })
    expect(summary).toContain('It moved 0.6 s. The focus area at 0.2 s is gone with the beginning of "Tour 2".')
    expect(s.project.shots[1].motion.areas.map((a) => a.at)).toEqual([expect.closeTo(1.4)])
  })
})

describe('what a caller cannot see', () => {
  it('says that words lie on the device, and where there is room', () => {
    const s = session()
    const { summary } = s.run('add_text', { text: 'Know the tide', x: 0.5, y: 0.5, align: 'center' })
    expect(summary).toMatch(/That is on the device \(0\.\d+ to 0\.\d+ across, 0\.\d+ to 0\.\d+ down\)\. Free: x/)
    const free = /Free: x (\S+), y (\S+), align (\w+), width (\S+)\.$/.exec(summary)!
    const [x, y, align, width] = [Number(free[1]), Number(free[2]), free[3], Number(free[4])]
    expect(s.run('update_layer', { layer: '1', x, y, align, width }).summary).not.toContain('That is')
    // Nothing to say about words that found their own place.
    expect(s.run('add_text', { text: 'Before you go' }).summary).not.toContain('That is')
  })

  it('says that a layer runs off the picture, hides behind the device or covers another', () => {
    const s = session()
    expect(s.run('add_text', { text: 'A line that is far too long', x: 0.8, y: 0.05, size: 0.1 }).summary).toContain('past the edge')
    expect(s.run('add_text', { text: 'Hi', depth: 'behind', x: 0.5, y: 0.5, align: 'center' }).summary).toContain('100 percent behind')
    expect(s.run('add_text', { text: 'Too', x: 0.85, y: 0.05 }).summary).toContain('on layer "A line that is far too long"')
  })

  it('says when the camera brings the device under words, and when', () => {
    const s = session()
    s.run('add_text', { text: 'Tide', x: 0.06, y: 0.5 })
    expect(s.run('set_camera', { yaw: 10 }).summary).not.toContain('is under')
    expect(s.run('set_camera', { panX: 1.6 }).summary).toMatch(/The device is under "Tide" now \(.+\)\. (Free|There is room)/)
    const t = session()
    t.run('add_text', { text: 'Tide', x: 0.06, y: 0.5 })
    const keys = [{ t: 0, v: 0 }, { t: 4, v: 1.6 }]
    expect(t.run('animate', { tracks: [{ path: 'camera.panX', keys }] }).summary).toMatch(/under "Tide" now \(.+, at \d s\)/)
  })

  it('counts the length of the film along', () => {
    const s = session()
    expect(s.run('add_shot', { duration: 7 }).summary).toContain('The film now lasts 11 s.')
    expect(s.run('update_shot', { shot: '2', duration: 6 }).summary).toContain('The film now lasts 10 s.')
    expect(s.run('set_soundtrack', { source: 'song' }).summary).toContain('90 s for a film of 10 s, and fades out over 2.5 s where the film ends')
  })

  it('mentions what words lie on once, not each time they change', () => {
    const s = session()
    s.run('add_text', { text: 'Tide', x: 0.5, y: 0.5, align: 'center' })
    expect(s.run('update_layer', { layer: '1', text: 'Tides' }).summary).not.toContain('That is')
    expect(s.run('update_layer', { layer: '1', y: 0.52 }).summary).toContain('That is on the device')
  })
})

describe('layers among others', () => {
  it('stacks, copies and swaps them', () => {
    const logo = { id: 'logo', kind: 'image' as const, name: 'logo.png', width: 400, height: 100, cutout: true }
    const s = session(createProject({ assets: [image, logo], shots: [{ name: 'Hero' }, { name: 'Macro' }] }))
    s.run('add_image', { source: 'logo' })
    s.run('add_text', { text: 'Tide' })
    s.run('animate', { tracks: [{ path: `layers.${s.shot.layers[0].id}.opacity`, keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }] })
    expect(s.run('update_layer', { layer: 'logo.png', stack: 'top' }).summary).toContain('now 2 of 2 from the back')
    expect(s.shot.layers.map((l) => l.type)).toEqual(['text', 'image'])
    expect(s.run('update_layer', { layer: 'logo.png', stack: 'up' }).summary).toContain('already looks like that')
    expect(s.run('update_layer', { layer: 'logo.png', copyTo: ['Macro'] }).summary).toContain('Copied it to "Macro".')
    const [copy] = s.project.shots[1].layers
    expect(copy.id).not.toBe(s.shot.layers[1].id)
    expect(Object.keys(s.project.shots[1].tracks)).toEqual([`layers.${copy.id}.opacity`])
    s.run('update_layer', { layer: 'logo.png', source: 'home' })
    expect(s.shot.layers[1]).toMatchObject({ assetId: 'home', name: 'home.png' })
    expect(() => s.run('update_layer', { layer: 'Tide', source: 'home' })).toThrow('needs font')
  })

  it('has the animation of a copy end with a shorter shot', () => {
    const s = session(createProject({ shots: [{ name: 'Hero', duration: 6 }, { name: 'Macro', duration: 2.5 }] }))
    s.run('add_text', { shot: 'Hero', text: 'Tide' })
    const path = (field: string) => `layers.${s.shot.layers[0].id}.${field}`
    const keys = (...values: [number, number][]) => values.map(([t, v]) => ({ t, v }))
    s.run('animate', {
      shot: 'Hero',
      tracks: [
        { path: path('opacity'), keys: keys([0, 0], [0.5, 1], [5.5, 1], [6, 0]) },
        { path: path('x'), keys: keys([0, 0.3], [4, 0.6]) },
      ],
    })
    const { summary } = s.run('update_layer', { shot: 'Hero', layer: 'Tide', copyTo: ['Macro'] })
    expect(summary).toContain('Its animation ends sooner in "Macro", which is shorter.')
    const [, macro] = s.project.shots
    const [{ id }] = macro.layers
    expect(macro.tracks[`layers.${id}.opacity`].map((k) => [k.t, k.v])).toEqual([[0, 0], [0.5, 1], [2, 1], [2.5, 0]])
    expect(macro.tracks[`layers.${id}.x`].at(-1)).toMatchObject({ t: 2.5, v: 0.6 })
    expect(s.shot.tracks[path('x')].at(-1)!.t).toBe(4)
  })

  it('stacks a copy like the layer it is of', () => {
    const s = session(createProject({ shots: [{ name: 'Hero' }, { name: 'Macro' }] }))
    for (const shot of ['Hero', 'Macro']) for (const text of ['Tide', 'Out now']) s.run('add_text', { shot, text })
    s.run('add_text', { shot: 'Hero', text: 'Card' })
    const order = () => s.project.shots.map((shot) => shot.layers.map((l) => (l.type === 'text' ? l.text : '')))
    s.run('update_layer', { shot: 'Hero', layer: 'Card', stack: 'bottom', copyTo: ['Macro'] })
    expect(order()).toEqual([['Card', 'Tide', 'Out now'], ['Card', 'Tide', 'Out now']])
    s.run('add_text', { shot: 'Hero', text: 'Line' })
    s.run('update_layer', { shot: 'Hero', layer: 'Line', stack: 'down', copyTo: ['Macro'] })
    expect(order()).toEqual([['Card', 'Tide', 'Line', 'Out now'], ['Card', 'Tide', 'Line', 'Out now']])
    s.run('add_text', { shot: 'Hero', text: 'Free' })
    s.run('update_layer', { shot: 'Hero', layer: 'Free', copyTo: ['Macro'] })
    expect(order()[1].at(-1)).toBe('Free')
  })
})

describe('projects', () => {
  const projects = [{ id: 'old', name: 'Spring film' }]

  it('starts a new one and leaves the open one alone', () => {
    const open = start()
    const { project, opens, summary } = runCommand(open, 'set_canvas', { project: 'new', name: 'Launch', format: '9:16' })
    expect(opens).toBe(project.id)
    expect(project.id).not.toBe(open.id)
    expect(project).toMatchObject({ name: 'Launch', canvas: { width: 1080, height: 1920 }, assets: [] })
    expect(summary).toContain(`"${open.name}" is kept as it was`)
  })

  it('promises a way back only to a project that is kept', () => {
    const open = start()
    const said = (kept: typeof projects) => runCommand(open, 'set_canvas', { project: 'new' }, { projects: kept }).summary
    expect(said([...projects, open])).toContain(`"${open.id}" goes back to it`)
    expect(said(projects)).not.toContain('goes back')
  })

  it('goes on with a copy, or opens another', () => {
    const open = start()
    const copy = runCommand(open, 'set_canvas', { project: 'copy' }, { projects })
    expect(copy.project).toMatchObject({ name: `${open.name} copy`, shots: open.shots })
    expect(copy.opens).toBe(copy.project.id)
    expect(runCommand(open, 'set_canvas', { project: 'spring film' }, { projects }).opens).toBe('old')
    expect(() => runCommand(open, 'set_canvas', { project: 'Sprong film' }, { projects })).toThrow('Did you mean Spring film?')
    expect(() => runCommand(open, 'set_canvas', { project: 'Spring film', fps: 30 }, { projects })).toThrow('second call')
  })
})

describe('devices', () => {
  it('says when other hardware crops the picture', () => {
    const page = { id: 'page', kind: 'image', name: 'page.png', mime: 'image/png', width: 2880, height: 1800 } as const
    const open = (asset: object) =>
      session(createProject({ assets: [{ ...page, ...asset }], shots: [{ devices: [{ model: 'macbook-pro-14', screen: { assetId: 'page' } }] }] }))
    const s = open({})
    const { summary } = s.run('set_device', { model: 'iphone 17 pro' })
    expect(summary).toContain('The media is 2880 x 1800')
    expect(summary).toContain('its sides are cropped. Fit "contain" shows all of it.')
    expect(summary).not.toContain('suits it better')
    expect(s.run('set_device', { finish: s.shot.devices[0].finish === 'silver' ? 'deep-blue' : 'silver' }).summary).not.toContain('The media is')
    expect(open({}).run('set_device', { model: 'macbook pro 16' }).summary).not.toContain('The media is')
  })

  it('puts other hardware where the old one was', () => {
    const wide = { devices: [{ model: 'macbook-pro-14' }], camera: { yaw: 24, pitch: 10, zoom: 1.1, panX: 0.4 } }
    const s = session(createProject({ canvas: { width: 1600, height: 1000 }, shots: [wide] }))
    const place = () => coverage(s.shot, 1.6)
    const was = place()
    const { summary } = s.run('set_device', { model: 'iphone 17 pro' })
    const is = place()
    expect(summary).toContain('Moved the camera to fit')
    expect(is.x).toBeCloseTo(was.x, 1)
    // As much of the picture as a phone can take without leaving it.
    expect(is.halfHeight).toBeGreaterThan(0.75)
    expect(Math.abs(is.y) + is.halfHeight).toBeLessThan(1)
    // Close up the camera stays with the detail.
    s.run('set_camera', { angle: 'macro' })
    s.run('set_device', { model: 'pixel 10 pro' })
    expect(s.shot.camera.zoom).toBeCloseTo(3.2, 0)
  })

  it('lets a cover screen show the main one again', () => {
    const s = session(createProject({ assets: [image], shots: [{ devices: [{ model: 'iphone-duo' }] }] }))
    s.run('set_media', { source: 'home', screen: 'cover' })
    expect(s.shot.devices[0].screen2?.assetId).toBe('home')
    s.run('set_screen', { screen: 'cover', assetId: null })
    expect(s.shot.devices[0].screen2).toBeUndefined()
  })

  it('finds every model by id and by name', () => {
    for (const d of DEVICES)
      for (const query of [d.id, d.name, d.name.toUpperCase(), d.id.replaceAll('-', ' ')])
        expect(session().run('set_device', { model: query }).project.shots[0].devices[0].model).toBe(d.id)
  })

  it('understands loose names', () => {
    const find = (model: string) => session().run('set_device', { model }).project.shots[0].devices[0].model
    const has = (id: string) => DEVICES.some((d) => d.id === id)
    if (has('macbook-pro-14')) {
      expect(find('macbook pro 14')).toBe('macbook-pro-14')
      expect(find('MacBook Pro 14-inch')).toBe('macbook-pro-14')
      expect(find('mbp 14"')).toBe('macbook-pro-14')
    }
    if (has('iphone-17-pro')) expect(find('iPhone17 Pro')).toBe('iphone-17-pro')
    for (const family of ['phone', 'laptop', 'tablet', 'watch', 'monitor'])
      if (DEVICES.some((d) => d.family === (family === 'monitor' ? 'display' : family)))
        expect(DEVICES.find((d) => d.id === find(family))!.family).toBe(family === 'monitor' ? 'display' : family)
  })

  it('picks a valid finish when the model changes', () => {
    for (const d of DEVICES) {
      const device = session().run('set_device', { model: d.id }).project.shots[0].devices[0]
      expect(d.finishes.map((f) => f.id)).toContain(device.finish)
    }
    expect(fail('set_device', { model: 'slab', finish: 'pink' })).toContain('Finishes: black')
  })

  it('stands a new device beside the others and shows all of them', () => {
    const s = session(createProject({ shots: [{ devices: [{ model: 'slab' }] }] }))
    const { summary } = s.run('add_device', { model: 'slab' })
    const [a, b] = s.shot.devices
    expect(b.position[0] - a.position[0]).toBeGreaterThan(2.88)
    expect(b).toMatchObject({ grounded: true, position: [b.position[0], 0, 0] })
    expect(summary).toMatch(/Moved the camera to show all of them: .*zoom/)
    expect(s.shot.camera.zoom).toBeLessThan(1)
  })

  it('leaves a device where it stands when it lets go of the ground', () => {
    const s = session(createProject({ shots: [{ devices: [{ model: 'macbook-pro-14' }] }] }))
    const { ids } = s.run('add_device', { model: 'iphone-17-pro' })
    s.run('transform_device', { device: ids.device, grounded: false })
    const { size } = DEVICES.find((d) => d.id === 'iphone-17-pro')!
    expect(s.shot.devices[1].position[1]).toBeCloseTo(size[1] / 200, 2)
    s.run('transform_device', { device: ids.device, grounded: true })
    expect(s.shot.devices[1].position[1]).toBe(0)
  })

  it('opens a lid as far as its hinge goes, and says so', () => {
    const s = session()
    const { summary } = s.run('set_device', { model: 'macbook air 13', pose: { lid: 170 } })
    expect(s.shot.devices[0].pose.lid).toBe(130)
    expect(summary).toContain('opens to 130 degrees at most')
    s.run('set_device', { pose: { lid: 100 } })
    expect(s.shot.devices[0].pose.lid).toBe(100)
  })

  it('takes animation and focus along when a device leaves', () => {
    const s = session()
    const { ids } = s.run('add_device', { model: 'slab' })
    s.run('animate', { tracks: [{ path: `devices.${ids.device}.position.x`, keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }] })
    s.run('set_focus', { on: { device: ids.device, x: 0.5, y: 0.5 } })
    s.run('remove_device', { device: ids.device })
    expect(s.shot.devices).toHaveLength(1)
    expect(s.shot.tracks).toEqual({})
    expect(s.shot.focus).toMatchObject({ target: 'auto', deviceId: null })
  })

  it('moves relative to where a device is', () => {
    const s = session()
    s.run('transform_device', { rotation: [0, 20, 0] })
    s.run('transform_device', { rotation: [0, 15, 0], relative: true })
    expect(s.shot.devices[0].rotation).toEqual([0, 35, 0])
  })

  it('can still be calculated with at the farthest place there is', () => {
    const s = session()
    s.run('transform_device', { position: [-1e6, 1e6, 1e6], rotation: [30, 40, 50] })
    expect(fail('transform_device', { position: [-1, 0, 0], relative: true }, s.project)).toContain('position.0')
    const { summary } = s.run('add_device', { model: 'ipad' })
    expect(summary + s.run('add_text', { text: 'Out now' }).summary).not.toMatch(/NaN|Infinity/)
  })
})

describe('finish', () => {
  it('develops new shots like a photograph and leaves files without a finish alone', () => {
    const s = session()
    expect(s.shot.effects).toMatchObject({ tone: 'photo', bloom: { enabled: true }, vignette: { enabled: true } })
    const { effects, ...bare } = s.shot
    expect(Shot.parse(bare).effects).toMatchObject({ tone: 'natural', bloom: { enabled: false } })
    expect(createShot({ effects: { tone: 'linear' } }).effects).toMatchObject({ tone: 'linear', grain: effects.grain })
  })
})

describe('letter spacing', () => {
  it('is what suits the font in a project that says nothing about it', () => {
    const layers = ['Playfair Display', 'Inter', 'Geist'].map((font, i) => ({ id: `${i}`, type: 'text' as const, text: 'Hi', font }))
    const project = createProject({ shots: [{ layers: [...layers, { id: 'own', type: 'text', text: 'Hi', font: 'Inter', tracking: 0.1 }] }] })
    const got = project.shots[0].layers.map((l) => (l as TextLayer).tracking)
    expect(got).toEqual([...layers.map((l) => fontTracking(l.font)), 0.1])
  })

  it('follows the font until it is set by hand', () => {
    const s = session()
    const { ids } = s.run('add_text', { text: 'One', font: 'Playfair Display' })
    const tracking = () => s.shot.layers.find((l) => l.id === ids.layer)
    expect(tracking()).toMatchObject({ tracking: 0 })
    s.run('update_layer', { layer: ids.layer, font: 'Inter' })
    expect(tracking()).toMatchObject({ tracking: fontTracking('Inter') })
    s.run('update_layer', { layer: ids.layer, tracking: 0.2 })
    s.run('update_layer', { layer: ids.layer, font: 'Playfair Display' })
    expect(tracking()).toMatchObject({ tracking: 0.2 })
  })
})

describe('fonts', () => {
  const file = (id: string, family: string, weight = 400) => ({
    id,
    kind: 'font' as const,
    name: `${id}.ttf`,
    font: { family, weights: [weight, weight] as [number, number] },
  })
  const project = createProject({
    assets: [file('in-project', 'Acme Grotesk')],
    shots: [{ layers: [{ id: 't', type: 'text', text: 'Hi' }] }],
  })
  const fonts = createProject({ assets: [file('brand', 'Brand Sans'), file('brand-bold', 'Brand Sans', 700)] }).assets
  const context = { fonts, installed: (family: string) => family === 'Futura' }
  const set = (font: string) => runCommand(project, 'update_layer', { layer: 't', font }, context).project

  it('knows the ones of the project, of the person and of their computer', () => {
    expect(set('acme grotesk').shots[0].layers[0]).toMatchObject({ font: 'Acme Grotesk' })
    expect(set('Futura').shots[0].layers[0]).toMatchObject({ font: 'Futura' })
    expect(() => set('Futurra')).toThrow('no font "Futurra"')
    expect(runCommand(project, 'list_presets', { kind: 'fonts' }, context).summary).toContain('Brand Sans')
  })

  it('brings every file of a family into the project', () => {
    const next = set('brand sans')
    expect(next.shots[0].layers[0]).toMatchObject({ font: 'Brand Sans' })
    expect(next.assets.map((a) => a.id)).toEqual(['in-project', 'brand', 'brand-bold'])
  })

  it('sets a text in a file that came with the call', () => {
    const { project: next } = runCommand(project, 'add_text', { text: 'New', source: 'in-project' })
    expect(next.shots[0].layers[1]).toMatchObject({ font: 'Acme Grotesk', text: 'New' })
  })
})

describe('media', () => {
  it('starts fresh media uncropped and notes a tall page', () => {
    const s = session()
    s.run('set_screen', { zoom: 2, scroll: 0.5, crop: { x: 0.2, w: 0.5 } })
    const { summary } = s.run('set_media', { source: 'long page.png', fit: 'width' })
    const { screen } = s.shot.devices[0]
    expect(screen).toMatchObject({ assetId: 'page', zoom: 1, scroll: 0, crop: { x: 0, y: 0, w: 1, h: 1 } })
    expect(summary).toContain('screen.scroll')
  })

  it('exchanges the empty device of a new project for one that suits the picture', () => {
    const wide = { ...image, id: 'wide', name: 'wide.png', width: 2880, height: 1800 }
    const fresh = session(createProject({ assets: [wide, image] }))
    expect(fresh.run('set_media', { source: 'wide' }).summary).toContain('took the place of the empty iPhone 17 Pro')
    expect(fresh.shot.devices[0].model).toBe('macbook-pro-14')
    // From here on it is somebody's.
    fresh.run('set_media', { source: 'home' })
    expect(fresh.shot.devices[0].model).toBe('macbook-pro-14')

    const picked = session(createProject({ assets: [wide], shots: [{ devices: [{ model: 'iphone-air' }] }] }))
    expect(picked.run('set_media', { source: 'wide' }).summary).toContain('its sides are cropped')
    expect(picked.shot.devices[0].model).toBe('iphone-air')
  })

  it('drops keyframes that framed the old picture, and only those', () => {
    const s = session()
    s.run('set_media', { source: 'home' })
    const keys = [{ t: 0, v: 0.5 }, { t: 1, v: 1 }]
    const paths = ['screen.zoom', 'screen.offsetY', 'screen.scroll', 'position.y']
    s.run('animate', { tracks: paths.map((path) => ({ path, keys })) })
    const { id } = s.shot.devices[0]
    const all = Object.keys(s.shot.tracks)
    // The same size means a new version of the same picture.
    s.run('set_media', { source: 'home' })
    expect(Object.keys(s.shot.tracks)).toEqual(all)
    const { summary } = s.run('set_media', { source: 'page' })
    expect(Object.keys(s.shot.tracks)).toEqual([`devices.${id}.screen.scroll`, `devices.${id}.position.1`])
    expect(summary).toContain(`old media: devices.${id}.screen.zoom, devices.${id}.screen.offsetY.`)
  })

  it('starts another song from its beginning', () => {
    const s = session(createProject({ assets: [song, { ...song, id: 'short', name: 'short.mp3', duration: 30 }] }))
    s.run('set_soundtrack', { source: 'song', trim: 45, volume: 0.5 })
    s.run('set_soundtrack', { source: 'song', fadeOut: 2 })
    expect(s.project.soundtrack).toMatchObject({ trim: 45, volume: 0.5, fadeOut: 2 })
    s.run('set_soundtrack', { source: 'short' })
    expect(s.project.soundtrack).toMatchObject({ assetId: 'short', trim: 0, volume: 0.5, fadeOut: 2 })
    s.run('set_soundtrack', { source: 'song', trim: 3 })
    expect(s.project.soundtrack?.trim).toBe(3)
  })
})

describe('look', () => {
  it('makes named angles complete', () => {
    const s = session()
    s.run('set_camera', { roll: 9, panX: 1 })
    for (const [angle, { camera, as }] of Object.entries(CAMERA_ANGLES)) {
      s.run('set_camera', { angle })
      // How a phone is seen from above depends on the phone.
      const wanted = as === 'high' ? {} : camera
      expect(s.shot.camera, angle).toMatchObject({ roll: 0, lens: 70, ...wanted })
      expect(Math.abs(s.shot.camera.panX), angle).toBeLessThan(0.1)
    }
  })

  it('lays a phone down for a flat lay and stands it up again', () => {
    const s = session()
    expect(s.run('set_camera', { angle: 'top-down' }).summary).toContain('on its back')
    expect(s.shot.devices[0].rotation).toEqual([-90, 0, 0])
    expect(fail('set_camera', { angle: 'macro', frame: { x: 0, y: 0, w: 1, h: 0.2 } }, s.project)).toContain('first')
    s.run('set_camera', { angle: 'front' })
    expect(s.shot.devices[0].rotation).toEqual([0, 0, 0])
    s.run('set_device', { model: 'macbook pro 14' })
    s.run('set_camera', { angle: 'top-down' })
    expect(s.shot.devices[0].rotation).toEqual([0, 0, 0])
  })

  it('frames part of a screen from any angle', () => {
    const s = session()
    s.run('set_camera', { angle: 'macro', frame: { x: 0.2, y: 0.1, w: 0.3, h: 0.05 } })
    expect(s.shot.camera.yaw).toBe(CAMERA_ANGLES.macro.camera.yaw)
    expect(s.shot.camera.zoom).toBeGreaterThan(3)
    expect(s.shot.camera.panY).toBeGreaterThan(0)
  })

  it('puts focus on a spot of the screen', () => {
    const s = session()
    s.run('set_focus', { on: { x: 0.5, y: 0.25 } })
    expect(s.shot.focus).toMatchObject({ enabled: true, target: 'point', deviceId: s.shot.devices[0].id })
    expect(s.shot.focus.point[1]).toBeCloseTo(0.5)
  })

  it('follows the backdrop field that was given', () => {
    const s = session()
    s.run('set_backdrop', { animated: { preset: ANIMATED_PRESETS[0].name } })
    expect(s.shot.background).toMatchObject({ type: 'animated', animated: { preset: ANIMATED_PRESETS[0].id } })
    s.run('set_backdrop', { source: 'home' })
    expect(s.shot.background).toMatchObject({ type: 'image', image: { assetId: 'home' } })
    s.run('set_backdrop', { color: '#101010' })
    expect(s.shot.background.type).toBe('color')
  })

  it('accepts presets by id and name', () => {
    const s = session()
    for (const r of RIG_PRESETS) {
      s.run('set_lighting', { rig: r.name })
      expect(s.shot.lighting.rig).toBe(r.id)
    }
    for (const p of SET_PRESETS) {
      s.run('set_set', { id: p.id })
      expect(s.shot.set.id).toBe(p.id)
    }
  })
})

describe('layers', () => {
  it('finds room for text that was given no place, and keeps to one that was', () => {
    const s = session(createProject({ shots: [{ devices: [{ model: 'slab' }] }] }))
    const first = s.run('add_text', { text: 'Ship faster' })
    const second = s.run('add_text', { text: 'Today' })
    const at = (id?: string) => s.shot.layers.find((l) => l.id === id)!
    expect(at(first.ids.layer).y).not.toBe(at(second.ids.layer).y)
    const { ids } = s.run('add_text', { text: 'Here', x: 0.5, y: 0.5 })
    expect(at(ids.layer)).toMatchObject({ x: 0.5, y: 0.5 })
  })

  it('keeps words inside their room unless told not to, or given a size', () => {
    const s = session()
    const fit = () => (s.shot.layers[0] as TextLayer).fit
    // Nobody chose a place, so there is room for two lines of any words.
    s.run('add_text', { text: 'Ship faster' })
    expect(fit()).toBe('')
    s.run('update_layer', { layer: '1', text: 'Another headline' })
    expect(fit()).toBe('')
    s.run('update_layer', { layer: '1', size: 0.05 })
    expect(fit()).toBe('Another headline')
    s.run('update_layer', { layer: '1', fit: false })
    expect(fit()).toBeNull()
    s.run('update_layer', { layer: '1', fit: true })
    expect(fit()).toBe('Another headline')
    s.run('remove_layer', { layer: '1' })
    s.run('add_text', { text: 'Placed by hand', x: 0.5, y: 0.2 })
    expect(fit()).toBe('Placed by hand')
    s.run('remove_layer', { layer: '1' })
    s.run('add_text', { text: 'As it is', fit: false })
    expect(fit()).toBeNull()
  })

  it('gives an opaque picture a soft shadow, and a cut-out one none', () => {
    const picture = (id: string, more: object) => ({ id, kind: 'image' as const, name: `${id}.png`, width: 900, height: 600, ...more })
    const project = createProject({
      assets: [
        picture('screenshot', { cutout: false }),
        picture('logo', { cutout: true }),
        picture('photo', { mime: 'image/jpeg' }),
        picture('unknown', { mime: 'image/png' }),
      ],
      shots: [{}],
    })
    const shadow = (source: string, more = {}) =>
      (session(project).run('add_image', { source, ...more }).project.shots[0].layers[0] as ImageLayer).shadow
    expect(['screenshot', 'logo', 'photo', 'unknown'].map((id) => shadow(id))).toEqual([0.3, 0, 0.3, 0])
    expect(shadow('screenshot', { shadow: 0 })).toBe(0)
  })

  it('adds, finds by text, updates and removes', () => {
    const s = session()
    s.run('add_text', { text: 'Ship faster', y: 0.1 })
    s.run('update_layer', { layer: 'ship faster', size: 0.05 })
    expect(s.shot.layers[0]).toMatchObject({ size: 0.05, y: 0.1, type: 'text' })
    expect(fail('update_layer', { layer: '1', refraction: 1 }, s.project)).toContain('A text layer has no refraction')
    s.run('animate', { tracks: [{ path: 'layers.0.reveal', keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }] })
    s.run('remove_layer', { layer: '1' })
    expect(s.shot.layers).toEqual([])
    expect(s.shot.tracks).toEqual({})
  })
})

describe('motion', () => {
  it('brings text in with one call, and says what a layer move needs', () => {
    const s = session()
    const { ids } = s.run('add_text', { text: 'Ship faster' })
    s.run('add_move', { move: 'words', layer: ids.layer })
    const { duration } = s.shot
    const seen = (t: number) => getPath(evaluateShot(s.shot, t), `layers.${ids.layer}.reveal`)
    expect(seen(0)).not.toEqual(seen(duration))
    expect(fail('add_move', { move: 'words' }, s.project)).toMatch(/layer/)
  })

  it('writes exact paths from short ones', () => {
    const s = session()
    const { id } = s.shot.devices[0]
    const keys = [
      { t: 2, v: 1 },
      { t: 0, v: 0, ease: 'linear' },
    ]
    s.run('animate', { tracks: ['screen.scroll', 'devices.0.pose.unfold', 'position.x'].map((path) => ({ path, keys })) })
    expect(Object.keys(s.shot.tracks)).toEqual([
      `devices.${id}.screen.scroll`,
      `devices.${id}.pose.unfold`,
      `devices.${id}.position.0`,
    ])
    expect(s.shot.tracks[`devices.${id}.screen.scroll`]).toEqual([
      { t: 0, v: 0, ease: 'linear' },
      { t: 2, v: 1, ease: 'smooth' },
    ])
  })

  it('replaces or merges keys', () => {
    const s = session()
    const track = (t: number, v: number) => ({ tracks: [{ path: 'camera.yaw', keys: [{ t, v }] }] })
    s.run('animate', track(0, 1))
    s.run('animate', { ...track(2, 5), merge: true })
    expect(s.shot.tracks['camera.yaw']).toHaveLength(2)
    s.run('animate', track(1, 3))
    expect(s.shot.tracks['camera.yaw']).toHaveLength(1)
  })

  it('warns when keyframes hide a plain value', () => {
    const s = session()
    s.run('animate', { tracks: [{ path: 'camera.yaw', keys: [{ t: 0, v: 0 }, { t: 1, v: 20 }] }] })
    expect(s.run('set_camera', { yaw: 5 }).summary).toContain('camera.yaw is animated')
  })

  it('warns only about what a call changes', () => {
    const s = session()
    const keys = [{ t: 0, v: 1 }, { t: 1, v: 2 }]
    s.run('animate', { tracks: ['scale', 'position.y'].map((path) => ({ path, keys })) })
    expect(s.run('transform_device', { scale: 1.5 }).summary).toMatch(/\.scale is animated/)
    expect(s.run('transform_device', { position: [1, 0, 0] }).summary).toMatch(/\.position\.1 is animated/)
    expect(s.run('transform_device', { rotation: [0, 20, 0] }).summary).not.toContain('animated')
  })

  it('reads two keys at one moment as a jump', () => {
    const s = session()
    const animate = (path: string, keys: [t: number, v: number][]) =>
      s.run('animate', { tracks: [{ path, keys: keys.map(([t, v]) => ({ t, v })) }] }).summary
    const yaw = (t: number) => evaluateShot(s.shot, t).camera.yaw

    expect(animate('camera.yaw', [[0, 0], [2, 0], [2, 180], [4, 180]])).toContain('with a jump at 2 s')
    expect([1, 1.999, 2, 3].map(yaw)).toEqual([0, 0, 180, 180])

    animate('camera.yaw', [[0, 0], [2, 90], [2, 10], [4, 20]])
    expect(yaw(2 - 1 / 60)).toBeCloseTo(90, 6)
    expect(yaw(2)).toBe(10)

    expect(animate('camera.yaw', [[0, 5], [0, 5], [1, 9]])).not.toContain('jump')
    expect(s.shot.tracks['camera.yaw']).toHaveLength(2)
  })

  it('stores the curve it plays', () => {
    const s = session()
    s.run('animate', { tracks: [{ path: 'camera.yaw', keys: [{ t: 0, v: 0, ease: [-1, 0, 2, 1.4] }, { t: 1, v: 9 }] }] })
    expect(s.shot.tracks['camera.yaw'][0].ease).toEqual([0, 0, 1, 1.4])
  })

  it('clears by group', () => {
    const s = session()
    const keys = [{ t: 0, v: 0.2 }]
    s.run('animate', { tracks: ['camera.yaw', 'camera.pitch', 'effects.exposure'].map((path) => ({ path, keys })) })
    s.run('clear_animation', { paths: ['camera'] })
    expect(Object.keys(s.shot.tracks)).toEqual(['effects.exposure'])
    s.run('clear_animation')
    expect(s.shot.tracks).toEqual({})
  })

  it('clears a group by the names animate takes, and has nothing to say against one that holds no keys', () => {
    const s = session()
    const [device] = s.shot.devices
    for (const group of ['camera', 'lighting', 'devices', 'layers', 'position', 'screen', 'pose', `devices.${device.id}`])
      expect(s.run('clear_animation', { paths: [group] }).summary, group).toContain('Nothing to clear')
    s.run('animate', { tracks: ['position.x', 'pose.lid', 'camera.yaw'].map((path) => ({ path, keys: [{ t: 0, v: 1 }] })) })
    s.run('clear_animation', { paths: ['position', 'devices.0.pose'] })
    expect(Object.keys(s.shot.tracks)).toEqual(['camera.yaw'])
    expect(fail('clear_animation', { paths: ['transition'] })).toContain('Use set_transition')
  })

  it('animates only what moves, and says who changes the rest', () => {
    const keys = [{ t: 0, v: 1 }, { t: 1, v: 2 }]
    const to = (path: string) => fail('animate', { tracks: [{ path, keys }] })
    expect(to('duration')).toContain('"duration" cannot be animated. Use update_shot to change it.')
    expect(to('transition.duration')).toContain('Use set_transition')
    expect(to('motion.fill')).toContain('Use auto_motion')
    expect(to('elapsed')).toContain('cannot be animated')
  })

  it('writes ready-made moves around the composition', () => {
    const s = session()
    s.run('set_camera', { angle: 'hero' })
    const { summary } = s.run('add_move', { move: 'push in' })
    expect(summary).toContain('camera.zoom')
    expect(s.shot.tracks['camera.zoom'].length).toBeGreaterThan(1)
    expect(fail('add_move', { move: 'lid-open' })).toContain('needs another kind of device')
    expect(fail('add_move', { move: 'orbt' })).toContain('orbit')
    s.run('add_move', { move: 'rise', at: 3.1 })
    expect(s.shot.tracks[`devices.${s.shot.devices[0].id}.position.1`][0].t).toBeCloseTo(3.1)
    expect(fail('add_move', { move: 'rise', at: 3.5 })).toContain('Start it by 3.1 s')
  })

  it('films areas and gives them the time they need', () => {
    const s = session()
    const areas = [0.1, 0.4, 0.7].map((y) => ({ x: 0.1, y, w: 0.5, h: 0.1, hold: 2 }))
    const { summary } = s.run('auto_motion', { areas, style: 'Punch' })
    expect(s.shot.duration).toBeGreaterThan(6)
    expect(summary).toContain('now lasts')
    expect(s.shot.motion).toMatchObject({ style: 'punch', areas: areas.map((a) => a) })
    expect(s.shot.tracks['camera.zoom'].length).toBeGreaterThan(2)
    expect(fail('auto_motion', {})).toContain('Pass areas')
  })

  it('lets words go before the camera comes close, and says how to keep them', () => {
    const s = session()
    s.run('update_shot', { duration: 8 })
    s.run('add_text', { text: 'Reviews in half the time' })
    const [words] = s.shot.layers
    const areas = [{ x: 0.1, y: 0.45, w: 0.5, h: 0.1, at: 4 }]
    const { summary } = s.run('auto_motion', { areas })
    expect(summary).toMatch(/"Reviews in half the time" goes at [\d.]+ s and is back at [\d.]+ s, while the device leaves room for it\./)
    expect(summary).not.toContain('The device is under')
    const to = layerSpan(s.shot, words.id).away!.from
    expect(to).toBeLessThan(4)
    expect(s.run('auto_motion', { areas: [{ ...areas[0], at: 6 }] }).summary).not.toContain('goes at')
    expect(layerSpan(s.shot, words.id).to).toBeGreaterThan(to)
    s.run('clear_animation', { paths: [`layers.${words.id}`] })
    s.run('auto_motion', { areas })
    expect(layerSpan(s.shot, words.id)).toMatchObject({ from: 0, to: s.shot.duration })
    expect(layerSpan(s.shot, words.id).away).toBeUndefined()
    const other = session()
    other.run('add_text', { text: 'Tide' })
    expect(other.run('add_move', { move: 'reveal' }).summary).toMatch(/"Tide" comes at [\d.]+ s/)
  })

  it('says that words lie on a device that runs past the picture', () => {
    const s = session()
    s.run('set_camera', { zoom: 4 })
    const { summary } = s.run('add_text', { text: 'Tide' })
    expect(summary).toMatch(/on the device \(.+\)\. There is room once the camera steps back: set_camera zoom/)
  })

  it('does not call a place free where there are words already', () => {
    const s = session()
    s.run('set_camera', { panY: 6 })
    const said = Array.from({ length: 8 }, () => s.run('add_text', { text: 'Tide' }).summary)
    const crowded = said.filter((summary) => summary.includes('on layer "Tide"'))
    expect(crowded.length).toBeGreaterThan(0)
    for (const summary of crowded) expect(summary).toContain('No part of the picture is free.')
  })

  it('has the camera at an area when something happens there', () => {
    const s = session()
    s.run('update_shot', { duration: 10 })
    const areas = [{ x: 0.1, y: 0.1, w: 0.5, h: 0.2, at: 3 }, { x: 0.1, y: 0.7, w: 0.5, h: 0.2, at: 7 }]
    s.run('auto_motion', { areas })
    expect(s.shot.motion.areas.map((a) => a.at)).toEqual([3, 7])
    expect(s.shot.duration).toBe(10)
    expect(s.shot.tracks['camera.zoom'].map((k) => k.t)).toEqual(expect.arrayContaining([3, 7]))
  })

  it('visits the moments the editor found in a recording, and says what and where they are', () => {
    const take = { id: 'take', kind: 'video' as const, name: 'take.mp4', width: 1206, height: 2622, duration: 10 }
    const s = session(createProject({ assets: [take, image], shots: [{ name: 'Hero', duration: 10 }] }))
    expect(fail('auto_motion', { find: true }, s.project)).toContain('No screen in "Hero" shows a recording')
    s.run('set_media', { source: 'take' })
    expect(fail('auto_motion', { find: true }, s.project)).toContain('needs the open editor')
    const { shot } = s
    const area = { id: 'a', deviceId: shot.devices[0].id, x: 0.05, y: 0.7, w: 0.9, h: 0.2, at: 3, hold: 1.5, still: false }
    const found = [area, { ...area, id: 'b', x: 0, y: 0.02, w: 0.4, at: 7.25, still: true }]
    const nothing = s.run('auto_motion', { find: true }, { findings: { shot, found: [], hidden: 0 } })
    expect(nothing.project.shots[0]).toBe(shot)
    expect(nothing.summary).toContain('In the 10 s of the shot nothing larger than a pointer changes')
    expect(s.run('auto_motion', { find: true }, { findings: { shot, found: [], hidden: 2 } }).summary).toContain('fit "contain"')
    expect(() => s.run('auto_motion', { find: true }, { findings: { shot, found: null, hidden: 0 } })).toThrow('cannot look through "take.mp4"')
    expect(() => s.run('auto_motion', { find: true }, { findings: { shot: { ...shot }, found, hidden: 0 } })).toThrow('was changed while')
    expect(() => s.run('auto_motion', { find: true, areas: [] })).toThrow('not both')
    const { summary } = s.run('auto_motion', { find: true, style: 'punch' }, { findings: { shot, found, hidden: 1 } })
    expect(summary).toContain('Found 2 moments in "take.mp4"')
    expect(summary).toContain('1. at 3 s for 1.5 s, something changes on 18 percent of the screen, bottom: x 0.05, y 0.7, w 0.9, h 0.2')
    expect(summary).toContain('2. at 7.25 s for 1.5 s, what stands out on a page at rest, top left')
    expect(summary).toContain('1 more in a part that does not fit')
    expect(summary).toContain('times [3.75, 8]')
    expect(s.shot.motion).toMatchObject({ style: 'punch', areas: [{ at: 3 }, { at: 7.25 }] })
    expect(s.shot.motion.areas[0]).not.toHaveProperty('still')
    // A longer shot would play the start of the recording again.
    expect(s.shot.duration).toBe(10)
    expect(summary).not.toContain('The shot ends after')
    // Most of it would go unseen, and nobody who only reads the answer could know.
    s.run('update_shot', { duration: 4 })
    const short = s.run('auto_motion', { find: true }, { findings: { shot: s.shot, found: [area], hidden: 0 } })
    expect(short.summary).toContain('The shot ends after 4 s and the recording goes on until 10 s.')
  })

  it.each([['iphone-17-pro', '16:9'], ['studio-display', '9:16']])('keeps the camera above the ground of %s', (model, format) => {
    const s = session()
    s.run('set_canvas', { format })
    s.run('set_device', { model })
    s.run('auto_motion', { areas: [{ x: 0, y: 0, w: 1, h: 1 }], style: 'flyover', drama: 1 })
    const { anchor, radius, aspect } = shotFraming(s.shot, s.project.canvas.width / s.project.canvas.height)
    for (let t = 0; t <= s.shot.duration; t += 0.1) {
      const { position } = resolveCamera(evaluateShot(s.shot, t).camera, anchor, radius, aspect)
      expect(position[1]).toBeGreaterThan(groundHeight(s.shot))
    }
  })

  it('goes by the ground that was measured where there is one', () => {
    /** The lowest the camera gets on its way to the foot of the screen. */
    const lowest = (floor?: number) => {
      const s = session()
      const input = { areas: [{ x: 0, y: 0.8, w: 1, h: 0.2 }], style: 'flyover', drama: 1 }
      s.run('auto_motion', input, { measure: (...at) => ({ ...measure!(...at)!, floor }) })
      const { anchor, radius, aspect } = shotFraming(s.shot, s.project.canvas.width / s.project.canvas.height)
      const heights = Array.from({ length: s.shot.duration * 10 }, (_, i) =>
        resolveCamera(evaluateShot(s.shot, i / 10).camera, anchor, radius, aspect).position[1],
      )
      return Math.min(...heights)
    }
    // A step or a rock raises it above what the hardware alone tells.
    const floor = -0.05
    expect(lowest()).toBeLessThan(floor)
    expect(lowest(floor)).toBeGreaterThan(floor)
  })
})

describe('what comes along', () => {
  it('changes a set in the colour of the backdrop along with it, and no other', () => {
    const s = session(
      createProject({ shots: [{ background: { type: 'color', color: '#eeeeee' }, set: { id: 'sweep', color: '#eeeeee' } }] }),
    )
    expect(s.run('set_backdrop', { color: '#203040' }).summary).toContain('changed along')
    expect(s.shot).toMatchObject({ background: { color: '#203040' }, set: { color: '#203040' } })
    s.run('set_set', { color: '#aa0000' })
    s.run('set_backdrop', { color: '#eeeeee' })
    expect(s.shot).toMatchObject({ background: { color: '#eeeeee' }, set: { color: '#aa0000' } })
  })

  it('takes off a pattern the new light cannot draw, unless asked for one', () => {
    const s = session()
    s.run('set_lighting', { rig: 'window', gobo: { pattern: 'leaves', strength: 0.7 } })
    s.run('set_lighting', { rig: 'sunlight' })
    expect(s.shot.lighting.gobo.pattern).toBe('leaves')
    const { summary } = s.run('set_lighting', { rig: 'golden' })
    expect(s.shot.lighting.gobo).toMatchObject({ pattern: 'none', strength: 0.7 })
    expect(summary).toContain('gobo.pattern leaves to none')
    s.run('set_lighting', { rig: 'softbox', gobo: { pattern: 'blinds' } })
    expect(s.shot.lighting.gobo.pattern).toBe('blinds')
  })

  it('puts a second text right under the first', () => {
    const s = session()
    s.run('add_text', { text: 'Know the tide' })
    s.run('add_text', { text: 'Free on the App Store', size: 0.035 })
    const [a, b] = s.shot.layers
    expect(b.y).toBeGreaterThan(a.y)
    expect(b.y - a.y).toBeLessThan(0.2)
  })

  it('writes in white over a planet at night', () => {
    const s = session()
    s.run('set_backdrop', { animated: 'dawn' })
    s.run('add_text', { text: 'Soon' })
    expect(s.shot.layers[0]).toMatchObject({ color: '#ffffff' })
  })

  it('says when the ground does not go with the backdrop', () => {
    const s = session()
    s.run('set_backdrop', { color: '#0a0a12' })
    expect(s.run('set_set', { id: 'floor' }).summary).toContain('set_set color "#0a0a12" makes one room of them')
    expect(s.run('set_set', { color: '#0a0a12' }).summary).not.toContain('one room')
    expect(s.run('set_set', { id: 'water' }).summary).not.toContain('one room')
  })

  it('writes in a colour that reads over the backdrop, unless told which', () => {
    const s = session()
    s.run('set_backdrop', { color: '#101820' })
    s.run('add_text', { text: 'Light' })
    s.run('add_text', { text: 'Own', color: '#ff0000' })
    // The colour that was found for them follows the backdrop, and the one somebody chose stays.
    expect(s.run('set_backdrop', { color: '#f4f1ea' }).summary).toContain('"Light" changed to #111111 to stay readable.')
    s.run('add_text', { text: 'Dark' })
    expect(s.shot.layers.map((l) => l.type === 'text' && l.color)).toEqual(['#111111', '#ff0000', '#111111'])
    expect(s.run('set_backdrop', { color: '#c01010' }).summary).toContain('"Own" can hardly be read over this now, in #ff0000')
    // Asked for in so many words, the colour it has is chosen as well.
    expect(s.run('update_layer', { layer: 'Light', color: s.shot.layers[0].type === 'text' ? s.shot.layers[0].color : '' }).summary).toContain('from now on')
    s.run('set_backdrop', { color: '#101820' })
    expect(s.shot.layers.map((l) => l.type === 'text' && l.color)).toEqual(['#ffffff', '#ff0000', '#ffffff'])
    s.run('add_glass', { w: 0.5 })
    expect(s.shot.layers[3].y).toBe(0.86)
  })
})

describe('shots', () => {
  it('makes several copies in the order of their names', () => {
    const s = session()
    const { summary, ids } = s.run('duplicate_shot', { names: ['Dusk', 'Neon', 'Moon'] })
    expect(s.project.shots.map((shot) => shot.name)).toEqual(['Hero', 'Dusk', 'Neon', 'Moon'])
    for (const { id } of s.project.shots.slice(1)) expect(summary).toContain(id)
    expect(ids.shot).toBe(s.project.shots[1].id)
  })

  it('keeps the length of the film when a cut becomes a blend', () => {
    const s = session(createProject({ shots: [{ name: 'One', duration: 3 }, { name: 'Two', duration: 3 }] }))
    const { summary } = s.run('set_transition', { shot: '1', type: 'fade', duration: 0.5 })
    expect(summary).toContain('"One" now lasts 3.5 s, so the film keeps its length of 6 s.')
    expect(s.project.shots.map((x) => x.duration)).toEqual([3.5, 3])
  })

  it('gives every cut the same transition', () => {
    const s = session(createProject({ shots: [3, 2, 4].map((duration) => ({ duration })) }))
    const { summary } = s.run('set_transition', { shot: '1', type: 'fade', duration: 0.5, allCuts: true })
    expect(summary).toBe('Both cuts have the same transition now: fade, 0.5 s.')
    expect(s.project.shots.map((x) => x.transition.type)).toEqual(['fade', 'fade', 'cut'])
    expect(fail('set_transition', { type: 'fade', allCuts: true })).toContain('no cuts')
  })

  it('puts the cuts on the beat of the music', () => {
    const s = session(createProject({ assets: [song], shots: [2.3, 2.6, 3.1].map((duration) => ({ duration })) }))
    const beat = { tempo: 120, at: 0, bar: 4 }
    expect(fail('set_soundtrack', { source: 'song', cutsOnBeat: true }, s.project)).toContain('Pass beat')
    const { summary } = s.run('set_soundtrack', { source: 'song', beat, cutsOnBeat: true })
    expect(summary).toContain('Soundtrack is now "song.mp3".')
    expect(summary).toContain('Both cuts are on the beat now. The farthest one moved 0.3 s.')
    expect(s.project.shots.map((x) => x.duration)).toEqual([2, 3, 3])
    expect(s.run('set_soundtrack', { cutsOnBeat: true }).summary).toBe('Both cuts are on the beat already.')
  })

  it('knows the beat of the songs that come with Packshot', () => {
    const tram = { id: 'tram', kind: 'audio' as const, name: 'Night tram', duration: 23.607 }
    const s = session(createProject({ assets: [tram, song], shots: [2.3, 2.6, 3.1].map((duration) => ({ duration })) }))
    const { summary } = s.run('set_soundtrack', { source: 'night-tram', cutsOnBeat: true })
    expect(summary).toContain('122 beats per minute, and a bar of 4 lasts 1.967 s.')
    expect(summary).toContain('Both cuts are on the beat now.')
    expect(s.project.soundtrack).toMatchObject({ assetId: 'tram', beat: { tempo: 122, at: 0, bar: 4 }, fadeIn: 0.01 })
    s.run('set_soundtrack', { source: 'song', volume: 0.5 })
    expect(s.project.soundtrack).toMatchObject({ assetId: 'song', beat: null, volume: 0.5 })
    s.run('set_soundtrack', { source: 'Night tram', beat: { tempo: 61 } })
    expect(s.project.soundtrack).toMatchObject({ volume: 0.5, beat: { tempo: 61 } })
    expect(fail('set_soundtrack', { source: 'day tram' }, s.project)).toContain('Songs that come with Packshot: Slow morning')
    const other = createProject({ assets: [{ ...tram, duration: 180 }] })
    expect(runCommand(other, 'set_soundtrack', { source: 'Night tram' }).project.soundtrack?.beat).toBe(null)
    expect(runCommand(other, 'list_presets', { kind: 'songs' }).summary).toContain('paper-boat: "Paper boat". Light, a small waltz. 126 beats per minute, a bar of 3 lasts 1.429 s.')
  })

  it('sets and clears the markers of the timeline', () => {
    const s = session(createProject({ shots: [{ duration: 4 }, { duration: 2 }] }))
    expect(s.run('set_canvas', { markers: [5, 1.004, 1] }).summary).toBe('Markers at 1 s and 5 s.')
    expect(s.project.markers).toEqual([1, 5])
    expect(s.run('get_project').summary).toContain('markers at 1 s, 5 s')
    expect(s.run('set_canvas', { markers: [1, 5] }).summary).toBe('The canvas already looks like that.')
    expect(fail('set_canvas', { markers: [7] }, s.project)).toContain('The film lasts 6 s')
    expect(s.run('set_canvas', { markers: [] }).summary).toBe('Removed all 2 markers.')
  })

  it('keeps the look of the sequence in a new shot', () => {
    const s = session()
    s.run('set_backdrop', { color: '#123456' })
    s.run('set_media', { source: 'home' })
    s.run('add_text', { text: 'One' })
    const { ids } = s.run('add_shot', { name: 'Detail', duration: 2 })
    const shot = s.project.shots[1]
    expect(shot).toMatchObject({ id: ids.shot, name: 'Detail', duration: 2, layers: [], background: { color: '#123456' } })
    expect(shot.devices[0].screen.assetId).toBe('home')
    expect(shot.devices[0].id).not.toBe(s.shot.devices[0].id)
  })

  it('carries references into a copy', () => {
    const s = session()
    s.run('set_focus', { on: { x: 0.5, y: 0.5 } })
    s.run('auto_motion', { areas: [{ x: 0, y: 0, w: 0.5, h: 0.2 }] })
    s.run('animate', { tracks: [{ path: 'pose.lid', keys: [{ t: 0, v: 90 }] }] })
    s.run('duplicate_shot')
    const copy = s.project.shots[1]
    const device = copy.devices[0].id
    expect(copy.focus.deviceId).toBe(device)
    expect(copy.motion.areas[0].deviceId).toBe(device)
    for (const path of Object.keys(copy.tracks)) expect(getPath(copy, path), path).toBeDefined()
  })

  it('splits a shot, says what became of the names and where the recording goes on', () => {
    const film = { id: 'film', kind: 'video' as const, name: 'demo.mp4', width: 1206, height: 2622, duration: 8, sound: true }
    const s = session(createProject({ assets: [film], shots: [{ duration: 6 }, { name: 'Outro' }, {}] }))
    s.run('set_media', { source: 'film', shot: '1' })
    s.run('update_shot', { shot: '1', duration: 6 })
    const { ids, summary } = s.run('update_shot', { shot: '1', splitAt: 2.5 })
    expect(s.project.shots.map((x) => [x.name, x.duration])).toEqual([['Shot 1', 2.5], ['Shot 2', 3.5], ['Outro', 4], ['Shot 4', 4]])
    expect(ids.shot).toBe(s.project.shots[1].id)
    expect(summary).toContain('Split "Shot 1" at 2.5 s. "Shot 2" goes on from there for 3.5 s.')
    expect(summary).toContain('"Shot 3" is now "Shot 4"')
    expect(s.run('get_project').summary).toMatch(/demo\.mp4" cover from 2\.5 s with sound/)
    s.run('set_media', { source: 'film', shot: 'outro' })
    s.run('set_screen', { shot: 'outro', videoSpeed: 2, videoLoop: false })
    expect(s.run('get_project').summary).toMatch(/from 0 s at 2x speed played once with sound/)
    expect(() => s.run('update_shot', { shot: '1', splitAt: 2.45 })).toThrow('0.2 s on both sides')
  })

  it('says nothing about sound when a still replaces a recording', () => {
    const film = { id: 'film', kind: 'video' as const, name: 'demo.mp4', width: 1206, height: 2622, duration: 8, sound: true }
    const s = session(createProject({ assets: [film, image], shots: [{}] }))
    expect(s.run('set_media', { source: 'film' }).summary).toContain('Its sound is on')
    expect(s.run('set_media', { source: 'home' }).summary).not.toContain('sound')
    expect(s.run('get_project').summary).not.toContain('sound')
  })

  it('refers to shots by name, number and what is open', () => {
    const s = session()
    s.run('add_shot', { name: 'Detail' })
    s.run('add_shot', { name: 'Outro' })
    s.run('reorder_shots', { order: ['outro', '1'] })
    expect(s.project.shots.map((x) => x.name)).toEqual(['Outro', 'Hero', 'Detail'])
    s.run('update_shot', { shot: 'detail', duration: 3 })
    expect(s.project.shots[2].duration).toBe(3)
    s.run('set_camera', { yaw: 7 }, { shotId: s.project.shots[1].id })
    expect(s.project.shots[1].camera.yaw).toBe(7)
    s.run('delete_shot', { shot: '1' })
    expect(s.project.shots.map((x) => x.name)).toEqual(['Hero', 'Detail'])
  })
})

describe('reading', () => {
  it('summarises everything a model needs to go on', () => {
    const s = session()
    s.run('set_media', { source: 'home' })
    s.run('add_text', { text: 'Ship faster' })
    s.run('animate', { tracks: [{ path: 'camera.yaw', keys: [{ t: 0, v: 0 }, { t: 2, v: 20 }] }] })
    const { summary } = s.run('get_project', {}, { shotId: s.shot.id })
    for (const part of [s.shot.id, s.shot.devices[0].id, s.shot.layers[0].id, 'home.png', 'camera.yaw (0s 0, 2s 20)', 'open in the editor'])
      expect(summary).toContain(part)
    expect(JSON.parse(s.run('get_project', { full: true }).summary)).toEqual(s.project)
  })

  it('leaves history to the host', () => {
    expect(session().run('undo', { steps: 3 }).history).toBe(-3)
    expect(session().run('redo').history).toBe(1)
  })
})

describe('pairing', () => {
  const pairing = { port: 7421, token: 'aZ09_-aZ09_-aZ09_-aZ09' }

  it('survives the trip through a link', () => {
    const link = pairingLink('https://example.com/editor/', pairing)
    expect(link).toBe(`https://example.com/editor/#connect=7421.${pairing.token}`)
    for (const text of [link, ` ${link}\n`, new URL(link).hash, `7421.${pairing.token}`])
      expect(readPairing(text)).toEqual(pairing)
  })

  it.each(['', '#connect=', '#connect=7421', '#connect=0.aaaaaaaaaaaaaaaaaaaa', '#connect=70000.aaaaaaaaaaaaaaaaaaaa', '7421.short', 'https://example.com/'])(
    'refuses "%s"',
    (text) => expect(readPairing(text)).toBeNull(),
  )
})

describe('a move over a camera that is animated', () => {
  const keys = (from: number, to: number) => [{ t: 0, v: from }, { t: 4, v: to }]
  const animated = (tracks: { path: string; keys: { t: number; v: number }[] }[], model = 'iphone-17-pro') => {
    const s = session()
    s.run('set_device', { model })
    s.run('animate', { tracks })
    return s
  }

  it('says which animation it took away to keep the device in the picture', () => {
    const tracks = [
      { path: 'camera.zoom', keys: keys(0.8, 1) },
      { path: 'camera.panX', keys: keys(0, 0.4) },
    ]
    const s = animated(tracks, 'macbook-pro-14')
    const { summary } = s.run('add_move', { move: 'turntable' })
    expect(Object.keys(s.shot.tracks).filter((path) => path.startsWith('camera.'))).toEqual([])
    expect(summary).toContain('The camera animation there was (zoom and panX) is gone')
    expect(s.run('add_move', { move: 'turntable' }).summary).not.toContain('is gone')
  })

  it('says nothing where the animation stays', () => {
    const s = animated([{ path: 'camera.yaw', keys: keys(0, 10) }])
    expect(s.run('add_move', { move: 'float' }).summary).not.toContain('is gone')
    expect(s.shot.tracks['camera.yaw']).toHaveLength(2)
  })
})

describe('presets bring their companions', () => {
  it('places the key light a rig was designed with', () => {
    for (const rig of RIG_PRESETS) {
      const s = session()
      s.run('set_lighting', { rig: rig.id === 'rim' ? 'softbox' : 'rim' })
      s.run('set_lighting', { rig: rig.id })
      expect(s.shot.lighting.key, rig.id).toMatchObject(rig.key)
    }
  })

  it('lets explicit values win over the rig', () => {
    const s = session()
    s.run('set_lighting', { rig: 'rim', key: { azimuth: 10 } })
    const { key } = RIG_PRESETS.find((r) => r.id === 'rim')!
    expect(s.shot.lighting.key).toMatchObject({ ...key, azimuth: 10 })
  })

  it('names what it left out, and does not say it changed what is not there', () => {
    const s = session()
    expect(s.run('set_camera', { frame: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 }, zoom: 3, panX: 0.2 }).summary).toContain('Left out zoom and panX')
    expect(s.run('set_transition', { atEnd: 'stop', type: 'fade', duration: 1 }).summary).toContain('Left out type and duration')
    s.run('set_transition', { atEnd: 'loop' })
    const idle: [string, object, string][] = [
      ['set_transition', { atEnd: 'loop' }, 'loops already'],
      ['set_soundtrack', { remove: true }, 'There is no soundtrack.'],
      ['set_set', { id: 'none' }, 'There is no set'],
    ]
    for (const [name, input, words] of idle) {
      const before = s.project
      const { project, summary } = s.run(name, input)
      expect(summary).toContain(words)
      expect(project).toBe(before)
    }
  })

  it('refuses pictures and finishes that are not there', () => {
    expect(fail('set_backdrop', { image: { assetId: 'null' } })).toContain('"null" is not in this project')
    expect(fail('set_device', { finish: '' })).toContain('does not come in ""')
    expect(session().run('set_backdrop', { image: { assetId: null } }).project.shots[0].background.type).toBe('image')
  })

  it('keeps a hand-placed key light when the rig stays', () => {
    const s = session()
    s.run('set_lighting', { rig: 'rim' })
    s.run('set_lighting', { key: { azimuth: 77 } })
    s.run('set_lighting', { rig: 'rim', brightness: 90 })
    expect(s.shot.lighting.key.azimuth).toBe(77)
  })

  it('gives a moving backdrop its palette, unless colours are passed', () => {
    const [, preset] = ANIMATED_PRESETS
    const s = session()
    s.run('set_backdrop', { animated: { preset: preset.id } })
    expect(s.shot.background.animated.colors).toEqual(preset.colors)
    const colors = ['#101010', '#fafafa']
    s.run('set_backdrop', { animated: { preset: ANIMATED_PRESETS[2].id, colors } })
    expect(s.shot.background.animated.colors).toEqual(colors)
  })

  it('stops the keyframes of colours that others take the place of, and says so', () => {
    const s = session()
    s.run('set_backdrop', { gradient: { stops: [{ color: '#102030', pos: 0 }, { color: '#405060', pos: 1 }] } })
    s.run('animate', {
      tracks: [
        { path: 'background.gradient.stops.0.color', keys: [{ t: 0, v: '#102030' }, { t: 2, v: '#ffffff' }] },
        { path: 'background.gradient.angle', keys: [{ t: 0, v: 90 }, { t: 2, v: 180 }] },
      ],
    })
    const stops = [{ color: '#ff0000', pos: 0 }, { color: '#800000', pos: 1 }]
    expect(s.run('set_backdrop', { gradient: { stops } }).summary).toContain('Their keyframes are gone')
    expect(evaluateShot(s.shot, 2).background.gradient.stops).toEqual(stops)
    expect(Object.keys(s.shot.tracks)).toEqual(['background.gradient.angle'])
    expect(s.run('set_backdrop', { gradient: { stops } }).summary).not.toContain('keyframes')
  })

  it('gives the first pattern its palette too, and keeps changed colours after that', () => {
    const [aurora] = ANIMATED_PRESETS
    const s = session()
    s.run('set_backdrop', { animated: { preset: aurora.id } })
    expect(s.shot.background.animated.colors).toEqual(aurora.colors)
    const colors = ['#101010', '#fafafa']
    s.run('set_backdrop', { animated: { colors } })
    s.run('set_backdrop', { animated: { preset: aurora.id, speed: 1 } })
    expect(s.shot.background.animated.colors).toEqual(colors)
  })

  it('sets the light in the glass and from the room', () => {
    const s = session()
    const { summary } = s.run('set_lighting', { sheen: 0.4, bounce: 1 })
    expect(s.shot.lighting).toMatchObject({ sheen: 0.4, bounce: 1, rig: 'softbox' })
    expect(summary).toContain('sheen')
  })

  it('gives a set its surface and leaves a chosen one alone', () => {
    const s = session()
    s.run('set_set', { id: 'plinth-square' })
    expect(s.shot.set.surface).toBe('marble-white')
    s.run('set_set', { surface: 'oak' })
    s.run('set_set', { id: 'slabs' })
    expect(s.shot.set.surface).toBe('oak')
  })
})

describe('orientation', () => {
  it('turns phones and tablets, and says when hardware cannot', () => {
    const s = session()
    s.run('set_device', { orientation: 'landscape' })
    expect(s.shot.devices[0].orientation).toBe('landscape')
    expect(s.run('set_device', { model: 'macbook pro 14' }).summary).not.toContain('one way up')
    expect(s.run('set_device', { orientation: 'portrait' }).summary).toContain('portrait')
    expect(s.run('set_device', { orientation: 'landscape' }).summary).toContain('has only one way up')
  })

  it('leaves room for a device that lies down', () => {
    const right = (orientation: string) => {
      const s = session()
      s.run('set_device', { orientation })
      s.run('add_device', { model: 'iphone 17 pro' })
      return s.shot.devices[1].position[0]
    }
    expect(right('landscape')).toBeGreaterThan(right('portrait') + 0.3)
  })

  it('carries over to the next shot', () => {
    const s = session()
    s.run('set_device', { orientation: 'landscape' })
    expect(s.run('add_shot', {}).project.shots[1].devices[0].orientation).toBe('landscape')
  })
})

describe('pull out', () => {
  it('stays the way the shot was told', () => {
    const s = session()
    const areas = [{ x: 0.1, y: 0.1, w: 0.4, h: 0.1 }]
    s.run('auto_motion', { areas, pullOut: false })
    expect(s.shot.motion.pullOut).toBe(false)
    s.run('auto_motion', { style: 'Punch' })
    expect(s.shot.motion.pullOut).toBe(false)
  })
})
