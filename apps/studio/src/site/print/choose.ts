import { pictureInput } from '../drop'
import { el } from './dom'

/** A button that asks for a picture. */
export function createChooser(take: (file: File) => void) {
  const input = pictureInput(take)
  input.className = 'hands-file'
  return el('label', { class: 'hands-button' }, input, el('span', {}, 'Use your own'))
}
