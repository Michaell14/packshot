import { describe, expect, it } from 'vitest'
import {
  type Project,
  type ShotInput,
  type TextLayer,
  compositionOf,
  coverage,
  createProject,
  formatNote,
  isToneOf,
  layerArea,
  runCommand,
  shadowOn,
} from '../src'
import { onDevices } from '../src/coverage'

/** What people who give numbers and see no picture are told, and what is done so that there is nothing to tell. */

const film = (shot: ShotInput, more: object = {}): Project => createProject({ shots: [{ name: 'Hero', ...shot }], ...more })
const words = (text: string, more: object = {}) => ({ id: text, type: 'text' as const, text, ...more })
const texts = (p: Project) => p.shots[0].layers as TextLayer[]
const wide = 16 / 9

/** A laptop to the right of a headline, as in a launch picture. */
const launch = (more: ShotInput = {}) =>
  film({
    devices: [{ id: 'mac', model: 'macbook-air-13' }],
    camera: { yaw: -26, pitch: 13, zoom: 1.22, panX: -0.5, lens: 70 },
    background: { color: '#b7c6dd' },
    layers: [words('See your next\n90 days', { x: 0.06, y: 0.5, size: 0.08, align: 'left', width: 0.254, color: '#10182b', colorChosen: true })],
    ...more,
  })

describe('a second text', () => {
  it('goes under the first one beside the device, and leaves the camera alone', () => {
    const before = launch()
    const { project, summary } = runCommand(before, 'add_text', { text: 'Marlow', size: 0.035, align: 'left' })
    const [head, brand] = texts(project)
    expect(project.shots[0].camera).toEqual(before.shots[0].camera)
    expect(brand).toMatchObject({ x: head.x, align: 'left' })
    expect(layerArea(brand, wide).y0).toBeGreaterThan(layerArea(head, wide).y1)
    expect(onDevices(project.shots[0], wide, layerArea(brand, wide))).toBeNull()
    expect(summary).toMatch(/in lines up to 0\.\d+ wide/)
    expect(summary).not.toContain('The device is under')
  })

  it('starts where its room starts, whichever side it is set to', () => {
    const p = film({ devices: [{ model: 'iphone-17-pro' }] })
    const place = (align?: string) => texts(runCommand(p, 'add_text', { text: 'Know the water', align }).project)[0]
    const [left, center, right] = ['left', 'center', 'right'].map(place)
    expect(left.x).toBeCloseTo(center.x - center.width / 2)
    expect(right.x).toBeCloseTo(center.x + center.width / 2)
  })
})

describe('colours over a backdrop', () => {
  const brand = words('Marlow', { x: 0.1, y: 0.1, size: 0.04, color: '#0b5fff', colorChosen: true })

  it('are spoken about when they are chosen', () => {
    const p = launch()
    expect(runCommand(p, 'add_text', { text: 'Marlow', color: '#0b5fff' }).summary).toContain('#0b5fff is weak over this backdrop')
    expect(runCommand(p, 'add_text', { text: 'Marlow', color: '#a9b9d2' }).summary).toContain('#a9b9d2 can hardly be read')
    expect(runCommand(p, 'add_text', { text: 'Marlow', color: '#10182b' }).summary).not.toContain('backdrop')
  })

  it('are spoken about when they get lost, however weak they were', () => {
    const p = launch({ layers: [brand, words('90 days', { x: 0.1, y: 0.5, size: 0.08, color: '#10182b', colorChosen: true })] })
    const { summary } = runCommand(p, 'set_backdrop', { color: '#0b5fff' })
    expect(summary).toContain('"Marlow" can hardly be read over this now, in #0b5fff. #ffffff can.')
    expect(summary).toContain('"90 days" is harder to read over this, in #10182b. #ffffff reads better.')
  })
})

describe('a device that leaves the picture', () => {
  it('is mentioned, with the zoom that shows all of it', () => {
    const p = film({ devices: [{ model: 'iphone-17-pro' }, { model: 'apple-watch-ultra-3', position: [0.8, 0, 0] }], camera: { zoom: 0.9 } })
    const { project, summary } = runCommand(p, 'transform_device', { device: '2', position: [1.5, 0, 0] })
    const [, percent, zoom] = /cut off by the edge of the picture, with about (\d+) percent of it outside now\. set_camera zoom ([\d.]+) shows all of it/.exec(summary) ?? []
    expect(Number(percent)).toBeGreaterThan(10)
    const { x, halfWidth } = coverage(runCommand(project, 'set_camera', { zoom: Number(zoom) }).project.shots[0], wide)
    expect(Math.abs(x) + halfWidth).toBeLessThan(1.02)
    expect(runCommand(p, 'transform_device', { device: '2', position: [0.9, 0, 0] }).summary).not.toContain('percent')
  })

  it('is no news for whoever goes closer', () => {
    const p = film({ devices: [{ model: 'iphone-17-pro' }], camera: { zoom: 0.9 } })
    expect(runCommand(p, 'set_camera', { zoom: 1.4 }).summary).not.toContain('cut off')
    expect(runCommand(p, 'set_camera', { zoom: 1, panX: 3 }).summary).toContain('is out of the picture now')
  })
})

describe('an open strap', () => {
  const watch = (strap: number) =>
    film(
      { devices: [{ model: 'apple-watch-ultra-3', pose: { strap }, rotation: [-90, -10, 0] }], camera: { pitch: 89.9, zoom: 1.7, lens: 100 } },
      { canvas: { width: 1290, height: 2796 } },
    )

  it('takes up what it does in the picture', () => {
    const { y, halfHeight } = coverage(watch(0).shots[0], 1290 / 2796)
    expect((1 - y - halfHeight) / 2).toBeCloseTo(0.12, 1)
    expect((1 - y + halfHeight) / 2).toBeCloseTo(0.91, 1)
  })

  it('is in the way of words', () => {
    const place = { text: 'It counts\nthe lengths', x: 0.083, y: 0.12, size: 0.055, align: 'left' }
    expect(runCommand(watch(0), 'add_text', place).summary).toContain('on the device')
    expect(runCommand(watch(1), 'add_text', place).summary).not.toContain('on the device')
  })
})

describe('another format', () => {
  it('says which words the device is under, and only what is new', () => {
    const p = launch()
    const tall = { ...p, canvas: { ...p.canvas, width: 1080, height: 1920 } }
    expect(formatNote(p, tall)).toContain('The device is under "See your next 90 days" in this format. Go to it with set_canvas')
    expect(formatNote(p, tall, { open: true })).toMatch(/in this format\. (Free|There is room|No part|Without)/)
    expect(formatNote(tall, tall)).toBe('')
    expect(formatNote(p, tall, { shots: [] })).toBe('')
  })

  it('says which part of a page is outside, how to get it back, and where nothing could come closer', () => {
    const p = launch({ layers: [] })
    const [shot] = p.shots
    const laid = (patch: object) => {
      const compositions = [{ ...compositionOf(shot, wide), home: true }]
      const camera = { ...shot.camera, yaw: 0, panX: 0, ...patch }
      return { ...p, canvas: { ...p.canvas, width: 1080, height: 1920 }, shots: [{ ...shot, compositions, fitted: true, camera }] }
    }
    const near = laid({ zoom: 1.6, panX: -0.4 })
    expect(formatNote(p, near, { open: true })).toMatch(/so close that the right \d\d percent of the page is outside.*relayout "whole" shows all of it/)
    expect(formatNote(p, near)).toContain('ratio "9:16 whole" shows all of it')
    const far = laid({ zoom: 0.5 })
    expect(formatNote(p, far)).toBe('')
    const asked = { ...far, shots: far.shots.map((s) => ({ ...s, crops: [{ aspect: 9 / 16, as: 'closer' as const }] })) }
    expect(formatNote(p, asked)).toContain('no room to come closer')
    expect(formatNote(p, far, { asked: true })).toBe('')
    expect(formatNote(p, p, { asked: true })).toContain('There is no choice')
  })

  it('that a template brings is mentioned', () => {
    const p = film({}, { canvas: { width: 1320, height: 2868 } })
    expect(runCommand(p, 'apply_template', { template: 'breakfast-table' }).summary).toContain('and was 1320 x 2868. set_canvas format "app-store-iphone" goes back')
  })
})

describe('a shadow in a tone of its ground', () => {
  it('goes along when the ground gets another colour', () => {
    const p = film({ background: { color: '#e9573a' }, set: { id: 'cyclorama', color: '#e9573a' }, lighting: { shadow: { color: '#5a1c0c' } } })
    const { project, summary } = runCommand(p, 'set_backdrop', { color: '#a5dcd3' })
    const { color } = project.shots[0].lighting.shadow
    expect(isToneOf(color, '#a5dcd3')).toBe(true)
    expect(summary).toContain(`followed, #5a1c0c to ${color}`)
    expect(runCommand(project, 'get_project').summary).toContain(`shadow ${color}`)
  })

  it('stays when it is black, or had nothing to do with the ground', () => {
    expect(shadowOn('#000000', '#e9573a', '#a5dcd3')).toBe('#000000')
    expect(shadowOn('#10205a', '#e9573a', '#a5dcd3')).toBe('#10205a')
    expect(shadowOn('#5a1c0c', '#e9573a', '#e9573a')).toBe('#5a1c0c')
  })
})

describe('a layer', () => {
  it('goes by how its words begin, unless two begin like that', () => {
    const p = launch({ layers: [words('See your next\n90 days'), words('Marlow'), words('Made for you')] })
    expect(runCommand(p, 'update_layer', { layer: 'see your NEXT', size: 0.05 }).ids.layer).toBe('See your next\n90 days')
    expect(runCommand(p, 'update_layer', { layer: 'Mar', size: 0.05 }).ids.layer).toBe('Marlow')
    expect(() => runCommand(p, 'update_layer', { layer: 'Ma', size: 0.05 })).toThrow()
  })
})

describe('a split shot', () => {
  it('is told that words moved the camera of one part', () => {
    const p = film({ devices: [{ model: 'iphone-17-pro' }], duration: 6 }, { canvas: { width: 1080, height: 1920 } })
    const split = runCommand(p, 'update_shot', { splitAt: 2.5 }).project
    const { summary, project } = runCommand(split, 'add_text', { shot: '1', text: 'You swim. It counts.' })
    expect(summary).toContain('Moved the camera to make room')
    const { zoom } = project.shots[0].camera
    expect(summary).toContain(`went on from here with the camera as it was, so the picture jumps a little at the cut. set_camera shot "${project.shots[1].name}" zoom ${zoom}`)
    const copied = runCommand(p, 'duplicate_shot', { name: 'Copy' }).project
    expect(runCommand(copied, 'add_text', { shot: '1', text: 'You swim. It counts.' }).summary).not.toContain('went on from here')
  })
})
