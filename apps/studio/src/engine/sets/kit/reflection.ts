import * as THREE from 'three'
import { pixelUniforms } from '../../lighting/pixel'
import { Fullscreen, makeTarget } from '../../pipeline/fullscreen'
import { lensUniforms } from '../../uniforms'

/** What a mirror image is drawn to: the scene as it is, then its colour and heights with mip levels. */
interface Buffers {
  scene: THREE.WebGLRenderTarget
  resolved: THREE.WebGLRenderTarget
  /** Size as a share of the frame. */
  scale: number
  /** How often each point of the floor looks into it. */
  looks: number
}

/** They take up memory once they are drawn to, and not before. */
const buffers = (scale: number, samples: number, looks: number): Buffers => ({
  scale,
  looks,
  scene: makeTarget(4, 4, { samples, depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4, THREE.FloatType) }),
  resolved: makeTarget(4, 4, { count: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
})

/**
 * Planar reflection that behaves like a real, slightly rough floor.
 *
 * The scene is drawn at half size or less from below the plane, with the same lens
 * and sub-pixel offset as the main camera, so accumulation, depth of field
 * and lens shift line up exactly. It always covers the whole frame. Large
 * exports are drawn in tiles, and blurred reflections reach across them. The floor then gathers it along a cone of
 * micro-facet normals. The cone grows with the distance a ray travels, which
 * keeps reflections crisp at the contact and lets them dissolve with height.
 */
export class PlanarReflection {
  readonly uniforms = {
    tMirror: { value: null as THREE.Texture | null },
    /** Red: height above the plane, premultiplied. Green: coverage. */
    tMirrorHeight: { value: null as THREE.Texture | null },
    /** x: strength, y: height of the plane, z: rotation of the gather pattern. */
    uMirror: { value: new THREE.Vector3() },
    uMirrorProject: { value: new THREE.Matrix4() },
    /** Maps clip space of the part being drawn to texture space of the whole frame: scale, offset. */
    uMirrorFrame: { value: new THREE.Vector4(0.5, 0.5, 0.5, 0.5) },
    /** x: how soon reflections fade with height on top of what a rough floor does, y: up to where bodies are dark. */
    uMirrorFade: { value: new THREE.Vector2(0, 0.04) },
    /** Colour that the floor gives to what it mirrors. */
    uMirrorTint: { value: new THREE.Color(1, 1, 1) },
    uMirrorLooks: { value: 14 },
  }
  private buffers = {
    /** For a realtime frame, on a floor that mirrors faintly. The finished picture fades in over it. */
    moving: buffers(0.36, 0, 5),
    /** For one of many sub-samples. They cover every pixel between them. */
    one: buffers(0.5, 0, 5),
    /** For one of a few, and for whatever mirrors so clearly that bright edges would turn into beads. */
    few: buffers(0.5, 4, 14),
  }
  private camera = new THREE.PerspectiveCamera()
  /** The main camera, but always for the whole frame. */
  private whole = new THREE.PerspectiveCamera()
  private size = new THREE.Vector2()
  private lens = new THREE.Vector2()
  private resolve = new Fullscreen(RESOLVE, {
    tColor: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uUnproject: { value: new THREE.Matrix4() },
    uPlane: { value: 0 },
  })

  constructor() {
    this.camera.matrixAutoUpdate = false
    this.camera.matrixWorldAutoUpdate = false
  }

  /**
   * Draws everything above `y` except `hidden`. Does nothing at zero strength.
   * `many` says that a sub-sample is one of enough to do without antialiasing.
   */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    y: number,
    strength: number,
    seed: number,
    many: boolean,
    hidden: readonly THREE.Object3D[],
  ) {
    const u = this.uniforms
    // Seen from below the plane is behind the camera's back.
    u.uMirror.value.set(camera.position.y > y ? strength : 0, y, seed * Math.PI * 2)
    if (u.uMirror.value.x <= 0) return
    const { whole } = this
    const { view } = camera
    const lens = lensUniforms.uLens.value
    this.lens.copy(lens)
    whole.fov = camera.fov
    whole.aspect = camera.aspect
    whole.zoom = camera.zoom
    whole.near = camera.near
    whole.far = camera.far
    whole.filmGauge = camera.filmGauge
    whole.filmOffset = camera.filmOffset
    if (view?.enabled) {
      const { fullWidth, fullHeight, offsetX, offsetY, width, height } = view
      const left = Math.round(offsetX)
      const top = Math.round(offsetY)
      // Its pixels are twice as large, so it needs wider steps between samples to come out as smooth.
      const dx = ((seed * 5.3) % 1) * 2 - 1
      const dy = ((seed * 11.9) % 1) * 2 - 1
      whole.setViewOffset(fullWidth, fullHeight, offsetX - left + dx, offsetY - top + dy, fullWidth, fullHeight)
      this.size.set(fullWidth, fullHeight)
      const sx = width / fullWidth
      const sy = height / fullHeight
      u.uMirrorFrame.value.set(
        sx / 2,
        sy / 2,
        sx / 2 + (left - dx) / fullWidth,
        1 - sy / 2 - (top - dy) / fullHeight,
      )
      // The aperture is measured in clip space, which now spans the whole frame.
      lens.set(lens.x * sx, lens.y * sy)
    } else {
      whole.clearViewOffset()
      renderer.getDrawingBufferSize(this.size)
      u.uMirrorFrame.value.setScalar(0.5)
    }
    const cheap = view?.enabled ? many && 'one' : strength < CLEAR && 'moving'
    const { scale, looks, scene: drawn, resolved } = this.buffers[cheap || 'few']
    this.size.multiplyScalar(Math.min(scale, MAX_SIZE / Math.max(this.size.x, this.size.y))).ceil()
    drawn.setSize(this.size.x, this.size.y)
    resolved.setSize(this.size.x, this.size.y)
    u.uMirrorLooks.value = looks
    u.tMirror.value = resolved.textures[0]
    u.tMirrorHeight.value = resolved.textures[1]
    u.uMirrorProject.value.multiplyMatrices(whole.projectionMatrix, camera.matrixWorldInverse)

    // Mirroring the world flips handedness. Flipping the image as well makes
    // it an ordinary camera again, so front faces stay front faces.
    const c = this.camera
    c.matrixWorld.copy(camera.matrixWorld).premultiply(mirror.makeScale(1, -1, 1).setPosition(0, 2 * y, 0))
    c.matrixWorld.multiply(flip)
    c.matrixWorldInverse.copy(c.matrixWorld).invert()
    c.projectionMatrix.copy(whole.projectionMatrix)
    c.projectionMatrix.elements[8] *= -1
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert()
    c.near = camera.near
    c.far = camera.far

    const visible = hidden.filter((o) => o.visible)
    for (const o of visible) o.visible = false
    const auto = scene.matrixWorldAutoUpdate
    scene.matrixWorldAutoUpdate = false
    lens.x *= -1
    const pixel = pixelUniforms.uPixel.value
    pixelUniforms.uPixel.value = 2 / this.size.y
    const target = renderer.getRenderTarget()
    renderer.setRenderTarget(drawn)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(scene, c)
    lens.copy(this.lens)
    pixelUniforms.uPixel.value = pixel
    scene.matrixWorldAutoUpdate = auto
    for (const o of visible) o.visible = true

    const r = this.resolve.uniforms
    r.tColor.value = drawn.texture
    r.tDepth.value = drawn.depthTexture
    r.uUnproject.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse)
    r.uPlane.value = y
    this.resolve.render(renderer, resolved)
    renderer.setRenderTarget(target)
  }

  dispose() {
    for (const { scene, resolved } of Object.values(this.buffers)) {
      scene.dispose()
      resolved.dispose()
    }
    this.resolve.dispose()
  }
}

/** Strength from which on a reflection is looked at as closely as the devices. */
const CLEAR = 0.5
/** Longest side of the reflection in pixels. */
const MAX_SIZE = 2048

const mirror = new THREE.Matrix4()
const flip = new THREE.Matrix4().makeScale(-1, 1, 1)

const RESOLVE = /* glsl */ `
layout(location = 1) out vec4 outHeight;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform mat4 uUnproject;
uniform float uPlane;
void main() {
  vec4 c = texture(tColor, vUv);
  float depth = texture(tDepth, vUv).r;
  // Colour is the mean of four samples and depth is one of them. Where that one missed the body, its neighbours know
  // better. Taken for as high as the sky, an outline would be cut out of blurred reflections.
  if (depth >= 1.0 && c.a > 0.0) {
    vec2 px = 1.0 / vec2(textureSize(tDepth, 0));
    for (int i = 0; i < 9; i++) depth = min(depth, texture(tDepth, vUv + vec2(i % 3 - 1, i / 3 - 1) * px).r);
  }
  vec4 p = uUnproject * vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
  float height = p.y / p.w - uPlane;
  // Parts that reach through the plane only show what is above it.
  float above = step(-0.002, height);
  float a = clamp(c.a, 0.0, 1.0) * above;
  outColor = vec4(min(c.rgb, vec3(16.0)) * above, a);
  outHeight = vec4(max(height, 0.0) * a, a, 0.0, 1.0);
}
`

export const MIRROR_PARS = /* glsl */ `
uniform sampler2D tMirror;
uniform sampler2D tMirrorHeight;
uniform vec3 uMirror;
uniform mat4 uMirrorProject;
uniform vec4 uMirrorFrame;
uniform vec2 uMirrorFade;
uniform vec3 uMirrorTint;
uniform int uMirrorLooks;
varying vec4 vClip;

vec2 mirrorUv(vec2 uv) { return vec2(1.0 - uv.x, uv.y); }

vec2 mirrorScreen(vec3 p, vec3 ray, float reach) {
  vec3 hit = p + ray * reach;
  hit.y = 2.0 * uMirror.y - hit.y;
  vec4 c = uMirrorProject * vec4(hit, 1.0);
  return c.xy / c.w * 0.5;
}

/** What a floor point \`p\` with normal \`n\` mirrors, premultiplied. */
vec4 mirrorSample(vec3 p, vec3 view, vec3 n, float roughness) {
  vec2 here = vClip.xy / vClip.w * uMirrorFrame.xy + uMirrorFrame.zw;
  vec2 texels = vec2(textureSize(tMirror, 0));
  float cone = roughness * roughness * 0.42;
  // Height of whatever is reflected here. Wider looks only count where nothing is straight ahead. They are as wide in
  // every size of picture, and the widest is for floors so rough that they mirror what is far off to the side.
  float whole = log2(max(texels.x, texels.y));
  vec2 h = textureLod(tMirrorHeight, mirrorUv(here), 0.0).rg;
  h += textureLod(tMirrorHeight, mirrorUv(here), whole - 6.8).rg * 0.1;
  h += textureLod(tMirrorHeight, mirrorUv(here), whole - 4.8).rg * 0.02;
  if (cone > 0.04) h += textureLod(tMirrorHeight, mirrorUv(here), whole - 2.0).rg * 0.01 * smoothstep(0.04, 0.16, cone);
  if (h.g < 3e-4) return vec4(0.0);
  float height = h.r / h.g;
  vec3 ideal = reflect(-view, vec3(0.0, 1.0, 0.0));
  float reach = height / max(ideal.y, 0.04);
  vec2 base = mirrorScreen(p, ideal, reach);
  // Waves move what they mirror. Taken at face value they would throw the look at something tall right past it and
  // tear holes into its mirror image.
  cone += 0.02 * uGrain.y;
  n = settled(n, vec3(0.0, 1.0, 0.0), 0.4 * cone + 0.1 / (1.0 + height), 0.2 * cone);
  vec4 sum = vec4(0.0);
  float looks = float(uMirrorLooks);
  // Every sub-sample looks at other angles, so that few of them do not add up to rings.
  float ring = fract(0.5 + uMirror.z * 2.3);
  for (int i = 0; i < uMirrorLooks; i++) {
    float u = (float(i) + ring) / looks;
    float slope = cone * sqrt(u / (1.0 - u * 0.96));
    float a = float(i) * 2.39996323 + uMirror.z;
    vec3 facet = normalize(n + vec3(cos(a), 0.0, sin(a)) * slope);
    vec3 ray = reflect(-view, facet);
    ray.y = max(ray.y, 0.02);
    vec2 shift = mirrorScreen(p, ray, reach) - base;
    vec2 uv = here + shift;
    // Neighbouring taps overlap through the mip chain, so few of them look like many.
    float spread = length(shift * texels);
    float lod = log2(1.0 + spread * 2.06 / sqrt(looks));
    vec2 inside = smoothstep(vec2(-0.02), vec2(0.02), uv) * smoothstep(vec2(-0.02), vec2(0.02), 1.0 - uv);
    sum += textureLod(tMirror, mirrorUv(uv), lod) * inside.x * inside.y;
  }
  sum *= exp(-height * (roughness * 0.9 + uMirrorFade.x)) * smoothstep(3e-4, 1.5e-3, h.g) / looks;
  // Hardly any light finds its way to the lowest millimetres of a body, and the floor mirrors just those next to it.
  sum.rgb *= uMirrorTint * mix(0.25, 1.0, smoothstep(0.0, uMirrorFade.y, height));
  return sum;
}
`
