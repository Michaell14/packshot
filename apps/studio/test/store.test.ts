import { type ShotInput, createProject } from '@packshot/core'
import { beforeEach, describe, expect, it } from 'vitest'
import { currentShot, keyState, localTime, projectWith, standOn, useEditor } from '@/store/store'

const s = () => useEditor.getState()
const shot = () => currentShot(s())
const step = (merge: string) => ({ merge, held: true })

beforeEach(() => s().replace(createProject({ shots: [{ duration: 4 }] }), { history: false }))

describe('words over the backdrop', () => {
  const words = () => shot().layers.map((l) => l.type === 'text' && l.color)
  const layers: ShotInput['layers'] = [
    { id: 'a', type: 'text', text: 'Orbit', y: 0.06, color: '#143b29' },
    { id: 'b', type: 'text', text: 'Own', y: 0.06, color: '#143b29', colorChosen: true },
  ]
  beforeEach(() => {
    const background = { type: 'color', color: '#f4f4f2' } as const
    s().replace(createProject({ shots: [{ background, layers }] }), { history: false })
  })

  it('turn readable in the same step, unless somebody chose their colour', () => {
    s().setValue('background.color', '#5b3df5')
    expect(words()).toEqual(['#ffffff', '#143b29'])
    s().undo()
    expect(words()).toEqual(['#143b29', '#143b29'])
  })

  it('get their own colour back when a drag comes round to where it can be read', () => {
    s().setValues({ 'background.color': '#101014' }, step('drag'))
    expect(words()[0]).toBe('#ffffff')
    s().setValues({ 'background.color': '#efe9df' }, step('drag'))
    expect(words()[0]).toBe('#143b29')
    expect(s().past).toHaveLength(1)
  })
})

describe('setValues', () => {
  it('writes several fields as one undo step', () => {
    s().setValues({ 'camera.yaw': 20, 'camera.pitch': 10, 'focus.enabled': true })
    expect(shot()).toMatchObject({ camera: { yaw: 20, pitch: 10 }, focus: { enabled: true } })
    expect(s().past).toHaveLength(1)
    s().undo()
    expect(shot().camera).toMatchObject({ yaw: 0, pitch: 0 })
  })

  it('leaves no step when nothing changes', () => {
    const { project } = s()
    s().setValues({ 'camera.yaw': shot().camera.yaw, 'camera.nonsense': 3 })
    expect(s().project).toBe(project)
    expect(s().past).toHaveLength(0)
  })

  it('writes keyframes only where a field is animated', () => {
    s().toggleKey('camera.yaw')
    s().setTime(1)
    s().setValues({ 'camera.yaw': 30, 'camera.pitch': 5 })
    expect(shot().tracks['camera.yaw']).toHaveLength(2)
    expect(shot().tracks['camera.pitch']).toBeUndefined()
    expect(shot().camera).toMatchObject({ yaw: 0, pitch: 5 })
  })

  it('writes keyframes everywhere while recording, but never for switches', () => {
    s().setMode('video')
    s().setAutoKey(true)
    s().setValues({ 'camera.yaw': 30, 'focus.enabled': false })
    expect(Object.keys(shot().tracks)).toEqual(['camera.yaw'])
    expect(shot().focus.enabled).toBe(false)
  })

  it('records a change from where things were, not over the whole shot', () => {
    s().setMode('video')
    s().setAutoKey(true)
    s().setTime(2)
    s().setValue('camera.yaw', 30)
    const keys = () => shot().tracks['camera.yaw'].map((k) => [k.t, k.v])
    expect(keys()).toEqual([[0, 0], [2, 30]])
    // The next field of the camera begins where the last move ended.
    s().setTime(3.5)
    s().setValue('camera.zoom', 2)
    expect(shot().tracks['camera.zoom'].map((k) => k.t)).toEqual([2, 3.5])
    s().setValue('camera.yaw', 30)
    expect(keys()).toEqual([[0, 0], [2, 30], [3.5, 30]])
    expect(s().past).toHaveLength(3)
    // What is there already leaves no step.
    s().setValue('camera.yaw', 30)
    expect(s().past).toHaveLength(3)
  })

  it('keeps one held interaction together and separates two', () => {
    s().setValues({ 'camera.yaw': 1 }, step('a'))
    s().setValues({ 'camera.yaw': 2, 'camera.zoom': 2 }, step('a'))
    expect(s().past).toHaveLength(1)
    s().setValues({ 'camera.yaw': 3 }, step('b'))
    expect(s().past).toHaveLength(2)
    s().undo()
    expect(shot().camera).toMatchObject({ yaw: 2, zoom: 2 })
  })

  it('starts a new step after an undo', () => {
    s().setValues({ 'camera.yaw': 1 }, step('a'))
    s().undo()
    s().setValues({ 'camera.yaw': 5 }, step('a'))
    s().undo()
    expect(shot().camera.yaw).toBe(0)
  })
})

describe('replace', () => {
  it('opens what moves in video mode and what does not in image mode', () => {
    s().replace(createProject({ shots: [{ tracks: { 'camera.yaw': [{ t: 0, v: 0 }] } }] }))
    expect(s().mode).toBe('video')
    s().replace(createProject())
    expect(s().mode).toBe('image')
    // Several shots are as likely several pictures. The strip shows them in image mode.
    s().replace(createProject({ shots: [{}, {}] }))
    expect(s().mode).toBe('image')
    s().replace(createProject({ shots: [{ transition: { type: 'fade' } }, {}] }))
    expect(s().mode).toBe('video')
    const assets = [{ id: 'clip', kind: 'video' as const, name: 'clip.mp4' }]
    s().replace(createProject({ assets, shots: [{ devices: [{ screen: { assetId: 'clip' } }] }] }))
    expect(s().mode).toBe('video')
  })

  it('puts away the tool that was for the project before', () => {
    s().setTool('areas')
    s().replace(createProject())
    expect(s().tool).toBe('orbit')
  })
})

describe('a key at the end of a shot', () => {
  const yaw = [{ t: 0, v: 0 }, { t: 2.4, v: 30 }]
  const film = (type: 'cut' | 'fade') =>
    createProject({
      shots: [
        { id: 'a', duration: 2.4, tracks: { 'camera.yaw': yaw }, transition: { type, duration: 0.5 } },
        { id: 'b', duration: 2.4 },
        { id: 'c', duration: 2.4 },
      ],
    })

  it.each(['cut', 'fade'] as const)('is reached without leaving the shot, before a %s', (type) => {
    s().replace(film(type), { history: false })
    s().setTime(standOn(s(), 2.4), 'a')
    expect(s().shotId).toBe('a')
    expect(localTime(s())).toBeCloseTo(2.4 - 1 / 60, 5)
    expect(keyState(s(), 'camera.yaw')).toBe('on')
    s().setValue('camera.yaw', 50)
    expect(shot().tracks['camera.yaw'].map((k) => [k.t, k.v])).toEqual([[0, 0], [2.4, 50]])
    s().toggleKey('camera.yaw')
    expect(shot().tracks['camera.yaw']).toHaveLength(1)
  })

  it('is where it is in the last shot, and a frame before it is not', () => {
    s().replace(createProject({ shots: [{ duration: 2.4, tracks: { 'camera.yaw': yaw } }] }), { history: false })
    expect(standOn(s(), 2.4)).toBe(2.4)
    s().setTime(2.4 - 1 / 60)
    expect(keyState(s(), 'camera.yaw')).toBe('off')
  })
})

describe('the playhead', () => {
  const film = (...shots: ShotInput[]) => {
    s().replace(createProject({ shots: shots.map((x) => ({ duration: 4, ...x })) }), { history: false })
    return s().project.shots.map((x) => x.id)
  }

  it('goes back to the shot an undo changes', () => {
    const [one, two] = film({}, {})
    s().setTime(2)
    s().setValue('camera.zoom', 2)
    s().selectShot(two)
    s().setTime(5)
    s().undo()
    expect(s()).toMatchObject({ shotId: one, time: 2 })
    s().redo()
    expect(s()).toMatchObject({ shotId: two, time: 5 })
  })

  it('stays put while an undo changes the shot in view', () => {
    film({}, {})
    s().setTime(1)
    s().setValue('camera.zoom', 2)
    s().setTime(3)
    s().undo()
    expect(s().time).toBe(3)
    s().redo()
    expect(s().time).toBe(3)
  })

  it('follows a shot that a change moves out of view', () => {
    const [, two] = film({}, {})
    s().selectShot(two)
    s().commit((p) => void p.shots.reverse())
    expect(s()).toMatchObject({ shotId: two, time: 0 })
    s().undo()
    expect(s()).toMatchObject({ shotId: two, time: 4 })
  })

  it('rests in a transition while its length changes', () => {
    const [one] = film({ transition: { type: 'fade', duration: 0.6 } }, {})
    s().setTime(3.6)
    s().shot((x) => void (x.transition.duration = 1.4))
    expect(s()).toMatchObject({ shotId: one, time: 3.6 })
  })

  it('stops when a dialog opens', () => {
    s().setPlaying(true)
    s().open('export')
    expect(s()).toMatchObject({ dialog: 'export', playing: false })
  })
})

describe('trying something out', () => {
  it('leaves the project, its undo steps and what is saved as they are', () => {
    const before = useEditor.getState()
    const tried = projectWith((shot) => void (shot.camera.yaw = 77))
    expect(tried.shots.find((x) => x.id === before.shotId)!.camera.yaw).toBe(77)
    expect(useEditor.getState()).toBe(before)
    expect(projectWith(() => {})).toBe(before.project)
  })
})
