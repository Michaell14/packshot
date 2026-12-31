import { DEVICES, RIG_PRESETS, SAMPLES, SET_PRESETS, createProject, sampleAsset, sampleOf } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { choosePaper, chooseRig, chooseSet } from '@/editor/studio/choose'
import { changeModel, isPicked, standOnGround, turnDevice } from '@/editor/subject/edit'
import { samplesFor } from '@/editor/subject/samples'
import type { Engine } from '@/engine'
import { LAPTOP_SPECS } from '@/engine/devices/laptop/specs'
import { setEngine } from '@/store/engine'
import { currentShot, useEditor } from '@/store/store'

// Files in public/ are found from the address of the page.
const calm = vi.hoisted(() => {
  const motion = { matches: false }
  vi.stubGlobal('location', { origin: 'http://localhost' })
  vi.stubGlobal('matchMedia', () => motion)
  return motion
})

const s = () => useEditor.getState()
const shot = () => currentShot(s())

beforeEach(() => s().replace(createProject({ shots: [{ duration: 4 }] }), { history: false }))

describe('picking a paper', () => {
  const colour = () => shot().background.color
  const paper = (color: string) => choosePaper({ 'background.color': color })

  it('lets the canvas roll it down, and changes the project at once', () => {
    const unroll = vi.fn((change: () => void) => change())
    setEngine({ unroll } as unknown as Engine)
    paper('#5f9c86')
    expect(unroll).toHaveBeenCalledOnce()
    expect(colour()).toBe('#5f9c86')
    calm.matches = true
    paper('#2c4fb0')
    expect(unroll).toHaveBeenCalledOnce()
    expect(colour()).toBe('#2c4fb0')
    calm.matches = false
    setEngine(null)
    paper('#efe9df')
    expect(colour()).toBe('#efe9df')
  })
})

describe('picking a preset', () => {
  it('brings the key light of a rig in one step', () => {
    chooseRig('rim')
    expect(shot().lighting).toMatchObject({ rig: 'rim', key: RIG_PRESETS.find((r) => r.id === 'rim')!.key })
    expect(s().past).toHaveLength(1)
    s().undo()
    expect(shot().lighting.rig).toBe('softbox')
  })

  it('takes off a pattern the light cannot draw, and puts it back for one that can', () => {
    s().shot(({ lighting }) => {
      lighting.gobo.pattern = 'leaves'
    })
    chooseRig('golden')
    expect(shot().lighting.gobo.pattern).toBe('none')
    chooseRig('softbox')
    chooseRig('sunlight')
    expect(shot().lighting.gobo.pattern).toBe('leaves')
    chooseRig('golden')
    s().setValue('lighting.gobo.pattern', 'blinds')
    s().setValue('lighting.gobo.pattern', 'none')
    chooseRig('sunlight')
    expect(shot().lighting.gobo.pattern).toBe('none')
  })

  it('brings what suits a set in one step, and leaves what was chosen by hand', () => {
    const [a, b] = SET_PRESETS.filter((p) => p.defaults?.surface)
    chooseSet(a.id)
    expect(shot().set).toMatchObject({ id: a.id, ...a.defaults })
    expect(s().past).toHaveLength(1)
    s().setValue('set.surface', 'oak')
    chooseSet(b.id)
    expect(shot().set).toMatchObject({ id: b.id, surface: 'oak' })
    s().undo()
    expect(shot().set).toMatchObject({ id: a.id, surface: 'oak' })
  })
})

describe('changing the model', () => {
  it('shows a sample in the version for the new screen, in one step', () => {
    const board = sampleAsset(SAMPLES.find((x) => x.id === 'bakery-board')!)
    const device = { id: 'd', model: 'ipad-pro-13', screen: { assetId: board.id } }
    s().replace(createProject({ assets: [board], shots: [{ devices: [device] }] }), { history: false })
    changeModel('d', 'ipad-air-11')
    expect(shot().devices[0]).toMatchObject({ model: 'ipad-air-11', screen: { assetId: 'bakery-board-11' } })
    expect(s().project.assets.map((a) => a.id)).toEqual(['bakery-board-11'])
    expect(s().past).toHaveLength(1)
    s().undo()
    expect(shot().devices[0].screen.assetId).toBe('bakery-board')
    expect(s().project.assets).toEqual([board])
  })

  it('lays the picture of somebody out again when a device is turned, and gives the first picture back', () => {
    const own = { id: 'own', kind: 'image', name: 'own.png', width: 1206, height: 2622, sides: ['#ffffff'], calm: [0, 1] as [number, number] }
    const device = { id: 'd', model: 'iphone-17-pro', screen: { assetId: 'own' } }
    s().replace(createProject({ assets: [own as never], shots: [{ devices: [device], camera: { zoom: 1.5 } }] }), { history: false })
    const { camera } = shot()
    turnDevice(shot().devices[0], 'landscape')
    expect(shot().devices[0]).toMatchObject({ orientation: 'landscape', screen: { fit: 'inset' } })
    expect(isPicked(shot().devices[0])).toBe(false)
    turnDevice(shot().devices[0], 'portrait')
    expect(shot().devices[0]).toMatchObject({ orientation: 'portrait', screen: { fit: 'cover' } })
    expect(shot().camera).toEqual(camera)
    expect(s().past).toHaveLength(2)
  })

  it('offers one version of every sample, those that fill the screen first', () => {
    const offered = samplesFor({ width: 1640, height: 2360 })
    expect(new Set(offered.map((x) => sampleOf(x)?.of ?? x.id)).size).toBe(offered.length)
    expect(offered).toHaveLength(SAMPLES.filter((x) => !x.of).length)
    expect(offered.slice(0, 2).map((x) => x.id).sort()).toEqual(['bakery-board-11', 'weaving-draft-11'])
    expect(offered.slice(-4).map((x) => x.id).sort()).toEqual(['hang-timer', 'owed-watch', 'shade-watch', 'tide-watch'])
  })
})

describe('standing on the ground', () => {
  it('sets a device down in one step and takes its animation along', () => {
    const devices = [{ id: 'a' }, { id: 'b', position: [1, 0.5, 0] as [number, number, number] }]
    const tracks = { 'devices.b.position.1': [{ t: 0, v: 0.5 }, { t: 1, v: 2 }] }
    s().replace(createProject({ shots: [{ devices, tracks }] }), { history: false })
    standOnGround('b', true)
    expect(shot().devices[1]).toMatchObject({ grounded: true, position: [1, 0, 0] })
    expect(shot().tracks['devices.b.position.1'].map((k) => k.v)).toEqual([0, 1.5])
    expect(s().past).toHaveLength(1)
    standOnGround('b', true)
    expect(s().past).toHaveLength(1)
  })
})

describe('the catalogue', () => {
  it('knows how far each lid opens', () => {
    for (const { id, maxLid, pose } of DEVICES)
      if (pose?.includes('lid')) expect(maxLid, id).toBe(LAPTOP_SPECS[id].hinge.maxAngle)
  })
})
