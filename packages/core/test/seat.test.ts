import { describe, expect, it } from 'vitest'
import {
  type Asset,
  type Looks,
  ScreenSettings,
  backdropFor,
  chosenCrop,
  createProject,
  groundFor,
  lengthOn,
  lightness,
  reseated,
  screenSize,
  seated,
  swapDevice,
  windowFor,
} from '../src'

const FULL = { x: 0, y: 0, w: 1, h: 1 }
const LOOKS: Looks = { sides: ['#ffffff'], calm: [0, 1], accent: '#5b34d6' }
const on = (model: string, width: number, height: number, looks: Looks = LOOKS, most?: number) =>
  seated({ ...looks, size: { width, height }, device: { model, orientation: 'portrait' }, most })

/** Share of the width of a picture that is off the screen, as the engine fills one that is `covered`. */
function lost(model: string, width: number, height: number): number {
  const { width: w, height: h, notch = 0 } = screenSize({ model, orientation: 'portrait' })
  const own = Math.abs((width * h) / (height * w) - 1) <= 0.02
  return Math.max(0, 1 - w / (h - (own ? 0 : notch)) / (width / height))
}

describe('a picture on a screen it was not made for', () => {
  it('keeps the sides of every common window on every laptop and display', () => {
    for (const model of ['macbook-pro-14', 'macbook-pro-16', 'macbook-air-13', 'macbook-neo', 'ultrabook-14', 'studio-display', 'browser'])
      for (const [w, h] of [[2880, 1800], [2560, 1600], [1440, 900], [1280, 800], [2560, 1440], [1920, 1080], [3024, 1964], [3440, 1440]])
        if (on(model, w, h).fit === 'cover') expect(lost(model, w, h), `${w} x ${h} on ${model}`).toBeLessThan(0.021)
        else expect(on(model, w, h).fit).toBe('extend')
    // This one fills the room below the notch to the pixel.
    expect(on('macbook-pro-14', 2880, 1800).fit).toBe('cover')
    expect(lost('macbook-pro-14', 2880, 1800)).toBeLessThan(0.001)
  })

  it('goes on from calm rows, or stands on ground of its own colour where there are none', () => {
    const trimmed = on('ipad-pro-13', 2000, 2300, { ...LOOKS, calm: [0.02, 0.98] })
    expect(trimmed).toMatchObject({ fit: 'extend', crop: { y: 0.02, h: 0.96 } })
    expect(chosenCrop({ calm: [0.02, 0.98] }, ScreenSettings.parse(trimmed))).toEqual(FULL)
    expect(on('ipad-pro-13', 2000, 2300, { sides: ['#123456'] })).toMatchObject({ fit: 'contain', background: '#123456' })
  })

  it('stands on a wide screen as a phone does on a desktop', () => {
    const mirrored = on('macbook-pro-14', 1206, 2622)
    expect(mirrored).toMatchObject({ fit: 'inset', offsetX: 0, background: groundFor('#ffffff', '#5b34d6') })
    expect(on('ipad-pro-13', 1206, 2622).fit).toBe('cover')
    // A page is made for the width it gets.
    expect(on('macbook-pro-14', 1440, 6000).fit).toBe('cover')
  })

  it('fills the open display of a foldable the way its own apps do', () => {
    // An app for a phone gets a pane on either side of the fold, one for a tablet all of it.
    expect(on('iphone-duo', 1206, 2622)).toMatchObject({ fit: 'split', offsetX: 0, background: groundFor('#ffffff') })
    expect(on('iphone-duo', 1206, 9000).fit).toBe('split')
    expect(on('iphone-duo', 2064, 2752).fit).toBe('cover')
    // The second pane would hardly show more of these than the first.
    expect(on('iphone-duo', 750, 1334).fit).toBe('cover')
    expect(on('iphone-duo', 1080, 1920).fit).toBe('cover')
    expect(on('iphone-duo', 1080, 2160).fit).toBe('split')
    expect(on('iphone-duo', 422, 514)).toMatchObject({ fit: 'inset', offsetX: 0 })
    expect(on('iphone-duo', 2880, 1800).fit).toBe('extend')
    expect(on('iphone-duo', 1200, 1200).fit).toBe('cover')
    expect(on('iphone-duo', 1440, 6000).fit).toBe('cover')
    // Nothing to spread out on where the display is narrow, or folded away.
    expect(on('flip-phone', 1206, 2622).fit).toBe('extend')
    const closed = { model: 'iphone-duo', orientation: 'portrait', pose: { lid: 108, unfold: 0 } } as const
    expect(seated({ ...LOOKS, size: { width: 1206, height: 2622 }, device: closed }).fit).toBe('cover')
  })

  it('has as much to scroll as two panes leave over', () => {
    const screen = { width: 2670, height: 1878 }
    const [page, phone] = [{ width: 1206, height: 9000 }, { width: 1206, height: 2622 }]
    expect(lengthOn(page, screen, 'split')).toBeCloseTo(9000 / ((1878 / 1335) * 1206) / 2)
    expect(lengthOn(phone, screen, 'split')).toBeLessThan(1)
    expect(lengthOn(phone, screen)).toBeGreaterThan(3)
  })

  it('shows the part where most happens when all of it would be a strip', () => {
    const { width, height, notch } = screenSize({ model: 'iphone-17-pro', orientation: 'portrait' })
    const share = width / (height - notch!) / 1.6
    const left = (detail?: string) => {
      const { fit, offsetX = 0 } = on('iphone-17-pro', 2880, 1800, { ...LOOKS, detail })
      expect(fit).toBe('cover')
      return (1 - share) / 2 - offsetX * share
    }
    expect(left()).toBeCloseTo(0, 3)
    expect(left('000009990000'.repeat(8))).toBeGreaterThan(0.3)
    expect(left('000009990000'.repeat(8))).toBeLessThan(5 / 12 + 0.001)
    expect(left('999000000000'.repeat(8))).toBeCloseTo(0, 3)
    expect(left('000000000999'.repeat(8))).toBeCloseTo(1 - share, 2)
  })
})

describe('new hardware under a picture', () => {
  const asset = { id: 'own', kind: 'image', name: 'own.png', width: 1206, height: 2622, ...LOOKS } as Asset
  const start = (screen: Partial<ScreenSettings> = {}) =>
    createProject({ assets: [asset], shots: [{ devices: [{ id: 'd', model: 'iphone-17-pro', screen: { assetId: 'own', ...screen } }] }] })
  const change = (project: ReturnType<typeof start>, model: string) =>
    reseated({ ...project, shots: project.shots.map((s) => swapDevice(s, 'd', { model }, 1.5)) }, project, 'd')

  it('has it seated for that, and as it was back on the old', () => {
    const laptop = change(start(), 'macbook-pro-14')
    expect(laptop.shots[0].devices[0].screen).toMatchObject({ fit: 'inset' })
    expect(change(laptop, 'iphone-17-pro').shots[0].devices[0].screen).toMatchObject({ fit: 'cover', offsetX: 0, crop: FULL })
  })

  it('leaves what somebody did by hand', () => {
    expect(change(start({ fit: 'width' }), 'macbook-pro-14').shots[0].devices[0].screen.fit).toBe('width')
    expect(change(start({ offsetX: 0.1 }), 'macbook-pro-14').shots[0].devices[0].screen.offsetX).toBe(0.1)
  })

  it('makes a browser window light around a light page and dark around a dark one', () => {
    expect(change(start(), 'browser').shots[0].devices[0].finish).toBe('light')
    expect(windowFor('browser', { sides: ['#101010'] })).toBe('dark')
    expect(windowFor('macbook-pro-14', { sides: ['#101010'] })).toBeUndefined()
  })
})

describe('colours that go with a picture', () => {
  it('stand out from it and keep the hue of its accent', () => {
    for (const edge of ['#ffffff', '#f4f1ea', '#0e1014', '#808080', '#5b34d6'])
      for (const accent of ['#5b34d6', '#ffe500', '#111111', undefined]) {
        expect(Math.abs(lightness(groundFor(edge, accent)) - lightness(edge)), `${edge} ${accent}`).toBeGreaterThan(0.1)
        if (accent) expect(Math.abs(lightness(backdropFor(edge, accent)) - lightness(edge))).toBeGreaterThan(0.27)
      }
    // Strong enough as it is.
    expect(backdropFor('#ffffff', '#5b34d6')).toBe('#5b34d6')
  })
})
