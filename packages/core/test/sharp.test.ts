import { describe, expect, it } from 'vitest'
import { createProject, readable } from '../src'

const shot = (camera: object, more: object = {}) =>
  createProject({
    shots: [
      {
        devices: [{ id: 'd', model: 'iphone-17-pro', rotation: [-72, 0, 0] }],
        camera: { yaw: -34, pitch: 28, zoom: 1.1, lens: 85, ...camera },
        focus: { enabled: true, strength: 3 },
        ...more,
      },
    ],
  }).shots[0]
const blur = (s: ReturnType<typeof shot>, aspect = 1.6) => readable(s, 'd', aspect).focus.strength

describe('the blur people can read through', () => {
  it('goes down for a screen that reaches away from the camera, and not to nothing', () => {
    expect(blur(shot({}))).toBeLessThan(2)
    expect(blur(shot({}))).toBeGreaterThan(0.5)
  })

  it('stays where the whole screen is as far away as the focus', () => {
    const front = shot({ yaw: 0, pitch: 0, zoom: 1 }, { devices: [{ id: 'd', model: 'iphone-17-pro' }] })
    expect(readable(front, 'd', 1.6)).toBe(front)
  })

  it('stays in a close-up, which is there for its blur', () => {
    expect(blur(shot({ zoom: 2.6 }))).toBe(3)
  })

  it('stays where it was animated or painted on', () => {
    expect(blur(shot({}, { tracks: { 'focus.strength': [{ t: 0, v: 3 }] } }))).toBe(3)
    expect(blur(shot({}, { focus: { enabled: true, mode: 'radial', strength: 3 } }))).toBe(3)
  })

  it('never makes a picture softer', () => {
    expect(blur(shot({}, { focus: { enabled: true, strength: 0.4 } }))).toBe(0.4)
  })
})
