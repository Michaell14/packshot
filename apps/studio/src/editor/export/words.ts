import type { ExportProgress, ExportResult } from '@/engine/export'
import { formatBytes, formatWait } from './settings'
import type { Done } from './useJob'

/** What an export says, on the page and to people who listen instead of look. */

export const KEEP_OPEN = 'You can switch to another tab. Keep this one open.'
export const STOPPED = 'Export stopped, no file was written.'

const UNITS: Record<string, string> = { s: 'second', min: 'minute', h: 'hour' }

/** "2 minutes". A short form would be read out the way it is written. */
const spoken = (seconds: number) =>
  formatWait(seconds).replace(/(\d+) (s|min|h)\b/g, (_, n, unit) => `${n} ${UNITS[unit]}${n === '1' ? '' : 's'}`)

/** `wait` is in seconds, 0 as long as nobody knows. */
export const started = (wait: number, film: boolean) =>
  ['Export started.', wait && `It takes about ${spoken(wait)}.`, film && KEEP_OPEN].filter(Boolean).join(' ')

const QUARTERS = ['', 'A quarter', 'Half', 'Three quarters']
/** Milliseconds between two reports, at least. */
const PAUSE = 60_000

/** Knows when a long export has something to report: at every quarter, but not again within a minute. */
export function milestones(began: number) {
  let [quarter, last] = [0, began]
  return ({ done, remaining }: Pick<ExportProgress, 'done' | 'remaining'>, now: number): string | null => {
    const at = Math.min(3, Math.floor(done * 4))
    if (at <= quarter) return null
    quarter = at
    if (now - last < PAUSE) return null
    last = now
    return `${QUARTERS[at]} done${remaining == null ? '' : `, about ${spoken(remaining)} left`}`
  }
}

export const factsOf = ({ width, height, bytes, mime }: ExportResult) =>
  // The pictures in a zip may have several sizes.
  mime === 'application/zip' ? formatBytes(bytes) : `${width} × ${height}, ${formatBytes(bytes)}`

/** Where the files went. A folder is named in the title already. */
export const placeOf = ({ files, folder, chosen }: Done) =>
  folder ? '' : chosen ? 'Saved where you chose.' : `${files.length === 1 ? 'It is' : 'They are'} in the downloads of this browser.`

export const titleOf = ({ files, folder }: Done) =>
  files.length === 1 ? files[0].name : `${files.length} files${folder ? ` in ${folder}` : ''}`

/** The last word on an export. What went wrong comes first, and nothing is called exported that nobody has. */
export function ended(phase: Done): string {
  const { files, copied, unsaved, early, note } = phase
  const what = files.length === 1 ? `${titleOf(phase)}, ${factsOf(files[0])}` : titleOf(phase)
  const result = copied ? `Copied, ${factsOf(files[0])}.` : unsaved ? '' : `Exported ${what}. ${placeOf(phase)}`
  return (early ? [note, result] : [result, note]).filter(Boolean).join(' ').trim()
}
