import { type TextLayer, createProject, layerSpan, totalDuration, withAutoMotion } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('document', {
  documentElement: { addEventListener: () => {} },
  querySelectorAll: () => [],
  querySelector: () => null,
  createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 50 }) }) }),
})
vi.stubGlobal('requestAnimationFrame', () => 1)
vi.stubGlobal('cancelAnimationFrame', () => {})

const { currentShot, localTime, moves, useEditor } = await import('@/store/store')
const { useNotices } = await import('@/lib/notices')
const { describeAction, describeStep } = await import('@/editor/describe')
const { movingFrames } = await import('@/editor/export/plan')
const { addEndCard, deleteShot, moveShot } = await import('@/editor/shots/actions')
const { addLayer } = await import('@/editor/subject/edit')
const { tellTimed, withTimedWords } = await import('@/editor/subject/words')
const { leftOut } = await import('@/editor/timeline/recording')

const s = () => useEditor.getState()
const LOOP = { type: 'fade', duration: 0.6 } as const
const open = (more: object = {}) =>
  s().replace(createProject({ name: 'Halden', shots: [{ id: 'a', duration: 4 }, { id: 'b', duration: 3 }], ...more }), { history: false })

beforeEach(() => {
  open()
  useNotices.setState({ notices: [] })
})

describe('a film that loops', () => {
  beforeEach(() => open({ loop: LOOP }))

  it('stays in its last shot while that turns into the first', () => {
    s().setTime(6.8)
    expect(currentShot(s()).id).toBe('b')
    expect(localTime(s())).toBeCloseTo(2.8, 6)
    expect(totalDuration(s().project)).toBe(7)
    expect(moves(s().project)).toBe(true)
  })

  it('keeps looping whatever happens to its shots, also with a single one', () => {
    moveShot('b', 0)
    expect(s().project.loop).toMatchObject(LOOP)
    deleteShot('a')
    expect(s().project.shots.map((x) => x.id)).toEqual(['b'])
    expect(s().project.loop).toMatchObject(LOOP)
  })

  it('counts the frames of the blend for a GIF', () => {
    expect(movingFrames(s().project, 10)).toBe(1 + 6)
  })

  it('is called that with the words of a card in it as well', () => {
    const from = s().project
    s().commit((p) => {
      p.loop = null
      p.shots[0].tracks['layers.words.opacity'] = [{ id: 'k', t: 0, v: 0 }] as never
    })
    expect(describeStep(from, s().project)).toBe('end of the film')
    s().undo()
  })

  it('is one step, with a name', () => {
    const from = s().project
    s().commit((p) => void (p.loop = null))
    expect(describeStep(from, s().project)).toBe('end of the film')
    s().undo()
    expect(s().project.loop).toMatchObject(LOOP)
  })
})

describe('an end card', () => {
  it('comes in one step, with its name chosen and everything standing still', () => {
    const from = s().project
    addEndCard()
    const card = currentShot(s())
    expect(card.name).toBe('End card')
    expect(s().past).toHaveLength(1)
    expect(describeAction(from, s().project, { shotId: s().shotId, layerId: s().selection.layerId })).toBe('End card added')
    expect((card.layers.find((l) => l.id === s().selection.layerId) as TextLayer).text).toBe('Halden')
    expect(localTime(s())).toBeCloseTo(1.6, 6)
    s().undo()
    expect(s().project).toBe(from)
  })

  it('has words that come to it later gone before a loop begins again, and all of them once it is last again', () => {
    open({ loop: LOOP })
    addEndCard()
    const [last, id] = [currentShot(s()).id, addLayer('text')]
    const ends = () => currentShot(s()).layers.map((l) => layerSpan(currentShot(s()), l.id))
    expect(layerSpan(currentShot(s()), id)).toMatchObject({ to: 2.4, leave: 'fade' })
    s().commit((p) => void (p.loop = null))
    moveShot(last, 0)
    const added = addLayer('text')
    expect(layerSpan(currentShot(s()), added)).toMatchObject({ to: 3, leave: 'cut' })
    s().commit((p) => void (p.loop = { ...LOOP, color: '#000000' }))
    moveShot(last, 2)
    expect(ends()).toEqual(ends().map(() => expect.objectContaining({ to: 2.4, leave: 'fade' })))
  })

  it('does not count a recording that is held as cut off', () => {
    const screen = { assetId: 'take' }
    open({ assets: [{ id: 'take', kind: 'video', name: 'take', duration: 30 }], shots: [{ duration: 4, devices: [{ screen }] }] })
    expect(leftOut(s().project, s().project.shots[0])).toBe(26)
    addEndCard()
    expect(leftOut(s().project, currentShot(s()))).toBe(0)
    // The card does not show the rest of it, so the shot before still leaves that out.
    expect(leftOut(s().project, s().project.shots[0])).toBe(26)
  })
})

describe('words that make room for a while', () => {
  it('come back, and one notice says so and offers to keep them away', () => {
    open({ shots: [{ duration: 8, devices: [{ id: 'phone', model: 'iphone-17-pro' }] }] })
    const id = addLayer('text')
    useNotices.setState({ notices: [] })
    const before = currentShot(s())
    const areas = [{ id: 'one', deviceId: 'phone', x: 0.2, y: 0.45, w: 0.5, h: 0.1, hold: 1, at: 3.5 }]
    const region = { center: [0, 0, 0.05], normal: [0, 0, 1], up: [0, 1, 0], width: 0.05, height: 0.02, hold: 1, at: 3.5 }
    const framing = { anchor: [0, 0, 0], radius: 0.08, aspect: 16 / 9, fps: 60 }
    const planned = withAutoMotion({ ...before, motion: { ...before.motion, areas } } as never, framing as never, [region] as never)
    s().commit((p) => void (p.shots[0] = withTimedWords(before, planned).shot))
    tellTimed(before)
    const { away } = layerSpan(currentShot(s()), id)
    const { notices } = useNotices.getState()
    expect(notices).toHaveLength(1)
    expect(notices[0].text).toBe(`The words make room for the phone from ${away!.from.toFixed(1)} s to ${away!.to.toFixed(1)} s.`)
    expect(notices[0].actions?.map((a) => a.label)).toEqual(['Keep them away', 'Undo'])
    notices[0].actions![0].onSelect()
    const span = layerSpan(currentShot(s()), id)
    expect(span.away).toBeUndefined()
    expect(span).toMatchObject({ from: 0, to: away!.from, leave: 'fade-rise' })
  })
})
