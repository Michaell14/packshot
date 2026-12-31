import { PANELS, type ScreenPicture } from '../print/screen'
import { panelOf } from './phone'
import { sizeOf } from './picture'
import { onPage, type Point, projection, type Rect } from './view'

/**
 * The visitor's app on the phone of the film. It is laid on every frame in the pixels of that frame, so it is as sharp or
 * as soft as the phone around it. What the film then does with the frame, it does with both.
 */

const VERTEX = `#version 300 es
in vec2 place;
/** From the panel to the part of the frame that is drawn. */
uniform mat3 lay;
/** Share of the picture that is a clear rim, on each side. */
uniform vec2 rim;
out vec2 at;
void main() {
  at = place;
  gl_Position = vec4(lay * vec3((place - rim) / (1.0 - 2.0 * rim), 1.0), 0.0).xywz;
}`
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
uniform sampler2D app;
uniform vec3 shine;
out vec4 colour;
void main() {
  vec4 seen = texture(app, at);
  vec3 light = pow(seen.rgb / max(seen.a, 0.004), vec3(2.2)) + shine;
  colour = vec4(pow(min(light, 1.0), vec3(1.0 / 2.2)), 1.0) * seen.a;
}`

/** Clear pixels around what is drawn, for its soft edge. */
const AROUND = 4

/** Red, green and blue from 0 to 1, as amounts of light. */
type Light = [number, number, number]

/** The left half of the cutout for the camera, which has no lens in it: its middle and its size, in fractions of the panel. */
const HOLE = (({ width, height, camera }) => ({
  at: [0.5 - camera.width / 4 / width, (camera.top + camera.height / 2) / height],
  size: [camera.width / 4 / width, camera.height / 3 / height],
}))(PANELS.phone)

/** One for every screenshot there will be, made for the first. Null where there is no WebGL. */
let worn: Worn | null | undefined

export function wornWith(cut: ScreenPicture): Worn | null {
  if (worn === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2', { antialias: false })
    worn = gl && new Worn(gl)
  }
  worn?.wear(cut)
  return worn
}

export class Worn {
  private cut: ScreenPicture | null = null
  private readonly shines = new WeakMap<object, Light>()
  private lay: WebGLUniformLocation | null = null
  private shine: WebGLUniformLocation | null = null
  private rim: WebGLUniformLocation | null = null
  /** Called when `lost` has changed. */
  onChange = () => {}

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.prepare()
    // A phone takes the memory back from pages that are not looked at.
    gl.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.onChange()
    })
    gl.canvas.addEventListener('webglcontextrestored', () => {
      this.prepare()
      this.upload()
      this.onChange()
    })
  }

  /** Nothing can be drawn until the browser gives the memory back. */
  get lost() {
    return this.gl.isContextLost()
  }

  wear(cut: ScreenPicture) {
    if (this.cut === cut) return
    this.cut = cut
    this.upload()
  }

  private prepare() {
    const { gl } = this
    const program = gl.createProgram()
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.bindAttribLocation(program, 0, 'place')
    gl.linkProgram(program)
    gl.useProgram(program)
    ;[this.lay, this.shine, this.rim] = ['lay', 'shine', 'rim'].map((name) => gl.getUniformLocation(program, name))
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }

  private upload() {
    const { gl, cut } = this
    if (!cut) return
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cut.canvas)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform2fv(this.rim, cut.margin)
  }

  /**
   * What the glass of the phone reflects in a picture of it. That adds to whatever is on the screen, and can be seen
   * where there is no light behind the glass.
   */
  shineIn(image: CanvasImageSource, body: Point[]): Light {
    const known = this.shines.get(image)
    if (known) return known
    const { width, height } = sizeOf(image)
    const panel = onPage(panelOf(body), { x: 0, y: 0, w: width, h: height })
    const [x, y, depth] = projection(panel).map(([a, b, c]) => a * HOLE.at[0] + b * HOLE.at[1] + c)
    const [w, h] = [(panel[1][0] - panel[0][0]) * HOLE.size[0], (panel[3][1] - panel[0][1]) * HOLE.size[1]]
    const c = new OffscreenCanvas(1, 1).getContext('2d')!
    c.drawImage(image, x / depth - w / 2, y / depth - h / 2, w, h, 0, 0, 1, 1)
    const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map((v) => (v / 255) ** 2.2)
    this.shines.set(image, [r, g, b])
    return [r, g, b]
  }

  /**
   * Draws it over a frame of this `size` in pixels that lies `on` the canvas. `body` is where the phone stands in the
   * frame. Up close the glass reflects nothing, and at the end of the move, where `far` is 1, all of `shine`.
   */
  draw(c: CanvasRenderingContext2D, body: Point[], size: { width: number; height: number }, on: Rect, shine: Light | null, far: number) {
    const { width, height } = size
    const { gl } = this
    const canvas = gl.canvas as HTMLCanvasElement
    const corners = onPage(panelOf(body), { x: 0, y: 0, w: width, h: height })
    const [xs, ys] = [0, 1].map((n) => corners.map((p) => p[n]))
    const [x, y] = [xs, ys].map((v) => Math.floor(Math.min(...v)) - AROUND)
    const [w, h] = [Math.ceil(Math.max(...xs)) + AROUND - x, Math.ceil(Math.max(...ys)) + AROUND - y]
    // It is as large as the largest phone so far, which is the one in the first picture.
    if (canvas.width < w) canvas.width = w
    if (canvas.height < h) canvas.height = h
    gl.viewport(0, canvas.height - h, w, h)
    const rows = projection(corners.map(([px, py]): Point => [((px - x) / w) * 2 - 1, 1 - ((py - y) / h) * 2]))
    gl.uniformMatrix3fv(this.lay, true, rows.flat())
    gl.uniform3f(this.shine, ...((shine ?? [0, 0, 0]).map((v) => v * far) as Light))
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    const [kx, ky] = [on.w / width, on.h / height]
    c.drawImage(canvas, 0, 0, w, h, on.x + x * kx, on.y + y * ky, w * kx, h * ky)
  }
}
