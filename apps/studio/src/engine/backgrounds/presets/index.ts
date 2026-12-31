import { aurora } from './aurora'
import { beams } from './beams'
import { blobs } from './blobs'
import { caustics } from './caustics'
import { chrome } from './chrome'
import { contours } from './contours'
import { cutout } from './cutout'
import { dawn } from './dawn'
import { dunes } from './dunes'
import { fluted } from './fluted'
import { halftone } from './halftone'
import { horizon } from './horizon'
import { ink } from './ink'
import { paper } from './paper'
import { prism } from './prism'
import { ripples } from './ripples'
import { silk } from './silk'
import { stars } from './stars'

export interface Backdrop {
  /** Body of the shader. See `COMMON` in `../animated.ts` for what it can call. */
  glsl: string
  /** Fraction of the output resolution to draw at. Soft looks need only half. */
  scale: number
}

/** Shaders by preset id. Names and palettes live in `ANIMATED_PRESETS` in the core package. */
export const BACKDROPS: Record<string, Backdrop> = {
  aurora: { glsl: aurora, scale: 0.5 },
  silk: { glsl: silk, scale: 0.5 },
  chrome: { glsl: chrome, scale: 0.5 },
  caustics: { glsl: caustics, scale: 0.5 },
  dunes: { glsl: dunes, scale: 1 },
  horizon: { glsl: horizon, scale: 1 },
  beams: { glsl: beams, scale: 0.5 },
  halftone: { glsl: halftone, scale: 1 },
  ink: { glsl: ink, scale: 0.5 },
  blobs: { glsl: blobs, scale: 0.5 },
  fluted: { glsl: fluted, scale: 1 },
  paper: { glsl: paper, scale: 0.5 },
  stars: { glsl: stars, scale: 1 },
  contours: { glsl: contours, scale: 1 },
  ripples: { glsl: ripples, scale: 1 },
  dawn: { glsl: dawn, scale: 1 },
  prism: { glsl: prism, scale: 0.5 },
  cutout: { glsl: cutout, scale: 1 },
}
