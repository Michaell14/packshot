import * as THREE from 'three'
import { Fullscreen, makeTarget, seldom } from '../pipeline/fullscreen'

/** Cubic B-spline read in four bilinear taps. Hides the texel grid of a small target when it is scaled up. */
export const BICUBIC = /* glsl */ `
vec4 bicubic(sampler2D tex, vec2 uv) {
  vec2 size = vec2(textureSize(tex, 0));
  vec2 p = uv * size - 0.5;
  vec2 f = fract(p);
  p = floor(p);
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (p + w1 / g0 - 0.5) / size, b = (p + w3 / g1 + 1.5) / size;
  return (texture(tex, a) * g0.x + texture(tex, vec2(b.x, a.y)) * g1.x) * g0.y
       + (texture(tex, vec2(a.x, b.y)) * g0.x + texture(tex, b) * g1.x) * g1.y;
}
`

const FETCH = /* glsl */ `
uniform sampler2D tInput;
uniform float uDecode;
// Mirrors at the frame edge, so a wide blur never drags the border pixels inwards.
vec4 fetch(vec2 uv) {
  vec4 c = texture(tInput, 1.0 - abs(1.0 - abs(uv)));
  if (uDecode > 0.5 && c.a > 0.0) {
    vec3 e = c.rgb / c.a;
    c.rgb = mix(e / 12.92, pow((e + 0.055) / 1.055, vec3(2.4)), step(0.04045, e)) * c.a;
  }
  return c;
}
`

const HALVE = /* glsl */ `
uniform vec2 uTexel;
${FETCH}
void main() {
  outColor = 0.25 * (fetch(vUv + uTexel * vec2(0.75, 0.75)) + fetch(vUv + uTexel * vec2(-0.75, 0.75))
                   + fetch(vUv + uTexel * vec2(0.75, -0.75)) + fetch(vUv + uTexel * vec2(-0.75, -0.75)));
}
`

const GAUSS = /* glsl */ `
uniform vec2 uStep;
uniform float uSigma;
${FETCH}
void main() {
  float k = -0.5 / (uSigma * uSigma);
  vec4 sum = fetch(vUv);
  float total = 1.0;
  int reach = int(ceil(uSigma * 3.0));
  // Neighbouring weights share one bilinear tap.
  for (int i = 1; i <= reach; i += 2) {
    float x = float(i);
    float a = exp(k * x * x), b = exp(k * (x + 1.0) * (x + 1.0));
    float w = a + b;
    vec2 d = uStep * (x + b / w);
    sum += (fetch(vUv + d) + fetch(vUv - d)) * w;
    total += 2.0 * w;
  }
  outColor = sum / total;
}
`

/** Part of the frame that will be read, in UV. */
export interface Region {
  x0: number
  y0: number
  x1: number
  y1: number
}

const FULL: Region = { x0: 0, y0: 0, x1: 1, y1: 1 }

export interface BlurOptions {
  /** The source holds encoded sRGB. Blurring happens in linear light either way. */
  decode?: boolean
  /** Only this part of the result is needed. */
  region?: Region
}

/** Below this many pixels a blur is not worth a pass. */
export const MIN_SIGMA = 0.6

/**
 * Gaussian blur of any radius at near constant cost: halve until the radius
 * is a few pixels, then two one-dimensional passes. The result is a small
 * texture, valid until the next call. Read it with `bicubic`.
 */
export class Blur {
  private halves: THREE.WebGLRenderTarget[] = []
  private across: THREE.WebGLRenderTarget[] = []
  private down: THREE.WebGLRenderTarget[] = []
  private halve = seldom(
    new Fullscreen(HALVE, {
      tInput: { value: null as THREE.Texture | null },
      uDecode: { value: 0 },
      uTexel: { value: new THREE.Vector2() },
    }),
  )
  private gauss = seldom(
    new Fullscreen(GAUSS, {
      tInput: { value: null as THREE.Texture | null },
      uDecode: { value: 0 },
      uStep: { value: new THREE.Vector2() },
      uSigma: { value: 1 },
    }),
  )

  /** `sigma` is in pixels of the source. */
  run(
    renderer: THREE.WebGLRenderer,
    source: THREE.Texture,
    width: number,
    height: number,
    sigma: number,
    { decode = false, region = FULL }: BlurOptions = {},
  ): THREE.Texture {
    const levels = Math.max(0, Math.min(8, Math.floor(Math.log2(sigma / 2))))
    let input = source
    let w = width
    let h = height
    let encoded = decode ? 1 : 0
    for (let i = 1; i <= levels; i++) {
      const u = this.halve.uniforms
      u.tInput.value = input
      u.uDecode.value = encoded
      u.uTexel.value.set(1 / w, 1 / h)
      w = Math.max(1, Math.ceil(w / 2))
      h = Math.max(1, Math.ceil(h / 2))
      const target = this.target(this.halves, i, w, h, region, sigma / 2 ** i)
      this.halve.render(renderer, target)
      input = target.texture
      encoded = 0
    }
    // Halving and the bicubic read already blur a little. Take that off the total.
    const own = Math.sqrt(Math.max(0.1, (sigma / 2 ** levels) ** 2 - (levels ? 0.58 : 0.33)))
    const u = this.gauss.uniforms
    u.uSigma.value = own
    u.tInput.value = input
    u.uDecode.value = encoded
    u.uStep.value.set(1 / w, 0)
    const across = this.target(this.across, levels, w, h, region, own)
    this.gauss.render(renderer, across)
    u.tInput.value = across.texture
    u.uDecode.value = 0
    u.uStep.value.set(0, 1 / h)
    const out = this.target(this.down, levels, w, h, region, own)
    this.gauss.render(renderer, out)
    return out.texture
  }

  /** Pooled target, scissored to the region plus the reach of the blur. */
  private target(pool: THREE.WebGLRenderTarget[], level: number, w: number, h: number, r: Region, sigma: number) {
    const t = (pool[level] ??= makeTarget(w, h))
    if (t.width !== w || t.height !== h) t.setSize(w, h)
    const pad = Math.ceil(sigma * 3.5) + 3
    const x = Math.max(0, Math.floor(r.x0 * w) - pad)
    const y = Math.max(0, Math.floor(r.y0 * h) - pad)
    t.scissorTest = r !== FULL
    t.scissor.set(x, y, Math.max(1, Math.ceil(r.x1 * w) + pad - x), Math.max(1, Math.ceil(r.y1 * h) + pad - y))
    return t
  }

  dispose() {
    for (const t of [...this.halves, ...this.across, ...this.down]) t?.dispose()
    this.halve.dispose()
    this.gauss.dispose()
  }
}
