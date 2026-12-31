import { describe, expect, it } from 'vitest'
import { type Project, type TextLayer, createProject, exportTitle, retitled, withEndCard } from '../src'

const file = { id: 'a', kind: 'image' as const, name: 'IMG_2210.PNG', width: 1206, height: 2622 }
const other = { ...file, id: 'b', name: 'IMG_2300.PNG' }
const made = (name: string, text?: string, asset = file) =>
  createProject({
    name,
    assets: [file, other],
    shots: [
      {
        devices: [{ screen: { assetId: asset.id } }],
        layers: text === undefined ? [] : [{ id: 'words', type: 'text', text }],
      },
    ],
  })
/** The name after a change that did not touch it. */
const after = (before: Project, next: Project) => retitled(before, { ...next, name: before.name }).name

describe('the name of a project nobody named', () => {
  it('follows the headline, and goes back to the file without one', () => {
    const named = made('Never run out of oat milk again', 'Never run out of\noat milk again')
    expect(after(made('IMG_2210'), named)).toBe('Never run out of oat milk again')
    expect(after(made('Untitled'), named)).toBe('Never run out of oat milk again')
    expect(after(named, made('', 'Always oat milk'))).toBe('Always oat milk')
    expect(after(named, made(''))).toBe('IMG_2210')
  })

  it('leaves out words nobody wrote', () => {
    expect(after(made('IMG_2210'), made('', 'Headline'))).toBe('IMG_2210')
    expect(after(made('IMG_2210'), made('', 'Thirsty on\nThursday'))).toBe('IMG_2210')
  })

  it('goes by the picture that is there, not by the one before', () => {
    expect(after(made('IMG_2210'), made('', undefined, other))).toBe('IMG_2300')
  })

  it('stays as somebody typed it', () => {
    expect(after(made('Launch'), made('', 'Never run out'))).toBe('Launch')
    const next = { ...made('', 'Never run out'), name: 'Typed now' }
    expect(retitled(made('IMG_2210'), next)).toBe(next)
  })

  it('is that of the product once the end card says it too', () => {
    const say = (p: Project, shot: number, text: string): Project => ({
      ...p,
      shots: p.shots.map((s, i) => (i === shot ? { ...s, layers: [{ ...(s.layers.at(-1) ?? made('', 'x').shots[0].layers[0]), text } as TextLayer] } : s)),
    })
    const typed = withEndCard(made('Lengths'))
    expect(retitled(typed, say(typed, 0, 'You swim. It counts.')).name).toBe('Lengths')
    const unnamed = withEndCard(made('Untitled'))
    const named = retitled(unnamed, say(unnamed, 1, 'Lengths'))
    expect(named.name).toBe('Lengths')
    expect(retitled(named, say(named, 1, 'Lengths Pro')).name).toBe('Lengths Pro')
    expect(retitled(named, say(named, 0, 'You swim. It counts.')).name).toBe('Lengths')
  })

  it('ends after a whole word', () => {
    const long = 'A headline that somebody wrote without ever thinking of the names of files'
    expect(after(made('IMG_2210'), made('', long))).toBe('A headline that somebody wrote without ever thinking of the')
  })
})

describe('the name of an export', () => {
  it('is never that of the file that was put in', () => {
    expect(exportTitle(made('IMG_2210'), 'image')).toBe('IMG_2210 mockup')
    expect(exportTitle(made('IMG_2210'), 'video')).toBe('IMG_2210 film')
    expect(exportTitle(made('Never run out', 'Never run out'), 'image')).toBe('Never run out')
    expect(exportTitle(made('Launch'), 'video')).toBe('Launch')
  })
})
