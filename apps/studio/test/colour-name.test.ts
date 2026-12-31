import { describe, expect, it } from 'vitest'
import { PAPERS, paperName } from '@/editor/studio/papers'
import { colourName, isLight } from '@/ui/colour-name'

describe('the name of a colour', () => {
  it('is what people would say', () => {
    const names = {
      '#ffffff': 'White',
      '#ececec': 'Light grey',
      '#8e9499': 'Grey',
      '#000000': 'Black',
      '#5b3df5': 'Violet',
      '#e02424': 'Red',
      '#f97316': 'Orange',
      '#facc15': 'Yellow',
      '#16a34a': 'Green',
      '#143b29': 'Dark green',
      '#0d9488': 'Teal',
      '#2563eb': 'Blue',
      '#ec4899': 'Pink',
      '#7c4a21': 'Brown',
      '#e9dfd1': 'Beige',
      '#fce7f3': 'Pale pink',
    }
    expect(Object.fromEntries(Object.keys(names).map((hex) => [hex, colourName(hex)]))).toEqual(names)
  })

  it('has one for everything that is on offer', () => {
    for (const { color } of PAPERS) expect(colourName(color)).toMatch(/^[A-Z][a-z ]+$/)
    expect(new Set(PAPERS.map((p) => p.color)).size).toBe(PAPERS.length)
    expect(paperName('#F3DC8C')).toBe('Butter')
  })

  it('knows which colours need a dark mark', () => {
    expect(['#ffffff', '#fcdb7d', '#5b3df5', '#111111'].map(isLight)).toEqual([true, true, false, false])
  })
})
