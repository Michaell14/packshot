import * as THREE from 'three'

/** Triangle work that knows nothing about devices: even subdivision, patches and strips. */

/** Next corner of the same triangle. Half-edge `h` runs from `index[h]` to `index[after(h)]`. */
const after = (h: number) => (h % 3 === 2 ? h - 2 : h + 1)

/** For every half-edge the one that runs back along it in the neighbouring triangle, or -1 at a border. */
function twins(index: number[], count: number): Int32Array {
  const first = new Int32Array(count).fill(-1)
  const next = new Int32Array(index.length)
  const twin = new Int32Array(index.length).fill(-1)
  for (let h = 0; h < index.length; h++) {
    const from = index[h]
    const to = index[after(h)]
    for (let g = first[to]; g >= 0; g = next[g]) {
      if (index[after(g)] !== from || twin[g] >= 0) continue
      twin[g] = h
      twin[h] = g
      break
    }
    next[h] = first[from]
    first[from] = h
  }
  return twin
}

/**
 * Flips edges inside flat faces until the triangles are as even as they can be
 * (Lawson's algorithm). Filling a face around small holes leaves needles
 * thousands of times longer than wide, and those sparkle once rasterised.
 */
function relax(index: number[], pos: number[], normal: number[]) {
  const twin = twins(index, pos.length / 3)
  const cotangent = (at: number, a: number, b: number) => {
    const ux = pos[a * 3] - pos[at * 3]
    const uy = pos[a * 3 + 1] - pos[at * 3 + 1]
    const uz = pos[a * 3 + 2] - pos[at * 3 + 2]
    const vx = pos[b * 3] - pos[at * 3]
    const vy = pos[b * 3 + 1] - pos[at * 3 + 1]
    const vz = pos[b * 3 + 2] - pos[at * 3 + 2]
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    return (ux * vx + uy * vy + uz * vz) / Math.max(Math.sqrt(nx * nx + ny * ny + nz * nz), 1e-9)
  }
  const coplanar = (a: number, b: number) => {
    let dot = 0
    for (let i = 0; i < 3; i++) dot += normal[a * 3 + i] * normal[b * 3 + i]
    return dot > 0.999999
  }
  const join = (g: number, h: number) => {
    twin[g] = h
    if (h >= 0) twin[h] = g
  }
  const queue = Array.from(index.keys())
  while (queue.length) {
    const ab = queue.pop()!
    const ba = twin[ab]
    if (ba < 0) continue
    const bc = after(ab)
    const ca = after(bc)
    const ad = after(ba)
    const db = after(ad)
    const [a, b, c, d] = [index[ab], index[bc], index[ca], index[db]]
    if (c === d || !coplanar(a, b) || !coplanar(a, c) || !coplanar(a, d)) continue
    if (cotangent(c, a, b) + cotangent(d, a, b) > -1e-4) continue
    // The triangles abc and bad become adc and dbc, which share the edge dc.
    const outside = [twin[ad], twin[ca], twin[db], twin[bc]]
    index[ab] = a
    index[bc] = d
    index[ca] = c
    index[ba] = d
    index[ad] = b
    index[db] = c
    join(ab, outside[0])
    join(ca, outside[1])
    join(ba, outside[2])
    join(ad, outside[3])
    join(bc, db)
    queue.push(ab, ca, ba, ad)
  }
}

/**
 * Splits long edges until none exceeds `limit`. Large flat faces need this for
 * the lens model, which moves vertices and not pixels. The rule only looks at
 * an edge, so neighbours always split it the same way.
 */
export function tessellate(g: THREE.BufferGeometry, limit = 16): THREE.BufferGeometry {
  const names = Object.keys(g.attributes)
  const data = names.map((n) => Array.from(g.getAttribute(n).array))
  const sizes = names.map((n) => g.getAttribute(n).itemSize)
  const pos = data[names.indexOf('position')]
  const normals = data[names.indexOf('normal')]
  let index = Array.from(g.getIndex()!.array)
  relax(index, pos, normals)
  /** Midpoints already made, as pairs of far end and midpoint under the lower end of the edge. */
  const middle: number[][] = []
  const split = (p: number, q: number): number => {
    const x = pos[p * 3] - pos[q * 3]
    const y = pos[p * 3 + 1] - pos[q * 3 + 1]
    const z = pos[p * 3 + 2] - pos[q * 3 + 2]
    if (x * x + y * y + z * z <= limit * limit) return -1
    const known = (middle[Math.min(p, q)] ??= [])
    const far = Math.max(p, q)
    for (let i = 0; i < known.length; i += 2) if (known[i] === far) return known[i + 1]
    const m = pos.length / 3
    data.forEach((values, k) => {
      for (let i = 0; i < sizes[k]; i++) values.push((values[p * sizes[k] + i] + values[q * sizes[k] + i]) / 2)
    })
    known.push(far, m)
    return m
  }
  for (;;) {
    const next: number[] = []
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]
      const b = index[i + 1]
      const c = index[i + 2]
      const ab = split(a, b)
      const bc = split(b, c)
      const ca = split(c, a)
      if (ab < 0 && bc < 0 && ca < 0) {
        next.push(a, b, c)
        continue
      }
      if (ab >= 0 && bc >= 0 && ca >= 0) {
        next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
        continue
      }
      // Fanning from a midpoint never produces a zero-area triangle.
      const ring = [a, ab, b, bc, c, ca].filter((k) => k >= 0)
      const start = ring.indexOf(ab >= 0 ? ab : bc >= 0 ? bc : ca)
      for (let k = 1; k < ring.length - 1; k++)
        next.push(ring[start], ring[(start + k) % ring.length], ring[(start + k + 1) % ring.length])
    }
    const done = next.length === index.length
    index = next
    if (done) break
  }
  relax(index, pos, normals)
  names.forEach((n, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(data[k], sizes[k])))
  g.setIndex(index)
  return g
}

/** Patch of `columns` by `rows` vertices. Rows run downwards on a wall whose columns run left to right. */
export function grid(
  columns: number,
  rows: number,
  vertex: (column: number, row: number, position: THREE.Vector3, normal: THREE.Vector3) => void,
): THREE.BufferGeometry {
  const position: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      vertex(c, r, p, n)
      position.push(p.x, p.y, p.z)
      normal.push(n.x, n.y, n.z)
      const b = r * columns + c
      const step = (from: number) => {
        const i = from * 3
        return Math.hypot(p.x - position[i], p.y - position[i + 1], p.z - position[i + 2])
      }
      uv.push(c ? uv[(b - 1) * 2] + step(b - 1) : 0, r ? uv[(b - columns) * 2 + 1] + step(b - columns) : 0)
      if (r === 0 || c === 0) continue
      const a = b - columns
      index.push(a - 1, b - 1, a, a, b - 1, b)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}

/** Upright strip along an open path in the XY plane. Faces the left of travel. */
export function ribbon(path: THREE.Vector2[], top: number, bottom: number): THREE.BufferGeometry {
  const position: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const index: number[] = []
  let length = 0
  path.forEach((p, i) => {
    const a = path[Math.max(0, i - 1)]
    const b = path[Math.min(path.length - 1, i + 1)]
    const n = new THREE.Vector2(a.y - b.y, b.x - a.x).normalize()
    if (i) length += p.distanceTo(path[i - 1])
    position.push(p.x, p.y, top, p.x, p.y, bottom)
    normal.push(n.x, n.y, 0, n.x, n.y, 0)
    uv.push(length, 0, length, top - bottom)
    if (i) {
      const k = i * 2
      index.push(k - 2, k, k - 1, k - 1, k, k + 1)
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}
