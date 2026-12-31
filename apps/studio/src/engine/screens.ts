import { INSET, type ScreenSettings, type Size, isMadeFor } from '@packshot/core'
import * as THREE from 'three'
import type { ScreenRegion, ScreenSlot } from './contracts'
import { FAR, type ScreenUniforms } from './materials'

/**
 * Relations between a screen, the picture on it and the world. Screen
 * coordinates run 0..1 from the top left of the picture as it is held, so on a
 * phone in landscape they start at the bottom left of the hardware.
 */

const { clamp } = THREE.MathUtils

type Framing = Pick<ScreenSettings, 'fit' | 'crop' | 'zoom' | 'offsetX' | 'offsetY' | 'scroll'>

/** Whether a picture fills the width of a screen, or of its panes, and a tall one scrolls. */
export const fills = ({ fit }: Pick<ScreenSettings, 'fit'>) => fit === 'cover' || fit === 'width' || fit === 'split'

/** The part of a picture that is on a screen at all. A long page in an inset scrolls within a window of its own. */
function shownPart(width: number, height: number, { fit, crop, scroll }: Framing): ScreenSettings['crop'] {
  const shape = (width * crop.w) / (height * Math.max(crop.h, 1e-4))
  if (fit !== 'inset' || shape >= INSET.narrowest) return crop
  const h = (crop.h * shape) / INSET.narrowest
  return { ...crop, y: crop.y + scroll * (crop.h - h), h }
}

/** Share of the screen that the line between two panes takes. */
const LINE = 0.005

/** How much further on the second pane looks when each shows `s` of the picture: past what the first shows, up to the end. */
const further = (s: number) => clamp(1 - s, 0, Math.max(0, s))

/**
 * Maps screen UV to texture UV for a fit mode, in what lies below `roof`, or for the second pane of a screen that is split.
 * Writes scale.xy, offset.zw.
 */
export function screenFrame(
  displayAspect: number,
  width: number,
  height: number,
  s: Framing,
  out: THREE.Vector4,
  roof = 0,
  second = false,
): THREE.Vector4 {
  const split = s.fit === 'split'
  const screenAspect = displayAspect / (1 - roof) / (split ? 2 : 1)
  const { x, y, w, h } = shownPart(width, height, s)
  const aspect = (width * Math.max(w, 1e-4)) / (height * Math.max(h, 1e-4))
  let sx = 1
  let sy = 1
  if (s.fit !== 'fill') {
    const wide = aspect > screenAspect
    if (s.fit === 'width' || (s.fit === 'cover' || split) !== wide) sy = aspect / screenAspect
    else sx = screenAspect / aspect
  }
  const zoom = s.fit === 'inset' ? s.zoom * INSET.size : s.zoom
  sx /= zoom
  sy /= zoom
  let ox = (1 - sx) / 2 - s.offsetX * sx
  let oy = (1 - sy) / 2 - s.offsetY * sy
  // Tall sources start at the top and travel down with `scroll`.
  if (sy < 1 && fills(s)) oy = s.scroll * Math.max(0, 1 - (split ? 2 * sy : sy)) - s.offsetY * sy
  if (split) {
    // What does not fit goes on in the second pane, so the two together are in the middle.
    if (sx < 1) ox = Math.max(0, 0.5 - sx) - s.offsetX * sx
    if (second) {
      ox += further(sx) - sx
      oy += further(sy)
    }
    sx *= 2
  }
  sy /= 1 - roof
  oy -= sy * roof
  return out.set(sx * w, sy * h, x + ox * w, y + oy * h)
}

/** Room for rounding at the edges of a crop. */
const SLACK = 1e-5
/** Pixels from the end of a picture that its edges go on from. Many windows have a hairline around them. */
const EDGE = 2.5

const shapeOf = (slot: ScreenSlot, turned: boolean) => (turned ? slot.height / slot.width : slot.width / slot.height)

/** The share of a screen that a picture leaves to the camera at its top. */
export function roofOver(slot: ScreenSlot, turned: boolean, { width, height }: Size, s: ScreenSettings): number {
  const shown = { width: width * Math.max(s.crop.w, 1e-4), height: height * Math.max(s.crop.h, 1e-4) }
  const held = turned ? { width: slot.height, height: slot.width } : slot
  // On its side the camera is in a lower corner, where a picture has nothing to lose.
  const covered = slot.roof && !turned && s.fit !== 'fill' && slot.cutouts?.some((c) => c.visible)
  return covered && !isMadeFor(shown, held) ? slot.roof! : 0
}

const beside = new THREE.Vector4()

/** Lays a picture on a screen the way `s` asks for. */
export function framePicture(
  slot: ScreenSlot,
  turned: boolean,
  { width, height }: Size,
  s: ScreenSettings,
  { uFrame, uCrop, uHold, uPane, uRounding }: ScreenUniforms,
) {
  const { x, y, w, h } = shownPart(width, height, s)
  const roof = roofOver(slot, turned, { width, height }, s)
  const shape = shapeOf(slot, turned)
  const first = screenFrame(shape, width, height, s, uFrame.value, roof)
  if (s.fit === 'split') {
    screenFrame(shape, width, height, s, beside, roof, true)
    uPane.value.set(0.5, LINE / 2, beside.z - first.z, beside.w - first.w)
  } else uPane.value.set(FAR, 0, 0, 0)
  uCrop.value.set(x - SLACK, y - SLACK, x + w + SLACK, y + h + SLACK)
  const [dx, dy] = [Math.min(EDGE / width, w / 2), Math.min(EDGE / height, h / 2)]
  if (s.fit === 'extend') uHold.value.set(x + dx, y + dy, x + w - dx, y + h - dy)
  // The first line of an app is the colour of its header, so that goes on beside the camera.
  else uHold.value.set(-FAR, roof && fills(s) ? y + dy : -FAR, FAR, FAR)
  const shown = { width: w * width, height: h * height }
  const corner = s.fit === 'inset' ? INSET.corner(shown) * shown.width : 0
  uRounding.value.set(Math.min(corner, shown.height / 2), shown.width, shown.height)
}

/** Screen coordinates of a hit on the mesh of a screen. Curved glass reaches past the picture, and counts as its edge. */
export function screenPoint(uv: THREE.Vector2, turned: boolean): [number, number] {
  const u = clamp(uv.x, 0, 1)
  const v = clamp(uv.y, 0, 1)
  return turned ? [1 - v, 1 - u] : [u, 1 - v]
}

/**
 * Finds the triangle that carries a texture coordinate and writes where that
 * spot is. Working from the mesh follows displays that fold or curve. Spots in
 * the cut-off corners continue the nearest triangle.
 */
export function locate(geometry: THREE.BufferGeometry, u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
  const uv = geometry.getAttribute('uv')
  const position = geometry.getAttribute('position')
  const { index } = geometry
  const count = index ? index.count : uv.count
  const at = (i: number) => (index ? index.getX(i) : i)
  let nearest = Number.POSITIVE_INFINITY
  for (let i = 0; i < count && nearest > 1e-6; i += 3) {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)]
    const [ax, ay] = [uv.getX(a), uv.getY(a)]
    const [bx, by] = [uv.getX(b) - ax, uv.getY(b) - ay]
    const [cx, cy] = [uv.getX(c) - ax, uv.getY(c) - ay]
    const area = bx * cy - by * cx
    if (Math.abs(area) < 1e-9) continue
    const kb = ((u - ax) * cy - (v - ay) * cx) / area
    const kc = (bx * (v - ay) - by * (u - ax)) / area
    const outside = Math.max(0, -kb, -kc, kb + kc - 1)
    if (outside >= nearest) continue
    nearest = outside
    out
      .fromBufferAttribute(position, a)
      .multiplyScalar(1 - kb - kc)
      .addScaledVector(corner.fromBufferAttribute(position, b), kb)
      .addScaledVector(corner.fromBufferAttribute(position, c), kc)
  }
  return out
}
const corner = new THREE.Vector3()

/** Smallest span that still tells which way a surface faces. */
const SPAN = 0.01

/** World placement of a rectangle in screen coordinates. */
export function screenRegion(
  { mesh }: ScreenSlot,
  turned: boolean,
  x: number,
  y: number,
  w: number,
  h: number,
): ScreenRegion {
  const at = (u: number, v: number) =>
    locate(mesh.geometry, turned ? 1 - v : u, turned ? 1 - u : 1 - v, new THREE.Vector3()).applyMatrix4(
      mesh.matrixWorld,
    )
  const [cx, cy] = [x + w / 2, y + h / 2]
  const [spanX, spanY] = [Math.max(w, SPAN), Math.max(h, SPAN)]
  const right = at(cx + spanX / 2, cy).sub(at(cx - spanX / 2, cy))
  const up = at(cx, cy - spanY / 2).sub(at(cx, cy + spanY / 2))
  const width = (right.length() * w) / spanX
  const height = (up.length() * h) / spanY
  const normal = right.clone().cross(up).normalize()
  up.crossVectors(normal, right).normalize()
  return {
    center: at(cx, cy).toArray(),
    normal: normal.toArray(),
    up: up.toArray(),
    width,
    height,
  }
}
