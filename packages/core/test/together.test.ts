import { describe, expect, it } from 'vitest'
import {
  coverage,
  compositionOf,
  createDevice,
  createProject,
  freeName,
  goTogether,
  projectName,
  standTogether,
  suitFor,
  titleOf,
} from '../src'

const SITE = { width: 2880, height: 1800 }
const APP = { width: 1206, height: 2622 }

const phone = () => createDevice({ model: 'iphone-17-pro' })
const alone = (more: object = {}) =>
  createProject({
    shots: [{ devices: [{ id: 'big', model: 'macbook-pro-14' }], camera: { yaw: -40, pitch: 28 }, focus: { enabled: true, strength: 3 }, ...more }],
  }).shots[0]

describe('two screens in one picture', () => {
  it('are a website and an app, not two of a kind', () => {
    expect(goTogether(SITE, APP)).toBe(true)
    expect(goTogether(APP, SITE)).toBe(true)
    expect(goTogether(APP, APP)).toBe(false)
    expect(suitFor(APP, phone())).toBeNull()
  })

  it.each([1.6, 0.8, 0.5625])('fit a frame of %f, the small one in front', (aspect) => {
    const shot = standTogether(alone(), phone(), aspect)
    const [big, small] = shot.devices
    expect(small.position[2]).toBeGreaterThan(big.position[2])
    const { x, y, halfWidth, halfHeight } = coverage(shot, aspect)
    expect(Math.abs(x) + halfWidth).toBeLessThanOrEqual(1.02)
    expect(Math.abs(y) + halfHeight).toBeLessThanOrEqual(1.02)
    expect(Math.max(halfWidth, halfHeight)).toBeGreaterThan(0.6)
  })

  it('stay readable, from a height both look good from', () => {
    const { camera, focus } = standTogether(alone(), phone(), 1.6)
    expect(focus.strength).toBeLessThanOrEqual(0.8)
    expect(Math.abs(camera.yaw)).toBeLessThanOrEqual(30)
    expect(camera.pitch).toBeLessThanOrEqual(15)
  })

  it('leave the camera of a shot that moves alone', () => {
    const moving = alone({ tracks: { 'camera.yaw': [{ t: 0, v: -40 }, { t: 2, v: 10 }] } })
    const next = standTogether(moving, phone(), 1.6)
    expect(next.devices).toHaveLength(2)
    expect(next.tracks['camera.yaw']).toHaveLength(2)
  })

  it('are seen from one side in every format, whatever turned one of them for the first', () => {
    const shot = alone()
    const home = { ...compositionOf(shot, 1.6), home: true }
    const tall = { ...shot, camera: { ...shot.camera, yaw: 0 }, fitted: true, turned: true, compositions: [home] }
    const next = standTogether(tall, phone(), 9 / 16)
    expect(next.camera.yaw).toBe(-30)
    expect(next.turned).toBe(false)
    expect(next.compositions[0].camera).not.toHaveProperty('yaw')
  })
})

describe('names from files', () => {
  it('lose their ending and what nobody can read', () => {
    expect(titleOf('Autumn case study.png')).toBe('Autumn case study')
    expect(titleOf('v1.2 final.jpeg')).toBe('v1.2 final')
    expect(titleOf('x'.repeat(200))).toHaveLength(60)
  })

  it('go to projects nobody named', () => {
    expect(projectName('Untitled', 'home.png')).toBe('home')
    expect(projectName('Launch', 'home.png')).toBe('Launch')
    expect(projectName('Untitled', undefined)).toBe('Untitled')
  })

  it('are never given to two shots', () => {
    const { shots } = createProject({ shots: [{ name: 'home' }, { name: 'Shot 2' }] })
    expect(freeName('home', shots)).toBe('home 2')
    expect(freeName('about', shots)).toBe('about')
  })
})
