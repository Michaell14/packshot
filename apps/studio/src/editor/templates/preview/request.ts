import { type Asset, type Project, usedAssets } from '@packshot/core'
import { loadLayerFont } from '@/engine/layers/fonts'
import type { View } from '@/engine'
import { openPicture } from '@/engine/media/picture'
import { resolveAsset } from '@/lib/media'
import { canvasOf, encode, videoFrame } from '@/lib/read-media'
import type { Face, Request } from './preview.worker'

/** Longest side of a recording's still. */
const STILL = 1600

/** Media as the worker can use it: it has no way to play a recording or to draw a vector file. */
const ready = new Map<string, Promise<Blob | string>>()

async function drawVector(blob: Blob, { width, height }: Asset): Promise<Blob> {
  const k = STILL / Math.max(width, height)
  const { canvas, ctx } = canvasOf(width * k, height * k)
  ctx.drawImage(await openPicture(blob), 0, 0, canvas.width, canvas.height)
  return encode(canvas)
}

async function still(source: Blob | string, at: number): Promise<Blob> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  try {
    return await encode(await videoFrame(url, at, STILL), 'image/jpeg', 0.92)
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url)
  }
}

async function prepared(asset: Asset, at: number): Promise<Blob | string> {
  const source = await resolveAsset(asset)
  if (asset.kind === 'video') return still(source, at)
  return typeof source !== 'string' && source.type === 'image/svg+xml' ? drawVector(source, asset) : source
}

/** The style sheet rules behind the fonts of a text. The worker has no style sheets of its own. */
function facesOf(families: ReadonlySet<string>): Face[] {
  const out: Face[] = []
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      // From another origin, such as the sheet of a browser extension.
      continue
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      const read = (name: string) => rule.style.getPropertyValue(name)
      const family = read('font-family').replace(/["']/g, '')
      if (!families.has(family)) continue
      const base = sheet.href ?? document.baseURI
      const source = read('src').replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, (_, url) => `url("${new URL(url, base)}")`)
      const or = (name: string, usual: string) => read(name) || usual
      out.push({
        family,
        source,
        weight: or('font-weight', 'normal'),
        style: or('font-style', 'normal'),
        unicodeRange: or('unicode-range', 'U+0-10FFFF'),
      })
    }
  }
  return out
}

/** Everything the worker needs to draw one moment of a project. */
export async function requestFor(
  whole: Project,
  view: View & { shotId: string },
  width: number,
  height: number,
): Promise<Omit<Request, 'id' | 'needed'>> {
  const shots = whole.shots.filter((s) => s.id === view.shotId)
  const used = usedAssets({ ...whole, shots, soundtrack: null })
  const texts = shots.flatMap((s) => s.layers.flatMap((l) => (l.type === 'text' ? [l] : [])))
  const media = new Map<string, Blob | string>()
  await Promise.all([
    ...texts.map((l) => loadLayerFont(l)),
    ...used.map(async (asset) => {
      const screens = shots.flatMap((s) => s.devices.flatMap((d) => [d.screen, d.screen2]))
      const at = (screens.find((x) => x?.assetId === asset.id)?.videoStart ?? 0) + view.time
      const key = `${asset.id}|${asset.src ?? ''}|${asset.kind === 'video' ? at.toFixed(1) : ''}`
      let job = ready.get(key)
      if (!job) ready.set(key, (job = prepared(asset, at)))
      // Media that is gone leaves its screen dark, here as everywhere.
      const source = await job.catch(() => ready.delete(key))
      if (typeof source !== 'boolean') media.set(asset.id, source)
    }),
  ])
  const assets = used.map((a): Asset => (a.kind === 'video' ? { ...a, kind: 'image', mime: 'image/jpeg', duration: 0 } : a))
  const fonts = facesOf(new Set(texts.map((l) => `${l.font} Variable`)))
  return { project: { ...whole, shots, assets, soundtrack: null }, view, width, height, media, fonts }
}
