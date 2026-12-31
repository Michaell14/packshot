import { applyTemplate, createProject, templateById } from '@packshot/core'
import { pictureSize } from '../../engine/media/size'
import { keep, studioHash } from '../print/studio-link'
import { keptOwn, ownKind } from '../remember'

/** Something each kind of screenshot was taken on. The template keeps its own hardware where that suits the picture. */
const TAKEN_ON = { phone: 'iphone-17-pro', laptop: 'macbook-pro-14' }

/** Turns the name of a template into the part of a studio address that opens it with the visitor's screenshot in it. */
export type WithOwn = (template: string) => string

/** Stores the screenshot for the studio, which may have cleared it away since the last time. Null without one. */
export async function packOwn(): Promise<WithOwn | null> {
  const [file, kind] = [await keptOwn(), ownKind()]
  if (!file || !kind) return null
  const [id, { width, height }] = await Promise.all([keep(file), pictureSize(file)])
  const mine = createProject({
    assets: [{ id, kind: 'image', name: 'Your screenshot', width, height }],
    shots: [{ id: 'shot', devices: [{ id: 'mine', model: TAKEN_ON[kind], screen: { assetId: id } }] }],
  })
  return (template) => studioHash(applyTemplate(templateById(template)!, mine), file)
}
