import { type Asset, createProject } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Step } from '@/store/step'
import { currentShot, useEditor, whileUnderway } from '@/store/store'

const s = () => useEditor.getState()
const shot = () => currentShot(s())
const asset: Asset = {
  id: 'home',
  kind: 'image',
  name: 'home.png',
  mime: 'image/png',
  src: '',
  width: 1200,
  height: 800,
  duration: 0,
  bytes: 1,
} as Asset

beforeEach(() => s().replace(createProject({ shots: [{ duration: 4 }, { duration: 2 }] }), { history: false }))

describe('Step', () => {
  it('is one thing to undo, however many writes it has', () => {
    const step = new Step()
    for (const yaw of [1, 2, 3]) step.set({ 'camera.yaw': yaw })
    step.commit((p) => {
      p.name = 'Renamed'
    })
    expect(s().past).toHaveLength(1)
    s().undo()
    expect(shot().camera.yaw).toBe(0)
    expect(s().project.name).not.toBe('Renamed')
  })

  it('takes a change as short as one assignment', () => {
    new Step().commit((p) => (p.shots[0].duration = 3))
    expect(shot().duration).toBe(3)
  })

  it('changes nothing in a shot that came up meanwhile', () => {
    const step = new Step()
    step.set({ 'camera.yaw': 10 })
    s().setTime(5)
    step.set({ 'camera.yaw': 20 })
    expect(s().project.shots.map((x) => x.camera.yaw)).toEqual([10, 0])
    s().setTime(1)
    step.set({ 'camera.yaw': 30 })
    expect(s().project.shots.map((x) => x.camera.yaw)).toEqual([30, 0])
  })

  it('leaves no trace when it is cancelled', () => {
    s().setValue('camera.pitch', 5)
    s().undo()
    const { project, future } = s()
    s().setTime(5)
    const step = new Step()
    step.commit((p) => {
      p.shots[1].duration = 0.5
    })
    expect(s().time).toBe(4.5)
    step.cancel()
    expect(s()).toMatchObject({ project, past: [], time: 5 })
    expect(s().future).toBe(future)
  })

  it('keeps what others changed meanwhile, with their undo steps', () => {
    const step = new Step()
    step.set({ 'camera.yaw': 10 })
    s().commit((p) => {
      p.assets.push(asset)
      p.shots[0].devices[0].screen.assetId = asset.id
    })
    step.set({ 'camera.yaw': 20 })
    s().commit((p) => {
      p.shots[0].camera.zoom = 2
    })
    step.set({ 'camera.yaw': 30 })
    step.cancel()
    expect(shot().camera).toMatchObject({ yaw: 0, zoom: 2 })
    expect(shot().devices[0].screen.assetId).toBe('home')
    expect(s().past).toHaveLength(2)
    s().undo()
    expect(shot().camera).toMatchObject({ yaw: 0, zoom: 1 })
    expect(s().project.assets).toHaveLength(1)
    s().undo()
    expect(shot().devices[0].screen.assetId).toBeNull()
    expect(s().project.assets).toHaveLength(0)
  })

  it('takes back only its own part of a shot that others changed too', () => {
    const step = new Step()
    step.commit((p) => {
      p.shots[0].duration = 9
    })
    s().commit((p) => {
      p.shots[0].name = 'Opening'
      p.shots.splice(1, 1)
    })
    step.cancel()
    expect(s().project.shots).toHaveLength(1)
    expect(shot()).toMatchObject({ duration: 4, name: 'Opening' })
  })

  it('does nothing once an undo or another project has made it void', () => {
    const undone = new Step()
    undone.set({ 'camera.yaw': 10 })
    s().undo()
    const { project } = s()
    undone.cancel()
    expect(s().project).toBe(project)
    expect(s().future).toHaveLength(1)

    const left = new Step()
    left.set({ 'camera.yaw': 10 })
    const other = createProject()
    s().replace(other, { history: false })
    left.cancel()
    expect(s().project).toBe(other)
  })

  it('starts over after an undo in the middle', () => {
    const step = new Step()
    step.set({ 'camera.yaw': 10 })
    s().undo()
    step.set({ 'camera.yaw': 20 })
    step.cancel()
    expect(shot().camera.yaw).toBe(0)
    expect(s().past).toHaveLength(0)
  })
})

describe('what goes on by itself', () => {
  const second = () => s().project.shots[1].id
  /** Something on its way to a yaw of 90. */
  const under = () => {
    const step = new Step()
    step.set({ 'camera.yaw': 45 })
    const arrive = vi.fn(() => {
      step.set({ 'camera.yaw': 90 })
      done()
    })
    const done = whileUnderway(arrive)
    return arrive
  }

  it.each([
    ['another shot is chosen', () => s().selectShot(second())],
    ['the playhead reaches another shot', () => s().setTime(5)],
  ])('arrives in its own shot when %s', (_, go) => {
    const arrive = under()
    go()
    expect(arrive).toHaveBeenCalledOnce()
    expect(s().shotId).toBe(second())
    expect(s().project.shots.map((x) => x.camera.yaw)).toEqual([90, 0])
    s().setTime(0)
    expect(arrive).toHaveBeenCalledOnce()
  })

  it('is taken back as a whole, and by one undo', () => {
    under()
    s().undo()
    expect(shot().camera.yaw).toBe(0)
    s().redo()
    expect(shot().camera.yaw).toBe(90)
  })

  it('goes on while the playhead moves within the shot', () => {
    const arrive = under()
    s().setTime(1)
    expect(arrive).not.toHaveBeenCalled()
    s().undo()
  })
})

it('chooses only what is in the shot', () => {
  const [device] = shot().devices
  s().select({ deviceId: 'gone', layerId: 'gone' })
  expect(s().selection).toEqual({ deviceId: device.id, layerId: null })
})
