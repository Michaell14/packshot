import { type Shot, getPath, setPath } from '@packshot/core'
import { original } from 'immer'
import { useEditor } from '@/store/store'

/**
 * The shot with other colours in one of its lists, `path`. Each colour can have keyframes, which are filed under its
 * place in the list, so they have to move and go with it. `from` says where every colour stood before, -1 for a new one.
 */
export function relist(shot: Shot, path: string, colours: readonly unknown[], from: readonly number[]): Shot {
  const tracks: Shot['tracks'] = {}
  for (const [name, keys] of Object.entries(shot.tracks)) {
    const [at, ...field] = name.startsWith(`${path}.`) ? name.slice(path.length + 1).split('.') : []
    const to = at === undefined ? -1 : from.indexOf(Number(at))
    if (at === undefined) tracks[name] = keys
    else if (to >= 0) tracks[[path, to, ...field].join('.')] = keys
  }
  return setPath({ ...shot, tracks }, path, colours)
}

/** Rewrites the shot on screen as a whole, as one undo step. */
export const rewriteShot = (change: (shot: Shot) => Shot) =>
  useEditor.getState().shot((x) => void Object.assign(x, change(original(x)!)))

/** The shot with only some colours of a list, by where they stand now, in the order given. */
export const pickColours = (shot: Shot, path: string, places: readonly number[]): Shot =>
  relist(shot, path, places.map((i) => (getPath(shot, path) as unknown[])[i]), places)

/** The shot with one more colour in a list, at its end. */
export function addColour(shot: Shot, path: string, colour: unknown): Shot {
  const colours = getPath(shot, path) as unknown[]
  return relist(shot, path, [...colours, colour], [...colours.keys(), -1])
}
