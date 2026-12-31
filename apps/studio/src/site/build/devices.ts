import { readFileSync } from 'node:fs'
import { type DeviceFamily, deviceInfo } from '@packshot/core'
import { bare, LINE_UP, type Stretch } from '../shots/line-up'
import { attrs, style, text } from './html'

/** Left, top, width and height of what can be seen of a device, in heights of the picture. */
type Place = [x: number, y: number, w: number, h: number]
type Made = Record<keyof typeof LINE_UP, Record<string, { places: Record<string, Place> }>>

const FAMILIES: [name: string, kinds: DeviceFamily[]][] = [
  ['Watches', ['watch']],
  ['Phones', ['phone', 'foldable']],
  ['Tablets', ['tablet']],
  ['Laptops', ['laptop']],
  ['Displays', ['display', 'flat']],
]

const ALT: Record<string, string> = {
  dawn: 'First light on rose-coloured paper. Three watches stand in a loose row, and an iPhone 17 shows its green back behind an iPhone 17 Pro. Their shadows are long.',
  morning:
    'The paper has turned yellow. An iPhone Duo stands half open with a sea chart on it, next to a flip phone, a thin iPhone Air and a Pixel 10 Pro that lies on its screen.',
  noon: 'Orange paper at noon. An iPhone 17 Pro Max lies on its side against a burgundy iPhone 18 Pro Max, beside an iPhone 18 Pro and the violet back of a Galaxy S26 Ultra.',
  afternoon:
    'Late light on red paper. Two small iPads lie on each other, two large ones stand up, and behind them are a MacBook Air and a yellow MacBook Neo, both open.',
  sundown:
    'The sun is nearly down and the paper is the colour of wine. A MacBook Pro 14, an Ultrabook 14 and a MacBook Pro 16 have its last light on their palm rests.',
  night:
    'Night. Two Studio Displays, a 32-inch monitor and a television are the only light there is, and they colour the violet paper in front of them pink and red.',
}

/** As high as the picture is on the page, see `--high` in devices.css. */
const HIGH = {
  wide: 'max(340px, min(100vh - clamp(64px, 2.9vw, 88px) - 212px, 46vw + 120px))',
  small: 'max(320px, min(55vh, 112vw))',
}
const SMALL = '(max-width: 599px)'

/** Browsers count these widths themselves, so each file is said to be as wide as it is. */
const srcset = (shape: keyof typeof LINE_UP, { name, wide }: Stretch) =>
  [720, 1080, 1440].map((high) => `/site/devices/${shape}-${name}-${high}.avif ${Math.round(high * wide)}w`).join(', ')

function picture(stretch: Stretch, small: Stretch) {
  const { name, wide } = stretch
  const file = (shape: keyof typeof LINE_UP) => `/site/devices/${shape}-${name}-1080.webp`
  const sizes = { wide: `calc(${wide} * ${HIGH.wide})`, small: `calc(${small.wide} * ${HIGH.small})` }
  const sources = [
    { media: SMALL, type: 'image/avif', srcset: srcset('small', small), sizes: sizes.small },
    { media: SMALL, srcset: file('small') },
    { type: 'image/avif', srcset: srcset('wide', stretch), sizes: sizes.wide },
  ]
  const own = style([['--wide', String(wide)], ['--small', String(small.wide)]])
  return `<picture style="${own}">
              ${sources.map((source) => `<source${attrs(source)} />`).join('\n              ')}
              <img${attrs({ src: file('wide'), loading: 'lazy', alt: ALT[name] })} />
            </picture>`
}

/** What people know a device by: how tall it is, or for what is wider than tall how wide. */
function sizeOf(id: string) {
  const { family, size } = deviceInfo(id)
  const cm = (mm: number) => Math.round(mm / 10)
  if (family === 'foldable') return `${cm(Math.max(size[0], size[1]))} cm open`
  return family === 'watch' || family === 'phone' || family === 'tablet' ? `${cm(size[1])} cm tall` : `${cm(size[0])} cm wide`
}

/** The sheet, a small one to find the way on it, and the names of all that is there, in the same order. */
export function devices(): string {
  const file = new URL('../../../public/site/devices/devices.json', import.meta.url)
  const made = JSON.parse(readFileSync(file, 'utf8')) as Made
  /** Where everything is on a whole sheet. */
  const placesOn = (shape: keyof typeof LINE_UP) => {
    let start = 0
    return new Map(
      LINE_UP[shape].flatMap(({ name, wide }) => {
        const from = start
        start += wide
        return Object.entries(made[shape][name].places).map(([id, [x, ...rest]]): [string, Place] => [id, [from + x, ...rest]])
      }),
    )
  }
  const [wide, small] = [placesOn('wide'), placesOn('small')]
  const line = LINE_UP.wide
    .flatMap((stretch) => stretch.project.shots![0].devices!.map(({ id }) => ({ id, stretch })))
    .sort((a, b) => wide.get(a.id)![0] - wide.get(b.id)![0])
    .map((d) => ({ ...d, ...deviceInfo(d.id) }))

  const values = (names: string[], [x, y, w, h]: Place) =>
    [x, y, w, h].map((v, i): [string, string] => [names[i], String(Number(v.toFixed(3)))])
  const spot = ({ id, name, stretch }: (typeof line)[number]) => {
    const own = {
      class: stretch.name === 'sundown' || stretch.name === 'night' ? 'spot in-the-dark' : 'spot',
      id: `device-${id}`,
      style: style([
        ...values(['--x', '--y', '--w', '--h'], wide.get(id)!),
        ...values(['--sx', '--sy', '--sw', '--sh'], small.get(id)!),
      ]),
      'data-name': name,
      'data-size': sizeOf(id),
    }
    return `<div${attrs(own)}><a href="#device-${id}" tabindex="-1" aria-hidden="true"></a></div>`
  }
  const area = ({ id }: { id: string }) => wide.get(id)![2] * wide.get(id)![3]
  const [clear, clearSmall] = [wide, small].map((places) => places.get('iphone-17')![0])
  const sheet = style([
    ['--paper', bare(LINE_UP.wide)],
    ['--paper-small', bare(LINE_UP.small)],
    ['--clear', String(clear)],
    ['--clear-small', String(clearSmall)],
  ])
  const link = ({ id, name }: (typeof line)[number]) => `<a href="#device-${id}">${text(name)}</a>`
  const names = FAMILIES.map(([title, kinds]) => {
    const [first, ...others] = line.filter(({ family }) => kinds.includes(family)).map(link)
    // A title never stays behind at the end of a line.
    return `<p><span><b>${title}</b> ${first}</span> ${others.join(' ')}</p>`
  })
  return `<div class="sheet" tabindex="0" role="region" aria-label="Long sheet of paper">
          <div class="day" style="${sheet}">
            <div class="devices-words"><div>
              <h2 id="devices-title">Every device</h2>
              <p>All ${line.length} of them. Choose yours and put your screen on it.</p>
            </div></div>
            ${LINE_UP.wide.map((stretch, n) => picture(stretch, LINE_UP.small[n])).join('\n            ')}
            ${line.toSorted((a, b) => area(b) - area(a)).map(spot).join('')}
          </div>
        </div>
        <div class="band" aria-hidden="true"><img src="/site/devices/band.webp" loading="lazy" alt="" /><i></i></div>
        <div class="names">${names.join('')}</div>`
}
