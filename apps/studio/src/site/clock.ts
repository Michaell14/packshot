import { clockParts } from '../editor/timeline/clock'

/** A moment as the editor writes it: seconds, and smaller the frames left over. */
export function createClock(fps: number, time = 0) {
  const face = document.createElement('span')
  const seconds = new Text()
  const frames = document.createElement('small')
  face.append(seconds, frames)
  const show = (at: number) => ([seconds.data, frames.textContent] = clockParts(at, fps))
  show(time)
  return { face, show }
}
