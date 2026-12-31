import type { Shot, Transition } from '@packshot/core'
import * as THREE from 'three'
import type { BackgroundPass, FrameInfo, LayersPass } from '../contracts'
import { setBackdrop } from '../lighting/backdrop'
import { pixelUniforms } from '../lighting/pixel'
import { wallLightUniforms } from '../lighting/wall-light'
import type { Stage } from '../stage'
import { filmUniforms, lensUniforms } from '../uniforms'
import { Fullscreen, atRest, makeTarget, seldom, wanted, wantedAtRest } from './fullscreen'
import { LensBlur, lensReach } from './lens-blur'
import { type SubSample, isPlenty, lensGap, subSample } from './sampling'
import {
  BLOOM_DOWN,
  BLOOM_PREFILTER,
  BLOOM_UP,
  COMPOSITE,
  COPY,
  FADE,
  GRADE,
  MIX_BLUR,
  SCREEN_BLUR,
  SMEAR,
  TRANSITION,
  UNDEVELOP,
} from './shaders'

const BLOOM_LEVELS = 7
/** Bloom always starts from this height, so its spread is a share of the frame and not of the pixels. */
const BLOOM_HEIGHT = 540
/** Largest screen-space blur radius, as a share of frame height. */
const MAX_SCREEN_BLUR = 0.12
/** Frames up to this many pixels get the smoothness of 4x MSAA in sub-samples too. Larger ones have finer edges and less memory to spare. */
const MAX_MSAA_PIXELS = 4.5e6
/** Backdrops are smooth: frames beyond this many pixels share a slightly smaller one. */
const MAX_BACKGROUND_PIXELS = 36e6
const TONES = { natural: 0, filmic: 1, punchy: 2, linear: 3, photo: 4 } as const
const TRANSITIONS = { cut: 0, fade: 1, dip: 2, blur: 3, slide: 4, zoom: 5 } as const

/** Size of the largest level of the glow. A ribbon of a frame would exceed `most`, the longest side of a texture. */
export function glowSize(frame: { width: number; height: number }, height: number, most: number): [number, number] {
  const width = Math.round((height * frame.width) / frame.height)
  return width > most ? [most, Math.max(1, Math.round((most * frame.height) / frame.width))] : [width, height]
}

/** JSON of a part of a document. Those never change in place, so each is written once and not per sample. */
function written(part: object): string {
  let text = texts.get(part)
  if (text === undefined) texts.set(part, (text = JSON.stringify(part)))
  return text
}
const texts = new WeakMap<object, string>()

const tex = (value: THREE.Texture | null = null) => ({ value })

/**
 * The window onto the frame that the working buffers hold. All of it by
 * default. Large exports develop one tile at a time. Pixels, origin bottom left.
 */
export interface Region {
  /** Size of the whole frame. */
  width: number
  height: number
  x: number
  y: number
  w: number
  h: number
}

export type Rect = Pick<Region, 'x' | 'y' | 'w' | 'h'>

/** Region as UV scale and offset. Shared by every pass that relates a tile to the frame. */
const uRegion = { value: new THREE.Vector4(1, 1, 0, 0) }

const screenBlur = (mode: number, fill = false) =>
  seldom(
    new Fullscreen(`#define MODE ${mode}\n${fill ? '#define FILL\n' : ''}${SCREEN_BLUR}`, {
      tColor: tex(),
      uTexel: { value: new THREE.Vector2() },
      uHeight: { value: 1 },
      uMaxRadius: { value: 40 },
      uTaps: { value: 40 },
      uShape: { value: new THREE.Vector4() },
      uAngle: { value: 0 },
      uAspect: { value: 1 },
      uRegion,
    }),
  )

const undevelop = (moving: boolean) =>
  new Fullscreen(`${moving ? '#define MOVING\n' : ''}${UNDEVELOP}`, { tInput: tex(), ...filmUniforms })

/** Scene over backdrop, with or without lens blur, shown at once or added to the running mean. */
const compositePass = (lens: LensBlur | null, mean: boolean) =>
  seldom(
    new Fullscreen(`${lens ? '#define LENS\n' : ''}${mean ? '#define MEAN\n' : ''}${COMPOSITE}`, {
      tBackground: tex(),
      tScene: tex(),
      uRegion,
      tPrevious: tex(),
      uWeight: { value: 1 },
      ...wallLightUniforms,
      ...filmUniforms,
      ...lens?.uniforms,
    }),
  )

/**
 * The image pipeline.
 *
 * Realtime path: scene (4x MSAA, HDR) → lens blur → composite → finish.
 * Accumulation path: many jittered scene renders averaged in float, which
 * yields true lens blur, motion blur, area shadows and reference-grade
 * antialiasing, then the same finish. Both share every other stage, so what
 * you frame is what you export.
 */
export class Pipeline {
  private w = 0
  private h = 0
  private region: Region = { width: 1, height: 1, x: 0, y: 0, w: 1, h: 1 }
  /** Bloom was measured on the whole frame and must survive until every tile is done. */
  private bloomHeld = false
  private msaa: THREE.WebGLRenderTarget
  private single: THREE.WebGLRenderTarget
  private background: THREE.WebGLRenderTarget
  private composite: THREE.WebGLRenderTarget
  /** The last realtime picture, shown until enough sub-samples have come in. */
  private held: THREE.WebGLRenderTarget
  private softened: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private lens = new LensBlur()
  private accum: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private linear: THREE.WebGLRenderTarget
  private graded: THREE.WebGLRenderTarget
  private finished: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  /** Both sides of a transition in one, before its second pass. */
  private joined: THREE.WebGLRenderTarget
  private bloomDown: THREE.WebGLRenderTarget[] = []
  private bloomUp: THREE.WebGLRenderTarget[] = []
  private count = 0
  /** Whether sub-samples cover every pixel at four points. */
  private multisampled = false
  private backgroundKey = ''

  private passes = {
    undevelop: undevelop(false),
    undevelopMoving: seldom(undevelop(true)),
    mean: compositePass(null, true),
    composite: compositePass(null, false),
    compositeLens: compositePass(this.lens, false),
    meanLens: compositePass(this.lens, true),
    screenBlur: { radial: screenBlur(1), directional: screenBlur(2), tilt: screenBlur(3) },
    screenFill: { radial: screenBlur(1, true), directional: screenBlur(2, true), tilt: screenBlur(3, true) },
    mixBlur: seldom(new Fullscreen(MIX_BLUR, { tSharp: tex(), tBlur: tex(), tMask: tex() })),
    fade: atRest(new Fullscreen(FADE, { tInput: tex(), tOther: tex(), uFade: { value: 0 } })),
    copy: seldom(new Fullscreen(COPY, { tInput: tex() })),
    prefilter: new Fullscreen(BLOOM_PREFILTER, {
      tInput: tex(),
      uTexel: { value: new THREE.Vector2() },
      uThreshold: { value: 0 },
    }),
    down: new Fullscreen(BLOOM_DOWN, { tInput: tex(), uTexel: { value: new THREE.Vector2() } }),
    up: new Fullscreen(BLOOM_UP, {
      tInput: tex(),
      tBase: tex(),
      uTexel: { value: new THREE.Vector2() },
      uRadius: { value: 0.85 },
    }),
    grade: new Fullscreen(GRADE, {
      tInput: tex(),
      tBloom: tex(),
      uResolution: { value: new THREE.Vector2() },
      uBloom: { value: 0 },
      uHalation: { value: 0 },
      uExposure: { value: 0 },
      uTone: { value: 0 },
      uContrast: { value: 0 },
      uSaturation: { value: 0 },
      uBalance: { value: new THREE.Vector2() },
      uVignette: { value: new THREE.Vector2() },
      uGrain: { value: new THREE.Vector2(0, 1) },
      uChromatic: { value: 0 },
      uSeed: { value: 0 },
      uRegion,
      uPlace: { value: new THREE.Vector4(1, 1, 0, 0) },
      uOrigin: { value: new THREE.Vector2() },
    }),
    transition: seldom(
      new Fullscreen(TRANSITION, {
        tFrom: tex(),
        tTo: tex(),
        uMix: { value: 0 },
        uType: { value: 1 },
        uColor: { value: new THREE.Color() },
        uAspect: { value: 1 },
      }),
    ),
    smear: seldom(new Fullscreen(SMEAR, { tJoined: tex(), uMix: { value: 0 }, uType: { value: 3 } })),
  }

  constructor(
    private renderer: THREE.WebGLRenderer,
    private backdrop: BackgroundPass,
    private layers: LayersPass,
  ) {
    const depth = () => new THREE.DepthTexture(4, 4, THREE.FloatType)
    const float = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType
    const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const
    this.msaa = makeTarget(4, 4, { samples: 4, depthBuffer: true, depthTexture: depth() })
    this.single = makeTarget(4, 4, { depthBuffer: true, depthTexture: depth() })
    this.background = makeTarget(4, 4)
    this.composite = makeTarget(4, 4)
    this.held = makeTarget(4, 4)
    this.softened = [makeTarget(4, 4, { count: 2 }), makeTarget(4, 4, { count: 2 })]
    this.accum = [makeTarget(4, 4, { type: float, ...nearest }), makeTarget(4, 4, { type: float, ...nearest })]
    this.linear = makeTarget(4, 4)
    const ldr = { type: THREE.UnsignedByteType } as const
    this.graded = makeTarget(4, 4, ldr)
    this.finished = [makeTarget(4, 4, ldr), makeTarget(4, 4, ldr)]
    this.joined = makeTarget(4, 4)
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.bloomDown.push(makeTarget(4, 4))
      this.bloomUp.push(makeTarget(4, 4))
    }
  }

  /** Has the passes for a realtime picture of `shot`, or for its sub-samples, compiled along with its scene. */
  expect(shot: Shot, samples = false) {
    const { composite, compositeLens, mean, meanLens } = this.passes
    const lens = usesLens(shot)
    if (lens) this.lens.expect(samples)
    if (samples) {
      wanted((lens ? meanLens : mean).material)
      wantedAtRest()
    } else wanted((lens ? compositeLens : composite).material)
  }

  /** Size of the finished frame. */
  setSize(w: number, h: number) {
    if (w === this.w && h === this.h) return
    this.w = w
    this.h = h
    // Buffers grow back when they are next drawn to, so unused ones hold no memory.
    for (const t of [this.msaa, this.single, this.graded, this.held, ...this.accum, ...this.finished, this.joined])
      t.setSize(4, 4)
    this.setRegion(null)
    this.backgroundKey = ''
  }

  /** Works on one window of the frame until told otherwise. `null` is the whole frame. */
  setRegion(region: Region | null) {
    const { w, h } = this
    const r = region ?? { width: w, height: h, x: 0, y: 0, w, h }
    this.region = r
    uRegion.value.set(r.w / r.width, r.h / r.height, r.x / r.width, r.y / r.height)
    this.count = 0
  }

  /** A working buffer, sized for the current region. */
  private buffer(target: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
    target.setSize(this.region.w, this.region.h)
    return target
  }

  /** Forget the cached backdrop, for example after its image loads. */
  invalidateBackground() {
    this.backgroundKey = ''
  }

  /** The backdrop always covers the whole frame, so blurs and layers behind the devices have no seams. */
  private drawBackground(frame: FrameInfo) {
    const { shot, time } = frame
    const { renderer: r, region } = this
    const { width, height } = region
    const limit = r.capabilities.maxTextureSize / Math.max(width, height)
    const k = Math.min(1, limit, Math.sqrt(MAX_BACKGROUND_PIXELS / (width * height)))
    const w = Math.round(width * k)
    const h = Math.round(height * k)
    const behind = this.layers.has(shot, 'behind')
    // The rim of a glass pane answers to the key light, seen from the camera.
    const pane = behind && shot.layers.some((l) => l.type === 'glass' && l.depth === 'behind')
    const light = pane ? `${written(shot.lighting)}|${shot.camera.yaw}` : ''
    const moment = behind ? `${time}|${written(shot.layers)}|${light}` : this.backdrop.animated(shot) ? time : ''
    const moves = shot.background.type === 'animated'
    const photo = shot.effects.tone === 'photo'
    const key = `${shot.id}|${written(shot.background)}|${w}x${h}|${photo}|${moment}`
    if (key === this.backgroundKey) return
    filmUniforms.uPhoto.value = photo ? 1 : 0
    // Colours that somebody picked are exact with every curve. A film of light only follows the photo curve.
    const exact = photo || !moves
    const whole = w === frame.width && h === frame.height ? frame : { ...frame, width: w, height: h }
    this.background.setSize(w, h)
    this.backgroundKey = key
    if (!behind && !exact) return this.clearAndDraw(this.background, whole)
    const shared = region.w === w && region.h === h
    const spare = shared ? this.buffer(this.composite) : makeTarget(w, h)
    // Every step reads one buffer and writes the other. The last one has to end in `background`.
    const [a, b] = behind && exact ? [this.background, spare] : [spare, this.background]
    this.clearAndDraw(a, whole)
    if (behind) {
      r.setRenderTarget(b)
      this.layers.render(r, a.texture, whole, 'behind')
    }
    if (exact) {
      const pass = moves ? this.passes.undevelopMoving : this.passes.undevelop
      pass.uniforms.tInput.value = spare.texture
      pass.render(r, this.background)
    }
    if (!shared) spare.dispose()
  }

  private clearAndDraw(target: THREE.WebGLRenderTarget, frame: FrameInfo) {
    const r = this.renderer
    r.setRenderTarget(target)
    r.setClearColor(0x000000, 0)
    r.clear()
    this.backdrop.render(r, frame)
  }

  /**
   * Draws the scene and, if the shot asks for it, prepares its lens blur.
   * Returns the picture and whether the blur is to be blended in. A `sample`
   * looks through one point of the lens and leaves `gap` of the blur to the filter.
   */
  private expose(stage: Stage, frame: FrameInfo, sample?: SubSample, gap = 1): [THREE.WebGLRenderTarget, boolean] {
    const { renderer: r, region } = this
    const { w, h } = region
    const { focus } = frame.shot
    this.drawBackground(frame)
    setBackdrop(this.background.texture, uRegion.value, w, h)

    const cam = stage.camera
    const lens = usesLens(frame.shot)
    filmUniforms.uPhoto.value = frame.shot.effects.tone === 'photo' ? 1 : 0
    lensUniforms.uFocus.value.set(lens && sample ? focus.strength : 0, stage.focusRange, stage.focusDistance)
    if (sample) {
      const top = region.height - region.y - h
      cam.setViewOffset(region.width, region.height, region.x + sample.aa[0], top + sample.aa[1], w, h)
      // The aperture is measured in frames, clip space in regions.
      lensUniforms.uLens.value.set(
        (sample.lens[0] / cam.aspect) * (region.width / w),
        sample.lens[1] * (region.height / h),
      )
      pixelUniforms.uToMiddle.value.set(-sample.point[0], sample.point[1])
    } else {
      cam.clearViewOffset()
      lensUniforms.uLens.value.set(0, 0)
      pixelUniforms.uToMiddle.value.set(0, 0)
    }
    pixelUniforms.uPixel.value = 2 / h
    stage.beforeRender(r, this.background.texture, this.backgroundKey)
    const target = this.buffer(sample && !this.multisampled ? this.single : this.msaa)
    // Only the lens blur reads the depth, and resolving four samples of it is not free.
    target.resolveDepthBuffer = lens
    r.setRenderTarget(target)
    r.setClearColor(0x000000, 0)
    r.clear()
    r.render(stage.scene, cam)
    if (lens) {
      const view = {
        width: w,
        height: h,
        frameHeight: region.height,
        projection: cam.projectionMatrix,
        strength: focus.strength,
        range: stage.focusRange,
        distance: stage.focusDistance,
        blades: focus.blades,
      }
      this.lens.render(r, target, view, gap, sample?.shutter)
    }
    return [target, lens]
  }

  /** Renders one linear, composited realtime picture and returns its texture. */
  renderBase(stage: Stage, frame: FrameInfo): THREE.Texture {
    const [picture, lens] = this.expose(stage, frame)
    const pass = lens ? this.passes.compositeLens : this.passes.composite
    pass.uniforms.tBackground.value = this.background.texture
    pass.uniforms.tScene.value = picture.texture
    pass.render(this.renderer, this.buffer(this.composite))
    return this.composite.texture
  }

  /** The picture that `renderBase` made last. */
  get realtime(): THREE.Texture {
    return this.composite.texture
  }

  /* ------------------------------------------------------ accumulation */

  /** Starts a new average. With `hold`, the realtime picture drawn last stays around to fade from. */
  beginAccumulation(hold = false) {
    this.count = 0
    for (const t of this.accum) this.buffer(t)
    if (hold) [this.held, this.composite] = [this.composite, this.held]
  }

  /** Sub-sample `i` of `total`, spread the way this frame needs it. */
  sampleAt(i: number, total: number, blades = 0): SubSample {
    const small = this.region.w * this.region.h <= MAX_MSAA_PIXELS
    this.multisampled = small && !isPlenty(total)
    return subSample(i, total, blades, small && isPlenty(total))
  }

  /** Adds one sub-sample to the average. `gap` is the share of the lens it stands for. */
  addSample(stage: Stage, frame: FrameInfo, sample: SubSample, gap: number) {
    const [picture, lens] = this.expose(stage, frame, sample, gap)
    const [previous, next] = this.accum
    const pass = lens ? this.passes.meanLens : this.passes.mean
    this.count++
    pass.uniforms.tBackground.value = this.background.texture
    pass.uniforms.tScene.value = picture.texture
    pass.uniforms.tPrevious.value = previous.texture
    pass.uniforms.uWeight.value = 1 / this.count
    pass.render(this.renderer, next)
    this.accum.reverse()
  }

  /** Average so far, as a filterable texture. `fade` of it still comes from the picture that was held. */
  accumulated(fade = 0): THREE.Texture {
    const { fade: pass } = this.passes
    pass.uniforms.tInput.value = this.accum[0].texture
    pass.uniforms.tOther.value = this.held.texture
    pass.uniforms.uFade.value = fade
    pass.render(this.renderer, this.buffer(this.linear))
    return this.linear.texture
  }

  get samples() {
    return this.count
  }

  /* ------------------------------------------------------------ finish */

  /** Screen-space blur, bloom, grade and front layers. `out` null draws to the canvas. */
  finish(input: THREE.Texture, frame: FrameInfo, out: THREE.WebGLRenderTarget | null, high = false) {
    if (this.layers.has(frame.shot, 'front')) {
      this.graded.setSize(this.w, this.h)
      this.develop(input, frame, this.graded, high)
      this.overlay(frame, out)
    } else this.develop(input, frame, out, high)
  }

  /**
   * Develops the inner part of a tile into its place in the frame. `overlay`
   * completes the frame once all tiles are there. `piece` receives a second
   * copy at full size, for frames too large to exist as one texture.
   */
  finishTile(input: THREE.Texture, frame: FrameInfo, rect: Rect, piece?: THREE.WebGLRenderTarget) {
    const { graded } = this
    const { width, height } = this.region
    const { uPlace, uOrigin } = this.passes.grade.uniforms
    const k = this.w / width
    uPlace.value.set(rect.w / width, rect.h / height, rect.x / width, rect.y / height)
    graded.setSize(this.w, this.h)
    graded.viewport.set(rect.x * k, rect.y * k, rect.w * k, rect.h * k)
    this.develop(input, frame, graded, true)
    graded.viewport.set(0, 0, this.w, this.h)
    if (piece) {
      uOrigin.value.set(rect.x, rect.y)
      this.passes.grade.render(this.renderer, piece)
      uOrigin.value.set(0, 0)
    }
    uPlace.value.set(1, 1, 0, 0)
  }

  /** Draws the front layers over the graded frame. */
  overlay(frame: FrameInfo, out: THREE.WebGLRenderTarget | null) {
    const { renderer: r, graded, w, h } = this
    if (this.layers.has(frame.shot, 'front')) {
      r.setRenderTarget(out)
      this.layers.render(r, graded.texture, { ...frame, width: w, height: h }, 'front')
    } else {
      this.passes.copy.uniforms.tInput.value = graded.texture
      this.passes.copy.render(r, out)
    }
  }

  /** Measures bloom on a small picture of the whole frame and keeps it for the tiles that follow. */
  holdBloom(input: THREE.Texture, frame: FrameInfo) {
    this.bloom(this.soften(input, frame, true), frame.shot, true)
    this.bloomHeld = true
  }

  /** The graded frame before its front layers. Complete once every tile is finished. */
  get underLayers(): THREE.Texture {
    return this.graded.texture
  }

  releaseBloom() {
    this.bloomHeld = false
  }

  /** The radial, directional and tilt blurs, which only depend on where a pixel is in the frame. */
  private soften(input: THREE.Texture, { shot: { focus } }: FrameInfo, high: boolean): THREE.Texture {
    if (!focus.enabled || focus.mode === 'lens' || focus.strength <= 0) return input
    const { renderer: r, region } = this
    const [first, second] = this.softened
    const run = (pass: ReturnType<typeof screenBlur>, from: THREE.Texture, to: THREE.WebGLRenderTarget, taps: number) => {
      const u = pass.uniforms
      u.tColor.value = from
      u.uTexel.value.set(1 / region.w, 1 / region.h)
      u.uHeight.value = region.height
      u.uMaxRadius.value = region.height * MAX_SCREEN_BLUR
      u.uTaps.value = taps
      u.uShape.value.set(focus.centerX, 1 - focus.centerY, focus.size, focus.strength * 0.004)
      u.uAngle.value = THREE.MathUtils.degToRad(focus.angle)
      u.uAspect.value = region.width / region.height
      to.setSize(Math.ceil(region.w / 2), Math.ceil(region.h / 2))
      pass.render(r, to)
    }
    run(this.passes.screenBlur[focus.mode], input, first, high ? 96 : 48)
    run(this.passes.screenFill[focus.mode], first.texture, second, high ? 24 : 12)
    const m = this.passes.mixBlur.uniforms
    m.tSharp.value = input
    m.tBlur.value = second.textures[0]
    m.tMask.value = second.textures[1]
    const target = this.buffer(input === this.composite.texture ? this.linear : this.composite)
    this.passes.mixBlur.render(r, target)
    return target.texture
  }

  /** The realtime picture leaves out the largest level, which costs more than all others together. */
  private bloom(source: THREE.Texture, { effects }: Shot, high: boolean) {
    const { renderer: r, region } = this
    const levels = high ? BLOOM_LEVELS : BLOOM_LEVELS - 1
    let [bw, bh] = glowSize(region, high ? BLOOM_HEIGHT : BLOOM_HEIGHT / 2, r.capabilities.maxTextureSize)
    for (let i = 0; i < levels; i++) {
      this.bloomDown[i].setSize(bw, bh)
      this.bloomUp[i].setSize(bw, bh)
      bw = Math.max(1, Math.round(bw / 2))
      bh = Math.max(1, Math.round(bh / 2))
    }
    const [first] = this.bloomDown
    const pre = this.passes.prefilter.uniforms
    pre.tInput.value = source
    // Spread the taps over what one bloom pixel covers, so small highlights are never skipped.
    pre.uTexel.value.set(
      Math.max(1 / region.w, 1 / (3 * first.width)),
      Math.max(1 / region.h, 1 / (3 * first.height)),
    )
    pre.uThreshold.value = effects.bloom.enabled && effects.bloom.strength > 0 ? effects.bloom.threshold : 0.8
    this.passes.prefilter.render(r, first)
    for (let i = 1; i < levels; i++) {
      const src = this.bloomDown[i - 1]
      this.passes.down.uniforms.tInput.value = src.texture
      this.passes.down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height)
      this.passes.down.render(r, this.bloomDown[i])
    }
    const spread = 0.35 + effects.bloom.radius * 0.6
    let small = this.bloomDown[levels - 1]
    for (let i = levels - 2; i >= 0; i--) {
      const u = this.passes.up.uniforms
      u.tInput.value = small.texture
      u.tBase.value = this.bloomDown[i].texture
      u.uTexel.value.set(1 / small.width, 1 / small.height)
      // The largest level also stands in for the one that was left out.
      u.uRadius.value = high || i > 0 ? spread : spread * spread
      this.passes.up.render(r, this.bloomUp[i])
      small = this.bloomUp[i]
    }
  }

  /** Everything between the linear image and the front layers. */
  private develop(input: THREE.Texture, frame: FrameInfo, out: THREE.WebGLRenderTarget | null, high: boolean) {
    const { effects: fx } = frame.shot
    const { width, height } = this.region
    const source = this.soften(input, frame, high)
    if (glows(frame.shot) && !this.bloomHeld) this.bloom(source, frame.shot, high)

    const g = this.passes.grade.uniforms
    g.tInput.value = source
    g.tBloom.value = this.bloomUp[0].texture
    g.uResolution.value.set(width, height)
    g.uBloom.value = fx.bloom.enabled ? fx.bloom.strength * 2.2 : 0
    g.uHalation.value = fx.halation.enabled ? fx.halation.amount : 0
    g.uExposure.value = fx.exposure
    g.uTone.value = TONES[fx.tone]
    g.uContrast.value = fx.contrast
    g.uSaturation.value = fx.saturation
    g.uBalance.value.set(fx.temperature, fx.tint)
    g.uVignette.value.set(fx.vignette.enabled ? fx.vignette.amount : 0, 0.15 + fx.vignette.softness * 0.8)
    g.uGrain.value.set(fx.grain.enabled ? fx.grain.amount : 0, Math.max(0.5, (fx.grain.size * height) / 1080))
    g.uChromatic.value = fx.chromatic.enabled ? fx.chromatic.amount : 0
    g.uSeed.value = Math.floor(frame.time * 24) % 512
    this.passes.grade.render(this.renderer, out)
  }

  /** Off-screen target for one side of a transition. */
  side(i: 0 | 1): THREE.WebGLRenderTarget {
    this.finished[i].setSize(this.w, this.h)
    return this.finished[i]
  }

  mixSides(transition: Transition, mix: number, out: THREE.WebGLRenderTarget | null) {
    const u = this.passes.transition.uniforms
    u.tFrom.value = this.finished[0].texture
    u.tTo.value = this.finished[1].texture
    u.uMix.value = mix
    u.uType.value = TRANSITIONS[transition.type]
    // The mix runs on encoded colour, so keep the hex values as they are.
    u.uColor.value.set(transition.color).convertLinearToSRGB()
    u.uAspect.value = this.w / this.h
    if (transition.type !== 'blur' && transition.type !== 'zoom') return this.passes.transition.render(this.renderer, out)
    this.joined.setSize(this.w, this.h)
    this.passes.transition.render(this.renderer, this.joined)
    const { smear } = this.passes
    smear.uniforms.tJoined.value = this.joined.texture
    smear.uniforms.uMix.value = mix
    smear.uniforms.uType.value = u.uType.value
    smear.render(this.renderer, out)
  }

  dispose() {
    for (const t of [
      this.msaa,
      this.single,
      this.background,
      this.composite,
      this.held,
      ...this.softened,
      ...this.accum,
      this.linear,
      this.graded,
      ...this.finished,
      this.joined,
      ...this.bloomDown,
      ...this.bloomUp,
    ])
      t.dispose()
    const { screenBlur, screenFill, ...rest } = this.passes
    for (const p of [...Object.values(screenBlur), ...Object.values(screenFill), ...Object.values(rest)]) p.dispose()
    this.lens.dispose()
  }
}

export const usesLens = (shot: Shot) => shot.focus.enabled && shot.focus.mode === 'lens' && shot.focus.strength > 0

export const glows = ({ effects: { bloom, halation } }: Shot) =>
  (bloom.enabled && bloom.strength > 0) || (halation.enabled && halation.amount > 0)

/** How many pixels past its own edge a tile must know for finishing to be seamless. */
export function finishReach(shot: Shot, width: number, height: number, samples: number): number {
  const { focus, effects } = shot
  const lens = usesLens(shot) ? height * lensReach(lensGap(samples)) : 0
  const screen =
    focus.enabled && focus.mode !== 'lens' ? height * Math.min(MAX_SCREEN_BLUR, focus.strength * 0.004) : 0
  // The colour fringe is widest in the corners, at sqrt(0.5) * 0.5 * 0.06 of the frame.
  const fringe = effects.chromatic.enabled ? width * effects.chromatic.amount * 0.0215 : 0
  return Math.ceil(lens + screen + fringe) + 4
}
