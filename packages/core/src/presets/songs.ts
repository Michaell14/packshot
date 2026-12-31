import type { Asset } from '../schema'

/** Music that comes with Packshot. The studio plays it, which makes a file of it as long as `beats`. */
export interface SongPreset {
  id: string
  name: string
  /** What it is like, and what plays it. */
  mood: string
  /** Beats per minute. */
  tempo: number
  /** Beats in a bar. */
  bar: number
  /** Beats until it starts over. */
  beats: number
}

export const SONG_PRESETS = [
  { id: 'slow-morning', name: 'Slow morning', mood: 'Calm, electric piano', tempo: 76, bar: 4, beats: 32 },
  { id: 'window-seat', name: 'Window seat', mood: 'Bright, marimba', tempo: 104, bar: 4, beats: 32 },
  { id: 'paper-boat', name: 'Paper boat', mood: 'Light, a small waltz', tempo: 126, bar: 3, beats: 36 },
  { id: 'night-tram', name: 'Night tram', mood: 'Driving, synths and drums', tempo: 122, bar: 4, beats: 48 },
] as const satisfies readonly SongPreset[]

export const secondsIn = ({ beats, tempo }: Pick<SongPreset, 'beats' | 'tempo'>) => (beats * 60) / tempo

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The song somebody means by its id or name. */
export const songNamed = (name: string): SongPreset | undefined => SONG_PRESETS.find((s) => plain(s.name) === plain(name))

/** The file a project has under the name of a song. */
export const songIn = (assets: readonly Asset[], song: SongPreset): Asset | undefined =>
  assets.find((a) => a.kind === 'audio' && songNamed(a.name) === song)

/** Files are not quite as long as the notes in them, by less than this many seconds. */
const CLOSE = 0.05

/** The song a file of the project holds. Somebody's own file can have the name of one, but hardly its length too. */
export const songOf = ({ kind, name, duration }: Pick<Asset, 'kind' | 'name' | 'duration'>): SongPreset | undefined => {
  const song = kind === 'audio' ? songNamed(name) : undefined
  return song && Math.abs(secondsIn(song) - duration) < CLOSE ? song : undefined
}
