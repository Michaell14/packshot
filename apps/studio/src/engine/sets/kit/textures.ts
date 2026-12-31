import * as THREE from 'three'
import { publicUrl } from '../../../lib/paths'
import { random } from './noise'

/** Reads per lookup at a glancing angle, at rest and while things move. */
const SHARP = 16
const QUICK = 4

function tiling<T extends THREE.Texture>(t: T, sharp = SHARP): T {
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true
  // Ground is mostly seen at a glancing angle. three lowers this to what the GPU offers.
  t.anisotropy = sharp
  t.needsUpdate = true
  return t
}

/**
 * Textures shared by all sets. Decoded images stay in memory so switching
 * back is instant, but only surfaces in use occupy the GPU.
 */
class TextureCache {
  private loader = new THREE.TextureLoader()
  private pending = new Map<string, Promise<THREE.Texture>>()
  private ready = new Map<string, THREE.Texture>()
  private users = new Map<THREE.Texture, number>()
  /** Limit of textures on the GPU, where it is not the one they were made with. */
  private limits = new WeakMap<object, number>()

  load(file: string, srgb: boolean, sharp?: number): Promise<THREE.Texture> {
    let p = this.pending.get(file)
    if (!p) {
      p = this.loader.loadAsync(publicUrl(`textures/${file}`)).then((t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
        this.ready.set(file, tiling(t, sharp))
        return t
      })
      // A dropped connection should not blank the surface for the rest of the session.
      p.catch(() => this.pending.delete(file))
      this.pending.set(file, p)
    }
    return p
  }

  get(file: string): THREE.Texture | undefined {
    return this.ready.get(file)
  }

  retain(t: THREE.Texture) {
    this.users.set(t, (this.users.get(t) ?? 0) + 1)
  }

  release(t: THREE.Texture) {
    const left = (this.users.get(t) ?? 1) - 1
    this.users.set(t, left)
    if (left === 0) t.dispose()
  }

  /**
   * Wood, stone or cloth that fills half a frame spends more time on its
   * glancing lookups than on anything else. A frame that is replaced a moment
   * later makes do with fewer. Changing the limit costs nothing by itself.
   */
  sharpen(renderer: THREE.WebGLRenderer, fine: boolean) {
    const gl = renderer.getContext()
    const ext = gl.getExtension('EXT_texture_filter_anisotropic')
    if (!ext) return
    const most = Math.min(fine ? SHARP : QUICK, renderer.capabilities.getMaxAnisotropy())
    for (const [t, users] of this.users) {
      const limit = Math.min(most, t.anisotropy)
      const handle = (renderer.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture
      if (!users || !handle || (this.limits.get(handle) ?? t.anisotropy) === limit) continue
      this.limits.set(handle, limit)
      renderer.state.bindTexture(gl.TEXTURE_2D, handle)
      gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, limit)
    }
  }
}

export const textures = new TextureCache()

/** Packs a periodic height field into slopes and, in blue, roughness. */
function detailFrom(n: number, height: Float32Array, slope: number, rough: (h: number, i: number) => number): THREE.DataTexture {
  const data = new Uint8Array(n * n * 4)
  const at = (x: number, y: number) => height[((y + n) % n) * n + ((x + n) % n)]
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * slope
      const dy = (at(x, y - 1) - at(x, y + 1)) * slope
      const l = Math.hypot(dx, dy, 1)
      const i = (y * n + x) * 4
      data[i] = (dx / l) * 127 + 128
      data[i + 1] = (dy / l) * 127 + 128
      data[i + 2] = Math.min(1, Math.max(0, rough(at(x, y), y * n + x))) * 255
      data[i + 3] = 255
    }
  }
  return tiling(new THREE.DataTexture(data, n, n))
}

/** Adds periodic value noise with `cx` by `cy` cells to `out`. */
function addNoise(out: Float32Array, n: number, cx: number, cy: number, amount: number, rand: () => number) {
  const grid = Float32Array.from({ length: cx * cy }, () => rand() * 2 - 1)
  const ease = (t: number) => t * t * (3 - 2 * t)
  for (let y = 0; y < n; y++) {
    const v = (y / n) * cy
    const y0 = Math.floor(v)
    const fy = ease(v - y0)
    for (let x = 0; x < n; x++) {
      const u = (x / n) * cx
      const x0 = Math.floor(u)
      const fx = ease(u - x0)
      const g = (i: number, j: number) => grid[(j % cy) * cx + (i % cx)]
      const top = g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx
      const bottom = g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx
      out[y * n + x] += (top * (1 - fy) + bottom * fy) * amount
    }
  }
}

function once<T>(make: () => T): () => T {
  let value: T | undefined
  return () => (value ??= make())
}

/** Fine tooth of paint, paper and sandblasted glass. */
export const grainDetail = once(() => {
  const n = 256
  const h = new Float32Array(n * n)
  const rand = random(11)
  for (const [cells, amount] of [
    [256, 0.5],
    [120, 0.5],
    [48, 0.35],
  ])
    addNoise(h, n, cells, cells, amount, rand)
  return detailFrom(n, h, 1.4, (v) => 0.96 + v * 0.06)
})

/** Hairlines along U, a few of them deeper than the rest. */
export const brushedDetail = once(() => {
  const n = 1024
  const h = new Float32Array(n * n)
  const rand = random(23)
  for (const [along, across, amount] of [
    [3, 1024, 0.45],
    [7, 512, 0.4],
    [5, 170, 0.22],
    [2, 40, 0.12],
  ])
    addNoise(h, n, along, across, amount, rand)
  return detailFrom(n, h, 1.6, (v) => 0.62 + v * 0.22)
})

/**
 * Satin weave: threads along U float over four and dive under the fifth, each
 * row shifted by two or three against the next so that the dives never line up
 * into a grid. A thread is a sixth of a millimetre wide. From further away
 * only the folds are left, which is how one tells satin from coarser cloth.
 */
export const satinDetail = once(() => {
  const n = 1024
  const threads = 200
  const h = new Float32Array(n * n)
  const yarn = new Float32Array(n * n)
  const rand = random(31)
  addNoise(yarn, n, 6, threads, 0.6, rand)
  addNoise(yarn, n, 40, threads, 0.4, rand)
  const shift = new Uint8Array(threads)
  for (let i = 1; i < threads; i++) shift[i] = (shift[i - 1] + (rand() < 0.5 ? 2 : 3)) % 5
  for (let y = 0; y < n; y++) {
    const v = (y / n) * threads
    const row = Math.floor(v)
    const across = Math.sin((v - row) * Math.PI)
    for (let x = 0; x < n; x++) {
      const u = ((x / n) * threads + shift[row]) % 5
      const dive = u < 1 ? Math.sin(u * Math.PI) : 0
      const i = y * n + x
      h[i] = Math.sqrt(across) * (1 - 0.5 * dive) + 0.25 * yarn[i]
      yarn[i] = 0.5 + 0.1 * yarn[i] - 0.06 * dive - 0.1 * (1 - across)
    }
  }
  return detailFrom(n, h, 0.9, (_, i) => yarn[i])
})
