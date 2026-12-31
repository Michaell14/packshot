import { describe, expect, it } from 'vitest'
import {
  DEVICES,
  type Project,
  Project as ProjectSchema,
  type ShotInput,
  type TextLayer,
  TEMPLATES,
  Transition,
  coverage,
  createProject,
  evaluateShot,
  layerArea,
  layerSpan,
  runCommand,
  sampleTexts,
  setLayerSpan,
  totalDuration,
  withEndCard,
} from '../src'

const words = (text: string, more: object = {}) => ({ id: 'words', type: 'text' as const, text, ...more })
const film = (shots: ShotInput[] = [{}], more: object = {}): Project => createProject({ name: 'Halden', shots, ...more })
const cardOf = (p: Project) => p.shots.at(-1)!
const said = (p: Project) => cardOf(p).layers.toReversed().map((l) => (l as TextLayer).text)

describe('an end card', () => {
  it('says the name and the first headline of the film', () => {
    const p = withEndCard(film([{ layers: [words('The whole day\non one screen')] }, {}]))
    expect(said(p)).toEqual(['Halden', 'The whole day on one screen'])
    expect(cardOf(p).name).toBe('End card')
    expect(totalDuration(p)).toBe(11)
    expect(ProjectSchema.parse(p)).toEqual(p)
  })

  it('asks for a name where the project goes by something else', () => {
    const headline = film([{ layers: [words('Book a class')] }], { name: 'Book a class' })
    expect(said(withEndCard(headline))).toEqual(['Headline', 'Book a class'])
    const bare = withEndCard(film([{}], { name: 'Untitled' }))
    // Once is enough.
    expect(said(bare)).toEqual(['Headline'])
    expect(sampleTexts([cardOf(bare)], TEMPLATES)).toHaveLength(1)
    expect(runCommand(film([{}], { name: 'Untitled' }), 'add_shot', { endCard: {} }).summary).toContain('Nothing says what belongs into')
    expect(said(withEndCard(bare, { name: 'Lido', line: 'A lane when you want one' }))).toEqual(['Lido', 'A lane when you want one'])
  })

  it('shows its device in a sliver of a frame, whatever that is and however it is closed', () => {
    const poses = [{}, { lid: 0 }, { lid: 180 }, { unfold: 0 }, { strap: 0 }]
    for (const { id } of DEVICES)
      for (const pose of poses)
        for (const canvas of [{ width: 970, height: 90 }, { width: 90, height: 970 }]) {
          const p = withEndCard(film([{ devices: [{ model: id, pose }] }], { canvas }))
          expect(ProjectSchema.safeParse(p).error, `${id} ${JSON.stringify(pose)} ${canvas.width}`).toBeUndefined()
          const { y, halfWidth, halfHeight } = coverage(cardOf(p), canvas.width / canvas.height)
          expect(halfWidth, `${id} ${JSON.stringify(pose)} ${canvas.width}`).toBeLessThan(1.1)
          expect(y + halfHeight, `${id} ${JSON.stringify(pose)} ${canvas.width}`).toBeGreaterThan(-0.9)
        }
  })

  it('keeps what a curve swings past within its limits', () => {
    const stops = [{ color: '#102030', pos: 0 }, { color: '#405060', pos: 0.9 }]
    const tracks = {
      'background.gradient.stops.1.pos': [{ t: 0, v: 0.4, ease: 'smooth' as const }, { t: 4, v: 1.4, ease: 'smooth' as const }],
      'lighting.brightness': [{ t: 0, v: 50, ease: 'smooth' as const }, { t: 4, v: -20, ease: 'smooth' as const }],
    }
    const p = withEndCard(film([{ background: { type: 'gradient', gradient: { stops } }, tracks }]))
    expect(ProjectSchema.safeParse(p).error).toBeUndefined()
    expect(cardOf(p).background.gradient.stops[1].pos).toBe(1)
  })

  it('looks like the shot before it', () => {
    const style = { font: 'Newsreader', weight: 400, color: '#f9e59b', colorChosen: true }
    const p = film([
      { background: { color: '#1f3fd0' }, set: { id: 'cyclorama' }, lighting: { rig: 'golden' }, layers: [words('Plain words', style)] },
    ])
    const [shot] = p.shots
    const card = cardOf(withEndCard(p))
    for (const part of ['background', 'set', 'lighting', 'effects'] as const) expect(card[part]).toEqual(shot[part])
    expect(card.layers.map((l) => ({ ...l }))).toEqual(card.layers.map(() => expect.objectContaining(style)))
    expect(card.devices[0]).toMatchObject({ model: shot.devices[0].model, finish: shot.devices[0].finish })
    expect(card.elapsed).toBe(shot.elapsed + shot.duration)
  })

  it('has its words clear of the device in every shape, however long the name is', () => {
    const models = ['iphone-17-pro', 'macbook-pro-14', 'apple-watch-ultra-3', 'studio-display', 'browser']
    for (const [width, height] of [[1920, 1080], [1080, 1080], [1080, 1350], [1080, 1920], [1290, 2796]])
      for (const model of models)
        for (const name of ['Lido', 'Autumn campaign for Halden']) {
          const p = withEndCard(film([{ devices: [{ model }] }], { name, canvas: { width, height } }), { line: 'High water at 13:41, every day' })
          const card = cardOf(p)
          const aspect = width / height
          for (const t of [1.4, 3]) {
            const { x, y, halfHeight } = coverage(card, aspect, t)
            const top = (1 - y - halfHeight) / 2
            expect(Math.abs(x)).toBeLessThan(0.02)
            const [line, title] = card.layers.map((l) => layerArea(l, aspect))
            expect(title.y0).toBeGreaterThan(0.04)
            expect(line.y0).toBeGreaterThan(title.y1)
            expect(top - line.y1).toBeGreaterThan(0.05)
            expect(top).toBeLessThan(0.6)
          }
        }
  })

  it('lets the device rise, and the words come one after the other once the last shot is gone', () => {
    const p = withEndCard(film([{ transition: { type: 'fade', duration: 1 } }, {}]))
    const card = cardOf(p)
    expect(p.shots[1].transition).toMatchObject({ type: 'fade', duration: 1 })
    const [line, name] = card.layers.map((l) => layerSpan(card, l.id))
    expect([name.from, line.from]).toEqual([1, 1.3])
    const low = (t: number) => coverage(card, 16 / 9, t).y
    expect(low(0)).toBeLessThan(low(0.4))
    expect(low(0.4)).toBeLessThan(low(1.3))
    expect(cardOf(withEndCard(film())).layers.map((l) => l.id)).toHaveLength(2)
    expect(withEndCard(film()).shots[0].transition.type).toBe('cut')
  })

  it('has its words gone before the film turns into its beginning, however it came to loop', () => {
    const ends = (p: Project) => cardOf(p).layers.map((l) => layerSpan(cardOf(p), l.id)).map(({ to, leave }) => [to, leave])
    const gone = (to: number) => [[to, 'fade'], [to, 'fade']]
    const card = withEndCard(film())
    expect(ends(card)).toEqual([[3, 'cut'], [3, 'cut']])
    expect(ends(withEndCard({ ...film(), loop: Transition.parse({ type: 'fade' }) }))).toEqual(gone(2.4))
    const run = (p: Project, name: string, input: object) => runCommand(p, name, input).project
    const looped = run(card, 'set_transition', { atEnd: 'loop' })
    expect(ends(looped)).toEqual(gone(2.4))
    expect(ends(run(looped, 'set_transition', { atEnd: 'loop', duration: 1 }))).toEqual(gone(2))
    expect(ends(run(looped, 'update_shot', { shot: '2', duration: 5 }))).toEqual(gone(4.4))
    expect(ends(run(looped, 'set_transition', { atEnd: 'stop' }))).toEqual(ends(card))
    // Times that somebody chose stay.
    const { id } = cardOf(card).layers[0]
    const chosen = { ...card, shots: card.shots.with(-1, setLayerSpan(cardOf(card), id, { to: 1.5, leave: 'fade' })) }
    expect(ends(run(chosen, 'set_transition', { atEnd: 'loop' }))).toEqual([[1.5, 'fade'], [2.4, 'fade']])
  })

  it('has words that come to it later gone as early, and says so', () => {
    const looped = withEndCard({ ...film([{ layers: [words('Plans that hold')] }]), loop: Transition.parse({ type: 'fade' }) })
    const [first, card] = looped.shots
    const calls: [string, object][] = [
      ['add_text', { shot: card.id, text: 'Out now' }],
      ['add_text', { shot: card.id, text: 'Out now', x: 0.5, y: 0.1 }],
      ['update_layer', { shot: first.id, layer: 'words', copyTo: [card.id] }],
    ]
    for (const [name, input] of calls) {
      const { project, summary } = runCommand(looped, name, input)
      const added = cardOf(project).layers.find((l) => !card.layers.some((o) => o.id === l.id))!
      expect(layerSpan(cardOf(project), added.id)).toMatchObject({ to: 2.4, leave: 'fade' })
      expect(summary).toContain('fade out by 2.4 s')
      const later = runCommand(project, 'update_shot', { shot: first.id, duration: 5 }).project
      expect(cardOf(later)).toEqual(cardOf(project))
    }
    // Nowhere else is there anything to say.
    expect(runCommand(looped, 'add_text', { shot: first.id, text: 'Out now' }).summary).not.toContain('fade out')
    expect(runCommand(withEndCard(film()), 'add_text', { shot: '2', text: 'Out now' }).summary).not.toContain('fade out')
  })

  it('has its words gone in time as well once it comes last again', () => {
    const looped = { ...film([{ id: 'a' }, { id: 'b' }]), loop: Transition.parse({ type: 'fade' }) }
    const [a, b, card] = withEndCard({ ...looped, loop: null }, { name: 'Lido', line: 'Swim' }).shots
    const [name, line] = card.layers.map((l) => l.id).toReversed()
    const chosen = setLayerSpan(card, line, { to: 1.5, leave: 'fade' })
    const calls: [string, object][] = [
      ['delete_shot', { shot: 'b' }],
      ['reorder_shots', { order: ['a', 'b'] }],
    ]
    for (const [command, input] of calls) {
      const { project, summary } = runCommand({ ...looped, shots: [a, chosen, b] }, command, input)
      expect(layerSpan(cardOf(project), name)).toMatchObject({ to: 2.4, leave: 'fade' })
      expect(layerSpan(cardOf(project), line)).toMatchObject({ to: 1.5, leave: 'fade' })
      expect(summary).toContain('the words on its end card fade out by 2.4 s')
      expect(runCommand({ ...looped, loop: null, shots: [a, chosen, b] }, command, input).project.shots.at(-1)).toBe(chosen)
    }
    // Where it has been last all along, it stays the way somebody left it.
    const left = runCommand({ ...looped, shots: [a, b, chosen] }, 'delete_shot', { shot: 'b' })
    expect(cardOf(left.project)).toBe(chosen)
    expect(left.summary).not.toContain('fade out')
  })

  it('can be read by the document in the thinnest picture there is', () => {
    for (const canvas of [{ width: 16, height: 16384 }, { width: 100, height: 2000 }, { width: 16384, height: 16 }])
      expect(ProjectSchema.safeParse(withEndCard(film([{}], { canvas }), { name: 'Halden', line: 'Out now' })).success).toBe(true)
  })

  it('shows what the last shot ended on, and hardly moves on from there', () => {
    const p = film([{ duration: 4, devices: [{ id: 'd', screen: { assetId: 'take', videoStart: 2 } }] }], {
      assets: [{ id: 'take', kind: 'video', name: 'take', duration: 30 }],
    })
    expect(cardOf(withEndCard(p)).devices[0].screen).toMatchObject({ videoStart: 5.95, videoSpeed: 0.1, videoLoop: false })
  })

  it('can be read over a sky that is dark at the top', () => {
    const stops = [{ color: '#070c1f', pos: 0 }, { color: '#132350', pos: 0.45 }, { color: '#ffffff', pos: 0.7 }, { color: '#ffffff', pos: 1 }]
    const card = cardOf(withEndCard(film([{ background: { type: 'gradient', gradient: { stops } } }])))
    expect(card.layers.map((l) => (l as TextLayer).color)).toEqual(['#ffffff', '#ffffff'])
  })

  it('stands without a device where there was none', () => {
    const p = film([{ devices: [] }])
    p.shots[0].devices = []
    const card = cardOf(withEndCard(p))
    expect(card.devices).toEqual([])
    expect(evaluateShot(card, 2).layers.map((l) => l.opacity)).toEqual([0.8, 1])
    const hidden = withEndCard(film([{ devices: [{ visible: false }] }]))
    expect(cardOf(hidden).devices).toEqual([])
    expect(ProjectSchema.parse(hidden)).toEqual(hidden)
  })

  it('comes by command, with the words somebody says and as long as they want', () => {
    const { project, summary } = runCommand(film(), 'add_shot', { endCard: { line: 'Plans that hold' }, duration: 4 })
    expect(said(project)).toEqual(['Halden', 'Plans that hold'])
    expect(cardOf(project).duration).toBe(4)
    expect(summary).toContain('Added an end card, 4 s: "Halden"')
    expect(summary).not.toContain('Nothing says')
    expect(runCommand(film(), 'add_shot', { endCard: {} }).summary).toContain('Write it with update_layer')
    expect(() => runCommand(film(), 'add_shot', { endCard: {}, blank: true })).toThrow(/comes last/)
  })
})
