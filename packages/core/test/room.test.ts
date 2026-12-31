import { describe, expect, it } from 'vitest'
import {
  type Area,
  type Shot,
  type ShotInput,
  addBeside,
  applyTemplate,
  coverage,
  createDevice,
  createShot,
  layerArea,
  placePicture,
  placeText,
  reach,
  templateById,
} from '../src'

const FRAMES = { wide: 16 / 9, square: 1, tall: 9 / 16, portrait: 4 / 5 }
const phone = (camera: ShotInput['camera'] = {}) => createShot({ devices: [{ model: 'iphone-17-pro' }], camera })
const onScreen = (shot: Shot, aspect: number, t = 0): Area => {
  const { x, y, halfWidth, halfHeight } = coverage(shot, aspect, t)
  return { x0: (1 + x - halfWidth) / 2, x1: (1 + x + halfWidth) / 2, y0: (1 - y - halfHeight) / 2, y1: (1 - y + halfHeight) / 2 }
}
const overlap = (a: Area, b: Area) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6
const SIZE = 0.08
const textArea = ({ x, y, width, align }: ReturnType<typeof placeText>): Area => {
  const left = align === 'left' ? x : x - width / 2
  return { x0: left, x1: left + width, y0: y - SIZE, y1: y + SIZE }
}

describe('room for a text', () => {
  for (const [name, aspect] of Object.entries(FRAMES))
    it(`is off the device and inside the picture in a ${name} frame`, () => {
      const place = placeText(phone(), aspect, SIZE, [])
      const area = textArea(place)
      expect(overlap(area, onScreen(place.shot, aspect))).toBe(false)
      expect(Math.min(area.x0, area.y0)).toBeGreaterThan(0.03)
      expect(Math.max(area.x1, area.y1)).toBeLessThan(0.97)
      expect(reach(coverage(place.shot, aspect))).toBeLessThan(1)
    })

  it('leaves the camera alone when there is room', () => {
    const shot = phone({ zoom: 0.5 })
    const place = placeText(shot, 1, SIZE, [])
    expect(place.shot).toBe(shot)
    expect(place).toMatchObject({ x: 0.5, align: 'center' })
    expect(place.y).toBeLessThan(onScreen(shot, 1).y0)
  })

  it('stays inside the picture when the camera looks past the device, or stands in front of its corner', () => {
    const near = createShot({
      devices: [{ model: 'macbook-pro-14' }],
      camera: { zoom: 6, lens: 14 },
    })
    const views = [{ panY: 5 }, { panY: 8 }, { panY: -8 }, { panX: 3 }, { panX: 6 }, { panX: -6 }].map((camera) => phone(camera))
    const turned = Array.from({ length: 24 }, (_, i) => ({ ...near, camera: { ...near.camera, yaw: i * 15 } }))
    for (const shot of [...views, ...turned])
      for (const aspect of Object.values(FRAMES)) {
        const { x0, y0, x1, y1 } = textArea(placeText(shot, aspect, SIZE, []))
        expect(Math.min(x0, y0)).toBeGreaterThan(0.03)
        expect(Math.max(x1, y1)).toBeLessThan(0.97)
      }
  })

  it('never lands on a text that is there', () => {
    const shot = phone({ zoom: 0.4 })
    const first = textArea(placeText(shot, 1, SIZE, []))
    const second = textArea(placeText(shot, 1, SIZE, [first]))
    expect(overlap(first, second)).toBe(false)
  })

  it('goes under words at the top while the device is past the picture', () => {
    const headline = { x0: 0.06, x1: 0.94, y0: 0.06, y1: 0.4 }
    for (const [name, aspect] of Object.entries(FRAMES))
      for (const camera of [{ panY: 4 }, { panY: -4 }, { panX: 6 }]) {
        const place = placeText(phone(camera), aspect, SIZE, [headline])
        const area = textArea(place)
        expect(place.clear && !overlap(area, headline) && area.y1 < 0.97, `${name} ${JSON.stringify(camera)}`).toBe(true)
      }
  })

  it('leaves a detail as it is, and says that the words are on it', () => {
    const detail = phone({ zoom: 3 })
    expect(placeText(detail, 0.8, SIZE, [])).toMatchObject({ shot: detail, clear: false })
  })

  it('steps back from a detail when somebody asks for it', () => {
    const place = placeText(phone({ zoom: 3 }), 0.8, SIZE, [], 0, true)
    expect(place.clear).toBe(true)
    expect(overlap(textArea(place), onScreen(place.shot, 0.8))).toBe(false)
    expect(reach(coverage(place.shot, 0.8))).toBeLessThan(1)
  })

  for (const [name, aspect] of Object.entries(FRAMES))
    it(`has the camera step back for a second text under the first in a ${name} frame`, () => {
      const first = placeText(phone(), aspect, SIZE, [])
      const one = textArea(first)
      const second = placeText(first.shot, aspect, SIZE, [one])
      expect(second.clear).toBe(true)
      expect(overlap(one, textArea(second))).toBe(false)
      expect(overlap(textArea(second), onScreen(second.shot, aspect))).toBe(false)
      expect(onScreen(second.shot, aspect).y1).toBeLessThan(1)
    })

  const keys = (...values: [t: number, v: number][]) => values.map(([t, v]) => ({ t, v, ease: 'smooth' as const }))
  const reveal = { ...phone(), duration: 4, tracks: { 'camera.zoom': keys([0, 4], [2, 1.1], [4, 1]), 'camera.yaw': keys([0, -20], [4, 0]) } }

  /** Moments from one on, up to another. */
  const during = (from = 0, to = 4) => Array.from({ length: 9 }, (_, i) => from + ((to - from) * i) / 8)

  it('makes room at the end of a move that starts with a detail, and leaves the opening as it is', () => {
    const place = placeText(reveal, 0.8, SIZE, [])
    expect(place.clear).toBe(true)
    expect(place.from).toBeGreaterThan(0)
    for (const t of during(place.from)) expect(overlap(textArea(place), onScreen(place.shot, 0.8, t))).toBe(false)
    expect(onScreen(place.shot, 0.8, 0)).toEqual(onScreen(reveal, 0.8, 0))
    expect(place.shot.tracks['camera.yaw']).toEqual(reveal.tracks['camera.yaw'])
  })

  it('brings the words in while the camera arrives when the move takes the whole shot', () => {
    const whole = { ...reveal, tracks: { 'camera.zoom': [{ ...keys([0, 9])[0], ease: [0.5, 0, 0.12, 1] as const }, ...keys([3.9, 1.1])] } }
    const place = placeText(whole as never, 0.8, SIZE, [])
    expect(place.clear).toBe(true)
    expect(place.from).toBeGreaterThan(1)
    expect(place.from).toBeLessThan(2.8)
    for (const t of during(place.from)) expect(overlap(textArea(place), onScreen(place.shot, 0.8, t))).toBe(false)
    expect(onScreen(place.shot, 0.8, 0)).toEqual(onScreen(whole as never, 0.8, 0))
  })

  it('leaves the camera alone when there is room for long enough', () => {
    const wide = { ...reveal, tracks: { 'camera.zoom': keys([0, 4], [1.2, 0.55], [2.8, 0.55], [4, 4]) } }
    const place = placeText(wide, 0.8, SIZE, [], 2)
    expect(place.shot).toBe(wide)
    expect(place.from).toBeGreaterThan(0.3)
    expect(place.to).toBeLessThan(3.8)
    for (const t of during(place.from, place.to)) expect(overlap(textArea(place), onScreen(wide, 0.8, t))).toBe(false)
  })

  it('steps back all along a move without a key to begin at', () => {
    const push = { ...phone(), duration: 4, tracks: { 'camera.zoom': keys([0, 0.95], [4, 1.05]) } }
    const place = placeText(push, 0.8, SIZE, [])
    const steps = place.shot.tracks['camera.zoom'].map((k, i) => (k.v as number) / (push.tracks['camera.zoom'][i].v as number))
    expect(steps[0]).toBeLessThan(1)
    expect(steps[1]).toBeCloseTo(steps[0], 1)
    expect([place.from, place.to]).toEqual([undefined, undefined])
  })

  it('keeps the words off the device from the moment somebody looks at on', () => {
    const place = placeText(reveal, 0.8, SIZE, [], 2.5)
    for (const t of during(place.from)) expect(overlap(textArea(place), onScreen(place.shot, 0.8, t))).toBe(false)
  })

  it('steps back where a move between focus areas rests, and lets the words go before it leaves', () => {
    const base = phone({ zoom: 0.95 })
    const areas = [{ id: 'a', deviceId: base.devices[0].id, x: 0, y: 0, w: 1, h: 0.2, hold: 1, at: null }]
    const there = (rest: number, away: number) => keys([1.8, rest], [3, away], [4, away], [5.4, rest])
    const planned = {
      ...base,
      duration: 6,
      motion: { ...base.motion, areas },
      tracks: {
        'camera.zoom': keys([0, 0.95], [1.8, 0.96], [3, 4], [4, 4.1], [5.4, 0.96], [6, 0.95]),
        'camera.panX': there(base.camera.panX, 0.2),
        'camera.panY': there(base.camera.panY, 0.6),
        'camera.panZ': there(base.camera.panZ, 0.1),
        'focus.point.0': keys([0, 0]),
      },
    }
    const place = placeText(planned, 1, SIZE, [])
    expect([place.clear, place.from]).toEqual([true, undefined])
    expect(place.to).toBeGreaterThanOrEqual(1.2)
    expect(place.to).toBeLessThan(3)
    for (let t = 0; t <= place.to!; t += 0.1) expect(overlap(textArea(place), onScreen(place.shot, 1, t))).toBe(false)
    const zoom = place.shot.tracks['camera.zoom'].map((k) => k.v)
    expect(zoom.slice(2, 4)).toEqual([4, 4.1])
    expect(zoom[0]).toBeLessThan(0.95)
    expect(zoom.at(-1)).toBe(zoom[0])
    expect(place.shot.tracks['camera.panY'][1].v).toBe(0.6)
  })

  it('does not touch a move between focus areas that begins on a detail', () => {
    const areas = [{ id: 'a', deviceId: reveal.devices[0].id, x: 0, y: 0, w: 1, h: 1, hold: 1, at: null }]
    const planned = { ...reveal, motion: { ...reveal.motion, areas }, tracks: { ...reveal.tracks, 'focus.point.0': keys([0, 0]) } }
    expect(placeText(planned, 0.8, SIZE, []).shot).toBe(planned)
  })
})

describe('room for a picture', () => {
  const size = { w: 0.1, h: 0.1 }
  const at = ({ x, y }: { x: number; y: number }): Area => ({ x0: x - 0.05, x1: x + 0.05, y0: y - 0.05, y1: y + 0.05 })

  it('is off the device', () => {
    for (const aspect of Object.values(FRAMES)) {
      const shot = phone()
      const area = at(placePicture(shot, aspect, { w: 0.08, h: 0.05 }, []))
      expect(Math.min(area.x0, area.y0)).toBeGreaterThan(0)
    }
    const shot = phone()
    expect(overlap(at(placePicture(shot, 16 / 9, size, [])), onScreen(shot, 16 / 9))).toBe(false)
  })

  it('is beside the last one', () => {
    const shot = phone({ zoom: 0.4 })
    const first = at(placePicture(shot, 1, size, []))
    const next = placePicture(shot, 1, size, [first], first)
    expect(overlap(first, at(next))).toBe(false)
    expect(next.y).toBeCloseTo((first.y0 + first.y1) / 2)
    const third = placePicture(shot, 1, size, [first, at(next)], at(next))
    expect([first, at(next)].some((a) => overlap(a, at(third)))).toBe(false)
  })
})

describe('another device', () => {
  const beside = (camera: ShotInput['camera'], aspect = 16 / 9, model = 'iphone-17-pro') => {
    const shot = phone(camera)
    return { shot, next: addBeside(shot, createDevice({ model, grounded: true }), aspect) }
  }
  const alone = (shot: Shot, i: number) => ({ ...shot, devices: shot.devices.map((d, k) => ({ ...d, visible: k === i })) })

  it('stands to the right as the camera sees it, from every side', () => {
    for (const yaw of [0, 45, -60, 90, 150]) {
      const { next } = beside({ yaw, pitch: 8 })
      const [a, b] = [0, 1].map((i) => onScreen(alone(next, i), 16 / 9))
      expect(b.x0).toBeGreaterThan(a.x1 - 0.02)
      // Neither is far behind the other, which would make it small.
      expect((b.y1 - b.y0) / (a.y1 - a.y0)).toBeGreaterThan(0.75)
    }
  })

  it('is in the picture with the first one, in every frame', () => {
    for (const aspect of Object.values(FRAMES))
      for (const model of ['iphone-17-pro', 'macbook-pro-14', 'apple-watch-ultra-3'])
        expect(reach(coverage(beside({ yaw: 25 }, aspect, model).next, aspect))).toBeLessThan(0.97)
  })

  it('stays off a headline the first one was off, in every frame', () => {
    for (const aspect of Object.values(FRAMES))
      for (const model of ['iphone-17-pro', 'macbook-pro-14']) {
        const { shot: framed, ...place } = placeText(phone({ yaw: -34, pitch: 28 }), aspect, SIZE, [])
        const text = { id: 'headline', type: 'text' as const, text: 'Headline', size: SIZE, ...place }
        const shot = createShot({ ...framed, layers: [text] })
        const next = addBeside(shot, createDevice({ model, grounded: true }), aspect)
        const [device, headline] = [onScreen(next, aspect), layerArea(next.layers[0], aspect)]
        expect(overlap(device, headline), `${model} at ${aspect.toFixed(2)}`).toBe(false)
        expect(next.camera.zoom).toBe(Number(next.camera.zoom.toFixed(2)))
      }
  })

  it('leaves a close-up where it is', () => {
    const { shot, next } = beside({ zoom: 3 })
    expect(next.camera).toEqual(shot.camera)
  })

  it('has the picture to itself beside one that is hidden, unless it is hidden as well', () => {
    const shot = createShot({ devices: [{ model: 'iphone-17-pro', visible: false }] })
    for (const aspect of Object.values(FRAMES))
      for (const model of ['macbook-pro-14', 'studio-display', 'iphone-17-pro']) {
        const device = createDevice({ model, grounded: true })
        expect(reach(coverage(addBeside(shot, device, aspect), aspect)), `${model} at ${aspect}`).toBeLessThan(0.97)
        expect(addBeside(shot, { ...device, visible: false }, aspect).camera).toEqual(shot.camera)
      }
  })
})

it('estimates what a layer covers', () => {
  const [text] = createShot({ layers: [{ id: 'a', type: 'text', text: 'One\nTwo', align: 'left', x: 0.1, y: 0.5, size: 0.1 }] }).layers
  const area = layerArea(text, 1)
  expect(area.x0).toBeCloseTo(0.1)
  expect(area.y1 - area.y0).toBeCloseTo(0.21)
})

describe('what a laptop takes up', () => {
  it('is what the renderer shows of it', () => {
    const [shot] = applyTemplate(templateById('lights-out')!).shots
    const { x, y, halfWidth, halfHeight } = coverage(shot, 1.6)
    const edges = [x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight]
    // Measured on the model itself, through the same camera. Its corners are round, those of the estimate are not.
    const seen = [-0.811, -1.287, 0.866, 0.928]
    edges.forEach((edge, i) => expect(Math.abs(edge - seen[i])).toBeLessThan(0.07))
  })

  it('is less with the lid closed', () => {
    const laptop = createShot({ devices: [{ id: 'lap', model: 'macbook-pro-14', pose: { lid: 108 } }] as never })
    const closed = { ...laptop, devices: laptop.devices.map((d) => ({ ...d, pose: { ...d.pose, lid: 0 } })) }
    expect(coverage(closed, 1.6).halfHeight).toBeLessThan(coverage(laptop, 1.6).halfHeight * 0.6)
  })
})
