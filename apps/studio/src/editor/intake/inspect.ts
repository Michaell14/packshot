import type { Asset } from '@packshot/core'
import { useEffect, useState } from 'react'
import { openPicture } from '@/engine/media/picture'
import { resolveAsset } from '@/lib/media'
import { type AutoCrop, findCrop } from './auto-crop'
import type { Crop } from './state'

/** What a look at a picture tells about how to show it. */
export interface Findings {
  /** `browser` and `border` can be cut away, a `logo` is drawn on nothing. */
  kind: 'plain' | 'logo' | AutoCrop['kind']
  /** Part worth showing. Left out when that is all of it. */
  crop?: Crop
  /** Colour along the top, to continue the picture where it does not reach. */
  edge: string
  /** The drawing itself is light, so it needs a dark ground. */
  light?: boolean
}

type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>

const hex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** Average colour of the opaque pixels in the first row that has any. */
function edgeColour({ data, width, height }: Pixels): string {
  for (let y = 0; y < height; y++) {
    const sum = [0, 0, 0]
    let n = 0
    for (let i = y * width * 4; i < (y + 1) * width * 4; i += 4) {
      if (data[i + 3] < 250) continue
      for (let c = 0; c < 3; c++) sum[c] += data[i + c]
      n++
    }
    if (n > width / 4) return hex(sum.map((v) => v / n))
  }
  return '#000000'
}

/** A drawing on a transparent ground: its bounds and whether it is light. Null for a picture that fills its frame. */
export function findLogo({ data, width, height }: Pixels): { crop: Crop; light: boolean } | null {
  let [left, top, right, bottom] = [width, height, -1, -1]
  let seen = 0
  let sum = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (data[i + 3] < 128) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      seen++
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    }
  // Rounded corners are see-through as well, and make no logo.
  if (!seen || seen > width * height * 0.88) return null
  const crop = { x: left / width, y: top / height, w: (right + 1 - left) / width, h: (bottom + 1 - top) / height }
  return { crop, light: sum / seen > 150 }
}

const SMALL = 320

/** Looks at a decoded picture. */
function look(picture: CanvasImageSource, width: number, height: number): Findings {
  const k = Math.min(1, SMALL / Math.max(width, height))
  const [w, h] = [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))]
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(picture, 0, 0, w, h)
  const small = ctx.getImageData(0, 0, w, h)
  const edge = edgeColour(small)
  const cut = findCrop(picture, width, height)
  if (cut) {
    const crop = { x: cut.x / width, y: cut.y / height, w: cut.w / width, h: cut.h / height }
    const row = Math.min(h - 1, Math.ceil((crop.y + 0.01) * h))
    const inside = ctx.getImageData(Math.round(crop.x * w), row, Math.max(1, Math.floor(crop.w * w)), h - row)
    return { kind: cut.kind, crop, edge: edgeColour(inside) }
  }
  const logo = findLogo(small)
  return logo ? { kind: 'logo', edge, ...logo } : { kind: 'plain', edge }
}

const looked = new Map<string, Promise<Findings | undefined>>()
/** The same results without the wait. */
const known = new Map<string, Findings>()

async function open(asset: Asset): Promise<Findings | undefined> {
  const source = await resolveAsset(asset)
  if (!(source instanceof Blob)) return undefined
  if (source.type !== 'image/svg+xml') {
    const bitmap = await createImageBitmap(source)
    try {
      return look(bitmap, bitmap.width, bitmap.height)
    } finally {
      bitmap.close()
    }
  }
  return look(await openPicture(source), asset.width, asset.height)
}

/** Looks at a stored picture, once per file. Undefined for recordings, and for what cannot be read. */
export function inspect(asset: Asset): Promise<Findings | undefined> {
  if (asset.kind !== 'image' || asset.src) return Promise.resolve(undefined)
  const { id } = asset
  let work = looked.get(id)
  if (!work) {
    work = open(asset).catch(() => undefined)
    looked.set(id, work)
    work.then((findings) => findings && known.set(id, findings))
  }
  return work
}

/** What is known about a picture. Undefined until somebody has looked at it, which this makes happen. */
export function useFindings(asset: Asset | undefined): Findings | undefined {
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!asset || known.has(asset.id)) return
    let current = true
    inspect(asset).then((findings) => findings && current && refresh((n) => n + 1))
    return () => {
      current = false
    }
  }, [asset])
  return asset && known.get(asset.id)
}
