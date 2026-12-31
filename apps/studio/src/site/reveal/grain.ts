const SIZE = 256
/** The strongest speck, out of 255. The steps it has to hide are one or two wide. */
const STRENGTH = 7

/**
 * A film grain that can hardly be seen. The frames are compressed so far that long gradients turn into faint squares,
 * and a large window enlarges those. In the files the grain would cost many times what it costs here.
 */
export function grainFor(context: CanvasRenderingContext2D): CanvasPattern {
  const tile = document.createElement('canvas')
  tile.width = tile.height = SIZE
  const specks = new ImageData(SIZE, SIZE)
  for (let i = 0; i < specks.data.length; i += 4) {
    const speck = Math.random() * 2 - 1
    specks.data.fill(speck > 0 ? 255 : 0, i, i + 3)
    specks.data[i + 3] = Math.round(Math.abs(speck) * STRENGTH)
  }
  tile.getContext('2d')!.putImageData(specks, 0, 0)
  return context.createPattern(tile, 'repeat')!
}

/** Lays the grain over what is clipped, pixel for pixel. It lies differently on every frame, and still on a still one. */
export function layGrain(c: CanvasRenderingContext2D, grain: CanvasPattern, f: number) {
  c.save()
  // Whole pixels, or the specks would blur into each other.
  const [x, y] = [97, 61].map((far) => Math.floor(((f * far) % 1) * SIZE))
  c.setTransform(1, 0, 0, 1, -x, -y)
  c.fillStyle = grain
  c.fillRect(0, 0, c.canvas.width + SIZE, c.canvas.height + SIZE)
  c.restore()
}
