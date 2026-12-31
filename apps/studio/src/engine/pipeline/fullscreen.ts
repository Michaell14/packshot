import * as THREE from 'three'

export const geometry = new THREE.BufferGeometry()
geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2))
geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Number.POSITIVE_INFINITY)

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

export const FULLSCREEN_VERTEX = /* glsl */ `
in vec2 position;
out vec2 vUv;
void main() {
  vUv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`

/** Materials outside of the scene that `Warmup` has compiled ahead of their first draw. */
export const unseen = new Set<THREE.Material>()

/** Those that most pictures do without. Their turn comes one by one, once the first picture is there. */
export const spare = new Set<THREE.Material>()

/** Everything that only a picture at rest is made with. */
const resting = new Set<THREE.Material>()

/** Puts a material on the first list. */
export function ahead<M extends THREE.Material>(material: M): M {
  unseen.add(material)
  material.addEventListener('dispose', () => {
    unseen.delete(material)
    spare.delete(material)
    resting.delete(material)
  })
  return material
}

/** Moves a pass to the second one. */
export function seldom<P extends { material: THREE.Material }>(pass: P): P {
  unseen.delete(pass.material)
  spare.add(pass.material)
  return pass
}

/** Puts off a pass that no picture needs before its first sub-sample. */
export function atRest<P extends { material: THREE.Material }>(pass: P): P {
  resting.add(pass.material)
  return seldom(pass)
}

/** Moves its material back, because the next picture needs it. */
export function wanted(material: THREE.Material) {
  if (spare.delete(material)) unseen.add(material)
}

/** Does so with all that sub-samples are made with. */
export function wantedAtRest() {
  for (const material of resting) wanted(material)
}

/** A fragment program over the whole target, drawn with one triangle. */
export class Fullscreen<U extends Record<string, THREE.IUniform>> {
  readonly material: THREE.RawShaderMaterial
  readonly uniforms: U
  private scene = new THREE.Scene()

  constructor(fragment: string, uniforms: U, options: Partial<THREE.ShaderMaterialParameters> = {}) {
    this.uniforms = uniforms
    this.material = ahead(
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: FULLSCREEN_VERTEX,
        fragmentShader: `precision highp float;\nprecision highp int;\nin vec2 vUv;\nlayout(location = 0) out vec4 outColor;\n${fragment}`,
        uniforms,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
        ...options,
      }),
    )
    const mesh = new THREE.Mesh(geometry, this.material)
    mesh.frustumCulled = false
    this.scene.add(mesh)
    this.scene.matrixAutoUpdate = false
  }

  render(renderer: THREE.WebGLRenderer, target?: THREE.WebGLRenderTarget | null) {
    if (target !== undefined) renderer.setRenderTarget(target)
    renderer.render(this.scene, camera)
  }

  dispose() {
    this.material.dispose()
  }
}

export function makeTarget(
  w: number,
  h: number,
  options: THREE.RenderTargetOptions = {},
): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
    ...options,
  })
}
