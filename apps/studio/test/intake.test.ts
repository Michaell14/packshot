import {
  type Asset,
  DEVICES,
  type DeviceInstance,
  Project,
  SAMPLES,
  createDevice,
  createProject,
  runCommand,
  sampleAsset,
  screenSize,
} from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { cropOf, fitAspect, moveFrame, resizeFrame } from '@/editor/intake/crop'
import type { Findings } from '@/editor/intake/inspect'
import { type Item, land, landTogether } from '@/editor/intake/landing'

const asset = (id: string, width = 1206, height = 2622, more: Partial<Asset> = {}): Asset => ({
  id,
  kind: 'image',
  name: id,
  mime: 'image/png',
  width,
  height,
  duration: 0,
  bytes: 1,
  ...more,
})

const item = (id: string, width?: number, height?: number, findings?: Findings): Item => ({
  asset: asset(id, width, height),
  findings,
})

const media = (p: Project) => p.shots.map((s) => s.devices.map((d) => d.screen.assetId))
const models = (p: Project) => p.shots.map((s) => s.devices.map((d) => d.model))
const open = { aspect: 1.6, free: () => true }
const closed = { aspect: 1.6, free: () => false }

/** What a new visitor sees: a phone on its back with a sample on it. */
const starter = () =>
  createProject({
    assets: [{ ...asset('sample'), src: 'samples/a.webp' }],
    shots: [
      {
        devices: [{ id: 'd', model: 'iphone-17-pro', rotation: [-72, 0, 0], screen: { assetId: 'sample' } }],
        camera: { yaw: -34, pitch: 28, zoom: 1.22 },
      },
    ],
  })

const drop = (items: Item[], rules = open, project = starter(), lead?: string) =>
  land(project, project.shots[0].id, items, rules, lead)

describe('placing media', () => {
  const pair = createProject({
    shots: [
      {
        devices: [{ id: 'a' }, { id: 'b' }],
        tracks: { 'devices.b.screen.scroll': [{ t: 0, v: 1 }], 'camera.yaw': [{ t: 0, v: 5 }] },
        focus: { deviceId: 'b' },
      },
      { devices: [{ id: 'z' }] },
    ],
  })

  it('fills the devices of a shot in order', () => {
    expect(media(drop([item('1'), item('2')], open, pair).project)).toEqual([['1', '2'], [null]])
  })

  it('starts with the device that was dropped on', () => {
    expect(media(drop([item('1'), item('2')], open, pair, 'b').project)).toEqual([['2', '1'], [null]])
  })

  it('continues in copies of the shot, right after it', () => {
    const { project, shots } = drop([item('1'), item('2'), item('3')], open, pair)
    expect(media(project)).toEqual([['1', '2'], ['3', '2'], [null]])
    const [first, copy] = project.shots
    expect(shots).toEqual([first.id, copy.id])
    const moved = copy.devices[1].id
    expect(moved).not.toBe('b')
    expect(Object.keys(copy.tracks)).toEqual([`devices.${moved}.screen.scroll`, 'camera.yaw'])
    expect(copy.focus.deviceId).toBe(moved)
  })

  it('makes a device when there is none', () => {
    const empty = createProject({ shots: [{ devices: [] }] })
    const { project } = drop([item('1', 2560, 1440)], open, empty)
    expect([media(project), models(project)]).toEqual([[['1']], [['studio-display']]])
  })

  it('keeps the framing for a new version of the same picture only', () => {
    const crop = { x: 0.1, y: 0, w: 0.5, h: 1 }
    const framed = createProject({
      assets: [asset('old')],
      shots: [{ devices: [{ screen: { assetId: 'old', crop, zoom: 2 } }] }],
    })
    const screen = (next: Item) => drop([next], closed, framed).project.shots[0].devices[0].screen
    expect(screen(item('new'))).toMatchObject({ assetId: 'new', crop, zoom: 2 })
    expect(screen(item('new', 500, 500))).toMatchObject({ crop: { x: 0, y: 0, w: 1, h: 1 }, zoom: 1 })
  })

  it('gives every file the device and pose that suit it', () => {
    const { project, changed } = drop([
      item('phone'),
      item('site', 2560, 1440),
      item('pad', 2064, 2752),
      item('watch', 410, 502),
    ])
    expect(models(project)).toEqual([['iphone-17-pro'], ['studio-display'], ['ipad-pro-13'], ['apple-watch-ultra-3']])
    expect(project.shots.map((s) => s.devices[0].rotation[0])).toEqual([-72, 0, -72, 0])
    expect(changed).toHaveLength(3)
  })

  it('goes by the screen a capture was taken on, whatever its pixels look like', () => {
    const page = (density: number): Item => ({ asset: asset('page', 1080, 9000, { density }) })
    expect(models(drop([page(1)]).project)).toEqual([['macbook-pro-14']])
    expect(models(drop([page(2.75)]).project)).toEqual([['iphone-17-pro']])
    // As dense when the browser window around it is cut away.
    const framed = { ...page(1), findings: { kind: 'browser', crop: { x: 0, y: 0.1, w: 1, h: 0.9 } } as Findings }
    expect(models(drop([framed]).project)).toEqual([['macbook-pro-14']])
  })

  it('leaves devices alone that somebody chose', () => {
    const { project, changed } = drop([item('site', 2560, 1440)], closed)
    expect(models(project)).toEqual([['iphone-17-pro']])
    expect(changed).toEqual([])
  })

  it('names the devices that go on following what lands on them, exchanged or not', () => {
    const { follow, project } = drop([item('phone'), item('site', 2560, 1440)])
    expect(follow).toEqual(project.shots.flatMap((s) => s.devices))
    expect(drop([item('site', 2560, 1440)], closed).follow).toEqual([])
  })

  it('deals files out to the devices they were made for', () => {
    const desk = createProject({
      shots: [{ devices: [{ id: 'l', model: 'macbook-pro-14' }, { id: 'p', model: 'iphone-17-pro' }] }],
    })
    const { project, changed } = drop([item('phone'), item('mac', 3024, 1964)], open, desk)
    expect(media(project)).toEqual([['mac', 'phone']])
    expect(changed).toEqual([])
  })

  it('gives a shot the length of its recording', () => {
    const clip = (duration: number): Item => ({ asset: asset('clip', 1206, 2622, { kind: 'video', duration }) })
    expect(drop([clip(12.346)]).project.shots[0].duration).toBe(12.34)
    expect(drop([clip(300)]).project.shots[0].duration).toBe(60)
    const timed = starter()
    timed.shots[0].duration = 6
    expect(drop([clip(12)], open, timed).project.shots[0].duration).toBe(6)
  })

  it('cuts the browser away and chooses the device for what is left', () => {
    const crop = { x: 0, y: 0.1, w: 1, h: 0.9 }
    const out = drop([item('chrome', 2880, 1800, { kind: 'browser', crop, edge: '#ffffff' })])
    expect(models(out.project)).toEqual([['studio-display']])
    expect(out.project.shots[0].devices[0].screen.crop).toEqual(crop)
    expect(out.cropped).toEqual(['browser'])
  })

  it('shows all of a wide picture on ground of its own colour, and a logo in the middle of the screen', () => {
    const wide = drop([item('wide', 3440, 1440, { kind: 'plain', edge: '#123456' })]).project.shots[0].devices[0]
    expect(wide.screen).toMatchObject({ fit: 'contain', background: '#123456' })
    const logo = drop([item('logo', 1600, 600, { kind: 'logo', edge: '#000000', light: false })])
    expect(models(logo.project)).toEqual([['iphone-17-pro']])
    expect(logo.project.shots[0].devices[0].screen).toMatchObject({ fit: 'contain', background: '#ffffff' })
  })

  it('always leaves a project that can be opened again', () => {
    const sizes = [1, 410, 1206, 2560, 16384]
    for (const { id } of DEVICES)
      for (const width of sizes)
        for (const height of sizes) {
          const start = createProject({ shots: [{ devices: [{ model: id }] }] })
          const { project } = drop([item('x', width, height)], open, start)
          expect(Project.safeParse(project).success, `${id} ${width} x ${height}`).toBe(true)
        }
    // Hundreds of projects, on a machine that may be busy.
  }, 20_000)
})

describe('a picture that lands where a sample was', () => {
  const sample = sampleAsset(SAMPLES.find((s) => s.id === 'word-journey')!)
  const phone = createProject({
    assets: [sample],
    shots: [{ devices: [{ id: 'd', model: 'iphone-17-pro', screen: { assetId: sample.id } }] }],
  })
  const set = (project: Project, input: object) => runCommand(project, 'set_device', input).project

  it('stays when its hardware is exchanged again, whatever stood in for the sample before', () => {
    const laptop = drop([item('page', 2880, 1800)], open, phone).project
    expect(models(laptop)).toEqual([['macbook-pro-14']])
    expect(media(set(laptop, { model: 'iphone 17 pro' }))).toEqual([['page']])
    const turned = set(phone, { orientation: 'landscape' })
    const mine = drop([item('mine')], open, turned).project
    expect(mine.shots[0].devices[0].orientation).toBe('portrait')
    expect(media(set(set(mine, { orientation: 'landscape' }), { orientation: 'portrait' }))).toEqual([['mine']])
  })
})

describe('several files on a picture of ones own', () => {
  const own = () =>
    createProject({
      name: 'Launch',
      assets: [asset('mine')],
      shots: [{ name: 'mine', devices: [{ id: 'd', model: 'iphone-17-pro', screen: { assetId: 'mine' } }] }, { devices: [{}] }],
    })
  const rules = { ...open, taken: (d: DeviceInstance) => d.screen.assetId === 'mine' }

  it('leave it alone and become shots of their own, right after it', () => {
    const { project, shots, added } = drop([item('one.png'), item('two.png')], rules, own())
    expect(media(project)).toEqual([['mine'], ['one.png'], ['two.png'], [null]])
    expect(project.shots.map((s) => s.name)).toEqual(['mine', 'one', 'two', 'Shot 4'])
    expect(added).toEqual(shots)
  })

  it('go to the end when they were dropped there', () => {
    const { project } = drop([item('one.png')], { ...rules, fresh: 'last' } as typeof rules, own())
    expect(media(project)).toEqual([['mine'], [null], ['one.png']])
  })

  it('take the place of a sample, and give the project its name', () => {
    const { project, added } = drop([item('Autumn.png'), item('two.png')], rules)
    expect(media(project)).toEqual([['Autumn.png'], ['two.png']])
    expect(project.name).toBe('Autumn')
    expect(added).toHaveLength(1)
  })

  it('lets a single one replace it, and the shot takes its name', () => {
    const { project } = drop([item('new.png')], rules, own())
    expect(media(project)).toEqual([['new.png'], [null]])
    expect(project).toMatchObject({ name: 'Launch', shots: [{ name: 'new' }, { name: 'Shot 2' }] })
  })
})

describe('a website and an app', () => {
  const site = item('site', 2880, 1800)
  const app = item('app')
  const together = (project: Project, items: Item[], rules = open) => landTogether(project, project.shots[0].id, items, rules)

  it('that arrive together make one picture, whatever comes first', () => {
    for (const items of [
      [site, app],
      [app, site],
    ]) {
      const { project } = together(starter(), items)!
      expect(media(project)).toEqual([['site', 'app']])
      const [big, small] = project.shots[0].devices
      expect(small.position[2]).toBeGreaterThan(big.position[2])
    }
  })

  it('leaves the picture that is there alone when both are new', () => {
    const own = drop([item('mine')]).project
    const rules = { ...open, taken: () => true }
    expect(media(together(own, [site, app], rules)!.project)).toEqual([['mine'], ['site', 'app']])
  })

  it('stand together when the app joins a website on stage', () => {
    const laptop = drop([site]).project
    const { project, added } = together(laptop, [app], { ...open, taken: () => true } as typeof open)!
    expect(media(project)).toEqual([['site', 'app']])
    expect(added).toEqual([])
    expect(Project.safeParse(project).success).toBe(true)
  })

  it('are no pair when they are two of a kind, or one is a sample', () => {
    expect(together(starter(), [app, item('other')])).toBeNull()
    expect(together(starter(), [site])).toBeNull()
  })
})

describe('the first picture of a website', () => {
  it('is readable to its edge, although the phone before it lay in a soft light', () => {
    const lying = starter()
    lying.shots[0].focus = { ...lying.shots[0].focus, enabled: true, strength: 3 }
    expect(drop([item('site', 2880, 1800)], open, lying).project.shots[0].focus.strength).toBeLessThanOrEqual(0.8)
    expect(drop([item('app')], open, lying).project.shots[0].focus.strength).toBe(3)
  })

  it('has less blur over it than the sample it takes the place of', () => {
    const lying = createProject({
      shots: [
        {
          devices: [{ id: 'd', model: 'iphone-17-pro', rotation: [-72, 0, 0] }],
          camera: { yaw: -34, pitch: 28, zoom: 1.1 },
          focus: { enabled: true, strength: 3 },
        },
      ],
    })
    const blur = (taken: boolean) => drop([item('app')], { ...open, taken: () => taken }, lying).project.shots[0].focus.strength
    expect(blur(false)).toBeLessThan(2)
    expect(blur(true)).toBe(3)
  })
})

describe('crop frame', () => {
  const free = { width: 1000, height: 500, aspect: null }
  const locked = { ...free, aspect: 2 }
  const frame = { x: 100, y: 100, w: 400, h: 200 }

  it('moves without leaving the picture', () => {
    expect(moveFrame(frame, 9999, -9999, free)).toEqual({ x: 600, y: 0, w: 400, h: 200 })
  })

  it('keeps the far side in place', () => {
    expect(resizeFrame(frame, [-1, 0], 50, 80, free)).toEqual({ x: 150, y: 100, w: 350, h: 200 })
    expect(resizeFrame(frame, [1, 1], 9999, 9999, free)).toEqual({ x: 100, y: 100, w: 900, h: 400 })
    expect(resizeFrame(frame, [-1, -1], 9999, 9999, free)).toEqual({ x: 484, y: 284, w: 16, h: 16 })
  })

  it.each([
    [1, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 0],
    [0, -1],
  ] as const)('holds its shape when pulled by %i, %i', (x, y) => {
    for (const d of [-9999, -60, 35, 9999]) {
      const out = resizeFrame(frame, [x, y], d, d, locked)
      expect(out.w / out.h).toBeCloseTo(2)
      expect(out.x).toBeGreaterThanOrEqual(0)
      expect(out.y).toBeGreaterThanOrEqual(0)
      expect(out.x + out.w).toBeLessThanOrEqual(1000)
      expect(out.y + out.h).toBeLessThanOrEqual(500)
    }
  })

  it('fits a shape around the same centre', () => {
    expect(fitAspect(frame, 1)).toEqual({ x: 200, y: 100, w: 200, h: 200 })
  })

  it('stays inside the picture on every device, whatever its size', () => {
    const sizes = [1, 7, 333, 750, 1080, 1179, 1206, 1440, 1920, 2556, 2560, 3024, 4999, 16384]
    const held = DEVICES.flatMap(({ id }): DeviceInstance[] => [
      createDevice({ model: id }),
      createDevice({ model: id, orientation: 'landscape' }),
    ])
    for (const device of held) {
      const screen = screenSize(device)
      for (const width of sizes)
        for (const height of sizes) {
          const whole = { x: 0, y: 0, w: width, h: height }
          const crop = cropOf(fitAspect(whole, screen.width / screen.height), width, height)
          for (const v of Object.values(crop)) {
            expect(v).toBeGreaterThanOrEqual(0)
            expect(v).toBeLessThanOrEqual(1)
          }
        }
    }
  })
})
