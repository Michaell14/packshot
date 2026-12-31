import * as THREE from 'three'
import { withLens } from '../uniforms'
import { BACKDROP_PARS, backdropUniforms } from './backdrop'
import { GOBO_PARS, goboUniforms } from './gobo'
import { GROUND_SHADOW_PARS, type GroundShadow } from './ground-shadow'
import { lightUniforms } from './light-shader'
import { GLOW_PARS, glowUniforms } from './screen-glow'

const white = new THREE.Color(1, 1, 1)

/** Ground for shots without a set: catches shadows, the gobo and screen light, and is otherwise invisible. */
export function shadowCatcher(shadow: GroundShadow): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  /** Colour of the key light next to that of the fill, which is what is left in a shadow. */
  const uKeyTint = { value: new THREE.Color(1, 1, 1) }
  const material = withLens(
    new THREE.ShaderMaterial({
      uniforms: { ...shadow.uniforms, ...goboUniforms, ...glowUniforms, ...backdropUniforms, uKeyTint },
      vertexShader: /* glsl */ `
#include <common>
varying vec3 vGround;
varying vec2 vPlane;
void main() {
  vec3 transformed = position;
  vGround = (modelMatrix * vec4(position, 1.0)).xyz;
  vPlane = position.xz * 2.0;
  #include <project_vertex>
}`,
      fragmentShader: /* glsl */ `
varying vec3 vGround;
varying vec2 vPlane;
uniform vec3 uKeyTint;
${GROUND_SHADOW_PARS}
${BACKDROP_PARS}
${GOBO_PARS}
${GLOW_PARS}
void main() {
  vec2 l = groundLight(vGround.xz);
  float touch = touchLight(vGround.xz, 0.0);
  float fade = smoothstep(1.0, 0.45, length(vPlane));
  // Pattern and device block the same lamp, so where they cross it gets no darker.
  l.x = min(l.x, 1.0 - uShadowAmount.x * (1.0 - goboLight(vGround)) * fade);
  vec3 backdrop = backdropHere();
  vec3 glow = backdrop * screenGlow(vGround, vec3(0.0, 1.0, 0.0)) * (0.6 * l.y * touch * fade);
  if (uShadowColor != vec3(0.0)) {
    float a = 1.0 - l.x * l.y * touch;
    gl_FragColor = vec4(uShadowColor * a + glow, a);
    return;
  }
  vec3 key = 1.0 - (1.0 - l.x) * uKeyTint / mix(vec3(1.0), uKeyTint, uShadowAmount.x);
  gl_FragColor = dimBackdrop(backdrop, shadowTint(backdrop, key * l.y * touch), glow);
}`,
      transparent: true,
      premultipliedAlpha: true,
      // The lens blur of a realtime frame goes by depth. Without its own, a shadow would blur like the horizon.
      depthWrite: true,
    }),
  )
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 24, 24).rotateX(-Math.PI / 2), material)
  plane.renderOrder = -10
  plane.name = 'catcher'
  plane.onBeforeRender = (_renderer, scene) => {
    const key = scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight)
    if (!key) return
    const { r, g, b } = (key as THREE.DirectionalLight).color
    const fill = lightUniforms.uLightTint.value
    const c = uKeyTint.value.setRGB(r / fill.r, g / fill.g, b / fill.b)
    // The backdrop does not show the colour of the lamp itself, so its shadow only hints at it.
    c.multiplyScalar(1 / Math.max(c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722, 1e-3)).lerp(white, 0.5)
  }
  return plane
}
