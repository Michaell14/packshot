import { z } from 'zod'
import type { MotionRegion } from '../framing'
import type { Shot } from '../schema'
import { findDevice } from './find'
import { type CommandContext, CommandError } from './types'

const fraction = (what: string) => z.number().min(0).max(1).describe(what)

/** How a model points at part of an interface: as it reads the screenshot, in fractions from the top left. */
export const areaShape = {
  device: z.string().optional().describe('Device id, name or number. Defaults to the first.'),
  x: fraction('Left edge as a fraction of the screen.'),
  y: fraction('Top edge as a fraction of the screen.'),
  w: fraction('Width as a fraction of the screen.'),
  h: fraction('Height as a fraction of the screen.'),
}

export interface ScreenArea {
  device?: string
  x: number
  y: number
  w: number
  h: number
}

/** Where an area of a screen is in space. Only the renderer knows the exact glass, so the host measures. */
export function measureArea(
  shot: Shot,
  area: ScreenArea,
  context: CommandContext,
  { hold = 0, at = null }: Partial<Pick<MotionRegion, 'hold' | 'at'>> = {},
): MotionRegion {
  if (!context.measure) throw new CommandError('Measuring a screen needs the open editor.')
  const device = findDevice(shot, area.device)
  const region = context.measure(shot, { ...area, deviceId: device.id })
  if (!region) throw new CommandError('That screen is still loading. Try again in a moment.')
  return { ...region, hold, at, deviceId: device.id }
}
