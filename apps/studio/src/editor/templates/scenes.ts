import {
  type Project,
  TEMPLATES,
  type Template,
  applyTemplate,
  applyTemplateLook,
  ownPictures,
  ownWords,
  posterOf,
} from '@packshot/core'
import { keepReadable } from '@/store/readable'
import { useEditor } from '@/store/store'
import { type Size, inFormat, pickedSize } from '../formats'
import { isPicked } from '../subject/edit'
import type { Wanted } from './preview/previews'

/** What there is to draw for a template: all of it with what the person has, or their shot with its look. */

/** What a person brings to a template. */
export interface Mine {
  from: Project
  /** Their pictures and the hardware they chose for them, see `ownPictures`. Empty when nothing is theirs. */
  pictures: string
  /** Their words, shot by shot. Empty when they wrote none. */
  words: string
  /** The size of picture they chose, if they did. */
  size: Size | null
}

export function mineOf(from: Project): Mine {
  const written = ownWords(from, TEMPLATES).map((w) => w.words)
  return {
    from,
    pictures: ownPictures(from, isPicked),
    words: written.length ? JSON.stringify(written) : '',
    size: pickedSize(from),
  }
}

/** A whole template with everything of the person's that has a place in it. */
export const wholeOf = (template: Template, from: Project) => applyTemplate(template, from, { samples: TEMPLATES, isPicked })

/** Whether a template has words. */
export const speaks = ({ project }: Template) => !!project.shots?.some((s) => s.layers?.some((l) => l.type === 'text'))

/** Whether a template looks any different with what the person has in it. */
export const isDressed = (template: Template, { pictures, words }: Mine) => !!pictures || (!!words && speaks(template))

/** Words only count where a template has some, so that writing does not have the whole wall drawn again. */
export const wholeKey = (template: Template, { pictures, words }: Mine) =>
  `${template.id}|${pictures}|${speaks(template) ? words : ''}`

export const wholeScene = (template: Template, mine: Mine): Wanted => ({
  key: wholeKey(template, mine),
  scene() {
    const project = wholeOf(template, mine.from)
    return { project, view: posterOf(template, project) }
  },
})

export const takenKey = (template: Template, mine: Mine) =>
  mine.size ? `${wholeKey(template, mine)}|${mine.size.width}x${mine.size.height}` : wholeKey(template, mine)

/** The whole template the way they get it. On the wall it hangs in its own shape, this one has the size they chose. */
export function takenScene(template: Template, mine: Mine): Wanted {
  const { size } = mine
  const whole = wholeScene(template, mine)
  if (!size) return whole
  return {
    key: takenKey(template, mine),
    async scene() {
      const { project, view } = await whole.scene()
      return { project: await inFormat(project, size), view }
    },
  }
}

const numbers = new WeakMap<Project, number>()
let count = 0

/** Every change to a project shows in its look, so the pictures belong to exactly this one. */
export function lookKey(template: Template, from: Project): string {
  if (!numbers.has(from)) numbers.set(from, ++count)
  return `${template.id}|look|${numbers.get(from)}`
}

export const lookScene = (template: Template, from: Project): Wanted => ({
  key: lookKey(template, from),
  scene() {
    const project = keepReadable(from, applyTemplateLook(template, from), from)
    const { shotId } = useEditor.getState()
    const shot = project.shots.find((x) => x.id === shotId) ?? project.shots[0]
    // An animated shot is judged by its middle: the start is often still empty.
    return { project, view: { shotId: shot.id, time: Object.keys(shot.tracks).length ? shot.duration / 2 : 0 } }
  },
})
