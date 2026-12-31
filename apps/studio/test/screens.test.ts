import { INSET, ScreenSettings } from '@packshot/core'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { MaterialKit, type ScreenUniforms } from '@/engine/materials'
import { framePicture } from '@/engine/screens'

const camera = new THREE.Group()
/** A display of 2 by 3 whose upper tenth belongs to a camera in the corner. */
const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
  new THREE.PlaneGeometry(2, 3),
  new MaterialKit().screen(),
)
const slot = { mesh, width: 2, height: 3, cutouts: [camera], roof: 0.1 }
const uniforms = mesh.material.userData.screen as ScreenUniforms
const { uFrame, uCrop, uHold, uPane, uRounding } = uniforms

/** Where in the picture a spot of the display looks, and whether there is any picture. */
function at(x: number, y: number) {
  const { x: sx, y: sy, z, w } = uFrame.value
  const { clamp } = THREE.MathUtils
  const pane = x >= uPane.value.x ? 1 : 0
  const u = clamp(x * sx + z + pane * uPane.value.z, uHold.value.x, uHold.value.z)
  const v = clamp(y * sy + w + pane * uPane.value.w, uHold.value.y, uHold.value.w)
  return { u, v, there: u >= uCrop.value.x && u <= uCrop.value.z && v >= uCrop.value.y && v <= uCrop.value.w }
}
const lay = (picture: { width: number; height: number }, s: Partial<ScreenSettings> = {}) =>
  framePicture(slot, false, picture, ScreenSettings.parse(s), uniforms)

describe('a picture on a display with a camera in its corner', () => {
  it('starts below the camera and carries its first line on beside it', () => {
    lay({ width: 1000, height: 2200 })
    expect(at(0.5, 0.1).v).toBeCloseTo(0)
    expect(at(0.5, 0.02).v).toBeCloseTo(0, 2)
    expect(at(0.5, 0.02).there).toBe(true)
    expect(at(0, 0.5).u).toBeCloseTo(0)
    expect(at(1, 0.5).u).toBeCloseTo(1)
  })

  it('fills the display when it was made for it, or nothing is in the way', () => {
    lay({ width: 1000, height: 1500 })
    expect(at(0.5, 0).v).toBeCloseTo(0)
    expect(at(0.5, 1).v).toBeCloseTo(1)
    camera.visible = false
    lay({ width: 1000, height: 2200 })
    camera.visible = true
    expect(at(0.5, 0.1).v).toBeGreaterThan(0.05)
  })

  it('has nothing of what was cropped away beside it', () => {
    const crop = { x: 0.2, y: 0.4, w: 0.5, h: 0.1 }
    lay({ width: 1000, height: 2000 }, { fit: 'contain', crop })
    expect(at(0.5, 0.55)).toMatchObject({ there: true })
    expect(at(0.5, 0.55).v).toBeCloseTo(0.45)
    expect(at(0.5, 0.2).there).toBe(false)
    expect(at(0.5, 0.9).there).toBe(false)
    expect(at(0.5, 0.02).there).toBe(false)
  })

  it('goes on where it ends when it is asked to', () => {
    lay({ width: 1000, height: 1000 }, { fit: 'extend' })
    expect(at(0.5, 0.02)).toMatchObject({ there: true })
    expect(at(0.5, 0.02).v).toBeCloseTo(0, 2)
    expect(at(0.5, 0.98)).toMatchObject({ there: true })
    expect(at(0.5, 0.98).v).toBeCloseTo(1, 2)
  })

  it('has round corners in an inset and nowhere else', () => {
    lay({ width: 1206, height: 2622 }, { fit: 'inset' })
    const [corner, ...size] = uRounding.value.toArray()
    expect(size).toEqual([1206, 2622])
    expect(corner / 1206).toBeCloseTo(INSET.corner({ width: 1206, height: 2622 }))
    expect(at(0.5, 0.5)).toMatchObject({ there: true })
    expect(at(0.5, 0.02).there).toBe(false)
    lay({ width: 1206, height: 2622 })
    expect(uRounding.value.x).toBe(0)
  })

  it('shows the part of a long page that a phone does in an inset, wherever it has scrolled to', () => {
    lay({ width: 1206, height: 9000 }, { fit: 'inset' })
    expect(uRounding.value.z / uRounding.value.y).toBeCloseTo(1 / INSET.narrowest)
    expect(uCrop.value.y).toBeCloseTo(0, 3)
    lay({ width: 1206, height: 9000 }, { fit: 'inset', scroll: 1 })
    expect(uCrop.value.w).toBeCloseTo(1, 3)
  })
})

describe('a picture in two panes', () => {
  // The inner display of a foldable, with nothing in its way.
  const open = { mesh, width: 2670, height: 1878, cutouts: [], roof: 0 }
  const split = (picture: { width: number; height: number }, s: Partial<ScreenSettings> = {}) =>
    framePicture(open, false, picture, ScreenSettings.parse({ fit: 'split', ...s }), uniforms)
  /** What of the picture each pane shows: left, right, top and bottom. */
  const panes = () => [[0, 0.4999], [0.5, 1]].map(([x0, x1]) => [at(x0, 0).u, at(x1, 0).u, at(x0, 0).v, at(x0, 1).v])
  const share = (width: number, height: number) => ((1878 / 1335) * width) / height

  it('starts a phone page at the top on the left and ends it on the right', () => {
    split({ width: 1206, height: 2622 })
    const [left, right] = panes()
    const seen = share(1206, 2622)
    ;[0, 1, 0, seen].forEach((v, i) => expect(left[i]).toBeCloseTo(v, 2))
    ;[0, 1, 1 - seen, 1].forEach((v, i) => expect(right[i]).toBeCloseTo(v, 2))
    expect(at(0.25, 0.5).there && at(0.75, 0.5).there).toBe(true)
  })

  it('goes on with a long page where the left pane ends, and scrolls until the last line', () => {
    const page = { width: 1206, height: 9000 }
    const seen = share(1206, 9000)
    split(page)
    expect(panes()[1][2]).toBeCloseTo(panes()[0][3], 4)
    split(page, { scroll: 1 })
    expect(panes()[1][3]).toBeCloseTo(1, 4)
    expect(panes()[0][2]).toBeCloseTo(1 - 2 * seen, 4)
  })

  it('goes on across with a wide one, cuts both ends alike and stays within a crop', () => {
    split({ width: 2880, height: 1800 })
    const [left, right] = panes()
    expect(right[0]).toBeCloseTo(left[1], 2)
    expect(left[0]).toBeCloseTo(1 - right[1], 2)
    expect([left[2], left[3], right[2], right[3]].map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 1, 0, 1])
    split({ width: 1200, height: 1200 }, { crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } })
    for (const [x0, x1, y0, y1] of panes()) {
      expect(Math.min(x0, y0)).toBeGreaterThan(0.2499)
      expect(Math.max(x1, y1)).toBeLessThan(0.7501)
    }
  })

  it('is over with any other fit', () => {
    split({ width: 1206, height: 2622 })
    expect(uPane.value.x).toBe(0.5)
    lay({ width: 1206, height: 2622 })
    expect(uPane.value.x).toBeGreaterThan(1)
  })
})
