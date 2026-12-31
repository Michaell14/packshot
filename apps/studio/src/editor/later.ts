import { type ComponentType, lazy, useEffect } from 'react'
import { useEditor } from '@/store/store'
import { firstPicture } from './viewport/frames'

/** Safari has no idle callback. */
const whenIdle = window.requestIdleCallback ?? ((fn: () => void) => setTimeout(fn, 1000))
const idle = () => new Promise<unknown>((ok) => whenIdle(ok, { timeout: 4000 }))

let queue: Promise<unknown> = firstPicture

/** In place of a part that could not be fetched. `watchParts` says so, and a dialog nobody sees must not stay open. */
function Missing() {
  useEffect(() => useEditor.getState().open(null), [])
  return null
}

/**
 * A component in a file of its own. It loads when it is first shown, or ahead
 * of time once the first picture is up and the page has nothing better to do.
 */
export function later<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  queue = queue.then(idle).then(load).catch(() => {})
  return lazy(() => load().then((x) => ({ default: x }), () => ({ default: Missing }))) as unknown as ComponentType<P>
}
