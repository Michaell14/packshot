import * as THREE from 'three'
import { lightUniforms } from '../../lighting/light-shader'
import { ahead } from '../../pipeline/fullscreen'

const SIZE = 1536

/**
 * Key light shadows between the parts of a set.
 *
 * The scene's own shadow map is fitted tightly around the devices to keep
 * them crisp. Sets are much larger, so they get a map of their own. Like the
 * main one it follows the light across its area while the image refines, which
 * turns a small filter kernel into a physically soft penumbra.
 */
export class SolidShadow {
  readonly uniforms = {
    uSolidMap: { value: null as THREE.Texture | null },
    uSolidMatrix: { value: new THREE.Matrix4() },
    /** x: filter radius in map units, y: normal offset in world units, z: turn of the filter. */
    uSolidFilter: { value: new THREE.Vector3() },
  }
  private target: THREE.WebGLRenderTarget
  private camera = new THREE.OrthographicCamera()
  private scene = new THREE.Scene()
  private depth = ahead(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }))
  private sphere = new THREE.Sphere()
  private box = new THREE.Box3()
  private drawn = ''
  private toward = new THREE.Vector3()

  constructor() {
    const map = new THREE.DepthTexture(SIZE, SIZE, THREE.FloatType)
    map.compareFunction = THREE.LessEqualCompare
    map.minFilter = map.magFilter = THREE.LinearFilter
    this.target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthTexture: map, generateMipmaps: false })
    this.uniforms.uSolidMap.value = map
    this.scene.matrixWorldAutoUpdate = false
    this.scene.overrideMaterial = this.depth
  }

  /** Call after casters moved or changed shape. `near` limits the map to the part that matters. */
  fit(casters: THREE.Object3D, near?: THREE.Sphere) {
    if (near) this.sphere.copy(near)
    else this.box.setFromObject(casters).getBoundingSphere(this.sphere)
    this.drawn = ''
  }

  render(renderer: THREE.WebGLRenderer, casters: THREE.Object3D, key: THREE.DirectionalLight, seed: number | null) {
    this.toward.copy(key.position).sub(key.target.position).normalize()
    const { x, y, z } = this.toward
    const r = this.sphere.radius * 1.02
    const texel = 1 / SIZE
    // A refining image spreads the light by itself, so the filter only bridges the gaps between samples.
    const spread = lightUniforms.uKeySize.value * (seed === null ? 0.3 : 0.14)
    this.uniforms.uSolidFilter.value.set(Math.max(texel * 1.5, spread), (r * 5) / SIZE, seed ?? 0)
    const id = `${x.toFixed(6)},${y.toFixed(6)},${z.toFixed(6)}`
    if (id === this.drawn) return
    this.drawn = id
    const c = this.camera
    c.left = c.bottom = -r
    c.right = c.top = r
    c.near = 0
    c.far = r * 4
    c.position.copy(this.sphere.center).addScaledVector(this.toward, r * 2)
    c.up.set(0, Math.abs(y) > 0.99 ? 0 : 1, Math.abs(y) > 0.99 ? 1 : 0)
    c.lookAt(this.sphere.center)
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    this.uniforms.uSolidMatrix.value
      .copy(BIAS)
      .multiply(c.projectionMatrix)
      .multiply(c.matrixWorldInverse)

    const target = renderer.getRenderTarget()
    const parent = casters.parent
    this.scene.children = [casters]
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(this.scene, c)
    renderer.setRenderTarget(target)
    this.scene.children = []
    casters.parent = parent
  }

  dispose() {
    this.target.depthTexture?.dispose()
    this.target.dispose()
    this.depth.dispose()
  }
}

const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)

export const SOLID_SHADOW_PARS = /* glsl */ `
uniform highp sampler2DShadow uSolidMap;
uniform mat4 uSolidMatrix;
uniform vec3 uSolidFilter;
/** Share of the key light that other parts of the set let through. */
float solidLight(vec3 p, vec3 n) {
  vec3 c = (uSolidMatrix * vec4(p + n * uSolidFilter.y, 1.0)).xyz;
  vec2 border = abs(c.xy - 0.5);
  float known = 1.0 - smoothstep(0.42, 0.49, max(border.x, border.y));
  if (known <= 0.0) return 1.0;
  c.z = min(c.z - 0.0006, 0.9999);
  float lit = 0.0;
  // A different turn per pixel trades the steps between taps for fine grain, which refining averages out.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float turn = 6.2831853 * (grain + uSolidFilter.z);
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996323 + turn;
    vec2 o = vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 16.0) * uSolidFilter.x;
    lit += texture(uSolidMap, vec3(c.xy + o, c.z));
  }
  return mix(1.0, lit / 16.0, known);
}
`
