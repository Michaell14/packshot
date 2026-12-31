/** Pixels a finger has to go sideways, and clearly more so than up or down, before a slider goes with it. */
const SURE = 9

/**
 * Keeps a slider still while a finger only scrolls past it. Browsers move it as soon as it is touched and leave it there
 * when the page takes the finger over. A tap still counts, and the mouse is left alone.
 */
export function steady(range: HTMLInputElement, signal?: AbortSignal) {
  let held: { x: number; y: number; before: string; meant: string; moves: boolean } | null = null
  const letGo = (value: string | undefined) => {
    held = null
    if (value === undefined || value === range.value) return
    range.value = value
    range.dispatchEvent(new Event('input', { bubbles: true }))
  }
  range.addEventListener('pointerdown', ({ pointerType, clientX: x, clientY: y }) => {
    const { value } = range
    held = pointerType === 'touch' ? { x, y, before: value, meant: value, moves: false } : null
  }, { signal })
  range.addEventListener('pointermove', ({ clientX, clientY }) => {
    if (!held) return
    const across = Math.abs(clientX - held.x)
    held.moves ||= across > SURE && across > 1.5 * Math.abs(clientY - held.y)
  }, { signal })
  // First of all, so that nobody else hears of a value that does not count yet.
  range.addEventListener('input', (e) => {
    if (!held || held.moves) return
    held.meant = range.value
    range.value = held.before
    e.stopImmediatePropagation()
  }, { signal, capture: true })
  range.addEventListener('pointerup', () => letGo(held?.moves ? undefined : held?.meant), { signal })
  range.addEventListener('pointercancel', () => letGo(held?.before), { signal })
}
