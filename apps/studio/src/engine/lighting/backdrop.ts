import * as THREE from 'three'
import { UNDEVELOPED } from '../pipeline/film'
import { filmUniforms } from '../uniforms'

/**
 * The picture behind the scene, for materials that shade it instead of
 * covering it. The scene is drawn over the backdrop with ordinary alpha, which
 * can only darken all of it alike. Knowing what is there makes shadows with a
 * colour and light that dark paper swallows possible.
 */
export const backdropUniforms = {
  uBackdrop: { value: null as THREE.Texture | null },
  /** Pixels to picture. xy: scale, zw: offset. */
  uBackdropArea: { value: new THREE.Vector4(1, 1, 0, 0) },
  ...filmUniforms,
}

/** Call it before the scene is drawn. `region` is the part of the picture that the frame of `w` by `h` pixels shows. */
export function setBackdrop(picture: THREE.Texture, region: THREE.Vector4, w: number, h: number) {
  backdropUniforms.uBackdrop.value = picture
  backdropUniforms.uBackdropArea.value.set(region.x / w, region.y / h, region.z, region.w)
}

export const BACKDROP_PARS = /* glsl */ `
uniform sampler2D uBackdrop;
uniform vec4 uBackdropArea;
${UNDEVELOPED}
vec3 backdropHere() {
  return texture2D(uBackdrop, gl_FragCoord.xy * uBackdropArea.xy + uBackdropArea.zw).rgb;
}
/** Output that multiplies the backdrop by \`light\` and adds \`extra\`. */
vec4 dimBackdrop(vec3 backdrop, vec3 light, vec3 extra) {
  light = dimmed(backdrop, light);
  float kept = min(light.r, min(light.g, light.b));
  return vec4(backdrop * (light - kept) + extra, 1.0 - kept);
}
`
