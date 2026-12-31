import { perform, RATE } from './band'
import { SONGS } from './scores'
import { wavOf } from './wav'

/** Plays the piece it is told the number of, and answers with the file. */
addEventListener('message', ({ data }: MessageEvent<number>) => {
  const file = wavOf(perform(SONGS[data]), RATE)
  postMessage(file, { transfer: [file] })
})
