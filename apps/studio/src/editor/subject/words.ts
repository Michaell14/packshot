import {
  type Area,
  type DeviceInfo,
  type Layer,
  type Shot,
  type TimedWords,
  type WordTime,
  deviceInfo,
  givenEnds,
  layerSpan,
  legible,
  placeText,
  timeWords,
  whileRoom,
  withoutEnds,
} from '@packshot/core'
import { original } from 'immer'
import { fitted, layerBounds, measureText } from '@/engine/layers'
import type { Notice } from '@/lib/notices'
import { currentShot, localTime, useEditor } from '@/store/store'
import { announce } from '../announce'
import { offerUndo } from '../offer-undo'
import { seconds } from '../units'
import { boxOf, layerNow } from '../viewport/layer-box'

/** Words and the devices that come in their way: when they are there, and what people are told about it. */

const canvas = () => {
  const { width, height, fps } = useEditor.getState().project.canvas
  return { aspect: width / height, fps }
}

/** What a layer covers now, as fractions of the frame. */
export function areaOf(layer: Layer, aspect: number): Area {
  const s = useEditor.getState()
  const { x, y, w, h } = boxOf(layerNow(s, layer), aspect, s)
  return { x0: (x - w / 2) / aspect, x1: (x + w / 2) / aspect, y0: y - h / 2, y1: y + h / 2 }
}

/** What some words cover where they rest. */
function restingArea(layer: Layer, aspect: number): Area {
  const { x, y, w, h } = layerBounds(fitted(layer, layer, aspect), aspect, measureText, 1)
  return { x0: x, y0: y, x1: x + w, y1: y + h }
}

/** A shot that got another move, with its words there while the devices leave room for them. */
export function withTimedWords(before: Shot, after: Shot): TimedWords {
  const { aspect, fps } = canvas()
  return timeWords(before, after, aspect, { fps, areaOf: (l) => restingArea(l, aspect) })
}

/** The words that were there all the time `before`, and are not any more because of a move. */
function newlyTimed(before: Shot, now: Shot): WordTime[] {
  return now.layers.flatMap(({ id }) => {
    const ends = givenEnds(now, id)
    if (!ends) return []
    const [was, is] = [layerSpan(before, id), layerSpan(now, id)]
    const [comes, goes] = [ends.from && was.from === 0, ends.to && was.to === before.duration && !was.away]
    const { from: left, to: back } = is.away ?? { from: is.to }
    return comes || goes ? [{ id, ...(comes && { from: is.from }), ...(goes && { to: left, back }) }] : []
  })
}

/** What people call the thing in the picture. */
const NOUNS: Record<DeviceInfo['family'], string> = {
  phone: 'phone',
  foldable: 'phone',
  tablet: 'tablet',
  laptop: 'laptop',
  watch: 'watch',
  display: 'display',
  flat: 'screen',
}

function nounIn({ devices }: Shot) {
  if (devices.length > 1) return { what: 'devices', has: 'have', needs: 'need', it: 'them' }
  return { what: NOUNS[deviceInfo(devices[0].model).family], has: 'has', needs: 'needs', it: 'it' }
}

/** "2.4 s", or "2.4 s and 3 s" for words that go one after the other. */
const moments = (times: (number | undefined)[]) =>
  [...new Set(times.flatMap((t) => (t === undefined ? [] : [seconds(Math.round(t * 10) / 10)])))].join(' and ')

/** The current shot, changed as a whole. */
const change = (recipe: (shot: Shot) => Shot) =>
  useEditor.getState().shot((s) => void Object.assign(s, recipe(original(s)!)))

/** What is said anyway, and before anything about words. */
type First = Pick<Notice, 'id' | 'text'>

/** Says when words come and go now, and offers to keep them all the time, or not to have them back. */
export function tellTimes(words: WordTime[], first?: First) {
  if (!words.length) return void (first && offerUndo(first.id, first.text))
  const shot = currentShot(useEditor.getState())
  const { what, has, needs } = nounIn(shot)
  const [comes, goes, back] = [words.map((w) => w.from), words.map((w) => w.to), words.map((w) => w.back)].map(moments)
  const parts = [
    comes && `come in at ${comes}, when the ${what} ${has} made room`,
    goes && `go at ${goes}, before the ${what} ${needs} the room`,
    back && `are back at ${back}`,
  ]
  // Most of the time there is one moment for each, and that is said in fewer words.
  const between = !comes && back && ![goes, back].some((t) => t.includes(' and ')) && words.every((w) => w.back !== undefined)
  const text = between ? `The words make room for the ${what} from ${goes} to ${back}.` : `The words ${parts.filter(Boolean).join(', and ')}.`
  const { fps } = canvas()
  const without = (s: Shot, { id, from, to, back }: WordTime) =>
    withoutEnds(s, id, { from: from !== undefined, to: to !== undefined, back: back !== undefined }, fps)
  const away = (s: Shot, word: WordTime) => (word.back === undefined ? s : whileRoom(without(s, word), word.id, { ...word, back: undefined }, fps))
  const holds = () => {
    const now = currentShot(useEditor.getState())
    const [is, was] = [now, shot].map((s) => words.map(({ id }) => givenEnds(s, id) && layerSpan(s, id)))
    return now.id === shot.id && is.every((span, i) => span && JSON.stringify(span) === JSON.stringify(was[i]))
  }
  const label = back ? 'Keep them away' : comes ? 'Show from the start' : 'Show until the end'
  const next = { label, onSelect: () => change((s) => words.reduce(back ? away : without, s)) }
  offerUndo(first?.id ?? 'headline', first ? `${first.text} ${text}` : text, [next], holds)
}

/** Says which words come later or go sooner than they did `before`. */
export const tellTimed = (before: Shot, first?: First) =>
  tellTimes(newlyTimed(before, currentShot(useEditor.getState())), first)

/** Says that new words lie on a device, and offers to make the room for them that the picture does not have. */
export function tellCovered(id: string) {
  const shot = currentShot(useEditor.getState())
  if (!shot.devices.some((d) => d.visible)) return
  const { what, it } = nounIn(shot)
  const back = steppedBack(shot, id)
  const step = () => {
    change((s) => steppedBack(s, id) ?? s)
    announce('The camera stepped back')
  }
  const holds = () => {
    const { id: now, camera, tracks, layers } = currentShot(useEditor.getState())
    return now === shot.id && camera === shot.camera && tracks === shot.tracks && layers.some((l) => l.id === id)
  }
  offerUndo(
    'headline',
    `The picture has no room beside the ${what}, so the words lie on ${it}.`,
    back ? [{ label: 'Step the camera back', onSelect: step }] : [],
    holds,
  )
}

/** The shot seen from as far away as it takes for some words to have room, or null where that does not help. */
function steppedBack(shot: Shot, id: string): Shot | null {
  const { aspect, fps } = canvas()
  const layer = shot.layers.find((l) => l.id === id)
  if (layer?.type !== 'text') return null
  const others = shot.layers.filter((l) => l !== layer)
  const taken = others.filter((l) => l.visible).map((l) => areaOf(l, aspect))
  const now = localTime(useEditor.getState())
  const { shot: framed, clear, from, to, back, ...place } = placeText({ ...shot, layers: others }, aspect, layer.size, taken, now, true)
  if (!clear) return null
  const moved = { ...layer, ...place, color: legible(shot), colorChosen: false }
  const layers = shot.layers.map((l) => (l === layer ? moved : l))
  return whileRoom({ ...framed, layers }, id, { from, to, back }, fps)
}
