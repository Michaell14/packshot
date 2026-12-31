import * as THREE from 'three'

/** Heavy and light relief of open ground at a point, before anything lies on it. */
export type Relief = (x: number, z: number, out: [heavy: number, light: number]) => void

/** Height next to a device: `apart` is the distance to its outline, negative underneath. */
export type Settle = (apart: number, x: number, z: number, heavy: number, light: number) => number

/** How strongly the grid thins out with distance. */
const SPREAD = 3.6

/**
 * Height field on a grid that is fine around the devices and coarse far away,
 * with normals and the occlusion of its own hollows baked per vertex.
 *
 * The open ground is worked out once. Where a device stands on it only its
 * surroundings are shaped again, which is quick enough to follow a drag.
 */
export class Terrain {
  readonly geometry = new THREE.BufferGeometry()
  private n: number
  private line: Float32Array
  private heavy: Float32Array
  private light: Float32Array
  private height: Float32Array
  private position: THREE.BufferAttribute
  private normal: THREE.BufferAttribute
  /** x: open sky, y: 0 next to a device, 1 on untouched ground. */
  private ground: THREE.BufferAttribute
  /** Half width of the area that was last shaped, in cells. */
  private shaped: number

  constructor(relief: Relief, extent: number, cells: number) {
    const n = cells + 1
    this.n = n
    this.line = Float32Array.from(
      { length: n },
      (_, i) => (extent * Math.sinh(((i / cells) * 2 - 1) * SPREAD)) / Math.sinh(SPREAD),
    )
    this.heavy = new Float32Array(n * n)
    this.light = new Float32Array(n * n)
    this.height = new Float32Array(n * n)
    this.position = new THREE.BufferAttribute(new Float32Array(n * n * 3), 3)
    this.normal = new THREE.BufferAttribute(new Float32Array(n * n * 3), 3)
    this.ground = new THREE.BufferAttribute(new Float32Array(n * n * 2), 2)
    this.shaped = cells / 2
    const out: [number, number] = [0, 0]
    for (let k = 0; k < n * n; k++) {
      relief(this.line[k % n], this.line[Math.floor(k / n)], out)
      this.heavy[k] = out[0]
      this.light[k] = out[1]
      this.height[k] = out[0] + out[1]
    }
    const g = this.geometry
    g.setAttribute('position', this.position)
    g.setAttribute('normal', this.normal)
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * n * 2), 2))
    g.setAttribute('occlusion', this.ground)
    g.setIndex(this.weave(cells))
  }

  /** Splits each cell along its flatter diagonal, so edges follow the ridges. */
  private weave(cells: number): THREE.BufferAttribute {
    const { n, height: h } = this
    const index = new Uint32Array(cells * cells * 6)
    let at = 0
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const a = j * n + i
        const b = a + 1
        const c = a + n
        const d = c + 1
        const along = Math.abs(h[a] - h[d]) < Math.abs(h[b] - h[c])
        index.set(along ? [a, c, d, a, d, b] : [a, c, b, b, c, d], at)
        at += 6
      }
    }
    return new THREE.BufferAttribute(index, 1)
  }

  /** Lays the ground around devices. It is untouched further than `reach` from the centre. */
  settle(distance: (x: number, z: number) => number, reach: number, shape: Settle) {
    const { n, line, heavy, light, height } = this
    const middle = (n - 1) / 2
    let half = 0
    while (half < middle && line[middle + half] < reach) half++
    // What was shaped before has to be put back as well.
    const span = Math.max(half, this.shaped)
    this.shaped = half
    const from = Math.max(0, middle - span)
    const to = Math.min(n - 1, middle + span)
    const ground = this.ground.array
    for (let j = from; j <= to; j++) {
      for (let i = from; i <= to; i++) {
        const k = j * n + i
        const apart = distance(line[i], line[j])
        height[k] = shape(apart, line[i], line[j], heavy[k], light[k])
        ground[k * 2 + 1] = Math.min(1, Math.max(0, apart / 0.3))
      }
    }
    // Hollows look as far as this many cells.
    const edge = HOLLOWS[HOLLOWS.length - 1]
    this.shade(Math.max(0, from - edge), Math.min(n - 1, to + edge))
  }

  /** Derives everything that depends on height for a square block of vertices. */
  private shade(from: number, to: number) {
    const { n, line, height: h } = this
    const last = n - 1
    const position = this.position.array
    const normal = this.normal.array
    const ground = this.ground.array
    const clamp = (i: number) => (i < 0 ? 0 : i > last ? last : i)
    for (let j = from; j <= to; j++) {
      for (let i = from; i <= to; i++) {
        const k = j * n + i
        const y = h[k]
        // Averaged with the neighbours, so highlights glide over folds instead of
        // beading along the grid. Next to a device the shapes are smaller than that.
        const step = ground[k * 2 + 1] < 1 ? 1 : 2
        const left = clamp(i - step)
        const right = clamp(i + step)
        const back = clamp(j - step)
        const front = clamp(j + step)
        let nx = 0
        let nz = 0
        for (let o = -1; o <= 1; o++) {
          const share = o ? 0.25 : 0.5
          const row = clamp(j + o) * n
          const column = clamp(i + o)
          nx += (share * (h[row + left] - h[row + right])) / (line[right] - line[left])
          nz += (share * (h[back * n + column] - h[front * n + column])) / (line[front] - line[back])
        }
        const l = Math.sqrt(nx * nx + 1 + nz * nz)
        const v = k * 3
        position[v] = line[i]
        position[v + 1] = y
        position[v + 2] = line[j]
        normal[v] = nx / l
        normal[v + 1] = 1 / l
        normal[v + 2] = nz / l
        let open = 1
        for (const size of HOLLOWS) {
          let rise = 0
          for (const [di, dj] of AROUND) {
            const a = clamp(i + Math.round(di * size))
            const b = clamp(j + Math.round(dj * size))
            const dx = line[a] - line[i]
            const dz = line[b] - line[j]
            const up = h[b * n + a] - y
            if (up > 0) rise += up / Math.sqrt(dx * dx + dz * dz)
          }
          open *= 1 - Math.min(0.6, (rise / AROUND.length) * 0.7)
        }
        ground[k * 2] = open
      }
    }
    this.position.needsUpdate = true
    this.normal.needsUpdate = true
    this.ground.needsUpdate = true
  }

  dispose() {
    this.geometry.dispose()
  }
}

const HOLLOWS = [2, 6, 14]
const AROUND = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7, 0.7],
  [-0.7, 0.7],
  [0.7, -0.7],
  [-0.7, -0.7],
] as const
