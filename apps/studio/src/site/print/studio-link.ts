import { type ProjectInput, createProject, projectName, seated } from '@packshot/core'
import { database, fingerprint } from '@/lib/db'
import { glance } from '@/lib/glance'
import { named } from '@/lib/pasted'
import { projectHash } from '@/lib/project-link'

/**
 * The part of a studio address that opens this project there. With a file of the visitor's in it the project is called
 * after that, as it would be in the studio.
 */
export function studioHash(input: ProjectInput, own: File | null = null): string {
  const project = createProject(input)
  if (!own) return projectHash(project)
  const { name } = named(own)
  // What comes with the page has an address.
  const assets = project.assets.map((asset) => (asset.src ? asset : { ...asset, name }))
  return projectHash({ ...project, name: projectName(project.name, name), assets })
}

/** The project of a single device with this screenshot on it, seated as the studio seats a file that is dropped there. */
export function wearing(input: ProjectInput, id: string, picture: HTMLImageElement): ProjectInput {
  const project = createProject(input)
  const [{ devices: [device], ...shot }] = project.shots
  const size = { width: picture.naturalWidth, height: picture.naturalHeight }
  const looks = glance(picture)
  const screen = { ...device.screen, assetId: id, ...seated({ ...looks, size, device }) }
  return {
    ...project,
    assets: [{ id, kind: 'image', name: 'Your screenshot', ...size, ...looks }],
    shots: [{ ...shot, devices: [{ ...device, screen }] }],
  }
}

/**
 * Puts a file where the studio keeps its media, under the name the studio would give it, and returns that name. Both
 * are pages of one site and share this storage, so nothing is sent anywhere. The studio clears away what no project
 * uses.
 */
export async function keep(file: Blob): Promise<string> {
  const [db, id] = await Promise.all([database(), fingerprint(file)])
  if (!db.durable) throw new Error('This browser stores nothing')
  await db.putMedia(id, file)
  return id
}
