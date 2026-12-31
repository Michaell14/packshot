import { describe, expect, it } from 'vitest'
import { ANIMATED_PRESETS, Shot, TextLayer, contrast, hardToRead, inkFor, legible, legibleOver } from '../src'

const over = (color: string, layers: Partial<TextLayer>[] = []) =>
  Shot.parse({
    id: 'shot',
    background: { type: 'color', color },
    layers: layers.map((l, i) => ({ id: `t${i}`, type: 'text', text: 'Orbit', ...l })),
  })

const after = (color: string, words: Partial<TextLayer>[], before = '#f4f4f2') =>
  Object.fromEntries(inkFor(over(before, words), over(color, words), 1.6))

describe('words over a new backdrop', () => {
  it('turn white or near black where nobody chose their colour', () => {
    expect(after('#5b3df5', [{ color: '#111111' }])).toEqual({ t0: '#ffffff' })
    // The green a template came with counts as nobody's choice.
    expect(after('#5b3df5', [{ color: '#143b29' }])).toEqual({ t0: '#ffffff' })
    expect(after('#fcdb7d', [{ color: '#ffffff' }], '#143b29')).toEqual({ t0: '#111111' })
  })

  it('stay as they are when they can be read, or when it is not the backdrop that makes them hard to read', () => {
    expect(after('#dcc3b4', [{ color: '#143b29' }])).toEqual({})
    expect(after('#f7f7f7', [{ color: '#a0a0a0' }], '#f0f0f0')).toEqual({})
  })

  it('get the better of the two where neither reads well', () => {
    const grey = over('#777777')
    expect(contrast(legible(grey), grey)).toBeGreaterThanOrEqual(
      Math.max(contrast('#111111', grey), contrast('#ffffff', grey)),
    )
  })

  it('keep a colour somebody chose, and are named instead', () => {
    const words = [{ color: '#143b29', colorChosen: true }]
    expect(after('#5b3df5', words)).toEqual({})
    expect(hardToRead(over('#5b3df5', words), 1.6).map((l) => l.id)).toEqual(['t0'])
    expect(hardToRead(over('#f4f4f2', words), 1.6)).toEqual([])
  })

  it('count as on the backdrop behind a device, however much it hides of them', () => {
    const shot = (color: string, depth: 'front' | 'behind') =>
      Shot.parse({
        ...over(color, [{ color: '#111111', size: 0.2, y: 0.5, depth }]),
        devices: [{ id: 'd', model: 'ipad-pro-13' }],
      })
    expect(inkFor(shot('#ffe100', 'behind'), shot('#1a1a1c', 'behind'), 1).size).toBe(1)
    expect(inkFor(shot('#ffe100', 'front'), shot('#1a1a1c', 'front'), 1).size).toBe(0)
  })

  it('leave a colour alone that changes over time', () => {
    const words = [{ color: '#111111' }]
    const tracks = { 'layers.t0.color': [{ t: 0, v: '#111111' }] }
    const violet = { ...over('#5b3df5', words), tracks } as unknown as Shot
    expect(inkFor(over('#ffffff', words), violet, 1.6).size).toBe(0)
  })
})

describe('words over a moving backdrop', () => {
  const moving = (preset: string, colors: string[]) =>
    Shot.parse({ id: 'shot', background: { type: 'animated', animated: { preset, colors } } })

  // What reads better in the middle of the rendered picture.
  const light = ['halftone', 'blobs', 'paper', 'contours', 'dunes', 'cutout']

  it.each(ANIMATED_PRESETS)('suit $name', ({ id, colors, shares }) => {
    expect(shares).toHaveLength(colors.length)
    expect(shares.reduce((a, b) => a + b)).toBe(100)
    expect(legible(moving(id, colors))).toBe(light.includes(id) ? '#111111' : '#ffffff')
  })

  it('follow its palette, however many colours that has', () => {
    expect(legible(moving('dawn', ['#fff7e8', '#ffd9ae', '#f2a98a']))).toBe('#111111')
    expect(legible(moving('dunes', ['#101418', '#1b2430', '#26364a', '#31485f', '#ffffff']))).toBe('#ffffff')
    expect(legible(moving('dawn', ['#04050a', '#1f4dff']))).toBe('#ffffff')
  })

  it('are chosen by the same rule wherever a backdrop changes', () => {
    const words = { layers: [{ id: 't', type: 'text' as const, text: 'Orbit', color: '#111111' }] }
    const before = Shot.parse({ id: 'shot', background: { type: 'color', color: '#f4f4f2' }, ...words })
    const dawn = Shot.parse({ ...moving('dawn', ANIMATED_PRESETS.find((p) => p.id === 'dawn')!.colors), ...words })
    expect(inkFor(before, dawn, 1.6).get('t')).toBe(legible(dawn))
  })
})

describe('words that lie on a picture', () => {
  it('get the one colour that most of it leaves readable', () => {
    expect(legibleOver(['#ffffff', '#f2f2f2', '#dddddd'])).toBe('#111111')
    expect(legibleOver(['#101418', '#2b3a55', '#1d1d1d'])).toBe('#ffffff')
    // A few bright letters on a dark screen do not count for more than the screen.
    expect(legibleOver([...Array(19).fill('#101418'), '#ffffff'])).toBe('#ffffff')
  })
})
