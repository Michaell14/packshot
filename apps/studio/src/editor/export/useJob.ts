import { useEffect, useRef, useState } from 'react'
import { ExportError, type ExportProgress, type ExportResult } from '@/engine/export'
import { SECOND_CLICK } from '@/ui/press'
import { announce } from '../announce'
import type { Size } from './settings'
import { STOPPED, ended, milestones, started } from './words'

/** One of several films or pictures being made. */
export interface Part extends Size {
  /** "9:16" */
  name: string
  /** The format it is in, empty for the project's own. */
  shape: string
}

export interface Working {
  at: 'working'
  progress: ExportProgress | null
  /** What is made one after another, and which of it is on now. Empty when it is all one piece. */
  parts: Part[]
  part: number
  /** Pictures of a zip that are finished, in the order of the parts. */
  prints: ExportResult[]
  /** The person was asked whether to stop. */
  stopping?: boolean
}

export interface Done {
  at: 'done'
  files: ExportResult[]
  /** The pictures in the zip, each by itself, and what they are. */
  prints?: ExportResult[]
  parts?: Part[]
  /** Folder they are in, when the person chose one. */
  folder?: string
  /** The person said where the file goes. Everything else is with the downloads. */
  chosen?: boolean
  copied?: boolean
  /** The file is only here so far, nobody has it yet. */
  unsaved?: boolean
  /** It ended before everything was made. */
  early?: boolean
  note?: string
}

export type Phase = { at: 'choose'; error?: string } | Working | Done

/** Handed to the work of an export. */
export interface Job {
  signal: AbortSignal
  /** The person has answered every question, from here on it takes time. */
  begin(parts?: Part[]): void
  report(progress: ExportProgress, part?: number): void
  /** Files are kept from the moment they are finished, whatever happens to the next. */
  add(file: ExportResult): void
  /** A picture that goes into a zip is there to be seen before the others are. */
  print(file: ExportResult): void
}

/** What browsers say when a folder is gone, or its permission is. */
const OUT_OF_REACH = new Set(['NotAllowedError', 'NotFoundError', 'NoModificationAllowedError'])

/** What went wrong, in words that help. */
function explain(err: unknown): string {
  if (err instanceof ExportError) return err.message
  console.error(err)
  if (err instanceof DOMException && err.name === 'QuotaExceededError')
    return 'There is not enough free space for this file. Make room, or choose a smaller size.'
  if (err instanceof DOMException && OUT_OF_REACH.has(err.name))
    return 'The place for this file is out of reach or cannot be written to. Export again and choose another one.'
  if (err instanceof RangeError) return 'There is not enough memory for this. Choose a smaller size, or close other tabs.'
  return 'The export stopped. Try a smaller size or another format.'
}

/** Milliseconds between updates while frames render. Drawing this dialog competes with the export. */
const EVERY = 200

/** Runs one export at a time and tells how it goes. */
export function useJob() {
  const [phase, setPhase] = useState<Phase>({ at: 'choose' })
  const current = useRef<{ stop: AbortController; files: ExportResult[] } | null>(null)

  const stopped = useRef(Number.NEGATIVE_INFINITY)

  /**
   * Starts work, unless some is under way or was stopped by the same press. A second click finds the first still asking
   * where to save. `wait` is how long it will take in seconds.
   */
  const run = async (work: (job: Job) => Promise<Omit<Done, 'at' | 'files'> | void>, wait: number, film = false) => {
    if (current.current || performance.now() - stopped.current < SECOND_CLICK) return
    const mine = { stop: new AbortController(), files: [] as ExportResult[] }
    const { files } = mine
    const { signal } = mine.stop
    current.current = mine
    let shown = 0
    let last = 0
    let milestone = milestones(0)
    const end = (next: Phase) => {
      if (current.current !== mine) return
      current.current = null
      setPhase(next)
      if (next.at === 'done') announce(ended(next))
    }
    try {
      const facts = await work({
        signal,
        begin(parts = []) {
          if (signal.aborted) return
          setPhase({ at: 'working', progress: null, parts, part: 0, prints: [] })
          milestone = milestones(performance.now())
          announce(started(wait, film))
        },
        report(progress, part = 0) {
          const now = performance.now()
          if (signal.aborted || (part === last && progress.phase === 'rendering' && now - shown < EVERY)) return
          shown = now
          last = part
          const news = milestone(progress, now)
          if (news) announce(news)
          setPhase((p) => (p.at === 'working' ? { ...p, part, progress: { ...progress, picture: undefined } } : p))
        },
        add: (file) => void files.push(file),
        print: (file) =>
          !signal.aborted && setPhase((p) => (p.at === 'working' ? { ...p, prints: [...p.prints, file] } : p)),
      })
      end(files.length ? { at: 'done', files, ...facts } : { at: 'choose' })
    } catch (err) {
      if (signal.aborted) return
      const error = explain(err)
      end(files.length ? { at: 'done', files, early: true, note: `${error} ${KEPT}` } : { at: 'choose', error })
    }
  }

  /** Back to the choices at once. The renderer lets go of the last frame by itself. */
  const cancel = () => {
    const { stop, files } = current.current ?? {}
    current.current = null
    stopped.current = performance.now()
    stop?.abort()
    const kept: Done | null = files?.length ? { at: 'done', files, early: true, note: `Export stopped. ${KEPT}` } : null
    setPhase(kept ?? { at: 'choose' })
    announce(kept ? ended(kept) : STOPPED)
  }

  useEffect(() => () => current.current?.stop.abort(), [])

  const working = phase.at === 'working'
  const percent = working ? Math.floor((phase.progress?.done ?? 0) * 100) : 0

  // Leaving by accident would throw the work away.
  useEffect(() => {
    if (!working) return
    const hold = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', hold)
    return () => window.removeEventListener('beforeunload', hold)
  }, [working])

  // The tab shows progress, so people can work elsewhere meanwhile.
  useEffect(() => {
    if (!working) return
    const before = document.title
    return () => {
      document.title = before
    }
  }, [working])
  useEffect(() => {
    if (working) document.title = `${percent}% Exporting`
  }, [working, percent])

  return { phase, setPhase, run, cancel, percent }
}

const KEPT = 'What was finished before that is kept.'
