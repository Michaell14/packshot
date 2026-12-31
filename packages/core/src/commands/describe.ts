import { deviceInfo } from '../catalog'
import { layerSpan } from '../layer-times'
import { isMotionPath, isPlanned } from '../motion'
import type { DeviceInstance, Keyframe, Layer, Project, ScreenSettings, Shot, Soundtrack, Transition } from '../schema'
import { segments, totalDuration } from '../timeline'
import { show } from './patch'

/** A project as a few readable lines, so a model can orient itself without paying for the full document. */

const n = (v: number) => show(v)

function screenLine(s: ScreenSettings, project: Project): string {
  const asset = project.assets.find((a) => a.id === s.assetId)
  if (!asset) return 'empty'
  const film = asset.kind === 'video' && [
    `from ${n(s.videoStart)} s`,
    s.videoSpeed !== 1 && `at ${n(s.videoSpeed)}x speed`,
    !s.videoLoop && 'played once',
    s.sound && asset.sound !== false && 'with sound',
  ]
  const extra = [s.zoom !== 1 && `zoom ${n(s.zoom)}`, s.scroll && `scroll ${n(s.scroll)}`, ...(film || [])].filter(Boolean)
  return [`${asset.id} "${asset.name}" ${s.fit}`, ...extra].join(' ')
}

function deviceLine(d: DeviceInstance, project: Project): string {
  const info = deviceInfo(d.model)
  const facts = [
    `finish ${d.finish}`,
    d.look !== 'real' && `look ${d.look}`,
    ...(info.pose ?? []).map((p) => `${p} ${n(d.pose[p])}`),
    `position ${show(d.position)}`,
    d.grounded && 'on the ground',
    `rotation ${show(d.rotation)}`,
    d.scale !== 1 && `scale ${n(d.scale)}`,
    !d.visible && 'hidden',
    `screen ${screenLine(d.screen, project)}`,
    d.screen2 && `cover screen ${screenLine(d.screen2, project)}`,
  ]
  return `device ${d.id}: ${info.name} (${d.model}), ${facts.filter(Boolean).join(', ')}`
}

function layerLine(l: Layer): string {
  const place = `at ${n(l.x)}, ${n(l.y)} ${l.depth}${l.visible ? '' : ', hidden'}`
  if (l.type === 'text')
    return `layer ${l.id}: text ${JSON.stringify(l.text)} ${l.font} ${l.weight}, size ${n(l.size)}, ${l.width ? `lines up to ${n(l.width)} wide, ` : ''}${l.color}, ${place}`
  if (l.type === 'glass') return `layer ${l.id}: glass ${n(l.w)} x ${n(l.h)}, ${place}`
  return `layer ${l.id}: image ${l.assetId ?? 'empty'}, size ${n(l.size)}, ${place}`
}

export function backdropLine({ background: b }: Shot): string {
  if (b.type === 'color') return `color ${b.color}`
  if (b.type === 'gradient') return `${b.gradient.kind} gradient ${b.gradient.stops.map((s) => s.color).join(' ')}`
  if (b.type === 'animated') return `animated ${b.animated.preset} ${b.animated.colors.join(' ')}`
  if (b.type === 'image') return `image ${b.image.assetId ?? 'empty'}`
  return 'transparent'
}

function effectsLine({ effects: e }: Shot): string {
  const on = (['bloom', 'halation', 'grain', 'vignette', 'chromatic'] as const).filter((k) => e[k].enabled)
  const graded = (['exposure', 'contrast', 'saturation', 'temperature', 'tint'] as const).filter((k) => e[k] !== 0)
  return [`tone ${e.tone}`, ...graded.map((k) => `${k} ${n(e[k])}`), ...on].join(', ')
}

/** "1.5s 20 out". The curve goes to the next key, and smooth is what everybody gets. */
const keyText = ({ t, v, ease }: Keyframe, i: number, keys: readonly Keyframe[]) => {
  const curve = ease === 'smooth' || i === keys.length - 1 ? '' : ` ${typeof ease === 'string' ? ease : `[${ease.map(n).join(' ')}]`}`
  return `${n(t)}s ${typeof v === 'number' ? n(v) : v}${curve}`
}

/** What auto_motion made in place of its dozen tracks, which say little to a reader. */
function motionLine({ motion: { style, areas } }: Shot): string {
  const list = areas.map((a) => `x ${n(a.x)}, y ${n(a.y)}, w ${n(a.w)}, h ${n(a.h)} of ${a.deviceId}${a.at === null ? '' : ` at ${n(a.at)} s`} for ${n(a.hold)} s`)
  return `auto_motion ${style} moves camera and focus, from the camera above over ${list.join(', then ')}`
}

const wayText = ({ type, duration }: Transition) => (type === 'cut' ? type : `${type} ${n(duration)} s`)

export function describeShot(project: Project, shot: Shot, current?: string): string {
  const seg = segments(project.shots).find((s) => s.shot.id === shot.id)!
  const { camera: c, focus: f, lighting: l, set, transition: tr } = shot
  const handover = seg.index < project.shots.length - 1 ? `, then ${wayText(tr)}` : ''
  const focus = f.enabled ? `${f.mode} strength ${n(f.strength)} on ${f.target}` : 'off'
  const planned = isPlanned(shot)
  const tracks = Object.entries(shot.tracks)
    .filter(([path]) => !planned || !isMotionPath(path))
    .map(([path, keys]) => `${path} (${keys.map(keyText).join(', ')})`)
  return [
    `Shot ${seg.index + 1} "${shot.name}" (${shot.id})${shot.id === current ? ', open in the editor' : ''}: ${n(seg.start)} to ${n(seg.end)} s${handover}`,
    ...shot.devices.map((d) => deviceLine(d, project)),
    `camera yaw ${n(c.yaw)}, pitch ${n(c.pitch)}, roll ${n(c.roll)}, zoom ${n(c.zoom)}, pan ${n(c.panX)} ${n(c.panY)} ${n(c.panZ)}, lens ${n(c.lens)} mm`,
    `focus ${focus}`,
    `backdrop ${backdropLine(shot)}`,
    `lighting ${l.rig}, rotation ${n(l.rotation)}, brightness ${n(l.brightness)}, key ${l.key.enabled ? `${n(l.key.intensity)} from ${n(l.key.azimuth)} at ${n(l.key.elevation)}` : 'off'}${l.gobo.pattern === 'none' ? '' : `, ${l.gobo.pattern} pattern`}${l.shadow.enabled && l.shadow.color !== '#000000' ? `, shadow ${l.shadow.color}` : ''}`,
    `set ${set.id}${set.id === 'none' ? '' : `, ${set.surface} ${set.color}`}`,
    `effects ${effectsLine(shot)}`,
    ...shot.layers.map(layerLine),
    ...(planned ? [motionLine(shot)] : []),
    ...(tracks.length ? [`animated ${tracks.join('; ')}`] : []),
  ].join('\n  ')
}

const soundtrackLine = ({ assetId, volume, trim, beat }: Soundtrack) =>
  `soundtrack ${assetId}, volume ${n(volume)}${trim ? `, from its second ${n(trim)}` : ''}${beat ? `, ${n(beat.tempo)} beats per minute, bars of ${beat.bar} from second ${n(beat.at)}` : ''}`

export function describeProject(project: Project, current?: string): string {
  const { canvas, assets, shots, soundtrack, markers, loop } = project
  return [
    `"${project.name}", ${canvas.width} x ${canvas.height} at ${canvas.fps} fps, ${shots.length} shot${shots.length === 1 ? '' : 's'}, ${n(totalDuration(project))} s${loop ? `, loops with ${wayText(loop)}` : ''}`,
    ...assets.map(
      (a) =>
        `asset ${a.id}: ${a.kind} "${a.name}"${a.width ? ` ${a.width} x ${a.height}` : ''}${a.duration ? ` ${n(a.duration)} s` : ''}`,
    ),
    ...(soundtrack ? [soundtrackLine(soundtrack)] : []),
    ...(markers.length ? [`markers at ${markers.map((t) => `${n(t)} s`).join(', ')}`] : []),
    ...shots.map((s) => describeShot(project, s, current)),
  ].join('\n')
}

/** Names the sample screen that came along with new hardware. */
export function freshNote(after: Project, before: Project): string {
  const fresh = after.assets.find((a) => !before.assets.includes(a))
  return fresh ? ` It shows the sample "${fresh.name}" now, which was drawn for a screen like this.` : ''
}

/** How long the film is, when that has changed and is more than the length of its one shot. */
export function filmNote(before: Project, after: Project): string {
  const [was, now] = [totalDuration(before), totalDuration(after)]
  return after.shots.length > 1 && Math.abs(now - was) > 0.001 ? ` The film now lasts ${n(now)} s.` : ''
}

/** Says so when words on the end card of a film that loops are gone before its end now, and were not before. */
export function cardNote(before: Project, after: Project): string {
  const card = after.shots.at(-1)!
  const was = before.shots.find((s) => s.id === card.id)
  if (!was) return ''
  const gone = card.layers.map(({ id }) => layerSpan(card, id)).find(({ leave }, i) => leave !== layerSpan(was, card.layers[i].id).leave)
  return gone ? ` The film loops, so the words on its end card fade out by ${show(gone.to)} s, before the beginning comes up through them.` : ''
}
