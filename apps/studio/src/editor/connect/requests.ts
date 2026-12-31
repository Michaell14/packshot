import {
  type Asset,
  BRIDGE_CHUNK,
  type BridgeRequest,
  type CommandContext,
  CommandError,
  type CommandResult,
  type EditorMessage,
  type FileInfo,
  type Findings,
  type ServerMessage,
  commandByName,
  formatNote,
  packChunk,
  runCommand,
  settledAt,
  songIn,
  songNamed,
  targetRecording,
  targetShot,
  unpackChunk,
} from '@packshot/core'
import type { Engine } from '@/engine'
import { unlessAborted } from '@/engine/export/pacing'
import { openStored, startWith } from '@/lib/autosave'
import { isInstalled } from '@/lib/installed-fonts'
import { downloadMedia, importFile } from '@/lib/media'
import { PlainError, whileBusy } from '@/lib/notices'
import { loadOwnFonts } from '@/lib/own-fonts'
import { loadOwnTemplates } from '@/lib/own-templates'
import { whenEngine } from '@/store/engine'
import { moves, useEditor } from '@/store/store'
import { formatWait } from '../export/settings'
import { describeStep } from '../describe'
import { planForCanvas } from '../formats'
import { initPersistence, listProjects } from '../project-actions'
import { lookThrough } from '../overlays/look-through'
import { songFile } from '../songs/files'
import { SONGS } from '../songs/scores'
import { keepTemplate } from '../templates/keep'
import { startPulse } from './pulse'
import { type ImageInput, type VideoInput, renderImage, renderPreview, renderVideo } from './render'
import { logAction } from './session'

type Answer = Omit<Extract<EditorMessage, { type: 'result' }>, 'type' | 'id' | 'file'> & { file?: File }

interface Upload {
  info: FileInfo
  parts: Uint8Array<ArrayBuffer>[]
  received: number
  finish(file: File): void
  fail(error: Error): void
}

/** Bytes the socket may hold before a transfer waits for it to drain. */
const HIGH_WATER = 8 * BRIDGE_CHUNK

/** Milliseconds between signs of life. The server gives up on a request it hears nothing about. */
const HEARTBEAT = 15_000

/** Milliseconds between looks at whether the person's own export is done. */
const PEEK = 250

/** How a request goes: 0 to 1, and in a word or two what is happening. `measured` once the share says something. */
type Report = (value: number, label?: string, measured?: boolean) => void

const STOPPED = 'The person stopped this in the editor. Ask before you try again.'

/** Does what the AI tool asks, one request after another, and answers each one. */
export class Requests {
  private uploads = new Map<number, Upload>()
  private running = new Map<number, AbortController>()
  /** Says how each request goes that is under way. */
  private beats = new Map<number, () => void>()
  /** Runs from the first request until the connection is gone. */
  private pulse?: () => void
  /** Starts once the last project is back, which would otherwise replace what the first request changed. */
  private queue: Promise<void> = initPersistence().catch(() => {})

  constructor(private socket: WebSocket) {}

  receive(message: Extract<ServerMessage, { type: 'request' | 'cancel' }>) {
    if (message.type === 'cancel') {
      this.running.get(message.id)?.abort()
      return
    }
    const { id } = message
    const abort = new AbortController()
    const waits = this.running.size > 0
    this.running.set(id, abort)
    const log = logAction(titleOf(message), () => abort.abort(new Error(STOPPED)))
    const now = { value: 0, label: waits ? 'Waiting for the request before this one' : undefined } as {
      value: number
      label?: string
    }
    const beat = () => this.send({ type: 'progress', id, ...now })
    const report: Report = (value, label, measured) => {
      if (measured || label !== now.label)
        log('running', label && label[0].toUpperCase() + label.slice(1), measured ? value : undefined)
      Object.assign(now, { value, label })
      beat()
    }
    // From the moment it arrives, or a long export ahead of it would use up all of its patience.
    this.beats.set(id, beat)
    this.pulse ??= startPulse(HEARTBEAT, () => this.beats.forEach((say) => say()))
    if (waits) beat()
    const file = message.op === 'command' && message.file ? this.expect(id, message.file, abort.signal) : undefined
    // Handled in turn below. Until then a cancelled upload must not count as unhandled.
    file?.catch(() => {})
    this.queue = this.queue
      .then(() => this.run(message, file, abort.signal, report, log))
      .finally(() => {
        this.beats.delete(id)
        this.running.delete(id)
      })
  }

  receiveChunk(frame: Uint8Array) {
    const { id, bytes } = unpackChunk(frame)
    const upload = this.uploads.get(id)
    if (!upload) return
    upload.parts.push(bytes as Uint8Array<ArrayBuffer>)
    upload.received += bytes.byteLength
    if (upload.received < upload.info.size) return
    this.uploads.delete(id)
    upload.finish(new File(upload.parts, upload.info.name, { type: upload.info.mime }))
  }

  /** The connection is gone: nobody is left to answer. */
  stop() {
    for (const abort of this.running.values()) abort.abort()
    this.pulse?.()
  }

  private expect(id: number, info: FileInfo, signal: AbortSignal): Promise<File> {
    return new Promise((finish, fail) => {
      this.uploads.set(id, { info, parts: [], received: 0, finish, fail })
      signal.addEventListener('abort', () => {
        this.uploads.delete(id)
        fail(new Error('Cancelled.'))
      })
    })
  }

  private send(message: EditorMessage) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  private async sendFile(id: number, file: File, signal: AbortSignal) {
    for (let at = 0; at < file.size; at += BRIDGE_CHUNK) {
      const bytes = new Uint8Array(await file.slice(at, at + BRIDGE_CHUNK).arrayBuffer())
      while (this.socket.bufferedAmount > HIGH_WATER) await new Promise((ok) => setTimeout(ok, 8))
      signal.throwIfAborted()
      this.socket.send(packChunk(id, bytes))
    }
  }

  private async run(
    request: BridgeRequest,
    upload: Promise<File> | undefined,
    signal: AbortSignal,
    report: Report,
    log: ReturnType<typeof logAction>,
  ) {
    const { id } = request
    try {
      signal.throwIfAborted()
      log('running')
      const { file, ...answer } = await perform(request, await upload, signal, report)
      if (file) await this.sendFile(id, file, signal)
      this.send({ type: 'result', id, ...answer, file: file && { name: file.name, mime: file.type, size: file.size } })
      log('done', answer.summary)
    } catch (error) {
      const stopped = signal.aborted && signal.reason?.message === STOPPED
      const message = stopped ? STOPPED : signal.aborted ? 'Cancelled.' : (error as Error).message
      this.send({ type: 'error', id, message })
      log('failed', stopped ? 'Stopped' : message)
    }
  }
}

const TITLES = { preview: 'Look at the picture', image: 'Export image', video: 'Export video' }

const titleOf = (request: BridgeRequest) =>
  request.op === 'command' ? (commandByName(request.name)?.title ?? request.name) : TITLES[request.op]

async function perform(
  request: BridgeRequest,
  file: File | undefined,
  signal: AbortSignal,
  report: Report,
): Promise<Answer> {
  if (request.op === 'command') return command(request.name, request.input, file, signal, report)
  const engine = await freeEngine(signal, report)
  // A render takes over the engine. The film would stand still while its music plays on.
  useEditor.getState().setPlaying(false)
  // One message per percent is plenty, and it also tells the server that work goes on.
  let last = -1
  const progress = ({ done, phase, remaining }: { done: number; phase: string; remaining: number | null }) => {
    const percent = Math.floor(done * 100)
    const left = remaining === null ? '' : `, about ${formatWait(remaining)} left`
    // A look at the picture is over before a number could be read.
    if (percent !== last) report(done, phase + left, request.op !== 'preview')
    last = percent
  }
  if (request.op === 'preview') return renderPreview(engine, request.input, signal, progress)
  if (request.op === 'image') return renderImage(engine, request.input as ImageInput, signal, progress)
  return renderVideo(engine, request.input as VideoInput, signal, progress)
}

/** The engine, once whatever renders in the editor has let go of it. */
async function freeEngine(signal: AbortSignal, report: Report): Promise<Engine> {
  let engine = await unlessAborted(whenEngine(), signal)
  if (!engine.busy) return engine
  // An export of the person, or one of the small pictures the editor makes for itself.
  report(0, 'Waiting until the editor has finished rendering')
  while (engine.busy) {
    await new Promise((ok) => setTimeout(ok, PEEK))
    // The canvas may have started over in the meantime.
    engine = await unlessAborted(whenEngine(), signal)
  }
  report(0)
  return engine
}

/* -------------------------------------------------------------- commands */

/** A web address the server left for the browser to load, because it could not reach it. */
const addressOf = (name: string, { source }: Record<string, unknown>) =>
  commandByName(name)?.media && typeof source === 'string' && /^https:/i.test(source) ? source : undefined

/** Stores what a command brings along. It joins the project together with what the command does. */
async function readSource(file: File | undefined, address: string | undefined): Promise<Asset | undefined> {
  if (!file && !address) return undefined
  try {
    const media = file ?? (await downloadMedia(address!))
    return await whileBusy(`Adding ${media.name}`, importFile(media, media.name))
  } catch (error) {
    if (error instanceof PlainError) throw error
    throw new Error(`The browser could not read "${file?.name ?? address}". Try PNG, JPEG, H.264 MP4 or TTF.`)
  }
}

/** Plays a song that comes with Packshot into a file, unless the project has one by that name. */
async function playSong(name: string, { source }: Record<string, unknown>): Promise<Asset | undefined> {
  const wanted = commandByName(name)?.media?.includes('audio') && typeof source === 'string' ? songNamed(source) : undefined
  if (!wanted || songIn(useEditor.getState().project.assets, wanted)) return undefined
  const song = SONGS.find((s) => s.id === wanted.id)!
  return whileBusy(`Adding ${song.name}`, songFile(song).then((file) => importFile(file, song.name)))
}

async function command(
  name: string,
  given: Record<string, unknown>,
  file: File | undefined,
  signal: AbortSignal,
  report: Report,
): Promise<Answer> {
  const asset =
    (await unlessAborted(readSource(file, addressOf(name, given)), signal)) ?? (await unlessAborted(playSong(name, given), signal))
  const input = asset ? { ...given, source: asset.id } : given
  const findings = commandByName(name)?.finds && input.find ? await lookFor(input, signal, report) : undefined
  // Where parts of its screens are does not matter for a shot in which there is nothing to visit.
  const measured = commandByName(name)?.measures && !(findings && !findings.found?.length)
  const measure = measured ? await measureShot(input, signal, report) : undefined
  const own = commandByName(name)?.own
    ? await unlessAborted(Promise.all([loadOwnTemplates(), loadOwnFonts()]), signal)
    : undefined
  const projects = name === 'set_canvas' && input.project ? await unlessAborted(listProjects(), signal) : undefined
  // Nothing below waits, so what is read here is still true when it is written, and a cancelled request stops before it.
  signal.throwIfAborted()
  const { project, shotId } = useEditor.getState()
  const known =
    asset && !project.assets.some((a) => a.id === asset.id)
      ? { ...project, assets: [...project.assets, asset] }
      : project
  const context = { shotId, measure, findings, projects, templates: own?.[0], fonts: own?.[1], installed: isInstalled }
  const result = inWords(name, () => runCommand(known, name, input, context))
  if (result.history) return { summary: travel(result.history), ids: {} }
  if (result.saveTemplate) await keepTemplate(result.saveTemplate, signal)
  if (result.opens) await goTo(result)
  if (result.project === known || (result.opens && !result.start)) return { summary: result.summary, ids: result.ids }
  const before = result.start ?? project
  const merge = `request:${++steps}`
  inWords(name, () => apply(result, merge))
  const kept = await planForCanvas(merge)
  const names = kept.map((s) => `"${s.name}"`).join(', ')
  const note = ` The camera moves in ${names} were changed by hand, so they kept the framing of the old format. Call auto_motion to plan them again.`
  const now = useEditor.getState().project
  // What nobody named goes by its headline, which follows what a command wrote.
  const called = now.name === result.project.name ? '' : ` The project goes by "${now.name}" now. set_canvas name gives it one that stays.`
  const laid = name === 'set_canvas' ? formatNote(before, now, { open: true }) : ''
  return { summary: result.summary + (kept.length ? note : '') + laid + called, ids: result.ids }
}

/** Runs what changes nothing when it fails. A fault of ours tells whoever called nothing, but that they can try another way. */
function inWords<T>(name: string, work: () => T): T {
  try {
    return work()
  } catch (error) {
    if (error instanceof CommandError) throw error
    console.error(error)
    throw new Error(`${name} failed inside Packshot, and nothing was changed. Try other values, or do it in smaller steps.`)
  }
}

/** Saves the open project and shows another one. */
async function goTo({ project, opens, start = project }: CommandResult) {
  const { id } = useEditor.getState().project
  if (opens === project.id) await startWith(start)
  else await openStored(opens!)
  if (useEditor.getState().project.id === id)
    throw new Error('The open project could not be saved or the other one not be read, so nothing changed. Ask the person to look at the editor.')
}

/** Names the undo step of each request, so that what follows from it joins it. */
let steps = 0

/** One request is one undo step, and the person sees what it touched. */
function apply({ project, ids }: CommandResult, merge: string) {
  const before = useEditor.getState()
  before.commit(() => project, { merge })
  const after = useEditor.getState()
  if (ids.shot && ids.shot !== after.shotId) after.selectShot(ids.shot)
  if (ids.device || ids.layer) after.select({ deviceId: ids.device ?? after.selection.deviceId, layerId: ids.layer ?? null })
  if (moves(project) && !moves(before.project)) after.setMode('video')
}

function travel(steps: number): string {
  const back = steps < 0
  const done: string[] = []
  while (done.length < Math.abs(steps)) {
    const state = useEditor.getState()
    if (!(back ? state.past : state.future).length) break
    if (back) state.undo()
    else state.redo()
    const { project } = useEditor.getState()
    done.push(back ? describeStep(project, state.project) : describeStep(state.project, project))
  }
  if (!done.length) return back ? 'There is nothing to undo.' : 'There is nothing to redo.'
  const count = done.length > 1 ? `${done.length} steps` : 'one step'
  return `${back ? 'Undid' : 'Redid'} ${count}: ${done.join(', ')}. Call get_project to see where that leaves things.`
}

/** Looks through the recording of a shot, which goes on in a tab that nobody sees. */
async function lookFor(input: Record<string, unknown>, signal: AbortSignal, report: Report): Promise<Findings> {
  const { project, shotId } = useEditor.getState()
  const recording = targetRecording(project, input, { shotId })
  let last = -1
  const progress = (share: number) => {
    const percent = Math.floor(share * 100)
    if (percent !== last) report(share, 'Looking through the recording', true)
    last = percent
  }
  progress(0)
  // One that cannot be read is no different from one that this browser has no decoder for.
  const looked = lookThrough(recording, signal, progress).catch(() => ({ shot: recording.shot, found: null, hidden: 0 }))
  return unlessAborted(looked, signal)
}

/** Loads a shot with its devices at rest, then answers where parts of its screens are. */
async function measureShot(
  input: Record<string, unknown>,
  signal: AbortSignal,
  report: Report,
): Promise<CommandContext['measure']> {
  const engine = await freeEngine(signal, report)
  const { project, shotId } = useEditor.getState()
  const shot = targetShot(project, input, { shotId })
  const region = await unlessAborted(engine.survey(shot, settledAt(shot)), signal)
  // An export that began while the shot loaded owns the engine now.
  if (engine.busy) return measureShot(input, signal, report)
  return (_, { deviceId, x, y, w, h }) => {
    const part = region(deviceId, x, y, w, h)
    return part && { ...part, screen: region(deviceId, 0, 0, 1, 1) ?? undefined }
  }
}
