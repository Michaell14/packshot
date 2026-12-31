import { handoff } from '../print/handoff'
import { type Look, OPENING, PLATE, projectOf } from '../print/scenes'
import { fitOn } from '../print/screen'
import { keptOwn, noted } from '../remember'

/** Makes a door into the studio open the visitor's screenshot, in the photograph they have made of it on the first page. */
export async function carryOwn(door: HTMLAnchorElement) {
  const file = await keptOwn()
  if (!file) return
  const look: Look = { ...OPENING, ...noted<Look>('look') }
  const image = await createImageBitmap(file)
  const { width, height } = image
  const sits = fitOn(image, width, height, look.kind)
  image.close()
  handoff(door, {
    file: () => file,
    project: (id = 'screen') => projectOf(look, PLATE, { id, name: 'Your screenshot', width, height, ...sits }, true),
  })
}
