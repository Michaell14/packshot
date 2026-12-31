/** Seeded randomness, so every build of a screen is identical. */

export function random(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
export const mix = (a, b, t) => a + (b - a) * t
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Gradient noise in -1..1 with continuous second derivatives. */
export function createNoise(seed) {
  const next = random(seed)
  const perm = new Uint8Array(512)
  const gx = new Float64Array(256)
  const gy = new Float64Array(256)
  const order = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  for (let i = 0; i < 512; i++) perm[i] = order[i & 255]
  for (let i = 0; i < 256; i++) {
    const a = next() * Math.PI * 2
    gx[i] = Math.cos(a)
    gy[i] = Math.sin(a)
  }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10)
  const noise = (x, y) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const fx = x - xi
    const fy = y - yi
    const X = xi & 255
    const Y = yi & 255
    const a = perm[perm[X] + Y]
    const b = perm[perm[X + 1] + Y]
    const c = perm[perm[X] + Y + 1]
    const d = perm[perm[X + 1] + Y + 1]
    const u = fade(fx)
    const v = fade(fy)
    const top = mix(gx[a] * fx + gy[a] * fy, gx[b] * (fx - 1) + gy[b] * fy, u)
    const bottom = mix(gx[c] * fx + gy[c] * (fy - 1), gx[d] * (fx - 1) + gy[d] * (fy - 1), u)
    return mix(top, bottom, v) * 1.42
  }
  const fbm = (x, y, octaves = 4, gain = 0.5) => {
    let sum = 0
    let amp = 1
    let f = 1
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x * f + i * 17.3, y * f - i * 9.1)
      amp *= gain
      f *= 2.03
    }
    return sum
  }
  return { noise, fbm }
}
