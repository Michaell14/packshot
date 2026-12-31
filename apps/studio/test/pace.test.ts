import { type Project, createProject } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { videoBitrate } from '@/engine/export/codecs'
import { STEP, meanOf, paceOf, peakOf, secondsOf, shareAt } from '@/engine/export/pace'

const film = (shots: object[]): Project => createProject({ shots: shots.map((s) => ({ effects: { grain: { enabled: false } }, ...s })) } as never)
const device = { id: 'd', model: 'laptop' }
/** Comes in fast between the first and the second second, then stands. */
const push = { duration: 4, devices: [device], tracks: { 'camera.zoom': [{ t: 1, v: 1 }, { t: 1.4, v: 4 }] } }
const at = (project: Project, time: number) => shareAt(paceOf(project), 'compact', time)

describe('the pace of a film', () => {
  it('never asks a small film to do with less than words need', () => {
    expect(videoBitrate('avc', 'compact', 1280, 720, 24)).toBeGreaterThan(2.9e6)
  })

  it('leaves a film that stands still alone', () => {
    const pace = paceOf(film([{ duration: 3, devices: [device] }]))
    expect(pace.still.every(Boolean)).toBe(true)
    expect(peakOf(pace, 'compact')).toBe(1)
    expect(secondsOf(pace, 'compact')).toBeLessThan(1.5)
  })

  it('counts grain as movement once it is strong enough to survive coding', () => {
    const grainy = (amount: number) => ({ duration: 2, devices: [device], effects: { grain: { enabled: true, amount } } })
    const [fine, strong] = [0.05, 0.18].map((amount) => secondsOf(paceOf(film([grainy(amount)])), 'compact'))
    expect(fine).toBeLessThan(0.5)
    expect(strong).toBeCloseTo(2)
  })

  it('gives a fast move more, until the picture has settled', () => {
    const project = film([push])
    expect(at(project, 0.5)).toBe(1)
    expect(at(project, 1.2)).toBeGreaterThan(4)
    expect(at(project, 1.4 + STEP)).toBeGreaterThan(2)
    expect(at(project, 3)).toBe(1)
  })

  it('hardly touches a slow one', () => {
    const slow = { ...push, tracks: { 'camera.zoom': [{ t: 0, v: 1 }, { t: 4, v: 1.1 }] } }
    const pace = paceOf(film([slow]))
    expect(peakOf(pace, 'compact')).toBe(1)
    expect(pace.still.some(Boolean)).toBe(false)
  })

  it('sees a device move as well as the camera', () => {
    const spin = { duration: 2, devices: [device], tracks: { 'devices.d.rotation.1': [{ t: 0, v: 0 }, { t: 0.4, v: 180 }] } }
    expect(at(film([spin]), 0.2)).toBeGreaterThan(1)
    expect(at(film([spin]), 1.5)).toBe(1)
  })

  it('gives more to a blend, and to the first moments after a cut', () => {
    const still = { duration: 3, devices: [device] }
    const cut = film([still, still])
    expect(at(cut, 3.1)).toBeGreaterThan(1)
    const blend = film([{ ...still, transition: { type: 'fade', duration: 0.5 } }, still])
    expect(at(blend, 2.7)).toBeGreaterThan(4)
  })

  it('counts the end of a film that loops as a blend', () => {
    const still = { duration: 3, devices: [device] }
    const once = film([still, still])
    const loop = { ...once.shots[0].transition, type: 'fade' as const, duration: 0.5 }
    const round = { ...once, loop }
    expect(at(once, 5.7)).toBe(1)
    expect(at(round, 5.7)).toBeGreaterThan(4)
    expect(at(round, 5.3)).toBe(1)
    expect(paceOf(round).still.slice(-5).some(Boolean)).toBe(false)
    expect(at({ ...once, loop: { ...loop, type: 'cut' } }, 5.7)).toBe(1)
    // Never longer than half of the last shot, like the pictures.
    expect(at({ ...once, loop: { ...loop, duration: 9 } }, 4.4)).toBe(1)
  })

  it('adds less to a film that has plenty', () => {
    const pace = paceOf(film([push]))
    expect(peakOf(pace, 'master')).toBeLessThan(peakOf(pace, 'high'))
    expect(peakOf(pace, 'high')).toBeLessThan(peakOf(pace, 'compact'))
    expect(meanOf(pace, 'compact')).toBeLessThan(peakOf(pace, 'compact'))
  })
})
