/** A picture that did not arrive cannot be painted. Trying to throws. */
export const drawable = (image: CanvasImageSource | null): image is CanvasImageSource =>
  !!image && !(image instanceof HTMLImageElement && !(image.complete && image.naturalWidth))

/** Its own size in pixels, not the one it is shown at. */
export const sizeOf = (image: CanvasImageSource) =>
  image instanceof HTMLImageElement
    ? { width: image.naturalWidth, height: image.naturalHeight }
    : (image as ImageBitmap | HTMLCanvasElement)
