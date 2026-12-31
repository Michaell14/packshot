import { describe, expect, it } from 'vitest'
import { copyName, createProject, nameAfter, renumbered, splitIn } from '../src'

const film = (...names: string[]) => createProject({ shots: names.map((name) => ({ name, duration: 4 })) }).shots
const names = (shots: { name: string }[]) => shots.map((s) => s.name)
const split = (shots: ReturnType<typeof film>, i: number) => splitIn(shots, shots[i], 2)

describe('what shots are called', () => {
  it('counts the parts of a shot nobody named', () => {
    const once = split(film('Shot 1'), 0)
    expect(names(once)).toEqual(['Shot 1', 'Shot 2'])
    expect(names(split(once, 1))).toEqual(['Shot 1', 'Shot 2', 'Shot 3'])
    expect(names(split(once, 0))).toEqual(['Shot 1', 'Shot 2', 'Shot 3'])
  })

  it('numbers the parts of a named shot after it', () => {
    const once = split(film('Macro', 'Shot 2'), 0)
    expect(names(once)).toEqual(['Macro', 'Macro 2', 'Shot 3'])
    expect(names(split(once, 1))).toEqual(['Macro', 'Macro 2', 'Macro 3', 'Shot 4'])
    expect(nameAfter('iPhone 17', film('iPhone 17'))).toBe('iPhone 17 2')
  })

  it('mends what earlier versions made of a split', () => {
    expect(names(renumbered(film('Shot 1', 'Shot 1 2', 'Shot 1 2 2', 'Outro')))).toEqual(['Shot 1', 'Shot 2', 'Shot 3', 'Outro'])
  })

  it('leaves the shots alone when every name is right', () => {
    const shots = film('Shot 1', 'Hero', 'Shot 3')
    expect(renumbered(shots)).toBe(shots)
  })

  it('tells a second copy from the first', () => {
    expect(copyName('Hero', film('Hero'))).toBe('Hero copy')
    expect(copyName('Hero', film('Hero', 'Hero copy'))).toBe('Hero copy 2')
    expect(copyName('Hero copy', film('Hero', 'Hero copy'))).toBe('Hero copy 2')
  })
})
