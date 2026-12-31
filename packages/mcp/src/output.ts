import { rmSync } from 'node:fs'
import { type FileHandle, link, lstat, mkdir, open, realpath, rename, rm } from 'node:fs/promises'
import { basename, dirname, extname, join, parse, resolve } from 'node:path'
import { inside, refuseNetwork } from './paths'

/** A file being written. Nothing is left behind when an export fails. */
export interface Output {
  /** Where it goes. Another program can take the name while the export renders, and then it gets the next one. */
  readonly path: string
  write(bytes: Uint8Array): Promise<void>
  commit(): Promise<void>
  discard(): Promise<void>
}

/** What to do about a file that is there already. `number` adds -2, -3 and so on to the new name. */
export type Existing = 'refuse' | 'replace' | 'number'

/** Files that are not complete yet. Quitting in the middle of an export takes them along. */
const unfinished = new Set<string>()
process.on('exit', () => {
  for (const path of unfinished) rmSync(path, { force: true })
})

/** Resolves links in the part of the path that exists already. */
async function realParent(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(path) === path) throw error
    return join(await realParent(dirname(path)), basename(path))
  }
}

/** Names that exports under way will have. Nothing of theirs is on the disk under it yet. */
const taken = new Set<string>()

/** Whether there is anything by this name, links that lead nowhere included. */
const exists = (path: string) =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false
      throw error
    },
  )

/** Gives a complete file its name. False when something has that name: a link is never made over anything. */
async function name(from: string, to: string): Promise<boolean> {
  try {
    await link(from, to)
  } catch {
    // Some disks, such as those of cameras, know no links.
    if (await exists(to)) return false
    await rename(from, to)
    return true
  }
  await rm(from, { force: true })
  return true
}

/**
 * Opens a new file inside `dir`. It has another name until it is complete, so nobody opens or sends half a film.
 * Existing files are only replaced when asked.
 */
export async function createOutput(
  dir: string,
  path: string,
  extensions: readonly string[],
  existing: Existing = 'refuse',
): Promise<Output> {
  const root = await realpath(dir)
  const wanted = resolve(root, path)
  refuseNetwork(wanted, root, dir)
  const folder = await realParent(dirname(wanted))
  if (!inside(root, folder)) throw new Error(`"${path}" is outside ${root}. Exports are saved inside that folder, give a path relative to it.`)
  if (!extensions.includes(extname(wanted).toLowerCase()))
    throw new Error(`"${path}" should end in ${extensions.join(' or ')}.`)
  await mkdir(folder, { recursive: true })
  const { name: stem, ext } = parse(wanted)
  const nth = (copy: number) => join(folder, copy === 1 ? stem + ext : `${stem}-${copy}${ext}`)
  let copy = 1
  // Two exports at once are told apart before either of them asks the disk.
  const claim = async (path: string) => {
    if (taken.has(path)) return false
    taken.add(path)
    const free = existing === 'replace' || !(await exists(path))
    if (!free) taken.delete(path)
    return free
  }
  while (!(await claim(nth(copy)))) {
    if (existing !== 'number')
      throw new Error(
        taken.has(nth(copy))
          ? `"${nth(copy)}" is being written already. Choose another name.`
          : `"${nth(copy)}" exists already. Choose another name, or pass overwrite: true if the person agrees.`,
      )
    copy++
  }
  const next = async () => {
    taken.delete(nth(copy))
    do copy++
    while (!(await claim(nth(copy))))
  }
  const part = `${nth(copy)}.${process.pid}.part`
  try {
    const handle = await open(part, 'wx')
    return output(handle, part, { path: () => nth(copy), next, replace: existing === 'replace' })
  } catch (error) {
    taken.delete(nth(copy))
    throw error
  }
}

interface Place {
  path(): string
  /** Goes on to the next free name. */
  next(): Promise<void>
  replace: boolean
}

function output(handle: FileHandle, part: string, { path, next, replace }: Place): Output {
  unfinished.add(part)
  const done = () => {
    unfinished.delete(part)
    taken.delete(path())
  }
  return {
    get path() {
      return path()
    },
    write: (bytes) => handle.writeFile(bytes),
    async commit() {
      await handle.close()
      if (replace) await rename(part, path())
      else while (!(await name(part, path()))) await next()
      done()
    },
    async discard() {
      await handle.close()
      await rm(part, { force: true })
      done()
    },
  }
}
