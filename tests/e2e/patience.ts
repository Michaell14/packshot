import { existsSync } from 'node:fs'

/**
 * How many times longer things may take than on a computer with a graphics card. Without one the processor draws every
 * pixel. `E2E_PATIENCE` sets it by hand, for instance on a computer that is busy with something else.
 */
export const patience =
  Number(process.env.E2E_PATIENCE) || (process.platform === 'linux' && !existsSync('/dev/dri') ? 3 : 1)
