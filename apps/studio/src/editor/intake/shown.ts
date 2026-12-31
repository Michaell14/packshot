import { useEditor } from '@/store/store'
import { onFrame } from '../viewport/frames'

/** Knows whether the last change has reached the screen, which can take seconds while a new device loads. */

/** Milliseconds after which nobody waits any longer. Without a graphics card there never is a picture. */
const PATIENCE = 20_000

let behind = true
const waiting = new Set<() => void>()

useEditor.subscribe((s, before) => {
  if (s.project !== before.project) behind = true
})
onFrame(({ complete }) => {
  // A dark screen in the right device is not what anybody waits for.
  if (!behind || !complete) return
  behind = false
  for (const fn of [...waiting]) fn()
})

/** Calls back once the picture shows the last change, at once if it already does. Returns a function that calls it off. */
export function whenShown(done: () => void): () => void {
  if (!behind) {
    done()
    return () => {}
  }
  const stop = () => {
    waiting.delete(finish)
    clearTimeout(timer)
  }
  const finish = () => {
    stop()
    done()
  }
  const timer = setTimeout(finish, PATIENCE)
  waiting.add(finish)
  return stop
}
