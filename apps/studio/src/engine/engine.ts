import { type Asset, type Layer, type Located, type Project, type Shot, type Vec3, evaluateShot, locate } from '@packshot/core'
import * as THREE from 'three'
import { createBackgrounds } from './backgrounds'
import type { BackgroundPass, FrameInfo, LayersPass, Pick, ScreenRegion, ScreenSlot } from './contracts'
import { breathe, unlessAborted } from './export/pacing'
import { createLayers, withFittedText } from './layers'
import { Environments } from './lighting/lighting'
import { MaterialKit } from './materials'
import { type AssetResolver, MediaStore } from './media/media'
import { type Change, Paper } from './pipeline/paper'
import { finishReach, glows, Pipeline, type Rect } from './pipeline/pipeline'
import { makeTarget } from './pipeline/fullscreen'
import { lensGap, subSample } from './pipeline/sampling'
import { planTiles } from './pipeline/tiles'
import { Stage } from './stage'
import { laneOf, upcoming } from './upcoming'
import type { Warmup } from './warmup'

export interface EngineOptions {
  canvas: HTMLCanvasElement | OffscreenCanvas
  resolve: AssetResolver
  /** Samples gathered while the preview is idle. 0 disables refinement. */
  refine?: number
  onFrame?: (info: FrameStats) => void
}

export interface FrameStats {
  /** CPU time spent submitting the frame. */
  ms: number
  /** Accumulated samples on screen, 1 for a realtime frame. */
  samples: number
  /** False while the picture was drawn without something that takes long to load, like a dark screen. */
  complete: boolean
}

export interface OfflineOptions {
  samples: number
  /** Seconds the shutter stays open. 0 disables motion blur. */
  shutter?: number
  /** Frame rate of the film this frame belongs to. Each shot then opens its own shutter as set in its effects. */
  fps?: number
  /** Where the finished frame goes. The canvas by default. */
  target?: THREE.WebGLRenderTarget | null
  /** Light directions in shadows on the ground. A picture the size of a thumb needs fewer than a finished one. */
  directions?: number
  /** Working buffers never exceed this many pixels. Larger frames are developed in tiles. */
  tilePixels?: number
  /**
   * Receives every tile of a frame larger than `maxFrame` at full size, before
   * front layers. `target` then holds a reduced version of the whole frame.
   */
  onTile?: (rect: Rect, piece: THREE.WebGLRenderTarget) => void
  /** Called whenever `target` holds the frame as far as it is, each time after twice as many samples. */
  onDraft?: () => void
}

export interface TakeoverOptions {
  /** Rendered instead of the current project, which comes back afterwards. */
  project?: Project
  /** Resize the canvas too. Turn off when drawing to a `target`, and the preview stays as it is. */
  canvas?: boolean
}

/** Seconds before the next shot is seen at which it starts loading its media. */
const CUE = 1.5
/** Enough for both sides of a transition and a shot that is being cued. */
const MAX_AWAKE = 3
/** Fits a 4K frame. */
const TILE_PIXELS = 3840 * 2400
/** Longest side of the small picture that bloom is measured on when the frame itself comes in tiles. */
const BLOOM_PROXY = 1600

/** Milliseconds that the last picture stays up while modules and media for the next one load. */
const PATIENCE = 1500

/** Milliseconds without a change before the picture is refined. Whoever is still turning a knob comes first. */
const PAUSE = 200

/** Samples between which the refined picture replaces the realtime one. */
const FADE_FROM = 4
const FADE_TO = 20

/** Resolves when nothing is loading through three's own loaders, which sets use for their textures. */
let files = Promise.resolve()
THREE.DefaultLoadingManager.onStart = () => {
  files = new Promise((ok) => {
    THREE.DefaultLoadingManager.onLoad = ok
  })
}
const filesLoaded = () => files

/** Light directions in a finished ground shadow. A quick look needs no finer shadow than the rest of its picture. */
const directionsFor = (samples: number) => Math.min(128, Math.max(64, samples * 4))

/** Whether shadows on the ground change while the shutter is open. */
function shadowMoves(shot: Shot, t: number, shutter: number): boolean {
  if (!shutter) return false
  const at = (s: number) => {
    const { devices, lighting, camera } = evaluateShot(shot, Math.max(0, t + s * shutter))
    return JSON.stringify([devices, lighting, lighting.followCamera && camera.yaw])
  }
  return at(-0.5) !== at(0.5)
}

/** Whether a layer in front of the devices is still the same kind of thing. How it looks does not matter. */
const sameLayer = (a: Layer, b: Layer) =>
  a === b ||
  (a.depth === 'front' &&
    b.depth === 'front' &&
    a.id === b.id &&
    (a.type === 'image' ? a.assetId : a.type) === (b.type === 'image' ? b.assetId : b.type))

/** Whether two versions of a shot only differ in their grade and in the layers in front of the devices. */
function sameScene(a: Shot, b: Shot): boolean {
  return (Object.keys({ ...a, ...b }) as (keyof Shot)[]).every((key) => {
    if (a[key] === b[key] || key === 'name') return true
    if (key === 'effects') return (a.effects.tone === 'photo') === (b.effects.tone === 'photo')
    if (key === 'layers') return a.layers.length === b.layers.length && a.layers.every((l, i) => sameLayer(l, b.layers[i]))
    return JSON.stringify(a[key]) === JSON.stringify(b[key])
  })
}

/** A stage as a shot has it at some moment. */
interface Prepared {
  stage: Stage
  frame: FrameInfo
}

/** What to show: a moment on the project timeline, or one shot by itself. */
export type View = { time: number } | { shotId: string; time: number }

/**
 * Renders a project to a canvas. Draws only when something changed, keeps
 * interaction on a fast path, then spends idle time refining the same frame
 * into a reference-quality image.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer
  readonly media: MediaStore
  private kit = new MaterialKit()
  private environments: Environments
  private backdrop: BackgroundPass
  private layers: LayersPass
  private pipeline: Pipeline
  private paper = new Paper()
  private stages = new Map<string, Stage>()
  /** Whether the last picture was of a single shot that blends into itself, and whether that swapped its players. */
  private returning = false
  private turned = false
  /** Stages that hold on to their shadow buffers, last used first. */
  private recent: Stage[] = []
  private project: Project | null = null
  private view: View = { time: 0 }
  private raf = 0
  private dirty = false
  /** Only the grade or a front layer changed. The picture under them is as good as it was. */
  private retouched = false
  /** Whether the pipeline still holds the picture that is on the canvas. */
  private intact = false
  /** Whether that picture was begun in a hurry, while live. */
  private hasty = false
  private refined = 0
  private live = false
  private offline = false
  private disposed = false
  private batch = 1
  /** When the picture last changed. */
  private drawnAt = 0
  /** Signalled once the graphics card is through with what it was last given, and when that was. */
  private fence: WebGLSync | null = null
  private sentAt = 0
  private size = { width: 1, height: 1 }
  /** The canvas has yet to take on `size`. That costs it its picture, so it waits for the next one. */
  private resized = false
  /** When the picture on screen began to wait for the next one, or 0. */
  private waiting = 0
  /** What the next picture brings is new paper, or that is on its way down. */
  private falling: Change | null = null
  /** Something did not load in time. Until everything has, nothing is waited for again. */
  private late = false
  /** All that the next picture still waits for, as long as nothing else changes. */
  private compiling: Warmup | null = null
  /** Longest side a frame may have as one texture. */
  maxFrame: number
  /** Changes that arrive during an export wait here until it ends. */
  private queued: { project?: Project; view?: View; size?: [number, number] } = {}

  constructor(private options: EngineOptions) {
    const renderer = new THREE.WebGLRenderer({
      canvas: options.canvas as HTMLCanvasElement,
      antialias: false,
      alpha: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    })
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    renderer.toneMapping = THREE.NoToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.autoClear = false
    // Asking for the log makes the page wait for the compiler, for every shader there is.
    renderer.debug.checkShaderErrors = import.meta.env.DEV
    this.renderer = renderer
    this.maxFrame = renderer.capabilities.maxTextureSize
    const invalidate = () => {
      this.pipeline?.invalidateBackground()
      this.invalidate()
    }
    this.media = new MediaStore(options.resolve, invalidate, renderer)
    this.media.maxAnisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy())
    this.media.maxSize = renderer.capabilities.maxTextureSize
    this.environments = new Environments(renderer)
    const ctx = { media: this.media, invalidate }
    this.backdrop = createBackgrounds(ctx)
    this.layers = createLayers(ctx)
    this.pipeline = new Pipeline(renderer, this.backdrop, this.layers)
  }

  /* -------------------------------------------------------------- state */

  setProject(project: Project) {
    if (this.offline) this.queued.project = project
    else this.show(project)
  }

  private show(project: Project) {
    if (project === this.project) return
    this.land()
    const before = this.intact && project.assets === this.project?.assets ? this.locate() : null
    this.project = project
    this.media.setAssets(project.assets)
    const alive = new Set(project.shots.map((s) => s.id))
    for (const [id, stage] of this.stages) {
      if (alive.has(id)) continue
      stage.dispose()
      this.stages.delete(id)
      this.recent = this.recent.filter((s) => s !== stage)
    }
    const after = this.locate()
    const alone = before && after && !before.to && !after.to && before.from.t === after.from.t
    if (alone && sameScene(before.from.shot, after.from.shot) && this.layers.ready(after.from.shot)) {
      this.retouched = true
      this.schedule()
    } else this.invalidate()
  }

  setView(view: View) {
    if (this.offline) {
      this.queued.view = view
      return
    }
    this.view = view
    this.invalidate()
  }

  /** Output size in device pixels. */
  setSize(width: number, height: number) {
    const w = Math.max(1, Math.round(width))
    const h = Math.max(1, Math.round(height))
    if (this.offline) {
      this.queued.size = [w, h]
      return
    }
    this.fit(w, h, true)
    this.invalidate()
  }

  /** Takes on a new size together with the next picture, so the page never shows the blank canvas that it leaves behind. */
  resize(width: number, height: number) {
    if (this.offline) return this.setSize(width, height)
    this.size = { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) }
    this.resized = true
    this.draw()
  }

  private fit(width: number, height: number, canvas: boolean) {
    const c = this.renderer.domElement
    if (canvas && (c.width !== width || c.height !== height)) {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(width, height, false)
    }
    const k = Math.min(1, this.maxFrame / Math.max(width, height))
    this.pipeline.setSize(Math.round(width * k), Math.round(height * k))
    this.size = { width, height }
    this.resized = false
  }

  /** Draws the current view at once instead of in the next animation frame, unless it takes a while to get ready. */
  draw() {
    if (this.offline || !this.project) return
    this.land()
    if (!this.paint() || !this.live) this.schedule()
  }

  /** Draws a realtime frame. False when there is none yet, and the last picture stays. */
  private paint(): boolean {
    this.dirty = false
    if (!this.drawRealtime()) {
      this.waiting ||= performance.now()
      this.dirty = true
      return false
    }
    if (this.falling) this.paper.draw(this.renderer)
    this.waiting = 0
    this.refined = 0
    this.intact = true
    this.retouched = false
    this.hasty = this.live
    this.drawnAt = performance.now()
    this.mark()
    return true
  }

  /**
   * Makes a change of the plain colour behind the devices that comes down like new paper in a studio. Only the canvas
   * shows it. Any other change ends it, and what cannot fall is simply there.
   */
  unroll(change: () => void) {
    const paperOf = () => {
      const at = this.locate()
      return at && !at.to && at.from.shot.background.type === 'color' ? evaluateShot(at.from.shot, at.from.t) : null
    }
    const before = paperOf()
    const { width, height } = this.renderer.domElement
    if (!before || !this.intact || this.dirty || this.retouched || this.live || this.offline || this.resized) return change()
    const halted = !!this.falling
    if (halted) this.paper.halt(this.renderer)
    else this.retouch(this.paper.before(width, height))
    this.falling = null
    change()
    const after = paperOf()
    const [from, to] = [before, after].map((shot) => shot?.background.color ?? '')
    if (this.dirty && after?.id === before.id && from !== to) this.falling = { from, to, roll: after.camera.roll }
    else {
      this.paper.rest()
      if (halted) this.invalidate()
    }
  }

  /** The picture as it will be, without a sheet over the one before it. */
  private land() {
    if (this.falling) this.paper.rest()
    this.falling = null
  }

  /** Finishes the picture again, however far it is, with the grade and the front layers as they are now. */
  private retouch(out: THREE.WebGLRenderTarget | null = null) {
    const at = this.locate()
    if (!at) return
    this.retouched = false
    const frame = this.frameAt(at.from.shot, at.from.t)
    this.pipeline.finish(this.refined ? this.average() : this.pipeline.realtime, frame, out, this.refined >= FADE_FROM)
    this.drawnAt = performance.now()
    this.mark()
  }

  /** Puts a fence behind the work handed to the graphics card so far. */
  private mark() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    gl.deleteSync(this.fence)
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    this.sentAt = performance.now()
    gl.flush()
  }

  /** Whether the graphics card is still at it. More on top would only make the next change wait for all of it. */
  private lagging(): boolean {
    if (!this.fence) return false
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    if (gl.clientWaitSync(this.fence, 0, 0) === gl.TIMEOUT_EXPIRED) return true
    gl.deleteSync(this.fence)
    this.fence = null
    // Fill the time between two frames without ever making the page wait.
    const late = performance.now() - this.sentAt > 24
    if (this.refined > 0) this.batch = late ? Math.max(1, this.batch >> 1) : Math.min(8, this.batch + 1)
    return false
  }

  /** While live (playback or dragging) the engine never spends time refining. */
  setLive(live: boolean) {
    if (this.live === live) return
    this.live = live
    if (live) return
    if (this.hasty) this.invalidate()
    else this.schedule()
  }

  invalidate() {
    this.land()
    this.dirty = true
    this.compiling = null
    this.schedule()
  }

  private schedule() {
    if (this.raf || this.offline || this.disposed || typeof requestAnimationFrame === 'undefined') return
    this.raf = requestAnimationFrame(this.tick)
  }

  /* --------------------------------------------------------- interactive */

  private tick = () => {
    this.raf = 0
    if (this.offline || this.disposed || !this.project) return
    const start = performance.now()
    if (this.dirty) {
      if ((this.compiling && !this.compiling.done) || !this.paint()) return this.schedule()
      this.options.onFrame?.({ ms: performance.now() - start, samples: 1, complete: !this.late })
      if (this.falling || (!this.live && (this.options.refine ?? 64) > 0)) this.schedule()
      return
    }
    if (this.retouched) {
      this.retouch()
      this.options.onFrame?.({ ms: performance.now() - start, samples: Math.max(1, this.refined), complete: !this.late })
      return this.schedule()
    }
    if (this.falling) {
      if (!this.paper.draw(this.renderer)) this.land()
      return this.schedule()
    }
    if (this.live) return
    if (start - this.drawnAt < PAUSE || this.lagging()) return this.schedule()
    const target = this.options.refine ?? 64
    // Not before the picture is there, or a slow driver would finish these first.
    const at = !this.refined && target ? this.locate() : null
    if (at) this.pipeline.expect(evaluateShot(at.from.shot, at.from.t), true)
    const shaders = this.recent[0]?.shaders(this.renderer)
    if (shaders && !shaders.done) return this.schedule()
    const more = shaders?.another()
    if (this.refined < target) {
      this.refine(Math.min(this.batch, target - this.refined))
      this.mark()
      this.options.onFrame?.({ ms: performance.now() - start, samples: this.refined, complete: !this.late })
    }
    if (this.refined < target || more) this.schedule()
  }

  private locate(): Located | null {
    if (!this.project) return null
    const view = this.view
    if ('shotId' in view) {
      const index = this.project.shots.findIndex((s) => s.id === view.shotId)
      // The shot was deleted while it was on show.
      if (index < 0) return locate(this.project, 0)
      return { from: { shot: this.project.shots[index], index, t: view.time }, mix: 0, transition: null }
    }
    return locate(this.project, view.time)
  }

  private stage(shot: Shot): Stage {
    let s = this.stages.get(shot.id)
    if (s && s === this.recent[0]) return s
    if (!s) {
      s = new Stage(this.kit, this.media, this.environments, () => this.invalidate())
      this.stages.set(shot.id, s)
    }
    this.recent = [s, ...this.recent.filter((other) => other !== s)]
    for (const idle of this.recent.splice(MAX_AWAKE)) idle.rest()
    return s
  }

  private prepareStage(shot: Shot, t: number): Prepared {
    const stage = this.stage(shot)
    const frame = this.frameAt(shot, t)
    stage.sync(frame.shot, shot, frame.time, frame.width / frame.height)
    return { stage, frame }
  }

  /** What is drawn of a shot at a moment. Drift and backdrops run on where a cut shot begins in the middle. */
  private frameAt(shot: Shot, t: number): FrameInfo {
    const { width, height } = this.size
    return { width, height, time: shot.elapsed + t, shot: withFittedText(this.enter(shot, t), shot, width / height) }
  }

  /** Evaluates a shot and points the media at the same moment. */
  private enter(shot: Shot, t: number): Shot {
    const evaluated = evaluateShot(shot, t)
    const shots = this.project?.shots ?? []
    this.media.enter(shot, evaluated, laneOf(shots.indexOf(shot), shots.length, this.turned), t)
    return evaluated
  }

  /** Whether to wait for what is still loading. Not while things move, and never for long. */
  private waits(): boolean {
    if (this.live || this.late) return false
    this.late = this.waiting > 0 && performance.now() - this.waiting > PATIENCE
    return !this.late
  }

  /**
   * Prepares a shot that may be new. Null while it cannot be drawn without holding up the page. Every call then
   * takes one more step: devices are built one at a time, and shaders compile in the background.
   */
  private rehearse({ shot, t }: { shot: Shot; t: number }): Prepared | null {
    const complete = this.stage(shot).furnish(shot) && this.layers.ready(shot)
    if (!complete && this.waits()) {
      this.media.cue(this.enter(shot, t))
      return null
    }
    const prepared = this.prepareStage(shot, t)
    this.pipeline.expect(prepared.frame.shot)
    const shaders = prepared.stage.shaders(this.renderer)
    if (complete && !this.media.loading) this.late = false
    else if (this.waits()) return null
    this.compiling = shaders.done ? null : shaders
    return this.compiling ? null : prepared
  }

  /** False when the moment cannot be drawn yet. */
  private drawRealtime(): boolean {
    const at = this.locate()
    if (!at) return true
    this.media.beginFrame(this.view.time)
    if (this.returning && at.from.t < at.from.shot.duration / 2) this.turned = !this.turned
    this.returning = !!at.to && this.project?.shots.length === 1
    const first = this.rehearse(at.from)
    if (!first || (at.to && !this.rehearse(at.to))) return false
    if (this.resized) this.fit(this.size.width, this.size.height, true)
    const draw = ({ stage, frame }: Prepared, out: THREE.WebGLRenderTarget | null) => {
      stage.bakeShadow(this.renderer, stage.shadow.samples ? 4 : 8)
      this.pipeline.finish(this.pipeline.renderBase(stage, frame), frame, out)
    }
    if (at.to && at.transition) {
      // Stages share their lights, so each is set right before it is drawn.
      draw(this.prepareStage(at.from.shot, at.from.t), this.pipeline.side(0))
      draw(this.prepareStage(at.to.shot, at.to.t), this.pipeline.side(1))
      this.pipeline.mixSides(at.transition, at.mix, null)
    } else {
      draw(first, this.falling && this.paper.after(this.falling))
      const next = this.media.playing && this.project && upcoming(this.project, at.from.index)
      if (next && next.at - at.from.t < CUE) {
        this.media.cue(this.enter(next.shot, 0))
        const ready = next.shot.id !== at.from.shot.id && this.rehearse({ shot: next.shot, t: 0 })
        // A shot that was not on screen for a while let go of its shadow maps. It gets one of the two back per frame.
        if (ready) {
          ready.stage.bakeShadow(this.renderer, ready.stage.shadow.samples ? 4 : 8, 12)
          this.renderer.setRenderTarget(null)
        }
        // It has until then. This shot goes on meanwhile.
        this.compiling = null
      }
    }
    return true
  }

  /** Adds `n` samples to the idle image and shows it once it beats the realtime frame. */
  private refine(n: number) {
    const at = this.locate()
    if (!at || at.to) {
      this.refined = Number.POSITIVE_INFINITY
      return
    }
    const { stage, frame } = this.prepareStage(at.from.shot, at.from.t)
    if (this.refined === 0) this.pipeline.beginAccumulation(true)
    stage.bakeShadow(this.renderer, 8)
    const total = this.options.refine ?? 64
    this.addSamples(stage, frame, n, this.refined, total)
    this.refined += n
    if (this.refined >= Math.min(FADE_FROM, total)) this.pipeline.finish(this.average(), frame, null, true)
  }

  /** The picture so far. A few samples are worse than the realtime one, so they take over from it bit by bit. */
  private average(): THREE.Texture {
    const total = this.options.refine ?? 64
    const fade = 1 - (this.refined - FADE_FROM) / (Math.min(FADE_TO, total) - FADE_FROM + 1e-6)
    return this.pipeline.accumulated(this.refined >= total ? 0 : THREE.MathUtils.clamp(fade, 0, 1))
  }

  private addSamples(stage: Stage, frame: FrameInfo, n: number, from: number, total: number) {
    for (let i = from; i < from + n; i++) {
      const sample = this.pipeline.sampleAt(i, total, frame.shot.focus.blades)
      stage.lightSample(i, total, sample.light)
      this.pipeline.addSample(stage, frame, sample, lensGap(total))
    }
    stage.endSamples()
  }

  /** Files these shots show that could not be loaded, so their places are empty. */
  missing(shots: readonly Shot[]): Asset[] {
    return this.media.missing(shots)
  }

  /** Asks for them again. An export does so by itself before it starts, and nothing may appear halfway through one. */
  retryMedia() {
    if (this.offline) return
    this.media.retry()
    this.pipeline.invalidateBackground()
    this.invalidate()
  }

  /* ------------------------------------------------------------- offline */

  /**
   * Waits for every module, font and texture the given shots need. An export asks `again` for what could not be loaded,
   * because it would be empty in the file. Only at its start, since that also forgets what is missing. `signal` ends the
   * waiting: from then on the engine is somebody else's, and nothing may be set up in it any more.
   */
  async prepare(
    shots: readonly Shot[] = this.project?.shots ?? [],
    again = this.offline,
    signal?: AbortSignal,
  ): Promise<void> {
    if (again) this.media.retry()
    const parts = shots.map((s) => Promise.all([Stage.load(s), this.layers.prepare(s)]))
    await unlessAborted(Promise.all(parts), signal)
    const shaders: Promise<void>[] = []
    for (const s of shots) {
      const { stage, frame } = this.prepareStage(s, 0)
      this.media.cue(frame.shot)
      this.pipeline.expect(frame.shot, this.offline)
      shaders.push(stage.shaders(this.renderer).finished())
      await breathe()
      signal?.throwIfAborted()
    }
    await unlessAborted(Promise.all([this.media.settled(), filesLoaded(), ...shaders]), signal)
  }

  /**
   * Loads a shot and answers where parts of its screens are `t` seconds in.
   * The view stays where it is, so nobody sees the shot come and go.
   */
  async survey(shot: Shot, t = 0): Promise<Engine['region']> {
    await this.prepare([shot])
    return (deviceId, ...part) => {
      const device = shot.devices.find((d) => d.id === deviceId)
      const { stage } = this.prepareStage(shot, t)
      // The stage may be the one on show, which is somewhere else in time.
      this.invalidate()
      return (device && stage.region(device, ...part)) ?? null
    }
  }

  /** Takes over the engine for export. The preview resumes when the returned function is called. */
  beginOffline(width: number, height: number, { project, canvas = true }: TakeoverOptions = {}) {
    if (this.offline) throw new Error('Another export is still running')
    this.offline = true
    this.land()
    cancelAnimationFrame(this.raf)
    this.raf = 0
    const { width: w, height: h } = this.size
    const before = { project: this.project, view: this.view, size: [w, h] as const }
    /** The finished picture stays on the canvas all the while, unless a change is still waiting for its frame. */
    const kept = !canvas && !this.dirty && !this.retouched && this.refined >= (this.options.refine ?? 64)
    this.intact = false
    if (project) this.show(project)
    this.media.setOffline(true)
    this.fit(Math.round(width), Math.round(height), canvas)
    return () => {
      const { queued } = this
      this.queued = {}
      this.offline = false
      this.media.setOffline(false)
      const next = queued.project ?? before.project
      if (next) this.show(next)
      this.view = queued.view ?? before.view
      const [width, height] = queued.size ?? before.size
      this.size = { width, height }
      this.resized = true
      const at = this.locate()
      // Back to the moment on show, or things would be looked for where the last frame of the job had them. That also
      // keeps the shadows of this shot over those of the shots that were only borrowed.
      if (at) this.prepareStage(at.from.shot, at.from.t)
      if (kept && !queued.project && !queued.view && !queued.size) this.dirty = false
      else this.invalidate()
    }
  }

  /** True while an export or a still owns the engine. Changes made meanwhile are applied when it ends. */
  get busy() {
    return this.offline
  }

  /** The frame under the front layers, valid after rendering a tiled frame. */
  get underLayers(): THREE.Texture {
    return this.pipeline.underLayers
  }

  /** Loads the exact video frames a moment shows. Await it before `render`. */
  async seek(view: View): Promise<void> {
    this.view = view
    const at = this.locate()
    const sides = at ? [at.from, ...(at.to ? [at.to] : [])] : []
    await Promise.all(sides.map(({ shot, t }) => this.media.seek(this.enter(shot, t))))
    this.media.endMoment()
  }

  /** Draws one finished frame. Call between begin and end offline. */
  renderOffline(view: View, options: OfflineOptions) {
    for (const _ of this.render(view, options));
  }

  /**
   * `renderOffline` in small steps, one per sample, so an export can keep the
   * page responsive, show progress and stop early. Yields how far it is, 0..1.
   */
  *render(view: View, options: OfflineOptions): Generator<number> {
    this.view = view
    const at = this.locate()
    if (!at) return
    const { target = null } = options
    if (at.to && at.transition) {
      for (const k of this.expose(at.from, options, this.pipeline.side(0))) yield k / 2
      for (const k of this.expose(at.to, options, this.pipeline.side(1))) yield 0.5 + k / 2
      this.pipeline.mixSides(at.transition, at.mix, target)
    } else yield* this.expose(at.from, options, target)
  }

  private *expose(
    { shot, t }: Located['from'],
    { samples, shutter = 0, fps, directions = directionsFor(samples), tilePixels = TILE_PIXELS, onTile, onDraft }: OfflineOptions,
    out: THREE.WebGLRenderTarget | null,
  ): Generator<number> {
    const { pipeline, renderer } = this
    const { stage, frame } = this.prepareStage(shot, t)
    const open = samples > 1 ? (fps ? frame.shot.effects.shutter / 360 / fps : shutter) : 0
    if (!shadowMoves(shot, t, open)) while (stage.bakeShadow(renderer, 32, directions)) yield 0
    if (samples <= 1) {
      pipeline.finish(pipeline.renderBase(stage, frame), frame, out)
      return
    }
    const { width, height } = frame
    const tiles = planTiles(width, height, finishReach(frame.shot, width, height, samples), tilePixels, this.maxFrame)
    if (tiles.length === 1) {
      for (const k of this.gather(shot, t, samples, open)) {
        const { samples: n } = pipeline
        if (onDraft && n < samples && Number.isInteger(Math.log2(n))) {
          pipeline.finish(pipeline.accumulated(), frame, out, true)
          onDraft()
        }
        yield k
      }
      pipeline.finish(pipeline.accumulated(), frame, out, true)
      return
    }
    // Lens blur can carry an object into a tile that its bounds do not touch.
    const culled: THREE.Object3D[] = []
    stage.scene.traverse((o) => {
      if (o.frustumCulled) culled.push(o)
      o.frustumCulled = false
    })
    const oversize = onTile && Math.max(width, height) > this.maxFrame
    const piece = oversize ? makeTarget(4, 4, { type: THREE.UnsignedByteType }) : undefined
    try {
      if (glows(frame.shot)) {
        const k = Math.min(1, BLOOM_PROXY / Math.max(width, height))
        const w = Math.round(width * k)
        const h = Math.round(height * k)
        pipeline.setRegion({ width: w, height: h, x: 0, y: 0, w, h })
        for (const _ of this.gather(shot, t, samples, open)) yield 0
        pipeline.holdBloom(pipeline.accumulated(), frame)
      }
      for (const [i, { region, inner }] of tiles.entries()) {
        pipeline.setRegion(region)
        for (const k of this.gather(shot, t, samples, open)) yield (i + k) / tiles.length
        piece?.setSize(inner.w, inner.h)
        pipeline.finishTile(pipeline.accumulated(), frame, inner, piece)
        if (piece) onTile!(inner, piece)
      }
      pipeline.overlay(frame, out)
    } finally {
      piece?.dispose()
      for (const o of culled) o.frustumCulled = true
      pipeline.releaseBloom()
      pipeline.setRegion(null)
    }
  }

  /** Accumulates every sample of one moment for the current region. */
  private *gather(shot: Shot, t: number, samples: number, shutter: number): Generator<number> {
    const moving = shutter > 0 && (Object.keys(shot.tracks).length > 0 || shot.camera.shake > 0)
    // Shadows that move with the shutter get few light directions each. Taken together they cover the lamp.
    const each = Math.max(2, Math.ceil(directionsFor(samples) / samples))
    let current = this.prepareStage(shot, t)
    // Backdrops flow too slowly to blur while the shutter is open, so one picture of them serves every sample.
    const { time } = current.frame
    const written = this.layers.has(current.frame.shot, 'behind')
    this.pipeline.beginAccumulation()
    for (let i = 0; i < samples; i++) {
      if (moving) {
        const s = subSample(i, samples)
        current = this.prepareStage(shot, Math.max(0, t + (s.shutter - 0.5) * shutter))
        if (!written) current.frame.time = time
        current.stage.bakeShadow(this.renderer, each, directionsFor(samples), i * each)
      }
      this.addSamples(current.stage, current.frame, 1, i, samples)
      yield (i + 1) / samples
    }
  }

  /* ------------------------------------------------------------- queries */

  /** Hit test in canvas fractions, origin top-left. */
  pick(x: number, y: number): Pick | null {
    const at = this.locate()
    const stage = at && this.stages.get(at.from.shot.id)
    if (!stage) return null
    stage.camera.clearViewOffset()
    return stage.raycast(new THREE.Vector2(x * 2 - 1, 1 - y * 2))
  }

  /** World placement of a region on a device screen in the current shot. */
  region(deviceId: string, x: number, y: number, w: number, h: number): ScreenRegion | null {
    const shot = this.locate()?.from.shot
    const device = shot?.devices.find((d) => d.id === deviceId)
    return (device && this.stages.get(shot!.id)?.region(device, x, y, w, h)) ?? null
  }

  /** A screen of a device in the current shot, once the device is built. The first is the main one. */
  screen(deviceId: string, n = 0): ScreenSlot | undefined {
    const at = this.locate()
    return (at && this.stages.get(at.from.shot.id)?.screen(deviceId, n)) ?? undefined
  }

  /** How far standing on the ground raises a device above its place in the document, without animation. */
  lift(deviceId: string): number {
    const at = this.locate()
    return (at && this.stages.get(at.from.shot.id)?.lift(deviceId)) ?? 0
  }

  /** World position of a point on a device of the current shot, where the device is now. The point is one like `focus.point`. */
  worldPoint(deviceId: string, point: Vec3): Vec3 | null {
    const at = this.locate()
    return (at && this.stages.get(at.from.shot.id)?.worldPoint(deviceId, point)) ?? null
  }

  /** Projects a world point to canvas fractions. */
  project2d(p: readonly [number, number, number]): { x: number; y: number; depth: number } | null {
    const at = this.locate()
    const stage = at && this.stages.get(at.from.shot.id)
    if (!stage) return null
    // Every sample looks past the pixel by a different fraction. What is drawn over the picture would tremble with it.
    if (stage.camera.view?.enabled) stage.camera.clearViewOffset()
    const v = new THREE.Vector3(...p).applyMatrix4(stage.camera.matrixWorldInverse)
    const depth = -v.z
    v.applyMatrix4(stage.camera.projectionMatrix)
    return { x: v.x * 0.5 + 0.5, y: 0.5 - v.y * 0.5, depth }
  }

  /** Framing data of the current shot, for camera tools. */
  framing() {
    const at = this.locate()
    const stage = at && this.stages.get(at.from.shot.id)
    if (!stage) return null
    const c = stage.camera
    return {
      radius: stage.radius,
      focusDistance: stage.focusDistance / stage.radius,
      position: c.position.toArray() as [number, number, number],
      aspect: c.aspect,
      fov: THREE.MathUtils.degToRad(c.fov),
      bounds: { min: stage.bounds.min.toArray(), max: stage.bounds.max.toArray() },
      /** Height of the ground. Unlike the bounds it stays put while devices are animated. */
      floor: stage.groundY,
    }
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    for (const s of this.stages.values()) s.dispose()
    this.pipeline.dispose()
    this.paper.dispose()
    this.layers.dispose()
    this.backdrop.dispose()
    this.environments.dispose()
    this.kit.dispose()
    this.media.dispose()
    this.renderer.dispose()
  }
}
