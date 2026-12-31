import * as THREE from 'three'
import { type Paint, PAINT, type Parts } from './parts'
import { v3 } from './plan'

const { black, steel, satin, rubber, canvas } = PAINT

const around = (angle: number, r: number) => [Math.sin(angle) * r, Math.cos(angle) * r] as const

/** A clamp with its tightening screw, where two tubes meet. */
export function collar(parts: Parts, at: THREE.Vector3, r: number, knob = 0) {
  parts.lathe(
    at.clone().setY(at.y - 0.28),
    v3(0, 1, 0),
    [[r, 0], [r + 0.09, 0.05], [r + 0.09, 0.5], [r, 0.56]],
    black,
    20,
  )
  const [x, z] = around(knob, 1)
  const side = v3(x, 0, z)
  parts.bar(at, at.clone().addScaledVector(side, r + 0.3), 0.05, satin, 0.05, 10)
  parts.lathe(
    at.clone().addScaledVector(side, r + 0.24),
    side,
    [[0.05, 0], [0.17, 0.04], [0.17, 0.2], [0.05, 0.24]],
    black,
    12,
  )
}

/** Three splayed legs with braces. Returns the height at which the pole leaves them. */
export function legs(parts: Parts, x: number, z: number, floor: number, turn: number, reach = 4.1): number {
  const hub = floor + 4.4
  const low = floor + 1.5
  parts.bar(v3(x, floor + 0.7, z), v3(x, hub + 1.2, z), 0.17, black)
  parts.lathe(v3(x, hub - 0.3, z), v3(0, 1, 0), [[0.17, 0], [0.34, 0.06], [0.34, 0.5], [0.17, 0.56]], black, 20)
  parts.lathe(v3(x, low - 0.2, z), v3(0, 1, 0), [[0.17, 0], [0.3, 0.05], [0.3, 0.35], [0.17, 0.4]], black, 20)
  for (let i = 0; i < 3; i++) {
    const a = turn + (i * Math.PI * 2) / 3
    const [fx, fz] = around(a, reach)
    const [mx, mz] = around(a, reach * 0.52)
    const [hx, hz] = around(a, 0.3)
    const foot = v3(x + fx, floor + 0.14, z + fz)
    parts.bar(v3(x + hx, hub, z + hz), foot, 0.1, black)
    parts.bar(
      v3(x + hx, low, z + hz),
      v3(x + mx, floor + 0.14 + (hub - floor - 0.14) * 0.48, z + mz),
      0.06,
      black,
      0.06,
      12,
    )
    parts.bar(foot.clone().setY(floor), foot.clone().setY(floor + 0.3), 0.16, rubber, 0.13)
  }
  return hub + 1.2
}

/** A light stand: a pole of three sections on splayed legs. */
export function lightStand(parts: Parts, x: number, z: number, floor: number, top: number, turn = 0) {
  const from = legs(parts, x, z, floor, turn)
  const second = from + (top - from) * 0.45
  parts.bar(v3(x, from, z), v3(x, second, z), 0.135, steel)
  parts.bar(v3(x, second, z), v3(x, top, z), 0.1, steel)
  collar(parts, v3(x, from, z), 0.17, turn + 0.6)
  collar(parts, v3(x, second, z), 0.135, turn + 0.4)
}

/** The heavy stand with a low, bent foot that holds flags and arms. */
export function centuryStand(parts: Parts, x: number, z: number, floor: number, top: number, turn = 0) {
  const from = floor + 6.2
  parts.bar(v3(x, floor + 0.9, z), v3(x, from, z), 0.17, steel)
  parts.bar(v3(x, from, z), v3(x, top, z), 0.12, steel)
  collar(parts, v3(x, from, z), 0.17, turn + 0.5)
  for (let i = 0; i < 3; i++) {
    const a = turn + (i * Math.PI * 2) / 3
    const at = (r: number, y: number) => {
      const [dx, dz] = around(a, r)
      return v3(x + dx, floor + y, z + dz)
    }
    const h = 1.25 + i * 0.28
    parts.tube(
      [at(0.1, h), at(0.9, h - 0.02), at(2.6, h - 0.45), at(3.3, h - 0.72), at(3.7, 0.14)],
      0.13,
      steel,
      30,
      12,
    )
    parts.lathe(at(0, h - 0.18), v3(0, 1, 0), [[0.17, 0], [0.27, 0.04], [0.27, 0.32], [0.17, 0.36]], satin, 18)
    parts.bar(at(3.7, 0), at(3.7, 0.26), 0.17, rubber, 0.15)
  }
}

/** Two round plates that pinch an arm to a stand. */
export function gripHead(parts: Parts, at: THREE.Vector3, along: THREE.Vector3) {
  parts.lathe(
    at.clone().addScaledVector(along, -0.32),
    along,
    [
      [0, 0], [0.4, 0], [0.46, 0.06], [0.46, 0.26], [0.4, 0.3], [0.4, 0.34], [0.46, 0.38], [0.46, 0.58], [0.4, 0.64],
      [0, 0.64],
    ],
    satin,
    26,
  )
  const handle = at.clone().addScaledVector(along, 0.32)
  parts.bar(handle, handle.clone().addScaledVector(along, 0.35), 0.07, steel, 0.07, 10)
  parts.bar(
    handle.clone().addScaledVector(along, 0.35).add(v3(0, -0.42, 0)),
    handle.clone().addScaledVector(along, 0.35).add(v3(0, 0.42, 0)),
    0.07,
    steel,
    0.07,
    10,
  )
}

/** A sandbag slung over a leg: two filled pouches and the strap between them. */
export function sandbag(parts: Parts, at: THREE.Vector3, turn: number, paint: Paint = canvas) {
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  for (const side of [-1, 1]) {
    const pouch = new THREE.SphereGeometry(1, 28, 18)
    const p = pouch.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      // Squared off, heavier at the bottom and leaning against the leg.
      const square = (v: number) => Math.sign(v) * Math.abs(v) ** 0.55
      const y = square(p.getY(i))
      const heavy = 1 - 0.22 * y
      p.setXYZ(i, square(p.getX(i)) * 1.05, y * 0.62, square(p.getZ(i)) * 0.36 * heavy)
    }
    pouch.computeVertexNormals()
    const m = new THREE.Matrix4().makeRotationY(-turn)
    parts.add(pouch, paint, m.setPosition(at.x + s * side * -0.5, at.y - 0.52, at.z + c * side * 0.5))
  }
  parts.box(at.clone().add(v3(0, 0.12, 0)), [1.5, 0.07, 0.95], paint, new THREE.Euler(0, -turn, 0), 0.02)
}
