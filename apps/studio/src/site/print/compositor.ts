import type { Vec3 } from '@packshot/core'
import type { Plates } from './plates'
import { finished } from './fence'
import {
  type Linear,
  type Panel,
  type Plane,
  type Projection,
  type View,
  clamp,
  inverseDepth,
  ontoPanel,
  ontoPlate,
} from './optics'
import { BODY, EXPOSE, GROUND, PRESENT, SHADOW, SHADOW_VERTEX, TRIANGLE } from './shaders'
import { type Solid, lampRays, shadowTriangles, skyRays, toLamp } from './shadow'

/** Something that stands on the paper. */
export interface Body {
  /** The part of the plates that shows it: left, bottom, right, top, from 0 to 1. */
  box: [number, number, number, number]
  /** The one or two planes its visible side is made of. A screen lies on the first. */
  planes: Plane[]
  screen?: Panel
}

/** A photograph taken apart: bodies from back to front, the paper under them and the lamp. */
export interface Still {
  view: View
  bodies: Body[]
  /** What throws a shadow. Two at most. */
  solids: Solid[]
  ground: number
  /** Slopes below the horizon between which the paper melts into the backdrop. */
  horizon: [number, number]
  lamp: { elevation: number; softness: number; share: number }
}

export interface Focus {
  strength: number
  /** Distance to the plane in focus, in world units. */
  distance: number
  range: number
}

export interface Frame {
  view: View
  /** Width over height. */
  aspect: number
  focus: Focus
}

/** Strength of the shadow and of the shade at the contact. The defaults of a shot. */
const SHADE = [0.55, 0.6]
const SHADOW_SIZE = 1024
const TAPS = 72
const QUICK_TAPS = 22
/** Milliseconds a picture may take while something moves. */
const BUDGET = 14
/** Milliseconds for one strip of a picture that is finished in steps. */
const STRIP = 24

interface Target {
  texture: WebGLTexture
  buffer: WebGLFramebuffer
  width: number
  height: number
}

/** A program and where its inputs are. */
interface Pass {
  program: WebGLProgram
  places: Map<string, WebGLUniformLocation | null>
}

type Uniform = number | readonly number[] | readonly Projection[] | readonly Linear[]

/**
 * Draws a photograph from its parts, for any light, paper, focus and screen,
 * without the 3D engine. It needs a few small pictures and answers within a
 * frame on a phone.
 */
export class Compositor {
  /** Milliseconds the finished picture takes on this machine. */
  cost = Infinity
  readonly gl: WebGL2RenderingContext
  private passes = new Map<string, Pass>()
  private pass!: Pass
  private corners: WebGLBuffer
  private hulls: WebGLBuffer
  private shadow: Target
  private plate: Target | null = null
  private frame: Target | null = null
  private screen: WebGLTexture
  private margin: [number, number] = [0, 0]
  private black: WebGLTexture
  private pictures = new Map<TexImageSource, WebGLTexture>()
  private still!: Still
  private plates!: Plates
  private paper: Linear = [1, 1, 1]
  private azimuth = 0
  private stale = { light: true, sky: true, paper: true }

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' })
    if (!gl) throw new Error('No WebGL 2')
    this.gl = gl
    gl.getExtension('EXT_color_buffer_float')
    gl.getExtension('EXT_color_buffer_half_float')
    this.corners = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    this.hulls = gl.createBuffer()
    this.shadow = this.target(SHADOW_SIZE, SHADOW_SIZE, gl.RGBA8, true)
    this.screen = this.texture()
    this.black = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  }

  /* ------------------------------------------------------------- contents */

  setStill(still: Still, plates: Plates) {
    this.still = still
    for (const t of this.pictures.values()) this.gl.deleteTexture(t)
    this.pictures.clear()
    this.plates = plates
    this.stale = { light: true, sky: true, paper: true }
  }

  /** `margin` is the empty rim around the picture, as a share of each side. */
  setScreen(picture: HTMLCanvasElement, margin: [number, number]) {
    const { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.screen)
    this.upload(picture, gl.SRGB8_ALPHA8)
    this.margin = margin
  }

  setPaper(color: string) {
    const n = Number.parseInt(color.slice(1), 16)
    this.paper = [16, 8, 0].map((shift) => {
      const c = ((n >> shift) & 255) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }) as Linear
    this.stale.paper = true
  }

  /** Degrees around the subject, from the camera and to the right. */
  setLight(azimuth: number) {
    const turned = ((azimuth % 360) + 360) % 360
    if (turned === this.azimuth) return
    this.azimuth = turned
    this.stale.light = true
  }

  /* -------------------------------------------------------------- drawing */

  /** Learns how quick this machine is, from a small picture. The first one also waits for the shaders. */
  async measure(frame: Frame) {
    const sample = 0.3
    for (let i = 0; i < 2; i++) {
      const start = performance.now()
      for (const _ of this.paint(frame, sample, TAPS));
      this.present()
      await finished(this.gl)
      this.cost = (performance.now() - start) / sample ** 2
    }
  }

  /** Whether the finished picture is quick enough to draw it while something moves. */
  get swift() {
    return this.cost < BUDGET
  }

  /** Whether pictures can follow each other fast enough to watch them as a film. */
  get steady() {
    return this.cost * this.ease ** 2 * (this.swift ? 1 : QUICK_TAPS / TAPS) < BUDGET * 3
  }

  /** How much smaller a quick picture is drawn, so that it keeps up. */
  private get ease() {
    return this.swift ? 1 : clamp(Math.sqrt((BUDGET * TAPS) / (this.cost * QUICK_TAPS)), 0.4, 1)
  }

  /** Draws at once, a little softer where that is what keeps up. */
  quick(frame: Frame) {
    for (const _ of this.paint(frame, this.ease, this.swift ? TAPS : QUICK_TAPS));
    this.present()
  }

  /** Works on the finished picture out of sight and shows it once it is done. Yields between steps. */
  *develop(frame: Frame): Generator<void> {
    yield* this.paint(frame, 1, TAPS, this.swift ? 1 : Math.ceil(this.cost / STRIP))
    this.present()
  }

  private *paint({ view, aspect, focus }: Frame, k: number, taps: number, strips = 1): Generator<void> {
    const { gl, still, canvas } = this
    this.expose()
    this.castShadows()
    const w = Math.max(1, Math.round(canvas.width * k))
    const h = Math.max(1, Math.round(canvas.height * k))
    if (this.frame?.width !== w || this.frame.height !== h) {
      this.release(this.frame)
      const deep = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float')
      this.frame = this.target(w, h, deep ? gl.RGBA16F : gl.SRGB8_ALPHA8)
    }
    const lens = {
      uFocus: [focus.strength, focus.distance, focus.range],
      uAspect: aspect,
      uHeight: h,
    }
    const { eye, right, up, forward } = view
    const step = Math.ceil(h / strips)
    for (let y = 0; y < h; y += step) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame.buffer)
      gl.viewport(0, 0, w, h)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(0, y, w, step)
      this.use('ground', TRIANGLE, GROUND, {
        ...lens,
        uTaps: Math.ceil(taps / 2),
        uEye: eye,
        uRays: [[right, up, forward]],
        uGround: still.ground,
        uPaper: this.paper,
        uArea: this.area,
        uShade: [...SHADE, still.lamp.share],
        uHorizon: still.horizon,
        uSurface: SURFACE,
        uLamp: toLamp(this.azimuth, still.lamp.elevation),
      })
      this.bind('tShadow', this.shadow.texture)
      this.triangle()
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      for (const { box, planes, screen } of still.bodies) {
        const places = planes.map((p) => ontoPlate(view, p, still.view))
        const depths = planes.map((p) => inverseDepth(view, p))
        this.use('body', TRIANGLE, BODY, {
          ...lens,
          uTaps: taps,
          uPlate: [places[0], places[1] ?? places[0]].map(columns),
          uInverse: [depths[0], depths[1] ?? depths[0]],
          uPlanes: planes.length,
          uPanel: [columns(screen ? ontoPanel(view, screen) : places[0])],
          uBox: box,
          uScreen: screen ? 1 : 0,
          uMargin: this.margin,
        })
        this.bind('tPlate', this.plate!.texture)
        this.bind('tScreen', screen ? this.screen : this.black, 1)
        this.triangle()
      }
      gl.disable(gl.BLEND)
      gl.disable(gl.SCISSOR_TEST)
      if (y + step < h) yield
    }
  }

  private present() {
    const { gl, canvas } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    this.use('present', TRIANGLE, PRESENT, {})
    this.bind('tFrame', this.frame!.texture)
    this.triangle()
  }

  /** Mixes the two plates on either side of the lamp and lights them with the paper. */
  private expose() {
    const { gl, plates, stale } = this
    if (this.plate && !stale.light && !stale.paper) return
    stale.paper = false
    const { lights, bounce, matte } = plates
    const at = (this.azimuth / 360) * lights.length
    const from = Math.floor(at) % lights.length
    const { width, height } = matte
    if (this.plate?.width !== width || this.plate.height !== height) {
      this.release(this.plate)
      this.plate = this.target(width, height, gl.SRGB8_ALPHA8, true)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.plate.buffer)
    gl.viewport(0, 0, width, height)
    const before = this.picture(lights[from], gl.SRGB8_ALPHA8)
    const after = this.picture(lights[(from + 1) % lights.length], gl.SRGB8_ALPHA8)
    const thrown = this.picture(bounce, gl.SRGB8_ALPHA8)
    const outline = this.picture(matte, gl.RGBA8)
    const white = adapted([1, 1, 1])
    this.use('expose', TRIANGLE, EXPOSE, {
      uMix: lights.length > 1 ? at - Math.floor(at) : 0,
      uGlow: adapted(this.paper).map((c, i) => c / white[i]),
    })
    this.bind('tFrom', before)
    this.bind('tTo', after, 1)
    this.bind('tMatte', outline, 2)
    this.bind('tBounce', thrown, 3)
    this.triangle()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.plate.texture)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  /** Centre and half extent of the shadow map: room for every shadow that can matter. */
  private get area(): Linear {
    const points = this.still.solids.flat()
    const range = (axis: 0 | 1 | 2) => {
      const values = points.map((p) => p[axis])
      return [Math.min(...values), Math.max(...values)]
    }
    const [x, y, z] = [range(0), range(1), range(2)]
    const reach = Math.max(x[1] - x[0], z[1] - z[0]) / 2 + (y[1] - this.still.ground) * 2.2 + 0.3
    return [(x[0] + x[1]) / 2, (z[0] + z[1]) / 2, reach]
  }

  /** Lamp in red and green, sky in blue and alpha, a channel for each solid. */
  private castShadows() {
    const { gl, still, stale } = this
    if (!stale.light && !stale.sky) return
    const { elevation, softness } = still.lamp
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.buffer)
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE)
    gl.clearColor(0, 0, 0, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    this.use('shadow', SHADOW_VERTEX, SHADOW, { uArea: this.area })
    const cast = (rays: Vec3[], channel: number) => {
      const mask = (i: number) => channel + i
      gl.colorMask(channel === 0, channel === 0, channel === 2, channel === 2)
      gl.clear(gl.COLOR_BUFFER_BIT)
      still.solids.forEach((solid, i) => {
        const triangles = shadowTriangles(solid, rays, still.ground)
        gl.colorMask(mask(i) === 0, mask(i) === 1, mask(i) === 2, mask(i) === 3)
        gl.bindBuffer(gl.ARRAY_BUFFER, this.hulls)
        gl.bufferData(gl.ARRAY_BUFFER, triangles, gl.STREAM_DRAW)
        gl.enableVertexAttribArray(0)
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
        gl.drawArrays(gl.TRIANGLES, 0, triangles.length / 2)
      })
    }
    if (stale.light) cast(lampRays(this.azimuth, elevation, softness), 0)
    if (stale.sky) cast(skyRays(), 2)
    gl.colorMask(true, true, true, true)
    gl.disable(gl.BLEND)
    gl.bindTexture(gl.TEXTURE_2D, this.shadow.texture)
    gl.generateMipmap(gl.TEXTURE_2D)
    stale.light = stale.sky = false
  }

  /* ------------------------------------------------------------- plumbing */

  private texture() {
    const { gl } = this
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return t
  }

  private target(width: number, height: number, format: number, mipmaps = false): Target {
    const { gl } = this
    const texture = this.texture()
    gl.texStorage2D(gl.TEXTURE_2D, mipmaps ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1, format, width, height)
    if (mipmaps) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    const buffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { texture, buffer, width, height }
  }

  private release(target: Target | null) {
    if (!target) return
    this.gl.deleteTexture(target.texture)
    this.gl.deleteFramebuffer(target.buffer)
  }

  private upload(source: TexImageSource, format: number) {
    const { gl } = this
    gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    const fine = gl.getExtension('EXT_texture_filter_anisotropic')
    if (fine) gl.texParameteri(gl.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, 8)
  }

  /** Plates go to the GPU when the light first needs them. */
  private picture(image: TexImageSource, format: number) {
    let t = this.pictures.get(image)
    if (!t) {
      const { gl } = this
      t = this.texture()
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      this.pictures.set(image, t)
    }
    return t
  }

  private use(name: string, vertex: string, fragment: string, uniforms: Record<string, Uniform>) {
    this.pass = this.passes.get(name) ?? this.build(name, vertex, fragment)
    this.gl.useProgram(this.pass.program)
    for (const [key, value] of Object.entries(uniforms)) this.set(key, value)
  }

  private build(name: string, vertex: string, fragment: string): Pass {
    const { gl } = this
    const program = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.bindAttribLocation(program, 0, 'corner')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Could not build the ${name} pass`)
    const pass = { program, places: new Map() }
    this.passes.set(name, pass)
    return pass
  }

  private place(name: string) {
    const { program, places } = this.pass
    let at = places.get(name)
    if (at === undefined) places.set(name, (at = this.gl.getUniformLocation(program, name)))
    return at
  }

  private set(name: string, value: Uniform) {
    const { gl } = this
    const at = this.place(name)
    if (typeof value === 'number') {
      if (COUNTS.has(name)) gl.uniform1i(at, value)
      else gl.uniform1f(at, value)
      return
    }
    const flat = value.flat(2) as number[]
    if (MATRICES.has(name)) gl.uniformMatrix3fv(at, false, flat)
    else if (flat.length % 3 === 0) gl.uniform3fv(at, flat)
    else if (flat.length === 2) gl.uniform2fv(at, flat)
    else gl.uniform4fv(at, flat)
  }

  private bind(name: string, texture: WebGLTexture, unit = 0) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(this.place(name), unit)
    gl.activeTexture(gl.TEXTURE0)
  }

  private triangle() {
    const { gl } = this
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/** Brightness and sheen of matte paper under the softbox, measured on renders. */
const SURFACE: [number, number] = [0.955, 0.006]

/** Eyes adapt, so dark and strongly coloured paper lights more than its share. From `engine/lighting/room.ts`. */
function adapted([r, g, b]: Linear): Linear {
  const k = ((0.2126 * r + 0.7152 * g + 0.0722 * b + 0.02) / 0.86) ** -0.35 / 0.84
  return [r * k, g * k, b * k]
}

const COUNTS = new Set(['uTaps', 'uPlanes'])
const MATRICES = new Set(['uRays', 'uPlate', 'uPanel'])

/** WebGL wants matrices by column. */
const columns = ([a, b, c]: Projection): Projection => [
  [a[0], b[0], c[0]],
  [a[1], b[1], c[1]],
  [a[2], b[2], c[2]],
]
