import {
  type Project,
  type Template,
  type TemplateCategory,
  createId,
  deviceInfo,
  usedAssets,
} from '@packshot/core'
import { create } from 'zustand'
import { moves, useEditor } from '@/store/store'
import { cleanUp, removeStored } from './autosave'
import { type TemplateFacts, type TemplateRecord, database, templateRecord } from './db'
import { storeHeld } from './media'
import { parseProject } from './project-file'

/** Templates people made out of their own projects. */

export interface OwnTemplate extends Template {
  picture?: Blob
}

/** Null until the shelf has been read. */
export const useOwnTemplates = create<{ templates: OwnTemplate[] | null }>()(() => ({ templates: null }))

const FAMILY: Partial<Record<string, TemplateCategory>> = { foldable: 'phone' }

/** The filter a project belongs to, by what is in its shots. */
export function categoryOf({ shots }: Project): TemplateCategory {
  if (shots.some((s) => s.devices.filter((d) => d.visible).length > 1)) return 'multi'
  const model = shots.flatMap((s) => s.devices).find((d) => d.visible)?.model
  if (!model) return 'flat'
  const { family } = deviceInfo(model)
  return FAMILY[family] ?? (family as TemplateCategory)
}

function toTemplate({ id, project, template }: TemplateRecord): OwnTemplate {
  const parsed = parseProject(project)
  return {
    id,
    name: parsed.name,
    description: 'Saved by you.',
    category: categoryOf(parsed),
    kind: moves(parsed) ? 'video' : 'image',
    tags: [],
    project: parsed,
    ...template,
  }
}

/** Reads the shelf again, because another tab may have changed it. */
export async function loadOwnTemplates(): Promise<OwnTemplate[]> {
  const records = await (await database()).templates()
  const known = new Map(useOwnTemplates.getState().templates?.map((t) => [t.id, t]))
  // A template never changes, so one that is known stays the same object and its picture is not decoded again.
  const templates = records.map((r) => known.get(r.id) ?? toTemplate(r))
  useOwnTemplates.setState({ templates })
  return templates
}

/** Files a copy of a project as a template. It keeps its media alive even when the project is deleted. */
export async function saveOwnTemplate(name: string, project: Project, facts: TemplateFacts): Promise<void> {
  const copy = { ...project, id: createId('tpl'), name, assets: usedAssets(project) }
  await (await database()).put(templateRecord(copy, facts))
  await storeHeld(copy)
  await loadOwnTemplates()
}

export interface RemovedTemplate {
  name: string
  restore(): Promise<void>
  /** Gives up the way back and frees what only this template used. */
  release(): void
}

export async function removeOwnTemplate(id: string): Promise<RemovedTemplate | null> {
  // The open project is never a template, so there is nothing to show in its place.
  const removed = await removeStored(id, () => useEditor.getState().project)
  await loadOwnTemplates()
  return (
    removed && {
      name: removed.name,
      async restore() {
        await removed.restore()
        await loadOwnTemplates()
      },
      release() {
        removed.release()
        cleanUp().catch(() => {})
      },
    }
  )
}
