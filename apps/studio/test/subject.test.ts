import { type Asset, createProject, isToneOf } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('document', {
  documentElement: { addEventListener: () => {} },
  // Every letter is half as wide as it is high, at the 100 px the ruler measures with.
  createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 50 }) }) }),
})
vi.stubGlobal('requestAnimationFrame', () => 1)
vi.stubGlobal('cancelAnimationFrame', () => {})

const { composeWith, useEditor, currentShot } = await import('@/store/store')
const { createFit } = await import('@/engine/layers/compose')
const { addDevice, addLayer, changeModel, deleteDevice, showOnScreen, turnDevice } = await import('@/editor/subject/edit')
const { samples } = await import('@/editor/subject/samples')
const { withTwin } = await import('@/editor/controls')

const shot = () => currentShot(useEditor.getState())

beforeEach(() => {
  useEditor.getState().replace(createProject({ shots: [{ devices: [{ model: 'slab' }] }] }))
  useEditor.setState({ past: [], future: [] })
})

describe('adding to a shot', () => {
  it('puts the first text and the next one where they do not meet', () => {
    addLayer('text')
    addLayer('text')
    const [a, b] = shot().layers
    expect(Math.abs(a.y - b.y) + Math.abs(a.x - b.x)).toBeGreaterThan(0.04)
    expect(useEditor.getState().past).toHaveLength(2)
  })

  it('goes to where words are that only come in once there is room', () => {
    const tracks = { 'camera.zoom': [{ t: 0, v: 6, ease: 'smooth' as const }, { t: 2, v: 0.7, ease: 'smooth' as const }] }
    const shots = [{ duration: 6, devices: [{ model: 'iphone-17-pro' }], camera: { zoom: 0.7 }, tracks }]
    useEditor.getState().replace(createProject({ shots }))
    addLayer('text')
    const [layer] = shot().layers
    const opacity = shot().tracks[`layers.${layer.id}.opacity`]
    expect(opacity[0]).toMatchObject({ v: 0 })
    expect(shot().tracks['camera.zoom']).toEqual(tracks['camera.zoom'])
    expect(useEditor.getState().time).toBeGreaterThan(opacity[1].t)
  })

  it('leaves such words where they are while somebody types, in a format the shot was only fitted to', () => {
    composeWith(() => createFit({ measure: (text) => text.length * 50, imageAspect: () => 1 }))
    const tracks = { 'camera.zoom': [{ t: 0, v: 6, ease: 'smooth' as const }, { t: 2, v: 0.7, ease: 'smooth' as const }] }
    const shots = [{ duration: 6, devices: [{ model: 'iphone-17-pro' }], camera: { zoom: 0.7 }, tracks }]
    useEditor.getState().replace(createProject({ canvas: { width: 1920, height: 1200 }, shots }))
    useEditor.getState().commit((p) => void Object.assign(p.canvas, { width: 1080, height: 1080 }))
    const id = addLayer('text')
    const placed = shot().layers[0]
    useEditor.getState().setValue(`layers.${id}.text`, 'Know who owes you')
    composeWith(() => (shot) => shot)
    expect(shot().layers[0]).toEqual({ ...placed, text: 'Know who owes you' })
  })

  it('stands a second device beside the first, with both in the picture, in one step', () => {
    const { zoom } = shot().camera
    addDevice('slab')
    const [a, b] = shot().devices
    expect(b.position[0]).not.toBe(a.position[0])
    expect(shot().camera.zoom).toBeLessThan(zoom)
    useEditor.getState().undo()
    expect(shot().devices).toHaveLength(1)
    expect(shot().camera.zoom).toBe(zoom)
  })
})

describe('the first device of a shot', () => {
  const asset = { id: 'mine', kind: 'image', name: 'mine.png', width: 1206, height: 2622 } as Asset
  const only = () => shot().devices[0]

  it('takes the place of the one that was deleted, with its media, as if that had been exchanged', () => {
    const laptop = { id: 'lap', model: 'macbook-pro-14', screen: { assetId: 'mine', brightness: 1.2 } }
    const project = createProject({ assets: [asset], shots: [{ devices: [laptop], camera: { zoom: 1.5, lens: 32 } }] })
    useEditor.getState().replace(project)
    changeModel('lap', 'iphone-17-pro')
    const { camera } = shot()
    expect(camera).not.toEqual(project.shots[0].camera)
    useEditor.getState().replace(project)
    deleteDevice('lap')
    addDevice('iphone-17-pro')
    expect(only()).toMatchObject({ model: 'iphone-17-pro', screen: { assetId: 'mine', brightness: 1.2 } })
    expect(useEditor.getState().selection.deviceId).toBe(only().id)
    expect(shot().camera).toEqual(camera)
    useEditor.getState().undo()
    expect(shot().devices).toHaveLength(0)
  })

  it('shows the latest picture of the person where there never was one', () => {
    const laid = { ...asset, id: 'logo' }
    const layers = [{ id: 'l', type: 'image' as const, assetId: 'logo' }]
    useEditor.getState().replace(createProject({ assets: [asset, laid], shots: [{ devices: [], layers }] }))
    addDevice('ipad-pro-11')
    expect(only().screen.assetId).toBe('mine')
    addDevice('slab')
    expect(shot().devices[1].screen.assetId).toBeNull()
  })
})

describe('hardware somebody tries', () => {
  const device = () => shot().devices[0]
  const shown = () => useEditor.getState().project.assets.find((a) => a.id === device().screen.assetId)?.name
  const turn = (orientation: 'portrait' | 'landscape') => turnDevice(device(), orientation)

  beforeEach(() => {
    const word = samples.find((s) => s.name === 'Journey of a word')!
    const devices = [{ id: 'd', model: 'iphone-17-pro', screen: { assetId: word.id } }]
    useEditor.getState().replace(createProject({ assets: [word], shots: [{ devices }] }))
    useEditor.setState({ past: [], future: [] })
  })

  it('leads back to the sample it began with, over any other', () => {
    const { project } = useEditor.getState()
    turn('landscape')
    expect(shown()).not.toBe('Journey of a word')
    turn('portrait')
    expect(useEditor.getState().project).toEqual(project)
    for (const model of ['apple-watch-ultra-3', 'macbook-pro-14', 'tv']) {
      changeModel('d', model)
      expect(shown(), model).not.toBe('Journey of a word')
    }
    useEditor.getState().undo()
    useEditor.getState().setValues({ 'camera.yaw': 33 })
    changeModel('d', 'iphone-17-pro')
    expect(shown()).toBe('Journey of a word')
    expect(shot().camera.yaw).toBe(33)
  })

  it('stays where it was put in a format that nobody laid out by hand', () => {
    useEditor.getState().commit((p) => void Object.assign(p.canvas, { width: 1080, height: 1920 }))
    const { fitted, camera } = shot()
    expect(fitted).toBe(true)
    changeModel('d', 'macbook-pro-14')
    const placed = shot().camera
    expect(placed.zoom).not.toBe(camera.zoom)
    useEditor.getState().setValues({ 'devices.d.screen.brightness': 1.2 })
    expect(shot().camera).toEqual(placed)
    changeModel('d', 'iphone-17-pro')
    expect(shot()).toMatchObject({ fitted, camera })
  })

  it('goes on with the sample somebody chose since', () => {
    turn('landscape')
    const other = samples.find((s) => s.kind === 'image' && s.name === 'Big Orla') ?? samples[0]
    showOnScreen('d', 'screen', other)
    turn('portrait')
    expect(shown()).toBe(other.name)
  })
})

describe('two colours that look like one', () => {
  it('change together for as long as they are the same', () => {
    const set = (path: string, v: string) => useEditor.getState().setValues({ [path]: v })
    set('background.color', '#eeeeee')
    set('set.color', '#eeeeee')
    expect(withTwin('background.color', 'set.color')('#101010')).toEqual({
      'background.color': '#101010',
      'set.color': '#101010',
    })
    set('set.color', '#aa0000')
    expect(withTwin('background.color', 'set.color')('#101010')).toEqual({ 'background.color': '#101010' })
  })

  it('take the shadow along that is in a tone of them, and no other', () => {
    const set = (path: string, v: string) => useEditor.getState().setValues({ [path]: v })
    set('set.id', 'cyclorama')
    set('background.color', '#e9573a')
    set('set.color', '#e9573a')
    expect(Object.keys(withTwin('set.color')('#a5dcd3'))).toEqual(['set.color'])
    set('lighting.shadow.color', '#5a1c0c')
    const change = withTwin('background.color', 'set.color')
    expect(isToneOf(change('#a5dcd3')['lighting.shadow.color'], '#a5dcd3')).toBe(true)
    // A drag that comes back leaves everything as it was.
    expect(change('#e9573a')['lighting.shadow.color']).toBe('#5a1c0c')
    // What is behind the set gives the shadow no colour.
    expect(Object.keys(withTwin('background.color')('#a5dcd3'))).toEqual(['background.color'])
  })
})
