import { type ReactNode, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Engine } from '@/engine'
import { resolveAsset } from '@/lib/media'
import { engineFailed, getEngine, setEngine } from '@/store/engine'
import { currentShot, useEditor } from '@/store/store'
import { Button } from '@/ui'
import { Invite } from './intake/Invite'
import { later } from './later'
import { OpeningOverlay } from './overlays/OpeningOverlay'
import { Arriving } from './templates/Arriving'
import { useArriving } from './templates/arriving'
import { useLooking, useQuiet } from './viewport/alone'
import { Flat } from './viewport/Flat'
import { FocusReticle } from './viewport/FocusReticle'
import { emitFrame, pictureShown, REFINE } from './viewport/frames'
import { reducedMotion } from './viewport/gesture'
import { Hud } from './viewport/Hud'
import { pictureInWords } from './viewport/in-words'
import { LayerBar } from './viewport/LayerBar'
import { LayerOverlay } from './viewport/LayerOverlay'
import { PICTURE, pictureName } from './viewport/nudge'
import { Resolution } from './viewport/resolution'
import { useNavigation } from './viewport/useNavigation'
import s from './viewport/viewport.module.css'

const AreasOverlay = later(() => import('./overlays/AreasOverlay').then((m) => m.AreasOverlay))

type Status = 'loading' | 'ready' | 'lost' | 'unsupported'

/** Sizes the frame to whole device pixels, so the picture is never resampled. Returns its size in device pixels. */
function fitFrame(host: HTMLElement, frame: HTMLElement): [number, number] {
  const { width, height } = useEditor.getState().project.canvas
  const style = getComputedStyle(host)
  const w = host.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
  const h = host.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom)
  const k = Math.max(0.01, Math.min(w / width, h / height)) * devicePixelRatio
  const size: [number, number] = [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))]
  frame.style.width = `${size[0] / devicePixelRatio}px`
  frame.style.height = `${size[1] / devicePixelRatio}px`
  return size
}

/** Milliseconds the picture takes to its new size when everything else goes or comes back. */
const GROW = 160

/** The live canvas, its direct manipulation and the controls that float over it. */
export function Viewport() {
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const refit = useRef<() => void>(null)
  /** Where the picture is on the page. */
  const place = useRef<DOMRect>(null)
  const alone = useLooking((x) => x.alone)
  const rehearsal = useLooking((x) => x.rehearsal)
  const { width, height } = useEditor((x) => x.project.canvas)
  const tool = useEditor((x) => x.tool)
  const transparent = useEditor((x) => currentShot(x).background.type === 'transparent')
  const name = useEditor(pictureName)
  const [status, setStatus] = useState<Status>('loading')
  // A lost context cannot be revived with its textures intact, so recovery starts over on a new canvas.
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    const el = canvas.current!
    // The engine draws nothing before the shot is complete, so its first frame is the picture to show.
    const show = () => {
      setStatus('ready')
      pictureShown()
    }
    let engine: Engine
    let resolution: Resolution | undefined
    let first = 0
    try {
      engine = new Engine({
        canvas: el,
        resolve: resolveAsset,
        refine: REFINE,
        onFrame: (stats) => {
          resolution?.onFrame(stats)
          emitFrame(stats)
          first ||= requestAnimationFrame(show)
        },
      })
    } catch {
      setStatus('unsupported')
      engineFailed()
      return
    }

    let { project, time } = useEditor.getState()
    engine.setProject(project)
    engine.setView({ time })
    const stop = useEditor.subscribe((x) => {
      // Selection, dialogs and tools change often and never touch the picture.
      if (x.project !== project) engine.setProject((project = x.project))
      if (x.time !== time) engine.setView({ time: (time = x.time) })
    })

    resolution = new Resolution(engine)
    const governor = resolution
    const fit = () => {
      governor.resize(...fitFrame(host.current!, frame.current!))
      place.current = frame.current!.getBoundingClientRect()
    }
    refit.current = fit
    const sizes = new ResizeObserver(fit)
    sizes.observe(host.current!)
    fit()
    // Moving to another display changes the pixel ratio without changing the layout.
    let density: MediaQueryList
    const watchDensity = () => {
      density = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
      density.addEventListener('change', onDensity, { once: true })
    }
    const onDensity = () => {
      fit()
      watchDensity()
    }
    watchDensity()

    const lost = (e: Event) => {
      e.preventDefault()
      setStatus('lost')
      retry = window.setTimeout(() => setGeneration((g) => g + 1), 600)
    }
    let retry = 0
    el.addEventListener('webglcontextlost', lost)

    setEngine(engine)

    return () => {
      cancelAnimationFrame(first)
      clearTimeout(retry)
      el.removeEventListener('webglcontextlost', lost)
      density.removeEventListener('change', onDensity)
      sizes.disconnect()
      governor.dispose()
      stop()
      if (getEngine() === engine) setEngine(null)
      engine.dispose()
    }
  }, [generation])

  // Before paint, so a new canvas size never shows stretched.
  useLayoutEffect(() => refit.current?.(), [width, height])

  // The picture has its new size at once and only glides there on the page, so the scene is drawn no more than once.
  const was = useRef(alone)
  useLayoutEffect(() => {
    const from = place.current
    if (was.current === alone || !from) return
    was.current = alone
    refit.current?.()
    const to = place.current!
    if (reducedMotion.matches || !to.width) return
    const middle = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2]
    const [x, y] = middle(from).map((v, i) => v - middle(to)[i])
    frame.current!.animate(
      [{ transform: `translate(${x}px, ${y}px) scale(${from.width / to.width})` }, { transform: 'none' }],
      { duration: GROW, easing: 'ease-out' },
    )
  }, [alone])
  useQuiet(root, alone)

  useNavigation(host, frame)

  return (
    <div ref={root} className={s.viewport} data-alone={alone || undefined}>
      <div ref={host} className={s.floor} data-tool={tool}>
        <div
          ref={frame}
          className={s.frame}
          data-transparent={transparent || undefined}
          data-rehearsal={rehearsal || undefined}
          data-ready={status === 'ready' || undefined}
        >
          <canvas
            key={generation}
            ref={canvas}
            className={s.canvas}
            tabIndex={0}
            {...{ [PICTURE]: true }}
            role="application"
            aria-label={name}
            aria-describedby={IN_WORDS}
          />
          <InWords />
          {status === 'ready' && (
            <>
              {!alone && <LayerOverlay />}
              <FocusReticle />
              {tool === 'areas' && (
                <Suspense>
                  <AreasOverlay />
                </Suspense>
              )}
              {!alone && <OpeningOverlay />}
              {!alone && <Invite />}
              <Flat />
            </>
          )}
          {status !== 'unsupported' && <Arriving />}
          <Preparing waiting={status === 'loading'} />
        </div>
      </div>
      {status === 'lost' && <Notice title="Bringing the picture back" text="The graphics card was interrupted." />}
      {status === 'unsupported' && (
        <Notice
          title="This browser cannot show 3D"
          text="Packshot needs WebGL 2. Update the browser, or turn on hardware acceleration in its settings."
        >
          <Button onClick={() => location.reload()}>Try again</Button>
        </Notice>
      )}
      {status === 'ready' && !alone && <LayerBar stage={root} />}
      {status !== 'unsupported' && <Hud />}
    </div>
  )
}

const IN_WORDS = 'picture-in-words'

/** What is on the picture, read out when it gets the focus. During playback it rests. */
function InWords() {
  const words = useEditor((x) => (x.playing ? null : pictureInWords(x)))
  return (
    <p id={IN_WORDS} hidden>
      {words}
    </p>
  )
}

/** Milliseconds before a picture that is not there yet needs a word. Most of them are quicker. */
const SLOW = 1000

/** Says that something is on its way while the devices and their light load for the first time. */
function Preparing({ waiting }: { waiting: boolean }) {
  const [slow, setSlow] = useState(false)
  const { picture, known } = useArriving()
  useEffect(() => {
    if (!waiting) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), SLOW)
    return () => clearTimeout(timer)
  }, [waiting])
  return (
    <p className={s.preparing} data-on-picture={!!picture || undefined} role="status">
      {/* The stand-in of a template is darker than its picture. The one from the website looks finished and is not. */}
      {slow && (!picture || known) && <span>Preparing the studio</span>}
    </p>
  )
}

function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className={s.notice} role="status">
      <b>{title}</b>
      <p>{text}</p>
      {children}
    </div>
  )
}
