import { readFileSync } from 'node:fs'
import { deflateRawSync } from 'node:zlib'
import { COLLECTIONS, LINKS, type ProjectInput, sourceLinks, TEMPLATES } from '@packshot/core'
import { clockParts } from '../../editor/timeline/clock'
import { KINDS } from '../../lib/kinds'
import { filmStill, planFilm } from '../print/film'
import { BOXES, marks } from '../print/move'
import { plot } from '../print/plot'
import type { Box, Places } from '../reveal/deck'
import type { Shape } from '../reveal/paper'
import { PAPERS } from '../shots/papers'
import { REVEAL, still } from '../shots/reveal'
import { FRONT, WORDS, WORDS_RATIO } from '../wall/front'
import { ALL, ALL_SIZE, LANDING, MOMENTS } from '../wall/landing'
import { byTaste, VIEWS } from '../wall/views'
import { ask } from './ask'
import { devices } from './devices'
import { formats, thisPicture } from './formats'
import { attrs, style, text } from './html'
import { moves, spareRolls } from './moves'
import { filmsButton, handHung, placeOf, ratioOf, wall } from './wall'

/** What a page asks for with `<!-- site:name -->`. */
export interface Page {
  /** The way from the page to the top of the site, './' or '../'. */
  root: string
  name: 'landing' | 'gallery'
  /** As the page itself has them. */
  title: string
  description: string
}

const MARK = `<svg class="mark" viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><path d="M2.5 3v9.5a8 8 0 0 0 8 8h11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><rect x="10.5" y="4" width="8.5" height="12" rx="2.4" fill="currentColor"/></svg>`

/** Where a link is shared, the picture next to it needs a whole address. There is none before the site is published. */
const share = ({ name }: Page) =>
  LINKS.studio &&
  `
    <meta property="og:url" content="${LINKS.studio}${name === 'gallery' ? 'templates/' : ''}" />
    <meta property="og:image" content="${LINKS.studio}site/share.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="A deep blue iPhone on butter yellow paper, beside the words Product photography for software." />
    <meta name="twitter:card" content="summary_large_image" />`

const head = (page: Page) => `<link rel="icon" type="image/svg+xml" href="/site/mark.svg" />
    <link rel="apple-touch-icon" href="/site/icon-180.png" />
    <link rel="preload" as="font" type="font/woff2" href="/src/site/fonts/special-gothic.woff2" crossorigin />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Packshot" />
    <meta property="og:title" content="${page.title}" />
    <meta property="og:description" content="${page.description}" />${share(page)}`

/** Links to the repository, each on a line of its own. None as long as that has no address. */
const elsewhere = (links: [name: string, address: string][]) =>
  links.flatMap(([name, address]) => (address ? `\n        <a href="${address}">${name}</a>` : [])).join('')

const header = ({ root, name }: Page) => `<a class="skip" href="${name === 'landing' ? '#yours' : '#main'}">${name === 'landing' ? 'Skip the opening' : 'Skip to the pictures'}</a>
    <header class="bar">
      <a class="home" href="${root}">${MARK}Packshot</a>
      <nav aria-label="Site">
        <a href="${root}templates/"${name === 'gallery' ? ' aria-current="page"' : ''}>Templates</a>${elsewhere([['Source', sourceLinks().source]])}
      </nav>
      <a class="button" href="${root}editor/${name === 'landing' ? asLink(still(REVEAL.wide)) : ''}"${name === 'landing' ? ' data-scene' : ''}>Open the studio</a>
    </header>`

const footer = ({ root }: Page) => {
  const { source, guide, tools, issues } = sourceLinks()
  return `<footer class="foot">
      <a class="home" href="${root}">${MARK}Packshot</a>
      <nav aria-label="Footer">
        <a href="${root}templates/">Templates</a>${elsewhere([
          ['Guide', guide],
          ['Source', source],
          ['For AI tools', tools],
          ['Report a problem', issues],
        ])}
        <a href="${root}THIRD-PARTY-NOTICES.txt">Licences</a>
      </nav>
      <p>Every picture on this site was made with Packshot. Product names say which hardware a model represents. Packshot is not affiliated with any of their makers.</p>
    </footer>`
}

/** How far the cardboard core sticks out of a roll in the last picture. */
const CORK = 0.012

const percent = (v: number) => `${(v * 100).toFixed(2)}%`

/** Places a choice on the roll of its colour in the picture, for windows large enough to point at one. */
function onRoll(points: [number, number][], highest: number) {
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y]
  const shape = points.map(([px, py]) => `${percent((px - x) / w)} ${percent((py - y) / h)}`)
  return [
    ['--x', percent(x)],
    ['--y', percent(y)],
    ['--w', percent(w)],
    ['--h', percent(h)],
    // From the foot of the outline to the line that all the names stand on, and where the outline starts.
    ['--down', (y + h - highest).toFixed(4)],
    ['--from', x.toFixed(4)],
    ['--shape', `polygon(${shape.join()})`],
  ] as [string, string][]
}

const rolls = () => {
  const places = spareRolls(REVEAL.wide)
  const highest = Math.min(...places.flat().map(([, y]) => y)) - CORK
  return `<fieldset class="rolls" style="--over:${percent(highest)}">
                <legend>Change the paper</legend>
                <div>${PAPERS.map((p, i) => {
                  const look = style([['--paper-colour', p.lit], ...onRoll(places[i], highest)])
                  return `<label style="${look}"><input${attrs({ type: 'radio', name: 'paper', value: p.id, checked: i === 0 })}><span>${p.name}</span></label>`
                }).join('')}</div>
              </fieldset>`
}

/** The screenshot with its marks, the film the camera makes of them, and the plan of the move. Works without scripts. */
const move = () => `<div class="move-live" id="move">
          <figure class="move-sheet">
            <div class="move-marks">
              <img src="/site/print/field-mixer-2016.webp" data-sample="samples/field-mixer.webp" width="3024" height="1964" loading="lazy" alt="A screenshot of a mixing desk for field recordings with three numbered boxes: the clock, a recording called Two birds up, and the map of microphones.">
              ${marks(BOXES)}
            </div>
            <div class="move-tools"></div>
          </figure>
          <figure class="move-film">
            <div class="move-view">
              <img loading="lazy" src="/site/print/film.webp" width="1600" height="1000" alt="" />
              <video class="live" src="/site/print/film.mp4" width="1600" height="1000" muted loop playsinline preload="none"></video>
              <noscript><video src="/site/print/film.mp4" poster="/site/print/film.webp" width="1600" height="1000" muted loop playsinline controls preload="none"></video></noscript>
            </div>
            <div class="move-plot">${plot(planFilm(filmStill(), BOXES))}</div>
            <div class="move-bench"></div>
          </figure>
        </div>`

const landingHang = () => handHung(LANDING, 'src/site/wall/landing.ts', { [ALL]: () => ALL_SIZE.w / ALL_SIZE.h })

function landingWall({ root }: Page): string {
  const { templates, hangs } = landingHang()
  const letters = VIEWS.map((view) => [`--${view}-letters`, (hangs[view].places.get(ALL)!.w / ALL_SIZE.w).toFixed(5)] as [string, string])
  const all = `<a class="all" href="${root}templates/" style="${placeOf(hangs, ALL)};${style(letters)}">See all ${TEMPLATES.length}</a>`
  return wall(templates, hangs, root, { last: all, moments: MOMENTS })
}

/** In the editor the films of this collection start with its play button. Here they start in the large view. */
const ELSEWHERE: Record<string, string> = {
  'in-motion': 'Short films with camera moves, focus pulls and cuts. Swap the recording and export your own.',
}

function gallery({ root }: Page): string {
  const kinds = KINDS.filter(({ id }) => id === 'all' || TEMPLATES.some((t) => t.category === id))
  const front = handHung(FRONT, 'src/site/wall/front.ts', { [WORDS]: (view) => WORDS_RATIO[view] })
  const words = `
      <div class="words" style="${placeOf(front.hangs, WORDS)}">
        <h1>${TEMPLATES.length} pictures to begin with</h1>
        <p>Look at one up close. Then open it in the studio, put your own screen in and change what you like.</p>
        ${filmsButton(TEMPLATES)}
      </div>`
  const hung = new Set(front.templates)
  return `<fieldset class="filter">
        <legend>Show</legend>
        <div>${kinds
          .map((k, i) => `<label><input${attrs({ type: 'radio', name: 'kind', value: k.id, checked: i === 0 })}><span>${k.name}</span></label>`)
          .join('')}</div>
      </fieldset>
      <section class="found" aria-live="polite" hidden>
        <h2></h2>
        <div class="wall"></div>
      </section>
      <section class="collection">
        ${wall(front.templates, front.hangs, root, { first: words })}
      </section>
      ${COLLECTIONS.map((c) => {
        const templates = TEMPLATES.filter((t) => t.collection === c.id && !hung.has(t))
        if (!templates.length) return ''
        const ids = new Map(templates.map((t) => [t.id, t]))
        return `<section class="collection" aria-labelledby="${c.id}">
        <div class="collection-words">
          <h2 id="${c.id}">${text(c.name)}</h2>
          <p>${text(ELSEWHERE[c.id] ?? c.description)}</p>
        </div>
        ${wall(templates, byTaste([...ids.keys()], (id) => ratioOf(ids.get(id)!), (id) => ids.get(id)!.category === 'multi'), root)}
      </section>`
      }).join('\n      ')}`
}

/** A scene as a link the editor can open, the same kind it makes itself when a project is shared. */
const asLink = (project: ProjectInput) => `#project=${deflateRawSync(JSON.stringify(project)).toString('base64url')}`

/** Where things are in the pictures of the editor. */
const editorPlaces = (): Record<Shape, Places> =>
  JSON.parse(readFileSync(new URL('../../../public/site/editor/editor.json', import.meta.url), 'utf8'))

/** What the opening has to know about its pictures. In the page, because it would otherwise wait for one more file. */
const opening = () => {
  const tracks = moves()
  return tracks ? `<script type="application/json" id="opening">${JSON.stringify({ tracks, places: editorPlaces() })}</script>` : ''
}

const placed = ([x, y, w, h]: Box) =>
  style([['left', percent(x)], ['top', percent(y)], ['width', percent(w)], ['height', percent(h)]])

/**
 * The playhead and the time at the end of the film. The pictures of the editor have neither, because the page draws its
 * own where they can be moved. This is for everyone else.
 */
const atEnd = () =>
  Object.entries(moves() ?? {}).map(([shape, { duration, fps }]) => {
    const { clock, lanes, shot } = editorPlaces()[shape as Shape]
    const [seconds, frames] = clockParts(duration, fps)
    const time = `<span class="clock" style="${placed(clock)};font-size:${(clock[3] * 78).toFixed(3)}cqh"><span>${seconds}<small>${frames}</small></span></span>`
    return `<div class="at-end ${shape}" aria-hidden="true">${time}<i style="${placed([shot[0] + shot[2], lanes[1], 0, lanes[3]])}"></i></div>`
  }).join('')

export const PARTS: Record<string, (page: Page) => string> = {
  head,
  header,
  footer,
  mark: () => MARK,
  rolls,
  move,
  formats,
  wall: landingWall,
  films: () => filmsButton(landingHang().templates),
  count: () => String(TEMPLATES.length),
  devices,
  ask,
  gallery,
  opening,
  'at-end': atEnd,
  'this-scene': () => asLink(REVEAL.wide),
  'first-picture': () => asLink(still(REVEAL.wide)),
  'this-picture': thisPicture,
}
