import { usedAssets } from './assets'
import { END_CARD, UNNAMED, titleOf } from './names'
import type { Asset, Project } from './schema'
import { TEMPLATES, ownWords, sampleTexts } from './templates'

/** Names for projects and files that nobody typed: after the headline, or after the file somebody brought. */

/** Longest name made from a headline. File names and tabs cut longer ones off anyway. */
const LONGEST = 60

/** Words on one line, cut after a whole one where there are too many. */
function oneLine(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= LONGEST) return line
  const cut = line.slice(0, LONGEST + 1)
  return (cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut.slice(0, LONGEST)).replace(/[\s,;:]+$/, '')
}

/** The first headline somebody wrote, as a name. Empty while there is none. */
export const headlineOf = (project: Project) => oneLine(ownWords(project, TEMPLATES)[0]?.words[0] ?? '')

/** The name on the end card, once somebody wrote it. */
function cardName({ shots }: Project): string {
  const card = shots.at(-1)
  if (card?.name !== END_CARD) return ''
  const samples = sampleTexts([card], TEMPLATES).map(({ layer }) => layer)
  const written = card.layers.find((l) => l.type === 'text' && l.name === 'Name' && !samples.includes(l))
  return written?.type === 'text' ? oneLine(written.text) : ''
}

const isOwn = (a: Asset) => !a.src && (a.kind === 'image' || a.kind === 'video')

/** Whether a name is that of a file somebody brought. */
const isFileName = (name: string, { assets }: Pick<Project, 'assets'>) => assets.some((a) => isOwn(a) && titleOf(a.name) === name)

const isTyped = (name: string, project: Project) =>
  !!name && name !== UNNAMED && !isFileName(name, project) && (name === cardName(project) || name !== headlineOf(project))

/** The name somebody gave a project. Empty while it goes by a headline or a file. */
export const givenName = (project: Project) => (isTyped(project.name, project) ? project.name : '')

/**
 * Keeps the name of a project in step with what is in it for as long as nobody typed one: the headline says more than
 * the name of a screenshot. Without a headline it goes by the file again. A name that the end card says as well is that
 * of the product, and only changes with the card.
 */
export function retitled(before: Project, after: Project): Project {
  if (after.name !== before.name) return after
  const [was, now] = [before, after].map(cardName)
  if (was && was === before.name) return now ? { ...after, name: now } : after
  if (isTyped(before.name, before)) return after
  const headline = headlineOf(after)
  if (headline) return headline === after.name ? after : { ...after, name: headline }
  const assets = usedAssets(after)
  if (after.name === UNNAMED || isFileName(after.name, { assets })) return after
  const file = assets.find(isOwn)
  return { ...after, name: (file && titleOf(file.name)) || UNNAMED }
}

/**
 * What the files made from a project are called. They never have the name of the file that was put in, or one would
 * replace the other in the folder both are in.
 */
export const exportTitle = (project: Project, kind: 'image' | 'video'): string =>
  isFileName(project.name, project) ? `${project.name} ${kind === 'video' ? 'film' : 'mockup'}` : project.name
