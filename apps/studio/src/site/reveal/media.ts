import type { Shown } from '../print/intake'
import type { Box, Places } from './deck'

/** The panel of the editor with the visitor's file in it. Laid over the picture of the editor, in fractions of that. */
export function mediaOf({ url, image }: Shown, { media, file }: Places): HTMLElement[] {
  if (!media || !file) return []
  const small = Object.assign(new Image(), { src: url, alt: '', className: 'own-media' })
  const line = document.createElement('div')
  line.className = 'own-file'
  line.ariaHidden = 'true'
  const [name, size] = [document.createElement('span'), document.createElement('small')]
  // The name it has when a door of the page takes it to the studio.
  name.textContent = 'Your screenshot'
  size.textContent = `${image.naturalWidth} × ${image.naturalHeight}`
  line.append(name, size)
  put(small, media)
  put(line, file)
  return [small, line]
}

const put = (el: HTMLElement, box: Box) =>
  (['left', 'top', 'width', 'height'] as const).forEach((side, i) => (el.style[side] = `${box[i] * 100}%`))
