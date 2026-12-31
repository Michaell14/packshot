/**
 * Calls `beat` over and over, in a hidden tab as well. Browsers slow the timers
 * of a page nobody sees to one a minute, but not those of a worker. Returns a
 * function that ends it.
 */
export function startPulse(every: number, beat: () => void): () => void {
  let stop = () => {}
  const plain = () => {
    const timer = setInterval(beat, every)
    stop = () => clearInterval(timer)
  }
  try {
    const worker = new Worker(new URL('../../engine/export/timer.worker.ts', import.meta.url), { type: 'module' })
    stop = () => worker.terminate()
    worker.onmessage = () => {
      beat()
      worker.postMessage(every)
    }
    worker.onerror = () => {
      stop()
      plain()
    }
    worker.postMessage(every)
  } catch {
    // Where there are no workers, ordinary timers do as long as somebody looks.
    plain()
  }
  return () => stop()
}
