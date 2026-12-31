import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import { Fullscreen, makeTarget, seldom, wanted } from '../pipeline/fullscreen'
import { withLens } from '../uniforms'
import { BACKDROP_PARS, backdropUniforms } from './backdrop'
import { allDevices, drawCasters, projector } from './casters'
import { GROUND_SHADOW_PARS, type GroundShadow } from './ground-shadow'
import { keySpread } from './lighting'

/**
 * Animated backdrops that read as cloth, paper or paint facing the camera. The
 * others are a floor or a sky, where devices stand on the ground as usual.
 */
const WALLS = new Set([
  'silk',
  'paper',
  'cutout',
  'halftone',
  'blobs',
  'ink',
  'prism',
  'fluted',
  'contours',
  'caustics',
])

const SIZE = 256
/** Half the side of the shadowed part of the wall, in radii of the subject. */
const EXTENT = 2.1
/** Space between the devices and the wall, in radii of the subject. */
const GAP = 0.16
/** Greatest depth of the devices that counts, in the same unit. */
const DEEPEST = 0.3
/**
 * Steepest slope of the light, so that a low or grazing key keeps the shadow at
 * the devices. A wall is lit from the front, so a key from its side or a little
 * from behind counts as one that just passes along it.
 */
const STEEPEST = 1.7
/** How far behind the wall the key has to be, as a cosine, before no light is left and when it starts to fade. */
const BEHIND = [-0.75, -0.25]
/** Blur of the shadow per unit of distance and spread of the light, and the least of it, in texels. */
const SOFT = 1.4
const SHARPEST = 0.9
/** Blur of the halo around it, in texels. */
const HALO = 20
/** Samples to each side, up to 2.5 standard deviations away. The halo reads a smaller copy, two steps down. */
const TAPS = 10
/** Pitch of the camera as a sine: up to the first one the backdrop is a wall, from the second one a floor. */
const PITCH = [0.12, 0.45]
/** Share of the ground's occlusion that disappears in front of a wall. The shadow is on the wall then. */
const LIFT = 0.9

const BLUR = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uStep;
/** Blur of the shadow in texels. */
uniform float uSoft;
void main() {
  vec2 sum = vec2(0.0);
  float all = 0.0;
  for (int i = -${TAPS}; i <= ${TAPS}; i++) {
    float at = float(i) * ${(2.5 / TAPS).toFixed(3)};
    float w = exp(-0.5 * at * at);
    vec2 to = uStep * at;
    sum += w * vec2(textureLod(tInput, vUv + to * uSoft, 0.0).r, textureLod(tInput, vUv + to * ${HALO.toFixed(1)}, 2.0).g);
    all += w;
  }
  outColor = vec4(sum / all, 0.0, 1.0);
}`

/** Shadow of the devices on the backdrop itself. Costs one small draw when the camera, the light or a device moves. */
export class WallShadow {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private uniforms = {
    uWall: { value: null as THREE.Texture | null },
    /** x: shadow, y: halo, zw: where the halo sits next to the shadow. */
    uWallAmount: { value: new THREE.Vector4() },
    /** Colour of the shade that the picture of a wall shows itself, and 1 if there is one. */
    uWallShade: { value: new THREE.Vector4() },
  }
  private targets = [0, 1].map(() =>
    makeTarget(SIZE, SIZE, {
      type: THREE.UnsignedByteType,
      format: THREE.RGFormat,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapNearestFilter,
    }),
  )
  private caster = projector(
    {
      uCenter: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uAway: { value: new THREE.Vector3() },
      /** xy: way of the light along the wall per unit of distance, z: distance of the wall, w: half its side. */
      uFall: { value: new THREE.Vector4() },
    },
    'uniform vec3 uCenter; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uAway; uniform vec4 uFall;',
    `vec3 d = p.xyz - uCenter;
  float gap = uFall.z - dot(d, uAway);
  gl_Position = vec4((vec2(dot(d, uRight), dot(d, uUp)) + uFall.xy * gap) / uFall.w, 0.0, 1.0);`,
    'void main() { gl_FragColor = vec4(1.0); }',
    { depthTest: false, depthWrite: false },
  )
  private blur = seldom(
    new Fullscreen(BLUR, {
      tInput: { value: null as THREE.Texture | null },
      uStep: { value: new THREE.Vector2() },
      uSoft: { value: 1 },
    }),
  )
  private asked = ''
  private drawn = ''

  constructor(private shadow: GroundShadow) {
    seldom({ material: this.caster })
    const material = withLens(
      new THREE.ShaderMaterial({
        uniforms: { ...shadow.uniforms, ...backdropUniforms, ...this.uniforms },
        vertexShader: /* glsl */ `
#include <common>
varying vec2 vWall;
void main() {
  vec3 transformed = position;
  vWall = uv;
  #include <project_vertex>
}`,
        fragmentShader: /* glsl */ `
varying vec2 vWall;
uniform sampler2D uWall;
uniform vec4 uWallAmount, uWallShade;
${GROUND_SHADOW_PARS}
${BACKDROP_PARS}
void main() {
  float shade = texture2D(uWall, vWall).r * uWallAmount.x;
  float sky = 1.0 - texture2D(uWall, vWall + uWallAmount.zw).g * uWallAmount.y;
  vec3 backdrop = backdropHere();
  if (uShadowColor != vec3(0.0)) {
    float a = 1.0 - (1.0 - shade) * sky;
    gl_FragColor = vec4(uShadowColor * a, a);
    return;
  }
  // Behind the leaves in the picture the sun is gone already, so the device takes nothing more away there.
  vec3 light = uWallShade.w > 0.0
    ? mix(vec3(1.0), min(uWallShade.rgb / max(backdrop, 1e-3), 1.0), shade) * shadowTint(backdrop, vec3(sky))
    : shadowTint(backdrop, vec3((1.0 - shade) * sky));
  gl_FragColor = dimBackdrop(backdrop, light, vec3(0.0));
}`,
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
      }),
    )
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 8, 8), material)
    this.mesh.renderOrder = -20
    this.mesh.name = 'wall-shadow'
    this.mesh.visible = false
  }

  /**
   * Places the wall behind `subject`. Call it after the ground shadow got its
   * strength, which this takes over in part.
   */
  sync(
    shot: Shot,
    camera: THREE.Camera,
    bounds: THREE.Box3,
    subject: THREE.Sphere,
    toward: THREE.Vector3,
    moved: boolean,
  ) {
    const { background: b, set, lighting } = shot
    camera.matrixWorld.extractBasis(right, up, back)
    const wall = 1 - THREE.MathUtils.smoothstep(Math.abs(back.y), PITCH[0], PITCH[1])
    this.mesh.visible =
      lighting.shadow.enabled && set.id === 'none' && b.type === 'animated' && WALLS.has(b.animated.preset) && wall > 0
    if (!this.mesh.visible) return
    wanted(this.caster)
    wanted(this.blur.material)

    const { center, radius } = subject
    // The wall is just behind the corner of the devices that is furthest away.
    let behind = 0
    for (let i = 0; i < 8; i++) {
      corner.set(bounds[i & 1 ? 'max' : 'min'].x, bounds[i & 2 ? 'max' : 'min'].y, bounds[i & 4 ? 'max' : 'min'].z)
      behind = Math.max(behind, -corner.sub(center).dot(back))
    }
    const reach = behind + GAP * radius
    // Deep devices would throw their shadow so far that it no longer belongs to them.
    const distance = Math.min(behind, DEEPEST * radius) + GAP * radius
    const half = EXTENT * radius
    const facing = toward.dot(back)
    fall.set(-toward.dot(right), -toward.dot(up)).divideScalar(Math.max(facing, 0.05)).clampLength(0, STEEPEST)

    // Seen from the camera it is all the same whether a picture hangs here or, enlarged, further back.
    eye.setFromMatrixPosition(camera.matrixWorld)
    this.mesh.position.copy(center).addScaledVector(back, -distance).sub(eye)
    const away = -this.mesh.position.dot(back)
    const enlarged = (away + reach - distance) / Math.max(away, 1e-3)
    this.mesh.position.multiplyScalar(enlarged).add(eye)
    this.mesh.quaternion.setFromRotationMatrix(camera.matrixWorld)
    this.mesh.scale.setScalar(2 * half * enlarged)
    const { uShadowAmount } = this.shadow.uniforms
    const { x: key, y: sky } = uShadowAmount.value
    const offset = distance / (2 * half)
    this.uniforms.uWallAmount.value.set(
      key * wall * THREE.MathUtils.smoothstep(facing, BEHIND[0], BEHIND[1]),
      Math.min(1, sky * 0.85) * wall,
      fall.x * offset,
      fall.y * offset,
    )
    uShadowAmount.value.x *= 1 - wall
    uShadowAmount.value.y *= 1 - LIFT * wall
    const { preset, colors: [dark, light = dark] } = b.animated
    shade.set(dark).lerp(paint.set(light), 0.3)
    this.uniforms.uWallShade.value.set(shade.r, shade.g, shade.b, preset === 'paper' ? 1 : 0)

    const u = this.caster.uniforms
    u.uCenter.value.copy(center)
    u.uRight.value.copy(right)
    u.uUp.value.copy(up)
    u.uAway.value.copy(back).negate()
    u.uFall.value.set(fall.x, fall.y, distance, half)
    const soft = (SOFT * keySpread(lighting.key.softness) * distance * SIZE) / (2 * half)
    this.blur.uniforms.uSoft.value = Math.max(SHARPEST, soft)
    if (moved) this.drawn = ''
    this.asked = [...center, ...back, ...up, ...u.uFall.value, soft].map((v) => v.toFixed(4)).join()
  }

  /** Draws the shadow if anything about it changed. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    if (!this.mesh.visible || this.asked === this.drawn) return
    this.drawn = this.asked
    const [a, b] = this.targets
    renderer.setRenderTarget(a)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    drawCasters(renderer, scene, allDevices, this.caster, true)
    const { tInput, uStep } = this.blur.uniforms
    tInput.value = a.texture
    uStep.value.set(1 / SIZE, 0)
    this.blur.render(renderer, b)
    tInput.value = b.texture
    uStep.value.set(0, 1 / SIZE)
    this.blur.render(renderer, a)
    this.uniforms.uWall.value = a.texture
  }

  /** Gives the memory back until the next `render`. */
  free() {
    for (const t of this.targets) t.dispose()
    this.drawn = ''
  }

  dispose() {
    this.free()
    this.caster.dispose()
    this.blur.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

const right = new THREE.Vector3()
const up = new THREE.Vector3()
const back = new THREE.Vector3()
const corner = new THREE.Vector3()
const eye = new THREE.Vector3()
const fall = new THREE.Vector2()
const shade = new THREE.Color()
const paint = new THREE.Color()
