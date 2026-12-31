import * as THREE from 'three'

/**
 * Depth for a picture mounted behind clear glass. Each pixel refracts its view
 * ray where it enters and follows it down to the picture, so bevel and sides
 * show the picture as cut glass does: displaced, squeezed, and mirrored where
 * the ray meets a polished side from within. All of it is one lookup, without
 * a second layer to draw.
 */

const REFRACTION = 1 / 1.5
/** Share of the light that a side throws back into the glass, slightly green as every thick pane. */
const MIRRORED = 'vec3(0.6, 0.68, 0.65)'

/** Share of the light that gets through a side. Half of the loss shows on a bevel, which draws it on any picture. */
const CUT = 'vec3(0.5, 0.58, 0.56)'

/** Light that shines out of the two broken edges of a bevel: what lamps send through the pane from all sides. */
const ARRIS = /* glsl */ `
{
  vec3 piped = max(0.5 * radiance, uRoomTop + 0.12 * uSheenLight) * vec3(0.93, 1.0, 0.97);
  outgoingLight += piped * smoothstep(40.0, 160.0, curved);
}
#include <opaque_fragment>`

const VARYINGS = 'varying vec3 vGlassPoint, vGlassRay;'

const PARS = /* glsl */ `
/** xy: half size of the picture, z: its height in the frame of the model. */
uniform vec3 uMount;
${VARYINGS}
vec2 mountUv;
vec3 mountTint;

void lookIntoGlass() {
  // Every facet refracts as a flat one. Bent normals would jump between neighbours on a narrow
  // bevel, and the picture there would be read far too blurred.
  vec3 ray = normalize(vGlassRay), normal = normalize(cross(dFdx(vGlassPoint), dFdy(vGlassPoint)));
  normal *= dot(ray, normal) > 0.0 ? -1.0 : 1.0;
  float facing = clamp(-dot(ray, normal), 0.0, 1.0);
  ray = refract(ray, normal, ${REFRACTION.toFixed(4)});
  ray.z = min(ray.z, -0.1);
  vec2 p = vGlassPoint.xy + ray.xy * ((uMount.z - vGlassPoint.z) / ray.z);
  vec2 over = max(abs(p) - uMount.xy, 0.0);
  p -= 2.0 * sign(p) * over;
  mountUv = 0.5 + vec2(0.5, -0.5) * p / uMount.xy;
  float past = max(over.x, over.y);
  mountTint = mix(vec3(1.0), ${MIRRORED}, clamp(past / max(fwidth(past), 1e-6), 0.0, 1.0));
  // What a surface reflects does not get through it, and a cut face lets less through than the front.
  mountTint *= (1.0 - pow(1.0 - facing, 5.0)) * mix(${CUT}, vec3(1.0), normal.z * normal.z);
}
`

export interface Mount {
  w: number
  h: number
  /** Height of the picture. Where the geometry itself lies there, it is shown as it is. */
  z: number
}

/** Moves the picture of a `kit.screen()` material into the glass in front of it. All values in world units. */
export function laminate(material: THREE.Material): (mount: Mount) => void {
  const mount = { value: new THREE.Vector3() }
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.uniforms.uMount = mount
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${VARYINGS}\nvoid main() {`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vGlassPoint = position;
vGlassRay = position - (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;`,
      )
    const [head, body] = shader.fragmentShader.split('varying vec2 vScreenUv;')
    shader.fragmentShader = `${head}varying vec2 vScreenUv;\n${PARS}${body
      .replaceAll('vScreenUv', 'mountUv')
      .replace('void main() {', 'void main() {\nlookIntoGlass();')
      .replace('totalEmissiveRadiance = screenColor();', 'totalEmissiveRadiance = mountTint * screenColor();')
      .replace('#include <opaque_fragment>', ARRIS)}`
  }
  material.customProgramCacheKey = function () {
    return `${key.call(this)}|laminate`
  }
  return ({ w, h, z }) => void mount.value.set(w / 2, h / 2, z)
}
