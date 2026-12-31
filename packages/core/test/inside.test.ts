import { describe, expect, it } from 'vitest'
import {
  MOVES,
  type Shot,
  applyMove,
  coverage,
  createShot,
  looks,
  moveStart,
  reach,
  withComposition,
  zoomToKeep,
} from '../src'

const FORMATS = [16 / 9, 1, 9 / 16]

/** A laptop or phone that fills most of the picture in one format. */
const framed = (model: string, aspect: number, input: object = {}): Shot => {
  const shot = createShot({ duration: 5, devices: [{ id: 'd', model }], ...input } as never)
  const zoom = 0.9 / reach(coverage(shot, aspect))
  return { ...shot, camera: { ...shot.camera, zoom: shot.camera.zoom * zoom } }
}
const furthest = (shot: Shot, aspect: number) => Math.max(...looks(shot).map((t) => reach(coverage(shot, aspect, t))))

describe('a move', () => {
  const travels = MOVES.filter((m) => ['push-in', 'orbit', 'dolly-zoom', 'parallax', 'turntable'].includes(m.id))
  const cases = travels.flatMap((m) => ['macbook-pro-14', 'iphone-17-pro'].flatMap((model) => FORMATS.map((a) => [m.id, model, a] as const)))

  it.each(cases)('%s keeps a whole %s in the picture at %f', (id, model, aspect) => {
    expect(furthest(applyMove(framed(model, aspect), id, { aspect }), aspect)).toBeLessThanOrEqual(1)
  })

  it('pushes in as far as ever, from further out', () => {
    const shot = framed('macbook-pro-14', 16 / 9)
    const [from, to] = applyMove(shot, 'push-in', { aspect: 16 / 9 }).tracks['camera.zoom'].map((k) => k.v as number)
    expect(from).toBeLessThan(shot.camera.zoom)
    expect(to / from).toBeCloseTo(1.28, 3)
  })

  it('ends a push in on a detail as it was framed, and leaves its zoom alone otherwise', () => {
    const shot = framed('macbook-pro-14', 16 / 9)
    const detail = { ...shot, camera: { ...shot.camera, zoom: shot.camera.zoom * 3 } }
    const [from, to] = applyMove(detail, 'push-in', { aspect: 16 / 9 }).tracks['camera.zoom'].map((k) => k.v as number)
    expect(to).toBeCloseTo(detail.camera.zoom, 4)
    expect(from).toBeCloseTo(detail.camera.zoom / 1.28, 4)
    expect(applyMove(detail, 'orbit', { aspect: 16 / 9 }).tracks['camera.zoom']).toBeUndefined()
  })

  it('slides less from close up, so that what was framed stays in the picture', () => {
    const shot = framed('iphone-17-pro', 9 / 16)
    const slide = (zoom: number) => {
      const closer = { ...shot, camera: { ...shot.camera, zoom } }
      const { tracks } = applyMove(closer, 'parallax', { aspect: 9 / 16 })
      const [from, to] = tracks['camera.panX'].map((k) => k.v as number)
      return (to - from) * zoom
    }
    expect(slide(1)).toBeCloseTo(0.24, 3)
    expect(slide(2.7)).toBeLessThan(0.16)
  })

  it('never drives a device into the words beside it', () => {
    const shot = framed('iphone-17-pro', 9 / 16, {
      layers: [{ id: 't', type: 'text', text: 'Know the water', x: 0.5, y: 0.03, size: 0.03 }],
    })
    const out = applyMove(shot, 'push-in', { aspect: 9 / 16 })
    const { y, halfHeight } = coverage(out, 9 / 16, out.duration)
    expect((1 - y - halfHeight) / 2).toBeGreaterThan(0.045)
  })

  it('steps back in every format the shot was composed for', () => {
    const shot = framed('macbook-pro-14', 16 / 9)
    const { zoom } = framed('macbook-pro-14', 9 / 16).camera
    const composed = { ...shot, compositions: [{ aspect: 9 / 16, camera: { zoom }, layers: {}, tracks: {} }] } as Shot
    const out = applyMove(composed, 'push-in', { aspect: 16 / 9 })
    expect(out.tracks['camera.zoom']).toBeDefined()
    expect(furthest(withComposition(out, out.compositions[0]), 9 / 16)).toBeLessThanOrEqual(1)
  })

  it('turns from where each format looks', () => {
    const shot = framed('iphone-17-pro', 16 / 9)
    const { zoom } = framed('iphone-17-pro', 9 / 16).camera
    const at = (camera: object) => ({ aspect: 9 / 16, camera, layers: {}, tracks: {}, home: false, turned: false })
    const composed: Shot = { ...shot, compositions: [at({ zoom, yaw: shot.camera.yaw + 20, pitch: 10, roll: 0 }), at({ zoom })] }
    const out = applyMove(composed, 'orbit', { aspect: 16 / 9 })
    const [home, own] = [out, out.compositions[0]].map((s) => s.tracks['camera.yaw'].map((k) => k.v as number))
    own.forEach((v, i) => expect(v).toBeCloseTo(home[i] + 20, 3))
    // The other one looks the way the shot does.
    expect(out.compositions[1].tracks).not.toHaveProperty('camera.yaw')
  })
})

describe('where a move starts', () => {
  const still = createShot({ duration: 6, devices: [{ id: 'd', model: 'iphone-17-pro' }] })

  it('is the start of the shot while nothing moves before the playhead', () => {
    expect(moveStart(still, 3)).toBe(0)
    const later = { ...still, tracks: { 'camera.yaw': [{ t: 4, v: 0, ease: 'smooth' as const }, { t: 5, v: 9, ease: 'smooth' as const }] } }
    expect(moveStart(later, 3)).toBe(0)
  })

  it('is the playhead after another move, with room left for it', () => {
    const before = { ...still, tracks: { 'camera.yaw': [{ t: 0, v: 0, ease: 'smooth' as const }, { t: 2, v: 9, ease: 'smooth' as const }] } }
    expect(moveStart(before, 3)).toBe(3)
    expect(moveStart(before, 5.9)).toBe(0)
  })
})

describe('zoomToKeep', () => {
  it('keeps all of it when nothing is lost', () => {
    const shot = framed('iphone-17-pro', 1)
    expect(zoomToKeep({ shot, aspect: 1 }, { shot, aspect: 1 }, [0], 0.5)).toBe(1)
  })

  it('gives up at the least it was allowed', () => {
    const shot = framed('iphone-17-pro', 1)
    const close = { ...shot, camera: { ...shot.camera, zoom: shot.camera.zoom * 9 } }
    expect(zoomToKeep({ shot, aspect: 1 }, { shot: close, aspect: 1 }, [0], 0.7)).toBe(0.7)
  })
})
