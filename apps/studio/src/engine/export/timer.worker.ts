/** Timers in a worker keep their pace when the tab is in the background. */
self.onmessage = ({ data }: MessageEvent<number>) => {
  setTimeout(() => (self as unknown as { postMessage(m: unknown): void }).postMessage(0), data)
}
