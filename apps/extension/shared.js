/** Settings, status and captures, shared by every part of the extension. */

/**
 * Where captures can go. `web` is `LINKS.studio` from packages/core/src/links.ts
 * with `editor/` added. Empty if the website has no address.
 */
export const EDITORS = {
  web: 'https://michaell14.github.io/packshot/editor/',
  /** Where `npm run dev` runs, spelled the same way. The browser keeps the projects of localhost apart from these. */
  local: 'http://127.0.0.1:5173/editor/',
}

/** What Chrome tells developers, and what that means for the person. */
const MEANINGS = [
  // Only a press on the button lets the extension see a tab. A popup that came back by itself has to do without.
  [/contents of the page|not been invoked/i, 'To capture this page, press the Packshot button in the toolbar.'],
  [/error page/i, 'This page did not load, so there is nothing to capture.'],
  // Pages of Chrome itself, its store and other extensions.
  [/cannot access|extensions gallery|cannot be scripted/i, 'Chrome does not let extensions work on this page.'],
  [/no tab with id|frame with id|frame was removed|tab was closed/i, 'The page was closed before the capture was done.'],
]

export const explain = (message) => MEANINGS.find(([words]) => words.test(message))?.[1] ?? message

/** Sizes a page can be laid out at. `scale` is the pixel density of the device. */
export const SIZES = {
  phone: { label: 'Phone', width: 393, height: 852, scale: 3 },
  tablet: { label: 'Tablet', width: 834, height: 1194, scale: 2 },
  laptop: { label: 'Laptop', width: 1440, height: 900, scale: 2 },
  desktop: { label: 'Desktop', width: 1920, height: 1080, scale: 2 },
}

/** Packshot only runs on secure pages, or on this computer while developing. */
export function parseEditorUrl(text) {
  try {
    const url = new URL(text)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    return url.protocol === 'https:' || (url.protocol === 'http:' && local) ? url.origin + url.pathname : null
  } catch {
    return null
  }
}

export async function editorUrl() {
  const { editor } = await chrome.storage.local.get({ editor: EDITORS.web || EDITORS.local })
  return editor
}

/** Permission pattern for the one site the extension may hand captures to. */
export const originPattern = (url) => `${new URL(url).origin}/*`

/* ----------------------------------------------------------------- status */

/**
 * What the extension is doing, kept for the browser session so the popup can
 * close and open again. `busy` and `error` are sentences for the person, and
 * `capturing` means that there is something to cancel.
 */
export const getStatus = () => chrome.storage.session.get({ busy: '', capturing: false, error: '', recording: 0 })
export const setStatus = (patch) => chrome.storage.session.set(patch)

/* --------------------------------------------------------------- captures */

function connect() {
  return new Promise((ok, fail) => {
    const request = indexedDB.open('captures', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('captures', { keyPath: 'id', autoIncrement: true })
    request.onsuccess = () => ok(request.result)
    request.onerror = () => fail(request.error)
  })
}

async function store(mode, run) {
  const db = await connect()
  try {
    return await new Promise((ok, fail) => {
      const tx = db.transaction('captures', mode)
      const request = run(tx.objectStore('captures'))
      tx.oncomplete = () => ok(request.result)
      tx.onabort = () => fail(tx.error)
    })
  } finally {
    db.close()
  }
}

/**
 * Captures wait here until the editor has them or the person removes them.
 * Saving keeps them: a click on a download does not tell whether the file was written.
 */
export const captures = {
  all: () => store('readonly', (s) => s.getAll()),
  add: (capture) => store('readwrite', (s) => s.add(capture)),
  remove: (id) => store('readwrite', (s) => s.delete(id)),
  clear: () => store('readwrite', (s) => s.clear()),
}
