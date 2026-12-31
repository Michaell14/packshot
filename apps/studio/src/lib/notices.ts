import { create } from 'zustand'

export interface NoticeAction {
  label: string
  onSelect(): void
}

export interface Notice {
  /** A notice replaces the one with the same id, so repeats never pile up. */
  id: string
  text: string
  actions?: NoticeAction[]
  /** Seconds on screen. 0 keeps it until dismissed. */
  seconds?: number
  /** Shows progress and cannot be dismissed. */
  busy?: boolean
  /** Runs when the notice leaves without one of its actions being used. */
  onExpire?(): void
}

/** Short messages from anywhere in the editor. `Intake` renders them. */
export const useNotices = create<{ notices: Notice[] }>()(() => ({ notices: [] }))

export function notify(notice: Notice) {
  useNotices.setState(({ notices }) => ({ notices: [...notices.filter((n) => n.id !== notice.id), notice] }))
}

export function dismiss(id: string, { used = false } = {}) {
  const notice = useNotices.getState().notices.find((n) => n.id === id)
  if (!notice) return
  useNotices.setState(({ notices }) => ({ notices: notices.filter((n) => n !== notice) }))
  if (!used) notice.onExpire?.()
}

/** Shows `text` while `work` runs, but only if it takes long enough to wonder. */
export async function whileBusy<T>(text: string, work: Promise<T>): Promise<T> {
  const id = `busy:${text}`
  const timer = setTimeout(() => notify({ id, text, busy: true, seconds: 0 }), 400)
  try {
    return await work
  } finally {
    clearTimeout(timer)
    dismiss(id)
  }
}

/** What is said once when several files fail for the same reason. */
export interface Shared {
  /** The same for every file that failed this way. */
  reason: string
  /** `count` is written out for a sentence: "these 14". */
  text(count: string, names: string): string
}

/** An error whose message is written for the person using the editor. */
export class PlainError extends Error {
  override name = 'PlainError'
  constructor(
    message: string,
    readonly shared?: Shared,
  ) {
    super(message)
  }
}

/** Reports a failure in plain words. Anything unexpected keeps its detail in the console. */
export function report(error: unknown, fallback: string) {
  if (error instanceof DOMException && error.name === 'AbortError') return
  const plain = error instanceof PlainError
  if (!plain) console.error(error)
  notify({ id: plain ? error.message : fallback, text: plain ? error.message : fallback, seconds: 10 })
}

/** Names in a list that is still a sentence. */
const listed = (names: string[]) =>
  names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1')

/** Reports what went wrong with some files, each reason once however many it hit. */
export function reportFiles(failures: { name: string; error: unknown }[]) {
  const alike = Map.groupBy(failures, ({ error }) => (error instanceof PlainError ? (error.shared?.reason ?? error.message) : ''))
  for (const [reason, group] of alike) {
    const [{ name, error }] = group
    if (group.length === 1) {
      report(error, `${name} could not be added.`)
      continue
    }
    if (!reason) console.error(...group.map((g) => g.error))
    const names = listed(group.map((g) => g.name))
    const { text } = (error instanceof PlainError && error.shared) || { text: () => `${group.length} files could not be added: ${names}.` }
    notify({ id: `files:${reason}`, text: text(String(group.length), names), seconds: 14 })
  }
}
