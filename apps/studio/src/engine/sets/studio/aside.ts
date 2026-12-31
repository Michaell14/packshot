import * as THREE from 'three'
import { cornersOf } from './parts'
import { type Plan, v3 } from './plan'

/** Kept free around the devices, as a share of the frame. */
const MARGIN = 0.01

/** What a camera sees between two sides of a pyramid, as slopes, up to a depth. */
interface Window {
  left: number
  right: number
  bottom: number
  top: number
  depth: number
}

/** Something on feet of its own, and the corners of its parts as in `cornersOf`: x, y, z in the set. */
interface Loose {
  root: THREE.Object3D
  corners: number[]
}

export interface Lens {
  /** Blur of what is out of focus, as in the document. 0 without a lens blur. */
  strength: number
  /** Depth that is sharp. */
  distance: number
}

/**
 * Whoever walks around the table with a camera soon has a lamp or a stand before the lens. So all that stands on feet
 * is rolled aside along the floor, just far enough, while its light and its shadow stay where they were.
 *
 * Nothing ever covers the devices. The rest depends on how much there is to see: in a picture of the devices nothing
 * else comes into the frame, in one of the studio everything stands in its place.
 */
export class Aside {
  private things: Loose[]

  constructor(
    private set: THREE.Object3D,
    private plan: Plan,
    things: THREE.Object3D[],
  ) {
    this.things = things.map((root) => ({ root, corners: [] }))
  }

  /** Puts everything in its place and takes note of where that is. Call it when something was moved or built. */
  settle() {
    for (const { root, corners } of this.things) {
      root.position.set(0, 0, 0)
      root.updateWorldMatrix(true, true)
      toSet.copy(this.set.matrixWorld).invert()
      corners.length = 0
      root.traverse((o) => {
        const { geometry, matrixWorld } = o as THREE.Mesh
        if (!geometry) return
        for (const c of cornersOf(geometry)) corners.push(...c.applyMatrix4(matrixWorld).applyMatrix4(toSet).toArray())
      })
    }
  }

  /** `open` is 1 for a picture of the studio and 0 for one of the devices, which take up `subject`. */
  clear(camera: THREE.PerspectiveCamera, subject: THREE.Box3, lens: Lens, open: number) {
    this.look(camera)
    const slope = Math.tan((camera.fov * Math.PI) / 360)
    const cos = Math.abs(tilted.dot(side))
    const sin = Math.abs(tilted.dot(up))
    frame.right = slope * (camera.aspect * cos + sin)
    frame.top = slope * (camera.aspect * sin + cos)
    frame.left = -frame.right
    frame.bottom = -frame.top
    const { near } = camera
    windowOn(subject, near)
    const blur = 0.04 * lens.strength * slope
    for (const { root, corners } of this.things) {
      this.leave(corners, frame, near, blur, lens.distance)
      let { right, left } = way
      right *= 1 - open
      left *= 1 - open
      this.leave(corners, devices, near, blur, lens.distance)
      right = Math.max(right, way.right)
      left = Math.max(left, way.left)
      root.position.copy(side).multiplyScalar(right <= left ? right : -left)
      root.updateMatrixWorld()
    }
  }

  /** Reads the view of a camera, in the set. Its axes stay level, whichever way it is rolled. */
  private look(camera: THREE.PerspectiveCamera) {
    toSet.copy(this.set.matrixWorld).invert()
    view.multiplyMatrices(toSet, camera.matrixWorld)
    view.extractBasis(tilted, up, ahead)
    ahead.negate()
    side.crossVectors(ahead, UP)
    if (side.lengthSq() < 1e-6) side.copy(tilted)
    side.normalize()
    up.crossVectors(side, ahead)
    eye.setFromMatrixPosition(view)
  }

  /** Finds how far a thing has to go to the right, or to the left, until nothing of it is in a window. */
  private leave(corners: number[], w: Window, near: number, blur: number, sharp: number) {
    way.right = way.left = 0
    // Devices that are out of the picture themselves.
    if (w.left >= w.right || w.bottom >= w.top) return
    let inside = false
    for (let box = 0; box < corners.length; box += 24) {
      for (let i = 0; i < 8; i++) {
        corner.fromArray(corners, box + i * 3).sub(eye)
        const depth = corner.dot(ahead)
        const x = corner.dot(side)
        const y = corner.dot(up)
        const soft = blur * Math.abs(depth - sharp)
        // How far it is within each side of the window, the lens and the devices.
        within[i * 6] = w.right * depth + soft - x
        within[i * 6 + 1] = x - w.left * depth + soft
        within[i * 6 + 2] = y - w.bottom * depth + soft
        within[i * 6 + 3] = w.top * depth + soft - y
        within[i * 6 + 4] = depth - near
        within[i * 6 + 5] = w.depth - depth
      }
      let right = -1e9
      let left = -1e9
      let hidden = true
      for (const [a, b] of EDGES) {
        if (!clip(a * 6, b * 6, 2)) continue
        for (const k of span) {
          right = Math.max(right, mix(within[a * 6], within[b * 6], k))
          left = Math.max(left, mix(within[a * 6 + 1], within[b * 6 + 1], k))
        }
        if (!clip(a * 6, b * 6, 0)) continue
        for (const k of span) {
          corner.fromArray(corners, box + a * 3).lerp(end.fromArray(corners, box + b * 3), k)
          hidden &&= this.hides(corner)
        }
      }
      inside ||= right > 0 && left > 0 && !hidden
      // What is out on the left now would come into the window on the way to the right.
      way.right = Math.max(way.right, right)
      way.left = Math.max(way.left, left)
    }
    if (!inside) way.right = way.left = 0
  }

  /** Whether the sheet is between the camera and a point. */
  private hides(p: THREE.Vector3): boolean {
    const { paper, table } = this.plan
    const { half, back, top } = paper
    // Past its side a camera may look in under the bend.
    const bend = Math.abs(eye.x) < half ? 0 : paper.bend
    if (eye.y > 0 && p.y < 0) {
      const k = eye.y / (eye.y - p.y)
      const z = mix(eye.z, p.z, k)
      if (z > back + bend && z < table.front && Math.abs(mix(eye.x, p.x, k)) < half) return true
    }
    if (eye.z <= back || p.z >= back) return false
    const k = (eye.z - back) / (eye.z - p.z)
    const y = mix(eye.y, p.y, k)
    return y > bend && y < top && Math.abs(mix(eye.x, p.x, k)) < half
  }
}

/** Sets `span` to the part of an edge that is within the sides of a window, from the `first` on. False for none. */
function clip(a: number, b: number, first: number): boolean {
  span[0] = 0
  span[1] = 1
  for (let i = first; i < 6; i++) {
    const from = within[a + i]
    const to = within[b + i]
    if (from <= 0 && to <= 0) return false
    if (from < 0) span[0] = Math.max(span[0], from / (from - to))
    if (to < 0) span[1] = Math.min(span[1], from / (from - to))
  }
  return span[0] < span[1]
}

/** Sets `devices` to the part of the frame that they take up, and how far away they begin. */
function windowOn(box: THREE.Box3, near: number) {
  devices.left = devices.bottom = devices.depth = 1e9
  devices.right = devices.top = -1e9
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
    corner.applyMatrix4(toSet).sub(eye)
    const depth = corner.dot(ahead)
    if (depth <= near) {
      // Among the devices there is no telling where they end.
      Object.assign(devices, frame, { depth: near })
      return
    }
    const x = corner.dot(side) / depth
    const y = corner.dot(up) / depth
    devices.left = Math.min(devices.left, x)
    devices.right = Math.max(devices.right, x)
    devices.bottom = Math.min(devices.bottom, y)
    devices.top = Math.max(devices.top, y)
    devices.depth = Math.min(devices.depth, depth)
  }
  const margin = MARGIN * (frame.right + frame.top)
  devices.left = Math.max(devices.left - margin, frame.left)
  devices.right = Math.min(devices.right + margin, frame.right)
  devices.bottom = Math.max(devices.bottom - margin, frame.bottom)
  devices.top = Math.min(devices.top + margin, frame.top)
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k

/** Pairs of corners that differ in one bit. */
const EDGES = [1, 2, 4].flatMap((bit) => [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !(i & bit)).map((i) => [i, i | bit]))
/** Of the eight corners of a box: six numbers each. */
const within = new Float64Array(48)
const span = [0, 1]
const UP = v3(0, 1, 0)
const toSet = new THREE.Matrix4()
const view = new THREE.Matrix4()
const eye = v3()
const ahead = v3()
const side = v3()
const up = v3()
/** To the right as the camera has it. */
const tilted = v3()
const corner = v3()
const end = v3()
const frame: Window = { left: 0, right: 0, bottom: 0, top: 0, depth: 1e9 }
const devices: Window = { ...frame }
const way = { right: 0, left: 0 }
