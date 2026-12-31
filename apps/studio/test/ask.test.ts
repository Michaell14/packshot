import { evaluateShot } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { afterEach, change, TURNS } from '../src/site/shots/ask'

describe('the conversation on the website', () => {
  const states = afterEach()

  it('says what its calls did', () => {
    const [, wide, tall] = states
    const { you, claude, calls } = TURNS[2]
    const saved = calls.filter(([tool]) => tool === 'export_image').map(([, input]) => input.path)
    expect(saved).toHaveLength(2)
    for (const path of saved) expect(claude).toContain(path)
    expect(claude).toContain(`${tall.canvas.width} by ${tall.canvas.height}`)
    expect(tall.canvas.width).toBeLessThan(tall.canvas.height)
    expect(wide.canvas.width).toBeGreaterThan(wide.canvas.height)
    const [words] = tall.shots[0].layers
    expect(words.type === 'text' && you.includes(words.text.replace('\n', ' '))).toBe(true)
  })

  it('makes the same project every time', () => {
    expect(afterEach()).toEqual(states)
  })

  it('has a film that starts on the first picture and ends on the second', () => {
    const film = change(states).shots[0]
    const look = ({ camera, lighting, background, set, devices }: typeof film) => ({ camera, lighting, background, set, devices })
    expect(look(evaluateShot(film, 0))).toEqual(look(states[0].shots[0]))
    expect(look(evaluateShot(film, film.duration))).toEqual(look(states[1].shots[0]))
  })
})
