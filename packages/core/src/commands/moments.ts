import type { Project } from '../schema'
import type { Recording } from './find'
import { counted } from './help'
import { show } from './patch'
import { CommandError, type Finding, type Findings } from './types'

/** What `auto_motion` says about the moments of a recording, for somebody who has not seen it. */

const THIRDS = [1 / 3, 2 / 3]
const third = (v: number, names: readonly string[]) => names[THIRDS.filter((edge) => v >= edge).length]

/** "top left", "middle". An area that takes most of a side is on neither end of it. */
function placeOf({ x, y, w, h }: Finding): string {
  const down = h > THIRDS[1] ? '' : third(y + h / 2, ['top', '', 'bottom'])
  const across = w > THIRDS[1] ? '' : third(x + w / 2, ['left', '', 'right'])
  return [down, across].filter(Boolean).join(' ') || 'middle'
}

const near = (v: number) => show(Number(v.toFixed(2)))

/** Share of the screen from which there is nothing to go closer to. */
const MOST = 0.45

const whatOf = ({ still, w, h }: Finding) => {
  if (still) return 'what stands out on a page at rest'
  return `something changes on ${Math.round(w * h * 100)} percent of the screen${w * h < MOST ? '' : ', too much to get closer to'}`
}

/** One moment in a line, with the numbers `areas` takes. */
const lineOf = (f: Finding, i: number) =>
  `${i + 1}. at ${show(f.at ?? 0)} s for ${show(f.hold)} s, ${whatOf(f)}, ${placeOf(f)}: x ${near(f.x)}, y ${near(f.y)}, w ${near(f.w)}, h ${near(f.h)}`

/** Says so when the shot ends long before its recording does, so that most of it was never looked at. */
function cutNote({ shot, device, asset }: Recording): string[] {
  const { videoStart, videoSpeed } = device.screen
  const whole = (asset.duration - videoStart) / videoSpeed
  if (!whole || whole < shot.duration + 1) return []
  return [
    `The shot ends after ${show(shot.duration)} s and the recording goes on until ${show(Number(whole.toFixed(2)))} s. For the rest call update_shot with that duration, then find again.`,
  ]
}

/** What was found, and how to look at it and correct it. */
export function foundNote(recording: Recording, found: readonly Finding[], hidden: number): string {
  const { shot, asset } = recording
  const times = found.map((f) => show(Number(((f.at ?? 0) + f.hold / 2).toFixed(2))))
  return [
    `Found ${counted(found.length, 'moment')} in "${asset.name}" and planned the camera for ${found.length === 1 ? 'it' : 'them'}. Times are seconds of the shot.`,
    ...found.map(lineOf),
    ...(hidden ? [`${hidden} more in a part that does not fit on the screen.`] : []),
    ...cutNote(recording),
    `Look with render_preview, shot "${shot.name}" and times [${times.join(', ')}]. To drop or correct one, call auto_motion with the areas you want, each with its at and hold. A smaller w brings the camera closer.`,
  ].join('\n')
}

/** Why there is nothing to show, and what to do instead. */
export function nothingNote(recording: Recording, hidden: number): string {
  const { shot, device, asset } = recording
  const other = `Look at it with render_preview, shot "${shot.name}" and a few times, and pass areas with at. Or use add_move push-in, which suits any screen.`
  if (hidden) {
    const whole = device.screen.fit === 'contain'
    return `Something happens in "${asset.name}", but in a part that ${whole ? 'is cropped away' : 'does not fit on the screen'}, so nothing was changed. Use set_screen with ${whole ? 'another crop' : 'fit "contain"'}, then find again. ${other}`
  }
  return `No moments found in "${asset.name}", so nothing was changed. In the ${show(shot.duration)} s of the shot nothing larger than a pointer changes, apart from whole pages, and none of those stays long enough to go close to. ${[...cutNote(recording), other].join(' ')}`
}

/** The moments the host found, or why it cannot say. */
export function momentsOf(project: Project, { shot, asset }: Recording, findings: Findings | undefined) {
  if (!findings) throw new CommandError('Looking through a recording needs the open editor.')
  // It takes seconds, and the person works in the same project.
  if (findings.shot !== project.shots.find((s) => s.id === shot.id))
    throw new CommandError(`"${shot.name}" was changed while its recording was looked through, so nothing was done. Call auto_motion again.`)
  if (!findings.found)
    throw new CommandError(
      `This browser cannot look through "${asset.name}". Look at it with render_preview, shot "${shot.name}" and a few times, then pass areas with at.`,
    )
  return { found: findings.found, hidden: findings.hidden }
}
