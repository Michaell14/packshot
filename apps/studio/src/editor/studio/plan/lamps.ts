import type { ShaderMaterial, Vector2 } from 'three'
import { rig } from '@/engine/lighting/rigs'

/** A lamp of a rig, as far as it shows from above. */
export interface Lamp {
  /** Degrees around the subject. 0 is behind the camera, 90 to its right. */
  azimuth: number
  elevation: number
  /** Degrees it spans. */
  width: number
  color: string
  /** Brightness, 0 to 1. */
  level: number
}

const DEG = 180 / Math.PI
/** Lamps that hang above the set are not beside it. */
const OVERHEAD = 72
/** More than this is a drawing of lamps instead of a plan. */
const MOST = 8

const known = new Map<string, Lamp[]>()

/** The lamps the engine lights a rig with, the brightest first. */
export function lampsOf(id: string): Lamp[] {
  let lamps = known.get(id)
  if (!lamps) known.set(id, (lamps = read(id)))
  return lamps
}

function read(id: string): Lamp[] {
  const found = rig(id).panels().map((mesh): Lamp => {
    const { uColor, uHalf } = (mesh.material as ShaderMaterial).uniforms
    const { x, y, z } = mesh.position
    const { r, g, b } = uColor.value
    const most = Math.max(r, g, b)
    const distance = Math.hypot(x, y, z)
    const color = most > 0 ? `#${uColor.value.clone().multiplyScalar(1 / most).getHexString()}` : '#000000'
    mesh.geometry.dispose()
    ;(mesh.material as ShaderMaterial).dispose()
    return {
      azimuth: Math.atan2(x, z) * DEG,
      elevation: Math.asin(y / distance) * DEG,
      width: 2 * Math.atan((uHalf.value as Vector2).x / distance) * DEG,
      color,
      level: Math.min(1, most / 5),
    }
  })
  const beside = found.filter((l) => l.level > 0.08 && Math.abs(l.elevation) < OVERHEAD)
  const strongest = beside.toSorted((a, b) => b.level * b.width - a.level * a.width)
  // Panes of one window are above each other.
  const apart = strongest.filter(
    (l, i) => !strongest.slice(0, i).some((o) => Math.abs(o.azimuth - l.azimuth) < 6 && o.width >= l.width),
  )
  return apart.slice(0, MOST)
}
