import { type Project, applyTemplate, createProject, templateById } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import {
  type FilmSupport,
  filmShapes,
  KIT,
  memoryNote,
  movingFrames,
  otherShapes,
  planFilm,
  planImage,
  stillName,
} from '@/editor/export/plan'
import { quickerFilm, quickerImage } from '@/editor/export/quicker'
import { type ImageSettings, type VideoSettings, imageSize, sizeLabel, videoSize } from '@/editor/export/settings'

const image: ImageSettings = {
  scope: 'shot',
  format: 'png',
  scale: '2',
  width: 3840,
  detail: 'high',
  quality: 0.92,
  transparent: false,
}
const video: VideoSettings = {
  format: 'mp4',
  size: '1080',
  gifSize: '640',
  fps: '',
  gifFps: '25',
  codec: 'avc',
  bitrate: 'high',
  samples: '16',
  transparent: false,
  sound: true,
}
const everything: FilmSupport = {
  mp4: ['avc', 'hevc', 'av1'],
  webm: ['vp9', 'av1'],
  sound: { mp4: 'aac', webm: 'opus' },
}
const GPU = { maxFrame: 16384 }

const project = (input: object = {}): Project => createProject({ shots: [{}], ...input } as never)
const sized = (width: number, height: number) => project({ canvas: { width, height } })
/** A shot with a backdrop, then one without. */
const mixed = project({ shots: [{ duration: 2 }, { duration: 2, background: { type: 'transparent' } }] })

describe('sample words', () => {
  it('are mentioned before they are published, in the shots that go out', () => {
    const plan = (p: Project, scope: ImageSettings['scope']) => planImage(p, 0, { ...image, scope }, [], {}).notes
    const { shots, ...rest } = applyTemplate(templateById('blue-link-card')!)
    expect(plan({ ...rest, shots }, 'shot').join()).toContain('still sample text')
    const own = project({ shots: [{ layers: [{ id: 'a', type: 'text', text: 'Written by us' }] }] })
    expect(plan(own, 'shot')).toEqual([])
    const mix = { ...own, shots: [...own.shots, ...shots] }
    expect(plan(mix, 'shot')).toEqual([])
    expect(plan(mix, 'all')).toHaveLength(1)
    expect(planFilm(mix, video, [], everything, GPU).notes.join()).toContain('still sample text')
  })
})

describe('the size of an export', () => {
  it('keeps WebP within the 16383 pixels it can hold', () => {
    const canvas = { width: 4096, height: 2048 }
    expect(imageSize(canvas, { ...image, scale: '4' }).width).toBe(16384)
    expect(imageSize(canvas, { ...image, scale: '4', format: 'webp' }).width).toBe(16383)
  })

  it('keeps a banner within what a graphics card draws at once', () => {
    const { width, height } = videoSize({ width: 4096, height: 320 }, { ...video, size: '2160' })
    expect(width).toBe(8192)
    expect(height).toBe(640)
  })

  it('films a canvas of nearly a usual size pixel for pixel', () => {
    const canvas = { width: 1920, height: 1200 }
    expect(videoSize(canvas, video)).toEqual(canvas)
    expect(sizeLabel(canvas, '1080')).toBe('1200p')
    expect(sizeLabel(canvas, '2160')).toBe('4K')
    expect(videoSize(canvas, { ...video, size: '720' }).height).toBe(720)
    expect(videoSize({ width: 1920, height: 1080 }, { ...video, size: '1440' }).height).toBe(1440)
  })

  it('makes the other formats in the pixels feeds show, whatever the canvas measures', () => {
    const feeds = ['16:9', '1:1', '4:5', '9:16', '3:1']
    const sizes = (width: number, height: number, scale: ImageSettings['scale']) =>
      planImage(sized(width, height), 0, { ...image, scale }, feeds, {}).outputs.slice(1).map((o) => [o.width, o.height])
    const once = [[1920, 1080], [1080, 1080], [1080, 1350], [1080, 1920], [1500, 500]]
    expect(sizes(1920, 1200, '1')).toEqual(once)
    expect(sizes(3840, 2400, '1')).toEqual(once)
    expect(sizes(1920, 1200, '2')).toEqual(once.map((size) => size.map((v) => 2 * v)))
  })

  it('does not offer the format of the project a second time', () => {
    expect(otherShapes({ width: 3840, height: 2160, fps: 30 }).map((s) => s.name)).toEqual(['1:1', '4:5', '9:16', '3:1'])
    expect(otherShapes({ width: 1500, height: 500, fps: 30 }).map((s) => s.name)).not.toContain('3:1')
    expect(filmShapes({ width: 3840, height: 2160, fps: 30 }).map((s) => s.name)).toEqual(['1:1', '4:5', '9:16'])
  })

  it('makes a launch kit at the sizes its places ask for, and at no other', () => {
    const { outputs, count } = planImage(sized(3840, 2160), 0, { ...image, scale: '4' }, 'kit', {})
    expect(count).toBe(KIT.length)
    expect(outputs.map((o) => [o.shape.name, o.width, o.height])).toContainEqual(['X header', 1500, 500])
    expect(outputs.every((o) => o.width === o.shape.width && o.height === o.shape.height)).toBe(true)
    expect(planImage(sized(1320, 2868), 0, image, 'kit', {}).notes).toEqual([])
  })

  it('scales every format by the same factor when a width is typed', () => {
    const { outputs } = planImage(sized(1920, 1080), 0, { ...image, scale: 'custom', width: 960 }, ['9:16'], {})
    expect(outputs.map((o) => [o.width, o.height])).toEqual([
      [960, 540],
      [540, 960],
    ])
  })
})

describe('advice for a long wait', () => {
  const canvas = { width: 1920, height: 1080, fps: 60 }
  /** An hour at the settings above, and less in proportion. */
  const wait = (change: Partial<VideoSettings> = {}) => {
    const v = { ...video, fps: '60', ...change }
    return 3600 * (Number(v.samples) / 16) * (Number(v.fps) / 60) * (Number(v.size) / 1080) ** 2
  }

  it('names what helps most, with the time it takes then', () => {
    const ideas = quickerFilm(wait(), canvas, { ...video, fps: '60' }, wait)
    expect(ideas.map((i) => i.label)).toEqual(['No motion blur', '720p'])
    expect(ideas[0]).toMatchObject({ change: { samples: '1' }, wait: 225 })
  })

  it('puts everything that helps into one press when no single thing is enough', () => {
    const slow = (change: Partial<VideoSettings> = {}) => wait(change) * 10
    const ideas = quickerFilm(slow(), canvas, { ...video, fps: '60' }, slow)
    expect(ideas.map((i) => i.label)).toEqual(['No motion blur, 720p, 30 fps', 'No motion blur'])
    expect(ideas[0].change).toEqual({ samples: '1', size: '720', fps: '30' })
    expect(ideas[0].wait).toBeLessThan(ideas[1].wait / 4)
  })

  it('keeps some motion blur when that is quick enough', () => {
    const half = (change: Partial<VideoSettings> = {}) => wait(change) / 3
    expect(quickerFilm(half(), canvas, video, half).map((i) => i.label)).toContain('8 samples')
  })

  it('says nothing when it is quick', () => {
    expect(quickerFilm(120, canvas, video, () => 1)).toEqual([])
    expect(quickerImage(20, image, () => 1)).toEqual([])
    expect(quickerImage(900, image, () => 100).map((i) => i.label)).toEqual(['Draft detail', '1× size'])
  })
})

describe('the name of a picture', () => {
  it('is never that of the file it was made from', () => {
    const shot = { id: 'a', kind: 'image', name: 'IMG_2210.png', mime: 'image/png' }
    const input = { assets: [shot], shots: [{ devices: [{ id: 'd', model: 'iphone-17-pro', screen: { assetId: 'a' } }] }] }
    expect(stillName(project({ ...input, name: 'IMG_2210' }), 0)).toBe('IMG_2210 mockup')
    expect(stillName(project({ ...input, name: 'Spring launch' }), 0)).toBe('Spring launch')
  })

  it('says which shot it shows when there are several', () => {
    const film = project({ name: 'Launch', shots: [{ name: 'Launch', duration: 2 }, { name: 'Detail', duration: 2 }] })
    expect(stillName(film, 0.5)).toBe('Launch')
    expect(stillName(film, 3)).toBe('Launch Detail')
    expect(stillName(project({ name: 'Launch', shots: [{ name: 'Detail' }] }), 0)).toBe('Launch')
  })
})

describe('what an image will be', () => {
  it('keeps the backdrop of a shot next to one that has none', () => {
    const plan = planImage(mixed, 0.5, image, [], {})
    expect(plan).toMatchObject({ cut: false, clear: false })
    expect(planImage(mixed, 3, image, [], {})).toMatchObject({ cut: false, clear: true })
    expect(planImage(mixed, 0.5, { ...image, scope: 'all' }, [], {})).toMatchObject({ cut: false, clear: true })
    expect(planImage(mixed, 0.5, { ...image, transparent: true }, [], {})).toMatchObject({ cut: true, clear: true })
  })

  it('only warns about JPEG when the picture has empty areas', () => {
    expect(planImage(mixed, 0.5, { ...image, format: 'jpeg' }, [], {}).notes).toEqual([])
    expect(planImage(mixed, 3, { ...image, format: 'jpeg' }, [], {}).notes).toHaveLength(1)
  })

  it('falls back to a format the browser can write', () => {
    expect(planImage(mixed, 0, { ...image, format: 'avif' }, [], { avif: false, webp: true }).format).toBe('webp')
    expect(planImage(mixed, 0, { ...image, format: 'avif' }, [], { avif: false, webp: false }).format).toBe('png')
    expect(planImage(mixed, 0, { ...image, format: 'webp' }, [], { webp: false }).format).toBe('png')
  })

  it('counts shots times formats', () => {
    expect(planImage(mixed, 0, { ...image, scope: 'all' }, ['1:1', '9:16'], {}).count).toBe(6)
  })

  it('says which size a listing needs, once another is picked', () => {
    const listing = sized(1320, 2868)
    expect(planImage(listing, 0, { ...image, scale: '1' }, [], {}).notes).toEqual([])
    expect(planImage(listing, 0, image, [], {}).notes[0]).toContain('1320 × 2868')
    expect(planImage(sized(1200, 630), 0, image, [], {}).notes).toEqual([])
  })
})

describe('what a film will be', () => {
  const plan = (p: Project, settings: Partial<VideoSettings> = {}, support = everything, limits = GPU) =>
    planFilm(p, { ...video, ...settings }, [], support, limits)

  it('writes transparency only in a codec that shows it', () => {
    const film = plan(mixed, { format: 'webm', codec: 'av1' })
    expect(film).toMatchObject({ codec: 'vp9', codecs: ['vp9'], cut: false, clear: true, blocked: false })
    expect(plan(project(), { format: 'webm', codec: 'av1' }).codec).toBe('av1')
  })

  it('does not trade a transparent film for one that is not', () => {
    const film = plan(mixed, { format: 'webm' }, { ...everything, webm: [] })
    expect(film).toMatchObject({ format: 'webm', blocked: true })
    expect(film.notes[0]).toContain('PNGs')
    expect(plan(project(), { format: 'webm' }, { ...everything, webm: [] })).toMatchObject({ format: 'mp4', blocked: false })
  })

  it('stops before a frame the graphics card cannot draw', () => {
    const tall = sized(1080, 1920)
    expect(plan(tall, { size: '2160', codec: 'avc' }, everything, { maxFrame: 4096 }).blocked).toBe(true)
    expect(plan(tall, { size: '2160', format: 'png' }, everything, { maxFrame: 4096 }).blocked).toBe(false)
  })

  it('stays silent, and says so, where sound cannot be written', () => {
    const song = { id: 'song', kind: 'audio', name: 'Song', mime: 'audio/mpeg', duration: 9 }
    const loud = project({ assets: [song], soundtrack: { assetId: 'song' } })
    expect(plan(loud)).toMatchObject({ hasSound: true, sound: true })
    const mute = plan(loud, {}, { ...everything, sound: { mp4: null, webm: null } })
    expect(mute.sound).toBe(false)
    expect(mute.notes.join()).toContain('silent')
    expect(plan(project())).toMatchObject({ hasSound: false, sound: false })
  })

  it('knows that a still shot takes one frame of a GIF', () => {
    const still = project({ shots: [{ duration: 4 }] })
    const moving = project({ shots: [{ duration: 4, tracks: { 'camera.yaw': [{ t: 0, v: 0 }, { t: 4, v: 9 }] } }] })
    expect(movingFrames(still, 10)).toBe(1)
    expect(movingFrames(moving, 10)).toBe(40)
  })

  it('mentions memory only for huge files that cannot go to disk', () => {
    expect(memoryNote(6e9, { toDisk: true })).toBeNull()
    expect(memoryNote(5e8, { toDisk: false })).toBeNull()
    expect(memoryNote(6e9, { toDisk: false })).toContain('memory')
  })
})
