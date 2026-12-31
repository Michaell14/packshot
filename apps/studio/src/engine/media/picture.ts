import { MOST_PIXELS, pictureSize } from './size'

/** The whole file as an address. */
const inline = (file: Blob) =>
  new Promise<string>((ok, fail) => {
    const reader = new FileReader()
    reader.onload = () => ok(reader.result as string)
    reader.onerror = () => fail(reader.error)
    reader.readAsDataURL(file)
  })

/**
 * Opens a picture in the page, ready to be drawn. That is the only way to a
 * vector file. One with HTML text in it locks the canvas it is drawn on, unless
 * its address holds the file itself. Whatever a picture points to outside of
 * itself is never loaded, from either kind of address.
 */
export async function openPicture(source: Blob | string): Promise<HTMLImageElement> {
  const vector = typeof source !== 'string' && source.type === 'image/svg+xml'
  const url = typeof source === 'string' ? source : vector ? await inline(source) : URL.createObjectURL(source)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    // Does nothing to an address of any other kind.
    URL.revokeObjectURL(url)
  }
}

/**
 * Whether a picture has more pixels than any that is stored here, with a little room for rounding. Project files are
 * not read the way imports are, so they can hold anything. Vector files are drawn at a size that suits.
 */
export async function isTooLarge(picture: Blob): Promise<boolean> {
  if (picture.type === 'image/svg+xml') return false
  const { width, height } = await pictureSize(picture)
  return width * height > MOST_PIXELS * 1.05
}
