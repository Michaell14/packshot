import { notify } from '@/lib/notices'

/**
 * Most of the editor arrives when it is first needed. By then it can be out of
 * reach: the connection is gone, or an update has replaced the files this page
 * was built with. Vite reports every import that fails, so one place can say so.
 */
export function watchParts() {
  window.addEventListener('vite:preloadError', () => {
    if (!navigator.onLine) {
      notify({
        id: 'part',
        text: 'You are offline, and this part of the editor has not been loaded yet. Reload the page once you are back online.',
        seconds: 12,
      })
      return
    }
    notify({
      id: 'part',
      text: 'Part of the editor could not be loaded. Packshot may have been updated since you opened this page. Your project is still here after a reload.',
      actions: [{ label: 'Reload', onSelect: () => location.reload() }],
      seconds: 0,
    })
  })
}
