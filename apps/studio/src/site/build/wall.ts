import { existsSync } from 'node:fs'
import { createProject, type Template, TEMPLATES, totalDuration } from '@packshot/core'
import { named, type Nail } from '../wall/hang'
import { byHand, FROM, type Hangs, heightsOf, styleOf, type View, VIEWS } from '../wall/views'
import { attrs, style, text } from './html'
import { widthOf } from './webp'

export const ratioOf = ({ project }: Template) => (project.canvas?.width ?? 1920) / (project.canvas?.height ?? 1080)

const file = (path: string) => new URL(`../../../public/${path}`, import.meta.url)
/** What has been rendered is linked, what has not is left out, so the site never asks for a file that is not there. */
const rendered = (path: string) => existsSync(file(path))

/** Every template has a picture in the first two. `scripts/site-wall.mjs` adds the third for those that hang large. */
const FOLDERS = ['templates', 'templates/1600', 'templates/2400']

/** `moment`: whether this wall has a picture of its own of the template, see `MOMENTS` in `wall/landing.ts`. */
function picture(template: Template, hangs: Hangs, moment: boolean): string {
  const folders = FOLDERS.map((folder) => (moment ? folder.replace('templates', 'site/wall/moments') : folder))
  const files = folders.map((folder) => `${folder}/${template.id}.webp`).filter(rendered)
  const sizes = VIEWS.map((view) => `${FROM[view]} ${Math.ceil(hangs[view].places.get(template.id)!.w * 94)}vw`.trim())
  return `<img${attrs({
    src: `/${files[0]}`,
    srcset: files.map((path) => `/${path} ${widthOf(file(path))}w`).join(', '),
    sizes: sizes.join(', '),
    alt: template.description,
    loading: 'lazy',
    decoding: 'async',
  })}>`
}

/** `scripts/templates.mjs --films` puts a small film next to its picture. A folder has the ones for the large view. */
const filmsOf = ({ id, kind }: Template) =>
  kind === 'video' ? [`templates/${id}.mp4`, `templates/1280/${id}.mp4`].filter(rendered) : []

/** A picture on the wall cannot show that it moves. Its length says so, where the whole of it fits beside the name. */
const lengthOf = ({ kind, project }: Template) =>
  kind === 'video' ? `<span>, ${Math.round(totalDuration(createProject(project)))} seconds</span>` : ''

const colour = ({ project }: Template) => project.shots?.[0]?.background?.color ?? '#d5d8db'

/** Where something hangs, for `wall.css`. */
export const placeOf = (hangs: Hangs, id: string) => style(styleOf(hangs, id))

interface Extra {
  first?: string
  last?: string
  moments?: Record<string, number>
}

/**
 * Links that open their template, hung on the wall. `root` is the way from the page to the top of the site. `first` and
 * `last` are what else hangs there, read before the pictures or after them.
 */
export const wall = (templates: Template[], hangs: Hangs, root: string, { first = '', last = '', moments = {} }: Extra = {}) =>
  `<div class="wall"${attrs({ style: style(heightsOf(hangs)) })}>${first}${templates
    .map((t) => {
      const [film, large] = filmsOf(t).map((path) => root + path)
      return `
      <a${attrs({
        class: 'piece',
        href: `${root}editor/#open=${t.id}`,
        style: `${placeOf(hangs, t.id)};--piece:${colour(t)}`,
        'data-id': t.id,
        'data-ratio': ratioOf(t).toFixed(4),
        'data-kind': t.category,
        'data-film': film,
        'data-film-large': large,
      })}>${picture(t, hangs, t.id in moments)}<span class="name">${text(t.name)}${lengthOf(t)}</span></a>`
    })
    .join('')}${last}
    </div>`

/** A wall hung by hand, from the file `from`. `words` are the names on it that are not templates, and their shape. */
export function handHung(nails: Record<View, Nail[]>, from: string, words: Record<string, (view: View) => number>) {
  const ids = nails.wide.flatMap((n) => named(n.block))
  for (const view of VIEWS) {
    const here = nails[view].flatMap((n) => named(n.block))
    const lost = [...ids.filter((id) => !here.includes(id)), ...here.filter((id) => !ids.includes(id))]
    if (lost.length) throw new Error(`The ${view} wall in ${from} is not the same pictures as the wide one: ${lost.join(', ')}`)
  }
  const templates = new Map(
    ids.flatMap((id) => {
      if (words[id]) return []
      const template = TEMPLATES.find((t) => t.id === id)
      if (!template) throw new Error(`${from} hangs "${id}", which is not a template`)
      return [[id, template] as const]
    }),
  )
  const hangs = byHand(nails, (id, view) => words[id]?.(view) ?? ratioOf(templates.get(id)!))
  return { templates: [...templates.values()], hangs }
}

/** Films that start by themselves can be stopped. The words change with it, see `wall/films.ts`. */
export const filmsButton = (templates: readonly Template[]) =>
  templates.some((t) => filmsOf(t).length) ? '<button type="button" class="films text-button" hidden>Pause the films</button>' : ''
