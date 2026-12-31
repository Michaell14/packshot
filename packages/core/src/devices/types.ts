import type { Vec3 } from '../schema'

export type DeviceFamily = 'phone' | 'foldable' | 'tablet' | 'laptop' | 'watch' | 'display' | 'flat'

export interface FinishInfo {
  id: string
  name: string
  /** Swatch shown in the UI. The renderer has its own, richer material definition. */
  swatch: string
}

export interface DeviceInfo {
  id: string
  name: string
  family: DeviceFamily
  /**
   * Native screen resolution, portrait or landscape as normally held. `notch` is how much of its height, from the top,
   * belongs to the camera and to what the system writes beside it.
   */
  screen: { width: number; height: number; notch?: number }
  screen2?: DeviceInfo['screen']
  finishes: FinishInfo[]
  /** Physical envelope in millimetres in its default pose. */
  size: Vec3
  /** Framing centre and radius in world units (1 = 100 mm). */
  anchor: Vec3
  radius: number
  /** Which pose controls apply. */
  pose?: ('lid' | 'unfold' | 'strap' | 'tilt')[]
  /** How far a lid opens, in degrees. */
  maxLid?: number
  year?: number
}
