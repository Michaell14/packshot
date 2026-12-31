import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import { Fullscreen, makeTarget } from '../pipeline/fullscreen'

/**
 * Patterns cut into the key light.
 *
 * A pattern is drawn once into a small texture, penumbra included, and then
 * projected along the key light in world space. Rotating, scaling, moving or
 * fading it only moves uniforms, and `none` costs one comparison per pixel.
 *
 * Lit materials pick it up by themselves (see `light-shader.ts`). Unlit ground
 * shaders paste `GOBO_PARS`, add `goboUniforms` and multiply their key light
 * by `goboLight(worldPosition)`.
 */

export type Gobo = Shot['lighting']['gobo']
type Pattern = Exclude<Gobo['pattern'], 'none'>

const SIZE = 1024
/** The texture spans this many pattern units to each side. One unit is the radius of the subject. */
const SPAN = 2

export const goboUniforms = {
  uGoboMap: { value: null as THREE.Texture | null },
  /** Planes that map a world position to pattern units. */
  uGoboRight: { value: new THREE.Vector4() },
  uGoboUp: { value: new THREE.Vector4() },
  uGoboAmount: { value: 0 },
  /** xy: the subject in pattern units, z: one over the distance from it that patterns reach, 0 for those that end by themselves. */
  uGoboWindow: { value: new THREE.Vector3() },
}

export const GOBO_PARS = /* glsl */ `
#ifndef GOBO_PARS
#define GOBO_PARS
uniform sampler2D uGoboMap;
uniform vec4 uGoboRight;
uniform vec4 uGoboUp;
uniform float uGoboAmount;
uniform vec3 uGoboWindow;
/** Share of the key light that passes the gobo, 0..1. */
float goboLight(vec3 world) {
  if (uGoboAmount <= 0.0) return 1.0;
  vec4 p = vec4(world, 1.0);
  vec2 at = vec2(dot(uGoboRight, p), dot(uGoboUp, p));
  float light = texture2D(uGoboMap, at * ${(0.5 / SPAN).toFixed(4)} + 0.5).r;
  // One window lights the subject. A pattern that went on to the horizon would look like print on the floor.
  float beyond = smoothstep(1.0, 2.0, length(at - uGoboWindow.xy) * uGoboWindow.z);
  if (beyond > 0.0) light = mix(light, textureLod(uGoboMap, vec2(0.5), 10.0).r, beyond);
  return mix(1.0, light, uGoboAmount);
}
#endif
`

/** Points the pattern along the key light. `direction` leads towards the light. */
export function aimGobo(gobo: Gobo, direction: THREE.Vector3, center: THREE.Vector3, radius: number) {
  goboUniforms.uGoboAmount.value = gobo.pattern === 'none' ? 0 : gobo.strength
  if (gobo.pattern === 'none') return
  side.set(0, 1, 0).cross(direction)
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
  side.normalize()
  up.crossVectors(direction, side)
  const unit = radius * gobo.scale
  const a = THREE.MathUtils.degToRad(gobo.rotation)
  const c = Math.cos(a) / unit
  const s = Math.sin(a) / unit
  const plane = (out: THREE.Vector4, x: number, y: number, offset: number) => {
    axis.copy(side).multiplyScalar(x).addScaledVector(up, y)
    out.set(axis.x, axis.y, axis.z, -axis.dot(center) - offset)
  }
  plane(goboUniforms.uGoboRight.value, c, s, gobo.offsetX)
  plane(goboUniforms.uGoboUp.value, -s, c, gobo.offsetY)
  const reach = TILES.has(gobo.pattern) ? Math.min(1, gobo.scale) / WINDOW : 0
  goboUniforms.uGoboWindow.value.set(-gobo.offsetX, -gobo.offsetY, reach)
}
const side = new THREE.Vector3()
const up = new THREE.Vector3()
const axis = new THREE.Vector3()

/* --------------------------------------------------------------- patterns */

/** Patterns that go on beyond their texture. The others end in the dark. */
const TILES = new Set<Pattern>(['leaves', 'dapple', 'blinds'])
/** Distance from the subject at which those begin to give way to their average, in pattern units and in its radii. */
const WINDOW = 2.2

/** `p` is in pattern units, `uSoft` the half width of the penumbra. */
const DRAWN: Partial<Record<Pattern, string>> = {
  // A tapering gap between two boards: one edge near and crisp, one further away and softer.
  slash: /* glsl */ `
    p = turn(p, 0.6);
    float light = below(p.y, 0.27 + 0.05 * p.x, 1.0) * below(-p.y, 0.21 + 0.02 * p.x, 2.2);
    light += 0.8 * below(abs(p.y + 0.43 + 0.05 * p.x), 0.045, 1.3);
    return light * smoothstep(${SPAN.toFixed(1)}, 1.5, abs(p.x));`,
  // Windows as high as the wall, each wide enough for the whole subject.
  blinds: /* glsl */ `
    float slat = p.y * 6.0;
    float level = 0.86 + 0.14 * fract(sin(mod(floor(slat + 0.5), 24.0) * 91.7) * 437.5);
    float light = below(abs(fract(slat + 0.5) - 0.5) / 6.0, 0.056, 1.0) * level;
    return light * below(abs(p.x), 1.6, 1.0);`,
  window: /* glsl */ `
    p.x += p.y * 0.14;
    vec2 cell = vec2(0.6, 0.68);
    vec2 pane = abs(fract(p / cell + vec2(0.0, 0.5)) - 0.5) * cell;
    float light = below(pane.x, cell.x * 0.5 - 0.028, 1.0) * below(pane.y, cell.y * 0.5 - 0.028, 1.0);
    // Two casements side by side, with a post between them.
    light *= below(0.06, abs(p.x), 1.0) * below(abs(p.x), cell.x * 2.0, 1.0) * below(abs(p.y), cell.y * 1.5, 1.0);
    return light * (0.9 + 0.1 * p.y);`,
  spot: /* glsl */ `
    float r = length(p);
    return below(r, 0.66, 1.0) * mix(0.62, 1.0, exp(-r * r * 3.0));`,
}

const DRAW = (pattern: Pattern) => /* glsl */ `
${TILES.has(pattern) ? '#define TILES' : ''}
uniform float uSoft;
vec2 turn(vec2 p, float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)) * p; }
float below(float x, float limit, float soft) { return smoothstep(soft * uSoft, -soft * uSoft, x - limit); }
float pattern(vec2 p) {${DRAWN[pattern]}
}
void main() {
  outColor = vec4(pattern((vUv * 2.0 - 1.0) * ${SPAN.toFixed(1)}));
  #ifndef TILES
    // The outermost texels repeat for ever.
    vec2 rim = step(vec2(0.004), vUv) * step(vUv, vec2(0.996));
    outColor *= rim.x * rim.y;
  #endif
}`

/** One leaf, twig or patch of sun. Position, length and width in pattern units. */
interface Sprite {
  x: number
  y: number
  angle: number
  length: number
  width: number
  /** Multiplies the penumbra: leaves further from the subject are softer. */
  blur: number
  density: number
}

/** Repeatable noise, so a project looks the same on every machine. */
function random(seed: number) {
  let s = seed
  return (from = 0, to = 1) => {
    s = (s * 16807) % 2147483647
    return from + ((s - 1) / 2147483646) * (to - from)
  }
}

/** Arching twigs with alternating leaves, some close and crisp, some far and soft. */
function foliage(): Sprite[] {
  const next = random(11)
  const sprites: Sprite[] = []
  for (let twig = 0; twig < 17; twig++) {
    const far = twig % 3 === 0
    const blur = far ? next(2.4, 3.4) : next(0.8, 1.4)
    const size = far ? next(1.2, 1.5) : next(0.8, 1.15)
    const density = far ? 0.82 : 0.95
    let x = next(-2.3, 2.3)
    let y = next(-2.3, 2.3)
    let angle = next(0, Math.PI * 2)
    const bend = next(-0.11, 0.11)
    const count = Math.round(next(9, 14))
    for (let i = 0; i < count; i++) {
      const step = 0.125 * size
      const grown = Math.sin(((i + 2.5) / (count + 2)) * Math.PI) * 0.45 + 0.55
      sprites.push({ x, y, angle, length: step * 1.2, width: 0.011 * size * grown, blur, density })
      const side = i === count - 1 ? 0 : i % 2 ? 1 : -1
      sprites.push({
        x,
        y,
        angle: angle + side * next(0.5, 0.85) + next(-0.08, 0.08),
        length: next(0.32, 0.46) * size * grown,
        width: next(0.05, 0.075) * size * grown,
        blur: blur * next(0.85, 1.25),
        density: density * next(0.92, 1),
      })
      x += Math.cos(angle) * step
      y += Math.sin(angle) * step
      angle += bend + next(-0.05, 0.05)
    }
  }
  return sprites
}

/**
 * Images of the sun, thrown through the gaps of a canopy. They all lean the
 * same way and have nearly the same size, as in nature. Only their number and
 * brightness change from place to place.
 */
function canopy(): Sprite[] {
  const next = random(23)
  const sprites: Sprite[] = []
  const foliage = (x: number, y: number) =>
    Math.sin(x * 2.9 + 1.3 * Math.sin(y * 1.7 + 0.4)) * Math.sin(y * 3.3 + 1.1 * Math.sin(x * 2.1 + 2)) +
    0.6 * Math.sin(x * 6.1 - y * 4.3 + 1)
  while (sprites.length < 760) {
    const x = next(-2.1, 2.1)
    const y = next(-2.1, 2.1)
    const gaps = foliage(x, y)
    if (gaps < next(-0.55, 1.1)) continue
    const size = next(0.03, 0.06) * (gaps > 0.7 ? 1.35 : 1)
    sprites.push({
      x,
      y,
      angle: 0.45,
      length: size * 1.4,
      width: size,
      blur: next(1, 2.2),
      density: next(0.2, 0.75),
    })
  }
  return sprites
}

function spriteScene(sprites: Sprite[], leaves: boolean) {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.instanceCount = sprites.length
  const attribute = (pick: (s: Sprite) => number[], n: number) =>
    new THREE.InstancedBufferAttribute(new Float32Array(sprites.flatMap(pick)), n)
  g.setAttribute('place', attribute((s) => [s.x, s.y, s.angle], 3))
  g.setAttribute('shape', attribute((s) => [s.length, s.width, s.blur, s.density], 4))
  const material = new THREE.ShaderMaterial({
    uniforms: { uSoft: { value: 0 } },
    defines: leaves ? { LEAF: 1 } : {},
    vertexShader: /* glsl */ `
attribute vec3 place;
attribute vec4 shape;
uniform float uSoft;
varying vec2 vPoint;
varying vec4 vShape;
void main() {
  // Distant leaves never come fully into focus.
  float soft = uSoft * shape.z + max(shape.z - 1.8, 0.0) * 0.016;
  vShape = vec4(shape.xy, soft, shape.w);
  vPoint = position.xy * (shape.xy + soft * 2.0);
  vec2 p = vPoint;
  #ifdef LEAF
    p.x += shape.x * 0.5;
    vPoint.x += shape.x * 0.5;
  #endif
  float c = cos(place.z), s = sin(place.z);
  gl_Position = vec4((place.xy + mat2(c, s, -s, c) * p) / ${SPAN.toFixed(1)}, 0.0, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec2 vPoint;
varying vec4 vShape;
void main() {
  #ifdef LEAF
    // Widest a third of the way up, drawn out to a point.
    float t = clamp(vPoint.x / vShape.x, 0.0, 1.0);
    float width = vShape.y * 2.6 * sqrt(t) * (1.0 - t) * (1.0 + 0.35 * t);
    float outside = max(abs(vPoint.y) - width, max(-vPoint.x, vPoint.x - vShape.x));
    // Something narrower than its own penumbra never blocks all of the light.
    float block = clamp(vShape.y / vShape.z, 0.25, 1.0);
  #else
    float outside = (length(vPoint / vShape.xy) - 1.0) * vShape.y;
    float block = 1.0;
  #endif
  gl_FragColor = vec4(smoothstep(vShape.z, -vShape.z, outside) * vShape.w * block);
}`,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    // Leaves take light away, patches of sun add up without clipping.
    blendSrc: leaves ? THREE.ZeroFactor : THREE.OneFactor,
    blendDst: THREE.OneMinusSrcColorFactor,
  })
  const mesh = new THREE.Mesh(g, material)
  mesh.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(mesh)
  return { scene, geometry: g, material }
}

/** Draws patterns on demand and keeps the last few, enough for a transition between two shots. */
export class Gobos {
  private cache = new Map<string, THREE.WebGLRenderTarget>()
  private camera = new THREE.OrthographicCamera()

  constructor(private renderer: THREE.WebGLRenderer) {}

  get(gobo: Gobo): THREE.Texture | null {
    if (gobo.pattern === 'none') return null
    const softness = Math.round(gobo.softness * 200) / 200
    const key = `${gobo.pattern}|${softness}`
    let target = this.cache.get(key)
    if (target) this.cache.delete(key)
    else target = this.draw(gobo.pattern, softness)
    this.cache.set(key, target)
    if (this.cache.size > 3) {
      const [oldest, stale] = this.cache.entries().next().value!
      stale.dispose()
      this.cache.delete(oldest)
    }
    return target.texture
  }

  private draw(pattern: Pattern, softness: number): THREE.WebGLRenderTarget {
    const { renderer } = this
    const wrap = TILES.has(pattern) ? THREE.MirroredRepeatWrapping : THREE.ClampToEdgeWrapping
    const target = makeTarget(SIZE, SIZE, {
      format: THREE.RedFormat,
      wrapS: wrap,
      wrapT: wrap,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    })
    const uSoft = 0.003 + softness ** 2 * 0.32
    if (!DRAWN[pattern]) {
      const { scene, geometry, material } = spriteScene(pattern === 'leaves' ? foliage() : canopy(), pattern === 'leaves')
      material.uniforms.uSoft.value = uSoft
      renderer.setRenderTarget(target)
      renderer.setClearColor(pattern === 'leaves' ? 0xffffff : 0x000000, 1)
      renderer.clear()
      renderer.render(scene, this.camera)
      geometry.dispose()
      material.dispose()
    } else {
      const pass = new Fullscreen(DRAW(pattern), { uSoft: { value: uSoft } })
      pass.render(renderer, target)
      pass.dispose()
    }
    renderer.setRenderTarget(null)
    return target
  }

  dispose() {
    for (const t of this.cache.values()) t.dispose()
    this.cache.clear()
  }
}
