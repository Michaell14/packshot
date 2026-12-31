import { SONGS, type Song } from './scores'

/** Pieces that were played already, or are being played. */
const files = new Map<Song, Promise<Blob>>()

function record(song: Song): Promise<Blob> {
  const worker = new Worker(new URL('./songs.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Blob>((done, fail) => {
    worker.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => done(new Blob([data], { type: 'audio/wav' }))
    worker.onerror = () => fail(new Error(`${song.name} could not be played`))
    worker.postMessage(SONGS.indexOf(song))
  }).finally(() => worker.terminate())
}

/** The piece as a file. Nothing is downloaded, this computer plays it in a second or two. */
export function songFile(song: Song): Promise<Blob> {
  let file = files.get(song)
  if (!file) {
    file = record(song)
    files.set(song, file)
    file.catch(() => files.delete(song))
  }
  return file
}
