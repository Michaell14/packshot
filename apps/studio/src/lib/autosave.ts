import { type Project, createId, usedAssets } from '@packshot/core'
import { isWebKit } from '@/engine/media/webkit'
import { useEditor } from '@/store/store'
import { ConflictError, type Database, QuotaError, database, storedMedia } from './db'
import { type Entry, journal } from './journal'
import { storeHeld } from './media'
import { notify, report } from './notices'
import { parseProject } from './project-file'
import { clearLeftovers } from './scratch'
import { storage } from './storage'
import { FULL, allKept, saveFileAction, setSaveFile, warnUnsaved } from './unsaved'

/**
 * Keeps the open project on this device.
 *
 * Every project is claimed by one tab through a lock. A second tab that opens
 * the same one gets a copy, so two tabs never write over each other. Browsers
 * without locks still notice a foreign write by its revision and switch to a
 * copy then.
 *
 * Saving takes a moment, which a closing page does not have. Whatever is
 * unsaved then goes to the journal, and the next visit files it.
 */

const DELAY = 600
/** Longest wait while changes keep coming, for example during a long drag. */
const MAX_DELAY = 5000

const NONE = { id: '', release: () => {} }
/** The project this tab holds the lock for. */
let claimed = NONE
/** The state that needs no saving: what is on disk, or an untouched new project. Null while that is not certain. */
let clean: Project | null = null
/** Last revision this tab read or wrote, by project. */
const revisions = new Map<string, number>()

let timer = 0
let waitingSince = 0
/** The last save did not reach the disk, so the person has to act before leaving. */
let failing = false
let queue: Promise<unknown> = Promise.resolve()

interface Options {
  /** Bring back the last project. */
  restore?: boolean
  /** Saves a project file, the way out when the browser cannot keep a project. */
  saveFile?: () => void
  /** Settles once there is a picture of a project. Without it, nobody can tell whether the last one can be shown. */
  drawn?: (id: string) => Promise<unknown>
}

/* ------------------------------------------------------------------ locks */

const lockName = (id: string) => `packshot:project:${id}`

/** Resolves to a release function, or null while another tab has the project. */
function claim(id: string): Promise<(() => void) | null> {
  return new Promise((ok) => {
    const held = (lock: Lock | null) => (lock ? new Promise<void>((release) => ok(release)) : ok(null))
    // Frames without storage have no locks either, and nothing to protect.
    if (!navigator.locks) ok(() => {})
    else navigator.locks.request(lockName(id), { ifAvailable: true }, held).catch(() => ok(() => {}))
  })
}

/** Makes this tab the owner of a project. False when another tab is. */
async function own(id: string): Promise<boolean> {
  if (claimed.id === id) return true
  const release = await claim(id)
  if (!release) return false
  claimed.release()
  claimed = { id, release }
  return true
}

/** Shared by all open tabs, whether they have stored anything yet or not. */
const TAB = 'packshot:tab'

/** How many tabs hold a lock. Browsers without locks cannot tell, so there it is none. */
async function holders(name: string): Promise<number> {
  const { held = [] } = (await navigator.locks?.query().catch(() => undefined)) ?? {}
  return held.filter((l) => l.name === name).length
}

/** Whether this is the only tab. */
const alone = async () => (await holders(TAB)) === 1

/* ----------------------------------------------------------------- saving */

/** Gives the open project a new identity, in its history too, so undo stays inside the copy. */
function becomeCopy() {
  const from = useEditor.getState().project.id
  const id = createId('prj')
  const rename = (p: Project) => (p.id === from ? { ...p, id, name: `${p.name} copy` } : p)
  useEditor.setState((s) => ({
    project: rename(s.project),
    past: s.past.map((e) => ({ ...e, project: rename(e.project) })),
    future: s.future.map((e) => ({ ...e, project: rename(e.project) })),
  }))
  // What was set down for the original is in the copy now.
  journal.drop(from)
}

const COPY_NOTICE = {
  id: 'copy',
  text: 'This project is open in another tab, so you are working on a copy. Changes here are saved separately.',
  seconds: 12,
}

/** Stores the project, and media that did not fit before. False when any of it did not reach the database. */
async function write(): Promise<boolean> {
  const editor = useEditor.getState()
  if (editor.project === clean) return true
  editor.setSaved('saving')
  if (!(await own(editor.project.id))) {
    becomeCopy()
    notify(COPY_NOTICE)
    await own(useEditor.getState().project.id)
  }
  const { project } = useEditor.getState()
  const db = await database()
  let revision = revisions.get(project.id) ?? 0
  clean = null
  try {
    revision = await db.save(project, revision)
  } catch (error) {
    if (error instanceof ConflictError) {
      becomeCopy()
      notify(COPY_NOTICE)
      return write()
    }
    failing = true
    useEditor.getState().setSaved('unsaved')
    storage.set(LOST, project.name)
    warnUnsaved(error instanceof QuotaError ? FULL : 'Your changes could not be saved in this browser. Save a project file to keep them.')
    return false
  }
  revisions.set(project.id, revision)
  if (early?.id === project.id) await fileEarly(db, early)
  // Once the project has changed again, the journal may hold that change. The next save sees to it.
  const latest = useEditor.getState().project === project
  if (db.durable && latest) journal.drop(project.id)
  // Memory ends with the tab. Local storage may still work, and then the next visit has the project.
  if (db.durable || (latest && journal.put(project, revision))) remember(project.id)
  askToPersist()
  const complete = await storeHeld(project)
  if (complete) clean = project
  failing = !complete || !db.durable
  if (!db.durable) warnUnsaved(BLOCKED)
  if (failing) useEditor.getState().setSaved('unsaved')
  else {
    allKept()
    storage.remove(LOST)
    if (useEditor.getState().project === project) useEditor.getState().setSaved('saved')
  }
  return complete
}

const BLOCKED = 'This browser is blocking storage. Save a project file before you close the tab.'

/** Name of the project that was open while nothing could be stored, for a word about it after the page was reloaded. */
const LOST = 'not-kept'

let asked = false

/** Set once somebody has read that Safari does not keep projects for long. */
const WARNED = 'week-told'

/** Without this the browser may clear projects when the disk runs low. Asked once there is something to lose. */
function askToPersist() {
  if (asked) return
  asked = true
  const tell = (kept: boolean) => {
    if (kept || !isWebKit() || storage.get(WARNED)) return
    storage.set(WARNED, '1')
    const text = 'Safari deletes projects after a week without a visit. Save a file of work you want to keep.'
    notify({ id: 'week', text, actions: saveFileAction(), seconds: 0 })
  }
  navigator.storage?.persist?.().then(tell, () => {})
}

/** Sets the unsaved state down where a closing page can still reach. False when that is not possible. */
function keepSafe(): boolean {
  const { project } = useEditor.getState()
  if (project === clean) return !failing
  remember(project.id)
  return journal.put(project, revisions.get(project.id) ?? 0) && !failing
}

/**
 * Files what earlier visits had no time to save, except in projects that
 * another tab is working on. Returns what there was no room for.
 */
async function fileJournal(): Promise<Entry[]> {
  const entries = journal.all()
  const refused: Entry[] = []
  if (!entries.length) return refused
  const db = await database()
  for (const entry of entries) {
    const { id } = entry.project
    const release = await claim(id)
    if (!release) continue
    try {
      await file(db, entry)
      // Filed in memory it is only on show, and still waits for a visit with working storage.
      if (db.durable) journal.drop(id)
    } catch (error) {
      // A newer version may have written it as well. A later visit may have more luck with either.
      if (error instanceof QuotaError) refused.push(entry)
    } finally {
      release()
    }
  }
  return refused
}

/** Stores a journal entry, unless the database holds something newer. */
async function file(db: Database, { project, revision, time }: Entry) {
  const stored = await db.load(project.id)
  // A page can go away in the middle of a save. One revision on, only time tells which of the two is newer.
  const behind = !stored || stored.revision <= revision || (stored.revision === revision + 1 && stored.updated <= time)
  if (behind) await db.save(parseProject(project), stored?.revision ?? revision)
}

/** Saves what is pending right now. Resolves to whether everything on screen is stored. */
export function flush(): Promise<boolean> {
  clearTimeout(timer)
  waitingSince = 0
  const saved = queue.then(write)
  queue = saved
  return saved
}

function schedule() {
  const now = Date.now()
  waitingSince ||= now
  clearTimeout(timer)
  timer = window.setTimeout(flush, Math.max(0, Math.min(DELAY, waitingSince + MAX_DELAY - now)))
}

/* ---------------------------------------------------------------- opening */

const LAST = 'last-project'

/** Remembered per tab first, so reloading one of several tabs brings back its own project. */
function remember(id: string) {
  if (id !== opening) opened()
  storage.set(LAST, id)
  try {
    sessionStorage.setItem(LAST, id)
  } catch {
    /* Without it, reloading opens the project saved last. */
  }
}

function lastOpened(): string | null {
  try {
    return sessionStorage.getItem(LAST) ?? storage.get(LAST)
  } catch {
    return storage.get(LAST)
  }
}

/**
 * The project that is being brought back, for as long as nothing of it can be seen. A tab that hangs or runs out of
 * memory closes without a word, so the next visit still finds the note. Opened again, it would be the same every time.
 */
const OPENING = 'opening'
let opening: string | null = null

function noteOpening(id: string, drawn: Promise<unknown>) {
  opening = id
  storage.set(OPENING, id)
  drawn.then(opened)
}

function opened() {
  if (opening) storage.remove(OPENING)
  opening = null
}

/**
 * Stores the open project before another one takes its place. When that fails,
 * the answer is false and the person decides whether to `go` on without it.
 */
async function leaveProject(go: () => Promise<unknown>): Promise<boolean> {
  // Again while there are changes, because saving takes a moment and people work on.
  while (useEditor.getState().project !== clean) {
    if (await flush()) continue
    const discard = () => {
      clean = useEditor.getState().project
      failing = false
      journal.drop(clean.id)
      go().catch((error) => report(error, 'That project could not be opened.'))
    }
    notify({
      id: 'save',
      text: 'Your latest changes could not be saved in this browser. Save a project file first, or discard them to go on.',
      actions: [
        ...saveFileAction(),
        { label: 'Discard changes', onSelect: discard },
      ],
      seconds: 0,
    })
    return false
  }
  return true
}

/** Shows a project without marking it as changed. The lock on the one before is of use to other tabs now. */
function show(project: Project, lock = NONE) {
  claimed.release()
  claimed = lock
  clean = project
  useEditor.getState().replace(project, { history: false })
  useEditor.getState().setSaved('saved')
}

/** Saves the open project, then shows a new one. It counts as untouched and is stored once it changes. */
export async function startFresh(project: Project) {
  if (!(await leaveProject(() => startFresh(project)))) return
  show(project)
  remember(project.id)
}

/** Replaces the open project with one that is not stored yet, and stores it. */
export async function startWith(project: Project) {
  if (!(await leaveProject(() => startWith(project)))) return
  useEditor.getState().replace(project, { history: false })
  await flush()
}

const always = () => true

/** Opens a stored project if `when` still agrees once it is loaded. False when it does not exist. */
export async function openStored(id: string, { when = always }: { when?: () => boolean } = {}): Promise<boolean> {
  if (useEditor.getState().project.id === id) return true
  const release = await claim(id)
  try {
    const record = await (await database()).load(id)
    if (!record) return false
    const stored = parseProject(record.project)
    // Without history, nothing can bring back media that was replaced.
    const project = { ...stored, assets: usedAssets(stored) }
    if (!when() || !(await leaveProject(() => openStored(id)))) return true
    if (release) {
      revisions.set(id, record.revision)
      show(project, { id, release })
      remember(id)
    } else {
      show({ ...project, id: createId('prj'), name: `${project.name} copy` })
      notify(COPY_NOTICE)
    }
    await tellMissing(project)
    return true
  } finally {
    if (claimed.id !== id) release?.()
  }
}

export interface Removed {
  name: string
  /** Brings the project back. */
  restore(): Promise<void>
  /** Gives it up. Its media goes with the next clean-up. */
  release(): void
}

/** Projects and templates that were removed and can still be brought back, so their media has to stay. */
const removed = new Map<string, Project>()

/** Removes a stored project or template and shows `next` if it was the open one. Null when there is no such record. */
export async function removeStored(id: string, next: () => Project): Promise<Removed | null> {
  const db = await database()
  await flush()
  const record = await db.load(id)
  if (!record) return null
  removed.set(id, record.project)
  await db.remove(id)
  journal.drop(id)
  if (useEditor.getState().project.id === id) {
    const fresh = next()
    show(fresh)
    remember(fresh.id)
  }
  return {
    name: record.project.name,
    async restore() {
      await db.put(record)
      revisions.set(id, record.revision)
      removed.delete(id)
    },
    release: () => void removed.delete(id),
  }
}

/**
 * Frees media that no project uses any more, then stores what did not fit
 * before. Another tab may be about to use media it has not listed yet, so
 * nothing is freed while one is open.
 */
export async function cleanUp() {
  if (await alone()) {
    const { project, past, future } = useEditor.getState()
    const open = [project, ...[...past, ...future, ...journal.all()].map((e) => e.project)]
    await (await database()).sweep(new Set([...open, ...removed.values()].flatMap(storedMedia)))
    await clearLeftovers()
  }
  await flush()
}

/** Saves every change from now on, and brings back the last project unless the person was quicker. */
export async function start({ restore = true, drawn, saveFile }: Options = {}) {
  const blank = useEditor.getState().project
  clean = blank
  setSaveFile(saveFile)
  navigator.locks?.request(TAB, { mode: 'shared' }, () => new Promise(() => {})).catch(() => {})
  // Read before anything is written: whether an earlier visit left work in the database.
  const had = storage.get(LAST) !== null && !journal.all().length
  database().then((db) => {
    if (!db.durable) warnUnsaved(BLOCKED)
    else if (db.fresh && had) tellCleared()
    // It closes first and is cleared after that, so whatever is stored at once would go as well.
    db.onLost = () => setTimeout(storeAgain, 1000)
  })
  watch()
  const refused = await fileJournal()
  const last = restore && lastOpened()
  if (!last) return
  // A project that another tab has open is being drawn there, and the note about that is not one of this tab.
  if (drawn && !(await holders(lockName(last)))) {
    if (storage.get(OPENING) === last) {
      storage.remove(OPENING)
      remember(blank.id)
      tellStuck(last, drawn)
      return
    }
    noteOpening(last, drawn(last))
  }
  const when = () => useEditor.getState().project === blank
  try {
    const entry = refused.find((e) => e.project.id === last)
    // It is only on this page now, and counts as not saved until there is room.
    if (entry && when()) {
      const project = parseProject(entry.project)
      useEditor.getState().replace(project, { history: false })
      await tellMissing(project)
    } else if (!(await openStored(last, { when })) && storage.get(LOST) !== null) tellLost()
  } catch (error) {
    report(error, 'Your last project could not be opened. It is still in the list of recent projects.')
  }
  // Somebody was quicker, or there is no such project any more.
  if (useEditor.getState().project.id !== last) opened()
}

/** The last project stays closed, and only somebody who knows opens it again. */
function tellStuck(id: string, drawn: NonNullable<Options['drawn']>) {
  const open = () => {
    noteOpening(id, drawn(id))
    return openStored(id).catch((error) => report(error, 'That project could not be opened.'))
  }
  notify({
    id: 'stuck',
    text: 'Your last project did not finish opening, so this is a new one. The other is still in the list of recent projects.',
    actions: [{ label: 'Open it again', onSelect: open }],
    seconds: 0,
  })
}

/** Nothing is left of the project that was open last, because nothing of it could ever be stored. */
function tellLost() {
  const name = storage.get(LOST)
  storage.remove(LOST)
  notify({
    id: 'lost',
    text: `${name ? `"${name}"` : 'Your last project'} could not be brought back, because browser storage was full. If you saved a project file, open that.`,
    seconds: 0,
  })
}

/** The database is new although there was one, so the browser has thrown it away. */
function tellCleared() {
  notify({
    id: 'lost',
    text: 'This browser cleared the projects you had here, which it can do when the disk is nearly full. If you saved project files, open those.',
    seconds: 0,
  })
}

/** Storage was cleared while the page was open. The project goes in again, and files that went with it are named. */
async function storeAgain() {
  if (!revisions.has(useEditor.getState().project.id)) return
  clean = null
  if (await flush()) await tellMissing(useEditor.getState().project)
}

/** Says which files of a project are gone, so an empty screen is no riddle. */
async function tellMissing(project: Project) {
  const db = await database()
  const files = project.assets.filter((a) => !a.src)
  const there = await Promise.all(files.map((a) => db.hasMedia(a.id)))
  const gone = files.filter((_, i) => !there[i])
  if (!gone.length) return
  const [what, it] = gone.length === 1 ? [`${gone[0].name} is`, 'it'] : [`${gone.length} files are`, 'them']
  notify({
    id: 'lost',
    text: `${what} missing from "${project.name}". This browser had no room for ${it} or cleared ${it}. Add ${it} again.`,
    seconds: 0,
  })
}

function watch() {
  useEditor.subscribe((s, before) => {
    if (s.project === before.project) return
    // Somebody has begun with this one. It is stored from now on, also when they take their first change back.
    if (before.project === clean && !revisions.has(s.project.id)) clean = null
    if (s.project === clean) {
      clearTimeout(timer)
      waitingSince = 0
      s.setSaved('saved')
    } else {
      s.setSaved('unsaved')
      schedule()
    }
  })
  // The pointer leaves the page on its way to the close button, which is the best moment to be done saving.
  document.documentElement.addEventListener('mouseleave', () => flush())
  const leave = () => {
    opened()
    const safe = keepSafe()
    flush()
    return safe
  }
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave()
  })
  addEventListener('pagehide', leave)
  addEventListener('beforeunload', (e) => {
    if (!leave()) e.preventDefault()
  })
}

/** The picture of a project that has not been stored yet. New ones are on show for a while before anything changes. */
let early: { id: string; picture: Blob } | null = null

/**
 * Keeps a small picture of a project for the list of projects. It may be missing, so nothing waits for it.
 * One that is only a `standIn` never takes the place of another.
 */
export async function keepPicture(id: string, picture: Blob, standIn = false) {
  const db = await database()
  const known = await db.picture(id, picture, standIn).catch(() => true)
  if (!known && !(standIn && early?.id === id)) early = { id, picture }
}

/** Files the picture that came before its project, unless a later one was quicker. */
async function fileEarly(db: Database, { id, picture }: { id: string; picture: Blob }) {
  early = null
  await db.picture(id, picture, true).catch(() => {})
}
