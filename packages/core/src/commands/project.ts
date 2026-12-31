import { z } from 'zod'
import { usedAssets } from '../assets'
import { fitSamples } from '../bundled'
import { deviceInfo } from '../catalog'
import { createProject, createShot } from '../create'
import { SHORTEST, changeTransition, cloneShot, setLength, shareTransition, splitIn, trimStart } from '../edits'
import { type EndCardWords, cardLeaves, withEndCard, withShots } from '../end-card'
import { layoutSource, recompose, sameShape, shapeOf, withCrop } from '../formats'
import { LOOK_PARTS, SHARED_LOOK } from '../look'
import { changeSong, withSong } from '../media'
import { createId } from '../ids'
import { copyName } from '../names'
import { cutsOnBeat, everyCut, onBeatWords } from '../on-beat'
import { SONG_PRESETS, songIn, songNamed, songOf } from '../presets/songs'
import { reseated } from '../seat'
import { isAlike } from '../swap'
import { type Asset, type DeviceInstance, type FocusArea, LONGEST, type Project, type Shot, Soundtrack, type TextLayer, Transition } from '../schema'
import { TEMPLATES, applyTemplate, ownWork, sampleTexts } from '../templates'
import { musicFades, musicRunsOn, returning, totalDuration } from '../timeline'
import { cardNote, describeProject, filmNote, freshNote } from './describe'
import { findAsset, findModel, findShot, replaceShot } from './find'
import { counted, joined, pickPreset, suggest } from './help'
import { describeChange, leaves, mergePatch, patchShape, patchShot, show } from './patch'
import { NO_CROP } from './placement'
import { takeLook } from './take-look'
import { type CommandContext, CommandError, type CommandResult, defineCommand } from './types'

export const shotRef = z
  .string()
  .optional()
  .describe('Shot id, name or number from 1. Defaults to the one open in the editor.')

const FORMATS: Record<string, [number, number]> = {
  '16:9': [1920, 1080],
  '16:10': [1920, 1200],
  '3:2': [1920, 1280],
  '4:3': [1600, 1200],
  '1:1': [1440, 1440],
  '4:5': [1440, 1800],
  '9:16': [1080, 1920],
  'app-store-iphone': [1320, 2868],
  'app-store-ipad': [2064, 2752],
  'open-graph': [1200, 630],
  'x-header': [1500, 500],
  'linkedin-cover': [1584, 396],
  'product-hunt': [1270, 760],
  'youtube-thumbnail': [1280, 720],
}

/** What a new shape of frame does to the layout. */
function layoutNote({ canvas, shots }: Project, before: Project['canvas']): string {
  const to = shapeOf(canvas)
  if (sameShape(shapeOf(before), to)) return ''
  const back = shots.filter((s) => s.compositions.some((c) => sameShape(c.aspect, to))).length
  if (back === shots.length) return 'Every shot is laid out the way it was left in this format.'
  const rest = back ? `${back} of ${shots.length} shots came back the way they were left in this format, the others were` : 'Text, images and the camera were'
  return `${rest} laid out for the new shape. Look at a preview, and move what you want elsewhere.`
}

/** Another project of the person, by name or id. */
function goTo(open: Project, ref: string, projects: CommandContext['projects'] = []): CommandResult {
  const others = projects.filter((p) => p.id !== open.id)
  const same = (name: string) => name.trim().toLowerCase() === ref.trim().toLowerCase()
  const hit = others.find((p) => p.id === ref) ?? others.find((p) => same(p.name))
  if (hit)
    return {
      project: open,
      opens: hit.id,
      summary: `Opened "${hit.name}". "${open.name}" is kept as it was. Call get_project to see what is in this one.`,
      ids: {},
    }
  if (ref === open.id || same(open.name)) return { project: open, summary: `"${open.name}" is already open.`, ids: {} }
  const names = others.map((p) => p.name)
  throw new CommandError(
    `There is no other project called "${ref}". ${names.length ? suggest(ref, names) : 'This is the only one.'} "new" starts one, and name renames the open one.`,
  )
}

function nameOfCopy(name: string, projects: CommandContext['projects'] = []): string {
  const base = `${name} copy`
  let next = base
  for (let n = 2; projects.some((p) => p.name === next); n++) next = `${base} ${n}`
  return next
}

interface CanvasInput {
  format?: string
  width?: number
  height?: number
  fps?: number
  name?: string
  markers?: number[]
  relayout?: true | 'closer' | 'whole'
}

/** Moments on frames of the film, in their order and each of them once. */
function markersAt(times: readonly number[], film: Project): number[] {
  const { fps } = film.canvas
  const total = totalDuration(film)
  const late = times.find((t) => t > total + 1e-6)
  if (late !== undefined)
    throw new CommandError(`The film lasts ${show(total)} s, so there is no marker at ${show(late)} s. Markers count from the start of the film.`)
  return [...new Set(times.map((t) => Math.round(t * fps) / fps))].sort((a, b) => a - b)
}

function markerNote(before: readonly number[], after: readonly number[]): string {
  if (after.length === before.length && after.every((t, i) => t === before[i])) return ''
  if (after.length) return `Markers at ${joined(after.map((t) => `${show(t)} s`))}.`
  return before.length === 1 ? 'Removed the marker.' : `Removed all ${before.length} markers.`
}

function setCanvas(project: Project, { format, name, markers, relayout, ...size }: CanvasInput) {
  const [width, height] = format ? FORMATS[format] : []
  const canvas = mergePatch(mergePatch(project.canvas, { width, height }), size)
  const shape = shapeOf(canvas)
  const cleared = relayout ? recompose(project, shape) : project
  const framed = relayout && relayout !== true ? withCrop(cleared, relayout, project.shots.map((s) => s.id), shape) : cleared
  const crops = framed.shots.filter((s, i) => s !== cleared.shots[i]).length
  const laid = { ...framed, canvas, name: name ?? project.name }
  const next = markers ? { ...laid, markers: markersAt(markers, laid) } : laid
  const marked = markerNote(project.markers, next.markers)
  const again = !!relayout && (!!layoutSource(project) || !!crops) && sameShape(shapeOf(project.canvas), shape)
  const changes = describeChange(project, next, ['name', 'canvas.width', 'canvas.height', 'canvas.fps'])
  const notes = [
    changes && layoutNote(next, project.canvas),
    again && 'Every shot was laid out for this format again.',
    relayout && relayout !== true && !crops && NO_CROP,
    marked,
    relayout === true && !changes && !again && 'Nothing was placed by hand in this format, so there is nothing to lay out again.',
  ].filter(Boolean)
  const isChanged = changes || again || marked
  return { project: isChanged ? next : project, changes: changes && `Canvas: ${changes.replaceAll('canvas.', '')}.`, notes }
}

/** How music and film go together, for somebody who hears neither. */
function lengthNote(project: Project, { duration }: Asset, track: Soundtrack): string {
  const music = duration - track.trim
  if (!(music > 0)) return ''
  const film = totalDuration(project)
  const short = music < film - 0.05
  const { fadeOut } = musicFades(project)
  const last =
    project.loop && fadeOut < 0.05 ? 'runs on from the end of the film into its beginning' : `fades out over ${show(fadeOut)} s where the film ends`
  const end = !short ? last : track.loop ? `starts over until then, and ${last}` : 'ends before the film does'
  return ` It has ${show(Number(music.toFixed(1)))} s for a film of ${show(film)} s, and ${end}.`
}

/** A file of the project. The host plays a song that comes with Packshot into one before it gets here. */
function findMusic(project: Project, source: string): Asset {
  const song = songNamed(source)
  return (song && songIn(project.assets, song)) ?? findAsset(project, source, ['audio'])
}

/** Says how long a bar lasts too, which is what shots and moves are timed by. */
const beatNote = ({ beat }: Soundtrack): string =>
  beat ? ` ${show(beat.tempo)} beats per minute, and a bar of ${beat.bar} lasts ${show((60 / beat.tempo) * beat.bar)} s.` : ''

const insertAfter = (project: Project, after: Shot, shot: Shot): Project =>
  withShots(project, project.shots.toSpliced(project.shots.indexOf(after) + 1, 0, shot))

/** What was on the screen of a device, as it suits the other hardware that a new shot has in its place. */
function shownOn(project: Project, { id, devices: [device] }: Shot, from: DeviceInstance): Project {
  if (isAlike(from, device)) return project
  const old = { ...from, id: device.id }
  const before = { ...project, shots: project.shots.map((s) => (s.id === id ? { ...s, devices: [old] } : s)) }
  return reseated(fitSamples(project, device.id, before), before, device.id)
}

const nameOf = ({ shots }: Project, id: string) => shots.find((s) => s.id === id)?.name

/** Shots nobody named are called by their place. Whoever refers to them by name has to know when that changed. */
function numberNote(before: Project, after: Project): string {
  const changed = before.shots.flatMap(({ id, name }) => {
    const now = nameOf(after, id)
    return now === undefined || now === name ? [] : [`"${name}" is now "${now}"`]
  })
  return changed.length ? ` ${joined(changed)}.` : ''
}

/** Names focus areas that a shot has no more time for, by the second they were at. */
function areasNote(areas: readonly FocusArea[], where: string): string {
  if (!areas.length) return ''
  const several = areas.length > 1
  return ` The focus area${several ? 's' : ''} at ${joined(areas.map((a) => `${show(a.at)} s`))} ${several ? 'are' : 'is'} ${where}.`
}

const areasLost = (before: Shot, after: Shot) => before.motion.areas.filter((a) => !after.motion.areas.some((b) => b.id === a.id))

/** What comes after the last shot. Whoever says nothing about the way gets the one there is, or a crossfade. */
function setEnd(project: Project, atEnd: 'stop' | 'loop', patch: Partial<Transition>): CommandResult {
  if (atEnd === 'stop') {
    const unused = Object.keys(patch)
    const left = unused.length ? ` Left out ${joined(unused)}, which only a film that loops has a use for.` : ''
    if (!project.loop) return { project, summary: `The film stops at its end already.${left}`, ids: {} }
    return { project: cardLeaves(project, { ...project, loop: null }), summary: `The film stops at its end now.${left}`, ids: {} }
  }
  const loop = Transition.parse({ ...(project.loop ?? { type: 'fade' }), ...patch })
  const already = JSON.stringify(loop) === JSON.stringify(project.loop)
  const next = already ? project : cardLeaves(project, { ...project, loop })
  const lead = returning(next)
  const way = lead ? `its last ${show(lead)} s turn into its first picture (${loop.type})` : 'its last picture is followed by its first with a cut'
  const music = !next.soundtrack ? '' : musicRunsOn(next) ? ' The music runs on into the beginning.' : ' The music does not end on a bar there, so it fades and starts over.'
  return { project: next, summary: `The film loops${already ? ' already' : ''}: ${way}. It still lasts ${show(totalDuration(next))} s.${music}`, ids: {} }
}

/** The transition of one shot at every cut. `changed` is the project once that shot has it. */
function forAllCuts(project: Project, changed: Project, { id }: Shot): CommandResult {
  const cuts = project.shots.length - 1
  if (!cuts) throw new CommandError('There is one shot, so there are no cuts. Use add_shot first.')
  const next = shareTransition(changed, id)
  const { type, duration } = next.shots.find((s) => s.id === id)!.transition
  const what = `${everyCut(cuts, 'has', 'have')} the same transition now: ${type}${type === 'cut' ? '' : `, ${show(duration)} s`}.`
  return { project: next, summary: what + filmNote(project, next), ids: { shot: id } }
}

function addEndCard(project: Project, words: EndCardWords, duration?: number) {
  if (!project.shots.length) throw new CommandError('There is no shot yet that the end card could look like.')
  const carded = withEndCard(project, words)
  const shots = duration === undefined ? carded.shots : carded.shots.with(-1, setLength(carded.shots.at(-1)!, duration))
  const next = cardLeaves(carded, { ...carded, shots })
  const card = next.shots.at(-1)!
  const texts = (card.layers as TextLayer[]).toReversed()
  const samples = sampleTexts([card], TEMPLATES).map(({ layer }) => layer.id)
  const missing = samples.length ? ` Nothing says what belongs into ${samples.join(' and ')} yet. Write it with update_layer.` : ''
  const { type } = shots.at(-2)!.transition
  return {
    project: next,
    summary: `Added an end card, ${show(card.duration)} s${type === 'cut' ? '' : `, after a ${type}`}: ${joined(texts.map((l) => `${quoted(l.text)} (${l.id})`))}.${missing}${filmNote(project, next)}`,
    ids: { shot: card.id, device: card.devices[0]?.id, layer: texts[0].id },
  }
}

export const projectCommands = [
  defineCommand({
    name: 'set_canvas',
    title: 'Set canvas',
    description:
      'Set the format, frame rate, name or timeline markers of the project, or start a new one, which keeps the one that is open. Everything is laid out for a new format by itself. What you then place by hand, the camera included, stays in that format.',
    input: z.strictObject({
      format: z
        .enum(Object.keys(FORMATS) as [string, ...string[]])
        .optional()
        .describe('Common output. 16:9 for video, 4:5 or 1:1 for social posts, 9:16 for stories, where the app lays its own controls over the top 14 and the bottom 20 percent: keep words out of there.'),
      width: z.number().int().min(16).max(16384).optional().describe('Pixels. Overrides the format.'),
      height: z.number().int().min(16).max(16384).optional().describe('Pixels. Overrides the format.'),
      fps: z.number().min(1).max(120).optional().describe('Frames per second for video.'),
      name: z.string().min(1).max(120).optional().describe('Project name, also used for export file names.'),
      project: z
        .string()
        .optional()
        .describe(
          'Leaves the open project as it is, kept in their browser, and goes to another: "new" starts an empty one, "copy" goes on with a copy, a name opens one they have.',
        ),
      markers: z
        .array(z.number().min(0))
        .max(200)
        .optional()
        .describe('All markers of the timeline, in seconds from the start of the film. The person sees them as pegs, and shots and keys snap to them. Replaces the ones there are, which get_project lists, and [] takes them away.'),
      relayout: z
        .union([z.literal(true), z.enum(['closer', 'whole'])])
        .optional()
        .describe('Gives up what was placed by hand in this format and lays it out again, starting from the format worked in before or one that is much closer in shape. In tall formats "closer" brings a laptop, display or lying tablet so close that the far side of its page leaves the picture, and "whole" shows all of it. The format remembers that. Otherwise the content of the page decides.'),
    }),
    apply(open, { project: which, ...input }, context) {
      if (which === undefined) {
        const { project, changes, notes } = setCanvas(open, input)
        return { project, summary: [changes, ...notes].filter(Boolean).join(' ') || 'The canvas already looks like that.', ids: {} }
      }
      if (which !== 'new' && which !== 'copy') {
        if (Object.keys(input).length) throw new CommandError(`Open "${which}" first, then change it with a second call.`)
        return goTo(open, which, context.projects)
      }
      const start: Project =
        which === 'new'
          ? createProject()
          : { ...open, id: createId('prj'), name: nameOfCopy(open.name, context.projects) }
      const { project, notes } = setCanvas(start, input)
      const { canvas, shots } = project
      const reshaped = shots !== start.shots || !sameShape(shapeOf(start.canvas), shapeOf(canvas))
      // One that nobody has changed yet is not kept, so there is no way back to it and nothing to go back for.
      const kept = context.projects?.some((p) => p.id === open.id) ?? true
      const inside = which === 'new' ? `one shot: ${deviceInfo(shots[0].devices[0].model).name} with an empty screen` : 'everything in it'
      return {
        project,
        opens: project.id,
        ...(reshaped && { start: { ...start, name: project.name } }),
        summary: [
          `Started "${project.name}", ${canvas.width} x ${canvas.height}, with ${inside}.`,
          ...notes,
          ...(kept ? [`"${open.name}" is kept as it was, and project "${open.id}" goes back to it.`] : []),
        ].join(' '),
        ids: { shot: shots[0].id, device: shots[0].devices[0]?.id },
      }
    },
  }),

  defineCommand({
    name: 'add_shot',
    title: 'Add shot',
    description:
      'Add a shot after another one. It keeps the device, screen, backdrop, light and set of that shot, with a fresh camera and no layers or animation, so a sequence stays consistent.',
    input: z.strictObject({
      after: shotRef.describe('Shot to follow, by id, name or number. Defaults to the last one.'),
      name: z.string().optional().describe('Short label, for example "Macro".'),
      duration: z.number().min(0.1).max(LONGEST).optional().describe('Seconds. 2 to 5 suits most shots, 4 by default. One that plays a recording needs its length.'),
      model: z.string().optional().describe('Use a different device, for example "macbook pro 14".'),
      blank: z.boolean().optional().describe('Start from studio defaults instead of the previous shot.'),
      endCard: z
        .strictObject({
          name: z.string().min(1).optional().describe('The large words, usually the name of the product. Defaults to the project name.'),
          line: z.string().min(1).optional().describe('One short line below it. Defaults to the first headline of the film.'),
        })
        .optional()
        .describe(
          'Ends the film with a card instead: the name and one line over the device, which rises from the foot of the picture, in the look of the last shot and the typeface of the last headline, so write that first. {} is enough. 3 s long unless duration says otherwise.',
        ),
    }),
    apply(project, { after, name = `Shot ${project.shots.length + 1}`, duration, model, blank, endCard }) {
      if (endCard) {
        if (after ?? model ?? blank) throw new CommandError('An end card comes last and looks like the shot before it. Leave out after, model and blank.')
        return addEndCard(project, endCard, duration)
      }
      const previous = project.shots.length ? findShot(project, after, project.shots.at(-1)?.id) : undefined
      const base = blank ? undefined : previous
      const from = base?.devices[0]
      const devices = [
        {
          ...(from && { model: from.model, finish: from.finish, look: from.look, clayColor: from.clayColor }),
          ...(from && { orientation: from.orientation, pose: from.pose, screen: from.screen, screen2: from.screen2 }),
          ...(model && { model: findModel(model).id, finish: '' }),
        },
      ]
      const look = base && {
        background: base.background,
        lighting: base.lighting,
        set: base.set,
        effects: base.effects,
      }
      const shot = createShot({ name, duration, ...look, devices: devices as never })
      const added = previous ? insertAfter(project, previous, shot) : { ...project, shots: [shot] }
      const next = from ? shownOn(added, shot, from) : added
      return {
        project: next,
        summary: `Added shot "${nameOf(next, shot.id)}", ${show(shot.duration)} s${base ? `, with the look of "${base.name}"` : ''}.${freshNote(next, project)}${filmNote(project, next)}${numberNote(project, next)}`,
        ids: { shot: shot.id, device: shot.devices[0].id },
      }
    },
  }),

  defineCommand({
    name: 'duplicate_shot',
    title: 'Duplicate shot',
    description:
      'Copy a shot with everything in it and place it right after the original. With names it makes several at once, for versions to choose from or a series.',
    input: z.strictObject({
      shot: shotRef,
      name: z.string().optional().describe('Name of the copy.'),
      names: z.array(z.string().min(1)).min(1).max(20).optional().describe('One copy for each name, in this order.'),
    }),
    apply(project, { shot: ref, name, names = name === undefined ? [] : [name] }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      const wanted = names.length ? names : [copyName(shot.name, project.shots)]
      const copies = wanted.map((called) => ({ ...cloneShot(shot), name: called }))
      // Backwards, for each goes right behind the original.
      const next = copies.toReversed().reduce((p, copy) => insertAfter(p, shot, copy), project)
      const made = copies.map(({ id }) => `"${nameOf(next, id)}"${copies.length > 1 ? ` (${id})` : ''}`)
      return {
        project: next,
        summary: `Duplicated "${shot.name}" as ${joined(made)}.${filmNote(project, next)}${numberNote(project, next)}`,
        ids: { shot: copies[0].id, device: copies[0].devices[0]?.id },
      }
    },
  }),

  defineCommand({
    name: 'delete_shot',
    title: 'Delete shot',
    description: 'Delete a shot. Name it explicitly. The last remaining shot cannot be deleted.',
    destructive: true,
    input: z.strictObject({ shot: z.string().describe('Shot id, name or number.') }),
    apply(project, { shot: ref }) {
      const shot = findShot(project, ref, undefined)
      if (project.shots.length === 1)
        throw new CommandError('This is the only shot. Change it with the other tools, or use add_shot first.')
      const next = withShots(project, project.shots.filter((s) => s !== shot))
      return {
        project: next,
        summary: `Deleted shot "${shot.name}".${filmNote(project, next)}${cardNote(project, next)}${numberNote(project, next)}`,
        ids: {},
      }
    },
  }),

  defineCommand({
    name: 'reorder_shots',
    title: 'Reorder shots',
    description: 'Set the order of the shots. Shots you leave out keep their order after the ones you list.',
    input: z.strictObject({
      order: z.array(z.string()).min(1).describe('Shot ids, names or current numbers, first to last.'),
    }),
    apply(project, { order }) {
      const listed = [...new Set(order.map((ref) => findShot(project, ref, undefined)))]
      const shots = [...listed, ...project.shots.filter((s) => !listed.includes(s))]
      const same = shots.every((s, i) => s === project.shots[i])
      const next = same ? project : withShots(project, shots)
      return {
        project: next,
        summary: `Shots now run: ${next.shots.map((s) => `"${s.name}"`).join(', ')}.${cardNote(project, next)}${numberNote(project, next)}`,
        ids: {},
      }
    },
  }),

  defineCommand({
    name: 'update_shot',
    title: 'Update shot',
    description:
      'Rename a shot, change how long it lasts, cut off its beginning, or split it in two, for example to show another part of a recording up close. Both parts keep everything, and a recording and the motion run on across the cut.',
    input: z.strictObject({
      shot: shotRef,
      name: z.string().min(1).optional().describe('New label.'),
      duration: z.number().min(0.1).max(LONGEST).optional().describe('Seconds.'),
      cutStart: z
        .number()
        .positive()
        .optional()
        .describe('Seconds to cut off its beginning. What happens after that stays as it is, recordings included. duration counts from the new start.'),
      splitAt: z
        .number()
        .optional()
        .describe('Seconds into the shot where it is cut in two. The second part becomes a shot of its own right after it.'),
    }),
    apply(project, { shot: ref, splitAt, cutStart = 0, ...patch }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      if (cutStart > shot.duration - SHORTEST)
        throw new CommandError(`"${shot.name}" lasts ${show(shot.duration)} s, so at most ${show(shot.duration - SHORTEST)} s can go.`)
      const cut = cutStart ? trimStart(shot, cutStart) : shot
      const next = mergePatch(setLength(cut, patch.duration ?? cut.duration), patch)
      const grown = JSON.stringify(next.tracks) !== JSON.stringify(cut.tracks) ? ' What moved until its end still does.' : ''
      const last = Math.max(0, ...Object.values(next.tracks).flatMap((keys) => keys.map((k) => k.t)))
      const late = last > next.duration ? ` Its last keyframe sits at ${show(last)} s, after the end.` : ''
      const past = next.motion.areas.filter((a) => a.at !== null && a.at >= next.duration && a.at < cut.duration)
      const areas = areasNote(areasLost(shot, cut), 'gone with it') + areasNote(past, 'after the end now')
      const fields = describeChange(shot, next, leaves({ ...patch, ...(cutStart && { duration: 1 }) }))
      const changes = [cutStart && `the first ${show(cutStart)} s cut off`, fields].filter(Boolean).join(', ')
      const changed = cardLeaves(project, replaceShot(project, next))
      if (splitAt !== undefined) {
        if (splitAt < SHORTEST || splitAt > next.duration - SHORTEST)
          throw new CommandError(
            `splitAt has to leave ${SHORTEST} s on both sides. Shot "${next.name}" lasts ${show(next.duration)} s, and splitAt counts from its own start.`,
          )
        const at = changed.shots.findIndex((s) => s.id === next.id)
        const split = { ...changed, shots: splitIn(changed.shots, changed.shots[at], splitAt) }
        const second = split.shots[at + 1]
        const parted = `Split "${next.name}" at ${show(splitAt)} s. "${second.name}" goes on from there for ${show(second.duration)} s.`
        return {
          project: split,
          summary: (changes ? `Shot "${shot.name}": ${changes}.${grown}${areas} ` : '') + parted + numberNote(changed, split),
          ids: { shot: second.id },
        }
      }
      return {
        project: changed,
        summary: (changes ? `Shot "${shot.name}": ${changes}.` : `Shot "${shot.name}" already looks like that.`) + grown + areas + filmNote(project, changed) + late,
        ids: { shot: shot.id },
      }
    },
  }),

  defineCommand({
    name: 'set_transition',
    title: 'Set transition',
    description:
      'Choose how a shot hands over to the next one, with allCuts how every shot does, or with atEnd what the film does at its end. A plain cut is usually right; use fade or dip sparingly.',
    input: z.strictObject({
      shot: shotRef,
      ...patchShape(Transition, {
        type: 'cut, fade (cross dissolve), dip (through a colour), blur, slide or zoom.',
        duration: 'Seconds both shots overlap.',
        color: 'Colour a dip passes through, as #rrggbb.',
      }),
      allCuts: z.boolean().optional().describe('Give every cut of the film the transition of this shot, with the changes passed here.'),
      atEnd: z
        .enum(['stop', 'loop'])
        .optional()
        .describe('loop lets the end of the film turn into its beginning without a seam, for a film or GIF that plays over and over, with the type, duration and color passed here (a fade of 0.6 s unless told otherwise). stop ends it there. It belongs to the film and not to a shot.'),
    }),
    apply(project, { shot: ref, allCuts, atEnd, ...patch }, { shotId }) {
      if (atEnd) {
        if (ref !== undefined || allCuts) throw new CommandError('atEnd is about the end of the film. Set the transition of a shot in another call.')
        return setEnd(project, atEnd, patch as Partial<Transition>)
      }
      const shot = findShot(project, ref, shotId)
      const { changes } = patchShot(shot, 'transition', patch)
      const changed = changes ? changeTransition(project, shot.id, patch as Partial<Transition>) : project
      if (allCuts) return forAllCuts(project, changed, shot)
      const next = changed
      const last = project.shots.at(-1) === shot ? ' It is the last shot, so this shows once another one follows. atEnd "loop" is for the end of the film.' : ''
      const length = next.shots.find((s) => s.id === shot.id)!.duration
      const [was, now] = [totalDuration(project), totalDuration(next)]
      const film =
        Math.abs(now - was) > 0.001
          ? ` The film now lasts ${show(now)} s instead of ${show(was)} s.`
          : length !== shot.duration
            ? ` "${shot.name}" now lasts ${show(length)} s, so the film keeps its length of ${show(now)} s.`
            : ''
      return {
        project: next,
        summary: (changes ? `Transition after "${shot.name}": ${changes}.` : 'The transition already looks like that.') + film + last,
        ids: { shot: shot.id },
      }
    },
  }),

  defineCommand({
    name: 'set_soundtrack',
    title: 'Set soundtrack',
    description:
      'Put music under the whole film, change it, or remove it. The songs that come with Packshot know their beat, and cutsOnBeat moves the cuts onto it. Do that before you animate the shots.',
    media: ['audio'],
    input: z.strictObject({
      source: z
        .string()
        .optional()
        .describe(
          `A song that comes with Packshot, by name: ${joined(SONG_PRESETS.map((s) => s.name))}. list_presets with kind "songs" describes them. Or an audio file path, https URL, data URL, or the id of an audio asset.`,
        ),
      ...patchShape(
        Soundtrack,
        {
          volume: '1 is the original level.',
          trim: 'Seconds to skip at the start of the music.',
          fadeIn: 'Seconds.',
          fadeOut: 'Seconds. null, as with new music, ends it the way the film does: a quarter of the film and at most 3 s, or right on into the beginning of a film that loops.',
          loop: 'Repeat when the video is longer than the music.',
          beat: 'Where the beats are, which the timeline marks and things snap to: tempo in beats per minute, at is a second of the file where a bar begins, bar is beats in a bar.',
        },
        ['assetId'],
      ),
      cutsOnBeat: z
        .boolean()
        .optional()
        .describe('Move every cut to the beat or bar nearest to it. The film keeps its length, no shot gets too short to be seen, and what moves in the shots is fitted. Needs beat, now or from before.'),
      remove: z.boolean().optional().describe('Take the soundtrack out.'),
    }),
    apply(project, { source, remove, cutsOnBeat: onBeat, ...patch }) {
      if (remove && !project.soundtrack) return { project, summary: 'There is no soundtrack.', ids: {} }
      if (remove) return { project: { ...project, soundtrack: null }, summary: 'Removed the soundtrack.', ids: {} }
      const asset = source === undefined ? undefined : findMusic(project, source)
      const assetId = asset?.id ?? project.soundtrack?.assetId
      if (!assetId) throw new CommandError('There is no soundtrack yet. Pass source with an audio file or URL.')
      const file = project.assets.find((a) => a.id === assetId)
      const song = file && songOf(file)
      const played = changeSong(project.soundtrack, assetId)
      // Whoever turned the marks of the beat off may still want the cuts on it.
      const known = song && !played.beat && (asset || onBeat) ? withSong(project.soundtrack, assetId, song) : played
      const soundtrack = Soundtrack.parse({ ...known, ...patch })
      const scored = { ...project, soundtrack }
      const placed = onBeat ? cutsOnBeat(scored) : null
      if (onBeat && !placed)
        throw new CommandError(
          project.shots.length < 2
            ? 'There is one shot, so there are no cuts to move. Use add_shot first.'
            : 'Nobody knows the beat of this music. Pass beat with its tempo in beats per minute, and at, a second of the file where a bar begins. The songs that come with Packshot bring theirs, see list_presets with kind "songs".',
        )
      const changes = describeChange(project.soundtrack, soundtrack, leaves(patch))
      const said = asset
        ? [`Soundtrack is now "${asset.name}".${beatNote(soundtrack)}${lengthNote(scored, asset, soundtrack)}`]
        : changes || !placed
          ? [`Soundtrack: ${changes || 'no change'}.`]
          : []
      const next = placed?.project ?? scored
      const lost = next.shots.map((s, i) => areasNote(areasLost(project.shots[i], s), `gone with the beginning of "${s.name}"`))
      return {
        project: next,
        summary: [...said, ...(placed ? [onBeatWords(placed)] : [])].join(' ') + lost.join(''),
        ids: { asset: assetId },
      }
    },
  }),

  defineCommand({
    name: 'apply_template',
    title: 'Apply template',
    description:
      'Give the project a finished look in one call: device, set, light, camera and motion by a designer. The strongest start; list_presets with kind "templates" says what each is for. Pictures, recordings, logo and music the person added stay, and words where the template has a place for them. Everything else is replaced, format and animation included. For a film of a recording, or when there is work of theirs, use "look", which only takes backdrop, light, set and finish. The answer says what was replaced or left out.',
    destructive: true,
    own: true,
    input: z.strictObject({
      template: z.string().describe('Template id or name. With use "look" also the id or name of a shot, to make a series or a film of one piece.'),
      use: z
        .enum(['everything', 'look'])
        .optional()
        .describe('look keeps the pictures, words and lengths of the shots and takes only the parts named in parts. Default everything.'),
      parts: z
        .array(z.enum(LOOK_PARTS))
        .min(1)
        .optional()
        .describe(`For use "look". Defaults to ${joined([...SHARED_LOOK])}. camera brings angle, framing and focus, and ends the camera moves.`),
      shots: z.array(z.string()).min(1).optional().describe('For use "look": shots that get it, by id, name or number. Defaults to all.'),
      keepMedia: z
        .boolean()
        .optional()
        .describe('false shows the template with its own samples instead of what the person added. Default true.'),
    }),
    apply(project, { template: ref, use = 'everything', parts, shots, keepMedia = true }, context) {
      if (use === 'look') return takeLook(project, { from: ref, to: shots, parts }, context)
      if (parts || shots) throw new CommandError('parts and shots go with use "look". A whole template replaces every shot.')
      const template = pickPreset(ref, [...(context.templates ?? []), ...TEMPLATES], 'template', 'templates')
      const next = applyTemplate(template, keepMedia ? project : undefined, { samples: TEMPLATES })
      return {
        project: { ...next, id: project.id },
        summary: `Applied template "${template.name}". ${replacedNote(project, next)}${sampleNote(next)}${describeProject(next, next.shots[0].id)}`,
        ids: { shot: next.shots[0].id },
      }
    },
  }),

  defineCommand({
    name: 'save_template',
    title: 'Save as template',
    description:
      'Keep a copy of the whole project as a template of the person, in their editor. It stands first in their gallery, and apply_template and list_presets know it. Use it when they want to make more pictures like this one.',
    input: z.strictObject({
      name: z.string().trim().min(1).max(60).optional().describe('What to call it. Defaults to the name of the project.'),
    }),
    apply(project, { name = project.name }) {
      return { project, summary: `Saved "${name}" to the person's templates.`, ids: {}, saveTemplate: name }
    },
  }),
]

const quoted = (s: string) => `"${s.length > 48 ? `${s.slice(0, 45)}...` : s}"`

/** Words of the template that nobody should publish as their own. */
function sampleNote(project: Project): string {
  const samples = sampleTexts(project.shots, TEMPLATES).map(({ layer }) => `${quoted(layer.text)} (${layer.id})`)
  return samples.length ? `Still sample text, to be written with update_layer: ${joined(samples)}. ` : ''
}

/** What a whole template did to what was there, as far as somebody might miss it. */
function replacedNote(before: Project, after: Project): string {
  const own = (p: Project, kind: (a: Asset) => boolean) => usedAssets(p).filter((a) => !a.src && kind(a))
  const visual = (a: Asset) => a.kind === 'image' || a.kind === 'video'
  const kept = own(after, visual)
  const missing = own(before, visual).filter((a) => !kept.some((k) => k.id === a.id))
  const { words, moves } = ownWork(before, TEMPLATES)
  const said = new Set(after.shots.flatMap((s) => s.layers.flatMap((l) => (l.type === 'text' ? [l.text] : []))))
  const [saved, lost] = [words.filter((w) => said.has(w)), words.filter((w) => !said.has(w))]
  const music = after.soundtrack && after.soundtrack.assetId === before.soundtrack?.assetId
  const gone = [
    ...lost.map((w) => `the text ${quoted(w)}`),
    ...(moves ? ['the animation'] : []),
    ...missing.map((a) => `the picture ${quoted(a.name)}`),
  ]
  const [had, has] = [before, after].map(({ canvas: { width, height } }) => `${width} x ${height}`)
  const { width, height } = before.canvas
  const format = Object.keys(FORMATS).find((f) => FORMATS[f][0] === width && FORMATS[f][1] === height)
  const notes = [
    had !== has &&
      `The format came with it: ${has}, and was ${had}. set_canvas ${format ? `format "${format}"` : `width ${width}, height ${height}`} goes back to that and lays this out for it.`,
    kept.length > 0 && `${counted(kept.length, 'picture')} of theirs in ${counted(after.shots.length, 'shot')}.`,
    saved.length > 0 && `Their words stayed: ${joined(saved.map(quoted))}.`,
    music && 'The music stayed.',
    gone.length > 0 && `Replaced: ${joined(gone)}. Undo brings it back.`,
  ].filter(Boolean)
  return notes.length ? `${notes.join(' ')} ` : ''
}
