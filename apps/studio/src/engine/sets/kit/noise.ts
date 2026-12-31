/** Deterministic gradient noise for procedural shapes, roughly -1..1. */

const PERMUTATION = (() => {
  const p = Uint8Array.from({ length: 256 }, (_, i) => i)
  let s = 4271
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647
    const j = s % (i + 1)
    const v = p[i]
    p[i] = p[j]
    p[j] = v
  }
  return Uint8Array.from({ length: 512 }, (_, i) => p[i & 255])
})()

const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

function slope(hash: number, x: number, y: number, z: number): number {
  const h = hash & 15
  const u = h < 8 ? x : y
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z
  return (h & 1 ? -u : u) + (h & 2 ? -v : v)
}

export function noise(x: number, y: number, z = 0.37): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const fx = x - xi
  const fy = y - yi
  const fz = z - zi
  const u = ease(fx)
  const v = ease(fy)
  const p = PERMUTATION
  const a = p[xi & 255] + (yi & 255)
  const b = p[(xi + 1) & 255] + (yi & 255)
  const corner = (row: number, k: number, dx: number, dy: number, dz: number) =>
    slope(p[(p[row & 511] + k) & 511], fx - dx, fy - dy, fz - dz)
  const layer = (dz: number) => {
    const k = (zi + dz) & 255
    const near = corner(a, k, 0, 0, dz) * (1 - u) + corner(b, k, 1, 0, dz) * u
    const far = corner(a + 1, k, 0, 1, dz) * (1 - u) + corner(b + 1, k, 1, 1, dz) * u
    return near * (1 - v) + far * v
  }
  const w = ease(fz)
  return layer(0) * (1 - w) + layer(1) * w
}

/** Noise with finer copies of itself on top. */
export function fbm(x: number, y: number, z: number, octaves: number): number {
  let sum = 0
  let gain = 0.5
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y, z) * gain
    x = x * 2.03 + 11.3
    y = y * 2.03 + 5.1
    z = z * 2.03 + 7.7
    gain *= 0.5
  }
  return sum
}

/** Broken grain: every cell is a small flat face with its own tilt, so neighbours meet in sharp creases. */
export function shatter(x: number, y: number, z: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  let nearest = Number.POSITIVE_INFINITY
  let face = 0
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (let k = -1; k <= 1; k++) {
        const h = hash(xi + i, yi + j, zi + k)
        const dx = xi + i + (h & 255) / 255 - x
        const dy = yi + j + ((h >> 8) & 255) / 255 - y
        const dz = zi + k + ((h >> 16) & 255) / 255 - z
        const d = dx * dx + dy * dy + dz * dz
        if (d >= nearest) continue
        nearest = d
        const t = (h >> 24) & 127
        face = (t / 127 - 0.5) + dx * ((t % 7) / 7 - 0.43) + dy * ((t % 11) / 11 - 0.45) + dz * ((t % 5) / 5 - 0.4)
      }
    }
  }
  return face
}

/** Repeatable whole number, positive or negative, for a cell of a grid. */
export function hash(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return h ^ (h >>> 16)
}

export const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Repeatable random numbers from 0 to 1. */
export function random(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}
