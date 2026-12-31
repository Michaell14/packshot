import * as THREE from 'three'
import type { CaseSpec } from './specs'

/**
 * Depth for a watch screen. The picture is not printed on the crystal: it
 * glows on a panel about a millimetre below. Each pixel refracts its view ray
 * at the glass and looks up where it meets the panel, so the black border
 * grows and shrinks around the picture as the watch turns, and bends with a
 * domed crystal.
 */

const PARS = /* glsl */ `
/** Half size of the lit area, then size and exponent of its corner superellipse. */
uniform vec4 uPanel;
/** Local z of the front, depth of the panel, its sag towards the edge, and the ratio of refraction. */
uniform vec4 uGlass;
varying vec3 vGlassPoint;
varying vec3 vGlassNormal;
varying vec3 vGlassRay;
vec2 panelUv;
float panelLit;

void lookThroughGlass() {
  vec3 ray = refract(normalize(vGlassRay), normalize(vGlassNormal), uGlass.w);
  ray.z = min(ray.z, -0.2);
  vec3 p = vGlassPoint;
  for (int i = 0; i < 3; i++) {
    vec2 q = p.xy / uPanel.xy;
    float z = uGlass.x - uGlass.y - uGlass.z * dot(q, q);
    p = vGlassPoint + ray * ((z - vGlassPoint.z) / ray.z);
  }
  panelUv = vec2(0.5, 0.5) + vec2(0.5, -0.5) * p.xy / uPanel.xy;

  // Distance to the edge: exact on the sides, first order around the corners.
  vec2 side = abs(p.xy) - uPanel.xy;
  vec2 corner = max(side / uPanel.z + 1.0, 0.0);
  float edge = max(side.x, side.y);
  if (corner.x > 0.0 && corner.y > 0.0) {
    vec2 slope = pow(corner, vec2(uPanel.w - 1.0));
    float f = dot(slope, corner);
    edge = uPanel.z * (f - pow(f, 1.0 - 1.0 / uPanel.w)) / length(slope);
  }
  float pixel = max(fwidth(edge), 1e-4);
  panelLit = 1.0 - smoothstep(-0.5, 0.5, edge / pixel);
}
`

/** Moves the picture of a `kit.screen()` material below its glass. Geometry is in millimetres. */
export function sunken<T extends THREE.Material>(material: T, spec: CaseSpec): T {
  const { active, depth } = spec
  const uniforms = {
    uPanel: { value: new THREE.Vector4(active.w / 2, active.h / 2, active.box, active.n) },
    uGlass: { value: new THREE.Vector4(depth / 2, active.below, active.sag, 1 / active.ior) },
  }
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    const varyings = 'varying vec3 vGlassPoint;\nvarying vec3 vGlassNormal;\nvarying vec3 vGlassRay;'
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${varyings}\nvoid main() {`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vGlassPoint = position;
vGlassNormal = normal;
vGlassRay = position - (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;`,
      )
    const [head, body] = shader.fragmentShader.split('varying vec2 vScreenUv;')
    shader.fragmentShader = `${head}varying vec2 vScreenUv;\n${PARS}${body
      .replaceAll('vScreenUv', 'panelUv')
      .replace('void main() {', 'void main() {\nlookThroughGlass();')
      .replace('totalEmissiveRadiance = screenColor();', 'totalEmissiveRadiance = panelLit * screenColor();')}`
  }
  material.customProgramCacheKey = function () {
    return `${key.call(this)}|sunken`
  }
  return material
}
