import type { Picture } from './layout'

/** Everything the picture is put together from while its shape changes. */
export interface Plates {
  frames: ImageBitmap[]
  /** What stands before the words in each format: the phone and the board. */
  fronts: ImageBitmap[]
  letters: ImageBitmap
}

const two = (i: number) => String(i).padStart(2, '0')

async function unpacked(url: string, options?: ImageBitmapOptions) {
  const response = await fetch(url, { priority: 'low' })
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return createImageBitmap(await response.blob(), options)
}

/** `side` is that of a square with as many pixels as a frame needs. A phone does not have to keep more in its memory. */
export async function loadPlates({ frames, formats }: Picture, folder: string, side: number): Promise<Plates> {
  const small = (ratio: number): ImageBitmapOptions | undefined =>
    side < 800 ? { resizeWidth: Math.round(side * Math.sqrt(ratio)), resizeQuality: 'high' } : undefined
  const [bitmaps, fronts, letters] = await Promise.all([
    Promise.all(frames.map(({ ratio }, i) => unpacked(`${folder}${two(i)}.webp`, small(ratio)))),
    Promise.all(formats.map((_, i) => unpacked(`${folder}front-${i}.webp`))),
    unpacked(`${folder}letters.webp`),
  ])
  return { frames: bitmaps, fronts, letters }
}
