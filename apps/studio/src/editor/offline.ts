import { publicUrl, siteRoot } from '@/lib/paths'
import { useEditor } from '@/store/store'
import { firstPicture } from './viewport/frames'

/** Addresses of this computer. Other apps use the same ones on other days, and a worker would still be there. */
const LOCAL = /^(localhost|127\.|\[::1\])/

/**
 * Has the browser fetch the rest of the editor in the background, so the next
 * visit works without a connection. Not for people who save data: it is about
 * ten megabytes. The rules it keeps are in `offline/worker.js`.
 */
export async function prepareOffline() {
  const { serviceWorker, connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
  if (!import.meta.env.PROD || !serviceWorker || LOCAL.test(location.hostname) || connection?.saveData) return
  await firstPicture
  if (!serviceWorker.controller) serviceWorker.addEventListener('controllerchange', keepSamples, { once: true })
  // Refused in private windows, and missing from a copy that was built without it. The editor does not depend on it.
  await serviceWorker.register(`${siteRoot}sw.js`, { scope: `${siteRoot}editor/` }).catch(() => {})
}

/**
 * On the first visit the samples of the open project came before there was a worker that could keep them. Asked for
 * again, they go through it.
 */
function keepSamples() {
  for (const { src } of useEditor.getState().project.assets) if (src) void fetch(publicUrl(src)).catch(() => {})
}
