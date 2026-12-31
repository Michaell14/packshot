import * as THREE from 'three'

/**
 * Clear and pastel oxide on blasted aluminium is milky. It scatters part of
 * the light like paint does, which keeps silver silver where a pure metal
 * would mirror the dark side of the studio and turn to lead. `color` is what
 * the sheet looks like when it faces the camera under a softbox. A sheet that
 * lies flat takes far more light than one that stands, so it needs less `dye`.
 */
export const milky = (color: string, dye = 1.1) => ({
  color: `#${new THREE.Color(color).multiplyScalar(dye).getHexString()}`,
  metalness: 0.65,
})
