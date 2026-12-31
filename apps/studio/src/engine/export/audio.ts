import { type Asset, type Project, type Soundtrack, fades, totalDuration } from '@packshot/core'
import type { AssetResolver } from '../media/media'
import { createBus, mixRecordings, musicSeam, toBuffer } from '../media/sound'
import { RATE, SoundLibrary } from '../media/sound-reader'
import { ExportError } from './error'

/** Mixes music and recordings for `seconds` of film beginning at `from` on the timeline. */
export async function mixSound(
  project: Project,
  resolve: AssetResolver,
  from: number,
  seconds: number,
  signal?: AbortSignal,
): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round(seconds * RATE)), RATE)
  const bus = createBus(ctx)
  const track = project.soundtrack
  const song = track && project.assets.find((a) => a.id === track.assetId)
  // Music alone was mastered to be as loud as it is.
  let out: AudioNode = ctx.destination
  const library = new SoundLibrary(resolve)
  const open = (asset: Asset) =>
    library.open(asset).catch(() => {
      if (!asset.sound) return null
      throw new ExportError(`The sound of ${asset.name} could not be read. Turn it off for that screen, or turn sound off here.`)
    })
  try {
    const start = Math.round(from * RATE)
    for await (const { at, sound } of mixRecordings(project, open, start, start + ctx.length)) {
      signal?.throwIfAborted()
      if (out !== bus.input) {
        bus.output.connect(ctx.destination)
        out = bus.input
      }
      const source = new AudioBufferSourceNode(ctx, { buffer: toBuffer(sound) })
      source.connect(out)
      source.start((at - start) / RATE)
    }
  } finally {
    library.keep(new Set())
  }
  if (track && song) await addMusic(ctx, out, project, track, song, resolve, from, seconds)
  signal?.throwIfAborted()
  return ctx.startRendering()
}

async function addMusic(
  ctx: OfflineAudioContext,
  out: AudioNode,
  project: Project,
  track: Soundtrack,
  asset: Asset,
  resolve: AssetResolver,
  from: number,
  seconds: number,
) {
  const buffer = await decode(ctx, asset, resolve).catch(() => {
    throw new ExportError('The soundtrack could not be read. Replace it, or turn sound off.')
  })
  const source = new AudioBufferSourceNode(ctx, { buffer })
  const gain = new GainNode(ctx)
  source.connect(gain).connect(out)

  // As in the editor, a trim past the end leaves the last moment rather than nothing.
  const start = Math.min(track.trim, Math.max(0, buffer.duration - 0.05))
  const span = buffer.duration - start
  if (span <= 0) return
  if (track.loop) {
    source.loop = true
    source.loopStart = start
    source.loopEnd = buffer.duration
    source.start(0, start + (from % span))
  } else if (from < span) source.start(0, start + from)

  // Fades belong to the whole project, not to the part of it that is exported.
  const total = totalDuration(project)
  const { fadeIn, fadeOut } = fades(track, total)
  const seam = musicSeam(project, fadeIn, fadeOut)
  const rise = seam ? 0 : fadeIn
  const level = (t: number) =>
    track.volume * Math.max(0, Math.min(1, rise ? t / rise : 1, fadeOut ? (total - t) / fadeOut : 1))
  // Straight lines between the corners of the envelope.
  const corners = [rise, total - fadeOut, total].map((t) => t - from)
  gain.gain.setValueAtTime(level(from), 0)
  for (const t of [...corners, seconds].filter((t) => t > 0 && t <= seconds).sort((a, b) => a - b)) {
    gain.gain.linearRampToValueAtTime(level(from + t), t)
  }

  // On whole samples, or the wave would jump where the film starts over.
  const end = Math.round((total - from) * RATE) / RATE
  if (!seam || end > seconds + 1 / RATE) return
  const next = new AudioBufferSourceNode(ctx, { buffer })
  const comes = new GainNode(ctx, { gain: 0 })
  next.connect(comes).connect(out)
  comes.gain.setValueAtTime(0, Math.max(0, end - seam))
  comes.gain.linearRampToValueAtTime(track.volume, end)
  const lead = Math.round(seam * RATE) / RATE
  next.start(end - lead, (start >= lead ? start : buffer.duration) - lead)
}

async function decode(ctx: OfflineAudioContext, asset: Asset, resolve: AssetResolver): Promise<AudioBuffer> {
  const src = await resolve(asset)
  const blob = typeof src === 'string' ? await (await fetch(src)).blob() : src
  return ctx.decodeAudioData(await blob.arrayBuffer())
}
