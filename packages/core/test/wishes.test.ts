import { describe, expect, it } from 'vitest'
import {
  type Asset,
  DEVICES,
  TEMPLATES,
  applyLook,
  applyTemplate,
  applyTemplateLook,
  createProject,
  deviceInfo,
  evaluateShot,
  exchangeDevice,
  groundEnd,
  groundHeight,
  leftOut,
  lightness,
  meetsGround,
  pictureName,
  resolveCamera,
  screenSize,
  shotFraming,
  templateById,
  wishesOf,
} from '../src'

const DASH = { id: 'dash', kind: 'image', name: 'dash.png', width: 2880, height: 1800, sides: ['#ffffff'], accent: '#5b34d6' }
const PHONE = { id: 'phone', kind: 'image', name: 'phone.png', width: 1206, height: 2622, sides: ['#ffffff'] }
const PAGE = { id: 'page', kind: 'image', name: 'page.png', width: 1440, height: 6000, sides: ['#ffffff'] }
const WATCH = { id: 'watch', kind: 'image', name: 'watch.png', width: 422, height: 514, sides: ['#000000'] }

const bring = (...assets: { id: string }[]) =>
  createProject({ assets: assets as Asset[], shots: assets.map((a) => ({ devices: [{ screen: { assetId: a.id } }] })) })
const template = (id: string) => templateById(id)!
const shotsOf = (id: string) => createProject(template(id).project).shots.length

describe('a dashboard and a phone picture together', () => {
  const both = bring(DASH, PHONE)

  it.each(['neon-canal', 'both-sides', 'class-photo', 'house-of-cards', 'five-in-a-row', 'slate-stack', 'two-lenses'])(
    'leaves the dashboard off the phones of %s, and adds no shot for it',
    (id) => {
      const to = applyTemplate(template(id), both)
      expect(to.shots).toHaveLength(shotsOf(id))
      const shown = to.shots.flatMap((s) => s.devices.flatMap((d) => [d.screen.assetId, d.screen2?.assetId])).filter(Boolean)
      expect(shown).toContain('phone')
      expect(shown).not.toContain('dash')
      expect(leftOut(both, to).map((a) => a.id)).toEqual(['dash'])
    },
  )

  it('is the other way round where everything is a laptop', () => {
    const to = applyTemplate(template('turn-the-dial'), both)
    expect(leftOut(both, to).map((a) => a.id)).toEqual(['phone'])
  })

  it('has a place for each where there is one', () => {
    const to = applyTemplate(template('desk-and-pocket'), both)
    expect(leftOut(both, to)).toEqual([])
    for (const d of to.shots[0].devices)
      expect(d.screen.assetId).toBe(deviceInfo(d.model).family === 'phone' ? 'phone' : 'dash')
  })
})

describe('every template', () => {
  it('shows something of theirs, and what is wide only whole or on a wide screen', () => {
    for (const t of TEMPLATES)
      for (const set of [[PAGE], [DASH, PHONE], [PHONE, DASH, WATCH]]) {
        const from = bring(...set)
        const to = applyTemplate(t, from)
        expect(leftOut(from, to).length, t.id).toBeLessThan(set.length)
        if (set.length === 1) continue
        for (const shot of to.shots)
          for (const d of shot.devices) {
            const { width, height } = screenSize(d)
            if (d.screen.assetId !== 'dash') continue
            expect(width, `${t.id} on ${d.model}`).toBeGreaterThan(height)
            expect(['phone', 'watch'], `${t.id} on ${d.model}`).not.toContain(deviceInfo(d.model).family)
          }
      }
  }, 20000)

  it('has nothing to wish for without pictures', () => {
    for (const t of TEMPLATES) expect(wishesOf(t, createProject({}))).toEqual({ open: [], suits: true })
  })
})

describe('what a template would still like', () => {
  it('is said in words', () => {
    expect(wishesOf(template('neon-canal'), bring(DASH))).toMatchObject({ suits: false, open: [{ picture: 'phone picture' }] })
    expect(wishesOf(template('two-lenses'), bring(DASH))).toMatchObject({ suits: false, open: [{ picture: 'phone picture' }] })
    expect(wishesOf(template('desk-and-pocket'), bring(PHONE))).toEqual({
      suits: true,
      open: [{ picture: 'wide picture', on: 'laptop' }],
    })
    expect(wishesOf(template('desk-and-pocket'), bring(PHONE, DASH)).open).toEqual([])
    expect(wishesOf(template('slate-stack'), bring(PHONE)).open).toEqual([{ picture: 'watch picture', on: 'watch' }])
  })

  it('has a name for every shape', () => {
    expect([DASH, PHONE, PAGE, WATCH].map(pictureName)).toEqual(['wide picture', 'phone picture', 'long page', 'watch picture'])
    expect(pictureName({ width: 1080, height: 1080 })).toBe('square picture')
  })
})

describe('a wide picture in a film made for a phone', () => {
  it.each(['three-cuts', 'tide-glide'])('can be read all through %s', (id) => {
    const strengths = applyTemplate(template(id), bring(DASH)).shots.flatMap((s) => [
      s.focus.enabled ? s.focus.strength : 0,
      ...(s.tracks['focus.strength'] ?? []).map((k) => k.v as number),
    ])
    expect(Math.max(...strengths)).toBeLessThanOrEqual(0.8)
  })

  it('stands in front of its accent, so that a white window is seen', () => {
    const [shot] = applyTemplate(template('sky-to-seabed'), bring(DASH)).shots
    expect(shot.background.type).toBe('color')
    expect(Math.abs(lightness(shot.background.color) - lightness('#ffffff'))).toBeGreaterThan(0.27)
    const header = { ...PAGE, sides: ['#aa96e5', ...Array(7).fill('#f7f7f6')], accent: '#5b34d6' }
    const [page] = applyTemplate(template('sky-to-seabed'), bring(header)).shots
    const colours = [page.background.color, ...(page.tracks['background.color'] ?? []).map((k) => k.v as string)]
    expect(colours).toContain('#5b34d6')
    for (const c of colours) expect(Math.abs(lightness(c) - lightness('#f7f7f6')), c).toBeGreaterThan(0.2)
    // One screen of a page has nowhere to scroll, so the camera moves instead.
    expect(Object.keys(shot.tracks).some((path) => path.startsWith('camera.'))).toBe(true)
  })
})

describe('a sky painted down to the horizon', () => {
  const stops = (assets: { id: string }[]) =>
    applyTemplate(template('before-sunrise'), bring(...assets)).shots[0].background.gradient.stops.map((s) => s.pos)
  const drawn = createProject(template('before-sunrise').project).shots[0]

  it('moves with the horizon behind a laptop', () => {
    const wide = stops([DASH])
    expect(wide).not.toEqual(drawn.background.gradient.stops.map((s) => s.pos))
    expect(wide).toEqual(wide.toSorted((a, b) => a - b))
    expect([wide[0], wide.at(-1)]).toEqual([0, 1])
  })

  it('meets the water behind any other device, and is as it was drawn behind the first one again', () => {
    const { model, orientation } = drawn.devices[0]
    const t = template('before-sunrise').poster!
    for (const { id } of DEVICES) {
      const next = exchangeDevice(drawn, drawn.devices[0].id, { model: id, orientation: 'portrait' }, 16 / 9)
      expect(meetsGround(next, 16 / 9, t), id).toBe(true)
      // The glow ends with the last stop but one. Below it the water begins.
      expect(Math.abs(next.background.gradient.stops.at(-2)!.pos - groundEnd(next, 16 / 9, t)), id).toBeLessThan(0.02)
      expect(next.camera.pitch, id).toBeLessThan(2)
      expect(exchangeDevice(next, next.devices[0].id, { model, orientation }, 16 / 9).background, id).toEqual(drawn.background)
    }
  })

  it('still has water below it when the phone is turned, and is as it was drawn when it is turned back', () => {
    const { id, model } = drawn.devices[0]
    const turned = exchangeDevice(drawn, id, { model, orientation: 'landscape' }, 16 / 9)
    for (const t of [0, 3, 7]) {
      const now = evaluateShot(turned, t)
      const { anchor, radius } = shotFraming(turned, 16 / 9)
      expect(resolveCamera(now.camera, anchor, radius, 16 / 9).position[1]).toBeGreaterThan(groundHeight(now) + 0.1)
      expect(Math.abs(turned.background.gradient.stops.at(-2)!.pos - groundEnd(turned, 16 / 9, t))).toBeLessThan(0.02)
    }
    const { camera, tracks, background } = exchangeDevice(turned, id, { model, orientation: 'portrait' }, 16 / 9)
    expect({ camera, tracks, background }).toEqual({ camera: drawn.camera, tracks: drawn.tracks, background: drawn.background })
  })

  it('comes along to a shot whose camera looks elsewhere', () => {
    const target = createProject({ shots: [{ devices: [{ model: 'iphone-17-pro' }], camera: { pitch: 2, lens: 50 } }] }).shots[0]
    const next = applyLook(drawn, target, ['backdrop', 'set'], { aspect: 16 / 9 })
    expect(next.camera).toEqual(target.camera)
    expect(meetsGround(next, 16 / 9)).toBe(true)
  })

  it('comes along to a film of another shape', () => {
    const devices = [{ model: 'iphone-17-pro' }]
    const mine = createProject({ canvas: { width: 1080, height: 1920 }, shots: [{ devices, camera: { pitch: 4 } }] })
    const [next] = applyTemplateLook(template('before-sunrise'), mine).shots
    expect(Math.abs(next.background.gradient.stops.at(-2)!.pos - groundEnd(next, 9 / 16))).toBeLessThan(0.005)
  })

  it('stays as it was drawn for a phone', () => {
    expect(stops([PHONE])).toEqual(drawn.background.gradient.stops.map((s) => s.pos))
  })
})
