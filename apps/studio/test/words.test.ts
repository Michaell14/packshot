import { type Shot, applyMove, coverage, createProject, layerSpan, reach } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('document', {
  documentElement: { addEventListener: () => {} },
  querySelectorAll: () => [],
  // Every letter is half as wide as it is high, at the 100 px the ruler measures with.
  createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 50 }) }) }),
})
vi.stubGlobal('requestAnimationFrame', () => 1)
vi.stubGlobal('cancelAnimationFrame', () => {})

const { currentShot, useEditor } = await import('@/store/store')
const { useNotices } = await import('@/lib/notices')
const { addLayer, deleteSelection } = await import('@/editor/subject/edit')
const { tellTimed, withTimedWords } = await import('@/editor/subject/words')

const s = () => useEditor.getState()
const shot = () => currentShot(s())
const notice = () => useNotices.getState().notices.at(-1)
const labels = () => notice()?.actions?.map((a) => a.label)
const choose = (label: string) => notice()!.actions!.find((a) => a.label === label)!.onSelect()

const open = (more: object = {}) =>
  s().replace(createProject({ shots: [{ duration: 8, devices: [{ id: 'phone', model: 'iphone-17-pro' }], ...more }] }))

beforeEach(() => {
  open()
  useNotices.setState({ notices: [] })
})

describe('words and a move that comes close', () => {
  const reveal = () => {
    const id = addLayer('text')
    const before = shot()
    const after = withTimedWords(before, applyMove(before, 'reveal', { aspect: 16 / 9 })).shot
    s().commit((p) => void (p.shots[0] = after))
    tellTimed(before)
    return id
  }

  it('says when they come, in the same step, and offers to have them from the start', () => {
    const { length } = s().past
    const id = reveal()
    expect(s().past).toHaveLength(length + 2)
    expect(layerSpan(shot(), id).from).toBeGreaterThan(0.5)
    expect(notice()?.text).toMatch(/^The words come in at [\d.]+ s, when the phone has made room\.$/)
    expect(labels()).toEqual(['Show from the start', 'Undo'])
    choose('Show from the start')
    expect(layerSpan(shot(), id)).toMatchObject({ from: 0, enter: 'cut' })
    expect(shot().tracks['camera.zoom']).toBeDefined()
  })

  it('keeps the offer while somebody types, but no undo that would only take a letter back', () => {
    const id = reveal()
    s().setValue(`layers.${id}.text`, 'M')
    s().setValue(`layers.${id}.text`, 'Me')
    expect(labels()).toEqual(['Show from the start'])
    s().undo()
    expect(labels()).toEqual(['Show from the start'])
    s().undo()
    expect(notice()).toBeUndefined()
  })
})

describe('words without room', () => {
  it('says that they lie on a phone that fills the picture, and steps back when asked to', () => {
    open({ camera: { zoom: 4 } })
    const id = addLayer('text')
    const { camera } = shot()
    expect(camera.zoom).toBe(4)
    expect(notice()?.text).toBe('The picture has no room beside the phone, so the words lie on it.')
    s().setValue(`layers.${id}.text`, 'Meet Orbit')
    expect(labels()).toEqual(['Step the camera back'])
    choose('Step the camera back')
    expect(reach(coverage(shot(), 16 / 9))).toBeLessThan(1)
    expect(shot().layers[0]).toMatchObject({ text: 'Meet Orbit', y: expect.any(Number) })
    expect(top(shot())).toBeGreaterThan(shot().layers[0].y)
    s().undo()
    expect(shot().camera).toEqual(camera)
  })

  it('has the camera step back for a second text too', () => {
    s().commit((p) => void Object.assign(p.canvas, { width: 1080, height: 1080 }))
    addLayer('text')
    addLayer('text')
    const [one, two] = shot().layers
    expect(two.y).toBeGreaterThan(one.y + 0.08)
    expect(top(shot(), 1)).toBeGreaterThan(two.y + 0.04)
    expect(two).toMatchObject({ colorChosen: false })
  })
})

/** Where the devices begin, from the top of the picture. */
function top(x: Shot, aspect = 16 / 9) {
  const { y, halfHeight } = coverage(x, aspect)
  return (1 - y - halfHeight) / 2
}

it('asks before the only device goes', () => {
  s().select({ deviceId: 'phone', layerId: null })
  deleteSelection()
  expect(shot().devices).toHaveLength(1)
  expect(notice()?.text).toBe('The iPhone 17 Pro is the only device in this shot.')
  choose('Delete it')
  expect(shot().devices).toEqual([])
})
