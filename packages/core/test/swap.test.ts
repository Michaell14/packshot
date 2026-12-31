import { describe, expect, it } from 'vitest'
import {
  DEVICES,
  type DeviceInstance,
  type Hardware,
  type Shot,
  type TextLayer,
  applyTemplate,
  canLie,
  coverage,
  compositionOf,
  createDevice,
  createProject,
  createShot,
  deviceInfo,
  evaluateShot,
  exchangeDevice,
  face,
  fitFor,
  groundHeight,
  isLying,
  layerArea,
  looks,
  lowest,
  projector,
  reach,
  resolveCamera,
  runCommand,
  deviceToWorld,
  shotFraming,
  screenSize,
  suitFor,
  swapDevice,
  templateById,
  touches,
  withComposition,
} from '../src'

const ASPECT = 1.6

/** The first picture everybody sees: a phone on its back, seen from above. */
const lying = (more: Partial<Shot> = {}) =>
  createShot({
    devices: [createDevice({ id: 'd', model: 'iphone-17-pro', finish: 'deep-blue', rotation: [-72, 0, 0] })],
    camera: { yaw: -34, pitch: 28, zoom: 1.22, panX: 0.03, panY: 0.02, lens: 85 },
    ...more,
  } as never)

const swap = (shot: Shot, model: string, id = 'd') => swapDevice(shot, id, { model }, ASPECT)
const first = (shot: Shot) => shot.devices[0]

describe('swapping hardware', () => {
  it.each(DEVICES.map((d) => d.id))('gives %s a sound pose in place of a phone on its back', (model) => {
    const shot = swap(lying(), model)
    expect(first(shot).model).toBe(model)
    expect(isLying(first(shot))).toBe(canLie(model))
    if (!canLie(model)) expect(shot.camera.pitch).toBe(14)
    // The middle of the device stays near the middle of the picture.
    const at = projector(shot.camera, shotFraming(shot, ASPECT))(shotFraming(shot, ASPECT).anchor)
    expect(Math.abs(at.x)).toBeLessThan(0.3)
    expect(Math.abs(at.y)).toBeLessThan(0.3)
  })

  it('keeps the finish, or takes the one that looks most like it', () => {
    expect(first(swap(lying(), 'iphone-17-pro-max')).finish).toBe('deep-blue')
    expect(first(swap(lying(), 'macbook-pro-14')).finish).toBe('space-black')
    const silver = createShot({ devices: [createDevice({ id: 'd', model: 'iphone-17-pro', finish: 'silver' })] } as never)
    expect(first(swap(silver, 'macbook-air-13')).finish).toBe('silver')
  })

  it('leaves the camera alone when the new hardware fits as it is', () => {
    const shot = createShot({ devices: [createDevice({ id: 'd', model: 'iphone-17-pro' })], camera: { yaw: 30, pitch: 10 } } as never)
    expect(swap(shot, 'pixel-10-pro').camera).toEqual(shot.camera)
    expect(swap(shot, 'macbook-pro-14').camera).toEqual(shot.camera)
  })

  it('never looks at a laptop from under the ground, nor at anything on a floor', () => {
    const height = (s: Shot, t = 0) => {
      const { anchor, radius } = shotFraming(s, ASPECT)
      return resolveCamera(evaluateShot(s, t).camera, anchor, radius, ASPECT).position[1] - groundHeight(s)
    }
    for (const set of ['none', 'cyclorama'])
      for (const pitch of [-6, -14, -30]) {
        const shot = createShot({
          devices: [createDevice({ id: 'd', model: 'iphone-17-pro' })],
          camera: { yaw: 20, pitch },
          set: { id: set },
          duration: 2,
          tracks: { 'camera.pitch': [{ t: 0, v: pitch }, { t: 2, v: pitch - 5 }] },
        } as never)
        const next = swap(shot, 'macbook-pro-14')
        expect(height(next), `${set} ${pitch}`).toBeGreaterThan(0)
        expect(height(next, 2), `${set} ${pitch}`).toBeGreaterThan(0)
        // It still looks up as far as that goes, and moves the same way.
        const [a, b] = next.tracks['camera.pitch'].map((k) => k.v as number)
        expect(a).toBeLessThan(20)
        expect(b - a).toBeCloseTo(-5)
      }
    const floating = createShot({ devices: [createDevice({ id: 'd', model: 'iphone-17-pro' })], camera: { pitch: -14 } } as never)
    expect(swap(floating, 'ipad-air-11').camera.pitch).toBe(-14)
  })

  it('stands a laptop level where a phone leaned', () => {
    const leaning = (set: string) =>
      createShot({ devices: [createDevice({ id: 'd', model: 'iphone-17-pro', rotation: [-8, 12, 3] })], set: { id: set } } as never)
    expect(swap(leaning('dunes'), 'macbook-pro-14').devices[0].rotation).toEqual([0, 12, 0])
    expect(swap(leaning('dunes'), 'pixel-10-pro').devices[0].rotation).toEqual([-8, 12, 3])
    expect(swap(leaning('none'), 'macbook-pro-14').devices[0].rotation).toEqual([-8, 12, 3])
  })

  it('leaves a close-up close', () => {
    const shot = createShot({ devices: [createDevice({ id: 'd', model: 'iphone-17-pro' })], camera: { yaw: 30, zoom: 4 } } as never)
    expect(swap(shot, 'macbook-pro-14').camera).toEqual(shot.camera)
  })

  it('stands an animated device up without losing the way it turns', () => {
    const keys = [
      { t: 0, v: 0, ease: 'smooth' as const },
      { t: 2, v: 40, ease: 'smooth' as const },
    ]
    const start = lying()
    const shot = swap(
      {
        ...start,
        devices: [{ ...first(start), rotation: [-90, 10, 5] }],
        tracks: { 'devices.d.rotation.0': keys, 'devices.d.rotation.2': keys, 'camera.pitch': [{ ...keys[0], v: 60 }, { ...keys[1], v: 80 }] },
      },
      'macbook-pro-14',
    )
    expect(first(shot).rotation).toEqual([0, 15, 0])
    expect(Object.keys(shot.tracks).sort()).toEqual(['camera.pitch', 'devices.d.rotation.1'])
    expect(shot.tracks['devices.d.rotation.1'].map((k) => k.v)).toEqual([10, 50])
    expect(shot.tracks['camera.pitch'].map((k) => k.v)).toEqual([14, 34])
  })

  it('lays a phone down where a laptop was seen from straight above', () => {
    const shot = createShot({ devices: [createDevice({ id: 'd', model: 'macbook-pro-14' })], camera: { pitch: 89.9 } } as never)
    expect(first(swap(shot, 'iphone-17-pro')).rotation[0]).toBe(-90)
  })

  it('keeps a group on the ground, apart and in view', () => {
    const phone = createDevice({ id: 'd', model: 'iphone-17-pro' })
    const pad = createDevice({ id: 'e', model: 'ipad-pro-11', position: [1.6, 0.5, 0] })
    const shot = createShot({ devices: [phone, pad], camera: { zoom: 0.5, panX: 0.9 } } as never)
    const next = swap(shot, 'macbook-pro-14')
    expect(lowest(next.devices[0])).toBeCloseTo(lowest(phone), 2)
    const edge = (d: DeviceInstance, side: number, half: number) => deviceToWorld(d, [side * half, 0, 0])[0]
    expect(edge(next.devices[0], 1, 1.563)).toBeLessThan(edge(pad, -1, 0.89))
    // What the camera looks at did not move with the size of the first device.
    const eye = (s: Shot) => projector(evaluateShot(s, 0).camera, shotFraming(s, ASPECT))([1.6, 0.5, 0])
    expect(Math.abs(eye(next).x)).toBeLessThan(1)
  })
})

describe('hardware that suits a picture', () => {
  const on = (model: string, width: number, height: number) => suitFor({ width, height }, createDevice({ model }))?.model ?? null

  it.each([
    [1179, 2556, null],
    [393, 852, null],
    [1080, 2400, 'pixel-10-pro'],
    [1440, 3120, 'galaxy-s26-ultra'],
    [1080, 1920, null],
    [1170, 6600, null],
    [2560, 1440, 'studio-display'],
    [2560, 1600, 'macbook-pro-14'],
    [1280, 800, 'macbook-pro-14'],
    [1920, 1080, 'studio-display'],
    [3440, 1440, 'studio-display'],
    [3024, 1964, 'macbook-pro-14'],
    [1440, 900, 'macbook-pro-14'],
    [1400, 1000, 'macbook-pro-14'],
    [2880, 10000, 'macbook-pro-14'],
    [1280, 2856, 'pixel-10-pro'],
    [1280, 9000, 'macbook-pro-14'],
    [2064, 2752, 'ipad-pro-13'],
    [410, 502, 'apple-watch-ultra-3'],
    [480, 480, 'pixel-watch-4'],
    [512, 512, 'slab-square'],
    [1080, 1080, 'slab-square'],
    [1080, 1350, 'card'],
  ])('shows %i x %i from a phone on %s', (width, height, model) => {
    expect(on('iphone-17-pro', width, height)).toBe(model)
  })

  it.each([
    // The same page, laid out for a phone and for a window, on screens of all kinds.
    [1042, 9000, 2.65, 'phone'],
    [1080, 9000, 1, 'laptop'],
    [1179, 16384, 3, 'phone'],
    [1179, 16384, 1, 'laptop'],
    [1668, 9000, 2, 'tablet'],
    [1440, 900, 1, 'laptop'],
    // A box cut out of a page has the size of a watch by chance.
    [410, 502, 1, 'flat'],
  ])('knows that %i x %i at %f pixels per point was made for a %s', (width, height, density, family) => {
    for (const model of ['iphone-17-pro', 'pixel-10-pro', 'macbook-pro-14', 'studio-display']) {
      const device = createDevice({ model })
      const suited = { ...device, ...suitFor({ width, height, density }, device) }
      expect(deviceInfo(suited.model).family, `from ${model}`).toBe(family)
      expect(suitFor({ width, height, density }, suited)).toBeNull()
    }
  })

  it('turns a phone or tablet that is held the wrong way', () => {
    const phone = createDevice({ model: 'iphone-17-pro' })
    expect(suitFor({ width: 2556, height: 1179 }, phone)).toEqual({ model: 'iphone-17-pro', orientation: 'landscape' })
    expect(suitFor({ width: 2360, height: 1640 }, phone)).toEqual({ model: 'ipad-air-11', orientation: 'landscape' })
  })

  it('never suggests what is no better, and settles after one step', () => {
    const sizes = [300, 480, 750, 800, 1080, 1280, 1600, 1179, 1440, 1920, 2560, 3024]
    for (const { id } of DEVICES)
      for (const width of sizes)
        for (const height of sizes) {
          const device = createDevice({ model: id })
          const better = suitFor({ width, height }, device)
          if (!better) continue
          expect(better).not.toEqual({ model: device.model, orientation: device.orientation })
          expect(suitFor({ width, height }, { ...device, ...better }), `${id} ${width} x ${height}`).toBeNull()
        }
  })

  it('shows the sides of a picture that is wider than the screen', () => {
    const screen = screenSize(createDevice({ model: 'studio-display' }))
    expect(fitFor({ width: 3440, height: 1440 }, screen)).toBe('contain')
    expect(fitFor({ width: 2560, height: 1440 }, screen)).toBe('cover')
    expect(fitFor({ width: 2560, height: 9000 }, screen)).toBe('cover')
  })
})

describe('trying one model after another', () => {
  const other = (shot: Shot, model: string) => exchangeDevice(shot, 'd', { model }, ASPECT)

  it('gives each of them the place of the first, and leads back to its picture', () => {
    const start = lying({ focus: { enabled: true, strength: 3 } as Shot['focus'] })
    const laptop = other(start, 'macbook-pro-14')
    const tablet = other(laptop, 'ipad-pro-13')
    expect(first(laptop).rotation).toEqual([0, 0, 0])
    expect(tablet).toEqual(other(start, 'ipad-pro-13'))
    expect(other(tablet, 'iphone-17-pro')).toEqual(start)
  })

  it('takes along what was changed meanwhile', () => {
    const laptop = other(lying(), 'macbook-air-13')
    const painted = { ...laptop, name: 'Painted', devices: [{ ...first(laptop), finish: 'silver' }] }
    const back = other(painted, 'iphone-17-pro')
    expect(back).toMatchObject({ name: 'Painted', camera: lying().camera })
    expect(first(back)).toMatchObject({ finish: 'silver', rotation: [-72, 0, 0] })
  })

  it('makes a small studio as large as other hardware needs it, and small again for the phone', () => {
    const start = lying({ set: { ...lying().set, id: 'studio', scale: 0.5 } })
    const laptop = other(start, 'macbook-pro-14')
    expect(laptop.set.scale).toBeCloseTo(1.2, 1)
    expect(other(start, 'studio-display').set.scale).toBeCloseTo(2.3, 1)
    expect(other(start, 'apple-watch-ultra-3').set.scale).toBe(0.5)
    const painted = { ...laptop, set: { ...laptop.set, color: '#204080' } }
    expect(other(painted, 'iphone-17-pro')).toEqual({ ...start, set: { ...start.set, color: '#204080' } })
    // What somebody made larger or smaller themselves stays, and so does any other set.
    expect(other({ ...laptop, set: { ...laptop.set, scale: 0.7 } }, 'iphone-17-pro').set.scale).toBe(0.7)
    expect(other(lying({ set: { ...start.set, scale: 1.4 } }), 'macbook-pro-14').set.scale).toBe(1.4)
    expect(other(lying({ set: { ...start.set, id: 'steps' } }), 'macbook-pro-14').set.scale).toBe(0.5)
  })

  it('starts from what is there once somebody has moved something', () => {
    const laptop = other(lying(), 'macbook-air-13')
    const turned = { ...laptop, devices: [{ ...first(laptop), rotation: [0, 30, 0] as DeviceInstance['rotation'] }] }
    expect(first(other(turned, 'iphone-17-pro')).rotation).toEqual([0, 30, 0])
    const closer = { ...laptop, camera: { ...laptop.camera, yaw: 10 } }
    expect(other(closer, 'iphone-17-pro').camera.yaw).toBe(10)
  })

  it('keeps the way each format is looked at from, there and back', () => {
    const shot = lying()
    const { camera } = compositionOf(shot, 9 / 16)
    const compositions = [
      { aspect: 9 / 16, camera: { ...camera, yaw: -14 }, layers: {}, tracks: {}, home: false, turned: true },
      { aspect: 1, camera: { zoom: 1, panX: 0, panY: 0, panZ: 0 }, layers: {}, tracks: {}, home: false, turned: false },
    ]
    const start = { ...shot, compositions }
    const laptop = other(start, 'macbook-pro-14')
    expect(laptop.compositions[0]).toMatchObject({ camera: { yaw: -14 }, turned: true })
    // It lies no more, so every format looks at it from lower down.
    expect(withComposition(laptop, laptop.compositions[0]).camera.pitch).toBe(laptop.camera.pitch)
    expect(laptop.compositions[1].camera).not.toHaveProperty('yaw')
    expect(other(laptop, 'iphone-17-pro')).toEqual(start)
  })

  it('gives back who turned the camera', () => {
    const home = { ...compositionOf(lying({ camera: { ...lying().camera, yaw: 0 } }), 2), home: true }
    const start = lying({ turned: true, compositions: [home] })
    expect(other(other(start, 'macbook-pro-14'), 'iphone-17-pro')).toEqual(start)
  })
})

describe('the place of the hardware before', () => {
  const shotOf = (id: string, index = 0) => createProject(templateById(id)!.project).shots[index]
  const put = (shot: Shot, hardware: Hardware, aspect: number) => exchangeDevice(shot, shot.devices[0].id, hardware, aspect)
  /** How far to the edge of the frame the devices reach, over the length of a film. 1 is the edge. */
  const reaches = (shot: Shot, aspect: number) =>
    Array.from({ length: 25 }, (_, i) => reach(coverage(shot, aspect, (i / 24) * shot.duration)))
  const most = (shot: Shot, aspect: number) => Math.max(...reaches(shot, aspect))

  it.each([
    ['leaf-shade', 2.05],
    ['first-snow', 1.5],
  ])('leaves a turned phone at least half as large in %s', (id, aspect) => {
    const shot = shotOf(id)
    const { model, orientation } = shot.devices[0]
    const turned = put(shot, { model, orientation: orientation === 'landscape' ? 'portrait' : 'landscape' }, aspect)
    const [was, is] = [shot, turned].map((s) => coverage(s, aspect))
    expect(is.halfWidth * is.halfHeight).toBeGreaterThan(0.45 * was.halfWidth * was.halfHeight)
    expect(reach(is)).toBeLessThan(0.95)
  })

  it('is no island in a wide picture: a laptop fills it about as high as the phone did, and beside words it does not', () => {
    const half = (id: string, aspect: number, model?: string) => {
      const shot = { ...shotOf(id), tracks: {} }
      return coverage(model ? put(shot, { model }, aspect) : shot, aspect)
    }
    for (const model of ['macbook-pro-14', 'studio-display', 'browser']) {
      const [phone, wide] = [half('one-afternoon', 16 / 9), half('one-afternoon', 16 / 9, model)]
      expect(wide.halfHeight / phone.halfHeight, model).toBeGreaterThan(0.85)
      expect(reach(wide), model).toBeLessThan(0.95)
      const [beside, worded] = [half('leaf-shade', 2.05), half('leaf-shade', 2.05, model)]
      expect(worded.halfHeight / beside.halfHeight, model).toBeLessThan(0.7)
    }
  })

  it.each([
    ['before-sunrise', 9 / 16, 1.2],
    ['before-sunrise', 1, 1.2],
    ['timer-unfolds', 1, 1.2],
    // A laptop that fills the frame without being cut off.
    ['lid-at-eight', 16 / 9, 0.95],
  ])('is within the frame all through %s, whatever comes into it', (id, aspect, reached) => {
    const shot = shotOf(id)
    expect(most(shot, aspect)).toBeGreaterThan(reached)
    for (const model of ['macbook-pro-14', 'apple-watch-ultra-3', 'tv', 'iphone-17-pro']) {
      if (deviceInfo(model).family === deviceInfo(shot.devices[0].model).family) continue
      const next = put(shot, { model }, aspect)
      // A jump between two keys may touch the edge.
      expect(most(next, aspect), model).toBeLessThan(1.1)
    }
  })

  it('is cut off as before for another phone, and close to a detail', () => {
    const film = shotOf('before-sunrise')
    expect(most(put(film, { model: 'iphone-17-pro' }, 16 / 9), 16 / 9)).toBeGreaterThan(1.5)
    for (const id of ['turn-the-dial', 'tide-glide']) expect(most(put(shotOf(id), { model: 'tv' }, 16 / 9), 16 / 9), id).toBeGreaterThan(2)
  })

  it('is on the ground all along where a phone unfolded, and leads back to that phone', () => {
    const film = shotOf('timer-unfolds')
    for (const model of ['macbook-pro-14', 'apple-watch-ultra-3', 'iphone-17-pro', 'iphone-duo']) {
      const next = put(film, { model }, 0.8)
      const heights = looks(next).map((t) => evaluateShot(next, t).devices[0].position[1])
      expect(new Set(heights), model).toEqual(new Set([next.devices[0].position[1]]))
      expect(put(next, { model: 'flip-phone' }, 0.8)).toEqual(film)
    }
  })

  it('is off the words over or under it in a close-up as well', () => {
    const { layers, camera, ...card } = shotOf('blue-link-card')
    // As the template is laid out for a story.
    const shot: Shot = {
      ...card,
      camera: { ...camera, zoom: 2.635, panX: -0.508, panY: 0.543, panZ: -0.536 },
      layers: [{ ...layers[0], x: 0.07, y: 0.228, size: 0.117, width: 0 } as TextLayer],
    }
    const covers = (s: Shot) => touches(layerArea(s.layers[0], 9 / 16), face(s, s.devices[0].id, 9 / 16)!.box)
    expect(covers(shot)).toBe(false)
    for (const model of ['iphone-17-pro', 'ipad-pro-13']) expect(covers(put(shot, { model }, 9 / 16)), model).toBe(false)

    const { canvas, shots } = applyTemplate(templateById('store-set')!, createProject({}))
    const aspect = canvas.width / canvas.height
    const next = put(shots[1], { model: 'apple-watch-ultra-3' }, aspect)
    expect(touches(layerArea(next.layers[0], aspect), face(next, next.devices[0].id, aspect)!.box)).toBe(false)
  })

  it('begins at the new hardware too where a film goes from a detail to all of a laptop', () => {
    for (const model of ['iphone-17-pro', 'apple-watch-ultra-3', 'ipad-pro-13']) {
      const next = put(shotOf('turn-the-dial'), { model }, 16 / 9)
      expect(face(next, next.devices[0].id, 16 / 9)!.share, model).toBeGreaterThan(0)
      expect(reach(coverage(next, 16 / 9, next.duration)), model).toBeLessThanOrEqual(1)
    }
  })

  it('is entered from outside of the picture by whatever comes in from there', () => {
    const next = put(shotOf('plain-words'), { model: 'macbook-pro-14' }, 1)
    const [start, end] = [0, next.duration].map((t) => coverage(next, 1, t))
    expect(start.y + start.halfHeight).toBeLessThan(-1)
    expect(reach(end)).toBeLessThan(1)
  })
})

describe('for assistants', () => {
  const project = createProject({
    assets: [{ id: 'site', kind: 'image', name: 'site.png', width: 2560, height: 1440 }],
    shots: [{ ...lying(), name: 'Shot 1' }],
  })
  const run = (name: string, input: object, from = project) => runCommand(from, name, input, {})

  it('says how other hardware stands and where the camera went', () => {
    const { project: next, summary } = run('set_device', { model: 'macbook-pro-14' })
    expect(first(next.shots[0]).rotation).toEqual([0, 0, 0])
    expect(summary).toContain('Stood it up. Moved the camera to fit: camera.pitch 28 to 14, camera.zoom')
  })

  it('names the hardware a picture was made for', () => {
    const { summary } = run('set_media', { source: 'site' })
    expect(summary).toContain('its sides are cropped. set_device model "studio-display" suits it better.')
  })

  it('stands a tipped phone up for any angle but the flat lay', () => {
    expect(first(run('set_camera', { angle: 'front' }).project.shots[0]).rotation[0]).toBe(0)
    expect(first(run('set_camera', { angle: 'top-down' }).project.shots[0]).rotation[0]).toBe(-90)
  })
})
