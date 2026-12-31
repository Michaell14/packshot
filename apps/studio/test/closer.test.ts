import {
  type Crop,
  type Layer,
  type Shot,
  TEMPLATES,
  coverage,
  createProject,
  cropOf,
  evaluateShot,
  groundEnd,
  reshapeShot,
} from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { createFit, outlinesOf } from '@/engine/layers/compose'
import { layerBounds } from '@/engine/layers/layout'
import { isCentred, readsLeftward } from '@/engine/layers/page'
import { closeColumn, sharesFrom } from '@/engine/layers/tall'

const measure = (text: string, font: string) => text.length * 0.5 * Number(/([\d.]+)px/.exec(font)?.[1])
/** Rows of a page as `Asset.detail` has them, all alike. */
const rows = (row: string) => row.repeat(8)
const [LEFT, CENTRED] = [rows('764555554443'), rows('000048840000')]
const fitWith = (detail?: string) => createFit({ measure, imageAspect: () => 1.6, detail: () => detail })
const fit = fitWith(LEFT)

const [HOME, STORY, STORE, PORTRAIT] = [1.6, 9 / 16, 1290 / 2796, 0.8]
const scene = (input: object): Shot => createProject({ shots: [input] } as never).shots[0]
const words = (text: string, patch: object = {}) =>
  ({ id: 'a', visible: true, type: 'text', text, x: 0.5, y: 0.1, size: 0.08, align: 'center', width: 0.9, ...patch }) as unknown as Layer
const laptop = (patch: object = {}, device: object = {}) =>
  scene({
    devices: [{ id: 'd', model: 'macbook-pro-14', screen: { assetId: 'page' }, ...device }],
    camera: { yaw: -34, pitch: 14, zoom: 0.8, panY: 0.1, lens: 85 },
    ...patch,
  })
const wanted = (shot: Shot, as: Crop['as'], aspect = STORY): Shot => ({ ...shot, crops: [{ aspect, as }] })

const textBox = (shot: Shot, id: string, aspect: number) => {
  const { x, y, w, h } = layerBounds(shot.layers.find((l) => l.id === id)!, aspect, measure, 1)
  return { x0: x, y0: y, x1: x + w, y1: y + h }
}
/** The outline of a part of the first device in fractions of the frame, the one with its page first. */
const partBox = (shot: Shot, aspect: number, part = 0, t = 0) => {
  const [w, h] = [Math.max(1, aspect), Math.max(1, 1 / aspect)]
  const points = outlinesOf(evaluateShot(shot, t), aspect, t)[part]
  const [xs, ys] = [points.map((p) => (p[0] / w + 1) / 2), points.map((p) => (p[1] / h + 1) / 2)]
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

/** Share of the width of the page that leaves the frame at each side. */
const pageCut = (shot: Shot, aspect: number) => {
  const { x0, x1, y0, y1 } = partBox(shot, aspect)
  return { left: Math.max(0, -x0) / (x1 - x0), right: Math.max(0, x1 - 1) / (x1 - x0), below: Math.max(0, y1 - 1) / (y1 - y0) }
}

describe('a wide device in a tall frame', () => {
  it.each([['9:16', STORY], ['a store page', STORE]])('comes so close in %s that the first two thirds of its page fill the width', (_, aspect) => {
    const next = reshapeShot(laptop(), HOME, aspect, fit)
    const [lid, cut] = [partBox(next, aspect), pageCut(next, aspect)]
    expect(cut.left).toBe(0)
    expect(cut.below).toBe(0)
    expect(cut.right).toBeGreaterThan(0.2)
    expect(cut.right).toBeLessThan(0.4)
    expect(lid.x0).toBeGreaterThan(0.02)
    expect(lid.x0).toBeLessThan(0.1)
    expect(cropOf(next, aspect)).toBe('closer')
  })

  it('stands on the lower edge with a part of its keyboard, under the words', () => {
    const next = reshapeShot(laptop({ layers: [words('Every shipment on one screen')] }), HOME, STORY, fit)
    const [text, lid, deck] = [textBox(next, 'a', STORY), partBox(next, STORY), partBox(next, STORY, 1)]
    expect(text.y0).toBeGreaterThan(0.09)
    expect(text.y1).toBeLessThan(lid.y0)
    expect(lid.y1).toBeLessThan(0.97)
    expect(deck.y1).toBeGreaterThan(1)
  })

  it('stays whole when its page is about the middle', () => {
    for (const as of [undefined, 'whole'] as const) {
      const shot = as ? wanted(laptop(), as) : laptop()
      expect(cropOf(reshapeShot(shot, HOME, STORY, fitWith(CENTRED)), STORY)).toBe('whole')
    }
    expect(cropOf(reshapeShot(laptop(), HOME, STORY, fitWith()), STORY)).toBe('closer')
  })

  it('stays whole when the frame it comes from was as narrow, and loses nothing against that', () => {
    const next = reshapeShot(laptop({ camera: { yaw: -20, pitch: 8, zoom: 0.62, lens: 85 } }), 1, STORY, fit)
    expect(cropOf(next, STORY)).toBe('whole')
    expect(cropOf(reshapeShot(laptop(), 1.4, STORY, fit), STORY)).toBe('closer')
  })

  it('stays whole when it is a phone, when it folds, when words lie on it, and under a painted sky', () => {
    const stays = (shot: Shot) => expect(cropOf(reshapeShot(shot, HOME, STORY, fit), STORY)).toBe('whole')
    stays(laptop({}, { model: 'iphone-17-pro', orientation: 'landscape' }))
    stays(laptop({}, { model: 'iphone-duo' }))
    stays(laptop({ layers: [words('Now live', { x: 0.42, y: 0.45, size: 0.05, width: 0.2 })] }))
    const sky = laptop({ set: { id: 'water' }, camera: { yaw: 10, pitch: 6, zoom: 0.7 } })
    const pos = groundEnd(sky, HOME)
    const stops = [{ color: '#000000', pos: 0 }, { color: '#ffffff', pos }, { color: '#000000', pos: 1 }]
    stays({ ...sky, background: { ...sky.background, type: 'gradient', gradient: { ...sky.background.gradient, kind: 'linear', angle: 180, stops } } })
  })

  it('leaves the frame on the left where people read from the right', () => {
    const shot = laptop({ layers: [words('כל ההזמנות במקום אחד')] })
    expect(readsLeftward(shot)).toBe(true)
    const cut = pageCut(reshapeShot(shot, HOME, STORY, fitWith(rows('344455555467'))), STORY)
    expect(cut.right).toBe(0)
    expect(cut.left).toBeGreaterThan(0.2)
  })

  it('keeps what somebody marked on the page in the picture', () => {
    const area = (x: number) => ({ motion: { areas: [{ id: 'area', deviceId: 'd', x, y: 0.2, w: 0.15, h: 0.2 }] } })
    const near = pageCut(reshapeShot(laptop(area(0.58)), HOME, STORY, fit), STORY)
    expect(near.right).toBeGreaterThan(0.1)
    expect(1 - near.right).toBeGreaterThan(0.73)
    expect(cropOf(reshapeShot(laptop(area(0.8)), HOME, STORY, fit), STORY)).toBe('whole')
  })

  it('is whole or closer as somebody chose for that format, whatever the page is about', () => {
    const lay = (as: Crop['as'], detail: string, aspect: number, chosen = aspect) =>
      cropOf(reshapeShot(wanted(laptop(), as, chosen), HOME, aspect, fitWith(detail)), aspect)
    expect(lay('whole', LEFT, STORY)).toBe('whole')
    expect(lay('closer', CENTRED, STORY)).toBe('closer')
    expect(lay('closer', CENTRED, PORTRAIT)).toBe('closer')
    // The choice is that format's alone.
    expect(lay('whole', LEFT, STORE, STORY)).toBe('closer')
  })

  it('shows all of a laptop whose keyboard left the frame at home, to whoever wants it whole', () => {
    const shot = laptop({ camera: { yaw: -26, pitch: 14, zoom: 1.15, panX: -0.72, lens: 85 }, layers: [words('See your next\n90 days', { x: 0.06, y: 0.42, align: 'left', width: 0 })] })
    expect(coverage(shot, WIDE).halfWidth + coverage(shot, WIDE).x).toBeGreaterThan(1)
    const next = reshapeShot(wanted(shot, 'whole'), WIDE, STORY, fit)
    const deck = partBox(next, STORY, 1)
    expect(Math.max(deck.x1, deck.y1)).toBeLessThan(1)
  })
})

const WIDE = 16 / 9

describe('a film of a wide device in a tall frame', () => {
  const key = (t: number, v: number) => ({ t, v, ease: 'smooth' as const })

  it('ends on all of the device after it was close to its page', () => {
    const film = laptop({ duration: 4, tracks: { 'camera.zoom': [key(0, 3.2), key(4, 0.8)] } })
    const next = reshapeShot(film, HOME, STORY, fit)
    expect(cropOf(next, STORY)).toBe('whole')
    expect(evaluateShot(next, 4).camera).toEqual(evaluateShot(reshapeShot(wanted(film, 'whole'), HOME, STORY, fit), 4).camera)
    // One that has not shown its page any larger comes closer as a picture does, and so does one that goes there in the end.
    for (const zooms of [[0.7, 0.8], [0.8, 3.2]]) {
      const other = laptop({ duration: 4, tracks: { 'camera.zoom': [key(0, zooms[0]), key(4, zooms[1])] } })
      expect(cropOf(reshapeShot(other, HOME, STORY, fit), STORY), `${zooms}`).toBe('closer')
    }
  })

  it('starts on the detail it started on, and ends closer, to whoever wants it so', () => {
    const film = laptop({ duration: 4, tracks: { 'camera.zoom': [key(0, 3.2), key(4, 0.8)] } })
    const [next, all] = (['closer', 'whole'] as const).map((as) => reshapeShot(wanted(film, as), HOME, STORY, fit))
    // The close-up keeps its spot, and about its size.
    const at = (s: Shot, t: number) => evaluateShot(s, t).camera
    expect(at(next, 0).zoom / at(all, 0).zoom).toBeGreaterThan(0.85)
    expect(at(next, 0).zoom / at(all, 0).zoom).toBeLessThan(1.1)
    for (const axis of ['panX', 'panY', 'panZ'] as const) expect(at(next, 0)[axis]).toBeCloseTo(film.camera[axis], 3)
    expect(at(next, 4).zoom).toBeGreaterThan(1.3 * at(all, 4).zoom)
    expect(partBox(next, STORY, 0, 4).x0).toBeGreaterThan(0.02)
    // The end is composed, and not a moment on the way there that shows the page larger.
    expect(partBox(next, STORY, 0, 4).x0).toBeLessThan(0.1)
  })

  it('ends with its page at the margin when that is outside for a moment on the way there', () => {
    const { canvas, shots } = createProject(TEMPLATES.find((t) => t.id === 'sorting-office')!.project)
    const next = reshapeShot(wanted(shots[0], 'closer'), canvas.width / canvas.height, STORY, fit)
    const { x0 } = partBox(next, STORY, 0, next.duration)
    expect(x0).toBeGreaterThan(0)
    expect(x0).toBeLessThan(0.1)
  })

  it('shows all of a laptop that the camera goes round so far that the corner over its title would be outside', () => {
    const round = (from: number, to: number) => laptop({ duration: 5, tracks: { 'camera.yaw': [key(0, from), key(5, to)] } })
    expect(cropOf(reshapeShot(round(-50, 10), HOME, STORY, fit), STORY)).toBe('whole')
    expect(cropOf(reshapeShot(round(-34, -20), HOME, STORY, fit), STORY)).toBe('closer')
  })

  it('ends on all of the device as wide as the frame, to whoever wants it whole', () => {
    const film = laptop({ duration: 4, tracks: { 'camera.zoom': [key(0, 3.2), key(4, 0.8)] } })
    const next = reshapeShot(wanted(film, 'whole'), HOME, STORY, fit)
    const [lid, deck] = [partBox(next, STORY, 0, 4), partBox(next, STORY, 1, 4)]
    const [x0, x1] = [Math.min(lid.x0, deck.x0), Math.max(lid.x1, deck.x1)]
    expect(x1 - x0).toBeGreaterThan(0.8)
    expect(Math.min(x0, 1 - x1)).toBeGreaterThan(0.02)
    expect(cropOf(next, STORY)).toBe('whole')
  })

  it('opens on all of the device before a planned move goes to parts of its page', () => {
    const areas = [{ id: 'area', deviceId: 'd', x: 0.1, y: 0.1, w: 0.3, h: 0.3 }]
    const film = laptop({ duration: 4, motion: { areas }, tracks: { 'focus.point.0': [key(0, 0)], 'camera.zoom': [key(0, 0.8), key(2, 2)] } })
    for (const as of ['whole', 'closer'] as const) {
      const next = reshapeShot(wanted(film, as), HOME, STORY, fit)
      expect(pageCut(next, STORY).right).toBe(0)
      expect(cropOf(next, STORY)).toBeNull()
    }
    expect(pageCut(reshapeShot(film, HOME, STORY, fit), STORY).right).toBe(0)
  })

  it('comes back home with the keys it had', () => {
    const film = laptop({ duration: 4, tracks: { 'camera.zoom': [key(0, 3.2), key(4, 0.8)] } })
    expect(reshapeShot(reshapeShot(film, HOME, STORY, fit), STORY, HOME, fit).tracks).toEqual(film.tracks)
  })
})

describe('words that share a line', () => {
  const at = (id: string, x: number, y: number, align: string, size: number) =>
    words('See your next 90', { id, x, y, align, size, width: 0 })
  const FORMATS = { STORY, STORE, PORTRAIT, square: 1, WIDE, banner: 3 }

  it.each([
    ['left', 0.06, 'x0'],
    ['right', 0.94, 'x1'],
  ] as const)('on the %s share it in every format', (align, x, side) => {
    const shot = laptop({
      camera: { yaw: align === 'left' ? -26 : 26, pitch: 14, zoom: 0.7, panX: align === 'left' ? -0.6 : 0.6, lens: 85 },
      layers: [at('name', x, 0.07, align, 0.03), at('head', x, 0.42, align, 0.07)],
    })
    for (const [name, aspect] of Object.entries(FORMATS)) {
      const next = reshapeShot(shot, WIDE, aspect, fit)
      expect(textBox(next, 'name', aspect)[side], name).toBeCloseTo(textBox(next, 'head', aspect)[side], 2)
      expect(textBox(next, 'name', aspect).y1, name).toBeLessThan(textBox(next, 'head', aspect).y0)
    }
  })
})

describe('a name in the corner over a headline', () => {
  const name = words('Marlow', { id: 'name', x: 0.06, y: 0.09, align: 'left', size: 0.035, width: 0 })
  const beside = { yaw: -26, pitch: 14, zoom: 0.9, panX: -0.6, lens: 85 }

  it.each(['macbook-pro-14', 'iphone-17-pro'])('stays clear of it in every format, with a %s', (model) => {
    for (const y of [0.3, 0.45, 0.6]) {
      const head = words('See your next\n90 days', { id: 'head', x: 0.06, y, align: 'left', size: 0.08, width: 0 })
      const shot = scene({ devices: [{ id: 'd', model }], camera: beside, layers: [name, head] })
      for (const aspect of [1, PORTRAIT, 0.75, STORY, STORE, 1200 / 630, 3]) {
        const next = reshapeShot(shot, HOME, aspect, fit)
        expect(textBox(next, 'name', aspect).y1, `${y} in ${aspect}`).toBeLessThan(textBox(next, 'head', aspect).y0)
      }
    }
  })
})

describe('what stands in a tall frame', () => {
  const inStory = (id: string, change: (s: Shot) => Shot = (s) => s) => {
    const { canvas, shots } = createProject(TEMPLATES.find((t) => t.id === id)!.project)
    return reshapeShot(change(shots[0]), canvas.width / canvas.height, STORY, fit)
  }

  it.each(['class-photo', 'desk-and-pocket', 'four-sizes'])('takes its width when it stands side by side, as in %s', (id) => {
    const next = inStory(id)
    const points = outlinesOf(next, STORY, 0).flat().map((p) => p[0])
    const [x0, x1] = [Math.min(...points), Math.max(...points)]
    expect(x1 - x0).toBeGreaterThan(1.84)
    expect(Math.max(-x0, x1)).toBeLessThan(0.98)
    // A painted sky holds the last of them.
    if (id !== 'four-sizes') expect(coverage(next, STORY).y).toBeLessThan(-0.1)
  })

  it('stands low on a stone and in the middle of the wall on a shelf, where no other angle is tried', () => {
    const { y0, y1 } = partBox(inStory('picture-shelf'), STORY)
    expect((y0 + y1) / 2).toBeGreaterThan(0.5)
    expect((y0 + y1) / 2).toBeLessThan(0.55)
    const stone = inStory('field-kit', (s) => wanted(s, 'whole'))
    expect(partBox(stone, STORY, 1).y1).toBeGreaterThan(0.7)
    expect(partBox(stone, STORY, 1).y1).toBeLessThan(0.85)
  })
})

describe('what a page can do without', () => {
  const device = laptop().devices[0]
  const picture = (detail: string, aspect = 1.54) => ({ aspect, detail })

  it('is its far side, unless its content is in the middle', () => {
    expect(isCentred(device, picture(LEFT), false)).toBe(false)
    expect(isCentred(device, picture(CENTRED), false)).toBe(true)
    // A white page with a menu on the right has nothing on the left.
    expect(isCentred(device, picture(rows('000002223469')), false)).toBe(true)
    expect(isCentred(device, picture(rows('000002223469')), true)).toBe(false)
    expect(isCentred(device, { aspect: 1.54 }, false)).toBe(false)
  })

  it('is nothing on a screen with a phone in the middle', () => {
    const inset = { ...device, screen: { ...device.screen, fit: 'inset' as const } }
    expect(isCentred(inset, { aspect: 0.46 }, false)).toBe(true)
  })
})

describe('the height of a tall frame', () => {
  const room = { full: 3.55, over: 0.7, under: 0, page: 1.8, rest: 0.9, below: 'deck' as const, lying: false, taken: 0, high: false }

  it('goes to the words, the page and a part of the keyboard, in this order', () => {
    const { over, page } = closeColumn(room)!
    expect(over).toBeGreaterThan(0.1 * room.full)
    expect(page).toBeGreaterThan(over + room.over)
    expect(page + room.page).toBeLessThan(room.full)
    expect(closeColumn({ ...room, page: 2.6 })).toBeNull()
  })

  it('lets words begin higher only where no part of the page leaves room for them', () => {
    const tight = { ...room, page: 2.1 }
    expect(closeColumn(tight)).toBeNull()
    expect(closeColumn({ ...tight, high: true })!.over).toBeLessThan(0.1 * room.full)
    const tried = sharesFrom(0, 0.7)
    expect(tried[0]).toEqual([0.64, false])
    expect(tried.findIndex(([, high]) => high)).toBe(tried.length / 2)
    expect(sharesFrom(0.72, 0.7)).toEqual([[0.7, false], [0.7, true]])
  })
})
