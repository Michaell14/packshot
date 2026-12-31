import * as THREE from 'three'
import type { Engine, View } from '../engine'
import { Fullscreen, makeTarget, seldom } from '../pipeline/fullscreen'
import type { Rect } from '../pipeline/pipeline'
import { gpuDone, Pacer } from './pacing'

/** A finished picture in memory: sRGB, straight alpha, rows from the top. */
export interface Pixels {
  width: number
  height: number
  data: Uint8ClampedArray<ArrayBuffer>
  /** Every pixel is solid, so formats can leave alpha out. */
  opaque: boolean
}

/** Samples of a film without motion blur. Each frame stands still, they only smooth its edges. */
export const SHARP = 4

/** Bytes per trip from the GPU. */
const BAND = 1 << 25

/** Copies the first `rows` rows of an 8-bit target, starting at the bottom, without stalling the GPU. */
export async function readBytes(
  renderer: THREE.WebGLRenderer,
  source: THREE.WebGLRenderTarget,
  rows: number,
  out: Uint8Array | Uint8ClampedArray,
) {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const stride = source.width * 4
  const step = Math.min(rows, Math.max(1, Math.floor(BAND / stride)))
  const buffer = gl.createBuffer()
  try {
    for (let y = 0; y < rows; y += step) {
      const n = Math.min(step, rows - y)
      renderer.setRenderTarget(source)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
      if (y === 0) gl.bufferData(gl.PIXEL_PACK_BUFFER, step * stride, gl.STREAM_READ)
      gl.readPixels(0, y, source.width, n, gl.RGBA, gl.UNSIGNED_BYTE, 0)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
      await gpuDone(gl)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out, y * stride, n * stride)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    }
  } finally {
    gl.deleteBuffer(buffer)
  }
}

/** Reads a picture, top row first. Leaves alpha premultiplied. */
export async function readPixels(renderer: THREE.WebGLRenderer, source: THREE.WebGLRenderTarget) {
  const { width, height } = source
  const stride = width * 4
  const data = new Uint8ClampedArray(stride * height)
  await readBytes(renderer, source, height, data)
  const row = new Uint8ClampedArray(stride)
  for (let top = 0, end = height - 1; top < end; top++, end--) {
    row.set(data.subarray(top * stride, (top + 1) * stride))
    data.copyWithin(top * stride, end * stride, (end + 1) * stride)
    data.set(row, end * stride)
  }
  return { width, height, data }
}

/** Turns premultiplied alpha into straight alpha in place. */
export function straighten(data: Uint8ClampedArray) {
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i]
    if (a === 255) continue
    const k = a ? 255 / a : 0
    data[i - 3] *= k
    data[i - 2] *= k
    data[i - 1] *= k
  }
}

/** Puts front layers, drawn on a reduced frame, over a tile that is still sharp. */
const MERGE = /* glsl */ `
uniform sampler2D tTile;
uniform sampler2D tUnder;
uniform sampler2D tOver;
uniform vec4 uPlace;
void main() {
  vec2 uv = vUv * uPlace.xy + uPlace.zw;
  vec4 over = texture(tOver, uv);
  vec4 change = abs(over - texture(tUnder, uv)) * 255.0;
  float amount = smoothstep(0.5, 2.5, max(max(change.r, change.g), max(change.b, change.a)));
  outColor = mix(texture(tTile, vUv), over, amount);
}
`

export interface CaptureOptions {
  samples: number
  /** Light directions in shadows on the ground. As many as the samples deserve by default. */
  directions?: number
  signal?: AbortSignal
  onProgress?(done: number): void
  /** Receives small pictures of the frame while it gets finer. Frames made in several pieces have none. */
  onPicture?(picture: OffscreenCanvas): void
  /** Overrides how much is developed at once. For tests and small GPUs. */
  tilePixels?: number
}

/**
 * Renders one moment at the size given to `beginOffline` and reads it back.
 * Any size works: frames that do not fit the GPU are put together in memory.
 */
export async function capture(
  engine: Engine,
  view: View,
  width: number,
  height: number,
  { samples, directions, signal, onProgress, onPicture, tilePixels }: CaptureOptions,
): Promise<Pixels> {
  const { renderer, maxFrame } = engine
  const pacer = new Pacer(renderer.getContext() as WebGL2RenderingContext, signal)
  const k = Math.min(1, maxFrame / Math.max(width, height))
  const target = makeTarget(Math.round(width * k), Math.round(height * k), { type: THREE.UnsignedByteType })
  const tiles: { rect: Rect; data: Uint8Array }[] = []
  const thumbnails = onPicture && new Thumbnails(renderer, width, height)
  let drafted = false
  try {
    await engine.seek(view)
    signal?.throwIfAborted()
    const steps = engine.render(view, {
      samples,
      directions,
      target,
      tilePixels,
      onTile(rect, piece) {
        const data = new Uint8Array(rect.w * rect.h * 4)
        renderer.readRenderTargetPixels(piece, 0, 0, rect.w, rect.h, data)
        tiles.push({ rect, data })
      },
      ...(onPicture && {
        onDraft: () => {
          drafted = true
        },
      }),
    })
    for (const done of steps) {
      onProgress?.(done)
      if (drafted) onPicture!(await thumbnails!.take(target.texture))
      drafted = false
      await pacer.step()
    }
    const pixels = tiles.length
      ? assemble(engine, width, height, tiles, target.texture)
      : await readPixels(renderer, target)
    signal?.throwIfAborted()
    let opaque = true
    for (let i = 3; i < pixels.data.length && opaque; i += 4) opaque = pixels.data[i] === 255
    if (!opaque) straighten(pixels.data)
    return { ...pixels, opaque }
  } finally {
    // One that is still drawn to when it is thrown away would be made anew by whoever returns to it.
    renderer.setRenderTarget(null)
    thumbnails?.dispose()
    target.dispose()
  }
}

function assemble(
  { renderer, underLayers }: Engine,
  width: number,
  height: number,
  tiles: { rect: Rect; data: Uint8Array }[],
  over: THREE.Texture,
) {
  const data = new Uint8ClampedArray(width * height * 4)
  const merge = new Fullscreen(MERGE, {
    tTile: { value: null as THREE.Texture | null },
    tUnder: { value: underLayers },
    tOver: { value: over },
    uPlace: { value: new THREE.Vector4() },
  })
  const out = makeTarget(4, 4, { type: THREE.UnsignedByteType })
  for (const { rect, data: tile } of tiles) {
    const texture = new THREE.DataTexture(tile, rect.w, rect.h)
    texture.needsUpdate = true
    merge.uniforms.tTile.value = texture
    merge.uniforms.uPlace.value.set(rect.w / width, rect.h / height, rect.x / width, rect.y / height)
    out.setSize(rect.w, rect.h)
    merge.render(renderer, out)
    renderer.readRenderTargetPixels(out, 0, 0, rect.w, rect.h, tile)
    texture.dispose()
    for (let y = 0; y < rect.h; y++) {
      const row = tile.subarray(y * rect.w * 4, (y + 1) * rect.w * 4)
      data.set(row, ((height - 1 - rect.y - y) * width + rect.x) * 4)
    }
  }
  out.dispose()
  merge.dispose()
  return { width, height, data }
}

const COPY = /* glsl */ `
uniform sampler2D tFrame;
void main() { outColor = texture(tFrame, vUv); }
`

/** Makes small pictures of finished frames to show while an export runs. */
export class Thumbnails {
  private pass = seldom(new Fullscreen(COPY, { tFrame: { value: null as THREE.Texture | null } }))
  private target: THREE.WebGLRenderTarget

  constructor(
    private renderer: THREE.WebGLRenderer,
    width: number,
    height: number,
    edge = 720,
  ) {
    const k = Math.min(1, edge / Math.max(width, height))
    const size = [width, height].map((v) => Math.max(1, Math.round(v * k)))
    this.target = makeTarget(size[0], size[1], { type: THREE.UnsignedByteType })
  }

  async take(frame: THREE.Texture): Promise<OffscreenCanvas> {
    this.pass.uniforms.tFrame.value = frame
    this.pass.render(this.renderer, this.target)
    const { width, height, data } = await readPixels(this.renderer, this.target)
    straighten(data)
    const canvas = new OffscreenCanvas(width, height)
    canvas.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0)
    return canvas
  }

  dispose() {
    this.target.dispose()
    this.pass.dispose()
  }
}
