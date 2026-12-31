import { type Asset, type Project, createProject } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { mixRecordings, musicSeam, recordings } from '../src/engine/media/sound'
import { RATE, type SoundReader, type Stereo, silence, stereo } from '../src/engine/media/sound-reader'

/** A file whose sample `i` sounds like `wave(i)`, silent outside of its length. */
const file = (seconds: number, wave: (i: number) => number) => {
  const length = seconds * RATE
  const read = async (from: number, count: number): Promise<Stereo> => {
    const data = Float32Array.from({ length: count }, (_, i) => (from + i < 0 || from + i >= length ? 0 : wave(from + i)))
    return [data, data.slice()]
  }
  return { read } as unknown as SoundReader
}

const tone = (hz: number) => (i: number) => Math.sin((2 * Math.PI * hz * i) / RATE)
const noise = (i: number) => {
  const x = Math.sin(i * 12.9898) * 43758.5453
  return (x - Math.floor(x) - 0.5) * 1.2
}

const recording: Asset = {
  id: 'rec',
  kind: 'video',
  name: 'Recording',
  mime: 'video/mp4',
  width: 100,
  height: 200,
  duration: 10,
  bytes: 1,
  sound: true,
}

describe('sound with more than two channels', () => {
  /** The channels are 1, 10, 100 and so on, so a sum says which of them are in it. */
  const mixed = (n: number, codec?: string) =>
    stereo({ numberOfChannels: n, getChannelData: (c) => new Float32Array([10 ** c]) }, codec).map(([v]) => v)

  it.each([
    [1, 'one for both', [1, 1]],
    [2, 'left and right', [1, 10]],
    [3, 'a centre', [1 + 70.7, 10 + 70.7]],
    [4, 'two behind', [1 + 70.7, 10 + 707]],
    [5, 'a centre and two behind', [1 + 70.7 + 707, 10 + 70.7 + 7070]],
    [6, 'all of that and a bass', [1 + 70.7 + 7070, 10 + 70.7 + 70700]],
  ])('keeps all of %i channels: %s', (n, _, want) => {
    expect(mixed(n)).toEqual(want.map((v) => expect.closeTo(v, 1)))
  })

  it('knows that AAC has the voices in the third of four', () => {
    expect(mixed(4, 'aac')).toEqual([1, 10].map((v) => expect.closeTo(v + 70.7 + 707, 1)))
  })
})

type Screen = Partial<Project['shots'][number]['devices'][number]['screen']>
interface Part {
  duration?: number
  screen?: Screen
  tracks?: Project['shots'][number]['tracks']
  fade?: number
}

function film(...parts: Part[]): Project {
  const base = createProject()
  const shots = parts.map(({ duration = 2, screen, tracks = {}, fade }, i) => {
    const [shot] = createProject().shots
    const device = { ...shot.devices[0], id: 'phone' }
    return {
      ...shot,
      id: `shot${i}`,
      duration,
      tracks,
      transition: { ...shot.transition, ...(fade ? { type: 'fade' as const, duration: fade } : {}) },
      devices: [{ ...device, screen: { ...device.screen, assetId: 'rec', sound: true, ...screen } }],
    }
  })
  return { ...base, assets: [recording], shots }
}

async function mix(project: Project, source: SoundReader, from: number, to: number) {
  const out = silence(Math.round((to - from) * RATE))
  const start = Math.round(from * RATE)
  for await (const { at, sound } of mixRecordings(project, async () => source, start, start + out[0].length)) {
    out[0].set(sound[0], at - start)
  }
  return out[0]
}

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 5)
const sample = (t: number) => Math.round(t * RATE)
/** Tones cross zero twice a turn. */
const pitch = (data: Float32Array, from: number, to: number) => {
  let turns = 0
  for (let i = sample(from) + 1; i < sample(to); i++) if (data[i - 1] < 0 !== data[i] < 0) turns++
  return turns / 2 / (to - from)
}

describe('sound of recordings', () => {
  it('is an exact copy at normal speed, from where the recording was trimmed', async () => {
    const out = await mix(film({ screen: { videoStart: 1.5 } }), file(10, noise), 0, 2)
    for (const t of [0.01, 0.5, 0.9999, 1.7]) near(out[sample(t)], noise(sample(1.5) + sample(t)))
  })

  it('sounds the same wherever playback begins', async () => {
    const project = film({ screen: { videoStart: 0.5 } })
    const [whole, late] = await Promise.all([mix(project, file(10, noise), 0, 2), mix(project, file(10, noise), 0.777, 2)])
    for (const t of [0.8, 1.2, 1.9]) near(late[sample(t) - sample(0.777)], whole[sample(t)])
  })

  it('follows keyframes that say where it starts', async () => {
    const at = (v: number) => ({ 'devices.phone.screen.videoStart': [{ t: 0, v, ease: 'smooth' as const }] })
    const out = await mix(film({ screen: { videoStart: 2 }, tracks: at(5) }), file(10, noise), 0, 2)
    for (const t of [0.01, 0.5, 1.7]) near(out[sample(t)], noise(sample(5) + sample(t)))
    const both = film({ tracks: at(5) })
    const [phone] = both.shots[0].devices
    both.shots[0].devices.push({ ...phone, id: 'other' })
    expect(recordings(both)).toHaveLength(2)
  })

  it('waits while the shot holds the first picture', async () => {
    const out = await mix(film({ screen: { videoStart: -0.5 } }), file(10, noise), 0, 2)
    expect(Math.max(...out.subarray(0, sample(0.5) - 1).map(Math.abs))).toBe(0)
    near(out[sample(0.51)], noise(sample(0.01)))
  })

  it('stops with the picture, or starts over', async () => {
    const short = { ...recording, duration: 1 }
    const once = film({ screen: { videoLoop: false } })
    const silent = await mix({ ...once, assets: [short] }, file(1, noise), 0, 2)
    near(silent[sample(0.9)], noise(sample(0.9)))
    expect(Math.max(...silent.subarray(sample(1.05)).map(Math.abs))).toBe(0)
    const looped = await mix({ ...film({}), assets: [short] }, file(1, noise), 0, 2)
    near(looped[sample(1.5)], noise(sample(0.5)))
  })

  it.each([0.5, 1.5, 2, 4])('keeps its pitch at %sx speed', async (videoSpeed) => {
    const out = await mix(film({ screen: { videoSpeed } }), file(10, tone(440)), 0, 2)
    expect(pitch(out, 0.2, 1.8)).toBeGreaterThan(430)
    expect(pitch(out, 0.2, 1.8)).toBeLessThan(450)
    // Pieces that meet must not cancel each other out.
    for (let t = 0.2; t < 1.8; t += 0.01) {
      expect(Math.max(...out.subarray(sample(t), sample(t + 0.01)))).toBeGreaterThan(0.8)
    }
  })

  it('stays in step with a speed that changes', async () => {
    // Twice as fast in the second half. A click at 3 s of the recording is on screen 2 s into the shot.
    const speed = [
      { t: 0, v: 1, ease: 'hold' as const },
      { t: 1, v: 2, ease: 'hold' as const },
    ]
    const click = (i: number) => (Math.abs(i - sample(3)) < 40 ? 1 : 0)
    const project = film({ duration: 3, tracks: { 'devices.phone.screen.videoSpeed': speed } })
    const out = await mix(project, file(10, click), 0, 3)
    const at = out.findIndex((v) => Math.abs(v) > 0.4) / RATE
    expect(Math.abs(at - 2)).toBeLessThan(0.025)
  })

  it('runs through a cut without a gap', async () => {
    const out = await mix(film({}, { screen: { videoStart: 2 } }), file(10, tone(300)), 0, 4)
    for (let i = sample(1.98); i < sample(2.02); i++) near(out[i], tone(300)(i))
  })

  it('blends shots that blend into each other', async () => {
    const project = film({ fade: 1 }, { screen: { sound: false } })
    const out = await mix(project, file(10, () => 0.5), 0, 3)
    near(out[sample(0.9)], 0.5)
    near(out[sample(1.5)], 0.5 * Math.SQRT1_2)
    expect(out[sample(2.1)]).toBe(0)
  })

  describe('in a film that loops', () => {
    const round = (project: Project, duration: number, type: 'fade' | 'cut' = 'fade'): Project => ({
      ...project,
      loop: { ...project.shots[0].transition, type, duration },
    })
    // The film ends at second 7 of the recording and starts at second 3.
    const two = film({ screen: { videoStart: 3 } }, { screen: { videoStart: 5 } })

    it('goes at the end while that of the beginning comes', async () => {
      const out = await mix(round(two, 1), file(10, noise), 0, 4)
      near(out[sample(2.9)], noise(sample(5.9)))
      for (const [t, k] of [[3.25, 0.25], [3.5, 0.5], [3.9, 0.9]]) {
        const [goes, comes] = [Math.cos((Math.PI / 2) * k), Math.sin((Math.PI / 2) * k)]
        near(out[sample(t)], goes * noise(sample(t + 3)) + comes * noise(sample(t - 1)))
      }
    })

    it('goes on from there without a seam', async () => {
      const out = await mix(round(two, 1), file(10, noise), 0, 4)
      expect(out.at(-1)).toBeCloseTo(noise(sample(3) - 1), 3)
      for (const i of [0, 1, 100]) near(out[i], noise(sample(3) + i))
    })

    it('leaves the end alone where the film does not loop', async () => {
      const out = await mix(two, file(10, noise), 0, 4)
      near(out[sample(3.9)], noise(sample(6.9)))
      expect(recordings(two)).toHaveLength(2)
    })

    it('only fades out when the file has nothing before the beginning', async () => {
      const project = round(film({}, { screen: { videoStart: 5 } }), 1)
      const out = await mix(project, file(10, () => 0.5), 0, 4)
      near(out[sample(3.5)], 0.5 * Math.SQRT1_2)
      expect(Math.abs(out.at(-1)!)).toBeLessThan(0.001)
      // Half a second of it is all there is here.
      const late = round(film({ screen: { videoStart: 0.5 } }, { screen: { sound: false } }), 1)
      const some = await mix(late, file(10, () => 0.5), 0, 4)
      expect(some[sample(3.4)]).toBe(0)
      near(some[sample(3.75)], 0.5 * Math.sin((Math.PI / 2) * 0.75))
    })

    it('runs on when it ends up where it began', async () => {
      // Two seconds of a recording that starts over after two, in a film as long.
      const short = { ...recording, duration: 2 }
      for (const start of [0, 0.5]) {
        const project = round({ ...film({ duration: 2 - start, screen: { videoStart: start } }), assets: [short] }, 0.5)
        const out = await mix(project, file(2, tone(300)), 0, 2 - start)
        for (let i = 0; i < out.length; i += 7) near(out[i], tone(300)(sample(start) + i))
      }
    })

    it('meets its beginning at a cut without a click', async () => {
      const out = await mix(round(two, 1, 'cut'), file(10, noise), 0, 4)
      near(out[sample(3.99)], noise(sample(6.99)))
      expect(out.at(-1)).toBeCloseTo(noise(sample(3) - 1), 1)
      near(out[0], noise(sample(3)))
    })

    it('sounds the same wherever playback begins', async () => {
      const project = round(two, 1)
      const [whole, late] = await Promise.all([mix(project, file(10, noise), 0, 4), mix(project, file(10, noise), 3.3, 4)])
      for (const t of [3.31, 3.6, 3.99]) near(late[sample(t) - sample(3.3)], whole[sample(t)])
    })

    it('has music that runs on instead of two fades, unless somebody asked for them', () => {
      const { loop } = round(two, 1)
      expect(musicSeam({ loop }, 0.02, 0.02)).toBe(0.02)
      expect(musicSeam({ loop }, 0.02, 1)).toBe(0)
      expect(musicSeam({ loop }, 0.5, 0.02)).toBe(0)
      expect(musicSeam({ loop: null }, 0.02, 0.02)).toBe(0)
    })
  })

  it('is heard once however many devices show the recording', () => {
    const project = film({})
    const [shot] = project.shots
    const twice = { ...shot, devices: [...shot.devices, { ...shot.devices[0], id: 'tablet' }] }
    expect(recordings({ ...project, shots: [twice] })).toHaveLength(1)
    const later = { ...twice.devices[1], screen: { ...twice.devices[1].screen, videoStart: 1 } }
    expect(recordings({ ...project, shots: [{ ...twice, devices: [twice.devices[0], later] }] })).toHaveLength(2)
  })

  it('is off for hidden devices, silent recordings and switched off screens', () => {
    const project = film({})
    const change = (patch: object) => ({
      ...project,
      shots: project.shots.map((s) => ({ ...s, devices: s.devices.map((d) => ({ ...d, ...patch })) })),
    })
    expect(recordings(project)).toHaveLength(1)
    expect(recordings(change({ visible: false }))).toHaveLength(0)
    expect(recordings({ ...project, assets: [{ ...recording, sound: false }] })).toHaveLength(0)
    expect(recordings(film({ screen: { sound: false } }))).toHaveLength(0)
  })
})
