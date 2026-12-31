import { el } from './dom'

/** After this long a machine is slow, and people should hear it. */
const PATIENCE = 15_000

/**
 * The strip on a picture whose camera is not ready yet. Whoever has already moved something then knows that it was
 * noticed and will be shown.
 */
export function createWait(patience: string) {
  const strip = el('p', { class: 'hands-wait', role: 'status', hidden: true })
  let late = 0
  /** From 0, when the work begins, to 1, when there is nothing to wait for any more. */
  function wait(share: number) {
    if (share === 0) {
      strip.textContent = 'Getting the camera ready'
      clearTimeout(late)
      late = window.setTimeout(() => (strip.textContent = patience), PATIENCE)
    }
    if (share === 1) clearTimeout(late)
    strip.hidden = share === 1
    strip.style.setProperty('--done', String(share))
  }
  return { strip, wait }
}
