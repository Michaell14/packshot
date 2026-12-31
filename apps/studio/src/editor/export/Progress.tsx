import { useState } from 'react'
import { Button, SECOND_CLICK } from '@/ui'
import s from './export.module.css'
import { formatWait } from './settings'
import type { Working } from './useJob'
import { KEEP_OPEN } from './words'

interface ProgressProps {
  phase: Working
  percent: number
  /** What is being made right now, in a few words. */
  status: string
  film: boolean
}

export function Progress({ phase: { progress }, percent, status, film }: ProgressProps) {
  return (
    <div className={s.side}>
      <div className={s.progress}>
        <b>{percent}%</b>
        <div
          className={s.bar}
          role="progressbar"
          aria-label="Export progress"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${(progress?.done ?? 0) * 100}%` }} />
        </div>
        <p>{status}</p>
        <p>{progress?.remaining != null ? `About ${formatWait(progress.remaining)} left` : ' '}</p>
        {film && <p className={s.note}>{KEEP_OPEN}</p>}
      </div>
    </div>
  )
}

interface CancelProps {
  /** Cancelling costs what is done so far, so it is asked when it was not meant. */
  stopping?: boolean
  onKeep(): void
  onCancel(): void
}

export function Cancel({ stopping, onKeep, onCancel }: CancelProps) {
  const [began] = useState(() => performance.now())
  if (!stopping)
    return (
      <div className={s.actions}>
        <Button className={s.big} wide autoFocus onClick={() => performance.now() - began > SECOND_CLICK && onCancel()}>
          Cancel
        </Button>
      </div>
    )
  return (
    <div className={s.actions} role="alertdialog" aria-label="Stop the export?">
      <Button className={s.big} wide autoFocus onClick={onKeep}>
        Keep going
      </Button>
      <Button className={s.big} wide variant="solid" onClick={onCancel}>
        Stop export
      </Button>
    </div>
  )
}
