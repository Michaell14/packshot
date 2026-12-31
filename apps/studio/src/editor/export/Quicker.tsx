import s from './export.module.css'
import type { Idea } from './quicker'
import { formatWait } from './settings'

/** Next to a long wait: what makes it shorter, one press away. */
export function Quicker<Change>({ ideas, onPick }: { ideas: Idea<Change>[]; onPick(change: Change): void }) {
  if (!ideas.length) return null
  return (
    <div className={s.quicker} role="group" aria-labelledby="quicker">
      <span id="quicker">Quicker with</span>
      {ideas.map(({ label, change, wait }) => (
        <button key={label} type="button" onClick={() => onPick(change)}>
          <span>{label}</span>
          <small>about {formatWait(wait)}</small>
        </button>
      ))}
    </div>
  )
}
