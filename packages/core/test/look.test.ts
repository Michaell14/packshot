import { describe, expect, it } from 'vitest'
import { applyLook, createProject, createShot, runCommand } from '../src'

const source = createShot({
  id: 'source',
  devices: [{ id: 'a', model: 'iphone-17-pro', finish: 'cosmic-orange', screen: { reflection: 0.3 } }],
  background: { color: '#112233' },
  lighting: { rig: 'window', brightness: 80 },
  set: { id: 'floor', color: '#445566' },
  effects: { contrast: 0.2 },
  camera: { yaw: 40, zoom: 1.5 },
  focus: { enabled: true, target: 'point', deviceId: 'a', point: [0, 0.2, 0] },
})

const target = createShot({
  id: 'target',
  duration: 7,
  devices: [{ id: 'b', model: 'iphone-17-pro', finish: 'silver', screen: { assetId: 'mine', crop: { h: 0.9 } } }],
  camera: { yaw: -10 },
  layers: [{ id: 'words', type: 'text', text: 'Mine' }],
  tracks: {
    'camera.yaw': [{ t: 0, v: -10 }, { t: 2, v: 10 }],
    'background.color': [{ t: 0, v: '#000000' }, { t: 2, v: '#ffffff' }],
    'devices.b.screen.glow': [{ t: 0, v: 0 }, { t: 1, v: 1 }],
    'devices.b.position.1': [{ t: 0, v: 0 }, { t: 1, v: 1 }],
  },
})

describe('applyLook', () => {
  it('takes over how a shot looks and leaves what it shows and how it is filmed', () => {
    const next = applyLook(source, target)
    expect(next.background).toEqual(source.background)
    expect(next.lighting).toEqual(source.lighting)
    expect(next.set).toEqual(source.set)
    expect(next.effects).toEqual(source.effects)
    expect(next.devices[0]).toMatchObject({ id: 'b', finish: 'cosmic-orange' })
    expect(next.devices[0].screen).toMatchObject({ assetId: 'mine', reflection: 0.3, crop: { h: 0.9 } })
    expect(next).toMatchObject({ id: 'target', duration: 7, camera: target.camera, layers: target.layers })
  })

  it('stops what moved in the parts it replaces, and nothing else', () => {
    expect(Object.keys(applyLook(source, target).tracks)).toEqual(['camera.yaw', 'devices.b.position.1'])
    expect(Object.keys(applyLook(source, target, ['camera']).tracks)).not.toContain('camera.yaw')
  })

  it('shows the moment people look at, not where an animation starts', () => {
    const moving = { ...source, tracks: { 'lighting.brightness': [{ t: 0, v: 0, ease: 'linear' as const }, { t: 2, v: 100, ease: 'linear' as const }] } }
    expect(applyLook(moving, target, ['light'], { time: 1 }).lighting.brightness).toBeCloseTo(50)
  })

  it('gives other hardware the finish that comes closest', () => {
    const laptop = createShot({ devices: [{ model: 'macbook-pro-14' }] })
    const black = createShot({ devices: [{ model: 'macbook-air-13', finish: 'midnight' }] })
    expect(applyLook(black, laptop, ['finish']).devices[0].finish).toBe('space-black')
  })

  it('keeps the focus on the same spot of the device in the other shot', () => {
    const next = applyLook(source, target, ['camera'])
    expect(next.camera).toEqual(source.camera)
    expect(next.focus).toMatchObject({ target: 'point', deviceId: 'b', point: [0, 0.2, 0] })
    const watch = applyLook(source, createShot({ devices: [{ model: 'macbook-pro-14' }] }), ['camera'])
    expect(watch.focus).toMatchObject({ target: 'auto', deviceId: null })
  })

  it('lays a phone down for a flat lay', () => {
    const flat = createShot({ devices: [{ rotation: [-90, 0, 20] }], camera: { pitch: 80 } })
    expect(applyLook(flat, target, ['camera']).devices[0].rotation).toEqual([-90, 0, 20])
    expect(applyLook(source, target, ['camera']).devices[0]).toBe(target.devices[0])
  })

  it('brings the camera of every shape of frame', () => {
    const square = (camera: Record<string, number>) => [{ aspect: 1, camera, layers: {}, tracks: { 'camera.zoom': [{ t: 0, v: 3, ease: 'smooth' as const }] } }]
    const from = { ...source, compositions: square({ zoom: 0.8 }) }
    const next = applyLook(from, { ...target, compositions: square({ zoom: 2 }) }, ['camera'], { aspect: 1.6 })
    expect(next.compositions).toEqual([{ aspect: 1, camera: { zoom: 0.8 }, layers: {}, tracks: {} }])
  })

  it('brings the turn of the camera that a shape has of its own', () => {
    const square = (camera: Record<string, number>, turned = false) => [{ aspect: 1, camera, layers: {}, tracks: {}, home: false, turned }]
    const from = { ...source, compositions: square({ zoom: 0.8, yaw: 55, pitch: source.camera.pitch, roll: 0 }, true) }
    const [taken] = applyLook(from, { ...target, compositions: square({ zoom: 2 }) }, ['camera'], { aspect: 1.6 }).compositions
    expect(taken).toMatchObject({ camera: { zoom: 0.8, yaw: 55 }, turned: true })
    const [plain] = applyLook(source, { ...target, compositions: square({ zoom: 2, yaw: 5, pitch: 0, roll: 0 }, true) }, ['camera'], { aspect: 1 }).compositions
    expect(plain.camera).toEqual({ zoom: 1.5, panX: 0, panY: 0, panZ: 0 })
    expect(plain.turned).toBe(false)
  })

  it('takes no turn of a shape alone from the one a shot was made in', () => {
    const other = { aspect: 1, camera: { zoom: 2 }, layers: {}, tracks: {}, home: true, turned: false }
    const made = applyLook({ ...source, turned: true }, { ...target, compositions: [other] }, ['camera'], { aspect: 1.6 })
    expect(made.turned).toBe(false)
    expect(made.compositions[0].turned).toBe(true)
    expect(applyLook({ ...source, turned: true }, target, ['camera']).turned).toBe(true)
  })

  it('leaves a shot that looks like that alone', () => {
    const once = applyLook(source, target)
    expect(applyLook(source, once)).toBe(once)
  })
})

describe('apply_template with a shot', () => {
  const project = createProject({ shots: [source, target, createShot({ id: 'third', name: 'Third' })] })
  const take = (p: typeof project, more: object = {}) =>
    runCommand(p, 'apply_template', { template: source.name, use: 'look', ...more })

  it('covers all other shots and says what went', () => {
    const { project: next, summary } = take(project)
    expect(next.shots.map((s) => s.background.color)).toEqual(['#112233', '#112233', '#112233'])
    expect(summary).toContain('backdrop, light, set, effects and finish')
    expect(summary).toContain('Animation of those parts is gone from "Shot"')
  })

  it('takes a list of shots and parts', () => {
    const { project: next } = take(project, { shots: ['Third'], parts: ['light'] })
    expect(next.shots[1]).toBe(project.shots[1])
    expect(next.shots[2].lighting.rig).toBe('window')
    expect(next.shots[2].background).toBe(project.shots[2].background)
  })

  it('takes them from a template as well', () => {
    const { project: next, summary } = take(project, { template: 'Bottle green', shots: ['1', 'Third'], parts: ['backdrop'] })
    expect(next.shots[1]).toBe(project.shots[1])
    expect(next.shots[2].background.color).toBe(next.shots[0].background.color)
    expect(next.shots[2].background.color).not.toBe(project.shots[2].background.color)
    expect(summary).toContain('the look of the template "Bottle green" now: backdrop.')
  })

  it('explains itself when there is nothing to do', () => {
    const single = createProject({ shots: [source] })
    expect(() => take(single)).toThrow('only one shot')
    const done = take(project).project
    const again = take(done)
    expect(again.project).toBe(done)
    expect(again.summary).toContain('already have the look of')
    expect(() => runCommand(project, 'apply_template', { template: 'Bottle green', shots: ['1'] })).toThrow('use "look"')
  })
})
