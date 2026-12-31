import { describe, expect, it } from 'vitest'
import { bare, unit } from '@/ui/number'

const percent = unit('%', { scale: 100 })
const degrees = unit('°', { digits: 1, trim: true })
const seconds = unit(' s', { digits: 2 })
const times = unit('×', { digits: 2 })
const stops = unit(' EV', { digits: 2, signed: true })
const shutter = unit('°', { digits: 1, trim: true, word: 'Off' })
const blades = unit('', { whole: true, word: 'Round', wordBelow: 3 })
const pixels = unit(' px')

describe('writing', () => {
  it('prints values the way panels show them', () => {
    expect(percent(0.55)).toBe('55%')
    expect(degrees(-12)).toBe('-12°')
    expect(degrees(12.5)).toBe('12.5°')
    expect(seconds(3.4)).toBe('3.40 s')
    expect(times(1)).toBe('1.00×')
    expect(stops(0.5)).toBe('+0.50 EV')
    expect(stops(-0.5)).toBe('-0.50 EV')
    expect(shutter(0)).toBe('Off')
    expect(blades(2)).toBe('Round')
    expect(blades(6)).toBe('6')
  })

  it('always has the same count of decimals, and more only while it is edited', () => {
    expect(percent(0.5548371)).toBe('55%')
    expect(percent.edit(0.5548371)).toBe('55.48%')
    expect(percent.edit(0.55)).toBe('55%')
    expect(times(1.2272)).toBe('1.23×')
    expect(times.edit(1.125)).toBe('1.125×')
    expect(degrees(72.27)).toBe('72.3°')
  })

  it('keeps its width while it changes', () => {
    expect(degrees(12)).toBe('12°')
    expect(degrees.moving(12)).toBe('12.0°')
    expect(times.moving(2)).toBe('2.00×')
  })

  it('never prints a negative zero', () => {
    expect(bare(2)(-0.0001234567)).toBe('0.00')
    expect(stops(-0.0001234567)).toBe('0.00 EV')
  })
})

describe('reading', () => {
  it('takes a value in the unit that is shown, with or without it', () => {
    expect(percent.read('60', 0)).toBe(0.6)
    expect(percent.read('60%', 0)).toBe(0.6)
    expect(percent.read(' 33.3 % ', 0)).toBe(0.333)
    expect(degrees.read('-12.5°', 0)).toBe(-12.5)
    expect(seconds.read('20 s', 0)).toBe(20)
    expect(times.read('2×', 0)).toBe(2)
    expect(times.read('2x', 0)).toBe(2)
    expect(stops.read('+1.5 ev', 0)).toBe(1.5)
    expect(pixels.read('1920px', 0)).toBe(1920)
  })

  it('reads back whatever it prints', () => {
    for (const u of [percent, degrees, seconds, times, stops, pixels, bare(3)])
      for (const v of [0, 1, -3, 12, 4000]) expect(u.read(u.edit(v), 0)).toBeCloseTo(v, 9)
  })

  it('works out sums', () => {
    expect(pixels.read('1920/2', 0)).toBe(960)
    expect(pixels.read('1080 + 2*(40 - 10)', 0)).toBe(1140)
    expect(pixels.read('1920x2', 0)).toBe(3840)
    expect(pixels.read('1920 * 50%', 0)).toBe(960)
    expect(percent.read('50% + 10%', 0)).toBe(0.6)
    expect(times.read('2×3', 0)).toBe(6)
    expect(degrees.read('-90/4', 0)).toBe(-22.5)
  })

  it('lets a sum start from the current value', () => {
    expect(pixels.read('/2', 1920)).toBe(960)
    expect(percent.read('*2', 0.3)).toBe(0.6)
  })

  it('understands decimal commas and large numbers', () => {
    expect(seconds.read('1,5', 0)).toBe(1.5)
    expect(pixels.read('1,920', 0)).toBe(1920)
    expect(pixels.read('1 920', 0)).toBe(1920)
    expect(percent.read('0,125', 0)).toBe(0.00125)
  })

  it('knows minutes and milliseconds where seconds are asked for', () => {
    expect(seconds.read('1:05.5', 0)).toBe(65.5)
    expect(seconds.read('500 ms', 0)).toBe(0.5)
    expect(seconds.read('20 sec', 0)).toBe(20)
  })

  it('takes words, and keeps whole what has to be whole', () => {
    expect(shutter.read('off', 180)).toBe(0)
    expect(blades.read('round', 6)).toBe(0)
    expect(blades.read('5.4', 0)).toBe(5)
  })

  it('refuses what it cannot read', () => {
    for (const text of ['', 'wide', '1..2', '2*', '(3', '4/0', '--']) expect(pixels.read(text, 5), text).toBeNull()
  })
})
