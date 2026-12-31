import { type Asset, LONGEST, type Project, type ScreenSettings, type Shot, SHORTEST, screenTiming, startAt } from '@packshot/core'

/** Recordings on the screens of a shot, and how much of them there is time for. */

type Files = Pick<Project, 'assets'>

interface Clip {
  /** Where the screen is in the shot. */
  path: string
  /** With the recording where it is when the shot begins. */
  screen: ScreenSettings
  asset: Asset
}

const clipsOf = ({ assets }: Files, shot: Shot): Clip[] =>
  shot.devices.flatMap((d) =>
    (['screen', 'screen2'] as const).flatMap((slot) => {
      const screen = d[slot]
      const asset = screen && assets.find((a) => a.id === screen.assetId)
      if (!screen || asset?.kind !== 'video') return []
      const path = `devices.${d.id}.${slot}`
      return [{ path, screen: { ...screen, videoStart: startAt(shot, path, screen, 0) }, asset }]
    }),
  )

/** Whether a shot looks different from one moment to the next. */
export const moves = (files: Files, shot: Shot) =>
  Object.keys(shot.tracks).length > 0 || shot.background.type === 'animated' || clipsOf(files, shot).length > 0

/** How long the recording in a shot takes to play to its end, in whole frames, so no loop starts over by accident. */
export function recordingLength({ assets, canvas }: Files & Pick<Project, 'canvas'>, shot: Shot): number | null {
  const lengths = clipsOf({ assets }, shot).flatMap(({ asset, screen: { videoStart, videoSpeed } }) =>
    videoSpeed > 0 ? [(asset.duration - videoStart) / videoSpeed] : [],
  )
  if (!lengths.length) return null
  const length = Math.floor(Math.max(...lengths) * canvas.fps + 1e-3) / canvas.fps
  return length >= SHORTEST && length <= LONGEST ? length : null
}

/** Where in its recording a screen is when the shot ends. */
const reached = (shot: Shot, { path, screen }: Clip) => {
  const { start, played } = screenTiming(shot, path, screen, shot.duration)
  return start + played
}

/** The slowest a recording plays. One like that is there for its picture, as on an end card. */
const HELD = 0.1
const isHeld = ({ tracks }: Shot, { path, screen }: Clip) => screen.videoSpeed <= HELD && !tracks[`${path}.videoSpeed`]

/** Seconds at the end of a recording that a shot has no time for. A shot that goes on with them counts as time. */
export function leftOut(project: Files & Pick<Project, 'shots'>, shot: Shot): number {
  const next = project.shots[project.shots.findIndex((x) => x.id === shot.id) + 1]
  const after = next ? clipsOf(project, next).filter((clip) => !isHeld(next, clip)) : []
  const missing = clipsOf(project, shot).map((clip) => {
    if (isHeld(shot, clip)) return 0
    const end = reached(shot, clip)
    // Crossfades show the same moments twice, so the next shot may begin a little earlier.
    const goesOn = after.some(
      ({ asset, screen }) => asset.id === clip.asset.id && screen.videoStart > clip.screen.videoStart && screen.videoStart < end + 0.1,
    )
    return goesOn ? 0 : clip.asset.duration - end
  })
  const most = Math.max(0, ...missing)
  return most < NOTICEABLE ? 0 : most
}
const NOTICEABLE = 0.25

/**
 * The shot with its recordings played just fast enough to reach their end. Null where that is not possible. Focus areas
 * wait for a moment of the recording, so they come as much earlier.
 */
export function fitted(project: Files, shot: Shot): Shot | null {
  const cut = clipsOf(project, shot).filter((clip) => clip.asset.duration - reached(shot, clip) >= NOTICEABLE)
  const speeds = new Map(
    // Rounded down: a loop that is a hair too fast shows its first frame at the very end.
    cut.map(({ path, screen, asset }) => [path, Math.floor(((asset.duration - screen.videoStart) / shot.duration) * 1e4) / 1e4]),
  )
  const possible = cut.every(({ path }) => speeds.get(path)! <= FASTEST && !shot.tracks[`${path}.videoSpeed`]?.length)
  if (!cut.length || !possible) return null
  const areas = shot.motion.areas.map((a) => {
    const path = `devices.${a.deviceId}.screen`
    const [clip, speed] = [cut.find((c) => c.path === path), speeds.get(path)]
    return a.at === null || !clip || !speed ? a : { ...a, at: (a.at * clip.screen.videoSpeed) / speed }
  })
  return {
    ...shot,
    motion: { ...shot.motion, areas },
    devices: shot.devices.map((d) => {
      const faster = <T extends ScreenSettings | undefined>(slot: string, screen: T): T => {
        const videoSpeed = speeds.get(`devices.${d.id}.${slot}`)
        return screen && videoSpeed ? { ...screen, videoSpeed } : screen
      }
      return { ...d, screen: faster('screen', d.screen), screen2: faster('screen2', d.screen2) }
    }),
  }
}
/** As fast as a recording can play. */
const FASTEST = 8

/** A tenth of a second more or less is nothing to read. */
export const roundCut = (lost: number) => Number(lost.toFixed(lost < 3 ? 1 : 0))
