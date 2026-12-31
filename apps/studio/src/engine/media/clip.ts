import * as THREE from 'three'
import { Fullscreen, makeTarget } from '../pipeline/fullscreen'
import { FrameDecoder, type Turn, turnOf } from './decoder'
import { FRAME_NUDGE } from './timing'
import { isWebKit } from './webkit'

/** Up to this drift the video is left alone. Beyond it the speed bends until it is back in step. */
const DRIFT = 0.015
/** Past this many seconds a seek is less visible than catching up. */
const LOST = 0.25

/**
 * Firefox turns a recording on the page, but hands over its frames the way they are stored. A browser whose frames know
 * how they are to be turned hands them over upright.
 */
const leavesTurns = () =>
  'mozInnerScreenX' in globalThis && !(typeof VideoFrame === 'function' && 'rotation' in VideoFrame.prototype)

/** Milliseconds until the element has had its chance with a file. The decoder reads it then. */
const PATIENCE = 20_000

/**
 * Turns a video frame into a mipmapped texture that filters in linear light.
 * Browsers upload video to plain RGBA8 on the GPU but to sRGB formats through
 * the CPU, so the colour conversion is a draw call instead.
 */
const UNPACK = /* glsl */ `
uniform sampler2D tFrame;
uniform int uTurns;
uniform bool uFlip;
void main() {
  vec2 uv = uFlip ? vec2(1.0 - vUv.x, vUv.y) : vUv;
  if (uTurns == 1) uv = vec2(uv.y, 1.0 - uv.x);
  if (uTurns == 2) uv = 1.0 - uv;
  if (uTurns == 3) uv = vec2(1.0 - uv.y, uv.x);
  vec4 c = texture(tFrame, uv);
  outColor = vec4(mix(c.rgb / 12.92, pow((c.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, c.rgb)), c.a);
}
`

export function createUnpacker() {
  return new Fullscreen(UNPACK, {
    tFrame: { value: null as THREE.Texture | null },
    uTurns: { value: 0 },
    uFlip: { value: false },
  })
}

export interface ClipHost {
  renderer: THREE.WebGLRenderer
  unpacker: ReturnType<typeof createUnpacker>
  anisotropy: number
  /** The element has a new picture to show. */
  onFrame(): void
  /** Called with every picture on its way to the GPU. */
  onUpload(image: HTMLVideoElement | VideoFrame): void
}

/**
 * One playhead on one video. In the editor a media element follows the project
 * clock. During export frames are decoded one by one, so each is exact.
 */
export class Clip {
  readonly element = document.createElement('video')
  duration = 0
  width = 1
  height = 1
  private frame = new THREE.VideoFrameTexture()
  private target: THREE.WebGLRenderTarget | null = null
  private blob: Blob | null = null
  private decoder: Promise<FrameDecoder | null> | null = null
  /** The element cannot play this file, so the decoder also serves the editor. */
  private decodeOnly = false
  /** What the browser leaves undone with the pictures of the element. */
  private turn: Turn | null = null
  private wanted: number | null = null
  /** The element presented a frame the texture does not have yet. */
  private fresh = false
  private shown: unknown = null
  private callback = 0
  private chasing = false
  private disposed = false

  constructor(private host: ClipHost) {
    // Rows run from the top, like those of images.
    this.frame.flipY = false
    const v = this.element
    v.crossOrigin = 'anonymous'
    v.muted = true
    v.playsInline = true
    v.preload = 'auto'
    v.onseeked = () => {
      if (this.wanted !== null && Math.abs(this.wanted - v.currentTime) > 1e-3) v.currentTime = this.wanted
      else this.wanted = null
      this.present()
    }
  }

  get texture(): THREE.Texture | undefined {
    return this.target?.texture
  }

  /** `known` is the length measured on import, for recordings whose file does not say. */
  async load(blob: Blob, known: number) {
    const v = this.element
    const plays = await new Promise<boolean>((ok) => {
      const limit = setTimeout(ok, PATIENCE, false)
      const tell = (works: boolean) => () => {
        clearTimeout(limit)
        ok(works)
      }
      v.onloadeddata = tell(true)
      v.onerror = tell(false)
      v.src = URL.createObjectURL(blob)
      // An iPhone fetches no more of a recording than its length, until it is told to.
      if (isWebKit()) v.load()
    })
    if (this.disposed) return
    this.blob = blob
    if (plays) {
      if (leavesTurns()) this.turn = await turnOf(blob)
      if (this.disposed) return
      this.duration = Number.isFinite(v.duration) ? v.duration : known
      if (!this.duration) this.duration = (await this.open())?.duration ?? 0
      this.watch()
      this.fresh = true
    } else {
      this.decodeOnly = true
      const decoder = await this.open()
      if (!decoder) throw v.error ?? new Error('Unknown video format')
      this.duration = decoder.duration
      await this.show(0)
    }
  }

  private open(): Promise<FrameDecoder | null> {
    return (this.decoder ??= this.blob ? FrameDecoder.open(this.blob) : Promise.resolve(null))
  }

  /** Hears about every new picture, whether from playback or a finished seek. */
  private watch() {
    const v = this.element
    if (!('requestVideoFrameCallback' in v)) return
    const next = () => {
      this.present()
      this.callback = v.requestVideoFrameCallback(next)
    }
    this.callback = v.requestVideoFrameCallback(next)
  }

  private present() {
    this.fresh = true
    this.host.onFrame()
  }

  /* ------------------------------------------------------------- editor */

  /** Keeps the element at source time `time`. A `speed` of 0 is a still. */
  follow(time: number, speed: number, loop: boolean) {
    if (this.decodeOnly) {
      void this.chase(time)
      return
    }
    const v = this.element
    // Native looping has no seam. It always restarts at zero, so trimmed loops seek instead.
    v.loop = loop
    if (speed > 0) {
      let drift = time - v.currentTime
      if (loop) drift -= Math.round(drift / this.duration) * this.duration
      const off = Math.abs(drift)
      if (off > LOST) this.seek(time)
      const bend = off > DRIFT && !v.seeking ? Math.min(1.25, Math.max(0.8, 1 + drift * 3)) : 1
      const rate = Math.round(Math.min(16, Math.max(0.0625, speed * bend)) * 100) / 100
      if (v.playbackRate !== rate) v.playbackRate = rate
      if (v.paused && !v.ended) v.play().catch(() => {})
      if (!('requestVideoFrameCallback' in v)) this.fresh = true
    } else {
      this.rest()
      if (Math.abs(time + FRAME_NUDGE - v.currentTime) > 1e-3) this.seek(time + FRAME_NUDGE)
    }
  }

  rest() {
    if (!this.element.paused) this.element.pause()
  }

  /**
   * For the press that starts the film. An iPhone that saves power refuses to play what no press has ever played, and
   * `follow` comes too late for that.
   */
  wake() {
    const v = this.element
    if (!isWebKit() || this.decodeOnly || !v.paused) return
    v.play().catch(() => {})
    v.pause()
  }

  private seek(time: number) {
    this.wanted = Math.min(time, this.duration)
    // Seeks do not queue. `onseeked` picks up the latest wish.
    if (!this.element.seeking) this.element.currentTime = this.wanted
  }

  /** `follow` for files only the decoder can read. Skips moments it is too slow for. */
  private async chase(time: number) {
    this.wanted = time
    if (this.chasing) return
    this.chasing = true
    let done = Number.NaN
    while (this.wanted !== null && this.wanted !== done && !this.disposed) {
      done = this.wanted
      if (await this.show(done)) this.host.onFrame()
    }
    this.chasing = false
  }

  /** Uploads the element's picture when it changed. Returns whether it did. */
  update(): boolean {
    const v = this.element
    if (!this.fresh || this.decodeOnly || v.readyState < 2) return false
    this.fresh = false
    this.shown = null
    const { turns, flip, width, height } = this.turn ?? { turns: 0, flip: false, width: v.videoWidth, height: v.videoHeight }
    this.width = width
    this.height = height
    this.upload(v, turns, flip)
    return true
  }

  /* ------------------------------------------------------------- export */

  /** Loads the exact frame for source time `time`. Returns false when it is already there. */
  async show(time: number): Promise<boolean> {
    const decoder = await this.open()
    if (this.disposed) return false
    if (!decoder) {
      await this.settle(time)
      this.fresh = true
      return this.update()
    }
    const sample = await decoder.at(time)
    if (!sample || sample === this.shown || this.disposed) return false
    this.shown = sample
    this.width = sample.displayWidth
    this.height = sample.displayHeight
    const frame = sample.toVideoFrame()
    this.upload(frame, sample.rotation / 90, sample.flip)
    frame.close()
    return true
  }

  /** Fallback for codecs only the media element can decode. */
  private async settle(time: number) {
    const v = this.element
    this.rest()
    this.wanted = null
    const t = Math.min(time + FRAME_NUDGE, this.duration)
    if (Math.abs(v.currentTime - t) < 1e-4 && !v.seeking) return
    await new Promise<void>((ok) => {
      const done = () => {
        clearTimeout(limit)
        v.removeEventListener('seeked', done)
        ok()
      }
      const limit = setTimeout(done, 5000)
      v.addEventListener('seeked', done)
      v.currentTime = t
    })
  }

  /** Frees the decoder and the frames it holds. The next `show` opens it again. */
  async release() {
    const { decoder } = this
    if (this.decodeOnly || !decoder) return
    this.shown = null
    this.decoder = null
    ;(await decoder)?.dispose()
  }

  /** Back to the editor: shows the element's picture again. */
  async endExport() {
    if (this.decodeOnly) return
    this.fresh = true
    await this.release()
  }

  /* ---------------------------------------------------------------- gpu */

  private upload(image: HTMLVideoElement | VideoFrame, turns: number, flip: boolean) {
    const { width, height } = this
    const { renderer, unpacker, anisotropy } = this.host
    if (!this.target) {
      this.target = makeTarget(width, height, {
        type: THREE.UnsignedByteType,
        colorSpace: THREE.SRGBColorSpace,
        minFilter: THREE.LinearMipmapLinearFilter,
        generateMipmaps: true,
        anisotropy,
      })
    }
    this.target.setSize(width, height)
    this.frame.image = image as unknown as HTMLVideoElement
    this.frame.needsUpdate = true
    const u = unpacker.uniforms
    u.tFrame.value = this.frame
    u.uTurns.value = turns
    u.uFlip.value = flip
    // Media is often asked for in the middle of someone else's pass.
    const active = renderer.getRenderTarget()
    unpacker.render(renderer, this.target)
    renderer.setRenderTarget(active)
    // Bumps the version, which caches compare. Render targets are never uploaded.
    this.target.texture.needsUpdate = true
    this.host.onUpload(image)
  }

  dispose() {
    this.disposed = true
    const v = this.element
    if (this.callback) v.cancelVideoFrameCallback(this.callback)
    v.onseeked = v.onerror = v.onloadeddata = null
    v.pause()
    if (v.src) URL.revokeObjectURL(v.src)
    v.removeAttribute('src')
    v.load()
    this.frame.dispose()
    this.target?.dispose()
    void this.decoder?.then((d) => d?.dispose())
  }
}
