import type { ImageLayer, Shot } from '@packshot/core'
import * as THREE from 'three'
import type { MediaEntry } from '../media/media'
import { Fullscreen, seldom } from '../pipeline/fullscreen'
import { Cache } from './cache'
import { BOX_VERTEX, ENCODE, Quad, boxUniforms } from './quad'
import { BOX_SHADOW, castShadow, towardsLight } from './shadow'

const FRAGMENT = /* glsl */ `
in vec2 vLocal;
uniform sampler2D tImage;
uniform vec2 uHalf;
uniform float uRadius;
uniform float uFlat;
uniform float uOpacity;
uniform float uSilhouette;
${BOX_SHADOW}
${ENCODE}

// Opacity of the picture, blurred: a smooth curve through a small mip level.
float silhouette(vec2 uv) {
  int level = int(uSilhouette);
  vec2 size = vec2(textureSize(tImage, level));
  vec2 p = clamp(uv, 0.0, 1.0) * size - 0.5;
  vec2 f = fract(p);
  p = floor(p);
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 g1 = 1.0 - w0 - w1, g0 = w0 + w1;
  vec2 a = (p + w1 / g0 - 0.5) / size, b = (p + f3 / 6.0 / g1 + 1.5) / size;
  float lod = float(level);
  return (textureLod(tImage, a, lod).a * g0.x + textureLod(tImage, vec2(b.x, a.y), lod).a * g1.x) * g0.y
       + (textureLod(tImage, vec2(a.x, b.y), lod).a * g0.x + textureLod(tImage, b, lod).a * g1.x) * g1.y;
}

void main() {
  vec2 uv = vLocal / uHalf * 0.5 + 0.5;
  vec2 dx = dFdx(uv) * 0.25, dy = dFdy(uv) * 0.25;
  vec4 c = 0.25 * (texture(tImage, uv + dx + dy, -1.0) + texture(tImage, uv + dx - dy, -1.0)
                 + texture(tImage, uv - dx + dy, -1.0) + texture(tImage, uv - dx - dy, -1.0));
  if (uFlat > 0.5) c.rgb *= c.a;
  // uHalf is in frame pixels, but the target may be smaller than the frame.
  float px = length(vec2(dFdx(vLocal.x), dFdy(vLocal.x)));
  float edge = clamp(0.5 - roundedBox(vLocal, uHalf, uRadius).x / px, 0.0, 1.0);
  outColor = encode(c * edge * uOpacity);
  if (uShadow.w <= 0.0) return;
  float shade = boxShadow(vLocal, uHalf, uRadius) * uOpacity;
  if (uSilhouette >= 0.0) shade *= silhouette((vLocal - uShadow.xy) / uHalf * 0.5 + 0.5);
  outColor.a += shade * (1.0 - outColor.a);
}
`

const PREMULTIPLY = /* glsl */ `
uniform sampler2D tImage;
void main() {
  vec4 c = texture(tImage, vUv);
  outColor = vec4(c.rgb * c.a, c.a);
}
`

const MAX_SIDE = 2048

export function createImages() {
  const cutouts = new Cache<THREE.WebGLRenderTarget>(12)
  const uniforms = {
    ...boxUniforms(),
    tImage: { value: null as THREE.Texture | null },
    uRadius: { value: 0 },
    uFlat: { value: 0 },
    uOpacity: { value: 1 },
    uEncode: { value: 0 },
    uShadow: { value: new THREE.Vector4() },
    /** Mip level that holds the picture blurred as much as its shadow. Negative for pictures without transparency. */
    uSilhouette: { value: -1 },
  }
  const light = new THREE.Vector2()
  const quad = new Quad(BOX_VERTEX, FRAGMENT, uniforms)
  const premultiply = seldom(new Fullscreen(PREMULTIPLY, { tImage: { value: null as THREE.Texture | null } }))

  /** Logos have transparent pixels of any colour. Multiplying by alpha before filtering keeps them out of the edges. */
  const cutout = (renderer: THREE.WebGLRenderer, entry: MediaEntry) =>
    cutouts.get(`${entry.texture.id}:${entry.texture.version}`, () => {
      const k = Math.min(1, MAX_SIDE / Math.max(entry.width, entry.height))
      const target = new THREE.WebGLRenderTarget(Math.ceil(entry.width * k), Math.ceil(entry.height * k), {
        colorSpace: THREE.SRGBColorSpace,
        minFilter: THREE.LinearMipmapLinearFilter,
        generateMipmaps: true,
        depthBuffer: false,
      })
      const previous = renderer.getRenderTarget()
      premultiply.uniforms.tImage.value = entry.texture
      premultiply.render(renderer, target)
      renderer.setRenderTarget(previous)
      return target
    }).texture

  return {
    uniforms,
    /** `soft` is the layer's own blur in pixels. */
    prepare(renderer: THREE.WebGLRenderer, l: ImageLayer, entry: MediaEntry, shot: Shot, height: number, half: THREE.Vector2) {
      half.set(((l.size * entry.width) / entry.height) * height, l.size * height).multiplyScalar(0.5)
      uniforms.uRadius.value = l.radius * Math.min(half.x, half.y)
      uniforms.uFlat.value = entry.video ? 1 : 0
      uniforms.tImage.value = entry.video ? entry.texture : cutout(renderer, entry)
      uniforms.uPad.value = 1 + castShadow(uniforms.uShadow.value, towardsLight(shot, l.rotation, light), l.shadow, height, 0)
      // A smooth curve through texels of one size blurs by about two thirds of that size.
      const { height: rows } = uniforms.tImage.value.image as { height: number }
      const texels = (uniforms.uShadow.value.z / (2 * half.y)) * rows
      uniforms.uSilhouette.value = entry.video ? -1 : Math.max(0, Math.round(Math.log2(texels / 0.65)))
    },
    render: quad.render.bind(quad),
    dispose() {
      cutouts.dispose()
      quad.dispose()
      premultiply.dispose()
    },
  }
}
