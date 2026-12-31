import { deflateRawSync } from 'node:zlib'
import { LINKS, sourceLinks } from '@packshot/core'
import { afterEach, TURNS } from '../shots/ask'
import { text } from './html'
import type { Page } from './parts'

interface Picture {
  name: string
  widths: [number, number]
  sizes: string
  shape: [number, number]
  /** What hangs there until the picture has come. */
  light: string
  alt: string
}

/** What each turn led to. `scripts/site-ask.mjs` has the same names and widths. */
const PICTURES: Picture[] = [
  {
    name: 'noon',
    widths: [900, 1600],
    // In a narrow window it is cut off at both sides, so the file is wider than what can be seen.
    sizes: '(min-width: 900px) 63vw, 143vw',
    shape: [1600, 900],
    light: '#c7cfdb',
    alt: 'An orange phone lies on its side in bright snow under a blue sky. A ski map is on its screen: nine minutes to spare.',
  },
  {
    name: 'run',
    widths: [1200, 2560],
    sizes: '(min-width: 900px) 95vw, 143vw',
    shape: [2560, 1440],
    light: '#787d99',
    alt: 'The same phone from closer and lower, at dusk. The sky is dark blue with a thin line of orange over the ridge, and the screen lights the snow in front of it.',
  },
  {
    name: 'story',
    widths: [720, 1080],
    sizes: '(min-width: 900px) 31vw, (min-width: 600px) 47vw, 92vw',
    shape: [1080, 1920],
    light: '#7e819c',
    alt: 'The same evening as a tall picture. The words Make the last lift stand large in the sky above the phone.',
  },
]

const picture = ({ name, widths, sizes, shape: [width, height], light, alt }: Picture) => {
  const file = (w: number) => `/site/ask/${name}-${w}.webp`
  return `<img src="${file(widths[0])}" srcset="${widths.map((w) => `${file(w)} ${w}w`).join(', ')}" sizes="${sizes}" width="${width}" height="${height}" style="background:${light}" loading="lazy" alt="${alt}">`
}

/** Between the first picture and the second there is a film. `ask.ts` plays it where the second one hangs. */
const FILM = '<video src="/site/ask/change.mp4" width="1600" height="900" muted playsinline preload="none" tabindex="-1" aria-hidden="true"></video>'
const AGAIN = '<button class="again text-button" type="button" hidden>Watch it change</button>'

/** Names of files stay in one piece. */
const words = (value: string) => text(value).replace(/\S+\.png/g, '<span>$&</span>')

const turn = (i: number) => {
  const { you, claude } = TURNS[i]
  const { name } = PICTURES[i]
  const films = name === 'run'
  return `<li class="turn ${name}">
              <p class="you"><b class="unseen">You:</b> <q>${words(you)}</q></p>
              <figure>${picture(PICTURES[i])}${films ? FILM : ''}</figure>
              <p class="claude"><b>Claude</b> ${words(claude)}</p>${films ? AGAIN : ''}
            </li>`
}

/** The last state of the project, in a link the editor can open. */
const project = () => `#project=${deflateRawSync(JSON.stringify(afterEach().at(-1))).toString('base64url')}`

/** Links to how it is set up, once the repository has an address. */
const server = () => {
  const words = 'a server for Claude, Cursor and other tools that speak MCP'
  const { tools } = sourceLinks()
  return tools ? `<a href="${tools}#set-up">${words}</a>` : words
}

/** Until the package is on npm its name can belong to anybody, so there is no command to copy. The studio has the steps. */
const connect = () =>
  LINKS.mcpPublished
    ? `<p>For Claude Code, run this and ask for a picture.</p>
            <div>
              <code>claude mcp add packshot -- <span>npx ${LINKS.mcp}</span></code>
              <button class="copy text-button" type="button">Copy</button>
            </div>`
    : '<p>To connect Claude or another tool, open the studio on your computer and press Connect AI.</p>'

export const ask = ({ root }: Page) => `<div class="heading">
          <h2 id="ask-title">Or ask Claude to do it</h2>
          <p>
            Packshot comes with ${server()}. They work in the
            editor you have open, look at what they made, and every step can be undone.
          </p>
        </div>
        <div class="exchange">
          <ol class="talk">
            ${TURNS.map((_, i) => turn(i)).join('\n            ')}
          </ol>
          <div class="connect">
            <p>What it made is a project like any other. <a href="${root}editor/${project()}" data-picture="${root}site/ask/story-1080.webp">Open it in the studio</a></p>
            ${connect()}
          </div>
        </div>`
