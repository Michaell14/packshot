/** Sound as a WAV file: 16 bits, uncompressed. Everything smaller adds silence at the ends, and loops would limp. */
export function wavOf(sides: readonly Float32Array[], rate: number): ArrayBuffer {
  const channels = sides.length
  const [{ length }] = sides
  const bytes = length * channels * 2
  const view = new DataView(new ArrayBuffer(44 + bytes))
  const text = (at: number, letters: string) => [...letters].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + bytes, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, bytes, true)
  // Every computer that runs a browser stores numbers the way WAV does.
  const samples = new Int16Array(view.buffer, 44)
  sides.forEach((side, c) => {
    for (let i = 0; i < length; i++) samples[i * channels + c] = Math.round(side[i] * 32767)
  })
  return view.buffer
}
