import { createId } from '@packshot/core'
import { isTooLarge } from '@/engine/media/picture'
import { cleanUp, flush, openStored, removeStored, start, startFresh, startWith } from '@/lib/autosave'
import { database } from '@/lib/db'
import { chooseFiles, resolveAsset, storeBlob } from '@/lib/media'
import { PlainError, notify, report, whileBusy } from '@/lib/notices'
import {
  EXTENSION,
  FILE_TYPE,
  detach,
  fileName,
  packProject,
  readProjectFile,
  renameAssets,
} from '@/lib/project-file'
import { privateFiles, projectLink } from '@/lib/project-link'
import { useEditor } from '@/store/store'
import { copyName } from './names'
import { starterProject } from './starter'
import { onFrame } from './viewport/frames'

/** Project-level actions behind the main menu. */

/* ------------------------------------------------------------------ files */

/** The parts of the File System Access API used here. Only some browsers have it. */
interface FileHandle {
  name: string
  getFile(): Promise<File>
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>
  requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
}
interface PickerWindow {
  showOpenFilePicker?(options: object): Promise<FileHandle[]>
  showSaveFilePicker?(options: object): Promise<FileHandle>
}

const pickers = window as PickerWindow
const TYPES = [{ description: 'Packshot project', accept: { [FILE_TYPE]: [EXTENSION] } }]

/** Where each project was last saved or opened, so saving again goes to the same file. */
const handles = new Map<string, FileHandle>()

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Asks for a place to save. Null when the browser has no picker or the frame may not use it. */
async function chooseTarget(name: string): Promise<FileHandle | null> {
  try {
    return (await pickers.showSaveFilePicker?.({ suggestedName: name, types: TYPES })) ?? null
  } catch (error) {
    if (error instanceof DOMException && error.name === 'SecurityError') return null
    throw error
  }
}

/** Whether a file may be written to. One that was opened could only be read until now, so the browser asks. */
const mayWrite = async (handle: FileHandle) =>
  ((await handle.requestPermission?.({ mode: 'readwrite' }).catch(() => undefined)) ?? 'granted') === 'granted'

/** The file is gone, or its drive or its permission. Holding on to it would leave no way to save at all. */
function offerPlace(projectId: string, { name }: FileHandle) {
  handles.delete(projectId)
  notify({
    id: 'file',
    text: `${name} could not be saved. Its folder is out of reach or cannot be written to.`,
    actions: [{ label: 'Choose another place', onSelect: () => void saveProjectFile() }],
    seconds: 0,
  })
}

export async function saveProjectFile() {
  const { project } = useEditor.getState()
  const name = fileName(project.name)
  try {
    // Both questions come first: browsers only ask right after a click.
    const known = handles.get(project.id)
    if (known && !(await mayWrite(known))) return offerPlace(project.id, known)
    const handle = known ?? (await chooseTarget(name))
    let missing = 0
    const read = async (asset: (typeof project.assets)[number]) => {
      const source = await resolveAsset(asset).catch(() => undefined)
      if (source instanceof Blob) return source
      missing++
    }
    const file = await whileBusy('Saving project file', packProject(project, read))
    if (handle) {
      try {
        const stream = await handle.createWritable()
        await stream.write(file)
        await stream.close()
      } catch (error) {
        console.error(error)
        return offerPlace(project.id, handle)
      }
      handles.set(project.id, handle)
    } else download(file, name)
    const lost = missing ? ` ${missing === 1 ? '1 file was' : `${missing} files were`} missing and left out.` : ''
    notify({ id: 'file', text: `Saved ${handle?.name ?? name}.${lost}` })
  } catch (error) {
    report(error, 'The project file could not be saved.')
  }
}

/** Opens a `.packshot` file as a new project. */
export async function openProjectBlob(file: Blob, handle?: FileHandle) {
  try {
    const open = async () => {
      const { project, media } = await readProjectFile(file)
      const ids = new Map<string, string>()
      let huge = 0
      for (const [id, part] of media) {
        // Decoding it for a small preview alone could take all the memory there is.
        if (part.type.startsWith('image/') && (await isTooLarge(part).catch(() => false))) huge++
        else ids.set(id, await storeBlob(await detach(part)))
      }
      const absent = project.assets.filter((a) => !a.src && !media.has(a.id)).length
      await startWith(renameAssets(project, ids))
      if (handle) handles.set(project.id, handle)
      const gaps = [
        absent && `${absent === 1 ? '1 file is' : `${absent} files are`} missing from this project.`,
        huge && `${huge === 1 ? '1 picture is' : `${huge} pictures are`} too large to open.`,
      ].filter(Boolean)
      if (gaps.length)
        notify({
          id: 'file',
          text: `${gaps.join(' ')} ${huge ? 'Make the large ones smaller and add' : 'Add'} the media again.`,
          seconds: 12,
        })
    }
    await whileBusy('Opening project', open())
  } catch (error) {
    report(error, 'The project file could not be opened.')
  }
}

export async function openProjectFile() {
  try {
    if (pickers.showOpenFilePicker) {
      const [handle] = await pickers.showOpenFilePicker({ types: TYPES })
      await openProjectBlob(await handle.getFile(), handle)
      return
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'SecurityError')) {
      report(error, 'The project file could not be opened.')
      return
    }
  }
  const [file] = await chooseFiles(EXTENSION)
  if (file) await openProjectBlob(file)
}

/* ---------------------------------------------------------------- library */

export async function newProject() {
  await startFresh(starterProject())
}

/** Goes on with a copy. The project itself stays as it is now. */
export async function duplicateProject() {
  const { project, shotId } = useEditor.getState()
  try {
    const names = new Set((await listProjects()).map((p) => p.name))
    const name = copyName(project.name, names)
    const copy = { ...project, id: createId('prj'), name }
    await startWith(copy)
    const { project: open, selectShot } = useEditor.getState()
    if (open.id !== copy.id) return
    selectShot(shotId)
    notify({ id: 'file', text: `This is a copy. "${project.name}" stays as it was.` })
  } catch (error) {
    report(error, 'The project could not be duplicated.')
  }
}

/** Puts an address on the clipboard that opens this project, or says what stands in the way. */
export async function copyLink() {
  const { project } = useEditor.getState()
  const files = privateFiles(project)
  if (files.length) {
    const rest = files.length - 1
    const names = `"${files[0].name}"${rest ? ` and ${rest === 1 ? 'one other file' : `${rest} other files`}` : ''}`
    notify({
      id: 'link',
      text: `A link cannot carry your own files, and ${names} ${rest ? 'are' : 'is'} in this project. Save it as a file and send that.`,
      actions: [{ label: 'Save file', onSelect: () => void saveProjectFile() }],
      seconds: 12,
    })
    return
  }
  try {
    await navigator.clipboard.writeText(projectLink(project, location.href))
    const here = /^(localhost|127\.|\[::1\])/.test(location.hostname)
    notify({ id: 'link', text: here ? 'Copied a link. It opens on this computer only.' : 'Copied a link to this project.' })
  } catch (error) {
    report(error, 'The browser did not let the link be copied.')
  }
}

/** Stored projects, last edited first. */
export async function listProjects(): Promise<{ id: string; name: string; updated: number; picture?: Blob }[]> {
  await flush()
  return (await (await database()).list()).map(({ id, name, updated, picture }) => ({ id, name, updated, picture }))
}

export async function openProject(id: string) {
  try {
    if (!(await openStored(id))) throw new PlainError('That project is no longer in this browser.')
  } catch (error) {
    report(error, 'That project could not be opened.')
  }
}

/** Deletes a stored project and offers to bring it back. Its media is freed once the offer lapses. */
export async function deleteProject(id: string) {
  try {
    const removed = await removeStored(id, starterProject)
    if (!removed) return
    const name = `"${removed.name || 'Untitled'}"`
    const undo = () =>
      removed.restore().then(
        () => notify({ id: `deleted:${id}`, text: `${name} is back.` }),
        (error) => report(error, `${name} could not be restored.`),
      )
    notify({
      id: `deleted:${id}`,
      text: `Deleted ${name}.`,
      actions: [{ label: 'Undo', onSelect: undo }],
      seconds: 12,
      onExpire() {
        removed.release()
        cleanUp().catch(() => {})
      },
    })
  } catch (error) {
    report(error, 'The project could not be deleted.')
  }
}

/* ---------------------------------------------------------------- startup */

let started: Promise<void> | undefined

/** Settles with the first picture of a project. */
const drawn = (id: string) =>
  new Promise<void>((ok) => {
    const stop = onFrame(() => {
      if (useEditor.getState().project.id !== id) return
      stop()
      ok()
    })
  })

/** Starts autosave and brings back the last project. The first call decides; later calls return the same promise. */
export function initPersistence(options?: { restore?: boolean }): Promise<void> {
  if (!started) {
    started = start({ ...options, saveFile: saveProjectFile, drawn })
    const idle = window.requestIdleCallback ?? ((fn: () => void) => setTimeout(fn, 2000))
    started.then(() => idle(() => cleanUp().catch(() => {})))
  }
  return started
}
