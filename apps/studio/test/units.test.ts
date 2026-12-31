import { type Shot, RIG_PRESETS, createProject, deviceInfo } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { unitOf } from '@/editor/units'

const shotOf = (more: object = {}): Shot =>
  createProject({ shots: [{ devices: [{ id: 'one', model: 'iphone-17-pro' }], ...more }] }).shots[0]

describe('the units of a photographer', () => {
  const shot = shotOf()

  it('writes blur as an aperture, and takes one in any spelling', () => {
    const blur = unitOf('focus.strength', shot)!
    expect(blur(7.5)).toBe('f/2')
    expect(blur(3)).toBe('f/5')
    expect(blur(0)).toBe('None')
    for (const text of ['f2.8', 'f/2.8', 'F 2.8', '2.8', '2,8']) expect(blur(blur.read(text, 3)!)).toBe('f/2.8')
    expect(blur.read('/2', 3)).toBe(6)
    expect(blur.read('0', 3)).toBeNull()
  })

  it('has another word for blur that is painted on', () => {
    const tilt = shotOf({ focus: { mode: 'tilt' } })
    expect(unitOf('focus.strength', tilt)!(7.5)).toBe('3%')
  })

  it('writes distances in centimetres that fit the size of the device', () => {
    const distance = unitOf('focus.distance', shot)!
    const radius = deviceInfo('iphone-17-pro').radius
    expect(distance.read('67cm', 1)! * radius * 10).toBeCloseTo(67, 6)
    expect(distance.read('670 mm', 1)! * radius * 10).toBeCloseTo(67, 6)
    expect(distance.read('0.67m', 1)! * radius * 10).toBeCloseTo(67, 6)
    expect(unitOf('devices.one.position.1', shot)!(0.42)).toBe('42 mm')
    expect(unitOf('devices.one.position.1', shot)!.read('4.2cm', 0)).toBe(0.42)
  })

  it('counts the key light in stops from how the rig was built', () => {
    for (const { id, key } of RIG_PRESETS) {
      const light = unitOf('lighting.key.intensity', shotOf({ lighting: { rig: id } }))!
      expect(light(key.intensity)).toBe('0.0')
      expect(light.read('+1', key.intensity)).toBeCloseTo(key.intensity * 2, 9)
      expect(light(key.intensity / 2)).toBe('-1.0')
      expect(light(0)).toBe('Off')
      expect(light.read('off', 1)).toBe(0)
    }
  })

  it('is the same for a cover screen, a single axis and every colour of a gradient', () => {
    expect(unitOf('devices.one.screen2.zoom', shot)).toBe(unitOf('devices.one.screen.zoom', shot))
    expect(unitOf('devices.one.rotation.2', shot)).toBe(unitOf('devices.one.rotation.0', shot))
    expect(unitOf('background.gradient.stops.3.pos', shot)!(0.5)).toBe('50%')
  })
})
