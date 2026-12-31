import { readFileSync } from 'node:fs'
import { deflateRawSync } from 'node:zlib'
import type { Measured, Picture } from '../formats/layout'
import { FORMATS, type Format } from '../formats/places'
import { ROOMS, sizeIn } from '../formats/travel'
import { PARCEL } from '../shots/parcel'
import { column, type Nail, row } from '../wall/hang'
import { byHand, FROM, heightsOf, styleOf, type View, VIEWS } from '../wall/views'
import { attrs, style } from './html'

/** All of them next to each other, for everyone whose page stands still. */
const PRINTS: Record<View, Nail[]> = {
  wide: [
    { x: 0, w: 1, block: row(column('open-graph', row('dribbble', 'square')), column('widescreen', row('portrait', 'story', 'app-store'))) },
  ],
  mid: [
    { x: 0, w: 1, block: row(column('open-graph', row('dribbble', 'square')), column('widescreen', row('portrait', 'story', 'app-store'))) },
  ],
  slim: [
    { x: 0, w: 1, block: 'widescreen' },
    { x: 0, w: 1, block: row('square', 'portrait') },
    { x: 0, w: 1, block: 'open-graph' },
    { x: 0, w: 1, block: row('story', 'app-store') },
    { x: 0, w: 1, block: 'dribbble' },
  ],
}

/** Long sides of the files that `scripts/site-formats.mjs` makes. */
const LONG = [1100, 2200]

const ratioOf = ({ width, height }: Format) => width / height
const named = (id: string) => FORMATS.find((f) => f.id === id)!

function files(format: Format) {
  const widths = LONG.map((long) => Math.round((long * Math.min(1, ratioOf(format))) / 2) * 2)
  const at = (w: number) => `/site/formats/${format.id}-${w}.webp`
  return { src: at(widths[0]), srcset: widths.map((w) => `${at(w)} ${w}w`).join(', ') }
}

function prints() {
  const hangs = byHand(PRINTS, (id) => ratioOf(named(id)))
  const pictures = FORMATS.map((format) => {
    const { id, name, width, height } = format
    const sizes = VIEWS.map((view) => `${FROM[view]} ${Math.ceil(hangs[view].places.get(id)!.w * 94)}vw`.trim()).join(', ')
    const alt = `The phone and the words, laid out for ${width} by ${height} pixels.`
    return `
          <figure style="${style(styleOf(hangs, id))}">
            <img${attrs({ ...files(format), sizes, width, height, loading: 'lazy', alt })}>
            <figcaption>${name} <span>${width} × ${height}</span></figcaption>
          </figure>`
  })
  return `<div class="wall formats-prints" style="${style(heightsOf(hangs))}">${pictures.join('')}
        </div>`
}

/** The frame as it rests in each room, before a script can say so. */
function resting() {
  const [widest, tallest] = [ratioOf(FORMATS[0]), ratioOf(FORMATS[FORMATS.length - 1])]
  return Object.entries(ROOMS).flatMap(([name, room]): [string, string][] => {
    const { w, h } = sizeIn({ w: room, h: 1 }, { widest, tallest }, ratioOf(named(RESTS[name as keyof typeof ROOMS])))
    return [
      [`--${name}`, String(room)],
      [`--${name}-w`, `${((w / room) * 100).toFixed(3)}%`],
      [`--${name}-h`, `${(h * 100).toFixed(3)}%`],
    ]
  })
}
/** The taller a room is, the taller the picture in it, so that none of them looks empty. */
const RESTS = { wide: 'widescreen', upright: 'portrait', phone: 'story' }

const live = () => {
  const [wide, upright, phone] = [RESTS.wide, RESTS.upright, RESTS.phone].map((id) => files(named(id)))
  return `<div class="formats-room" style="${style(resting())}">
          <picture>
            <source${attrs({ media: '(max-width: 599px)', srcset: phone.srcset, sizes: '78vw' })}>
            <source${attrs({ media: '(max-width: 899px), (max-aspect-ratio: 1249/1000)', srcset: upright.srcset, sizes: '58vw' })}>
            <img${attrs({ ...wide, sizes: '60vw', loading: 'lazy', alt: ALT })}>
          </picture>
          <canvas aria-hidden="true"></canvas>
          <p class="formats-size" aria-hidden="true"></p>
          <div${attrs({ class: 'formats-corner', role: 'slider', tabindex: 0, 'aria-label': 'Shape of the picture', 'aria-valuemin': 0, 'aria-valuemax': FORMATS.length - 1, 'aria-valuenow': 0 })}></div>
        </div>
        <div class="formats-names">${FORMATS.map(({ name }, i) => {
          const button = `<button${attrs({ type: 'button', 'aria-pressed': 'false' })}>${name}</button>`
          return `<span>${button}${i < FORMATS.length - 1 ? '<i>,</i>' : ''}</span>`
        }).join(' ')}</div>`
}
const ALT =
  'A black phone on a dark green board against a mint wall, with the words A door for every parcel. The shadow of the phone falls on the wall behind it. On its screen a wall of parcel lockers.'

/** What the page has to know about the picture. In the page, because it would otherwise wait for one more file. */
function picture(): Picture {
  const file = new URL('../../../public/site/formats/picture.json', import.meta.url)
  const { formats, ...rest }: Measured = JSON.parse(readFileSync(file, 'utf8'))
  return { ...rest, formats: formats.map((layout, i) => ({ ...FORMATS[i], ...layout })) }
}

export const formats = () => `<div class="formats-live">
        ${live()}
        </div>
        ${prints()}
        <script type="application/json" id="formats-picture">${JSON.stringify(picture())}</script>`

/** The project of the picture as a link the editor can open. */
export const thisPicture = () => `#project=${deflateRawSync(JSON.stringify(PARCEL)).toString('base64url')}`
