import type { Asset, Project } from '@packshot/core'
import { useEffect, useState } from 'react'
import { openPicture } from '@/engine/media/picture'
import { resolveAsset } from '@/lib/media'
import { canvasOf, videoFrame } from '@/lib/read-media'
import { assetById, currentDevice, useEditor } from '@/store/store'

export interface GradientPreset {
  name: string
  kind: 'linear' | 'radial' | 'mesh'
  colors: string[]
  angle?: number
}

export const GRADIENTS: GradientPreset[] = [
  { name: 'Paper', kind: 'linear', colors: ['#f6f6f4', '#cfd2d6'] },
  { name: 'Studio', kind: 'radial', colors: ['#fafafa', '#c4c6c9'] },
  { name: 'Sand', kind: 'linear', colors: ['#f3e9dc', '#d3b899'] },
  { name: 'Blush', kind: 'linear', colors: ['#f7e4dc', '#dca79c', '#a86c78'] },
  { name: 'Sage', kind: 'linear', colors: ['#e6ecdf', '#93a88f'] },
  { name: 'Coast', kind: 'linear', colors: ['#e9f0f2', '#9dbbcb', '#4f7690'] },
  { name: 'Dusk', kind: 'linear', colors: ['#f4b893', '#c4697b', '#3f3563'] },
  { name: 'Ember', kind: 'radial', colors: ['#f08a4b', '#a3342d', '#2a0d14'] },
  { name: 'Lagoon', kind: 'mesh', colors: ['#d8f0e6', '#5fb7b0', '#1f6e87', '#123a55'] },
  { name: 'Iris', kind: 'mesh', colors: ['#ecdff2', '#a99be0', '#5d63c8', '#f2b8c6'] },
  { name: 'Slate', kind: 'radial', colors: ['#5a6068', '#17191d'] },
  { name: 'Night', kind: 'radial', colors: ['#2a2d3a', '#08080b'] },
]

const toHex = (c: readonly number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/**
 * The few colours that best sum up a picture, given as RGBA pixels, most telling first. An interface is made of
 * flat areas, so each colour is one that is really in there and not a mixture of its neighbours.
 */
export function telling(pixels: ArrayLike<number>, count: number): string[] {
  // Coarse buckets are enough to rank colours. Each reports the exact one that fell in most often.
  const buckets = new Map<number, { n: number; exact: Map<number, number> }>()
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]]
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
    let bucket = buckets.get(key)
    if (!bucket) buckets.set(key, (bucket = { n: 0, exact: new Map() }))
    bucket.n++
    const rgb = (r << 16) | (g << 8) | b
    bucket.exact.set(rgb, (bucket.exact.get(rgb) ?? 0) + 1)
  }
  const ranked = [...buckets.values()]
    .map(({ n, exact }) => {
      const [[most]] = [...exact].sort((a, b) => b[1] - a[1])
      const rgb = [most >> 16, (most >> 8) & 255, most & 255]
      const chroma = (Math.max(...rgb) - Math.min(...rgb)) / 255
      // Accents cover little of a screen but carry its character.
      return { rgb, score: Math.sqrt(n) * (0.35 + chroma * 2) }
    })
    .sort((a, b) => b.score - a.score)
  const picks: number[][] = []
  for (const { rgb } of ranked) {
    if (picks.length === count) break
    if (picks.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 48)) picks.push(rgb)
  }
  return picks.map(toHex)
}

/** Side of the square a picture is sampled on. */
const SAMPLES = 160
const COUNT = 8

/** Reads a picture as it is stored, because a preview of it is compressed and no longer has the exact colours. */
async function coloursOf(asset: Asset): Promise<string[]> {
  const source = await resolveAsset(asset)
  const { ctx } = canvasOf(SAMPLES, SAMPLES)
  ctx.imageSmoothingEnabled = false
  if (asset.kind === 'video') {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source)
    try {
      ctx.drawImage(await videoFrame(url, 0.5, 640), 0, 0, SAMPLES, SAMPLES)
    } finally {
      if (typeof source !== 'string') URL.revokeObjectURL(url)
    }
  } else if (asset.mime === 'image/svg+xml') {
    ctx.drawImage(await openPicture(source), 0, 0, SAMPLES, SAMPLES)
  } else {
    const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source
    // Away from the main thread, and without mixing neighbours.
    const small = await createImageBitmap(blob, {
      resizeWidth: SAMPLES,
      resizeHeight: SAMPLES,
      resizeQuality: 'pixelated',
    })
    ctx.drawImage(small, 0, 0)
    small.close()
  }
  return telling(ctx.getImageData(0, 0, SAMPLES, SAMPLES).data, COUNT)
}

const readings = new Map<string, Promise<string[]>>()
/** The same results without the wait. */
const read = new Map<string, string[]>()

const NONE: string[] = []

/** Colours of the picture on the selected device, the quickest way to something that belongs to it. Null while it is read. */
export function useScreenColours(): string[] | null {
  const asset = useEditor((x) => assetById(x, currentDevice(x)?.screen.assetId ?? null))
  const key = asset ? `${asset.id}|${asset.src ?? ''}` : ''
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!asset || read.has(key)) return
    let mounted = true
    let work = readings.get(key)
    if (!work) readings.set(key, (work = coloursOf(asset)))
    work
      // Media that is gone has no colours to offer.
      .catch(() => NONE)
      .then((colours) => {
        read.set(key, colours)
        if (mounted) refresh((n) => n + 1)
      })
    return () => {
      mounted = false
    }
  }, [asset, key])
  return key ? (read.get(key) ?? null) : NONE
}

/** Colours somebody chose for this project: what shows in its shots, the ones of `shotId` first. */
export function projectColours({ shots }: Project, shotId: string, most = 16): string[] {
  const found = new Set<string>()
  const add = (...colours: string[]) => {
    for (const c of colours) if (found.size < most) found.add(c.toLowerCase())
  }
  for (const shot of shots.toSorted((a, b) => Number(b.id === shotId) - Number(a.id === shotId))) {
    const { background, set, lighting, devices, layers, tracks } = shot
    if (background.type === 'color') add(background.color)
    if (background.type === 'gradient') add(...background.gradient.stops.map((x) => x.color))
    if (background.type === 'animated') add(...background.animated.colors)
    if (set.id !== 'none') add(set.color)
    for (const l of layers) {
      if (l.type === 'text') add(l.color)
      if (l.type === 'glass' && l.tint !== '#ffffff') add(l.tint)
    }
    for (const d of devices) if (d.look === 'clay') add(d.clayColor)
    if (lighting.key.color !== '#ffffff') add(lighting.key.color)
    for (const keys of Object.values(tracks)) for (const { v } of keys) if (typeof v === 'string') add(v)
  }
  return [...found]
}
