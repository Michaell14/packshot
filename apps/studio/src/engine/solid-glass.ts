import * as THREE from 'three'

/**
 * A device cast in clear glass. Straight on, what is behind it shows through
 * nearly untouched. Where the surface turns away, light takes a longer, bent
 * way: rims show the room from another direction, a little green. Every edge
 * draws two lines, as cut glass does: a bright one, where lamps shine through
 * from the far side, and next to it a dark one, where no way leads out.
 */
const LOOK_THROUGH = /* glsl */ `
#include <opaque_fragment>
{
  vec3 toEye = normalize(vViewPosition);
  float away = 1.0 - abs(dot(normal, toEye));
  // What stands in the room where the bent ray goes, see room.ts for the map.
  vec3 through = transformDirectionByInverseViewMatrix(refract(-toEye, normal, 0.6), viewMatrix);
  vec3 bent = uRoomFrame * through;
  vec3 seen = textureLod(uRoomMap, 0.5 + 0.25 * bent.xy * sqrt(2.0 / max(1.0 - bent.z, 0.01)), 0.0).rgb;
  // The map holds dark rooms brighter than they are.
  seen *= pow(max(dot(seen, vec3(0.2126, 0.7152, 0.0722)), 1e-3), 0.54) * 0.83;
  // Bent up it finds the lit part of the wall, bent down the floor in the shade of the device.
  float raised = through.y + transformDirectionByInverseViewMatrix(toEye, viewMatrix).y;
  seen *= clamp(1.0 + 1.3 * raised, 0.45, 1.7);
  float depth = smoothstep(0.1, 0.92, away);
  vec3 body = seen * mix(vec3(0.95, 0.98, 0.97), vec3(0.46, 0.6, 0.55), depth);
  float solid = mix(0.1, 0.94, depth);

  // A flat face has no lines, however steep it stands.
  float edge = smoothstep(4.0, 14.0, length(fwidth(normal)) / max(length(fwidth(vViewPosition)), 1e-6));
  float bright = edge * smoothstep(0.2, 0.32, away) * (1.0 - smoothstep(0.42, 0.54, away));
  float dark = edge * smoothstep(0.48, 0.6, away) * (1.0 - smoothstep(0.76, 0.92, away));
  vec3 lamps = max(min(radiance, 1.4) * 0.7, uRoomTop + seen * 0.7);
  body = mix(body, lamps * vec3(0.94, 1.0, 0.98), 0.8 * bright) * (1.0 - 0.8 * dark);
  solid = max(solid, 0.9 * max(bright, dark));
  gl_FragColor = vec4(gl_FragColor.rgb + body * solid, solid);
}`

export function solidGlass(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#000000',
    roughness: 0.03,
    ior: 1.52,
    transparent: true,
    depthWrite: false,
  })
  // The reflection is added in full, however clear the glass is.
  m.blending = THREE.CustomBlending
  m.blendSrc = THREE.OneFactor
  m.blendDst = THREE.OneMinusSrcAlphaFactor
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', LOOK_THROUGH)
  }
  m.customProgramCacheKey = () => 'solid-glass'
  return m
}
