/** Turns a tab into pictures. Runs in the service worker. */

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))

let cancelled = false

/** Ends the capture under way before its next step. The page is put back as usual. */
export function cancel() {
  cancelled = true
}

/** Canvases beyond this fail in Chrome. */
const MAX_SIDE = 32_000
const MAX_PIXELS = 120e6
/** Rows Packshot takes. It leaves out the end of a longer page, see `textureFit` in apps/studio/src/lib/read-media.ts. */
const EDITOR_SIDE = 16_384
/** Columns it keeps. A wider page is made smaller first, so more rows of it fit. */
const SHARP = 2880

/** Calls a function of `page/page.js` in the tab. A page that was left or reloaded meanwhile does not have it any more. */
async function inPage(tabId, name, arg = null) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (n, a) => globalThis.packshotPage && { value: await globalThis.packshotPage[n](a) },
    args: [name, arg],
  })
  if (!result) throw new Error('The page changed before the capture was done. Try again.')
  return result.value
}

/** Chrome allows two pictures of a tab per second. */
const GAP = 520
let last = 0

/** The window a tab is in. Chrome pictures the tab a window shows, whichever that is, so it has to be this one. */
async function windowShowing(tab) {
  const { active, windowId } = await chrome.tabs.get(tab.id)
  if (!active) throw new Error('Stay on the tab while it is captured.')
  return windowId
}

async function snap(tab) {
  await wait(Math.max(0, last + GAP - Date.now()))
  for (let attempt = 0; ; attempt++) {
    last = Date.now()
    try {
      const url = await chrome.tabs.captureVisibleTab(await windowShowing(tab), { format: 'png' })
      await windowShowing(tab)
      return await createImageBitmap(await (await fetch(url)).blob())
    } catch (error) {
      // Chrome refuses to picture some tabs. If the person went to one, that is the thing to say.
      await windowShowing(tab)
      if (attempt === 3 || !/quota|MAX_CAPTURE/i.test(error.message)) throw error
      await wait(GAP)
    }
  }
}

/** `density` goes along, because the pixels alone do not tell a phone from a window that is as wide. */
async function encode(canvas, density) {
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return { blob, width: canvas.width, height: canvas.height, density }
}

/** Cuts a rectangle, given in page pixels, out of one picture. */
function cut(bitmap, scale, { x, y, width, height }) {
  const left = Math.max(0, Math.round(x * scale))
  const top = Math.max(0, Math.round(y * scale))
  const w = Math.min(bitmap.width, Math.round((x + width) * scale)) - left
  const h = Math.min(bitmap.height, Math.round((y + height) * scale)) - top
  const canvas = new OffscreenCanvas(Math.max(1, w), Math.max(1, h))
  canvas.getContext('2d').drawImage(bitmap, -left, -top)
  return canvas
}

/** Draws rows `from` to `wantedTo` of the unrolled page, or as many as a canvas can hold, one screen at a time. */
async function unroll(tab, page, from, wantedTo, onProgress) {
  const { pane, width, height, total, density } = page
  const across = width * density
  const rows = Math.min(MAX_SIDE, MAX_PIXELS / across, EDITOR_SIDE * Math.max(1, across / SHARP))
  const room = Math.floor(rows / density)
  const to = Math.min(wantedTo, from + room)
  const above = pane.y
  const below = height - pane.y - pane.height
  const end = total - height
  const first = Math.max(0, Math.min(end, from - above))
  const stop = Math.max(first, Math.min(end, to - height))
  // Two rows of overlap hide the rounding of fractional pixel densities.
  const step = pane.height - 2
  const steps = Math.ceil((stop - first) / step) + 1

  let canvas
  let ctx
  let scale
  let reached = 0
  for (let i = 0; i < steps; i++) {
    if (cancelled) throw new Error('Cancelled')
    onProgress(i, steps)
    const wanted = Math.min(stop, first + i * step)
    const at = await inPage(tab.id, 'scroll', { to: wanted, first: wanted === 0, last: i === steps - 1 })
    const bitmap = await snap(tab)
    if (!canvas) {
      scale = bitmap.width / width
      canvas = new OffscreenCanvas(bitmap.width, Math.max(1, Math.round((to - from) * scale)))
      ctx = canvas.getContext('2d')
      // Smoothing would blend the row next to it into the stretched one below.
      ctx.imageSmoothingEnabled = false
    }
    const px = (v) => Math.round(v * scale)
    const top = px(at - from)
    const inner = [px(pane.x), px(pane.y), px(pane.width), px(pane.height)]
    if (i === 0) {
      ctx.drawImage(bitmap, 0, top)
      // Beside a scrolling pane the sidebar ends with the window, so its last row carries on down.
      const edge = px(above + pane.height) - 1
      ctx.drawImage(bitmap, 0, edge, bitmap.width, 1, 0, top + edge, bitmap.width, canvas.height)
    }
    ctx.drawImage(bitmap, ...inner, inner[0], top + inner[1], inner[2], inner[3])
    if (i === steps - 1 && below > 0) {
      const start = px(above + pane.height)
      const rest = [bitmap.width, bitmap.height - start]
      ctx.drawImage(bitmap, 0, start, ...rest, 0, top + start, ...rest)
    }
    reached = top + bitmap.height
    bitmap.close()
  }
  // A page can lose height on the way, when what slid in has arrived or a placeholder made room for less.
  if (canvas.height - reached > 2 * scale)
    canvas = cut(canvas, 1, { x: 0, y: 0, width: canvas.width, height: reached })
  return { canvas, scale, shortened: to < wantedTo }
}

/* ------------------------------------------------------------ device size */

/**
 * Lays the page out at a device's size while `work` runs. The window is
 * resized and zoomed together, which gives the pixel density of the device
 * even on an ordinary monitor. Screens shorter than the device are made up for
 * by scrolling.
 */
async function atSize(tab, size, work) {
  const before = await chrome.windows.get(tab.windowId)
  const zoom = await chrome.tabs.getZoom(tab.id)
  const { scope } = await chrome.tabs.getZoomSettings(tab.id)
  const measure = async () => {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({
        width: innerWidth,
        height: innerHeight,
        density: devicePixelRatio,
        screen: { left: screen.availLeft, top: screen.availTop, width: screen.availWidth, height: screen.availHeight },
      }),
    })
    return result
  }
  try {
    await chrome.tabs.setZoomSettings(tab.id, { scope: 'per-tab' })
    if (before.state !== 'normal') await chrome.windows.update(before.id, { state: 'normal' })
    const start = await measure()
    const window = await chrome.windows.get(before.id)
    const wanted = Math.min(5, Math.max(0.3, size.scale / (start.density / zoom)))
    // Chrome refuses windows that reach far beyond the screen.
    const fit = (side) =>
      Math.min(start.screen[side], Math.round(size[side] * wanted + window[side] - start[side] * zoom))
    const { left, top } = start.screen
    await chrome.windows.update(before.id, { left, top, width: fit('width'), height: fit('height') })
    await wait(350)
    // The window may not have reached the size asked for. Zoom settles the difference.
    const reached = await measure()
    await chrome.tabs.setZoom(tab.id, Math.min(5, Math.max(0.25, (reached.width * zoom) / size.width)))
    await wait(500)
    return await work()
  } finally {
    await chrome.tabs.setZoom(tab.id, zoom).catch(() => {})
    await chrome.tabs.setZoomSettings(tab.id, { scope }).catch(() => {})
    const { left, top, width, height, state } = before
    await chrome.windows.update(before.id, state === 'normal' ? { left, top, width, height } : { state })
  }
}

/* ------------------------------------------------------------------ modes */

/** Each resolves to a canvas and its pixels per point, and says when it had to leave out the end. */
const modes = {
  async visible(tab, size, onProgress) {
    const page = await inPage(tab.id, 'prepare', { unroll: false })
    if (size && page.height < size.height) {
      const tall = await inPage(tab.id, 'prepare', { unroll: true })
      return unroll(tab, tall, 0, Math.min(size.height, tall.total), onProgress)
    }
    const bitmap = await snap(tab)
    const scale = bitmap.width / page.width
    const height = size?.height ?? page.height
    return { canvas: cut(bitmap, scale, { x: 0, y: 0, width: page.width, height }), scale }
  },

  async page(tab, _size, onProgress) {
    const page = await inPage(tab.id, 'prepare', { unroll: true })
    return unroll(tab, page, 0, page.total, onProgress)
  },

  async element(tab, _size, onProgress) {
    const view = await inPage(tab.id, 'prepare', { unroll: false })
    const found = await inPage(tab.id, 'reveal')
    if (found.fits) {
      const bitmap = await snap(tab)
      const scale = bitmap.width / view.width
      return { canvas: cut(bitmap, scale, found), scale }
    }
    const page = await inPage(tab.id, 'prepare', { unroll: true })
    const { row, x, width, height } = await inPage(tab.id, 'locate')
    // A bar under a scrolling pane would cover the end of the element. `cut` takes the rows for it off again.
    const bar = page.height - page.pane.y - page.pane.height
    const { canvas, scale, shortened } = await unroll(tab, page, row, row + height + bar, onProgress)
    return { canvas: cut(canvas, scale, { x, y: 0, width, height }), scale, shortened }
  },
}

/** Captures a tab. Resolves to null when the person cancels. */
export async function capture(tab, mode, size, onProgress) {
  cancelled = false
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page/page.js'] })
  const work = async () => {
    try {
      const { canvas, scale, shortened } = await modes[mode](tab, size, onProgress)
      const picture = await encode(canvas, scale)
      return cancelled ? null : { picture, shortened }
    } catch (error) {
      if (cancelled) return null
      throw error
    } finally {
      // A page that is gone has nothing to put back.
      await inPage(tab.id, 'restore').catch(() => {})
    }
  }
  if (mode === 'element' && !(await inPage(tab.id, 'pick'))) return null
  return size ? atSize(tab, size, work) : work()
}
