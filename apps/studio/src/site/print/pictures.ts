import type { ProjectInput, ShotInput } from '@packshot/core'
import { type Box, FILM, FPS, filmProject, filmStill, planFilm } from './film'
import { type Kind, LIGHTS, type Look, OPENING, SCREEN_POINT, projectOf } from './scenes'
import { FINISH } from './still'

/**
 * Every picture these two pieces load, as projects for `scripts/shot.mjs`.
 * Nothing in the page imports this: it is for the script that renders them.
 */

export interface Picture {
  name: string
  width: number
  height: number
  project: ProjectInput
  /** Seconds into the shot. */
  time?: number
}

/** Screens dark, everything sharp. The compositor adds the screen, the paper, the shadow and the blur. */
function strip(project: ProjectInput, change: Partial<ShotInput>): ProjectInput {
  const [shot] = project.shots!
  const devices = shot.devices!.map((d) => ({ ...d, screen: { background: '#000000', glow: 0 } }))
  const still = { ...shot, devices, focus: { enabled: false }, tracks: {}, motion: {} }
  return { ...project, assets: [], shots: [{ ...still, ...change }] }
}

/** Linear and a stop down, which keeps every highlight inside eight bits. On black, so the paper adds no light. */
const lit = (project: ProjectInput, paper = '#000000') =>
  strip(project, {
    background: { color: paper },
    set: { id: 'cyclorama', color: paper },
    effects: { ...FINISH, tone: 'linear', exposure: -1 },
  })

/** Only its alpha is kept. */
const matte = (project: ProjectInput) =>
  strip(project, {
    background: { type: 'transparent' },
    set: { id: 'none' },
    lighting: { ...project.shots![0].lighting, shadow: { enabled: false } },
  })

/** A screen with a picture that fits it. */
const BLANK = { id: 'screen', name: 'Screenshot', fit: 'cover', background: '#000000' } as const

export const lightName = (i: number) => String(i).padStart(2, '0')
/** The plate that is also taken on white. What the paper adds hardly depends on the lamp. */
export const BOUNCED = Math.round((OPENING.light * LIGHTS) / 360)

export function printPlates(kind: Kind, width: number, height: number): Picture[] {
  const at = (light: number) => projectOf({ ...OPENING, kind, light }, width / height, BLANK)
  const size = { width, height }
  return [
    { name: `${kind}-matte`, ...size, project: matte(at(0)) },
    ...Array.from({ length: LIGHTS }, (_, i) => ({
      name: `${kind}-${lightName(i)}`,
      ...size,
      project: lit(at((i * 360) / LIGHTS)),
    })),
    { name: `${kind}-white`, ...size, project: lit(at((BOUNCED * 360) / LIGHTS), '#ffffff') },
  ]
}

/** The photograph the page shows before anything has loaded. */
export const printStill = (name: string, width: number, height: number, src: string, look: Look = OPENING): Picture => ({
  name,
  width,
  height,
  project: projectOf(look, width / height, { ...BLANK, src }),
})

/** The laptop on a paper with its screen off. The page lays a visitor's picture on it before the compositor is ready. */
export function blankStill(name: string, width: number, height: number, paper: string): Picture {
  const look: Look = { ...OPENING, kind: 'laptop', paper, focus: { deviceId: 'front', point: SCREEN_POINT.laptop } }
  const project = projectOf(look, width / height, BLANK, true)
  const [shot] = project.shots!
  const devices = shot.devices!.map((d) => ({ ...d, screen: { background: '#000000', glow: 0 } }))
  return { name, width, height, project: { ...project, assets: [], shots: [{ ...shot, devices }] } }
}

export function filmPlates(width: number, height: number): Picture[] {
  const project = filmProject(planFilm(filmStill(), []), [], BLANK)
  return [
    { name: 'film-matte', width, height, project: matte(project) },
    { name: 'film-light', width, height, project: lit(project) },
    { name: 'film-white', width, height, project: lit(project, '#ffffff') },
  ]
}

/** One picture for every frame of the film. */
export function filmFrames(boxes: readonly Box[], width: number, src: string): Picture[] {
  const plan = planFilm(filmStill(), boxes)
  const project = filmProject(plan, boxes, { ...BLANK, src })
  const height = Math.round(width / FILM / 2) * 2
  return Array.from({ length: Math.round(plan.shot.duration * FPS) }, (_, i) => ({
    name: `film-${String(i).padStart(4, '0')}`,
    width,
    height,
    project,
    time: i / FPS,
  }))
}
