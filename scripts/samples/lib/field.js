/**
 * Signed distance to a shape drawn on a canvas, in canvas pixels. Negative inside.
 *
 * Every antialiased edge pixel gives one point on the true outline. Each pixel then
 * measures to the nearest of those points, so contours far from the shape stay as
 * smooth as the outline itself.
 */
export function distanceField(canvas) {
  const { width: w, height: h } = canvas
  const rgba = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data
  const a = Float32Array.from({ length: w * h }, (_, i) => rgba[i * 4 + 3] / 255)
  const at = (x, y) => a[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]
  const px = new Float32Array(w * h).fill(NaN)
  const py = new Float32Array(w * h)
  const cost = new Float64Array(w * h).fill(1e12)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const onEdge = a[i] > 0 && (a[i] < 1 || at(x - 1, y) === 0 || at(x + 1, y) === 0 || at(x, y - 1) === 0 || at(x, y + 1) === 0)
      if (!onEdge) continue
      let gx = at(x + 1, y - 1) + 1.414 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 1.414 * at(x - 1, y) - at(x - 1, y + 1)
      let gy = at(x - 1, y + 1) + 1.414 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 1.414 * at(x, y - 1) - at(x + 1, y - 1)
      const l = Math.hypot(gx, gy) || 1
      gx /= l
      gy /= l
      const d = edgeOffset(Math.abs(gx), Math.abs(gy), a[i])
      px[i] = x + gx * d
      py[i] = y + gy * d
      cost[i] = 0
    }
  const nearest = transform(cost, w, h)
  const field = new Float32Array(w * h)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const n = nearest[i]
      const nx = n % w
      const ny = (n - nx) / w
      let best = 1e12
      for (let yy = Math.max(0, ny - 1); yy <= Math.min(h - 1, ny + 1); yy++)
        for (let xx = Math.max(0, nx - 1); xx <= Math.min(w - 1, nx + 1); xx++) {
          const k = yy * w + xx
          const d = (px[k] - x) ** 2 + (py[k] - y) ** 2
          if (d < best) best = d
        }
      field[i] = a[i] > 0.5 ? -Math.sqrt(best) : Math.sqrt(best)
    }
  return field
}

/** How far the edge lies from the pixel centre along its normal, given how much of the pixel is covered. */
function edgeOffset(gx, gy, a) {
  const [lo, hi] = gx < gy ? [gx, gy] : [gy, gx]
  const corner = (0.5 * lo) / Math.max(hi, 1e-6)
  if (a < corner) return 0.5 * (lo + hi) - Math.sqrt(2 * lo * hi * a)
  if (a < 1 - corner) return (0.5 - a) * hi
  return -0.5 * (lo + hi) + Math.sqrt(2 * lo * hi * (1 - a))
}

/** Index of the nearest zero-cost pixel (Felzenszwalb and Huttenlocher), columns then rows. */
function transform(cost, w, h) {
  const n = Math.max(w, h)
  const f = new Float64Array(n)
  const g = new Int32Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  const from = Int32Array.from({ length: w * h }, (_, i) => i)
  const pass = (start, step, length) => {
    for (let i = 0; i < length; i++) {
      f[i] = cost[start + i * step]
      g[i] = from[start + i * step]
    }
    let k = 0
    v[0] = 0
    z[0] = -1e20
    z[1] = 1e20
    for (let q = 1; q < length; q++) {
      let s
      do {
        const r = v[k]
        s = (f[q] - f[r] + q * q - r * r) / (2 * (q - r))
      } while (s <= z[k] && --k > -1)
      v[++k] = q
      z[k] = s
      z[k + 1] = 1e20
    }
    k = 0
    for (let q = 0; q < length; q++) {
      while (z[k + 1] < q) k++
      cost[start + q * step] = f[v[k]] + (q - v[k]) ** 2
      from[start + q * step] = g[v[k]]
    }
  }
  for (let x = 0; x < w; x++) pass(x, w, h)
  for (let y = 0; y < h; y++) pass(y * w, 1, w)
  return from
}

/** Separable box blur, run three times to approximate a Gaussian. Softens the creases between contours. */
export function soften(field, w, h, radius) {
  const out = new Float32Array(field.length)
  const line = (src, dst, start, step, length) => {
    let sum = 0
    const at = (i) => src[start + Math.min(length - 1, Math.max(0, i)) * step]
    for (let i = -radius; i <= radius; i++) sum += at(i)
    for (let i = 0; i < length; i++) {
      dst[start + i * step] = sum / (radius * 2 + 1)
      sum += at(i + radius + 1) - at(i - radius)
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) line(field, out, y * w, 1, w)
    for (let x = 0; x < w; x++) line(out, field, x, w, h)
  }
  return field
}
