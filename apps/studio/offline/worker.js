/*
 * Lets the editor open without a connection once somebody has used it.
 *
 * It must never show half of an old release with half of a new one. So:
 * - With a connection the page always comes from the server, and what the page names comes with it. Nothing here can
 *   hold an update back.
 * - Only files whose name changes with their content are taken from the cache first.
 * - A release counts once every file of it has arrived with the right fingerprint. Its page goes in last and says so.
 *   Without a connection the newest such release opens, and none that is incomplete.
 *
 * `scripts/offline.mjs` fills in the first two lines and puts the result into the build as sw.js. It only looks after
 * the editor. The pages of the website never go through it.
 */
const FILES = {}
const PAGE = 'editor/'

const ROOT = new URL('./', self.location).href
/** Several copies of Packshot can share a domain, so the address is part of the name. */
const FAMILY = `packshot ${ROOT} `
/** Shown when they were seen before. Too large to fetch for everybody. */
const WHEN_USED = /^(samples|templates)\//

/** Oldest first. */
const releases = async () => (await caches.keys()).filter((name) => name.startsWith(FAMILY)).sort()
const isWhole = async (name) => !!(await caches.match(ROOT + PAGE, { cacheName: name }))

/** Looks through the releases, the newest first. */
async function kept(path, whole = false) {
  for (const name of (await releases()).reverse()) {
    if (whole && !(await isWhole(name))) continue
    const found = await caches.match(ROOT + path, { cacheName: name, ignoreVary: true })
    if (found) return found
  }
}

async function fingerprint(response) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()))
  return btoa(String.fromCharCode(...digest))
}

/** One file of this release. What the last release had already is not fetched again. */
async function take(path) {
  const hash = FILES[path]
  const old = await kept(path)
  if (old && (await fingerprint(old.clone())) === hash) return old
  // The browser compares the fingerprint, and refuses a file of any other release.
  const fresh = await fetch(ROOT + path, { cache: 'no-cache', integrity: `sha256-${hash}` })
  if (!fresh.ok) throw new Error(`${path} answered ${fresh.status}`)
  return fresh
}

async function install() {
  // Asked for first, so that nothing else is fetched when it is not the page of this release.
  const page = await take(PAGE)
  const name = FAMILY + Date.now()
  const cache = await caches.open(name)
  const rest = Object.keys(FILES).filter((path) => path !== PAGE)
  const lane = async () => {
    for (let path = rest.pop(); path; path = rest.pop()) await cache.put(ROOT + path, await take(path))
  }
  try {
    await Promise.all([lane(), lane(), lane(), lane()])
    await cache.put(ROOT + PAGE, page)
  } catch (error) {
    // The browser tries again on the next visit.
    await caches.delete(name)
    throw error
  }
  await self.skipWaiting()
}

/** Keeps this release and the one before, which other tabs may still run. */
async function tidy() {
  const names = await releases()
  const whole = []
  for (const name of names) if (await isWhole(name)) whole.push(name)
  for (const name of names) if (!whole.slice(-2).includes(name)) await caches.delete(name)
  await self.clients.claim()
}

async function keep(path, response) {
  const newest = (await releases()).at(-1)
  if (newest) await (await caches.open(newest)).put(ROOT + path, response)
}

async function fromServer(request, path) {
  try {
    // Asks even when the browser has a copy. That copy can be from the release before.
    const response = await fetch(request, { cache: 'no-cache' })
    if (response.status === 200 && WHEN_USED.test(path)) keep(path, response.clone()).catch(() => {})
    return response
  } catch (error) {
    const found = await kept(path, true)
    if (found) return found
    throw error
  }
}

self.addEventListener('install', (e) => e.waitUntil(install()))
self.addEventListener('activate', (e) => e.waitUntil(tidy()))
self.addEventListener('fetch', (e) => {
  const { request } = e
  const [address] = request.url.split(/[?#]/)
  // A player asks for pieces of a film, which a cache cannot hand out.
  if (request.method !== 'GET' || !address.startsWith(ROOT) || request.headers.has('range')) return
  const path = decodeURI(address.slice(ROOT.length))
  if (request.mode === 'navigate') e.respondWith(fromServer(request, PAGE))
  else if (path.startsWith('assets/')) e.respondWith(kept(path).then((found) => found ?? fetch(request)))
  else e.respondWith(fromServer(request, path))
})
