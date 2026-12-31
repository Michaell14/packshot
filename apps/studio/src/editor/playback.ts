import { type Project, type Soundtrack, musicFades, totalDuration } from '@packshot/core'
import { create } from 'zustand'
import { createBus, mixRecordings, musicSeam, recordings, toBuffer } from '@/engine/media/sound'
import { RATE } from '@/engine/media/sound-reader'
import { library } from '@/lib/sound'
import { storage } from '@/lib/storage'
import { getEngine } from '@/store/engine'
import { type EditorState, assetById, useEditor } from '@/store/store'
import { decoded, loadAudio } from './timeline/audio'
import { reducedMotion } from './viewport/gesture'

/**
 * Transport. Owns the clock and the sound, writes the playhead to the store.
 *
 * The clock is the sound card while there is sound and the system clock
 * otherwise. Each tick asks it what time it is, so a slow frame is skipped
 * rather than stretching the shot. Whoever moves the playhead through the
 * store, playing or not, is followed.
 */

const now = () => performance.now() / 1000

export const useTransport = create<{ loop: boolean }>()(() => ({ loop: storage.get('loop') !== '0' }))

export function toggleLoop() {
  const loop = !useTransport.getState().loop
  storage.set('loop', loop ? '1' : '0')
  useTransport.setState({ loop })
}

export function togglePlay() {
  const s = useEditor.getState()
  if (!s.playing && s.time >= totalDuration(s.project) - 0.5 / s.project.canvas.fps) s.setTime(0)
  s.setPlaying(!s.playing)
}

/** Where the stretch ends that is played on its own. */
let until: number | null = null

/**
 * Plays a stretch of the film once and stops at its end, unless somebody stops it or goes elsewhere before. For whoever
 * wants less motion the playhead only goes to where it begins. Tells whether it plays.
 */
export function playPart(from: number, to: number): boolean {
  const { setTime, setPlaying } = useEditor.getState()
  setPlaying(false)
  setTime(from)
  if (reducedMotion.matches || !(to > from)) return false
  setPlaying(true)
  until = to
  return true
}

/** Moves the playhead to the nearest whole frame, and stays with a shot as long as that is on screen. */
export function seek(time: number, shotId?: string) {
  const { project, setTime } = useEditor.getState()
  setTime(Math.round(time * project.canvas.fps) / project.canvas.fps, shotId)
}

export function stepFrame(frames: number) {
  const { project, time, setPlaying } = useEditor.getState()
  setPlaying(false)
  seek(time + frames / project.canvas.fps)
}

/* ------------------------------------------------------------- soundtrack */

interface Voice {
  source: AudioBufferSourceNode
  /** Fades live on their own node, so volume can change while they run. */
  fade: GainNode
  volume: GainNode
}

let context: AudioContext | null = null
/** Where everything that sounds comes together. */
let bus: AudioNode | null = null
let voice: Voice | null = null
/** Ends the recordings that are playing. */
let hush: (() => void) | null = null
/** What sounds in the next round of a loop, waiting for the moment this one ends. */
let next: { voice: Voice | null; hush: (() => void) | null } | null = null

/** Wakes the sound card. It runs at the rate of the exports, so both play the same samples. */
async function wake(): Promise<void> {
  if (!context) {
    // On iPhones the switch at the side would keep the film silent.
    const { audioSession } = navigator as { audioSession?: { type: string } }
    if (audioSession) audioSession.type = 'playback'
    context = new AudioContext({ sampleRate: RATE })
    // A call or another app takes the sound card away, and with it the clock of the film.
    context.onstatechange = () => {
      const { playing, setPlaying } = useEditor.getState()
      if (playing && anchor.ctx && anchor.ctx.state !== 'running') setPlaying(false)
    }
    const { input, output } = createBus(context)
    output.connect(context.destination)
    bus = input
  }
  await context.resume()
}

function silence() {
  hush?.()
  next?.hush?.()
  hush = null
  if (!context) return
  const t = context.currentTime
  for (const one of [voice, next?.voice]) {
    if (!one) continue
    // A few milliseconds of fade, or the speaker clicks.
    one.fade.gain.cancelScheduledValues(t)
    one.fade.gain.setTargetAtTime(0, t, 0.004)
    end(one, t + 0.03)
  }
  voice = next = null
}

function end({ source, volume }: Voice, at: number) {
  source.stop(at)
  source.onended = () => volume.disconnect()
}

/** Seconds sound takes from here to the ear. It is fed that far ahead. */
const latency = (ctx: AudioContext) => ctx.outputLatency || ctx.baseLatency || 0

/**
 * Starts the music at `start` on the clock of the sound card, with what is heard at project time `from`. That is below
 * zero when it comes in over the end of the round before.
 */
function playMusic(ctx: AudioContext, buffer: AudioBuffer, project: Project, from: number, start: number): Voice | null {
  const track = project.soundtrack!
  const total = totalDuration(project)
  const trim = Math.min(track.trim, Math.max(0, buffer.duration - 0.05))
  const length = buffer.duration - trim
  if (!track.loop && from >= length) return null
  const loop = track.loop || from < 0
  const source = new AudioBufferSourceNode(ctx, { buffer, loop, loopStart: trim, loopEnd: buffer.duration })
  const fade = new GainNode(ctx)
  const volume = new GainNode(ctx, { gain: track.volume })
  // Next to recordings the two are kept from overloading, as in the export. Music alone passes untouched.
  source.connect(fade).connect(volume).connect(heard.recordings ? bus! : ctx.destination)

  const { fadeIn, fadeOut } = musicFades(project)
  const seam = musicSeam(project, fadeIn, fadeOut)
  const rise = seam ? 0 : fadeIn
  const level = (t: number) =>
    t < 0 ? 1 + t / seam : Math.max(0, Math.min(1, rise ? t / rise : 1, fadeOut ? (total - t) / fadeOut : 1))
  const when = (t: number) => start + t - from
  fade.gain.setValueAtTime(level(from), start)
  if (from < rise) fade.gain.linearRampToValueAtTime(1, when(rise))
  if (fadeOut) {
    if (from < total - fadeOut) fade.gain.setValueAtTime(1, when(total - fadeOut))
    fade.gain.linearRampToValueAtTime(0, when(Math.max(total, from + 0.001)))
  }
  source.start(start, from < 0 ? from + (trim + from < 0 ? buffer.duration : trim) : trim + (from % length))
  return { source, fade, volume }
}

/** Seconds between deciding to play and the first sample, so that no beginning is missed. */
const DELAY = 0.02

/* ------------------------------------------------------------- recordings */

/** Seconds of recordings prepared ahead of the playhead. */
const AHEAD = 1.5

/** Starts the sound of the screens like `playMusic` the music. Call what it returns to end it. */
function playRecordings(ctx: AudioContext, project: Project, at: number, start: number): () => void {
  const from = Math.round(at * RATE)
  const total = totalDuration(project)
  const fade = new GainNode(ctx)
  fade.connect(bus!)
  let playing = true
  const play = async () => {
    const open = (asset: Parameters<typeof library.open>[0]) => library.open(asset).catch(() => null)
    for await (const piece of mixRecordings(project, open, from, Math.round(total * RATE))) {
      if (!playing) return
      const when = start + (piece.at - from) / RATE
      // What took too long to read starts in the middle, in step with the picture.
      const late = Math.max(0, ctx.currentTime + 0.005 - when)
      if (late * RATE >= piece.sound[0].length) continue
      const source = new AudioBufferSourceNode(ctx, { buffer: toBuffer(piece.sound) })
      source.connect(fade)
      source.start(when + late, late)
      while (playing && when - ctx.currentTime > AHEAD) await new Promise((ok) => setTimeout(ok, 100))
      if (!playing) return
    }
  }
  play().catch(() => {})
  return () => {
    playing = false
    fade.gain.setTargetAtTime(0, ctx.currentTime, 0.004)
    setTimeout(() => fade.disconnect(), 50)
  }
}

/** What decides how the recordings of a project sound, to tell whether an edit changed it. */
const scoreOf = ({ shots }: Project) =>
  JSON.stringify(
    shots.map(({ duration, transition, devices, tracks }) => [
      duration,
      transition,
      devices.map(({ id, visible, screen, screen2 }) =>
        [screen, screen2].map((s, i) => {
          const path = `devices.${id}.${i ? 'screen2' : 'screen'}`
          return (
            s?.sound && [
              visible,
              s.assetId,
              s.videoStart,
              s.videoLoopStart,
              s.videoLoop,
              s.videoSpeed,
              tracks[`${path}.videoStart`],
              tracks[`${path}.videoSpeed`],
            ]
          )
        }),
      ),
    ]),
  )

/* ------------------------------------------------------------------ clock */

let raf = 0
/** Where the playhead was, and what the clock said then. */
let anchor = { time: 0, clock: 0, ctx: null as AudioContext | null }
let written = 0
/** What the current voice was started for. */
let heard = {
  track: null as Soundtrack | null,
  total: 0,
  project: null as Project | null,
  /** Where a film ends that loops, and how, is for its music to follow. */
  loop: null as Project['loop'],
  /** `scoreOf` the recordings, empty when none can be heard. */
  recordings: '',
}

const elapsed = () => anchor.time + (anchor.ctx ? anchor.ctx.currentTime : now()) - anchor.clock

function anchorAt(time: number) {
  const s = useEditor.getState()
  const track = s.project.soundtrack
  const buffer = track && decoded(track.assetId)
  const total = totalDuration(s.project)
  const talks = recordings(s.project).length > 0
  heard = { track, total, project: s.project, loop: s.project.loop, recordings: talks ? scoreOf(s.project) : '' }
  silence()
  if ((buffer || talks) && context?.state === 'running') {
    anchor = { time, clock: context.currentTime, ctx: context }
    const [from, start] = [time + DELAY + latency(context), context.currentTime + DELAY]
    if (buffer) voice = playMusic(context, buffer, s.project, from, start)
    if (talks) hush = playRecordings(context, s.project, from, start)
  } else anchor = { time, clock: now(), ctx: null }
  if ((track && !buffer) || (talks && !anchor.ctx) || (buffer && !anchor.ctx)) void join(s, track)
}

/** Decoding and waking the sound card take a moment. The picture starts at once and the sound joins in. */
async function join(s: EditorState, track: Soundtrack | null) {
  const asset = track && assetById(s, track.assetId)
  const { recordings: talk } = heard
  if (!asset && !talk) return
  // Recordings do not wait for a long song to be decoded.
  const song = asset ? loadAudio(asset).catch(() => null) : null
  const talks = recordings(s.project).map((r) => library.open(r.asset).catch(() => null))
  try {
    await Promise.all([wake(), ...(talk ? talks : [song])])
  } catch {
    return
  }
  const same = () => {
    const { playing, project } = useEditor.getState()
    return playing && (!track || project.soundtrack?.assetId === track.assetId)
  }
  if (same() && !anchor.ctx) anchorAt(elapsed())
  if (talk && song && (await song) && same() && !voice) anchorAt(elapsed())
}

const sameCue = (a: Soundtrack | null, b: Soundtrack | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.assetId === b.assetId &&
    a.trim === b.trim &&
    a.loop === b.loop &&
    a.fadeIn === b.fadeIn &&
    a.fadeOut === b.fadeOut)

/** Whether an edit changed what the recordings sound like. */
function otherwise(project: Project): boolean {
  if (project === heard.project) return false
  heard.project = project
  return (recordings(project).length ? scoreOf(project) : '') !== heard.recordings
}

/** Seconds before the end of a round in which the sound of the next one is set up. */
const SOON = 0.4

/** Lets the sound run from one round of a loop into the next without a gap. The frame that notices the end comes too late. */
function cueRound(project: Project, left: number) {
  const { ctx } = anchor
  if (!ctx || next || left > SOON) return
  const track = project.soundtrack
  const buffer = track && decoded(track.assetId)
  const start = ctx.currentTime + left - latency(ctx)
  const { fadeIn, fadeOut } = musicFades(project)
  const seam = Math.max(0, Math.min(musicSeam(project, fadeIn, fadeOut), left - latency(ctx)))
  next = {
    voice: buffer ? playMusic(ctx, buffer, project, -seam, start - seam) : null,
    hush: heard.recordings ? playRecordings(ctx, project, 0, start) : null,
  }
  if (voice) end(voice, start)
}

/** Begins the next round `t` seconds in. */
function startOver(t: number, total: number) {
  if (!next || t > SOON) return anchorAt(t)
  // The recordings of the round before came to their end by themselves.
  ;({ voice, hush } = next)
  next = null
  anchor = { ...anchor, clock: anchor.clock + total - anchor.time, time: 0 }
}

function tick() {
  raf = requestAnimationFrame(tick)
  const s = useEditor.getState()
  const { fps } = s.project.canvas
  const total = totalDuration(s.project)
  const track = s.project.soundtrack
  if (s.time !== written) {
    until = null
    anchorAt((written = s.time))
  } else if (!sameCue(track, heard.track) || total !== heard.total || s.project.loop !== heard.loop || otherwise(s.project)) anchorAt(elapsed())
  else if (track && voice && track.volume !== heard.track?.volume) {
    for (const one of [voice, next?.voice]) one?.volume.gain.setTargetAtTime(track.volume, context!.currentTime, 0.02)
    heard.track = track
  }

  let t = elapsed()
  if (until !== null && t >= until) {
    s.setTime(until)
    s.setPlaying(false)
    return
  }
  if (t >= total) {
    if (!useTransport.getState().loop || total <= 0) {
      s.setTime(total)
      s.setPlaying(false)
      return
    }
    t %= total
    startOver(t, total)
  } else if (useTransport.getState().loop && until === null) cueRound(s.project, total - t)
  // Show the frame an export would, so 24 fps looks like 24 fps.
  const frame = Math.floor(t * fps + 1e-6) / fps
  if (frame !== s.time) s.setTime(frame)
  written = useEditor.getState().time
}

useEditor.subscribe((s, before) => {
  if (s.project.id !== before.project.id) library.keep(new Set())
  if (s.playing === before.playing) return
  getEngine()?.setLive(s.playing)
  cancelAnimationFrame(raf)
  if (s.playing) {
    getEngine()?.media.wake()
    anchorAt((written = s.time))
    raf = requestAnimationFrame(tick)
  } else {
    until = null
    silence()
  }
})

// Frames stop in a hidden tab and the music would run on alone.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) useEditor.getState().setPlaying(false)
})
