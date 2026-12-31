import { type Project, segments, totalDuration } from '@packshot/core'
import { ClockText } from '../timeline/ClockText'
import { moves } from '../timeline/recording'
import { spokenTime } from '../timeline/clock'
import s from './export.module.css'

/** Whether one moment of a project looks different from another. */
export const hasMoments = (project: Project) =>
  project.shots.length > 1 || project.shots.some((shot) => moves(project, shot))

interface MomentProps {
  project: Project
  time: number
  disabled: boolean
  onChange(time: number): void
}

/** Moves the preview through the film, with a mark at every cut. */
export function Moment({ project, time, disabled, onChange }: MomentProps) {
  const { fps } = project.canvas
  // The end belongs to no frame.
  const last = Math.max(0, Math.round(totalDuration(project) * fps) - 1) / fps
  const cuts = segments(project.shots).slice(1)
  return (
    <div className={s.moment}>
      <div className={s.track}>
        {cuts.map(({ shot, start }) => (
          <i key={shot.id} style={{ left: `${(start / last) * 100}%` }} />
        ))}
        <input
          type="range"
          aria-label="Moment"
          aria-valuetext={spokenTime(time, fps)}
          min={0}
          max={last}
          step={1 / fps}
          value={Math.min(time, last)}
          disabled={disabled}
          onChange={(e) => onChange(Math.round(e.target.valueAsNumber * fps) / fps)}
        />
      </div>
      <span aria-hidden="true">
        <ClockText time={time} fps={fps} />
      </span>
    </div>
  )
}
