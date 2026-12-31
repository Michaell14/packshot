import { deviceInfo } from './catalog'
import { createId } from './ids'
import { RIG_PRESETS } from './presets/lighting'
import { DeviceInstance, Project, Shot, type DeviceInput, type ProjectInput, type ShotInput } from './schema'

/** Builds a device with defaults and a valid finish. */
export function createDevice(input: Partial<DeviceInput> = {}): DeviceInstance {
  const device = DeviceInstance.parse({ id: createId('dev'), ...input })
  const info = deviceInfo(device.model)
  if (!info.finishes.some((f) => f.id === device.finish)) device.finish = info.finishes[0].id
  return device
}

/**
 * The finish of a new shot, in amounts nobody notices one by one. Only light
 * far brighter than a white screen blooms, so interfaces stay crisp. Files that
 * say nothing about their finish keep the plain one of the schema.
 */
export const FINISH = {
  tone: 'photo',
  bloom: { enabled: true, strength: 0.12, threshold: 2.4 },
  vignette: { enabled: true, amount: 0.05, softness: 0.5 },
  grain: { enabled: true, amount: 0.05 },
} satisfies ShotInput['effects']

export function createShot(input: Partial<ShotInput> = {}): Shot {
  const { devices, effects, lighting, ...rest } = input
  // Unless somebody says otherwise the sun throws hard shadows, and a large box soft ones.
  const softness = RIG_PRESETS.find((r) => r.id === lighting?.rig)?.key.softness
  const shot = Shot.parse({
    id: createId('shot'),
    ...rest,
    lighting: { ...lighting, key: { softness, ...lighting?.key } },
    effects: { ...FINISH, ...effects },
    devices: [],
  })
  shot.devices = (devices ?? [{}]).map((d) => createDevice(d as Partial<DeviceInput>))
  return shot
}

export function createProject(input: ProjectInput = {}): Project {
  const { shots, ...rest } = input
  const project = Project.parse({ id: createId('prj'), ...rest, shots: [] })
  project.shots = (shots ?? [{}]).map((s, i) => createShot({ name: `Shot ${i + 1}`, ...s }))
  return project
}
