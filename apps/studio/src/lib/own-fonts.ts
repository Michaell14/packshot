import { type Asset, createProject, fontFiles } from '@packshot/core'
import { create } from 'zustand'
import { useEditor } from '@/store/store'
import { cleanUp, removeStored } from './autosave'
import { type ProjectRecord, database, fontRecord } from './db'
import { parseProject } from './project-file'

/** Fonts people added. They are offered in every project, and a project that uses one takes its files along. */

/** Null until they have been read. */
export const useOwnFonts = create<{ fonts: Asset[] | null }>()(() => ({ fonts: null }))

const recordId = (asset: Asset) => `font_${asset.id}`

/** Reads them again, because another tab may have changed them. */
export async function loadOwnFonts(): Promise<Asset[]> {
  const records = await (await database()).fonts()
  const known = new Map(useOwnFonts.getState().fonts?.map((a) => [recordId(a), a]))
  const read = ({ id, project }: ProjectRecord) => known.get(id) ?? parseProject(project).assets.find((a) => a.font)
  const fonts = records.flatMap((r) => read(r) ?? [])
  useOwnFonts.setState({ fonts })
  return fonts
}

export async function keepFonts(files: readonly Asset[]): Promise<void> {
  const db = await database()
  for (const asset of files) await db.put(fontRecord(createProject({ id: recordId(asset), name: asset.name, assets: [asset] })))
  await loadOwnFonts()
}

/** Takes a family off the list. Projects that use it keep its files. */
export async function removeFont(family: string): Promise<{ restore(): Promise<void>; release(): void }> {
  const removed: Awaited<ReturnType<typeof removeStored>>[] = []
  for (const asset of fontFiles(await loadOwnFonts(), family)) {
    removed.push(await removeStored(recordId(asset), () => useEditor.getState().project))
  }
  await loadOwnFonts()
  return {
    async restore() {
      for (const r of removed) await r?.restore()
      await loadOwnFonts()
    },
    release() {
      for (const r of removed) r?.release()
      cleanUp().catch(() => {})
    },
  }
}
