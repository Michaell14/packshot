import { type Project, totalDuration } from '@packshot/core'
import { type EditorState, useEditor } from './store'

type Snapshot = Pick<EditorState, 'project' | 'selection' | 'shotId' | 'past' | 'future'>

const snapshot = ({ project, selection, shotId, past, future }: EditorState): Snapshot => ({
  project,
  selection,
  shotId,
  past,
  future,
})

let count = 0

/**
 * Everything one interaction does to the project, undone as one step. It can
 * also be taken back altogether, and then takes nothing else along: what an
 * import or an AI tool changed in the meantime stays, with undo steps of its own.
 *
 * It belongs to the shot it began in. A film that plays on, or a key, can bring
 * up another one while a slider is held, which it must not change unseen.
 */
export class Step {
  private readonly shotId = useEditor.getState().shotId
  private options = { merge: '', held: true }
  /** How things would be without this step. */
  private without!: Snapshot
  private time = 0
  /** The project after the last write of this step. */
  private last!: Project

  constructor() {
    this.begin()
  }

  private begin() {
    const state = useEditor.getState()
    this.options = { merge: `step:${++count}`, held: true }
    this.without = snapshot(state)
    this.last = state.project
    this.time = state.time
  }

  /** The recipe also gets the project as it would be without this step, for changes that cannot build on their own last write. */
  commit(recipe: (draft: Project, before: Project) => void) {
    // A recipe as short as one assignment also hands back a value, which would be taken for the new project.
    this.write(() => useEditor.getState().commit((p) => void recipe(p, this.without.project), this.options))
  }

  /** Whether its shot is no longer the one on screen. Nothing is set any more then. */
  get left(): boolean {
    return useEditor.getState().shotId !== this.shotId
  }

  /** Sets fields of the shot it began in, the way `setValues` does. */
  set(values: Record<string, unknown>) {
    if (!this.left) this.write(() => useEditor.getState().setValues(values, this.options))
  }

  private write(run: () => void) {
    if (!this.follow()) this.begin()
    run()
    this.last = useEditor.getState().project
  }

  /** Nothing is left to do for a plain step. Kinds of steps that hold on to something let go of it here. */
  end() {}

  /** Puts everything back to how it was before the first write. */
  cancel() {
    const written = this.follow() && this.last !== this.without.project
    if (written) {
      const { playing, time } = useEditor.getState()
      const end = totalDuration(this.without.project)
      useEditor.setState({ ...this.without, time: Math.min(playing ? time : this.time, end) })
    }
    this.begin()
  }

  /** Learns what others changed since the last write. False when an undo or another project left nothing of this step. */
  private follow(): boolean {
    const state = useEditor.getState()
    if (state.project === this.last) return true
    const first = state.past.findLastIndex((entry) => entry.project === this.last)
    if (first < 0) return false
    const entries = state.past.slice(first)
    for (const [i, entry] of entries.entries()) {
      const { project, past } = this.without
      this.without = {
        ...snapshot(state),
        project: carry(project, entry.project, entries[i + 1]?.project ?? state.project),
        past: [...past, { ...entry, project }],
        future: [],
      }
    }
    this.last = state.project
    return true
  }
}

type Item = { id: string }
const isList = (v: unknown): v is Item[] => Array.isArray(v) && v.every((x) => typeof x?.id === 'string')
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Repeats on `base` what changed between `from` and `to`. Where both changed the same thing, the change wins. */
export function carry<T>(base: T, from: T, to: T): T {
  if (from === to) return base
  if (base === from) return to
  if (isList(base) && isList(from) && isList(to)) return carryList(base, from, to) as T
  if (isRecord(base) && isRecord(from) && isRecord(to)) {
    const next: Record<string, unknown> = { ...base }
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      if (from[key] === to[key]) continue
      if (key in to) next[key] = carry(base[key], from[key], to[key])
      else delete next[key]
    }
    return next as T
  }
  return to
}

/** The same for shots, devices, layers and assets, which have an identity beyond their place in the list. */
function carryList(base: Item[], from: Item[], to: Item[]): Item[] {
  const own = new Map(base.map((x) => [x.id, x]))
  const was = new Map(from.map((x) => [x.id, x]))
  const next = to.flatMap((x) => {
    const [mine, before] = [own.get(x.id), was.get(x.id)]
    if (!before) return [x]
    return mine ? [carry(mine, before, x)] : []
  })
  // What only `base` has was missing in `from` already, so the change has no say in it.
  for (const [i, x] of base.entries()) if (!was.has(x.id) && !next.some((y) => y.id === x.id)) next.splice(i, 0, x)
  return next
}
