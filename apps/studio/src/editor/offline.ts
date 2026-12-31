import { siteRoot } from '@/lib/paths'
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
  // Refused in private windows, and missing from a copy that was built without it. The editor does not depend on it.
  await serviceWorker.register(`${siteRoot}sw.js`, { scope: `${siteRoot}editor/` }).catch(() => {})
}
