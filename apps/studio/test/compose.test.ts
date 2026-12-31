import {
  type Layer,
  type Shot,
  TEMPLATES,
  applyMove,
  coverage,
  createProject,
  evaluateShot,
  looks,
  reach,
  reshapeShot,
} from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { createFit, outlinesOf } from '@/engine/layers/compose'
import { layerBounds } from '@/engine/layers/layout'

/** Letters of an average width, so the layout does not depend on fonts being installed. */
const measure = (text: string, font: string) => text.length * 0.5 * Number(/([\d.]+)px/.exec(font)?.[1])
const fit = createFit({ measure, imageAspect: () => 1 })

const WIDE = 16 / 9
const SHAPES = { '16:9': WIDE, '1:1': 1, '4:5': 0.8, '9:16': 9 / 16 }

const layer = (input: object) => ({ id: 'a', visible: true, ...input }) as unknown as Layer
const scene = (input: object): Shot => createProject({ shots: [input] } as never).shots[0]

/** The shot as somebody has it who wants all of a wide device in tall formats. What comes closer has tests of its own. */
const whole = (shot: Shot): Shot => ({ ...shot, crops: [0.8, 9 / 16].map((aspect) => ({ aspect, as: 'whole' as const })) })

const headline = (text: string, patch: object = {}) =>
  layer({ type: 'text', text, x: 0.07, y: 0.45, size: 0.1, align: 'left', width: 0.45, ...patch })
const phone = { id: 'd', model: 'iphone-17-pro' }

const boxOf = (shot: Shot, id: string, aspect: number) => {
  const b = layerBounds(shot.layers.find((l) => l.id === id)!, aspect, measure, 1)
  return { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }
}
/** What the devices take up, as fractions of the frame. */
const deviceBox = (shot: Shot, aspect: number) => {
  const [w, h] = [Math.max(1, aspect), Math.max(1, 1 / aspect)]
  const points = outlinesOf(evaluateShot(shot, 0), aspect, 0).flat()
  const [xs, ys] = [points.map((p) => (p[0] / w + 1) / 2), points.map((p) => (p[1] / h + 1) / 2)]
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}
type Box = ReturnType<typeof deviceBox>
const meet = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

describe('laying a shot out for another format', () => {
  const beside = scene({
    devices: [phone],
    camera: { zoom: 0.95, panX: -0.8 },
    layers: [headline('Every receipt, sorted before you ask')],
  })

  it.each(['1:1', '4:5', '9:16'] as const)('keeps a headline and the phone next to it apart and in the frame in %s', (name) => {
    const aspect = SHAPES[name]
    const next = reshapeShot(beside, WIDE, aspect, fit)
    const [text, device] = [boxOf(next, 'a', aspect), deviceBox(next, aspect)]
    expect(meet(text, device)).toBe(false)
    for (const box of [text, device]) {
      expect(Math.min(box.x0, box.y0)).toBeGreaterThan(0.01)
      expect(Math.max(box.x1, box.y1)).toBeLessThan(0.99)
    }
  })

  it('keeps a lying phone inside a banner, where the lens stretches what stands at the side', () => {
    // As wide as the letters of the font of the headline really are, which gives a line of three fifths of the banner.
    const real = createFit({ measure: (text, font) => 0.92 * measure(text, font), imageAspect: () => 1 })
    const lying = scene({
      devices: [{ ...phone, rotation: [-72, 0, 0] }],
      camera: { yaw: -34, pitch: 28, zoom: 0.95, panX: 0.069, panY: 0.152, panZ: -0.058, lens: 85 },
      layers: [headline('Never run out of oat milk again', { x: 0.5, y: 0.144, size: 0.08, align: 'center', width: 0.88, tracking: -0.03 })],
    })
    const device = deviceBox(reshapeShot(lying, 1.6, 3, real), 3)
    expect(device.x1).toBeLessThan(0.995)
    expect(device.x0).toBeGreaterThan(0.5)
  })

  it('puts the headline over the phone in a tall frame, and sets it large', () => {
    const next = reshapeShot(beside, WIDE, SHAPES['9:16'], fit)
    const [text, device] = [boxOf(next, 'a', SHAPES['9:16']), deviceBox(next, SHAPES['9:16'])]
    expect(text.y1).toBeLessThan(device.y0)
    expect(text.x1 - text.x0).toBeGreaterThan(0.6)
    expect(device.y1 - device.y0).toBeGreaterThan(0.4)
  })

  it('gives a phone that lies there more of a tall frame, and the words make way', () => {
    const lying = scene({
      devices: [{ ...phone, rotation: [-72, 0, 0] }],
      camera: { yaw: -34, pitch: 28, zoom: 0.95, panX: 0.069, panY: 0.152, panZ: -0.058, lens: 85 },
      layers: [headline('Never run out of oat milk again', { x: 0.5, y: 0.144, size: 0.08, align: 'center', width: 0.88 })],
    })
    const next = reshapeShot(lying, 1.6, SHAPES['9:16'], fit)
    const [text, device] = [boxOf(next, 'a', SHAPES['9:16']), deviceBox(next, SHAPES['9:16'])]
    expect(device.x1 - device.x0).toBeGreaterThan(0.88)
    expect(device.x0).toBeGreaterThan(0.02)
    expect(device.x1).toBeLessThan(0.98)
    expect(device.y0 - text.y1).toBeGreaterThan(0.02)
    expect(text.y0).toBeGreaterThan(0.05)
  })

  it('puts them side by side again in a wide frame', () => {
    const tall = scene({
      devices: [phone],
      camera: { zoom: 1.2, panY: 0.25 },
      layers: [headline('Plan the week in one tap', { x: 0.5, y: 0.13, size: 0.055, width: 0.8, align: 'center' })],
    })
    const next = reshapeShot(tall, SHAPES['9:16'], WIDE, fit)
    const [text, device] = [boxOf(next, 'a', WIDE), deviceBox(next, WIDE)]
    expect(text.x1).toBeLessThan(device.x0)
    expect(device.y1 - device.y0).toBeGreaterThan(0.6)
  })

  it('does not push a device to an edge it came close to only because it filled the frame', () => {
    const lying = scene({ devices: [{ ...phone, rotation: [-72, 0, 0] }], camera: { yaw: -34, pitch: 28, zoom: 1.22, panX: 0.03, panY: 0.02 } })
    const { y0, y1 } = deviceBox(reshapeShot(lying, 1.6, SHAPES['9:16'], fit), SHAPES['9:16'])
    expect(Math.abs((y0 + y1) / 2 - 0.5)).toBeLessThan(0.1)
  })

  it('leaves a device that is cut off by the frame cut off there', () => {
    const rising = scene({
      devices: [phone],
      camera: { zoom: 1.3, panY: 0.62 },
      layers: [headline('Your week', { x: 0.5, y: 0.14, size: 0.09, align: 'center' })],
    })
    expect(deviceBox(rising, WIDE).y1).toBeGreaterThan(1.1)
    for (const aspect of [1, 0.8, 9 / 16]) {
      const next = reshapeShot(rising, WIDE, aspect, fit)
      expect(deviceBox(next, aspect).y1).toBeGreaterThan(1.05)
      expect(boxOf(next, 'a', aspect).y1).toBeLessThan(deviceBox(next, aspect).y0)
    }
  })

  it('keeps words on their glass', () => {
    const pill = scene({
      devices: [phone],
      layers: [
        layer({ id: 'glass', type: 'glass', x: 0.2, y: 0.4, w: 0.4, h: 0.1 }),
        headline('Paid', { x: 0.2, y: 0.4, size: 0.04, align: 'center', width: 0 }),
      ],
    })
    for (const aspect of [1, 9 / 16]) {
      const next = reshapeShot(pill, WIDE, aspect, fit)
      const [glass, text] = [boxOf(next, 'glass', aspect), boxOf(next, 'a', aspect)]
      expect(text.x0).toBeGreaterThan(glass.x0)
      expect(text.x1).toBeLessThan(glass.x1)
      expect(text.y0).toBeGreaterThan(glass.y0)
      expect(text.y1).toBeLessThan(glass.y1)
    }
  })

  it('keeps small print in its corner', () => {
    const logo = scene({ devices: [phone], layers: [headline('Acme', { x: 0.95, y: 0.93, size: 0.03, align: 'right', width: 0 })] })
    const box = boxOf(reshapeShot(logo, WIDE, 9 / 16, fit), 'a', 9 / 16)
    expect(box.x1).toBeGreaterThan(0.85)
    expect(box.y1).toBeGreaterThan(0.9)
  })

  it('moves text that flies in along with where it lands', () => {
    const flying = scene({
      devices: [phone],
      camera: { zoom: 0.95, panX: -0.8 },
      duration: 4,
      layers: [headline('Sleep better')],
      tracks: { 'layers.a.x': [{ t: 0, v: -0.6 }, { t: 1, v: 0.07 }] },
    })
    const next = reshapeShot(flying, WIDE, 9 / 16, fit)
    const keys = next.tracks['layers.a.x']
    expect(keys[1].v).toBeCloseTo(next.layers[0].x, 4)
    expect(keys[0].v).toBeLessThan(-0.4)
  })

  it.each(['1:1', '4:5', '9:16'] as const)('keeps the device in the picture while the camera moves in %s', (name) => {
    const aspect = SHAPES[name]
    const laptop = scene({ duration: 5, devices: [{ id: 'd', model: 'macbook-pro-14' }], camera: { zoom: 1.05 } })
    const moved = applyMove(laptop, 'push-in', { aspect: WIDE })
    const next = reshapeShot(whole(moved), WIDE, aspect, fit)
    for (const t of looks(next)) expect(reach(coverage(next, aspect, t))).toBeLessThanOrEqual(1)
    const [from, to] = next.tracks['camera.zoom'].map((k) => k.v as number)
    expect(to / from).toBeGreaterThan(1.2)
  })

  it('gives own words back the size they had, however long they are', () => {
    const own = headline('Words of my own that go on for longer', { size: 0.12, fit: 'Two words' })
    const shot = scene({ devices: [phone], camera: { zoom: 0.95, panX: -0.8 }, layers: [own] })
    for (const aspect of Object.values(SHAPES).slice(1))
      expect(reshapeShot(reshapeShot(shot, WIDE, aspect, fit), aspect, WIDE, fit).layers).toEqual(shot.layers)
  })

  it('lays out words that are alone in the frame once the camera has left the phone', () => {
    const key = (t: number, v: number) => ({ t, v, ease: 'smooth' as const })
    const alone = scene({
      devices: [phone],
      layers: [headline('Orbit is here', { x: 0.5, y: 0.5, align: 'center' })],
      tracks: { 'camera.panX': [key(0, 0), key(2, 3)], 'layers.a.opacity': [key(2, 0), key(2.5, 1)] },
    })
    for (const aspect of [1.6, ...Object.values(SHAPES).slice(1)]) {
      const box = boxOf(reshapeShot(alone, WIDE, aspect, fit), 'a', aspect)
      expect(Math.min(box.x0, box.y0, 1 - box.x1, 1 - box.y1), `in ${aspect}`).toBeGreaterThan(0)
    }
  })

  it('keeps the camera of a template whose devices are gone', () => {
    for (const { id, project } of TEMPLATES) {
      const { canvas, shots } = createProject(project)
      for (const shot of shots)
        for (const aspect of [1, 9 / 16]) {
          const { camera } = reshapeShot({ ...shot, devices: [] }, canvas.width / canvas.height, aspect, fit)
          expect(Object.values(camera).every(Number.isFinite), `${id} in ${aspect}`).toBe(true)
        }
    }
  })

  it('never loses a word of a template, and always finds the way back', () => {
    for (const template of TEMPLATES) {
      const project = createProject(template.project)
      const home = project.canvas.width / project.canvas.height
      for (const shot of project.shots) {
        for (const [name, aspect] of Object.entries(SHAPES)) {
          const next = reshapeShot(shot, home, aspect, fit)
          const label = `${template.id}, ${shot.name}, ${name}`
          expect(Object.values(next.camera).every(Number.isFinite), label).toBe(true)
          expect(reshapeShot(next, aspect, home, fit).camera, label).toEqual(shot.camera)
          for (const l of shot.layers) {
            if (l.type !== 'text' || l.rotation) continue
            const [before, after] = [boxOf(shot, l.id, home), boxOf(next, l.id, aspect)]
            // Type that touched the edge on purpose may do so again.
            const room = Math.min(0, before.x0, before.y0, 1 - before.x1, 1 - before.y1) - 0.02
            expect(Math.min(after.x0, after.y0, 1 - after.x1, 1 - after.y1), label).toBeGreaterThan(room)
          }
        }
      }
    }
  })
})

describe('another angle for another shape', () => {
  const TALL = SHAPES['9:16']
  const [down, angle] = [{ ...phone, rotation: [-72, 0, 0] }, { yaw: -34, pitch: 28, zoom: 1.22, panX: 0.03, panY: 0.02, lens: 85 }]
  const lying = (patch: object = {}) => scene({ devices: [down], camera: angle, ...patch })
  const heightOf = (shot: Shot, aspect: number) => {
    const { y0, y1 } = deviceBox(shot, aspect)
    return y1 - y0
  }
  const turnOf = ({ camera: { yaw, pitch, roll } }: Shot) => [yaw, pitch, roll]

  it('fills a tall frame with a phone that lies across a wide one', () => {
    const next = reshapeShot(lying(), 1.6, TALL, fit)
    expect(next.camera.yaw).toBeGreaterThan(-34)
    expect(next.camera.yaw).toBeLessThanOrEqual(-14)
    expect(heightOf(next, TALL)).toBeGreaterThan(0.56)
    const { x0, x1 } = deviceBox(next, TALL)
    expect([x0, 1 - x1].every((room) => room > 0.02)).toBe(true)
    expect(reshapeShot(next, TALL, 1.6, fit).camera).toEqual(lying().camera)
  })

  it('fills the still taller frame of an App Store too, with the phone and the words over it', () => {
    const STORE = 1290 / 2796
    const words = headline('Book a class', { x: 0.5, y: 0.14, size: 0.08, align: 'center', width: 0.9 })
    const next = reshapeShot(lying({ layers: [words] }), 1.6, STORE, fit)
    const [text, device] = [boxOf(next, 'a', STORE), deviceBox(next, STORE)]
    expect(text.x1 - text.x0).toBeGreaterThan(0.8)
    expect(heightOf(next, STORE)).toBeGreaterThan(0.53)
    expect(text.y1).toBeLessThan(device.y0)
    expect(device.y1).toBeLessThan(0.95)
  })

  it('does not turn for what people write', () => {
    const words = (text: string) =>
      reshapeShot(lying({ layers: [headline(text, { x: 0.5, y: 0.1, size: 0.08, align: 'center', width: 0.9 })] }), 1.6, TALL, fit)
    expect(turnOf(words('Oats'))).toEqual(turnOf(words('Never run out of oat milk again')))
  })

  it('takes the whole of a film along', () => {
    const key = (t: number, v: number) => ({ t, v, ease: 'smooth' as const })
    const film = lying({ duration: 4, tracks: { 'camera.yaw': [key(0, -40), key(4, -34)], 'camera.zoom': [key(0, 1.1), key(4, 1.22)] } })
    const next = reshapeShot(film, 1.6, TALL, fit)
    const by = next.camera.yaw - film.camera.yaw
    expect(by).toBeGreaterThan(0)
    expect(next.tracks['camera.yaw'].map((k) => k.v)).toEqual([-40 + by, -34 + by])
    expect(reshapeShot(next, TALL, 1.6, fit).tracks).toEqual(film.tracks)
  })

  it.each<[string, object]>([
    ['two devices', { devices: [down, { ...phone, id: 'e', position: [1.2, 0, 0] }] }],
    ['the back of a phone', { camera: { ...angle, pitch: -40 } }],
    ['a sky that moves over water', { background: { type: 'animated', animated: { preset: 'ripples' } } }],
    ['a set with a wall', { set: { id: 'studio' } }],
    ['a table', { set: { id: 'desk' } }],
    ['a phone that stands', { devices: [phone], camera: { ...angle, pitch: 8 } }],
    ['a close-up', { camera: { ...angle, zoom: 3 } }],
    ['words on the screen', { layers: [headline('Tap here', { x: 0.5, y: 0.5, size: 0.03, width: 0.2, align: 'center' })] }],
  ])('keeps the angle of %s', (_, patch) => {
    const shot = lying(patch)
    expect(turnOf(reshapeShot(shot, 1.6, TALL, fit))).toEqual(turnOf(shot))
  })

  it('keeps the angle in a frame of nearly the same shape', () => {
    expect(turnOf(reshapeShot(lying(), 1.6, WIDE, fit))).toEqual([-34, 28, 0])
  })

  it('never lets a horizon lean', () => {
    // From here the end of the floor is in the picture.
    const low = lying({ set: { id: 'floor' }, camera: { ...angle, pitch: 6 } })
    const [, pitch, roll] = turnOf(reshapeShot(low, 1.6, TALL, fit))
    expect([pitch, roll]).toEqual([6, 0])
  })

  it('leaves every template as it is in its own shape, and any other as easy to read', () => {
    const rows = TEMPLATES.flatMap(({ id, project }) => {
      const { canvas, shots } = createProject(project)
      const home = canvas.width / canvas.height
      return shots.map((shot) => ({ id, shot, home }))
    })
    for (const { id, shot, home } of rows) {
      expect(reshapeShot(shot, home, home * 1.0001, fit).camera, id).toEqual(shot.camera)
      for (const [name, aspect] of Object.entries(SHAPES)) {
        const next = reshapeShot(shot, home, aspect, fit)
        const [yaw, pitch, roll] = turnOf(next).map((v, i) => Math.abs(v - turnOf(shot)[i]))
        expect(yaw, `${id}, ${name}`).toBeLessThanOrEqual(20)
        expect(pitch, `${id}, ${name}`).toBeLessThanOrEqual(8)
        expect(roll, `${id}, ${name}`).toBeLessThanOrEqual(3)
      }
    }
  })
})

describe('something wide in a tall frame', () => {
  const [HOME, TALL] = [1.6, SHAPES['9:16']]
  const angle = { yaw: -34, pitch: 14, zoom: 0.8, panY: 0.1, lens: 85 }
  const title = (patch: object = {}) =>
    headline('Every shipment on one screen', { x: 0.5, y: 0.1, size: 0.08, align: 'center', width: 0.9, ...patch })
  const laptop = (patch: object = {}) => scene({ devices: [{ id: 'd', model: 'macbook-pro-16' }], camera: angle, ...patch })
  /** The screen of the laptop, without the keyboard. */
  const lidBox = (shot: Shot, aspect: number, t = 0) => {
    const [w, h] = [Math.max(1, aspect), Math.max(1, 1 / aspect)]
    const points = outlinesOf(evaluateShot(shot, t), aspect, t)[0]
    const [xs, ys] = [points.map((p) => (p[0] / w + 1) / 2), points.map((p) => (p[1] / h + 1) / 2)]
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
  }
  const widthOf = (b: Box) => b.x1 - b.x0
  const linesOf = (shot: Shot, id: string, aspect: number) => {
    const { y0, y1 } = boxOf(shot, id, aspect)
    const text = shot.layers.find((l) => l.id === id)
    return text?.type === 'text' ? Math.round((y1 - y0) / (text.size * text.leading)) : 0
  }

  it('turns a laptop to whoever reads its screen, and has it stand a little low', () => {
    const next = reshapeShot(whole(laptop()), HOME, TALL, fit)
    expect(next.camera.yaw).toBeGreaterThanOrEqual(-20)
    expect(next.camera.yaw).toBeLessThan(0)
    const { x0, x1, y0, y1 } = deviceBox(next, TALL)
    expect(x1 - x0).toBeGreaterThan(0.88)
    expect((y0 + y1) / 2).toBeGreaterThan(0.5)
    expect((y0 + y1) / 2).toBeLessThan(0.62)
    expect(widthOf(lidBox(next, TALL))).toBeGreaterThan(0.7)
  })

  it('sets the words over it as wide as the frame', () => {
    const next = reshapeShot(whole(laptop({ layers: [title()] })), HOME, TALL, fit)
    const [text, device] = [boxOf(next, 'a', TALL), deviceBox(next, TALL)]
    expect(widthOf(text)).toBeGreaterThan(0.8)
    expect(text.y0).toBeGreaterThan(0.05)
    expect(text.y1).toBeLessThan(device.y0)
    expect(device.y1).toBeLessThan(0.95)
  })

  it('lets the keyboard run out of a frame too low for all of it, but never the screen', () => {
    const next = reshapeShot(laptop({ layers: [title()] }), HOME, SHAPES['4:5'], fit)
    const [text, lid] = [boxOf(next, 'a', 0.8), lidBox(next, 0.8)]
    expect(deviceBox(next, 0.8).y1).toBeGreaterThan(1)
    expect(widthOf(lid)).toBeGreaterThan(0.8)
    expect(lid.y1).toBeLessThan(0.95)
    expect(text.y1).toBeLessThan(lid.y0)
  })

  it('leaves small print in its corner and the device off it', () => {
    const small = headline('Free for 14 days', { id: 'b', x: 0.05, y: 0.94, size: 0.03, width: 0.3 })
    const next = reshapeShot(laptop({ layers: [title(), small] }), HOME, SHAPES['4:5'], fit)
    const print = boxOf(next, 'b', 0.8)
    expect(print.x0).toBeLessThan(0.12)
    expect(print.y1).toBeGreaterThan(0.9)
    expect(meet(print, deviceBox(next, 0.8))).toBe(false)
  })

  it('keeps all of it in the picture all along a film', () => {
    const key = (t: number, v: number) => ({ t, v, ease: 'smooth' as const })
    const film = laptop({ duration: 4, layers: [title()], tracks: { 'camera.zoom': [key(0, 0.6), key(4, 0.85)] } })
    const next = reshapeShot(film, HOME, SHAPES['4:5'], fit)
    expect(next.camera.yaw).toBeGreaterThan(-34)
    for (const t of looks(film)) {
      const { x0, x1 } = lidBox(next, 0.8, t)
      expect(Math.min(x0, 1 - x1)).toBeGreaterThan(0)
    }
    expect(reshapeShot(next, SHAPES['4:5'], HOME, fit).tracks).toEqual(film.tracks)
  })

  it('keeps the angle of a set with a wall, and what is written on the screen where it is', () => {
    expect(reshapeShot(laptop({ set: { id: 'studio' } }), HOME, TALL, fit).camera.yaw).toBe(-34)
    const live = laptop({ layers: [headline('Now live', { x: 0.42, y: 0.45, size: 0.05, width: 0.2, align: 'center' })] })
    const next = reshapeShot(live, HOME, TALL, fit)
    expect(next.camera.yaw).toBe(-34)
    expect(meet(boxOf(next, 'a', TALL), lidBox(next, TALL))).toBe(true)
  })

  it('breaks a headline into more lines only where the frame is narrower', () => {
    const over = laptop({ layers: [title()] })
    expect(linesOf(over, 'a', HOME)).toBe(1)
    for (const aspect of [1270 / 760, WIDE]) expect(linesOf(reshapeShot(over, HOME, aspect, fit), 'a', aspect)).toBe(1)
    expect(linesOf(reshapeShot(over, HOME, TALL, fit), 'a', TALL)).toBeGreaterThan(1)
  })

  it('leaves words beside devices as they are in a frame of nearly the same shape', () => {
    const { canvas, shots } = createProject(TEMPLATES.find((t) => t.id === 'desk-and-pocket')!.project)
    const [[beside], home, aspect] = [shots, canvas.width / canvas.height, 1270 / 760]
    const [{ id }] = beside.layers
    expect(linesOf(beside, id, home)).toBe(2)
    const next = reshapeShot(beside, home, aspect, fit)
    expect(linesOf(next, id, aspect)).toBe(2)
    expect(widthOf(deviceBox(next, aspect))).toBeGreaterThan(0.95 * widthOf(deviceBox(beside, home)))
  })
})
