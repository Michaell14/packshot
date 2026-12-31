import { appOf } from './app'
import { glimpse } from './print/glimpse'
import { handoff, type Work } from './print/handoff'
import { type Shown, theirs } from './print/intake'
import { whenWorn } from './print/wearing'
import { barHeight } from './reveal/bar'
import { moveNow } from './reveal/known'
import { chosen, onSheet, point, rolls, scene, shape } from './reveal/paper'
import { rimOf } from './reveal/phone'
import { drawable } from './reveal/picture'
import { onPage } from './reveal/view'
import { still } from './shots/reveal'

/**
 * The doors to the studio, for a visitor who has made this scene their own: with a screenshot, with another paper, or
 * with both. Whoever has changed nothing goes through the plain links in the page and never loads this.
 */

const opening = document.querySelector<HTMLElement>('#take')!
const first = opening.querySelector<HTMLImageElement>('.scene-picture .plate img')!

let own: Shown | null = null
whenWorn((next) => (own = next))

/** The phone on the chosen paper, from where the first picture was taken. There is one of these for the end of the page. */
let plate: HTMLImageElement | null = null
function fetchPlate() {
  const id = chosen()
  plate = id ? new Image() : null
  const [now, width] = [shape(), shape() === 'wide' ? 1200 : 780]
  if (plate) plate.src = onSheet(`${import.meta.env.BASE_URL}site/end/${now}-${width}.webp`, id)
}
rolls.addEventListener('change', fetchPlate)
fetchPlate()

/** The scene as the studio is going to show it, for the moment it needs to get there. Empty if that is not known. */
export function sceneNow(): string {
  const [move, app] = [moveNow(), appOf(own)]
  const under = plate ?? first
  if (!move || !drawable(under)) return ''
  return glimpse(move.ratio, (c, w, h) => {
    const full = { x: 0, y: 0, w, h }
    const { body } = move.frames[0]
    c.drawImage(under, 0, 0, w, h)
    if (app) return app.draw(c, body, full)
    if (under === first) return
    // The phone on that paper is blank. The first picture has the screen that belongs on it.
    c.beginPath()
    for (const [x, y] of onPage(rimOf(body), full)) c.lineTo(x, y)
    c.clip()
    c.drawImage(first, 0, 0, w, h)
  })
}

/** This scene with its move, and with their app on the phone if there is one that fits it. */
const film: Work = {
  project(id) {
    const { name, ...project } = scene(shape())
    const app = appOf(own)
    if (!app) return { name, ...project }
    const asset = theirs(own!.image, id)
    project.assets = [{ kind: 'image', ...asset }]
    for (const device of project.shots![0].devices!) device.screen = { assetId: asset.id, ...app.sits }
    return project
  },
  file: () => (appOf(own) ? own!.file : null),
  picture: sceneNow,
}
/** The same as it is before the camera moves. */
const picture: Work = { ...film, project: (...made) => still(film.project(...made)) }

/** Which door opens what, once there is a screenshot. `photograph` is the live print with everything set on it. */
export function carry(photograph: Work) {
  /** A wide screenshot is not in this scene, but it is in the photograph. */
  const orScene = () => (own?.kind === 'laptop' ? photograph : picture)
  const inOpening = () => opening.getBoundingClientRect().bottom > barHeight()
  const doors: [selector: string, which: () => Work][] = [
    ['.scene-picture .button', orScene],
    ['.studio-link', () => film],
    ['.end .button', orScene],
    // It opens what the visitor is looking at.
    ['.bar .button', () => (own && !inOpening() ? photograph : orScene())],
  ]
  for (const [selector, which] of doors) {
    handoff(document.querySelector<HTMLAnchorElement>(selector)!, {
      project: (...made) => which().project(...made),
      file: () => which().file?.() ?? null,
      picture: () => which().picture?.() ?? '',
    })
  }
  // Without a screenshot the doors lead where the paper says.
  whenWorn((now) => {
    if (!now) point().catch(() => {})
  })
}
