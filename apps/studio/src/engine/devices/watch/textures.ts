import * as THREE from 'three'

/** Seeded generator, so every session renders the same surface. */
function random(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/** Tiling noise with features `size / cells` pixels wide, 0..1. */
function noise(size: number, cells: number, seed: number): Float32Array {
  const rand = random(seed)
  const grid = Float32Array.from({ length: cells * cells }, rand)
  const out = new Float32Array(size * size)
  const ease = (t: number) => t * t * (3 - 2 * t)
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells
    const y0 = Math.floor(gy)
    const ty = ease(gy - y0)
    const y1 = (y0 + 1) % cells
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells
      const x0 = Math.floor(gx)
      const tx = ease(gx - x0)
      const x1 = (x0 + 1) % cells
      const a = grid[y0 * cells + x0] * (1 - tx) + grid[y0 * cells + x1] * tx
      const b = grid[y1 * cells + x0] * (1 - tx) + grid[y1 * cells + x1] * tx
      out[y * size + x] = a * (1 - ty) + b * ty
    }
  }
  return out
}

function texture(data: Uint8Array, size: number, tile: number, srgb = false): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  // Surface coordinates are millimetres, so one repeat covers `tile` of them.
  t.repeat.setScalar(1 / tile)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** Turns heights in pixels into a normal map. */
function normals(height: Float32Array, size: number, tile: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) / 2
      const dy = (at(x, y + 1) - at(x, y - 1)) / 2
      const len = Math.hypot(dx, dy, 1)
      const i = (y * size + x) * 4
      data[i] = (0.5 - dx / len / 2) * 255
      data[i + 1] = (0.5 - dy / len / 2) * 255
      data[i + 2] = (0.5 + 0.5 / len) * 255
      data[i + 3] = 255
    }
  }
  return texture(data, size, tile)
}

const cache = new Map<string, THREE.Texture>()

function memo(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key)
  if (!t) cache.set(key, (t = make()))
  return t
}

function layered(size: number, layers: [cells: number, amount: number][], seed: number): Float32Array {
  const out = new Float32Array(size * size)
  layers.forEach(([cells, amount], k) => {
    const n = noise(size, cells, seed + k * 101)
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amount
  })
  return out
}

/** Bead-blasted metal: shallow dents a few hundredths of a millimetre wide. */
export const blastNormals = () =>
  memo('blast', () => normals(layered(512, [[200, 1.9], [120, 1.3]], 11), 512, 6))

/** Moulded elastomer: a soft, slightly leathery skin. */
export const rubberNormals = () =>
  memo('rubber', () => normals(layered(512, [[128, 1.1], [60, 1.6], [24, 1.6]], 29), 512, 7))

/* ----------------------------------------------------------------- cloth */

const CLOTH = 512
/** Millimetres covered by one repeat of a cloth. Eight yarns across, three floats along. */
const CLOTH_TILE = 5.28
const PITCH = { across: CLOTH_TILE / 8, along: CLOTH_TILE / 3 }

/** A stretch of yarn on top of the cloth. Lengths in millimetres, `lean` in radians from the length of the strap. */
interface Float {
  x: number
  y: number
  width: number
  length: number
  lean?: number
  /** Which of the colours it has. */
  yarn: number
  height?: number
}

interface Cloth {
  /** Shares of the thickness of a yarn. */
  height: Float32Array
  yarn: Uint8Array
}

/** Lays floats over a ground weave. Every yarn is a bundle of fine fibres. */
function weave(floats: Float[], seed: number): Cloth {
  const height = new Float32Array(CLOTH * CLOTH)
  const yarn = new Uint8Array(CLOTH * CLOTH)
  const fuzz = noise(CLOTH, 128, seed)
  const scale = CLOTH / CLOTH_TILE
  for (const f of floats) {
    const [cx, cy, w, l] = [f.x * scale, f.y * scale, (f.width / 2) * scale, (f.length / 2) * scale]
    const [c, s] = [Math.cos(f.lean ?? 0), Math.sin(f.lean ?? 0)]
    const rx = Math.ceil(w * Math.abs(c) + l * Math.abs(s))
    const ry = Math.ceil(l * Math.abs(c) + w * Math.abs(s))
    for (let py = Math.floor(cy) - ry; py <= cy + ry; py++) {
      for (let px = Math.floor(cx) - rx; px <= cx + rx; px++) {
        const [dx, dy] = [px - cx, py - cy]
        const along = (dy * c + dx * s) / l
        const across = (dx * c - dy * s) / w
        const e = along * along * Math.sqrt(Math.abs(along)) + across * across
        if (e >= 1) continue
        const i = ((py % CLOTH) + CLOTH) % CLOTH * CLOTH + ((px % CLOTH) + CLOTH) % CLOTH
        const fibre = Math.sin(across * 9 + along * 3) * 0.035 + (fuzz[i] - 0.5) * 0.12
        const z = (f.height ?? 1) * (Math.sqrt(1 - e) + fibre)
        if (z <= height[i]) continue
        height[i] = z
        yarn[i] = f.yarn
      }
    }
  }
  return { height, yarn }
}

/** Long floats next to each other, every other one half a step along: the body of a woven loop. */
function body(from: number, to: number): Float[] {
  const out: Float[] = []
  for (let c = from; c < to; c++) {
    for (let r = 0; r < 3; r++) {
      const y = (r + (c % 2) / 2) * PITCH.along
      out.push({ x: (c + 0.5) * PITCH.across, y, width: PITCH.across * 1.1, length: PITCH.along * 0.98, yarn: 0 })
      // The weft shows between two floats.
      const weft = { width: 0.42, length: PITCH.across * 1.2, lean: Math.PI / 2, yarn: 0, height: 0.55 }
      out.push({ x: (c + 0.5) * PITCH.across, y: y + PITCH.along / 2, ...weft })
    }
  }
  return out
}

/** Width of the bound edge, and of everything that belongs to the trim. */
const BINDING = 1.25
export const TRIM = 3.3

/**
 * Border of a woven loop: a bound edge in fine twill, then three columns of
 * thick reflective yarn. The edge of the cloth is at 0 and the cloth at
 * negative distances, so the wrap-over of the edge continues at positive ones.
 */
function trim(): Float[] {
  const at = (d: number) => (d + CLOTH_TILE) % CLOTH_TILE
  const out: Float[] = body(3, 5)
  const step = CLOTH_TILE / 16
  for (let c = 0; c < 9; c++) {
    for (let r = 0; r < 12; r++) {
      const y = ((r + (c % 2) / 2) * CLOTH_TILE) / 12
      out.push({ x: at(-BINDING + 0.12 + c * step), y, width: 0.36, length: 0.62, lean: 0.55, yarn: 1, height: 0.62 })
    }
  }
  for (const d of [0.38, 1, 1.62]) {
    for (let r = 0; r < 3; r++) {
      const x = at(-BINDING - d)
      out.push({ x, y: (r + 0.5) * PITCH.along, width: 0.58, length: PITCH.along * 0.74, yarn: 2, height: 1.15 })
      out.push({ x, y: r * PITCH.along, width: 0.5, length: 0.62, yarn: 0, height: 0.5 })
    }
  }
  return out
}

const PATTERNS = { body: () => weave(body(0, 8), 53), trim: () => weave(trim(), 97) }
export type Pattern = keyof typeof PATTERNS

const woven = new Map<Pattern, Cloth>()
function cloth(pattern: Pattern): Cloth {
  let c = woven.get(pattern)
  if (!c) woven.set(pattern, (c = PATTERNS[pattern]()))
  return c
}

export const clothNormals = (pattern: Pattern) =>
  memo(`cloth:${pattern}`, () => normals(cloth(pattern).height.map((v) => v * 15), CLOTH, CLOTH_TILE))

/** Colour of a cloth, with the gaps between yarns darkened. */
export const clothColor = (pattern: Pattern, yarns: string[]) =>
  memo(`cloth:${pattern}:${yarns}`, () => {
    const { height, yarn } = cloth(pattern)
    const data = new Uint8Array(CLOTH * CLOTH * 4)
    // Shading steps of every yarn, so the loop below is a plain lookup.
    const steps = 64
    const c = new THREE.Color()
    const table = yarns.map((color) =>
      Array.from({ length: steps }, (_, i) => {
        c.set(color).multiplyScalar(0.24 + 0.82 * (i / (steps - 1)) ** 0.9).convertLinearToSRGB()
        return [c.r, c.g, c.b].map((v) => Math.min(255, v * 255))
      }),
    )
    for (let i = 0; i < height.length; i++) {
      const rgb = table[yarn[i]][Math.min(steps - 1, Math.max(0, Math.round(height[i] * (steps - 1))))]
      data[i * 4] = rgb[0]
      data[i * 4 + 1] = rgb[1]
      data[i * 4 + 2] = rgb[2]
      data[i * 4 + 3] = 255
    }
    return texture(data, CLOTH, CLOTH_TILE, true)
  })
