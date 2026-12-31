import * as THREE from 'three'

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const CORNERS = [0, 0, 1, 0, 0, 1, 1, 1]
const everywhere = new THREE.Sphere(new THREE.Vector3(), Number.POSITIVE_INFINITY)

/** Unit square as two triangles. Origin top-left, like everything in this folder. */
export function quadGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CORNERS), 2))
  g.setIndex([0, 2, 1, 1, 2, 3])
  g.instanceCount = 1
  g.boundingSphere = everywhere
  return g
}

/** Places a point given in frame pixels, y down. */
export const FRAME = /* glsl */ `
uniform vec2 uFrame;
vec4 toClip(vec2 px) { return vec4(px.x / uFrame.x * 2.0 - 1.0, 1.0 - px.y / uFrame.y * 2.0, 0.0, 1.0); }
`

/** A rotated box with room around it for soft edges and shadows. */
export const BOX_VERTEX = /* glsl */ `
in vec2 position;
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform vec2 uTurn;
uniform float uPad;
out vec2 vLocal;
out vec2 vUv;
${FRAME}
void main() {
  vLocal = (position * 2.0 - 1.0) * (uHalf + uPad);
  vec2 px = uCenter + vec2(uTurn.x * vLocal.x - uTurn.y * vLocal.y, uTurn.y * vLocal.x + uTurn.x * vLocal.y);
  vUv = vec2(px.x, uFrame.y - px.y) / uFrame;
  gl_Position = toClip(px);
}
`

export const boxUniforms = () => ({
  uFrame: { value: new THREE.Vector2(1, 1) },
  uCenter: { value: new THREE.Vector2() },
  uHalf: { value: new THREE.Vector2() },
  /** Cosine and sine of the rotation, clockwise on screen. */
  uTurn: { value: new THREE.Vector2(1, 0) },
  uPad: { value: 0 },
})

/** Layers in front are drawn on graded, encoded colour. Behind the devices everything is linear. */
export const ENCODE = /* glsl */ `
uniform float uEncode;
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 toLinear(vec3 e) {
  return mix(e / 12.92, pow((e + 0.055) / 1.055, vec3(2.4)), step(0.04045, e));
}
// Premultiplied linear to whatever the target holds.
vec4 encode(vec4 c) {
  return uEncode > 0.5 && c.a > 0.0 ? vec4(toSrgb(c.rgb / c.a) * c.a, c.a) : c;
}
`

/** Distance to a rounded box in xy half extents, with its outward direction in yz. */
export const ROUNDED_BOX = /* glsl */ `
vec3 roundedBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - halfSize + radius;
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  vec2 o = max(q, 0.0);
  float reach = length(o);
  float d = reach + min(max(q.x, q.y), 0.0) - radius;
  if (q.x > 0.0 && q.y > 0.0) return vec3(d, s * q / reach);
  return vec3(d, q.x > q.y ? vec2(s.x, 0.0) : vec2(0.0, s.y));
}
`

/** A small program drawn over a box instead of the whole frame. Output is premultiplied. */
export class Quad<U extends Record<string, THREE.IUniform>> {
  private scene = new THREE.Scene()
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>

  /** With `replace` the program does its own compositing and overwrites the target. */
  constructor(vertex: string, fragment: string, readonly uniforms: U, replace = false) {
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: `precision highp float;\nprecision highp int;\n${vertex}`,
      fragmentShader: `precision highp float;\nprecision highp int;\nlayout(location = 0) out vec4 outColor;\n${fragment}`,
      uniforms,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      ...(replace
        ? { blending: THREE.NoBlending }
        : {
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
          }),
    })
    this.mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>(quadGeometry(), material)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
    this.scene.matrixAutoUpdate = false
  }

  render(renderer: THREE.WebGLRenderer, geometry?: THREE.BufferGeometry) {
    if (geometry) this.mesh.geometry = geometry
    renderer.render(this.scene, camera)
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
