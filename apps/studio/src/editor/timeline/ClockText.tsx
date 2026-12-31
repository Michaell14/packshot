import { clockParts } from './clock'
import s from './timeline.module.css'

/** A moment as seconds and frames, in two sizes. */
export function ClockText({ time, fps }: { time: number; fps: number }) {
  const [seconds, frames] = clockParts(time, fps)
  return (
    <span className={s.time} title="Seconds and frames">
      {seconds}
      <small>{frames}</small>
    </span>
  )
}
