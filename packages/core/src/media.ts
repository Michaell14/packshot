import { sampleOf } from './bundled'
import type { SongPreset } from './presets/songs'
import { type Asset, type DeviceInstance, ScreenSettings, Shot, Soundtrack } from './schema'
import { seated } from './seat'

/** Swapping media: what carries over to the new file, and what only made sense for the old one. */

/** Fields that belong to one picture or recording. Scrolling suits any long page, so its keyframes stay. */
const TIED = /^(crop|zoom|offset|video)/
/** Those that only a recording has. */
const FILM = /^video/

/** How a new picture sits on a screen, unless somebody chose that for any picture. Logos and samples stay as they come. */
const seat = (asset: Asset, device: DeviceInstance, slot: 'screen' | 'screen2', fit: ScreenSettings['fit']) =>
  asset.cutout || sampleOf(asset) || fit === 'width' || fit === 'fill'
    ? {}
    : seated({ ...asset, size: asset, device, second: slot === 'screen2' })

/**
 * A screen that is no brighter than white is white. Beyond that the colours of a light page wash out, which only suits
 * the sample somebody chose it for. One that wakes up still does.
 */
export function withinWhite(shot: Shot, deviceId: string, slot: 'screen' | 'screen2'): Shot {
  const path = `devices.${deviceId}.${slot}.brightness`
  const keys = shot.tracks[path]
  const most = Math.max(1, ...(keys ?? []).map((k) => Number(k.v)))
  const tracks = most > 1 ? { ...shot.tracks, [path]: keys.map((k) => ({ ...k, v: Number(k.v) / most })) } : shot.tracks
  const devices = shot.devices.map((d) => {
    const screen = d[slot]
    return d.id === deviceId && screen && screen.brightness > 1 ? { ...d, [slot]: { ...screen, brightness: 1 } } : d
  })
  return { ...shot, devices, tracks }
}

/**
 * Puts a picture or recording on a screen of a device. `before` is what it
 * showed. A new version of the same picture keeps its framing, and that of a
 * recording its timing and sound too. For anything else they are cleared, along
 * with the keyframes that would bring them back on every frame.
 */
export function showMedia(
  given: Shot,
  deviceId: string,
  slot: 'screen' | 'screen2',
  asset: Asset,
  before: Asset | undefined,
): Shot {
  /** What was chosen for a sample does not have to suit somebody's own picture. */
  const first = before && sampleOf(before) && !sampleOf(asset)
  const shot = first ? withinWhite(given, deviceId, slot) : given
  const same = before?.width === asset.width && before.height === asset.height
  // A still picture of a recording looks the same and has nothing to play.
  const take = same && before.kind === asset.kind
  const devices = shot.devices.map((d) => {
    if (d.id !== deviceId) return d
    const now = d[slot]
    if (now && take) return { ...d, [slot]: { ...now, assetId: asset.id, sound: now.sound || (!before.sound && !!asset.sound) } }
    const { fit, background, brightness, reflection, glow, crop, zoom, offsetX, offsetY, scroll } = now ?? d.screen
    // A recording is heard the way it was made, until somebody turns that off.
    const sound = asset.kind === 'video' && !!asset.sound
    const framing = same ? { crop, zoom, offsetX, offsetY, scroll } : seat(asset, d, slot, fit)
    const around = first ? asset.sides?.[0] : undefined
    const look = { fit, background: around ?? background, brightness, reflection, glow, ...framing }
    return { ...d, [slot]: ScreenSettings.parse({ ...look, sound, assetId: asset.id }) }
  })
  if (take) return { ...shot, devices }
  const own = `devices.${deviceId}.${slot}.`
  const gone = same ? FILM : TIED
  const kept = Object.entries(shot.tracks).filter(([p]) => !p.startsWith(own) || !gone.test(p.slice(own.length)))
  return { ...shot, devices, tracks: Object.fromEntries(kept) }
}

/** The soundtrack with another song. Volume and fades carry over. The trim and the beat were found by ear and do not. */
export const changeSong = (track: Soundtrack | null, assetId: string): Soundtrack =>
  track?.assetId === assetId ? track : Soundtrack.parse({ fadeOut: null, ...track, assetId, trim: 0, beat: null })

/** The same with a song that comes with Packshot. Its beat is known, and a bar begins where the file does. */
export const withSong = (track: Soundtrack | null, assetId: string, { tempo, bar }: SongPreset): Soundtrack => ({
  ...changeSong(track, assetId),
  beat: { tempo, at: 0, bar },
  // The usual fade would swallow the first beat.
  ...(!track && { fadeIn: 0.01 }),
})

/** Seconds a shot takes over from a recording by itself. A longer film is for the person to ask for. */
export const FITTED = 60
const { duration: UNSET } = Shot.parse({ id: 'unset' })

/** Length of a shot made for a recording. Whole hundredths, so it never runs into the first frame again. */
export const recordingLength = ({ duration }: Pick<Asset, 'duration'>, longest = FITTED) =>
  Math.max(0.1, Math.min(longest, Math.floor(duration * 100) / 100))

/**
 * Gives a shot the length of the recording that was put on it, unless somebody
 * chose its length or animated it. `before` is what the screen showed.
 */
export function fitLength(shot: Shot, asset: Asset, before: Asset | undefined): Shot {
  if (asset.kind !== 'video' || !asset.duration || Object.keys(shot.tracks).length) return shot
  const free = shot.duration === UNSET || (before?.kind === 'video' && shot.duration === recordingLength(before))
  return free ? { ...shot, duration: recordingLength(asset) } : shot
}
