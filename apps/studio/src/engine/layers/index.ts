import type { Layer, Shot } from '@packshot/core'
import * as THREE from 'three'
import { BICUBIC, Blur, MIN_SIGMA, type Region } from '../backgrounds/blur'
import type { FrameInfo, LayersPass, ModuleContext } from '../contracts'
import { Fullscreen, makeTarget, seldom } from '../pipeline/fullscreen'
import { fontReady, loadLayerFont } from './fonts'
import { createGlass } from './glass'
import { createImages } from './image'
import { BOX_VERTEX, ENCODE, Quad, boxUniforms } from './quad'
import { createText } from './text'

export { loadFont, measureText } from './fonts'
export { fitted, withFittedText } from './fit'
export { type LayerBox, type MeasureText, layerBounds } from './layout'

const COPY = /* glsl */ `
uniform sampler2D tInput;
void main() { outColor = texelFetch(tInput, ivec2(gl_FragCoord.xy), 0); }
`

const SOFT = /* glsl */ `
in vec2 vUv;
uniform sampler2D tInput;
uniform float uOpacity;
${BICUBIC}
${ENCODE}
void main() { outColor = encode(bicubic(tInput, vUv) * uOpacity); }
`

const texture = () => ({ value: null as THREE.Texture | null })
const RAD = Math.PI / 180

/** Blur slider to standard deviation in pixels. At 1 a headline has dissolved. */
const softness = (blur: number, height: number) => 0.07 * height * blur ** 1.5
const frosting = (frost: number, height: number) => 0.05 * height * frost ** 1.5

/** Text, liquid glass and pictures over or under the devices, in document order. */
export function createLayers({ media, invalidate }: ModuleContext): LayersPass {
  const text = createText()
  const images = createImages()
  const glass = createGlass()
  const copy = seldom(new Fullscreen(COPY, { tInput: texture() }))
  const soft = new Quad(BOX_VERTEX, SOFT, {
    ...boxUniforms(),
    tInput: texture(),
    uOpacity: { value: 1 },
    uEncode: { value: 0 },
  })
  const blur = new Blur()
  /** The picture so far. Glass cannot read the target it draws to, so shots with glass are built here. */
  const work = makeTarget(4, 4)
  /** What a pane of glass sees: a copy of `work` around it. */
  const under = makeTarget(4, 4)
  /** One layer by itself, on its way to being blurred. */
  const alone = makeTarget(4, 4)

  const half = new THREE.Vector2()
  const region: Region = { x0: 0, y0: 0, x1: 1, y1: 1 }

  const drawn = (l: Layer, depth: Layer['depth']) =>
    l.visible &&
    l.depth === depth &&
    l.opacity > 0 &&
    (l.type !== 'image' || !!l.assetId) &&
    (l.type !== 'text' || !!l.text.trim())

  /** Shared placement of every layer: centre, rotation and frame size. */
  const place = (u: ReturnType<typeof boxUniforms>, l: Layer, { width, height }: FrameInfo) => {
    // Aligned text hangs from its anchor on one side, everything else is centred on it.
    const hang = l.type === 'text' ? { left: half.x, center: 0, right: -half.x }[l.align] : 0
    u.uFrame.value.set(width, height)
    u.uCenter.value.set(l.x * width + hang, l.y * height)
    u.uHalf.value.copy(half)
    u.uTurn.value.set(Math.cos(l.rotation * RAD), Math.sin(l.rotation * RAD))
  }

  /** Bounds of the placed box plus `pad` pixels, in UV. */
  const cover = (u: ReturnType<typeof boxUniforms>, pad: number, { width, height }: FrameInfo) => {
    const [cos, sin] = [Math.abs(u.uTurn.value.x), Math.abs(u.uTurn.value.y)]
    const w = cos * half.x + sin * half.y + pad
    const h = sin * half.x + cos * half.y + pad
    const { x, y } = u.uCenter.value
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    region.x0 = clamp((x - w) / width)
    region.x1 = clamp((x + w) / width)
    region.y0 = clamp(1 - (y + h) / height)
    region.y1 = clamp(1 - (y - h) / height)
    return region.x1 > region.x0 && region.y1 > region.y0
  }

  const scissor = (t: THREE.WebGLRenderTarget) => {
    const x = Math.floor(region.x0 * t.width)
    const y = Math.floor(region.y0 * t.height)
    t.scissorTest = true
    t.scissor.set(x, y, Math.ceil(region.x1 * t.width) - x, Math.ceil(region.y1 * t.height) - y)
  }

  /** Draws a text or image layer over the current target. */
  const flat = (
    renderer: THREE.WebGLRenderer,
    pass: typeof text | typeof images,
    l: Layer,
    frame: FrameInfo,
    encode: number,
    geometry?: THREE.BufferGeometry,
  ) => {
    const u = pass.uniforms
    place(u, l, frame)
    const sigma = softness(l.blur, frame.height)
    if (sigma < MIN_SIGMA) {
      u.uOpacity.value = l.opacity
      u.uEncode.value = encode
      pass.render(renderer, geometry)
      return
    }
    // The blur will hide any detail below a third of its radius, so skip drawing it.
    const scale = 1 / Math.max(1, Math.floor(sigma / 3))
    const w = Math.ceil(frame.width * scale)
    const h = Math.ceil(frame.height * scale)
    const pad = sigma * 3.5 + (l.type === 'text' ? u.uFrame.value.y * l.size * 0.5 : u.uPad.value)
    if (!cover(u, pad, frame)) return
    const target = renderer.getRenderTarget()
    u.uOpacity.value = 1
    u.uEncode.value = 0
    alone.setSize(w, h)
    alone.scissorTest = false
    renderer.setRenderTarget(alone)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    pass.render(renderer, geometry)
    const s = soft.uniforms
    s.tInput.value = blur.run(renderer, alone.texture, w, h, sigma * scale, { region })
    s.uFrame.value.copy(u.uFrame.value)
    s.uCenter.value.copy(u.uCenter.value)
    s.uTurn.value.copy(u.uTurn.value)
    s.uHalf.value.copy(half)
    s.uPad.value = pad
    s.uOpacity.value = l.opacity
    s.uEncode.value = encode
    renderer.setRenderTarget(target)
    soft.render(renderer)
  }

  const pane = (renderer: THREE.WebGLRenderer, l: Extract<Layer, { type: 'glass' }>, frame: FrameInfo, encode: number) => {
    const u = glass.uniforms
    const { width, height } = frame
    const own = softness(l.blur, height)
    glass.prepare(l, frame.shot, height, own, half)
    place(u, l, frame)
    if (!cover(u, u.uPad.value + u.uDepth.value, frame)) return
    under.setSize(width, height)
    scissor(under)
    copy.uniforms.tInput.value = work.texture
    copy.render(renderer, under)
    const sigma = frosting(l.frost, height) + own
    u.tUnder.value = under.texture
    u.uFrosted.value = sigma < MIN_SIGMA ? 0 : 1
    u.uEncode.value = encode
    if (u.uFrosted.value)
      u.tFrost.value = blur.run(renderer, under.texture, width, height, sigma, { decode: encode === 1, region })
    renderer.setRenderTarget(work)
    glass.render(renderer)
  }

  return {
    has: (shot, depth) => shot.layers.some((l) => drawn(l, depth)),

    render(renderer, input, frame, depth) {
      const { shot, width, height } = frame
      const out = renderer.getRenderTarget()
      const encode = depth === 'front' ? 1 : 0
      const layers = shot.layers.filter((l) => drawn(l, depth))
      const glazed = layers.some((l) => l.type === 'glass')
      if (glazed) {
        work.setSize(width, height)
        renderer.setRenderTarget(work)
      }
      copy.uniforms.tInput.value = input
      copy.render(renderer)

      for (const l of layers) {
        if (l.type === 'glass') pane(renderer, l, frame, encode)
        else if (l.type === 'image') {
          const entry = media.get(l.assetId, l.id)
          if (!entry?.ready) continue
          images.prepare(renderer, l, entry, shot, height, half)
          flat(renderer, images, l, frame, encode)
        } else if (fontReady(l, invalidate)) flat(renderer, text, l, frame, encode, text.prepare(l, width, height, half))
      }

      if (glazed) {
        copy.uniforms.tInput.value = work.texture
        copy.render(renderer, out)
      }
    },

    async prepare(shot: Shot) {
      const fonts = shot.layers.filter((l) => l.type === 'text').map(loadLayerFont)
      for (const l of shot.layers) if (l.type === 'image') media.get(l.assetId, l.id)
      await Promise.all(fonts)
    },

    ready: (shot) => shot.layers.every((l) => l.type !== 'text' || !drawn(l, l.depth) || fontReady(l, invalidate)),

    dispose() {
      for (const d of [text, images, glass, copy, soft, blur, work, under, alone]) d.dispose()
    },
  }
}
