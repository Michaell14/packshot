import * as THREE from 'three'

/**
 * The few things of a page the engine asks for, in a worker. Import this
 * before the engine. Whatever is not here has no business in a still picture:
 * recordings arrive as pictures of one moment.
 */

/** Never plays. The engine makes one for every recording. */
const element = () => ({ addEventListener() {}, removeEventListener() {}, removeAttribute() {}, pause() {}, load() {} })

const noFonts = { add() {}, load: async () => [], check: () => true }

const page = {
  hidden: false,
  fonts: (self as unknown as { fonts?: FontFaceSet }).fonts ?? noFonts,
  createElement: (tag: string) => (tag === 'canvas' ? new OffscreenCanvas(1, 1) : element()),
}

/** Enough of an image element to measure a picture with. */
class Picture {
  naturalWidth = 0
  naturalHeight = 0
  onload?: () => void
  onerror?: () => void

  set src(url: string) {
    read(url).then(
      (bitmap) => {
        this.naturalWidth = bitmap.width
        this.naturalHeight = bitmap.height
        bitmap.close()
        this.onload?.()
      },
      () => this.onerror?.(),
    )
  }
}

async function read(url: string, options?: ImageBitmapOptions): Promise<ImageBitmap> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return createImageBitmap(await response.blob(), options)
}

Object.assign(self, { document: page, Image: Picture, CanvasRenderingContext2D: OffscreenCanvasRenderingContext2D })

// Bitmaps go to the GPU as they are, so they are turned over here where three would do it on the way.
THREE.ImageLoader.prototype.load = function (this: THREE.ImageLoader, url, onLoad, _, onError) {
  const { manager } = this
  const address = manager.resolveURL(url)
  manager.itemStart(address)
  read(address, { imageOrientation: 'flipY', premultiplyAlpha: 'none' })
    .then((bitmap) => onLoad?.(bitmap as unknown as HTMLImageElement))
    .catch((error) => {
      onError?.(error)
      manager.itemError(address)
    })
    .finally(() => manager.itemEnd(address))
  return undefined as unknown as HTMLImageElement
}
