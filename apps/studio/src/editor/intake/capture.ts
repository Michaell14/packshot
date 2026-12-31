import { report } from '@/lib/notices'
import { canvasOf, encode } from '@/lib/read-media'
import { spool } from '@/lib/scratch'
import { here, takeFiles } from './place'
import { useIntake } from './state'

/** Parts of the Screen Capture API that TypeScript does not know yet. */
interface ShareOptions extends DisplayMediaStreamOptions {
  selfBrowserSurface?: 'include' | 'exclude'
  surfaceSwitching?: 'include' | 'exclude'
  systemAudio?: 'include' | 'exclude'
  controller?: { setFocusBehavior(behavior: 'no-focus-change' | 'focus-captured-surface'): void }
}
type ControllerWindow = { CaptureController?: new () => NonNullable<ShareOptions['controller']> }

/** Browsers scale the picture down unless asked for more than any screen has. */
const FULL_SIZE = { width: { ideal: 7680 }, height: { ideal: 4320 } }

export const canCapture = () => !!navigator.mediaDevices?.getDisplayMedia

const stop = (stream: MediaStream) => {
  for (const track of stream.getTracks()) track.stop()
}

const stamp = () => new Date().toTimeString().slice(0, 8).replaceAll(':', '.')

/** Takes a still of a window or tab the person picks and puts it on the current device. */
export async function captureStill() {
  const target = here()
  try {
    const Controller = (window as ControllerWindow).CaptureController
    const controller = Controller && new Controller()
    const options: ShareOptions = {
      video: { ...FULL_SIZE, cursor: 'never' } as MediaTrackConstraints,
      selfBrowserSurface: 'exclude',
      controller,
    }
    const picked = navigator.mediaDevices.getDisplayMedia(options)
    const stream = await picked
    try {
      // Stay here: the picture is taken at once, there is nothing to do over there.
      controller?.setFocusBehavior('no-focus-change')
    } catch {
      /* Whole screens cannot be focused, so there is nothing to prevent. */
    }
    try {
      const video = document.createElement('video')
      video.muted = true
      video.srcObject = stream
      await video.play()
      // The first frames may still show the picker closing.
      await new Promise((ok) => setTimeout(ok, 350))
      const { canvas, ctx } = canvasOf(video.videoWidth, video.videoHeight)
      ctx.drawImage(video, 0, 0)
      await takeFiles([new File([await encode(canvas)], `Capture ${stamp()}.png`)], target)
    } finally {
      stop(stream)
    }
  } catch (error) {
    reportCapture(error)
  }
}

/** Asks for a window or tab and opens the recorder on it. */
export async function captureRecording() {
  try {
    const options: ShareOptions = {
      video: { ...FULL_SIZE, frameRate: { ideal: 60 } },
      audio: true,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'exclude',
      systemAudio: 'exclude',
    }
    useIntake.setState({ stream: await navigator.mediaDevices.getDisplayMedia(options) })
  } catch (error) {
    reportCapture(error)
  }
}

function reportCapture(error: unknown) {
  // Closing the picker is a decision, not a failure.
  if (error instanceof DOMException && error.name === 'NotAllowedError') return
  report(error, 'This browser could not capture the screen.')
}

/* ---------------------------------------------------------------- recorder */

/** H.264 comes first because computers encode it in hardware, which keeps a retina recording smooth. */
const FORMATS = [
  'video/mp4;codecs=avc1.640034,mp4a.40.2',
  'video/mp4;codecs=avc1.640034,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]

/** Largest side and pixel count H.264 encoders accept. */
const fitsH264 = (w: number, h: number) => Math.max(w, h) <= 4096 && w * h <= 4096 * 2304

export interface Recording {
  /** Settles when it stops, also when the encoder gave up by itself. */
  stopped: Promise<void>
  /** Stops and returns what was recorded. */
  finish(): Promise<Blob>
}

/** Records a stream at a bitrate that keeps interface text crisp. */
export function record(stream: MediaStream): Recording {
  const { width = 1920, height = 1080 } = stream.getVideoTracks()[0].getSettings()
  const mimeType = FORMATS.filter((f) => !f.includes('avc1') || fitsH264(width, height)).find((f) =>
    MediaRecorder.isTypeSupported(f),
  )
  const options: MediaRecorderOptions & { videoKeyFrameIntervalDuration?: number } = {
    mimeType,
    videoBitsPerSecond: Math.min(40e6, Math.max(8e6, width * height * 6)),
    // Frequent key frames make trimming and scrubbing quick.
    videoKeyFrameIntervalDuration: 1000,
  }
  const recorder = new MediaRecorder(stream, options)
  const parts = spool()
  recorder.ondataavailable = (e) => parts.add(e.data)
  const stopped = new Promise<void>((ok) => {
    recorder.onstop = () => ok()
  })
  recorder.start(1000)
  return {
    stopped,
    async finish() {
      if (recorder.state !== 'inactive') recorder.stop()
      await stopped
      return parts.end(recorder.mimeType.split(';')[0])
    },
  }
}
