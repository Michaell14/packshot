/** Pixels in the largest picture that is ever decoded. An import is brought down to an 8K square. */
export const MOST_PIXELS = 8192 * 8192

/** Reads how large a picture is from its header. Decoding first would let a tiny file claim gigabytes. */
export async function pictureSize(blob: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    await new Promise((ok, fail) => {
      image.onload = ok
      image.onerror = () => fail(new Error('This is not a picture the browser can read'))
      image.src = url
    })
    return { width: image.naturalWidth, height: image.naturalHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}
