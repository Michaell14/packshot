import { describe, expect, it } from 'vitest'
import { type Asset, SAMPLES, createProject, evaluateShot, sampleAsset, showMedia } from '../src'

const recording = (id: string, extra: Partial<Asset> = {}): Asset => ({
  id,
  kind: 'video',
  name: id,
  mime: 'video/webm',
  bytes: 1,
  width: 1206,
  height: 2622,
  duration: 5,
  ...extra,
})

describe('the sound of a recording', () => {
  const [shot] = createProject({ shots: [{ devices: [{ id: 'd', model: 'iphone-17-pro' }] }] }).shots
  const screen = (s: typeof shot) => s.devices[0].screen

  it('is heard by itself when there is some', () => {
    const loud = recording('loud', { sound: true })
    expect(screen(showMedia(shot, 'd', 'screen', loud, undefined)).sound).toBe(true)
    expect(screen(showMedia(shot, 'd', 'screen', recording('quiet', { sound: false }), undefined)).sound).toBe(false)
  })

  it('stays off in a new take once somebody turned it off', () => {
    const [first, second] = [recording('one', { sound: true }), recording('two', { sound: true })]
    const on = showMedia(shot, 'd', 'screen', first, undefined)
    const off = { ...on, devices: [{ ...on.devices[0], screen: { ...screen(on), sound: false } }] }
    expect(screen(showMedia(off, 'd', 'screen', second, first)).sound).toBe(false)
    expect(screen(showMedia(on, 'd', 'screen', second, first)).sound).toBe(true)
  })

  it('goes with the recording when a still picture of it comes in, and the framing stays', () => {
    const film = recording('film', { sound: true })
    const still: Asset = { ...recording('still'), kind: 'image', mime: 'image/png', duration: 0 }
    const on = showMedia(shot, 'd', 'screen', film, undefined)
    const set = { zoom: 1.4, offsetY: 0.1, scroll: 0.3, videoStart: 2, videoSpeed: 3, videoLoop: false }
    const own = 'devices.d.screen.'
    const cut = {
      ...on,
      devices: [{ ...on.devices[0], screen: { ...screen(on), ...set } }],
      tracks: Object.fromEntries(['zoom', 'videoSpeed'].map((f) => [own + f, [{ t: 0, v: 1.4, ease: 'smooth' as const }]])),
    }
    const next = showMedia(cut, 'd', 'screen', still, film)
    expect(screen(next)).toMatchObject({ assetId: 'still', zoom: 1.4, offsetY: 0.1, scroll: 0.3 })
    expect(screen(next)).toMatchObject({ sound: false, videoStart: 0, videoSpeed: 1, videoLoop: true })
    expect(Object.keys(next.tracks)).toEqual([own + 'zoom'])
  })

  it('is silent in projects from before it existed', () => {
    expect(evaluateShot(shot, 0).devices[0].screen.sound).toBe(false)
  })
})

describe('a screen that was turned up for a sample', () => {
  const sample = sampleAsset(SAMPLES.find((x) => x.type === 'image' && x.kind === 'phone')!)
  const mine: Asset = { ...recording('mine'), kind: 'image', duration: 0 }
  const path = 'devices.d.screen.brightness'
  const [shot] = createProject({
    assets: [sample],
    shots: [
      {
        devices: [{ id: 'd', model: 'iphone-17-pro', screen: { assetId: sample.id, brightness: 1.6 } }],
        tracks: { [path]: [{ t: 0, v: 0 }, { t: 1, v: 1.6 }] },
      },
    ],
  }).shots

  it('leaves a picture of somebody else its colours, and still wakes up', () => {
    const next = showMedia(shot, 'd', 'screen', mine, sample)
    expect(next.devices[0].screen).toMatchObject({ assetId: 'mine', brightness: 1 })
    expect(next.tracks[path].map((k) => k.v)).toEqual([0, 1])
  })

  it('stays as somebody set it for a picture of their own, and as dim as the scene wants it', () => {
    expect(showMedia(shot, 'd', 'screen', recording('take'), mine).devices[0].screen.brightness).toBe(1.6)
    const dim = { ...shot, devices: [{ ...shot.devices[0], screen: { ...shot.devices[0].screen, brightness: 0.7 } }] }
    expect(showMedia(dim, 'd', 'screen', mine, sample).devices[0].screen.brightness).toBe(0.7)
  })
})
