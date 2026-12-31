import { describe, expect, it } from 'vitest'
import { type Viewpoint, coverage, createShot, groundHeight, resolveCamera, seenFrom, shotFraming } from '../src'

const FRONT: Viewpoint = { camera: { yaw: 0, pitch: 0 } }
const LOW: Viewpoint = { camera: { yaw: 24, pitch: -14 }, as: 'low' }
const HIGH: Viewpoint = { camera: { yaw: 0, pitch: 48 }, as: 'high' }
const FLAT: Viewpoint = { camera: { yaw: 0, pitch: 89.9 }, as: 'flat' }

const of = (model: string, set = 'none') => createShot({ devices: [{ model }], set: { id: set } })

describe('an angle', () => {
  it('shows every kind of device as large as another, in the middle', () => {
    for (const model of ['iphone-17-pro', 'ipad-pro-13', 'macbook-pro-14', 'studio-display', 'apple-watch-ultra-3', 'browser'])
      for (const aspect of [1.5, 0.5625])
        for (const view of [FRONT, LOW, HIGH, FLAT]) {
          const { x, y, halfWidth, halfHeight } = coverage(seenFrom(of(model), view, aspect), aspect)
          const full = Math.max(halfWidth / (aspect < 1 ? 0.84 : 0.72), halfHeight / 0.82)
          expect(full, `${model} ${view.as} ${aspect}`).toBeGreaterThan(0.97)
          expect(full, `${model} ${view.as} ${aspect}`).toBeLessThan(1.01)
          expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(0.05)
        }
  })

  it('never puts the camera inside what lies flat in a ribbon of a frame', () => {
    for (const lid of [0, 180])
      for (const aspect of [970 / 90, 40]) {
        const shot = createShot({ devices: [{ model: 'macbook-pro-14', pose: { lid } }] })
        const { y, halfWidth, halfHeight } = coverage(seenFrom(shot, FRONT, aspect), aspect)
        expect(Math.max(halfWidth, halfHeight), `${lid} ${aspect}`).toBeLessThan(1)
        expect(Math.abs(y) - halfHeight, `${lid} ${aspect}`).toBeLessThan(1)
      }
  })

  it('from below stays over the ground, and over the edge of a desk', () => {
    const over = (shot: ReturnType<typeof of>) => {
      const { anchor, radius } = shotFraming(shot, 1.5)
      const { position, distance } = resolveCamera(shot.camera, anchor, radius, 1.5)
      return (position[1] - groundHeight(shot)) / distance
    }
    const phone = seenFrom(of('iphone-17-pro', 'cyclorama'), LOW, 1.5)
    expect(over(phone)).toBeGreaterThan(0.035)
    expect(over(phone)).toBeLessThan(0.07)
    expect(phone.camera.pitch).toBeLessThan(0)
    expect(seenFrom(of('iphone-17-pro'), LOW, 1.5).camera.pitch).toBe(-14)
    expect(seenFrom(of('macbook-pro-14'), LOW, 1.5).camera.pitch).toBe(0)
    expect(seenFrom(of('studio-display', 'desk'), LOW, 1.5).camera.pitch).toBeGreaterThanOrEqual(0)
  })

  it('from above leans a phone back, but no laptop and no group', () => {
    const tilt = (shot: ReturnType<typeof of>) => seenFrom(shot, HIGH, 1.5).devices.map((d) => d.rotation[0])
    expect(tilt(of('iphone-17-pro'))).toEqual([-72])
    expect(tilt(of('macbook-pro-14'))).toEqual([0])
    expect(tilt(createShot({ devices: [{ model: 'iphone-17-pro' }, { model: 'macbook-pro-14' }] }))).toEqual([0, 0])
    const flat = seenFrom(of('iphone-17-pro'), FLAT, 1.5)
    expect(flat.devices[0].rotation).toEqual([-90, 0, 0])
    expect(seenFrom(flat, FRONT, 1.5).devices[0].rotation).toEqual([0, 0, 0])
  })

  it('leaves the zoom to those that name one, and words free that were', () => {
    expect(seenFrom(of('iphone-17-pro'), { camera: { yaw: 38, zoom: 3.4 } }, 1.5).camera).toMatchObject({ zoom: 3.4, panX: 0 })
    const shot = createShot({
      devices: [{ model: 'macbook-pro-14' }],
      camera: { zoom: 0.8 },
      layers: [{ id: 'title', type: 'text', text: 'Harvest', y: 0.12, size: 0.1 }],
    })
    const bare = seenFrom({ ...shot, layers: [] }, { ...FRONT, camera: { yaw: 0, pitch: 40 } }, 1.5)
    const written = seenFrom(shot, { ...FRONT, camera: { yaw: 0, pitch: 40 } }, 1.5)
    expect(written.camera.zoom).toBeLessThan(bare.camera.zoom)
  })

  it('has nothing to come close to while no device is to be seen', () => {
    for (const devices of [[], [{ model: 'iphone-17-pro', visible: false }]])
      for (const view of [FRONT, LOW, HIGH, FLAT]) {
        const { camera } = seenFrom(createShot({ devices, set: { id: 'cyclorama' } }), view, 1.5)
        expect(camera).toMatchObject({ yaw: view.camera.yaw, zoom: 1, panX: 0, panY: 0, panZ: 0 })
        // From below, the camera still looks across the ground and not down on it.
        if (view === LOW) expect(Math.abs(camera.pitch)).toBeLessThan(14)
      }
  })
})
