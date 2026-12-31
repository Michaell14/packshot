import * as THREE from 'three'
import { fbm, noise, random, shatter, smoothstep } from './noise'

export interface BoulderShape {
  /** Radius of the circle on top that must stay level. */
  flat: number
  /** Half sizes at the widest point. */
  wide: number
  deep: number
  /** Distance from the level top down to the floor. */
  drop: number
}

const AROUND = 360
const DOWN = 72
const CROWN = 26

interface Break {
  n: THREE.Vector3
  d: number
}
interface Bite {
  at: THREE.Vector3
  radius: number
}

/** Planes along which the block came off its bed, big ones first. Sizes are relative to the block. */
function breaks(): Break[] {
  const rand = random(77)
  const sides = 9
  const large = Array.from({ length: sides }, (_, i) => {
    const a = ((i + 0.7 * (rand() - 0.5)) / sides) * Math.PI * 2
    const lean = 0.1 + 0.3 * (rand() - 0.5)
    return { n: new THREE.Vector3(Math.cos(a), lean, Math.sin(a)).normalize(), d: 0.93 + 0.1 * (rand() - 0.5) }
  })
  // Smaller ones take off what the large ones left standing: corners, and the foot.
  const small = Array.from({ length: 16 }, () => {
    const a = rand() * Math.PI * 2
    return { n: new THREE.Vector3(Math.cos(a), 1.3 * (rand() - 0.62), Math.sin(a)).normalize(), d: 1.02 + 0.09 * rand() }
  })
  return [...large, ...small]
}

/** Shell-shaped scars left by blows, most of them along the upper edge. */
function bites(planes: Break[], drop: number): Bite[] {
  const rand = random(5)
  return Array.from({ length: 34 }, (_, i) => {
    const a = i * 2.39996 + rand() * 0.6
    const y = i % 3 ? -0.16 * drop * rand() ** 2 : -drop * rand()
    const radius = 0.14 + 0.34 * rand() ** 2
    const depth = radius * (0.1 + 0.16 * rand())
    const out = reach(planes, [], a, y) + radius - depth
    return { at: new THREE.Vector3(Math.cos(a) * out, y + radius * 0.3 * rand(), Math.sin(a) * out), radius }
  })
}

/** Distance from the axis to the surface at height `y` in direction `a`. */
function reach(planes: Break[], scars: Bite[], a: number, y: number): number {
  const c = Math.cos(a)
  const s = Math.sin(a)
  let r = Number.POSITIVE_INFINITY
  for (const { n, d } of planes) {
    const along = n.x * c + n.z * s
    if (along > 0.05) r = Math.min(r, (d - n.y * y) / along)
  }
  for (const { at, radius } of scars) {
    const along = at.x * c + at.z * s
    const off = at.x * at.x + at.z * at.z + (y - at.y) ** 2 - radius * radius
    const h = along * along - off
    if (h > 0 && along > 0) r = Math.min(r, along - Math.sqrt(h))
  }
  return r
}

/**
 * A block of stone as it comes out of a quarry: a few large breaks, scars
 * from blows along the rim, small broken faces all over, and a level top. Up
 * close that is level to a millimetre, so a device touches it in a few places.
 *
 * It is built around its axis with one ring of vertices exactly on the rim,
 * so that edge stays sharp and every chip shows in the outline.
 */
export function boulder({ flat, wide, deep, drop }: BoulderShape): THREE.BufferGeometry {
  // Worked out for a round block and then stretched, in units of its size.
  const size = Math.min(wide, 2.6)
  const planes = breaks().map(({ n, d }) => ({ n, d: d * wide }))
  const scars = bites(planes, drop)
  const rows = CROWN + DOWN + 2
  const count = rows * AROUND
  const position = new Float32Array(count * 3)
  const occlusion = new Float32Array(count * 2).fill(1)
  const squash = deep / wide

  const outward = (a: number, y: number) => {
    let r = reach(planes, scars, a, y)
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    const bed = noise(x * 0.3, y * 7 + noise(x * 0.9, z * 0.9) * 1.2, z * 0.3)
    const wear =
      0.045 * shatter(x * 2.6, y * 3.4, z * 2.6) +
      0.02 * shatter(x * 7 + 3, y * 9, z * 7) +
      0.05 * fbm(x * 1.1, y * 1.3, z * 1.1, 4) +
      0.016 * bed
    r += wear * Math.sqrt(size)
    return { r: Math.max(r, flat * 1.04), wear }
  }

  for (let i = 0; i < AROUND; i++) {
    const a = (i / AROUND) * Math.PI * 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    const put = (row: number, r: number, y: number, open: number) => {
      const k = row * AROUND + i
      position.set([c * r, y, s * r * squash], k * 3)
      occlusion[k * 2] = open
    }
    const rim = outward(a, -0.012).r
    for (let j = 0; j <= CROWN; j++) {
      // Rings crowd towards the rim, where the level gives way to weathered stone.
      const t = 1 - (1 - j / CROWN) ** 2.2
      const r = (rim - 0.012) * t
      const x = c * r
      const z = s * r
      const loose = smoothstep(flat * 1.01, flat * 1.01 + Math.max(0.12, (rim - flat) * 0.8), Math.hypot(x, z * squash))
      const relief = 0.03 * shatter(x * 2.2, 1.7, z * 2.2) + 0.05 * fbm(x * 1.4, 3.1, z * 1.4, 4) - 0.022
      const uneven = 0.012 * fbm(x * 5.3, 8.2, z * 5.3, 3) - 0.001
      put(j, r, Math.min(0.003, uneven) * (1 - loose) + Math.min(0, relief) * loose, 1)
    }
    const crown = position[(CROWN * AROUND + i) * 3 + 1]
    for (let j = 0; j <= DOWN; j++) {
      const t = j / DOWN
      const y = crown - 0.012 - (drop + crown - 0.012) * t ** 1.15
      const { r, wear } = outward(a, y)
      // A little earth and shade gathers at the foot and in the hollows.
      const low = smoothstep(-drop, -drop * 0.55, y)
      put(CROWN + 1 + j, r, y, (1 - 0.4 * smoothstep(0.01, -0.05, wear)) * (0.45 + 0.55 * low))
    }
  }

  const index: number[] = []
  for (let row = 0; row < rows - 1; row++) {
    for (let i = 0; i < AROUND; i++) {
      const a = row * AROUND + i
      const b = row * AROUND + ((i + 1) % AROUND)
      if (row > 0) index.push(a, b, b + AROUND)
      index.push(a, b + AROUND, a + AROUND)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
  g.setAttribute('occlusion', new THREE.BufferAttribute(occlusion, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
