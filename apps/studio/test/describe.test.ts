import { type Project, Shot, changeSong, changeTransition, createProject, setLayerSpan, shareTransition } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('document', { documentElement: { addEventListener: () => {} } })

const { useEditor } = await import('@/store/store')
const { describeAction, describeStep } = await import('@/editor/describe')
const { fieldName } = await import('@/editor/timeline/names')
const { deleteDevice, deleteLayer, duplicateDevice, moveLayer, showOnScreen } = await import('@/editor/subject/edit')
const { addShot, deleteShot, moveShot } = await import('@/editor/shots/actions')

const s = () => useEditor.getState()
const words = { id: 'words', type: 'text', text: 'Meet Orbit', y: 0.06, color: '#111111' } as const

/** What is said about the last step. */
const said = () => describeStep(s().past.at(-1)!.project as Project, s().project)

beforeEach(() =>
  s().replace(
    createProject({
      shots: [{ id: 'one', background: { type: 'color', color: '#ffffff' }, devices: [{ id: 'phone', model: 'iphone-17-pro' }], layers: [words] }],
    }),
    { history: false },
  ),
)

describe('what an undo says', () => {
  it('names the setting', () => {
    s().setValue('camera.yaw', 20)
    expect(said()).toBe('camera turn')
    s().setValue('devices.phone.position.1', 1)
    expect(said()).toBe('iPhone position')
    s().setValue('layers.words.size', 0.2)
    expect(said()).toBe('Meet Orbit size')
  })

  it('leaves out the words that turned white with the backdrop', () => {
    s().setValue('background.color', '#5b3df5')
    expect(s().project.shots[0].layers[0]).toMatchObject({ color: '#ffffff' })
    expect(said()).toBe('backdrop colour')
  })

  it('names the parts when several settings changed', () => {
    s().setValues({ 'camera.yaw': 20, 'camera.pitch': 4 })
    expect(said()).toBe('camera')
    s().setValues({ 'camera.yaw': 0, 'lighting.brightness': 2 })
    expect(said()).toBe('camera and light')
  })

  it('says what belongs to the shot as a whole', () => {
    s().shot((shot) => void (shot.duration = 9))
    expect(said()).toBe('length of the shot')
    s().shot((shot) => void shot.motion.areas.push({ id: 'a', deviceId: 'phone', x: 0, y: 0, w: 0.5, h: 0.5, hold: 1, at: null }))
    expect(said()).toBe('focus area added')
    s().shot((shot) => void (shot.motion.areas[0].w = 0.4))
    expect(said()).toBe('focus areas')
    s().setValue('background.gradient.stops.0.pos', 0.3)
    expect(said()).toBe('backdrop colours')
  })

  it('knows what came, went and moved', () => {
    s().shot((shot) => void shot.devices.push({ ...shot.devices[0], id: 'two' }))
    expect(said()).toBe('device added')
    s().shot((shot) => void shot.devices.reverse())
    expect(said()).toBe('order of the devices')
    s().shot((shot) => void shot.layers.pop())
    expect(said()).toBe('layer removed')
    s().toggleKey('camera.yaw')
    expect(said()).toBe('keyframes')
    s().commit((p) => void (p.canvas.width = 800))
    expect(said()).toBe('size of the picture')
    const area = { deviceId: 'phone', x: 0, y: 0, w: 0.5, h: 0.5, hold: 1, at: null }
    s().shot((shot) => void shot.motion.areas.push({ id: 'a', ...area }, { id: 'b', ...area }))
    s().shot((shot) => void Object.assign(shot, { motion: { ...shot.motion, areas: [] }, tracks: {} }))
    expect(said()).toBe('animation removed')
    s().commit((p) => {
      p.canvas.width = 900
      p.shots = [{ ...p.shots[0], id: 'other' }]
    })
    expect(said()).toBe('whole scene')
  })
})

describe('what an undo says about several shots', () => {
  beforeEach(() => s().replace(createProject({ shots: [3, 2, 4].map((duration, i) => ({ id: `${i}`, duration })) }), { history: false }))
  const each = (change: (shot: Shot, i: number) => void) => s().commit((p) => p.shots.forEach(change as never))

  it('counts the cuts that got another transition', () => {
    s().commit((p) => void Object.assign(p, shareTransition(changeTransition(s().project, '0', { type: 'fade' }), '0')))
    expect(said()).toBe('transition at 2 cuts')
  })

  it('knows cuts that moved from shots that got longer', () => {
    each((shot, i) => void (shot.duration += [1, -1, 0][i]))
    expect(said()).toBe('place of the cut')
    each((shot, i) => void (shot.duration += [-1, 0.5, 0.5][i]))
    expect(said()).toBe('place of the cuts')
    each((shot) => void (shot.duration += 1))
    expect(said()).toBe('length of 3 shots')
  })

  it('says what they have in common', () => {
    each((shot) => void (shot.camera.yaw += 5))
    expect(said()).toBe('camera turn in 3 shots')
    each((shot) => {
      shot.lighting.brightness += 5
      shot.background.color = '#123456'
      shot.set.id = 'floor'
    })
    expect(said()).toBe('look of 3 shots')
    each((shot, i) => void (i ? (shot.camera.yaw += 5) : (shot.focus.strength += 1)))
    expect(said()).toBe('several settings in 3 shots')
    s().commit((p) => {
      p.soundtrack = changeSong(null, 'song')
      p.shots[0].duration += 0.2
      p.shots[1].duration -= 0.2
    })
    expect(said()).toBe('music and place of the cut')
  })
})

describe('the words for settings', () => {
  const step = (path: string, value: unknown) => {
    s().setValue(path, value)
    return said()
  }

  it('are those of the panels, not those of the file', () => {
    expect(step('lighting.gobo.pattern', 'blinds')).toBe('pattern in the light')
    expect(step('lighting.key.enabled', false)).toBe('key light off')
    expect(step('effects.bloom.enabled', !s().project.shots[0].effects.bloom.enabled)).toMatch(/^bloom (on|off)$/)
    expect(step('focus.enabled', true)).toBe('focus on')
    s().setValues({ 'focus.target': 'distance', 'focus.distance': 3 })
    expect(said()).toBe('focus distance')
    expect(step('set.id', 'studio')).toBe('set')
    expect(step('devices.phone.visible', false)).toBe('iPhone hidden')
    expect(step('devices.phone.screen.assetId', 'tide')).toBe('picture on the iPhone')
    expect(step('devices.phone.model', 'pixel-10-pro')).toBe('model of the Pixel 10 Pro')
  })

  it('put a choice for a format before what it moves', () => {
    s().shot((shot) => {
      shot.crops.push({ aspect: 0.5625, as: 'whole' })
      shot.camera.zoom = 0.4
      shot.layers[0].y = 0.3
    })
    expect(said()).toBe('how close the device is')
  })

  it('leave out what the project notes for itself', () => {
    s().shot((shot) => {
      shot.compositions.push({ aspect: 1, camera: {}, layers: {}, tracks: {} })
      shot.camera.yaw = 12
    })
    expect(said()).toBe('camera turn')
  })

  it('exist for everything a shot is made of', () => {
    const apart = /^(id|name|duration|elapsed|fitted|turned|tracks|compositions|crops|motion|transition)(\.|$)/
    const paths = fieldsOf(Shot).filter((p) => !apart.test(p) && !/\.(id|type)$/.test(p.replace(/^(set|background)\./, '')))
    expect(paths.length).toBeGreaterThan(120)
    expect(paths.filter((p) => !fieldName(p))).toEqual([])
  })
})

/** Dotted paths of every field a schema has, with `0` for each member of a list. */
function fieldsOf(schema: unknown, path = ''): string[] {
  type Def = Record<'innerType' | 'element' | 'out', unknown> & { type: string; shape: Record<string, unknown>; options: unknown[] }
  const { def } = (schema as { _zod: { def: Def } })._zod
  const inside = def.innerType ?? (def.type === 'pipe' ? def.out : undefined)
  if (inside) return fieldsOf(inside, path)
  const at = (key: string) => (path ? `${path}.${key}` : key)
  if (def.type === 'object') return Object.entries(def.shape).flatMap(([key, field]) => fieldsOf(field, at(key)))
  if (def.type === 'union' && path.startsWith('layers')) return [...new Set(def.options.flatMap((o) => fieldsOf(o, path)))]
  if (def.type === 'array' && /^(devices|layers|background\.gradient\.stops)$/.test(path)) return fieldsOf(def.element, at('0'))
  return [path]
}

describe('what a change says', () => {
  /** What is said after doing something, and nothing where nothing came, went or moved. */
  const after = (change: () => void) => {
    const { project, shotId, selection } = s()
    change()
    return describeAction(project, s().project, { shotId, layerId: selection.layerId })
  }

  it('names what came and went', () => {
    expect(after(() => duplicateDevice(s().project.shots[0].devices[0]))).toBe('iPhone 17 Pro duplicated, 2 devices')
    expect(after(() => deleteDevice('phone'))).toBe('iPhone 17 Pro deleted, 1 device')
    expect(after(() => s().setValue('layers.words.visible', false))).toBe('Meet Orbit hidden')
    expect(after(() => s().setValue('layers.words.visible', true))).toBe('Meet Orbit shown')
    expect(after(() => deleteLayer('words'))).toBe('Meet Orbit deleted')
    expect(after(() => addShot())).toBe('Shot 2 added')
    expect(after(() => deleteShot())).toBe('Shot 2 deleted')
  })

  it('tells of the music, and leaves its settings to their fields', () => {
    const play = (assetId: string) => s().commit((p) => void (p.soundtrack = changeSong(p.soundtrack, assetId)))
    expect(after(() => play('one'))).toBe('Music added')
    expect(said()).toBe('music')
    expect(after(() => play('two'))).toBe('Music changed')
    expect(after(() => s().commit((p) => void (p.soundtrack!.volume = 0.5)))).toBe(null)
    expect(after(() => s().commit((p) => void (p.soundtrack = null)))).toBe('Music removed')
  })

  it('says where something is now, by the name it had', () => {
    addShot()
    addShot()
    expect(after(() => moveShot(s().shotId, 0))).toBe('Shot 3 is now first')
  })

  it('counts layers from the top, as the panel lists them', () => {
    s().shot((shot) => void shot.layers.push({ ...shot.layers[0], id: 'more', text: 'More' } as never))
    s().select({ layerId: 'words' })
    expect(after(() => moveLayer('words', 1))).toBe('Meet Orbit is now first')
  })

  it('is about the new area, not about the keyframes on the way there', () => {
    const area = { id: 'a', deviceId: 'phone', x: 0, y: 0, w: 0.5, h: 0.5, hold: 1, at: null }
    const add = () =>
      s().shot((shot) => {
        shot.motion.areas.push(area)
        shot.tracks['camera.zoom'] = [{ t: 0, v: 1, ease: 'smooth' }]
      })
    expect(after(add)).toBe('Area 1 added')
    expect(after(() => s().setValue('camera.yaw', 4))).toBe(null)
  })

  it('says how a layer comes and goes, and not how many keyframes that took', () => {
    const span = (change: Parameters<typeof setLayerSpan>[2]) => () =>
      s().commit((p) => void (p.shots[0] = setLayerSpan(s().project.shots[0], 'words', change)))
    expect(after(span({ enter: 'fade-rise' }))).toBe('Meet Orbit comes: Fade and rise')
    expect(said()).toBe('how a layer comes and goes')
    const { tracks } = s().project.shots[0]
    s().shot((shot) => void (shot.tracks = { 'camera.zoom': [{ t: 0, v: 1, ease: 'smooth' }] }))
    expect(said()).toBe('keyframes')
    s().shot((shot) => void (shot.tracks = tracks))
    expect(after(span({ to: 3, leave: 'fade' }))).toBe('Meet Orbit goes: Fade out')
    expect(after(span({ to: 4, leave: 'cut' }))).toBe('Meet Orbit stays until the end')
    expect(after(span({ enter: 'cut' }))).toBe('Meet Orbit is there from the start')
  })
})

describe('choosing what is chosen already', () => {
  it('leaves nothing to undo', () => {
    const asset = { id: 'tide', kind: 'image', name: 'Tide chart', src: '/tide.webp', width: 1206, height: 2622 } as never
    showOnScreen('phone', 'screen', asset)
    const { length } = s().past
    showOnScreen('phone', 'screen', asset)
    s().shot((shot) => void (shot.lighting = { ...shot.lighting, key: { ...shot.lighting.key } }))
    expect(s().past).toHaveLength(length)
  })
})
