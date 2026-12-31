import { describe, expect, it } from 'vitest'
import {
  TEMPLATES,
  applyTemplate,
  applyTemplateLook,
  coverage,
  createProject,
  deviceInfo,
  face,
  getPath,
  hasDevice,
  layerArea,
  ownPictures,
  ownWords,
  ownWork,
  posterOf,
  runCommand,
  sampleTexts,
  segments,
  templateById,
} from '../src'
import type { Project, ProjectInput, Shot, Template } from '../src'

const sample: Template = {
  id: 'pair',
  name: 'Pair',
  description: 'Two devices.',
  category: 'multi',
  kind: 'video',
  tags: [],
  project: {
    assets: [
      { id: 'a', kind: 'image', src: 'samples/a.webp' },
      { id: 'b', kind: 'image', src: 'samples/b.webp' },
    ],
    shots: [
      {
        devices: [
          { id: 'one', screen: { assetId: 'a' } },
          { id: 'two', screen: { assetId: 'b' } },
        ],
        focus: { enabled: true, target: 'point', deviceId: 'two' },
        tracks: { 'devices.one.position.1': [{ t: 0, v: 0 }, { t: 1, v: 1 }] },
      },
    ],
  },
}

describe('applyTemplate', () => {
  it('renews ids and keeps tracks and focus attached', () => {
    const shot = applyTemplate(sample).shots[0]
    expect(shot.devices.map((d) => d.id)).not.toContain('one')
    const [path] = Object.keys(shot.tracks)
    expect(path).toBe(`devices.${shot.devices[0].id}.position.1`)
    expect(getPath(shot, path)).toBe(0)
    expect(shot.focus.deviceId).toBe(shot.devices[1].id)
  })

  it('keeps bundled samples when there is no own media', () => {
    expect(applyTemplate(sample).assets.map((a) => a.id)).toEqual(['a', 'b'])
  })

  it('moves own media onto the screens and drops unused samples', () => {
    const current = createProject({
      name: 'Launch',
      assets: [{ id: 'mine', kind: 'image', width: 1206, height: 2622 }],
      shots: [{ devices: [{ screen: { assetId: 'mine' } }] }],
    })
    const next = applyTemplate(sample, current)
    expect(next.shots[0].devices.map((d) => d.screen.assetId)).toEqual(['mine', 'mine'])
    expect(next.assets.map((a) => a.id)).toEqual(['mine'])
    expect(next.name).toBe('Launch')
    expect(next.id).toBe(current.id)
  })

  it('never brings back a picture that was replaced', () => {
    const picture = (id: string) => ({ id, kind: 'image' as const, width: 1206, height: 2622 })
    const current = createProject({
      assets: [picture('customer-names'), picture('clean')],
      shots: [{ devices: [{ screen: { assetId: 'clean' } }] }],
    })
    const next = applyTemplate(sample, current)
    expect(next.shots[0].devices.map((d) => d.screen.assetId)).toEqual(['clean', 'clean'])
    expect(next.assets.map((a) => a.id)).toEqual(['clean'])
  })
})

/** A project with a phone for each picture, one shot each. */
const withPictures = (count: number, more: ProjectInput = {}) =>
  createProject({
    assets: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, kind: 'image' as const, width: 1206, height: 2622 })),
    shots: Array.from({ length: count }, (_, i) => ({ devices: [{ screen: { assetId: `p${i}` } }] })),
    ...more,
  })

const onScreens = ({ shots }: Project) => shots.map((s) => s.devices.map((d) => d.screen.assetId))
const single: Template = {
  ...sample,
  project: { assets: sample.project.assets, shots: [{ devices: [{ id: 'one', screen: { assetId: 'a' } }] }] },
}

describe('what people brought to a template', () => {
  it('gets as many shots as it takes', () => {
    const ten = applyTemplate(single, withPictures(10))
    expect(onScreens(ten)).toEqual(Array.from({ length: 10 }, (_, i) => [`p${i}`]))
    expect(new Set(ten.shots.map((s) => s.name)).size).toBe(10)
    expect(new Set(ten.shots.flatMap((s) => [s.id, ...s.devices.map((d) => d.id)])).size).toBe(20)
    expect(onScreens(applyTemplate(sample, withPictures(3)))).toEqual([
      ['p0', 'p1'],
      ['p2', 'p0'],
    ])
  })

  it('goes where its shape fits, and every picture goes somewhere', () => {
    const current = createProject({
      assets: [
        { id: 'wide', kind: 'image', width: 3024, height: 1964 },
        { id: 'tall', kind: 'image', width: 1206, height: 2622 },
      ],
      shots: [{ devices: [{ screen: { assetId: 'wide' } }, { screen: { assetId: 'tall' } }] }],
    })
    const pair: Template = {
      ...sample,
      project: {
        ...sample.project,
        shots: [
          {
            devices: [
              { id: 'phone', screen: { assetId: 'a' } },
              { id: 'laptop', model: 'macbook-pro-14', screen: { assetId: 'b' } },
            ],
          },
        ],
      },
    }
    expect(onScreens(applyTemplate(pair, current))).toEqual([['tall', 'wide']])
  })

  it('measures the cover screen of a foldable by itself', () => {
    const fold = templateById('timer-unfolds')!
    const current = createProject({
      assets: [
        { id: 'square', kind: 'image', width: 1200, height: 1100 },
        { id: 'tall', kind: 'image', width: 1206, height: 2622 },
      ],
      shots: [{ devices: [{ screen: { assetId: 'square' } }, { screen: { assetId: 'tall' } }] }],
    })
    const device = applyTemplate(fold, current).shots[0].devices.find((d) => d.screen2)!
    expect([device.screen.assetId, device.screen2?.assetId]).toEqual(['tall', 'square'])
  })

  it('keeps its crop and leaves the timing of the sample behind', () => {
    const film: Template = {
      ...single,
      project: {
        assets: [{ id: 'a', kind: 'video', src: 'samples/a.mp4', width: 1206, height: 2622, duration: 6 }],
        shots: [
          {
            devices: [{ id: 'one', screen: { assetId: 'a', videoStart: 4, videoSpeed: 2, zoom: 1.4, scroll: 0.5 } }],
            tracks: {
              'devices.one.screen.zoom': [{ t: 0, v: 1 }, { t: 1, v: 2 }],
              'devices.one.screen.scroll': [{ t: 0, v: 0 }, { t: 1, v: 1 }],
            },
          },
        ],
      },
    }
    const current = withPictures(1)
    current.assets[0].height = 8000
    current.shots[0].devices[0].screen.crop = { x: 0, y: 0.1, w: 1, h: 0.9 }
    const { screen, id } = applyTemplate(film, current).shots[0].devices[0]
    expect(screen).toMatchObject({ videoStart: 0, videoSpeed: 1, zoom: 1, scroll: 0.5, crop: { y: 0.1, h: 0.9 } })
    expect(Object.keys(applyTemplate(film, current).shots[0].tracks)).toHaveLength(1)
    expect(id).not.toBe('one')
  })

  it('is never shown brighter than white', () => {
    const { project } = single
    const [shot] = project.shots!
    const lit = { ...single, project: { ...project, shots: [{ ...shot, devices: [{ id: 'one', screen: { assetId: 'a', brightness: 1.5 } }] }] } }
    expect(applyTemplate(lit).shots[0].devices[0].screen.brightness).toBe(1.5)
    expect(applyTemplate(lit, withPictures(1)).shots[0].devices[0].screen.brightness).toBe(1)
  })

  it('lets a recording run on across the cuts of a film', () => {
    const current = createProject({
      assets: [{ id: 'mine', kind: 'video', width: 3024, height: 1964, duration: 20 }],
      shots: [{ devices: [{ model: 'macbook-pro-14', screen: { assetId: 'mine', videoStart: 1 } }] }],
    })
    const { shots } = applyTemplate(templateById('three-cuts')!, current)
    expect(shots).toHaveLength(3)
    for (const { shot, start } of segments(shots)) expect(shot.devices[0].screen.videoStart).toBeCloseTo(1 + start)
  })

  it('keeps music and logo, and never puts a logo or a backdrop on a device', () => {
    const current = withPictures(2, {
      assets: [
        { id: 'logo', kind: 'image', width: 400, height: 400 },
        { id: 'photo', kind: 'image', width: 1206, height: 2622 },
        { id: 'song', kind: 'audio' },
        { id: 'mine', kind: 'image', width: 1206, height: 2622 },
      ],
      shots: [
        {
          devices: [{ screen: { assetId: 'mine' } }],
          layers: [{ id: 'mark', type: 'image', assetId: 'logo', x: 0.1, y: 0.9 }],
          background: { type: 'image', image: { assetId: 'photo' } },
        },
      ],
      soundtrack: { assetId: 'song', volume: 0.4 },
    })
    const next = applyTemplate(sample, current)
    expect(onScreens(next)).toEqual([['mine', 'mine']])
    expect(next.soundtrack).toMatchObject({ assetId: 'song', volume: 0.4 })
    expect(next.shots[0].layers).toMatchObject([{ type: 'image', assetId: 'logo', x: 0.1, y: 0.9 }])
    expect(next.assets.map((a) => a.id).sort()).toEqual(['logo', 'mine', 'song'])
  })

  it('puts a logo that was only at the end at the end again', () => {
    const current = withPictures(3)
    current.assets.push({ ...current.assets[0], id: 'logo' })
    current.shots[2].layers = createProject({
      shots: [{ layers: [{ id: 'mark', type: 'image', assetId: 'logo' }] }],
    }).shots[0].layers
    expect(applyTemplate(single, current).shots.map((s) => s.layers.length)).toEqual([0, 0, 1])
  })
})

describe('only the look of a template', () => {
  it('leaves pictures, words, camera and movement of every shot', () => {
    const current = withPictures(2)
    current.shots[0].tracks = { 'camera.yaw': [{ t: 0, v: 0, ease: 'smooth' }, { t: 1, v: 9, ease: 'smooth' }] }
    const template = templateById('yellow-sheet')!
    const next = applyTemplateLook(template, current)
    expect(next.shots.map((s) => s.background.color)).toEqual(['#fae7a2', '#fae7a2'])
    expect(next.shots.map((s) => s.devices[0].finish)).toEqual(['deep-blue', 'deep-blue'])
    expect(onScreens(next)).toEqual([['p0'], ['p1']])
    expect(next.shots[0].tracks).toBe(current.shots[0].tracks)
    expect(next.canvas).toBe(current.canvas)
    expect(next.assets).toBe(current.assets)
    expect(applyTemplateLook(template, next)).toBe(next)
  })
})

describe('the hardware in a template', () => {
  const web = { id: 'web', kind: 'image' as const, name: 'site.png', width: 2560, height: 1600 }
  const app = { id: 'app', kind: 'image' as const, name: 'app.png', width: 1206, height: 2622 }
  const both = createProject({
    assets: [web, app],
    shots: [
      { devices: [{ model: 'macbook-pro-14', screen: { assetId: 'web' } }] },
      { devices: [{ model: 'iphone-17-pro', screen: { assetId: 'app' } }] },
    ],
  })
  const families = ({ shots }: Project) =>
    shots.map((s) => s.devices.map((d) => [d.screen.assetId, deviceInfo(d.model).family]))

  it('is what each picture was made for', () => {
    expect(families(applyTemplate(templateById('blue-link-card')!, both))).toEqual([[['web', 'laptop']], [['app', 'phone']]])
    const banner = applyTemplate(templateById('leaf-shade')!, { ...both, shots: [both.shots[0]] })
    expect(families(banner)).toEqual([[['web', 'laptop']]])
  })

  it('shows as much of a phone up close as the design showed of a laptop', () => {
    const { canvas, shots } = applyTemplate(templateById('blue-link-card')!, { ...both, shots: [both.shots[1]] })
    const aspect = canvas.width / canvas.height
    const { box, share } = face(shots[0], shots[0].devices[0].id, aspect)!
    expect(share).toBeGreaterThan(0.3)
    // Its upper edge is in the picture, and it stays off the headline.
    expect(box.y + box.halfHeight).toBeLessThan(1)
    expect((1 + box.x - box.halfWidth) / 2).toBeGreaterThan(layerArea(shots[0].layers[0], aspect).x1)
  })

  const dressed = (id: string, width: number, height: number, sides?: string[]) => {
    const own = { id: 'own', kind: 'image' as const, name: 'own.png', width, height, sides }
    const current = createProject({ assets: [own], shots: [{ devices: [{ screen: { assetId: 'own' } }] }] })
    const template = templateById(id)!
    const [was, is] = [createProject(template.project), applyTemplate(template, current)]
    return { was: was.shots[0], is: is.shots[0], aspect: is.canvas.width / is.canvas.height }
  }
  const models = (shot: Shot) => shot.devices.map((d) => d.model)

  it.each(TEMPLATES.filter((t) => t.project.shots!.some((s) => s.devices!.length > 1)).map((t) => t.id))(
    'stays as it is in %s, which shows several devices',
    (id) => {
      for (const [w, h] of [[1206, 2622], [2880, 1800], [1920, 1080]]) {
        const { was, is } = dressed(id, w, h)
        expect(models(is)).toEqual(models(was))
      }
    },
  )

  it('stays wide for whatever is wide, and for pages', () => {
    for (const [w, h] of [[2880, 1800], [1920, 1080], [2560, 1440], [2880, 10000]])
      for (const id of ['sorting-office', 'lid-at-eight', 'sky-to-seabed']) {
        const { was, is } = dressed(id, w, h)
        expect(models(is), `${id} ${w} x ${h}`).toEqual(models(was))
      }
  })

  it('takes the place in the picture that was made for the one before', () => {
    const area = (shot: Shot, aspect: number) => {
      const { x, y, halfWidth, halfHeight } = coverage(shot, aspect)
      const seen = (at: number, half: number) => Math.min(1, at + half) - Math.max(-1, at - half)
      return Math.sqrt(seen(x, halfWidth) * seen(y, halfHeight))
    }
    for (const id of ['store-set', 'sand-and-sky', 'leaf-shade', 'grey-cloth', 'field-kit']) {
      const { was, is, aspect } = dressed(id, ...(id === 'field-kit' ? ([1206, 2622] as const) : ([2880, 1800] as const)))
      expect(models(is), id).not.toEqual(models(was))
      expect(area(is, aspect) / area(was, aspect), id).toBeGreaterThan(0.6)
      expect(area(is, aspect) / area(was, aspect), id).toBeLessThan(1.1)
    }
  })

  it('shows a picture on ground of its own colour, and one far too wide from its left edge', () => {
    const { is } = dressed('sorting-office', 2560, 1200, ['#fefefe', '#101010'])
    expect(is.devices[0].screen).toMatchObject({ fit: 'contain', background: '#fefefe' })
    const [watch] = dressed('slate-stack', 2880, 1800).is.devices.slice(-1)
    const { width, height } = deviceInfo(watch.model).screen
    // The part that is shown starts at the edge.
    const part = width / height / 1.6
    expect((1 - part) / 2 - watch.screen.offsetX * part).toBeCloseTo(0, 3)
  })

  it('shows a page from its top where nothing moves', () => {
    const { was, is } = dressed('four-sizes', 1206, 2622)
    expect(was.devices.some((d) => d.screen.scroll > 0)).toBe(true)
    expect(is.devices.map((d) => d.screen.scroll)).toEqual(is.devices.map(() => 0))
  })

  it('has nothing left of stripes that belonged to the page of the template', () => {
    const short = dressed('sky-to-seabed', 2880, 1800, ['#f4f1ea']).is
    // White in front of white has no outline.
    expect(short.background).toMatchObject({ type: 'color', color: '#cdcac3' })
    expect(Object.keys(short.tracks).filter((p) => /^background|scroll$/.test(p))).toEqual([])
    const long = dressed('sky-to-seabed', 2880, 9000, ['#ffffff', '#ffffff', '#204060', '#101010']).is
    expect(long.tracks['background.color'].map((k) => k.v)).toContain('#204060')
    expect(Object.keys(long.tracks).some((p) => p.includes('gradient'))).toBe(false)
    expect(Object.keys(long.tracks).some((p) => p.endsWith('screen.scroll'))).toBe(true)
  })

  it('stays where it is the subject, up close', () => {
    const [shot] = applyTemplate(templateById('key-row')!, { ...both, shots: [both.shots[1]] }).shots
    expect(deviceInfo(shot.devices[0].model).family).toBe('laptop')
  })

  it('keeps clear of the words that the design kept clear of', () => {
    const template = templateById('leaf-shade')!
    const { canvas, shots } = applyTemplate(template, { ...both, shots: [both.shots[0]] })
    const aspect = canvas.width / canvas.height
    const { x, halfWidth } = coverage(shots[0], aspect)
    expect((1 + x + halfWidth) / 2).toBeLessThanOrEqual(layerArea(shots[0].layers[0], aspect).x0)
  })
})

describe('sample words', () => {
  it('are known until somebody writes their own', () => {
    const project = applyTemplate(templateById('blue-link-card')!)
    const [first, ...rest] = sampleTexts(project.shots, TEMPLATES)
    expect(first).toMatchObject({ shotId: project.shots[0].id, layer: { type: 'text' } })
    first.layer.text = 'Ours'
    expect(sampleTexts(project.shots, TEMPLATES)).toEqual(rest)
    const typed = createProject({ shots: [{ layers: [{ id: 'a', type: 'text', text: 'Hello there' }, { id: 'b', type: 'text' }] }] })
    expect(sampleTexts(typed.shots, TEMPLATES).map((x) => x.layer.id)).toEqual(['b'])
  })

  it('are listed for assistants', () => {
    const { summary, project } = runCommand(createProject(), 'apply_template', { template: 'blue-link-card' })
    expect(summary).toContain('Still sample text, to be written with update_layer: "')
    expect(summary).toContain(sampleTexts(project.shots, TEMPLATES)[0].layer.id)
  })
})

describe('ownWork', () => {
  it('knows the words and moves of templates from those of people', () => {
    for (const t of TEMPLATES) expect(ownWork(applyTemplate(t), TEMPLATES), t.id).toEqual({ words: [], moves: false })
    const current = applyTemplate(templateById('plain-words')!)
    const text = current.shots.flatMap((s) => s.layers).find((l) => l.type === 'text')!
    text.text = 'Ours'
    current.shots[0].tracks['camera.roll'] = [{ t: 0, v: 0, ease: 'smooth' }, { t: 1, v: 3, ease: 'smooth' }]
    expect(ownWork(current, TEMPLATES)).toEqual({ words: ['Ours'], moves: true })
  })
})

describe('apply_template', () => {
  it('says what stayed and what went', () => {
    const current = withPictures(2)
    current.name = 'Launch'
    current.shots[0].layers = createProject({
      shots: [{ layers: [{ id: 'words', type: 'text', text: 'Hello there' }] }],
    }).shots[0].layers
    const { summary } = runCommand(current, 'apply_template', { template: 'bottle green' })
    expect(summary).toContain('2 pictures of theirs in 2 shots.')
    expect(summary).toContain('Replaced: the text "Hello there"')
    const look = runCommand(current, 'apply_template', { template: 'bottle-green', use: 'look' })
    expect(look.summary).toContain('"Shot 1" and "Shot 2" have the look of the template "Bottle green"')
    expect(look.project.shots[0].layers).toBe(current.shots[0].layers)
  })

  it('knows the templates people saved', () => {
    const { saveTemplate } = runCommand(withPictures(1), 'save_template', { name: 'House style' })
    expect(saveTemplate).toBe('House style')
    const templates = [{ ...single, id: 'own', name: 'House style' }]
    expect(runCommand(withPictures(3), 'apply_template', { template: 'house style' }, { templates }).project.shots).toHaveLength(3)
    expect(runCommand(withPictures(1), 'list_presets', { kind: 'templates' }, { templates }).summary).toContain('own: House style')
  })
})

describe('bundled templates', () => {
  it('have unique ids', () => {
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length)
  })

  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s is valid', (_, template) => {
    const project = createProject(template.project)
    const assets = new Set(project.assets.map((a) => a.id))
    for (const shot of project.shots) {
      for (const d of shot.devices) {
        expect(hasDevice(d.model), d.model).toBe(true)
        if (d.screen.assetId) expect(assets.has(d.screen.assetId), d.screen.assetId).toBe(true)
      }
      for (const path of Object.keys(shot.tracks)) expect(getPath(shot, path), path).toBeDefined()
    }
    for (const a of project.assets) expect(a.src).toMatch(/^(samples|textures)\//)
  })
})

describe('what the gallery draws a template with', () => {
  const mine = (over: ProjectInput = {}) =>
    createProject({
      assets: [
        { id: 'home', kind: 'image', name: 'home', width: 1206, height: 2622 },
        { id: 'sample', kind: 'image', src: 'samples/tide-chart.webp' },
      ],
      shots: [{ devices: [{ screen: { assetId: 'home' } }] }],
      ...over,
    })

  it('changes with the pictures of the person and with nothing else', () => {
    const { shots, assets } = mine()
    const other = { ...mine(), shots: [{ ...shots[0], camera: { ...shots[0].camera, yaw: 40 } }] }
    expect(ownPictures(other)).toBe(ownPictures({ ...other, shots, assets }))
    expect(ownPictures(mine({ shots: [{ devices: [{ screen: { assetId: 'home', crop: { w: 0.5 } } }] }] }))).not.toBe(
      ownPictures(mine()),
    )
    expect(ownPictures(mine({ shots: [{ devices: [{ screen: { assetId: 'sample' } }] }] }))).toBe('')
  })

  it('is the moment on its poster, in the shot it falls in', () => {
    const template: Template = { ...sample, poster: 3, project: { shots: [{ duration: 2 }, { duration: 4 }] } }
    const project = applyTemplate(template)
    expect(posterOf(template, project)).toEqual({ shotId: project.shots[1].id, time: expect.closeTo(1, 5) })
  })
})

describe('words of their own in a template', () => {
  const text = (words: string, more: object = {}) => ({ id: words, type: 'text' as const, text: words, ...more })
  const written = (...shots: string[][]) => {
    const project = withPictures(Math.max(1, shots.length))
    return createProject({
      ...project,
      shots: project.shots.map((s, i) => ({ ...s, layers: (shots[i] ?? []).map((w, k) => text(w, { size: 0.1 - k * 0.02 })) })),
    })
  }
  const said = ({ shots }: Project) => shots.map((s) => s.layers.flatMap((l) => (l.type === 'text' ? [l.text] : [])))
  const take = (id: string, current: Project) => said(applyTemplate(templateById(id)!, current, { samples: TEMPLATES }))

  it('take the place of the samples, the headline first', () => {
    expect(take('bread-on-time', written(['Never out of oat milk', 'Stock that counts itself']))).toEqual([
      ['Never out of oat milk', 'Stock that counts itself'],
    ])
    expect(take('bread-on-time', written(['Never out of oat milk']))).toEqual([['Never out of oat milk', 'Rye in four minutes']])
    expect(take('bread-on-time', written([]))).toEqual([['Warm bread,\nright on time', 'Rye in four minutes']])
  })

  it('tell the headline by its size', () => {
    const current = written(['Small print', 'Headline of ours'])
    for (const l of current.shots[0].layers) if (l.type === 'text' && l.text === 'Small print') l.size = 0.03
    expect(take('blue-link-card', current)).toEqual([['Headline of ours']])
  })

  it('go on through a film, and stay with their pictures', () => {
    expect(take('store-set', written(['One', 'Two']))).toEqual([['One'], ['Two'], ['And again on\nthe slipway']])
    const three = applyTemplate(templateById('store-set')!, written(['A'], ['B'], ['C']), { samples: TEMPLATES })
    const of = (words: string) => three.shots[said(three).findIndex(([w]) => w === words)].devices[0].screen.assetId
    expect(['A', 'B', 'C'].map(of)).toEqual(['p0', 'p1', 'p2'])
    // A picture for each shot, and a headline for all of them.
    expect(take('leaf-shade', written(['Same everywhere'], []))).toEqual([['Same everywhere'], ['Same everywhere']])
    expect(take('leaf-shade', written(['A'], ['B']))).toEqual([['A'], ['B']])
  })

  it('keep to the room the samples had', () => {
    const [shot] = applyTemplate(templateById('blue-link-card')!, written(['Ours']), { samples: TEMPLATES }).shots
    expect(shot.layers[0]).toMatchObject({ text: 'Ours', fit: 'Review\ncode like\na letter' })
  })

  it('are never the words of another template', () => {
    const current = applyTemplate(templateById('leaf-shade')!, withPictures(1))
    expect(take('blue-link-card', current)).toEqual([['Review\ncode like\na letter']])
    expect(ownWords(written(['Ours'], [])!, TEMPLATES).map((w) => w.words)).toEqual([['Ours']])
  })

  it('are reported when they stay', () => {
    const { summary } = runCommand(written(['Ours', 'Second']), 'apply_template', { template: 'blue-link-card' })
    expect(summary).toContain('Their words stayed: "Ours".')
    expect(summary).toContain('Replaced: the text "Second"')
  })
})

describe('hardware somebody chose by hand', () => {
  const on = (model: string, width = 1206, height = 2622) =>
    createProject({
      assets: [{ id: 'mine', kind: 'image', width, height }],
      shots: [{ devices: [{ model, screen: { assetId: 'mine' } }] }],
    })
  const take = (id: string, current: Project) =>
    applyTemplate(templateById(id)!, current, { isPicked: () => true }).shots.map((s) => s.devices.map((d) => d.model))

  it('stays when the template has the same kind', () => {
    expect(templateById('leaf-shade')!.project.shots![0].devices![0].model).toBe('iphone-17')
    expect(take('leaf-shade', on('pixel-10-pro'))).toEqual([['pixel-10-pro']])
    expect(take('leaf-shade', on('iphone-17'))).toEqual([['iphone-17']])
    expect(applyTemplate(templateById('leaf-shade')!, on('pixel-10-pro')).shots[0].devices[0].model).toBe('iphone-17')
  })

  it('stays when a picture brings its kind into the template', () => {
    expect(take('blue-link-card', on('pixel-10-pro'))).toEqual([['pixel-10-pro']])
  })

  it('makes way for another kind, for a group and up close', () => {
    expect(take('blue-link-card', on('imac-24', 2880, 1800))[0]).not.toEqual(['imac-24'])
    const close = TEMPLATES.find((t) => t.tags.includes('macro') && /^iphone/.test(t.project.shots![0].devices![0].model!))!
    expect(take(close.id, on('pixel-10-pro'))[0]).not.toContain('pixel-10-pro')
    const group = templateById('class-photo')!
    expect(take('class-photo', on('pixel-10-pro'))[0]).toEqual(group.project.shots![0].devices!.map((d) => d.model))
  })
})
