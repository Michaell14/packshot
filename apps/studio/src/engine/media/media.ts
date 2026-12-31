import { type Asset, type ClipTiming, type Shot, screenTiming, sourceTime } from '@packshot/core'
import * as THREE from 'three'
import { ExportError } from '../export/error'
import { setFontFiles } from '../layers/fonts'
import { Clip, createUnpacker } from './clip'
import { isTooLarge, openPicture } from './picture'
import { MOST_PIXELS } from './size'
import { PlayClock } from './timing'

export interface MediaEntry {
  asset: Asset
  texture: THREE.Texture
  /** Size of the source. The texture can be smaller. */
  width: number
  height: number
  ready: boolean
  failed: boolean
  /** Average colour in linear light, used for screen glow. */
  average: THREE.Color
  /** Present on videos, even before they are ready. */
  video?: HTMLVideoElement
}

interface VideoEntry extends MediaEntry {
  clip: Clip
  /** The frame that last asked for it. */
  used: number
  /** The exported moment that last showed it. */
  shown: number
}

/** Returns the bytes of an asset, or a URL it can be fetched from. */
export type AssetResolver = (asset: Asset) => Promise<Blob | string>

/** Playheads kept warm before the oldest unused ones are let go. */
const MAX_CLIPS = 12
/** Milliseconds between colour measurements while a video plays. */
const MEASURE_EVERY = 250

/** What decides which picture an asset is. The rest may change without loading it again. */
const SOURCE = ['kind', 'src', 'mime', 'bytes', 'width', 'height', 'duration'] as const

const averageCanvas = () => {
  const c = document.createElement('canvas')
  c.width = c.height = 8
  return c.getContext('2d', { willReadFrequently: true })!
}

/**
 * Turns project assets into GPU textures. Images are decoded off the main
 * thread and mipmapped. Videos get one playhead per device screen, see `Clip`.
 *
 * Neighbouring shots have different lanes, see `laneOf`. Both sides of a transition
 * can then play the same recording at different times, and the next shot can be
 * cued up while the current one still runs, without a player for every shot.
 */
export class MediaStore {
  private images = new Map<string, MediaEntry>()
  private videos = new Map<string, VideoEntry>()
  private pending = new Map<string, Promise<void>>()
  private assets = new Map<string, Asset>()
  private scratch = averageCanvas()
  private unpacker = createUnpacker()
  private clock = new PlayClock()
  private frame = 0
  private offline = false
  /** Counts the moments an export has gone through. */
  private moment = 0
  /** The shot `get` answers for, set by `enter`. */
  private lane = 0
  private time = 0
  /** Seconds that were gone when the entered shot began, for media that plays in shot time. */
  private elapsed = 0
  private screens = new Map<string, { place: string; timing: ClipTiming }>()
  maxAnisotropy = 8
  /** Longest side of a texture on this device. */
  maxSize = 8192

  constructor(
    readonly resolve: AssetResolver,
    private onChange: () => void,
    private renderer: THREE.WebGLRenderer,
  ) {}

  /** Files these shots show that could not be loaded. */
  missing(shots: readonly Shot[]): Asset[] {
    const entries = [...this.images.values(), ...this.videos.values()]
    const failed = new Set(entries.flatMap((e) => (e.failed ? [e.asset.id] : [])))
    if (!failed.size) return []
    const seen = shots.map((s) => ({ ...s, devices: s.devices.filter((d) => d.visible), layers: s.layers.filter((l) => l.visible) }))
    const used = new Set(seen.flatMap((s) => this.uses(s).map(([id]) => id)))
    return [...this.assets.values()].filter((a) => failed.has(a.id) && used.has(a.id))
  }

  /** Forgets what could not be loaded, so the next `get` asks for it again. A connection may be back. */
  retry() {
    for (const [key, e] of this.images) {
      if (!e.failed) continue
      e.texture.dispose()
      this.images.delete(key)
    }
    for (const [key, e] of this.videos) if (e.failed) this.release(key, e)
  }

  /** Forgets media that left the project or whose id now stands for something else. The next `get` loads it anew. */
  setAssets(assets: readonly Asset[]) {
    setFontFiles(assets, this.resolve)
    this.assets = new Map(assets.map((a) => [a.id, a]))
    for (const [key, e] of this.images) {
      if (this.current(e)) continue
      e.texture.dispose()
      this.images.delete(key)
      this.pending.delete(key)
    }
    for (const [key, e] of this.videos) if (!this.current(e)) this.release(key, e)
  }

  private current({ asset, failed }: MediaEntry): boolean {
    const now = this.assets.get(asset.id)
    return now === asset || (!!now && !failed && SOURCE.every((k) => now[k] === asset[k]))
  }

  /**
   * The texture of an asset. `slot` separates playheads when one video is shown
   * in several places. Device screens use `<deviceId>:<screen>`, backdrops
   * `background` and layers their id. The last two play in shot time and loop.
   */
  get(assetId: string | null, slot = ''): MediaEntry | undefined {
    const asset = assetId ? this.assets.get(assetId) : undefined
    if (!asset || asset.kind === 'audio' || asset.kind === 'font') return undefined
    if (asset.kind === 'image') return this.images.get(asset.id) ?? this.addImage(asset)
    const entry = this.video(asset, slot)
    entry.used = this.frame
    if (entry.ready && !this.offline) this.follow(entry, this.timing(slot))
    return entry
  }

  get loading() {
    return this.pending.size > 0
  }

  /** Resolves when nothing is loading any more. */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.all(this.pending.values())
  }

  /* ------------------------------------------------------------- timing */

  /** Starts a drawn frame at project time `time`. Videos the last frame did not show are paused. */
  beginFrame(time: number) {
    this.clock.observe(time, performance.now())
    for (const e of this.videos.values()) if (e.used !== this.frame) e.clip.rest()
    this.trim()
    this.frame++
  }

  /** To be called in the press that starts the film, see `Clip.wake`. */
  wake() {
    for (const { clip } of this.videos.values()) clip.wake()
  }

  /** True while project time runs with the wall clock. */
  get playing() {
    return this.clock.playing
  }

  /** Points `get` at one shot, `t` seconds in. `base` is the shot without animation applied, `lane` its players. */
  enter(base: Shot, shot: Shot, lane: number, t: number) {
    this.lane = lane
    this.time = t
    this.elapsed = base.elapsed
    this.screens.clear()
    shot.devices.forEach((d, i) => {
      const main = screenTiming(base, `devices.${d.id}.screen`, d.screen, t)
      const cover = d.screen2 ? screenTiming(base, `devices.${d.id}.screen2`, d.screen2, t) : main
      this.screens.set(`${d.id}:0`, { place: `${i}:0`, timing: main })
      this.screens.set(`${d.id}:1`, { place: `${i}:1`, timing: cover })
    })
  }

  /** Every place in a shot that can show a video. */
  private uses(shot: Shot): [assetId: string | null, slot: string][] {
    return [
      ...shot.devices.flatMap((d): [string | null, string][] => [
        [d.screen.assetId, `${d.id}:0`],
        [d.screen2?.assetId ?? null, `${d.id}:1`],
      ]),
      [shot.background.type === 'image' ? shot.background.image.assetId : null, 'background'],
      ...shot.layers.map((l): [string | null, string] => [l.type === 'image' ? l.assetId : null, l.id]),
    ]
  }

  /** Loads the media of the entered shot ahead of time and parks its videos on their first frame. */
  cue(shot: Shot) {
    for (const [assetId, slot] of this.uses(shot)) this.get(assetId, slot)
  }

  /**
   * Export: loads the exact picture of every video in the entered shot. Await
   * it before drawing that moment.
   */
  async seek(shot: Shot): Promise<void> {
    // Times are fixed up front: the other side of a transition may be entered while these decode.
    const jobs = this.uses(shot).flatMap(([assetId, slot]) => {
      const entry = this.get(assetId, slot) as VideoEntry | undefined
      if (!entry?.video) return []
      entry.shown = this.moment
      return [{ entry, timing: this.timing(slot) }]
    })
    await Promise.all(
      jobs.map(async ({ entry, timing }) => {
        while (!entry.ready && this.pending.size) await this.settled()
        if (!entry.ready) return
        const time = sourceTime(timing, entry.clip.duration)
        await entry.clip.show(time).catch((err) => {
          console.warn(err)
          const at = Number(time.toFixed(1))
          throw new ExportError(
            `The picture of ${entry.asset.name} could not be read ${at} s into it. Replace the recording, or cut that moment out.`,
          )
        })
        adopt(entry)
      }),
    )
  }

  /** Export: every shot of a moment is loaded. Recordings that neither it nor the one before shows free their decoders. */
  endMoment() {
    for (const { clip, shown } of this.videos.values()) if (shown < this.moment - 1) void clip.release()
    this.moment++
  }

  /** While offline, videos hold still and only `seek` moves them. */
  setOffline(offline: boolean) {
    this.offline = offline
    for (const { clip } of this.videos.values()) {
      if (offline) clip.rest()
      else void clip.endExport()
    }
  }

  private timing(slot: string): ClipTiming {
    return this.screens.get(slot)?.timing ?? { start: 0, loop: true, speed: 1, played: this.elapsed + this.time }
  }

  private follow(entry: VideoEntry, timing: ClipTiming) {
    const { clip } = entry
    // A shot that is only being cued stands still at zero.
    const speed = this.clock.playing && this.time > 0 ? timing.speed : 0
    clip.follow(sourceTime(timing, clip.duration), speed, timing.loop && timing.start === 0)
    if (clip.update()) adopt(entry)
  }

  /* ------------------------------------------------------------ loading */

  private track(key: string, entry: MediaEntry, job: Promise<void>) {
    const done = job
      .catch((err) => {
        entry.failed = true
        console.warn(`Could not load "${entry.asset.name}"`, err)
      })
      .then(() => {
        // Media that was replaced while it loaded is of no interest to anyone.
        if (this.pending.get(key) !== done) return
        this.pending.delete(key)
        this.onChange()
      })
    this.pending.set(key, done)
  }

  private async bytes(asset: Asset): Promise<Blob> {
    const src = await this.resolve(asset)
    if (typeof src !== 'string') return src
    const res = await fetch(src)
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
    return res.blob()
  }

  private addImage(asset: Asset): MediaEntry {
    const entry = createEntry(asset)
    this.images.set(asset.id, entry)
    this.track(asset.id, entry, this.loadImage(entry))
    return entry
  }

  private async loadImage(entry: MediaEntry) {
    const blob = await this.bytes(entry.asset)
    const drawn = blob.type === 'image/svg+xml'
    if (await isTooLarge(blob)) throw new Error('This picture is too large to open')
    const source = drawn
      ? await rasterise(blob, entry.asset)
      : await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'default' })
    const { width, height } = source
    const bitmap = await this.fitted(source)
    const t = entry.texture
    t.image = bitmap as unknown as HTMLImageElement
    t.colorSpace = THREE.SRGBColorSpace
    t.flipY = false
    t.generateMipmaps = true
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.magFilter = THREE.LinearFilter
    t.anisotropy = this.maxAnisotropy
    // The graphics card has it from then on. A second copy of a large picture would take up to 256 MB.
    t.onUpdate = () => {
      t.image = { width: bitmap.width, height: bitmap.height } as HTMLImageElement
      t.onUpdate = null
      if (bitmap instanceof ImageBitmap) bitmap.close()
    }
    t.needsUpdate = true
    entry.width = width
    entry.height = height
    entry.ready = true
    this.measure(entry, bitmap)
  }

  /** A long page is shortened to what the device can hold. Its width, and with it most of the sharpness of text, stays. */
  private async fitted(source: ImageBitmap | HTMLCanvasElement): Promise<ImageBitmap | HTMLCanvasElement> {
    const { width, height } = source
    if (Math.max(width, height) <= this.maxSize) return source
    const small = await createImageBitmap(source, {
      premultiplyAlpha: 'none',
      resizeWidth: Math.min(width, this.maxSize),
      resizeHeight: Math.min(height, this.maxSize),
      resizeQuality: 'high',
    })
    if (source instanceof ImageBitmap) source.close()
    return small
  }

  private video(asset: Asset, slot: string): VideoEntry {
    const key = `${asset.id}|${this.lane}|${this.screens.get(slot)?.place ?? slot}`
    const hit = this.videos.get(key)
    if (hit) return hit
    let measured = 0
    const clip = new Clip({
      renderer: this.renderer,
      unpacker: this.unpacker,
      anisotropy: this.maxAnisotropy,
      onFrame: this.onChange,
      onUpload: (image) => {
        // Reading pixels back costs a few milliseconds, and glow is too soft to need every frame.
        const now = performance.now()
        if (!this.offline && this.clock.playing && now - measured < MEASURE_EVERY) return
        measured = now
        this.measure(entry, image)
      },
    })
    const entry: VideoEntry = { ...createEntry(asset), video: clip.element, clip, used: this.frame, shown: this.moment }
    this.videos.set(key, entry)
    this.track(
      key,
      entry,
      this.bytes(asset)
        .then((blob) => clip.load(blob, asset.duration))
        .then(() => {
          clip.update()
          adopt(entry)
        }),
    )
    return entry
  }

  private measure(entry: MediaEntry, image: CanvasImageSource) {
    this.scratch.clearRect(0, 0, 8, 8)
    this.scratch.drawImage(image, 0, 0, 8, 8)
    const { data } = this.scratch.getImageData(0, 0, 8, 8)
    const c = new THREE.Color()
    entry.average.setRGB(0, 0, 0)
    for (let i = 0; i < data.length; i += 4) {
      entry.average.add(c.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace))
    }
    entry.average.multiplyScalar(1 / 64)
  }

  /** Lets go of the playheads that have been unused the longest. */
  private trim() {
    if (this.videos.size <= MAX_CLIPS) return
    const idle = [...this.videos].filter(([, e]) => e.used < this.frame - 1).sort((a, b) => a[1].used - b[1].used)
    for (const [key, e] of idle.slice(0, this.videos.size - MAX_CLIPS)) this.release(key, e)
  }

  private release(key: string, entry: VideoEntry) {
    entry.clip.dispose()
    this.videos.delete(key)
    this.pending.delete(key)
  }

  dispose() {
    for (const e of this.images.values()) e.texture.dispose()
    for (const [key, e] of this.videos) this.release(key, e)
    this.images.clear()
    this.unpacker.dispose()
  }
}

const createEntry = (asset: Asset): MediaEntry => ({
  asset,
  texture: new THREE.Texture(),
  width: asset.width || 1,
  height: asset.height || 1,
  ready: false,
  failed: false,
  average: new THREE.Color(0.02, 0.02, 0.02),
})

/** Points the entry at the picture its clip shows now. */
function adopt(entry: VideoEntry) {
  const { clip } = entry
  if (!clip.texture) return
  entry.texture = clip.texture
  entry.width = clip.width
  entry.height = clip.height
  entry.ready = true
}

async function rasterise(blob: Blob, asset: Asset): Promise<HTMLCanvasElement> {
  const img = await openPicture(blob)
  const w = asset.width || img.naturalWidth || 1024
  const h = asset.height || img.naturalHeight || 1024
  const k = Math.min(Math.max(1, 2048 / Math.max(w, h)), Math.sqrt(MOST_PIXELS / (w * h)))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k))
  c.height = Math.max(1, Math.round(h * k))
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c
}
