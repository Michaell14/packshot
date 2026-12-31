import * as THREE from 'three'
import { ahead, makeTarget } from '../pipeline/fullscreen'

/** Renderer layers that let depth-only passes draw what casts shadows and skip the rest. */
export const DEVICE_CASTERS = 1
export const SET_CASTERS = 2

const FAR = 1e4

/** For passes whose shader does its own projection, so the camera only has to see every device. */
export const allDevices = new THREE.OrthographicCamera(-FAR, FAR, FAR, -FAR, -FAR, FAR)
allDevices.layers.set(DEVICE_CASTERS)

/** Files the casters under `root` in a layer. Call it when meshes were added. */
export function markCasters(root: THREE.Object3D, layer: number) {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.castShadow) o.layers.enable(layer)
  })
}

/** Whether merged casters are drawn without the details that a soft shadow cannot show. */
export const detail = { coarse: false }

/**
 * Draws the casters a camera's layers select, all with one material. World
 * matrices must be current. `coarse` is for shadows on the ground and on walls.
 */
export function drawCasters(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  material: THREE.Material,
  coarse = false,
) {
  const { overrideMaterial, matrixWorldAutoUpdate } = scene
  scene.overrideMaterial = material
  scene.matrixWorldAutoUpdate = false
  detail.coarse = coarse
  renderer.render(scene, camera)
  detail.coarse = false
  scene.overrideMaterial = overrideMaterial
  scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate
}

/**
 * A material for `drawCasters` that places every vertex by itself. `project`
 * turns the world position `p` into clip space.
 */
export function projector<U extends Record<string, THREE.IUniform>>(
  uniforms: U,
  pars: string,
  project: string,
  fragment: string,
  options: Partial<THREE.ShaderMaterialParameters> = {},
): THREE.ShaderMaterial & { uniforms: U } {
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
#include <common>
#include <batching_pars_vertex>
${pars}
void main() {
  #include <batching_vertex>
  vec4 p = vec4(position, 1.0);
  #ifdef USE_BATCHING
    p = batchingMatrix * p;
  #endif
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif
  p = modelMatrix * p;
  ${project}
}`,
    fragmentShader: `${pars}\n${fragment}`,
    side: THREE.DoubleSide,
    ...options,
  })
  return ahead(material as THREE.ShaderMaterial & { uniforms: U })
}

/** A target that is only there for its depth, to be read as plain numbers. */
export function depthTarget(
  width: number,
  height: number,
  type: THREE.TextureDataType = THREE.UnsignedShortType,
): THREE.WebGLRenderTarget {
  const map = new THREE.DepthTexture(width, height, type)
  map.minFilter = map.magFilter = THREE.NearestFilter
  return makeTarget(width, height, {
    // Nobody reads the colour, so it is as small as it can be.
    type: THREE.UnsignedByteType,
    format: THREE.RedFormat,
    depthBuffer: true,
    depthTexture: map,
  })
}
