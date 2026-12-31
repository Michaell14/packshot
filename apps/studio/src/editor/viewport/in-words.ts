import { deviceInfo } from '@packshot/core'
import { type EditorState, currentShot, valueAt } from '@/store/store'
import { layerTitle } from '../subject/edit'
import { degrees } from '../units'

/** The picture for people who cannot see it, built from what is in the project. */

/** "Turned 38° left". A camera that goes right around faces the same way again. */
export function facing(yaw: number): string {
  const turn = ((((yaw + 180) % 360) + 360) % 360) - 180
  const by = degrees(Math.abs(turn))
  return by === degrees(0) ? 'Straight on' : `Turned ${by} ${turn < 0 ? 'left' : 'right'}`
}

const KINDS = { text: 'text', glass: 'glass panel', image: 'image' }

/** Nothing worth a word: a layer that has not come in yet, or is gone again. */
const FAINT = 0.02

/** "iPhone 17 Pro, deep blue, turned 38° left, text Night shifts, sorted". */
export function pictureInWords(s: EditorState): string {
  const shot = currentShot(s)
  const devices = shot.devices.filter((d) => d.visible)
  const said = devices.map((d) => {
    const { name, finishes } = deviceInfo(d.model)
    const finish = finishes.length > 1 && finishes.find((f) => f.id === d.finish)
    return finish ? `${name}, ${finish.name.toLowerCase()}` : name
  })
  if (!said.length) said.push('No device')
  else {
    const [yaw, pitch] = ['yaw', 'pitch'].map((f) => valueAt(s, `camera.${f}`) as number)
    said.push(facing(yaw).toLowerCase())
    if (Math.abs(pitch) >= 1) said.push(`${degrees(Math.abs(pitch))} from ${pitch > 0 ? 'above' : 'below'}`)
  }
  for (const layer of shot.layers) {
    const at = (f: string) => valueAt(s, `layers.${layer.id}.${f}`)
    if (!layer.visible || Number(at('opacity')) < FAINT || (layer.type === 'text' && Number(at('reveal')) < FAINT)) continue
    const title = layerTitle(layer)
    said.push(title.toLowerCase() === KINDS[layer.type] ? KINDS[layer.type] : `${KINDS[layer.type]} ${title}`)
  }
  return said.join(', ')
}
