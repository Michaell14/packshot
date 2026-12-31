import type { Kind } from './scenes'

/** A picture for the screen. `url` stays valid until `release`. */
export interface Shown {
  file: File
  url: string
  image: HTMLImageElement
  kind: Kind
  release: () => void
}

/** Their screenshot as a project of the studio names it. `id` is where the file is kept. */
export const theirs = ({ naturalWidth: width, naturalHeight: height }: HTMLImageElement, id = 'screen') => ({
  id,
  name: 'Your screenshot',
  width,
  height,
})

/** The same for a picture of the page. The page shows a smaller copy, but its attributes have the size of the file. */
export const sampled = (copy: HTMLImageElement, name: string) => {
  const [width, height] = ['width', 'height'].map((side) => Number(copy.getAttribute(side)))
  return { id: 'screen', name, src: copy.dataset.sample, width, height }
}

export class NotAPicture extends Error {}

/** A phone screenshot is clearly taller than wide. So is a picture of a whole web page, but that one is wide in pixels. */
export function kindFor(width: number, height: number): Kind {
  const tall = height / width >= 1.2
  const page = width >= 1360 && height / width > 2.4
  return tall && !page ? 'phone' : 'laptop'
}

/** Reads a file without sending it anywhere. */
export async function readPicture(file: File): Promise<Shown> {
  if (/^(video|audio)\//.test(file.type)) throw new NotAPicture('This print takes stills. The studio takes recordings too.')
  const url = URL.createObjectURL(file)
  const release = () => URL.revokeObjectURL(url)
  const image = new Image()
  image.src = url
  try {
    await image.decode()
    const { naturalWidth, naturalHeight } = image
    if (!naturalWidth || !naturalHeight) throw new Error('Empty')
    return { file, url, image, kind: kindFor(naturalWidth, naturalHeight), release }
  } catch {
    release()
    throw new NotAPicture('This browser cannot read that file. A PNG, JPEG or WebP works.')
  }
}
