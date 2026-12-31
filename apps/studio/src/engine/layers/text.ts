import type { TextLayer } from '@packshot/core'
import * as THREE from 'three'
import { ASCENT, Atlas, PAD, isColorful } from './atlas'
import { Cache } from './cache'
import { fontEpoch, measureText } from './fonts'
import { fontOf, isRightToLeft, layoutText, startsRightToLeft, wrapWidth } from './layout'
import { ENCODE, FRAME, Quad, boxUniforms, quadGeometry } from './quad'

const VERTEX = /* glsl */ `
in vec2 position;
in vec4 aBox;
in vec4 aCell;
uniform vec2 uCenter;
uniform vec2 uTurn;
uniform vec2 uBlock;
uniform float uEm;
uniform float uReveal;
uniform int uWords;
out vec2 vAtlas;
flat out float vAlpha;
flat out float vSoft;
${FRAME}
void main() {
  // Each word takes a share of the timeline. Longer texts overlap more, so the pace stays even.
  float n = float(uWords - 1);
  float share = mix(1.0, 0.34, clamp(n / 7.0, 0.0, 1.0));
  float start = n > 0.0 ? float(gl_InstanceID) / n * (1.0 - share) : 0.0;
  float t = clamp((uReveal - start) / share, 0.0, 1.0);
  float rest = 1.0 - t;
  float settle = rest * rest * rest;
  vAlpha = smoothstep(0.0, 0.75, t);
  vSoft = 0.11 * rest * rest;
  vec2 p = (aBox.xy + position * aBox.zw - uBlock * 0.5 + vec2(0.0, 0.42 * settle)) * uEm;
  vAtlas = aCell.xy + position * aCell.zw;
  gl_Position = toClip(uCenter + vec2(uTurn.x * p.x - uTurn.y * p.y, uTurn.y * p.x + uTurn.x * p.y));
}
`

const FRAGMENT = /* glsl */ `
in vec2 vAtlas;
flat in float vAlpha;
flat in float vSoft;
uniform sampler2D tAtlas;
uniform float uAtlasEm;
uniform vec3 uColor;
uniform float uColored;
uniform float uOpacity;
${ENCODE}

// Smooth read of one mip level, wide enough to pass for a Gaussian.
vec4 level(vec2 uv, float lod) {
  vec2 size = vec2(textureSize(tAtlas, int(lod)));
  vec2 p = uv * size - 0.5, f = fract(p);
  p = floor(p);
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (p + w1 / g0 - 0.5) / size, b = (p + w3 / g1 + 1.5) / size;
  return (textureLod(tAtlas, a, lod) * g0.x + textureLod(tAtlas, vec2(b.x, a.y), lod) * g1.x) * g0.y
       + (textureLod(tAtlas, vec2(a.x, b.y), lod) * g0.x + textureLod(tAtlas, b, lod) * g1.x) * g1.y;
}

void main() {
  // The atlas is finer than the frame. Four taps inside the pixel average it down cleanly at any offset.
  vec2 dx = dFdx(vAtlas) * 0.25, dy = dFdy(vAtlas) * 0.25;
  vec4 c = 0.25 * (texture(tAtlas, vAtlas + dx + dy, -1.0) + texture(tAtlas, vAtlas + dx - dy, -1.0)
                 + texture(tAtlas, vAtlas - dx + dy, -1.0) + texture(tAtlas, vAtlas - dx - dy, -1.0));
  if (vSoft > 0.0) {
    float sigma = vSoft * uAtlasEm;
    float lod = max(log2(sigma / 0.65), 0.0);
    vec4 soft = mix(level(vAtlas, floor(lod)), level(vAtlas, floor(lod) + 1.0), fract(lod));
    c = mix(c, soft, smoothstep(0.0, 1.5, sigma));
  }
  float a = c.a * vAlpha * uOpacity;
  vec3 color = uColored > 0.5 && c.a > 0.0 ? toLinear(c.rgb / c.a) : uColor;
  outColor = encode(vec4(color * a, a));
}
`

/** A text ready to draw: its words in an atlas and one instance per word at its place. */
class Sheet {
  readonly atlas: Atlas
  readonly geometry = quadGeometry()
  readonly block = new THREE.Vector2()
  count = 0
  private arranged = ''

  constructor(l: TextLayer, aspect: number, px: number) {
    const words = layoutText(l, aspect, measureText).words
    const direction = startsRightToLeft(l.text) ? 'rtl' : 'ltr'
    this.atlas = new Atlas(words, l.color, { font: fontOf(l), tracking: l.tracking, px, direction })
  }

  /** Moves the words to their places. The atlas stays as it is. */
  arrange(l: TextLayer, aspect: number) {
    const key = `${l.leading}|${l.align}|${wrapWidth(l, aspect)}`
    if (key === this.arranged) return
    this.arranged = key
    const { words, width, height } = layoutText(l, aspect, measureText)
    const { cells, px, canvas } = this.atlas
    const data = new Float32Array(words.length * 8)
    words.forEach((w, i) => {
      const cell = cells.get(w.text)!
      data.set([w.x - PAD, w.y - ASCENT - PAD, (cell[2] * canvas.width) / px, (cell[3] * canvas.height) / px], i * 8)
      data.set(cell, i * 8 + 4)
    })
    const buffer = new THREE.InstancedInterleavedBuffer(data, 8)
    this.geometry.dispose()
    this.geometry.setAttribute('aBox', new THREE.InterleavedBufferAttribute(buffer, 4, 0))
    this.geometry.setAttribute('aCell', new THREE.InterleavedBufferAttribute(buffer, 4, 4))
    this.geometry.instanceCount = this.count = words.length
    this.block.set(width, height)
  }

  dispose() {
    this.geometry.dispose()
    this.atlas.dispose()
  }
}

/** Raster sizes grow in steps, so a keyframed size does not redraw the glyphs on every frame. */
const rasterSize = (px: number) => Math.ceil(2 ** (Math.ceil(Math.log2(Math.max(8, px)) * 2) / 2))

export function createText() {
  const sheets = new Cache<Sheet>(24)
  const uniforms = {
    ...boxUniforms(),
    uBlock: { value: new THREE.Vector2() },
    uEm: { value: 1 },
    uReveal: { value: 1 },
    uWords: { value: 0 },
    tAtlas: { value: null as THREE.Texture | null },
    uAtlasEm: { value: 1 },
    uColor: { value: new THREE.Color() },
    uColored: { value: 0 },
    uOpacity: { value: 1 },
    uEncode: { value: 0 },
  }
  const quad = new Quad(VERTEX, FRAGMENT, uniforms)
  return {
    uniforms,
    /** Half the size of the text block in pixels of a frame `width` by `height`. */
    prepare(l: TextLayer, width: number, height: number, half: THREE.Vector2) {
      const aspect = width / height
      // Twice the size on screen keeps text sharp at sub-pixel positions.
      const px = rasterSize(l.size * height * 2)
      // Right-to-left lines and emoji put the wrap width and the colour into the atlas itself.
      const baked = `${isRightToLeft(l.text) ? wrapWidth(l, aspect) : ''}|${isColorful(l.text) ? l.color : ''}`
      const key = `${fontEpoch()}|${fontOf(l)}|${l.tracking}|${px}|${baked}|${l.text}`
      const sheet = sheets.get(key, () => new Sheet(l, aspect, px))
      sheet.arrange(l, aspect)
      uniforms.uBlock.value.copy(sheet.block)
      uniforms.uEm.value = l.size * height
      uniforms.uReveal.value = l.reveal
      uniforms.uWords.value = sheet.count
      uniforms.tAtlas.value = sheet.atlas.texture
      uniforms.uAtlasEm.value = sheet.atlas.px
      uniforms.uColor.value.set(l.color)
      uniforms.uColored.value = sheet.atlas.colored ? 1 : 0
      half.copy(sheet.block).multiplyScalar((l.size * height) / 2)
      return sheet.geometry
    },
    render: quad.render.bind(quad),
    dispose() {
      sheets.dispose()
      quad.dispose()
    },
  }
}
