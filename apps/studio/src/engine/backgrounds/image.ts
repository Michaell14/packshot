import type { Background } from '@packshot/core'
import * as THREE from 'three'
import type { MediaEntry } from '../media/media'
import { Fullscreen, seldom } from '../pipeline/fullscreen'

const FRAGMENT = /* glsl */ `
uniform sampler2D tImage;
uniform vec4 uFrame;
uniform vec3 uFill;
uniform float uGain;
void main() {
  vec2 uv = (vec2(vUv.x, 1.0 - vUv.y) - 0.5 - uFrame.zw) * uFrame.xy + 0.5;
  vec4 c = texture(tImage, uv);
  vec2 inside = clamp((0.5 - abs(uv - 0.5)) / fwidth(uv) + 0.5, 0.0, 1.0);
  outColor = vec4(mix(uFill, c.rgb, c.a * inside.x * inside.y) * uGain, 1.0);
}
`

/** A picture that covers the frame. Offsets are fractions of the frame, the colour shows through any gap. */
export function createImage() {
  const pass = seldom(
    new Fullscreen(FRAGMENT, {
      tImage: { value: null as THREE.Texture | null },
      uFrame: { value: new THREE.Vector4() },
      uFill: { value: new THREE.Color() },
      uGain: { value: 1 },
    }),
  )
  return {
    pass,
    set(b: Background, entry: MediaEntry, aspect: number) {
      const u = pass.uniforms
      const image = entry.width / entry.height
      const { zoom, offsetX, offsetY } = b.image
      u.tImage.value = entry.texture
      u.uFrame.value.set(Math.min(1, aspect / image) / zoom, Math.min(1, image / aspect) / zoom, offsetX, offsetY)
      u.uFill.value.set(b.color)
      u.uGain.value = b.brightness
    },
  }
}
