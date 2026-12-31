import { rimOf } from './phone'
import { type Camera, type Frame, type Move, type Point, through } from './view'

/**
 * The move was photographed once, on yellow paper. For every other sheet the frames are dyed on the visitor's machine.
 * The last picture exists on every paper, so for each place on the sheet it is known what it looks like on the yellow
 * one and on the other. Both are peeled off that picture and laid on the sheet as each frame shows it, and whatever a
 * frame has of the first is replaced by as much of the second. Shadows, folds and soft edges stay as they are. The paper
 * also lights the room behind it, and that changes with it.
 */

const PICTURE_VERTEX = `#version 300 es
in vec2 place;
out vec2 at;
void main() {
  at = place;
  gl_Position = vec4(place.x * 2.0 - 1.0, 1.0 - place.y * 2.0, 0.0, 1.0);
}`
/** Part of the picture, as it is, in another colour of light, or in what the paper leaves of it in the room. */
const PICTURE = `#version 300 es
precision highp float;
in vec2 at;
uniform sampler2D picture;
uniform highp sampler2D room;
uniform vec3 gain;
/** From here to the same place in the last picture. Nought where the room does not matter. */
uniform vec4 last;
out vec4 colour;
void main() {
  vec3 light = pow(texture(picture, at).rgb, vec3(2.2)) * gain;
  // Lamps stay white, whatever falls on them.
  float lamp = smoothstep(0.6, 0.9, min(light.r, min(light.g, light.b)));
  if (last.x > 0.0) light *= mix(texture(room, at * last.xy + last.zw).rgb, vec3(1.0), lamp);
  colour = vec4(pow(light, vec3(1.0 / 2.2)), 1.0);
}`
const SHEET_VERTEX = `#version 300 es
in vec3 place;
in vec3 on;
uniform vec4 camera[3];
out vec3 seenAt;
out vec3 sheet;
void main() {
  vec4 p = vec4(place, 1.0);
  seenAt = vec3(dot(camera[0], p), dot(camera[1], p), dot(camera[2], p));
  sheet = on;
  gl_Position = vec4(2.0 * seenAt.x - seenAt.z, seenAt.z - 2.0 * seenAt.y, 0.0, seenAt.z);
}`
const SHEET = `#version 300 es
precision highp float;
in vec3 seenAt;
/** Across from -1 to 1, down from 0 to 1, and how many pixels its colour may reach over its edge. */
in vec3 sheet;
uniform sampler2D picture, yellow, other;
out vec4 colour;
vec3 light(vec3 c) { return pow(c, vec3(2.2)); }
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
void main() {
  vec3 seen = light(texture(picture, seenAt.xy / seenAt.z).rgb);
  vec2 at = vec2(sheet.x * 0.5 + 0.5, sheet.y);
  vec3 from = light(texture(yellow, at).rgb), to = light(texture(other, at).rgb);
  // As much light on it as there was in the last picture makes 1.
  float lit = dot(seen, from) / dot(from, from);
  vec3 rest = seen - lit * from;
  float paper = 1.0 - smoothstep(0.1, 0.24, length(rest) / (length(seen) + 0.01));
  // What stands in front of the sheet is grey or blue. At its edges only the yellow part of the mixture changes.
  float part = clamp((seen.r - seen.b) / max(from.r - from.b, 0.01), 0.0, dot(seen, LUMA) / dot(from, LUMA) * 1.15);
  vec3 dyed = mix(seen + min(part, 1.4) * (to - from), lit * to, paper);
  vec2 inside = vec2(1.0 - abs(sheet.x), 1.0 - sheet.y) / fwidth(sheet.xy) + sheet.z;
  colour = vec4(pow(max(dyed, 0.0), vec3(1.0 / 2.2)), clamp(min(inside.x, inside.y), 0.0, 1.0));
}`

const linear = (v: number) => (v / 255) ** 2.2
/** The peeled sheet: across and down. */
const [ACROSS, DOWN] = [96, 192]
/** Width at which the last pictures are read. */
const READ = 640
/** The light in the room is compared in cells: across, down, and every how many pixels. */
const ROOM = { across: 48, down: 30, step: 3 }
/** Next to the sheet the picture is mixed with it. This far from it, in shares of the picture, it no longer is. */
const CLEAR = 0.012
/** The outermost part of the sheet, which is mixed with what lies behind it. */
const EDGE = 0.965
/** The sheet is drawn a little too wide, so that its own edge can fade. */
const WIDER = 1.05
/**
 * Soft edges and packed colour carry the yellow a few pixels further. On the table less is left out, for wood is
 * yellow too.
 */
const REACH = { air: 4, table: 1.5 }
/** Pixels of a peeled sheet next to a hole that belong to it, across and down: gear in front is out of focus. */
const SOFT = [5, 5]
/** Dyed frames that are kept. */
const KEPT = 14

interface Vat {
  canvas: OffscreenCanvas
  gl: WebGL2RenderingContext
  picture: WebGLProgram
  sheet: WebGLProgram
  points: WebGLBuffer
}

/** One for all colours, made when the first is needed. */
let vat: Vat | null | undefined

function prepare(): Vat | null {
  const canvas = new OffscreenCanvas(1, 1)
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false })
  if (!gl) return null
  const link = (sources: [vertex: string, fragment: string], ...names: string[]) => {
    const program = gl.createProgram()
    sources.forEach((source, i) => {
      const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    })
    names.forEach((name, i) => gl.bindAttribLocation(program, i, name))
    gl.linkProgram(program)
    return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null
  }
  const picture = link([PICTURE_VERTEX, PICTURE], 'place')
  const sheet = link([SHEET_VERTEX, SHEET], 'place', 'on')
  if (!picture || !sheet) return null
  ;['picture', 'yellow', 'other', 'room'].forEach((name, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    for (const program of [picture, sheet]) {
      gl.useProgram(program)
      gl.uniform1i(gl.getUniformLocation(program, name), unit)
    }
  })
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  const points = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, points)
  return { canvas, gl, picture, sheet, points }
}

const pixels = (image: CanvasImageSource, width: number, height: number) => {
  const c = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  c.drawImage(image, 0, 0, width, height)
  return c.getImageData(0, 0, width, height).data
}

/** Whether a point lies within an outline. */
export function within([x, y]: Point, outline: Point[]): boolean {
  let inside = false
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline.at(i - 1)!
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
  })
  return inside
}

/** Fills what is not known in a line of numbers with what is known on both sides of it. Returns whether anything was. */
function bridge(data: Float32Array, known: Uint8Array, start: number, step: number, count: number): boolean {
  const have = Array.from({ length: count }, (_, i) => i).filter((i) => known[start + i * step])
  if (!have.length) return false
  let next = 0
  for (let i = 0; i < count; i++) {
    if (known[start + i * step]) continue
    while (next < have.length && have[next] < i) next++
    const [a, b] = [have[next - 1] ?? have[next], have[next] ?? have[next - 1]]
    const k = a === b ? 0 : (i - a) / (b - a)
    for (let c = 0; c < 3; c++) {
      const at = (n: number) => data[(start + n * step) * 3 + c]
      data[(start + i * step) * 3 + c] = at(a) + (at(b) - at(a)) * k
    }
  }
  return true
}

/** Takes away what is less than `reach` steps from a hole, in one direction. The rim of the sheet is no hole. */
function shrunk(from: Uint8Array, step: number, reach: number) {
  const row = (i: number) => (step === 1 ? Math.floor(i / ACROSS) : i % ACROSS)
  const onSheet = (i: number) => Math.abs((((i % ACROSS) + 0.5) / ACROSS) * 2 - 1) < EDGE
  return from.map((is, i) => {
    for (let n = -reach; is && n <= reach; n++) {
      const next = i + n * step
      if (next >= 0 && next < from.length && row(next) === row(i) && onSheet(next) && !from[next]) return 0
    }
    return is
  })
}

/** Closes all the holes in a table of colours: across first, then what is left between the lines. */
function fill(data: Float32Array, known: Uint8Array, across: number, down: number) {
  const rows = new Uint8Array(across * down)
  for (let y = 0; y < down; y++) if (bridge(data, known, y * across, 1, across)) rows.fill(1, y * across, (y + 1) * across)
  for (let x = 0; x < across; x++) bridge(data, rows, x, across, down)
}

/** A peeled sheet without the holes that the phone and the gear in front leave in it. Across it the light is even. */
function mend(data: Float32Array, known: Uint8Array): Uint8Array<ArrayBuffer> {
  fill(data, known, ACROSS, DOWN)
  const out = new Uint8Array(ACROSS * DOWN * 4)
  for (let i = 0; i < ACROSS * DOWN; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = c < 3 ? Math.round(data[i * 3 + c]) : 255
  return out
}

/** How the light in the room differs from one picture to the other, wherever neither of the `outlines` is. */
function compare([plain, other]: Uint8ClampedArray[], width: number, height: number, outlines: Point[][]) {
  const { across, down, step } = ROOM
  const sums = [plain, other].map(() => new Float32Array(across * down * 3))
  const known = new Uint8Array(across * down)
  const near: Point[] = [[0, 0], [-CLEAR, 0], [CLEAR, 0], [0, -CLEAR], [0, CLEAR]]
  const free = (x: number, y: number) => !outlines.some((outline) => near.some(([dx, dy]) => within([x + dx, y + dy], outline)))
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const from = (y * width + x) * 4
      if (plain[from + 2] > 230 || !free(x / width, y / height)) continue
      const cell = Math.floor((y / height) * down) * across + Math.floor((x / width) * across)
      known[cell] = 1
      for (let c = 0; c < 3; c++) {
        sums[0][cell * 3 + c] += linear(plain[from + c]) + 0.002
        sums[1][cell * 3 + c] += linear(other[from + c]) + 0.002
      }
    }
  }
  const change = sums[1].map((sum, i) => (known[Math.floor(i / 3)] ? sum / sums[0][i] : 0))
  fill(change, known, across, down)
  const out = new Float32Array(across * down * 4)
  const at = (x: number, y: number) => Math.min(down - 1, Math.max(0, y)) * across + Math.min(across - 1, Math.max(0, x))
  for (let i = 0; i < across * down; i++) {
    const [x, y] = [i % across, Math.floor(i / across)]
    const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => at(x + dx, y + dy)))
    for (let c = 0; c < 3; c++) out[i * 4 + c] = around.reduce((sum, n) => sum + change[n * 3 + c], 0) / around.length
  }
  return out
}

/** The roll and the foot of the phone in a frame. What is behind them moves with them, closely enough for light. */
function anchor({ sheet, body }: Frame) {
  const [left, top] = sheet[0]
  return { x: left, y: top, w: sheet.at(-1)![0] - left, h: Math.max(...body.map(([, y]) => y)) - top }
}

export class Dye {
  private readonly done = new Map<number, ImageBitmap>()
  /** The sheet as strips of triangles, each point with its place in the room and on the paper. */
  private readonly strips: Float32Array<ArrayBuffer>[]

  private constructor(
    private readonly peeled: [yellow: Uint8Array<ArrayBuffer>, other: Uint8Array<ArrayBuffer>],
    /** By how much the light of the paper changes, for the small picture of it on the back of the camera. */
    private readonly gain: number[],
    private readonly room: Float32Array<ArrayBuffer>,
    private readonly move: Move,
    private readonly vat: Vat,
  ) {
    const { sheet, under } = move.track
    const middle = (sheet.sides[0] + sheet.sides[1]) / 2
    const half = (sheet.sides[1] - sheet.sides[0]) / 2
    // The foot of the phone stands on it.
    const [, table] = move.track.phone[2]
    const strip = (line: [number, number][], v: (i: number) => number) =>
      new Float32Array(
        line.flatMap(([y, z], i) => {
          const reach = Math.abs(y - table) < 0.05 ? REACH.table : REACH.air
          return [-WIDER, WIDER].flatMap((u) => [middle + u * half, y, z, u, v(i), reach])
        }),
      )
    const leaves = sheet.line.findIndex(([y, z]) => y === under[0][0] && z === under[0][1])
    this.strips = [strip(under, () => move.along[leaves]), strip(sheet.line, (i) => move.along[i])]
  }

  /** Compares the last picture on yellow with the one on the other sheet. Null where pictures cannot be dyed. */
  static between(plain: CanvasImageSource, other: CanvasImageSource, move: Move): Dye | null {
    if (vat === undefined) vat = prepare()
    if (!vat) return null
    const { track, along, ratio, frames } = move
    const { sides, line } = track.sheet
    const [width, height] = [READ, Math.round(READ / ratio)]
    const see = through(track.cameras.at(-1)!)
    const pictures = [pixels(plain, width, height), pixels(other, width, height)]
    const phone = rimOf(frames.at(-1)!.body)
    const display = track.display.map(see)
    const sheets = pictures.map(() => new Float32Array(ACROSS * DOWN * 3))
    const seen = new Uint8Array(ACROSS * DOWN)
    for (let y = 0; y < DOWN; y++) {
      const v = (y + 0.5) / DOWN
      const after = Math.max(1, along.findIndex((a) => a >= v))
      const k = (v - along[after - 1]) / (along[after] - along[after - 1])
      const [h, z] = [0, 1].map((n) => line[after - 1][n] + (line[after][n] - line[after - 1][n]) * k)
      for (let x = 0; x < ACROSS; x++) {
        const u = ((x + 0.5) / ACROSS) * 2 - 1
        const at = see([sides[0] + ((u + 1) / 2) * (sides[1] - sides[0]), h, z])
        const [px, py] = [Math.floor(at[0] * width), Math.floor(at[1] * height)]
        if (px < 0 || py < 0 || px >= width || py >= height) continue
        const i = y * ACROSS + x
        const from = (py * width + px) * 4
        sheets.forEach((sheet, n) => sheet.set(pictures[n].subarray(from, from + 3), i * 3))
        const [r, g, b] = pictures[0].subarray(from, from + 3)
        const paper = r > 36 && b < r * 0.82 && g > r * 0.72 && g < r
        if (paper && Math.abs(u) < EDGE && !within(at, phone) && !within(at, display)) seen[i] = 1
      }
    }
    // Next to something that stands in front of the sheet the picture has a mixture of both.
    const known = shrunk(shrunk(seen, 1, SOFT[0]), ACROSS, SOFT[1])
    const light = pictures.map((picture) => {
      const [[x0, y0], , [x1, y1]] = display
      const c = [Math.floor(((x0 + x1) / 2) * width), Math.floor(((y0 + y1) / 2) * height)]
      const from = (c[1] * width + c[0]) * 4
      return [...picture.subarray(from, from + 3)].map(linear)
    })
    const gain = light[1].map((l, i) => Math.min(4, l / Math.max(light[0][i], 0.01)))
    const room = compare(pictures, width, height, [frames.at(-1)!.sheet, phone, display])
    return new Dye([mend(sheets[0], known), mend(sheets[1], known)], gain, room, move, vat)
  }

  of(i: number, image: ImageBitmap): ImageBitmap {
    const known = this.done.get(i)
    if (known) return known
    const { canvas, gl } = this.vat
    const { width, height } = image
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    gl.viewport(0, 0, width, height)
    gl.activeTexture(gl.TEXTURE0)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image)
    this.peeled.forEach((sheet, n) => {
      gl.activeTexture(gl.TEXTURE1 + n)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ACROSS, DOWN, 0, gl.RGBA, gl.UNSIGNED_BYTE, sheet)
    })
    gl.activeTexture(gl.TEXTURE3)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, ROOM.across, ROOM.down, 0, gl.RGBA, gl.FLOAT, this.room)
    const camera = this.move.track.cameras[i]
    const [here, last] = [anchor(this.move.frames[i]), anchor(this.move.frames.at(-1)!)]
    const [kx, ky] = [last.w / here.w, last.h / here.h]
    this.part([[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [kx, ky, last.x - here.x * kx, last.y - here.y * ky])
    this.sheet(camera)
    // The screen of the phone shows yellow of its own. The display of the camera shows the sheet.
    this.part(rimOf(this.move.frames[i].body))
    this.part(this.move.track.display.map(through(camera)), this.gain)
    const frame = canvas.transferToImageBitmap()
    this.done.set(i, frame)
    if (this.done.size > KEPT) this.forget([...this.done.keys()].reduce((a, b) => (Math.abs(a - i) > Math.abs(b - i) ? a : b)))
    return frame
  }

  private part(outline: Point[], gain = [1, 1, 1], last = [0, 0, 0, 0]) {
    const { gl, picture } = this.vat
    gl.useProgram(picture)
    gl.uniform3fv(gl.getUniformLocation(picture, 'gain'), gain)
    gl.uniform4fv(gl.getUniformLocation(picture, 'last'), last)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(outline.flat()), gl.STREAM_DRAW)
    gl.enableVertexAttribArray(0)
    gl.disableVertexAttribArray(1)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.drawArrays(gl.TRIANGLE_FAN, 0, outline.length)
  }

  private sheet(camera: Camera) {
    const { gl, sheet } = this.vat
    gl.useProgram(sheet)
    gl.uniform4fv(gl.getUniformLocation(sheet, 'camera'), camera)
    gl.enableVertexAttribArray(0)
    gl.enableVertexAttribArray(1)
    for (const strip of this.strips) {
      gl.bufferData(gl.ARRAY_BUFFER, strip, gl.STREAM_DRAW)
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0)
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, strip.length / 6)
    }
  }

  private forget(i: number) {
    this.done.get(i)?.close()
    this.done.delete(i)
  }

  dispose() {
    for (const i of this.done.keys()) this.forget(i)
  }
}
