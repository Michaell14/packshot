import { type Project, createId } from '@packshot/core'

/**
 * Projects and media on this device.
 *
 * Media is filed under the fingerprint of its bytes, which is also the asset
 * id, so a file is kept once however many projects use it. Each project record
 * lists the media it needs. That list is indexed, and the number of index
 * entries for an id is its reference count.
 */

export interface ProjectRecord {
  id: string
  name: string
  updated: number
  /** Goes up by one with every save, so a tab can tell that another one wrote in between. */
  revision: number
  media: string[]
  project: Project
  /** What the project looks like, small, for the list of projects. */
  picture?: Blob
  /** Set for templates people saved. They live among the projects, so the media they use is counted like any other. */
  template?: TemplateFacts
  /** Set for fonts people added. Each file has a record of its own, a project with nothing but that file in it. */
  font?: true
}

/** What the gallery needs to know about a template besides the project in it. */
export interface TemplateFacts {
  /** Moment the picture shows, in project time. */
  poster: number
  picture?: Blob
}
export type TemplateRecord = ProjectRecord & { template: TemplateFacts }

export interface Database {
  /** False when nothing outlives the tab. */
  durable: boolean
  /** True when there was no database before this visit. */
  fresh: boolean
  /** Called when the browser closes the database of an open page. It does that before it clears it. */
  onLost?(): void
  /** Projects, last edited first. */
  list(): Promise<ProjectRecord[]>
  /** Templates people saved, newest first. */
  templates(): Promise<TemplateRecord[]>
  /** Fonts people added, newest first. */
  fonts(): Promise<ProjectRecord[]>
  load(id: string): Promise<ProjectRecord | undefined>
  /** `seen` is the revision this tab last read or wrote. Returns the new one. */
  save(project: Project, seen: number): Promise<number>
  /**
   * Keeps a small picture with a stored project. It changes nothing else, and saving keeps it. A `standIn` only fills a
   * gap. False when there is no such project, or not yet.
   */
  picture(id: string, picture: Blob, standIn?: boolean): Promise<boolean>
  /** Files a record as it is: a new template, or anything that was removed and is wanted back. */
  put(record: ProjectRecord): Promise<void>
  remove(id: string): Promise<void>
  hasMedia(id: string): Promise<boolean>
  getMedia(id: string): Promise<Blob | undefined>
  putMedia(id: string, blob: Blob): Promise<void>
  /** Deletes media no project refers to, except `keep` and whatever this tab added. */
  sweep(keep: ReadonlySet<string>): Promise<void>
}

/** Another tab saved the project since this one last saw it. */
export class ConflictError extends Error {
  override name = 'ConflictError'
}

/** The browser refused to store more. */
export class QuotaError extends Error {
  override name = 'QuotaError'
}

/** Ids of the media in a project that lives in storage rather than in the app's own files. */
export const storedMedia = (project: Project) => project.assets.filter((a) => !a.src).map((a) => a.id)

const toRecord = (project: Project, revision: number): ProjectRecord => ({
  id: project.id,
  name: project.name,
  updated: Date.now(),
  revision,
  media: storedMedia(project),
  project,
})

export const templateRecord = (project: Project, template: TemplateFacts): TemplateRecord => ({
  ...toRecord(project, 1),
  template,
})

export const fontRecord = (project: Project): ProjectRecord => ({ ...toRecord(project, 1), font: true })

const newestFirst = <R extends ProjectRecord>(records: R[]) => records.sort((a, b) => b.updated - a.updated)
const isTemplate = (record: ProjectRecord): record is TemplateRecord => !!record.template
const isFont = (record: ProjectRecord) => !!record.font
const isProject = (record: ProjectRecord) => !record.template && !record.font

/* -------------------------------------------------------------- indexeddb */

const PROJECTS = 'projects'
const MEDIA = 'media'

const ask = <T>(request: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    request.onsuccess = () => ok(request.result)
    request.onerror = () => fail(request.error)
  })

const finished = (tx: IDBTransaction) =>
  new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok()
    tx.onabort = () => fail(tx.error?.name === 'QuotaExceededError' ? new QuotaError() : tx.error)
  })

/** How a file is kept where the browser refuses blobs, which private windows of Safari do. */
interface Bytes {
  type: string
  bytes: ArrayBuffer
}

function connect(name: string, onCreate: () => void): Promise<IDBDatabase> {
  const request = indexedDB.open(name, 1)
  request.onupgradeneeded = () => {
    onCreate()
    request.result.createObjectStore(PROJECTS, { keyPath: 'id' }).createIndex(MEDIA, MEDIA, { multiEntry: true })
    request.result.createObjectStore(MEDIA)
  }
  return ask(request)
}

export async function openIndexedDb(name = 'packshot'): Promise<Database> {
  let fresh = false
  let connection: Promise<IDBDatabase> | undefined
  const added = new Set<string>()

  const open = async () => {
    const opened = await connect(name, () => (fresh = true))
    // Browsers may close an idle connection, for example when the person clears site data.
    opened.onclose = () => {
      connection = undefined
      database.onLost?.()
    }
    opened.onversionchange = () => {
      opened.close()
      connection = undefined
    }
    return opened
  }
  const db = () =>
    (connection ??= open().catch((error) => {
      connection = undefined
      throw error
    }))
  await db()
  const read = async (store: string) => (await db()).transaction(store).objectStore(store)
  const all = async () => ask<ProjectRecord[]>((await read(PROJECTS)).getAll())

  const database: Database = {
    durable: true,
    fresh,
    list: async () => newestFirst((await all()).filter(isProject)),
    templates: async () => newestFirst((await all()).filter(isTemplate)),
    fonts: async () => newestFirst((await all()).filter(isFont)),
    load: async (id) => ask<ProjectRecord | undefined>((await read(PROJECTS)).get(id)),

    async save(project, seen) {
      // Dated before the wait for the database, so whatever changes meanwhile counts as newer.
      const record = toRecord(project, seen + 1)
      const tx = (await db()).transaction(PROJECTS, 'readwrite')
      const end = finished(tx)
      const store = tx.objectStore(PROJECTS)
      const stored = await ask<ProjectRecord | undefined>(store.get(project.id))
      if (stored && stored.revision !== seen) throw new ConflictError()
      store.put({ ...record, ...(stored?.picture && { picture: stored.picture }) })
      await end
      return record.revision
    },

    async picture(id, picture, standIn) {
      const tx = (await db()).transaction(PROJECTS, 'readwrite')
      const end = finished(tx)
      const store = tx.objectStore(PROJECTS)
      const stored = await ask<ProjectRecord | undefined>(store.get(id))
      if (stored && !(standIn && stored.picture)) store.put({ ...stored, picture })
      await end
      return !!stored
    },

    async put(record) {
      const tx = (await db()).transaction(PROJECTS, 'readwrite')
      tx.objectStore(PROJECTS).put(record)
      await finished(tx)
    },

    async remove(id) {
      const tx = (await db()).transaction(PROJECTS, 'readwrite')
      tx.objectStore(PROJECTS).delete(id)
      await finished(tx)
    },

    hasMedia: async (id) => (await ask((await read(MEDIA)).count(id))) > 0,

    async getMedia(id) {
      const file = await ask<Blob | Bytes | undefined>((await read(MEDIA)).get(id))
      return !file || file instanceof Blob ? file : new Blob([file.bytes], { type: file.type })
    },

    async putMedia(id, blob) {
      added.add(id)
      const put = async (file: Blob | Bytes) => {
        const tx = (await db()).transaction(MEDIA, 'readwrite')
        tx.objectStore(MEDIA).put(file, id)
        await finished(tx)
      }
      try {
        await put(blob)
      } catch (error) {
        if (error instanceof QuotaError) throw error
        await put({ type: blob.type, bytes: await blob.arrayBuffer() })
      }
    },

    async sweep(keep) {
      const tx = (await db()).transaction([PROJECTS, MEDIA], 'readwrite')
      const end = finished(tx)
      const media = tx.objectStore(MEDIA)
      const uses = tx.objectStore(PROJECTS).index(MEDIA)
      for (const id of (await ask(media.getAllKeys())) as string[]) {
        if (!keep.has(id) && !added.has(id) && (await ask(uses.count(id))) === 0) media.delete(id)
      }
      await end
    },
  }
  return database
}

/* ----------------------------------------------------------------- memory */

/** Stand-in for browsers and frames that forbid storage. Everything works until the tab closes. */
export function openMemoryDb(): Database {
  const projects = new Map<string, ProjectRecord>()
  const media = new Map<string, Blob>()
  return {
    durable: false,
    fresh: true,
    list: async () => newestFirst([...projects.values()].filter(isProject)),
    templates: async () => newestFirst([...projects.values()].filter(isTemplate)),
    fonts: async () => newestFirst([...projects.values()].filter(isFont)),
    load: async (id) => projects.get(id),
    async save(project, seen) {
      projects.set(project.id, { ...toRecord(project, seen + 1), picture: projects.get(project.id)?.picture })
      return seen + 1
    },
    async picture(id, picture, standIn) {
      const stored = projects.get(id)
      if (stored && !(standIn && stored.picture)) projects.set(id, { ...stored, picture })
      return !!stored
    },
    put: async (record) => void projects.set(record.id, record),
    remove: async (id) => void projects.delete(id),
    hasMedia: async (id) => media.has(id),
    getMedia: async (id) => media.get(id),
    putMedia: async (id, blob) => void media.set(id, blob),
    async sweep(keep) {
      const used = new Set([...projects.values()].flatMap((p) => p.media))
      for (const id of media.keys()) if (!keep.has(id) && !used.has(id)) media.delete(id)
    },
  }
}

let shared: Promise<Database> | undefined

/** The database of this page. Opening never fails: without storage the editor still works. */
export const database = () => (shared ??= open())

async function open(): Promise<Database> {
  // The limit is generous, because giving up on a busy computer would cost people their saved work.
  const patience = new Promise<null>((ok) => setTimeout(ok, 15_000, null))
  return (await Promise.race([openIndexedDb(), patience]).catch(() => null)) ?? openMemoryDb()
}

/* ------------------------------------------------------------ fingerprint */

const CHUNK = 8 * 1024 * 1024

/**
 * Identifies a file by its contents. Large files are hashed in chunks and the
 * digests hashed again, so a long recording never has to fit in memory.
 */
export async function fingerprint(blob: Blob): Promise<string> {
  // Plain http pages have no hashing. They lose de-duplication, nothing else.
  if (!globalThis.crypto.subtle) return createId('media')
  const digests: Uint8Array[] = []
  for (let at = 0; at === 0 || at < blob.size; at += CHUNK) {
    const chunk = await blob.slice(at, at + CHUNK).arrayBuffer()
    digests.push(new Uint8Array(await crypto.subtle.digest('SHA-256', chunk)))
  }
  const all = await new Blob(digests as Uint8Array<ArrayBuffer>[]).arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', all))
  return Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
}
