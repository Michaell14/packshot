import { captures } from './shared.js'

/** Records a tab. The service worker opens this page and closes it when the recording is stored. */

/** H.264 comes first because computers encode it in hardware, which keeps a retina recording smooth. */
const FORMATS = [
  'video/mp4;codecs=avc1.640034,mp4a.40.2',
  'video/mp4;codecs=avc1.640034,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm',
]

let stop = () => {}

const source = (streamId, more = {}) => ({
  mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId, ...more },
})

async function start({ streamId, sound, name, width, height }) {
  const size = { maxWidth: Math.round(width), maxHeight: Math.round(height), maxFrameRate: 60 }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: sound && source(streamId),
    video: source(streamId, size),
  })
  if (sound) {
    // Capturing a tab silences it. Play it back so the person still hears it.
    const audio = new AudioContext()
    audio.createMediaStreamSource(stream).connect(audio.destination)
  }
  const fitsH264 = Math.max(width, height) <= 4096 && width * height <= 4096 * 2304
  const mimeType = FORMATS.filter((f) => fitsH264 || !f.includes('avc1')).find((f) => MediaRecorder.isTypeSupported(f))
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: Math.min(40e6, Math.max(8e6, width * height * 6)),
    videoKeyFrameIntervalDuration: 1000,
  })
  const parts = []
  recorder.ondataavailable = (e) => parts.push(e.data)
  recorder.onstop = async () => {
    for (const track of stream.getTracks()) track.stop()
    const type = recorder.mimeType.split(';')[0]
    const blob = new Blob(parts, { type })
    const file = `${name}.${type.endsWith('mp4') ? 'mp4' : 'webm'}`
    const result = await captures.add({ name: file, type, blob, width: size.maxWidth, height: size.maxHeight }).then(
      () => ({}),
      () => ({ error: 'The recording could not be stored.' }),
    )
    chrome.runtime.sendMessage({ to: 'background', do: 'finishRecording', ...result })
  }
  stop = () => recorder.state !== 'inactive' && recorder.stop()
  // Closing the tab ends its stream, and what was recorded until then is kept.
  stream.getVideoTracks()[0].addEventListener('ended', stop)
  recorder.start(1000)
}

chrome.runtime.onMessage.addListener((message, _sender, answer) => {
  if (message.to !== 'recorder') return
  if (message.do === 'stop') stop()
  if (message.do !== 'start') return
  start(message).then(
    () => answer({}),
    (error) => answer({ error: `The tab could not be recorded. ${error.message}` }),
  )
  return true
})
