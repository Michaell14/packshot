import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  type Project,
  SAMPLES,
  type ScreenSettings,
  type Shot,
  TEMPLATES,
  type Template,
  applyTemplate,
  createProject,
  fitSamples,
  runCommand,
  sampleAsset,
  sampleOf,
  versionFor,
} from '../src'

const sample = (id: string) => SAMPLES.find((s) => s.id === id)!
const on = (model: string, id: string, screen = {}) =>
  createProject({
    assets: [sampleAsset(sample(id))],
    shots: [{ devices: [{ id: 'd', model, screen: { assetId: id, ...screen } }] }],
  })
const shown = (project: ReturnType<typeof createProject>) => {
  const { assetId } = project.shots[0].devices[0].screen
  return project.assets.find((a) => a.id === assetId)
}

describe('bundled samples', () => {
  it('have unique ids, a file, and an original when they are a version of one', () => {
    expect(new Set(SAMPLES.map((s) => s.id)).size).toBe(SAMPLES.length)
    for (const s of SAMPLES) {
      expect(existsSync(resolve(import.meta.dirname, '../../../apps/studio/public', s.src)), s.src).toBe(true)
      if (s.of) expect(sample(s.of), s.id).toMatchObject({ kind: s.kind, name: s.name })
    }
  })

  it('come in the version closest to the screen, whichever way it is held', () => {
    const board = sample('bakery-board')
    expect(versionFor(board, { width: 1668, height: 2420 }).id).toBe('bakery-board-11')
    expect(versionFor(board, { width: 2360, height: 1640 }).id).toBe('bakery-board-11')
    expect(versionFor(sample('bakery-board-11'), { width: 2064, height: 2752 })).toBe(board)
    expect(versionFor(sample('tide-watch'), { width: 480, height: 480 }).id).toBe('tide-watch-round')
    expect(versionFor(sample('tide-chart'), { width: 480, height: 480 }).id).toBe('tide-chart')
  })

  it('follow a device to another model and back, and leave nothing behind', () => {
    const start = on('ipad-pro-13', 'bakery-board')
    const small = runCommand(start, 'set_device', { model: 'ipad air 11' }).project
    expect(small.assets.map((a) => a.id)).toEqual(['bakery-board-11'])
    expect(shown(small)?.name).toBe('Bakery board')
    expect(shown(runCommand(small, 'set_device', { model: 'ipad air 13' }).project)?.id).toBe('bakery-board')
  })

  it('stay when they fit already, were cropped, or are not ours', () => {
    const fits = on('ipad-pro-13', 'bakery-board')
    expect(fitSamples(fits)).toBe(fits)
    const cropped = on('ipad-pro-11', 'bakery-board', { crop: { x: 0, y: 0, w: 1, h: 0.5 } })
    expect(fitSamples(cropped)).toBe(cropped)
    const own = createProject({
      assets: [{ id: 'mine', kind: 'image', width: 2064, height: 2752 }],
      shots: [{ devices: [{ model: 'ipad-pro-11', screen: { assetId: 'mine' } }] }],
    })
    expect(fitSamples(own)).toBe(own)
  })

  it('give way to one for the new kind of screen, and to the first again on the way back', () => {
    const start = on('iphone-17-pro', 'tide-chart')
    const on2 = (project: typeof start, model: string) => runCommand(project, 'set_device', { model })
    const laptop = on2(start, 'macbook pro 14')
    expect(shown(laptop.project)).toMatchObject({ width: 3024, height: 1964 })
    expect(laptop.summary).toContain('shows the sample "')
    expect(shown(on2(laptop.project, 'pixel watch 4').project)?.id).toBe('tide-watch-round')
    expect(shown(on2(laptop.project, 'ipad air 11').project)?.id).toBe('bakery-board-11')
    expect(shown(on2(laptop.project, 'iphone 17 pro max').project)?.id).toBe('tide-chart')
    expect(shown(on2(on('iphone-17-pro', 'tide-scrub'), 'macbook air 13').project)?.kind).toBe('video')
  })

  it('stay on any hardware once somebody placed or animated them', () => {
    const scrolled = on('iphone-17-pro', 'tide-chart', { scroll: 0.5 })
    expect(shown(runCommand(scrolled, 'set_device', { model: 'ipad air 11' }).project)?.id).toBe('tide-chart')
    const page = on('iphone-17-pro', 'sail-freight')
    expect(shown(runCommand(page, 'set_device', { model: 'macbook air 13' }).project)?.id).toBe('sail-freight')
    const other = on('ipad-air-11', 'tide-chart')
    expect(shown(runCommand(other, 'set_device', { look: 'clay' }).project)?.id).toBe('tide-chart')
    expect(fitSamples(other)).toBe(other)
  })

  it('give way on a screen that lights up, which moves nothing on it', () => {
    const lit = on('macbook-pro-14', 'lamp-site')
    lit.shots[0].tracks['devices.d.screen.brightness'] = [{ t: 0, v: 0, ease: 'smooth' }, { t: 1, v: 1, ease: 'smooth' }]
    const phone = runCommand(lit, 'set_device', { model: 'iphone 17 pro' }).project
    expect(sampleOf(shown(phone)!)?.kind).toBe('phone')
    expect(shown(runCommand(phone, 'set_device', { model: 'macbook pro 14' }).project)?.id).toBe('lamp-site')
  })

  it('give way in a new shot with another device as they do on the one that is there', () => {
    const start = on('iphone-17-pro', 'tide-chart')
    const added = runCommand(start, 'add_shot', { model: 'macbook pro 14' })
    const { assetId, fit } = runCommand(start, 'set_device', { model: 'macbook pro 14' }).project.shots[0].devices[0].screen
    expect(added.project.shots[1].devices[0].screen).toMatchObject({ assetId, fit })
    expect(shown(added.project)?.id).toBe('tide-chart')
    expect(added.summary).toContain('shows the sample "')
  })

  it('change in one shot only, where an end card has the device of the shot before it', () => {
    const film = runCommand(on('iphone-17-pro', 'tide-chart'), 'add_shot', { endCard: {} }).project
    const laptop = runCommand(film, 'set_device', { shot: '1', model: 'macbook pro 14' }).project
    expect(laptop.shots[1]).toBe(film.shots[1])
    const back = runCommand(laptop, 'set_device', { shot: '1', model: 'iphone 17 pro' }).project
    expect(back.shots[0].devices[0].screen).toEqual(film.shots[0].devices[0].screen)
    const card = runCommand(film, 'set_device', { shot: '2', model: 'macbook pro 14' }).project
    expect(card.shots[0]).toBe(film.shots[0])
    expect(card.shots[1].devices[0].screen.assetId).toBe(laptop.shots[0].devices[0].screen.assetId)
  })

  it('change on one device only when asked to', () => {
    const board = { assetId: 'bakery-board' }
    const pair = createProject({
      assets: [sampleAsset(sample('bakery-board'))],
      shots: [{ devices: ['a', 'b'].map((id) => ({ id, model: 'ipad-pro-11', screen: board })) }],
    })
    const next = fitSamples(pair, 'b')
    expect(next.shots[0].devices.map((d) => d.screen.assetId)).toEqual(['bakery-board', 'bakery-board-11'])
    expect(next.assets).toHaveLength(2)
  })
})

describe('samples on hardware somebody tries', () => {
  const start = (fit = 'cover') => on('iphone-17-pro', 'word-journey', { fit })
  const set = (project: Project, input: object) => runCommand(project, 'set_device', input).project
  const turn = (project: Project, orientation: string) => set(project, { orientation })
  const screenOf = (project: Project) => project.shots[0].devices[0].screen
  /** Changes the first shot by hand. */
  const by = (project: Project, change: (shot: Shot) => Partial<Shot>): Project => ({
    ...project,
    shots: project.shots.map((s) => ({ ...s, ...change(s) })),
  })
  const onScreen = (project: Project, screen: Partial<ScreenSettings>) =>
    by(project, (s) => ({ devices: s.devices.map((d) => ({ ...d, screen: { ...d.screen, ...screen } })) }))

  it.each(['cover', 'extend'])('come back with it, in the fit "%s" they had', (fit) => {
    const project = start(fit)
    const turned = turn(project, 'landscape')
    expect(shown(turned)?.id).not.toBe('word-journey')
    expect(turn(turned, 'portrait')).toEqual(project)
    const last = ['pixel watch 4', 'macbook pro 14', 'tv'].reduce((p, model) => set(p, { model }), turned)
    expect(shown(last)).toMatchObject({ width: 3024 })
    const back = set(last, { model: 'iphone 17 pro', orientation: 'portrait' })
    expect(screenOf(back)).toEqual(screenOf(project))
    expect(back.assets).toEqual(project.assets)
  })

  it('do not depend on what was tried before', () => {
    const through = set(turn(start(), 'landscape'), { model: 'ipad pro 13', orientation: 'portrait' })
    expect(shown(through)?.id).toBe(shown(set(start(), { model: 'ipad pro 13' }))?.id)
  })

  it('come back after the camera, the light or the screen were changed', () => {
    const turned = turn(start(), 'landscape')
    const seen = by(turned, (s) => ({ camera: { ...s.camera, yaw: 40 }, background: { ...s.background, color: '#ff0000' } }))
    const back = turn(onScreen(seen, { brightness: 1.4 }), 'portrait')
    expect(shown(back)?.id).toBe('word-journey')
    expect(screenOf(back).brightness).toBe(1.4)
    expect(back.shots[0].camera.yaw).toBe(40)
  })

  it('give way for good to what somebody chose since', () => {
    const turned = turn(start(), 'landscape')
    const other = sampleAsset(sample('sail-freight'))
    const picked = onScreen({ ...turned, assets: [...turned.assets, other] }, { assetId: other.id })
    expect(shown(turn(picked, 'portrait'))?.id).toBe('sail-freight')
    const { assetId } = screenOf(turned)
    for (const placed of [{ fit: 'contain' as const }, { zoom: 1.3 }, { offsetX: 0.1 }])
      expect(screenOf(turn(onScreen(turned, placed), 'portrait'))).toMatchObject({ assetId, ...placed })
    const key = { t: 0, v: 0.2, ease: 'linear' as const }
    const scrolled = by(turned, () => ({ tracks: { 'devices.d.screen.scroll': [{ id: 'k', ...key }] } }) as never)
    expect(screenOf(turn(scrolled, 'portrait')).assetId).toBe(assetId)
  })

  it('never take the place of a picture people brought', () => {
    const turned = turn(start(), 'landscape')
    const own = createProject({ assets: [{ id: 'mine', kind: 'image', width: 1206, height: 2622 }] }).assets
    const mine = onScreen({ ...turned, assets: [...turned.assets, ...own] }, { assetId: 'mine' })
    expect(shown(turn(mine, 'portrait'))?.id).toBe('mine')
  })

  it('are told apart on two devices that show the same one', () => {
    const board = { assetId: 'word-journey' }
    const pair = createProject({
      assets: [sampleAsset(sample('word-journey')), sampleAsset(sample('tide-chart'))],
      shots: [
        {
          devices: [
            { id: 'a', model: 'iphone-17-pro', screen: board },
            { id: 'b', model: 'iphone-17-pro', position: [2, 0, 0], screen: { assetId: 'tide-chart' } },
          ],
        },
      ],
    })
    const screens = (p: Project) => p.shots[0].devices.map((d) => d.screen.assetId)
    const both = ['a', 'b'].reduce((p, device) => set(p, { device, orientation: 'landscape' }), pair)
    const back = ['a', 'b'].reduce((p, device) => set(p, { device, orientation: 'portrait' }), both)
    expect(new Set(screens(both)).size).toBe(1)
    expect(screens(back)).toEqual(['word-journey', 'tide-chart'])
    const first = set(set(pair, { device: 'a', orientation: 'landscape' }), { device: 'a', orientation: 'portrait' })
    expect(first.assets).toEqual(pair.assets)
  })

  it('stay as they are when the same hardware is chosen again', () => {
    const board = on('ipad-pro-11', 'bakery-board')
    const once = fitSamples(board, 'd', board)
    expect(shown(once)?.id).toBe('bakery-board-11')
    expect(fitSamples(once, 'd', once)).toBe(once)
    const turned = turn(start(), 'landscape')
    expect(fitSamples(turned, 'd', turned)).toBe(turned)
  })
})

describe('samples in templates', () => {
  it('go by their names', () => {
    for (const template of TEMPLATES)
      for (const asset of applyTemplate(template).assets)
        expect(asset.name, `${template.id}: ${asset.src}`).toBe(sampleOf(asset)?.name)
  })

  it('keep a name the template gave them', () => {
    const [{ project, ...rest }] = TEMPLATES
    const template = { ...rest, project: { ...project, assets: project.assets!.map((a) => ({ ...a, name: 'Ours' })) } }
    expect(applyTemplate(template).assets[0].name).toBe('Ours')
  })

  it('come in the version for the hardware', () => {
    const template: Template = {
      ...TEMPLATES[0],
      project: {
        assets: [{ id: 'board', kind: 'image', src: 'samples/bakery-board.webp', width: 2064, height: 2752 }],
        shots: [{ devices: [{ model: 'ipad-air-11', screen: { assetId: 'board' } }] }],
      },
    }
    expect(shown(applyTemplate(template))).toMatchObject({ src: 'samples/bakery-board-11.webp', height: 2400 })
  })
})
