import { describe, expect, it } from 'vitest'
import { Project, Shot as ShotSchema, cloneShot, createProject, evaluateShot, repairProject } from '../src'

const project = createProject({
  name: 'Launch',
  assets: [{ id: 'a', kind: 'image', name: 'a.png', width: 100, height: 100 }],
  shots: [
    {
      id: 'one',
      name: 'Hero',
      devices: [{ id: 'd', position: [1, 2, 3], screen: { assetId: 'a' } }],
      layers: [
        { id: 'g', type: 'glass' },
        { id: 't', type: 'text', text: 'Hi' },
      ],
      tracks: {
        'camera.yaw': [
          { t: 0, v: 1 },
          { t: 1, v: 2 },
        ],
      },
    },
    { id: 'two', name: 'Detail' },
  ],
  soundtrack: { assetId: 'a' },
})

/** The project with one thing changed, after a trip through a file. */
const broken = (change: (p: any) => void) => {
  const copy = JSON.parse(JSON.stringify(project))
  change(copy)
  return repairProject(JSON.parse(JSON.stringify(copy)))
}

describe('repairing a project', () => {
  it('leaves a sound project alone', () => {
    expect(broken(() => {})).toEqual({ project, lost: [], mended: false })
  })

  it.each<[string, (p: any) => void, (p: Project) => unknown, unknown]>([
    ['a crop a hair too large', (p) => (p.shots[0].devices[0].screen.crop.h = 1.0000001), (p) => p.shots[0].devices[0].screen.crop.h, 1],
    ['a crop that starts outside', (p) => (p.shots[0].devices[0].screen.crop.x = -0.2), (p) => p.shots[0].devices[0].screen.crop.x, 0],
    ['a negative length', (p) => (p.shots[0].duration = -1), (p) => p.shots[0].duration, 0.1],
    ['a number that got lost', (p) => (p.shots[0].camera.zoom = Number.NaN), (p) => p.shots[0].camera.zoom, 1],
    ['a side of a position', (p) => (p.shots[0].devices[0].position[1] = null), (p) => p.shots[0].devices[0].position, [0, 0, 0]],
    ['an unknown choice', (p) => (p.shots[0].devices[0].screen.fit = 'stretch'), (p) => p.shots[0].devices[0].screen.fit, 'cover'],
    ['a colour that is none', (p) => (p.shots[0].background.color = 'red'), (p) => /^#/.test(p.shots[0].background.color), true],
    ['a layer of a kind nobody knows', (p) => (p.shots[0].layers[0].type = 'hologram'), (p) => p.shots[0].layers.map((l) => l.id), ['t']],
    ['a key without a value', (p) => delete p.shots[0].tracks['camera.yaw'][0].v, (p) => p.shots[0].tracks['camera.yaw'].map((k) => k.t), [1]],
    ['a device without an id', (p) => delete p.shots[0].devices[0].id, (p) => p.shots[0].devices[0].id.length > 0, true],
    ['music without a file', (p) => delete p.soundtrack.assetId, (p) => p.soundtrack, null],
    ['a whole group', (p) => (p.shots[0].lighting = 7), (p) => p.shots[0].lighting, project.shots[0].lighting],
  ])('mends %s and keeps the rest', (_, change, read, value) => {
    const out = broken(change)!
    expect(out.lost).toEqual([])
    expect(read(out.project)).toEqual(value)
    expect(out.project.shots[1]).toEqual(project.shots[1])
    expect(out.project.shots[0].name).toBe('Hero')
  })

  it('tells what was set back, not what was brought into range', () => {
    expect(broken((p) => (p.shots[0].camera.zoom = 900))!.mended).toBe(false)
    expect(broken((p) => (p.shots[0].camera.zoom = 'x'))!.mended).toBe(true)
  })

  it('brings lengths that nothing can be calculated with to the farthest there is', () => {
    const far = broken((p) => {
      const [shot] = p.shots
      Object.assign(shot.devices[0], { position: [1e300, 2, -1e300] })
      Object.assign(shot.camera, { panX: -1e300 })
      Object.assign(shot.focus, { point: [0, 1e300, 0], distance: 1e300 })
      Object.assign(shot.layers[0], { x: 1e300 })
      shot.tracks['devices.d.position.0'] = [{ t: 0, v: 1e300, ease: [0, 1e300, 1, 1] }, { t: 1, v: 0 }]
      shot.compositions = [{ aspect: 1, camera: { panY: 1e300 }, layers: { g: { x: -1e300 } } }]
      p.assets[0].width = 1e300
      p.markers = [1e300]
    })!
    expect(far).toMatchObject({ lost: [], mended: false })
    const { assets, markers, shots: [shot] } = far.project
    expect(shot.devices[0].position).toEqual([1e6, 2, -1e6])
    expect(shot.camera.panX).toBe(-1e6)
    expect(shot.focus).toMatchObject({ point: [0, 1e6, 0], distance: 1e6 })
    expect(shot.layers[0].x).toBe(1e6)
    expect(shot.tracks['devices.d.position.0'][0]).toEqual({ t: 0, v: 1e6, ease: [0, 1e6, 1, 1] })
    expect(shot.compositions[0]).toMatchObject({ camera: { panY: 1e6 }, layers: { g: { x: -1e6 } } })
    expect([assets[0].width, ...markers]).toEqual([1e6, 1e6])
  })

  it('drops fields nobody knows', () => {
    const out = broken((p) => (p.shots[0].camera.wobble = 3))!
    expect(out.project).toEqual(project)
  })

  it('mends many things at once', () => {
    const out = broken((p) => {
      for (const s of p.shots) s.camera.zoom = 900
      p.shots[0].layers[0].type = 'x'
      p.shots[0].layers[1].size = 99
      p.shots[0].devices[0].screen.crop = { x: 2, y: -1, w: 5, h: 'no' }
    })!
    expect(out.project.shots.map((s) => s.camera.zoom)).toEqual([40, 40])
    expect(out.project.shots[0].devices[0].screen.crop).toEqual({ x: 1, y: 0, w: 1, h: 1 })
    expect(out.project.shots[0].layers).toHaveLength(1)
  })

  it('leaves out a shot that cannot be read and says which', () => {
    const out = broken((p) => p.shots.splice(1, 0, 'nonsense'))!
    expect(out.lost).toEqual(['Shot 2'])
    expect(out.project.shots.map((s) => s.name)).toEqual(['Hero', 'Detail'])
  })

  it('leaves out a shot whose devices cannot be read, unless nothing else is left', () => {
    const harm = { devices: 'x', camera: 7, id: 5 }
    const one = broken((p) => {
      Object.assign(p.shots[0], harm)
      p.assets[0].name = 7
    })!
    expect(one).toMatchObject({ lost: ['Hero'], mended: true })
    expect(one.project.shots.map((s) => s.name)).toEqual(['Detail'])
    const all = broken((p) => p.shots.forEach((s: object) => Object.assign(s, harm)))!
    expect(all).toMatchObject({ lost: [], mended: true })
    expect(all.project.shots.map((s) => s.name)).toEqual(['Hero', 'Detail'])
  })

  it('leaves out keyframes that would replace anything but a number or a colour', () => {
    const paths = (node: unknown, path: string[] = []): string[] => [
      path.join('.'),
      ...(node && typeof node === 'object' ? Object.entries(node).flatMap(([k, v]) => paths(v, [...path, k])) : []),
    ]
    const all = ['devices.d.screen2', 'nobody.knows', ...paths(project.shots[0]).filter(Boolean)]
    for (const v of [5, '#123456']) {
      const tracks = Object.fromEntries(all.map((path) => [path, [{ t: 0, v }]]))
      const compositions = [{ aspect: 1, tracks }]
      const out = broken((p) => Object.assign(p.shots[0], { tracks, compositions }))!
      expect(out.mended).toBe(true)
      const [shot] = out.project.shots
      expect(shot.compositions[0].tracks).toEqual(shot.tracks)
      expect(shot.tracks).toHaveProperty([v === 5 ? 'camera.yaw' : 'background.color'])
      for (const track of ['devices', 'devices.d.screen2', 'devices.0.position', 'layers.1.text', 'set.id'])
        expect(shot.tracks).not.toHaveProperty([track])
      const { error } = ShotSchema.safeParse(evaluateShot(shot, 1))
      expect(error?.issues.filter((i) => i.code !== 'too_small' && i.code !== 'too_big') ?? []).toEqual([])
    }
  })

  it('drops a stray number among the parts of a shot, and nothing around it', () => {
    const { devices, layers } = project.shots[0]
    const stray = broken((p) => {
      p.shots[0].devices.push(7)
      p.shots[0].layers.unshift(0)
      p.assets.push(1)
    })!
    expect(stray.project).toEqual(project)
    expect([devices.length, layers.length]).toEqual([1, 2])
    const markers = broken((p) => (p.markers = [3, 1, -1, 'x', null, 2]))!
    expect(markers.project.markers.filter((t) => t > 0)).toEqual([3, 1, 2])
  })

  it('takes no more of anything than an editor can hold', () => {
    const many = (n: number, of: object) => Array.from({ length: n }, (_, i) => ({ ...of, id: `n${i}` }))
    const out = broken((p) => {
      p.shots[0].devices = many(2000, {})
      p.shots[0].layers = many(2000, { type: 'glass' })
      p.shots.push(...many(2000, { name: 'More' }))
    })!
    expect(out).toMatchObject({ lost: [], mended: true })
    expect(out.project.shots).toHaveLength(1000)
    expect([out.project.shots[0].devices.length, out.project.shots[0].layers.length]).toEqual([100, 500])
  })

  it('refuses what is no project', () => {
    for (const json of [null, 7, 'text', [], {}, { name: 'package', version: 1 }, { shots: ['a', 'b'] }])
      expect(repairProject(json)).toBeNull()
  })

  it('always answers with something the editor can read', () => {
    const junk = [null, -1e9, 1e9, 'x', [], {}, true]
    const visit = (node: any, root: any) => {
      for (const key of Object.keys(node)) {
        const was = node[key]
        for (const value of junk) {
          node[key] = value
          const out = repairProject(JSON.parse(JSON.stringify(root)))
          if (out) expect(Project.safeParse(out.project).success).toBe(true)
          else expect(['shots', '0'], `${key} ${JSON.stringify(value)} in ${JSON.stringify(node).slice(0, 80)}`).toContain(key)
        }
        node[key] = was
        if (was && typeof was === 'object') visit(was, root)
      }
    }
    const root = JSON.parse(JSON.stringify({ ...project, shots: [cloneShot(project.shots[0])] }))
    visit(root, root)
    // Thousands of projects are read here, which takes a while on a busy machine.
  }, 60_000)
})
