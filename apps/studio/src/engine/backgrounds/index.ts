import type { Background, Shot } from '@packshot/core'
import * as THREE from 'three'
import type { BackgroundPass, FrameInfo, ModuleContext } from '../contracts'
import type { MediaEntry } from '../media/media'
import { Fullscreen, makeTarget } from '../pipeline/fullscreen'
import { createAnimated } from './animated'
import { BICUBIC, Blur, MIN_SIGMA } from './blur'
import { createGradient } from './gradient'
import { createImage } from './image'

type Pass = Pick<Fullscreen<Record<string, THREE.IUniform>>, 'render'>

const SOLID = /* glsl */ `
uniform vec3 uColor;
void main() { outColor = vec4(uColor, 1.0); }
`

const PRESENT = /* glsl */ `
uniform sampler2D tInput;
${BICUBIC}
void main() { outColor = bicubic(tInput, vUv); }
`

/** Blur slider to standard deviation in pixels. The curve gives small values fine control. */
const spread = (b: Background, height: number) => (b.type === 'color' ? 0 : 0.1 * height * b.blur ** 1.5)

/** Backdrops, drawn in linear light behind the scene. */
export function createBackgrounds({ media }: ModuleContext): BackgroundPass {
  const solid = new Fullscreen(SOLID, { uColor: { value: new THREE.Color() } })
  const present = new Fullscreen(PRESENT, { tInput: { value: null as THREE.Texture | null } })
  const gradient = createGradient()
  const image = createImage()
  const animated = createAnimated()
  const blur = new Blur()
  const source = makeTarget(4, 4)
  let sourceKey = ''

  const picture = (shot: Shot): MediaEntry | undefined =>
    shot.background.type === 'image' ? media.get(shot.background.image.assetId, 'background') : undefined

  /** The program for this backdrop with its uniforms set, and the resolution it needs. */
  const select = ({ shot, width, height, time }: FrameInfo): { pass: Pass; scale: number } => {
    const b = shot.background
    const aspect = width / height
    if (b.type === 'gradient') {
      gradient.set(b, aspect)
      return { pass: gradient.pass, scale: 1 }
    }
    if (b.type === 'animated') return animated.set(b, width, height, time)
    const entry = picture(shot)
    if (entry?.ready) {
      image.set(b, entry, aspect)
      return { pass: image.pass, scale: 1 }
    }
    solid.uniforms.uColor.value.set(b.color).multiplyScalar(b.brightness)
    return { pass: solid, scale: 1 }
  }
  return {
    render(renderer, frame) {
      const { shot, width, height, time } = frame
      if (shot.background.type === 'transparent') return
      const { pass, scale } = select(frame)
      const sigma = spread(shot.background, height) * scale
      if (scale === 1 && sigma < MIN_SIGMA) {
        pass.render(renderer)
        return
      }
      // A refining preview asks for the same moment many times. Redraw only when it moves.
      const entry = picture(shot)
      const moment = this.animated(shot) ? time : ''
      const image = `${entry?.texture.id}:${entry?.texture.version}`
      const key = `${JSON.stringify(shot.background)}|${width}x${height}|${moment}|${image}`
      if (key !== sourceKey) {
        sourceKey = key
        const target = renderer.getRenderTarget()
        const w = Math.ceil(width * scale)
        const h = Math.ceil(height * scale)
        source.setSize(w, h)
        pass.render(renderer, source)
        present.uniforms.tInput.value =
          sigma < MIN_SIGMA ? source.texture : blur.run(renderer, source.texture, w, h, sigma)
        renderer.setRenderTarget(target)
      }
      present.render(renderer)
    },
    animated(shot) {
      const b = shot.background
      return (b.type === 'animated' && b.animated.speed > 0) || !!picture(shot)?.video
    },
    dispose() {
      for (const p of [solid, present, gradient.pass, image.pass, animated, blur, source]) p.dispose()
    },
  }
}
