import { animatablePaths, createProject, getPath, type Keyframe, type Project, runCommand } from '@packshot/core'

/**
 * The conversation on the website: what the person says, what Claude does with the tools of packages/mcp, and what it
 * answers. `scripts/site-ask.mjs` makes the calls again, to the real server with a real editor behind it, and keeps
 * the pictures. `build/ask.ts` prints the words. Whoever changes the calls has to read the answers again.
 */
export interface Turn {
  you: string
  calls: [tool: string, input: Record<string, unknown>][]
  claude: string
}

/** The screenshot, as it lies in the folder where the conversation is held, and the sample it is a copy of. */
export const SCREENSHOT = { file: 'last-lift.png', src: 'samples/last-lift.webp', width: 2622, height: 1206 }

/** From the top of the picture down. The snow begins a little before the last colour. */
const sky = (...stops: [color: string, pos: number][]) => ({
  gradient: { stops: stops.map(([color, pos]) => ({ color, pos })) },
})

const NOON = sky(['#2f6fc0', 0], ['#4d88cd', 0.08], ['#6fa2da', 0.16], ['#8fb9e6', 0.24], ['#c0d7f0', 0.31], ['#d6e6f6', 0.37])
/** Far hills let what is behind them through. It is blue again below the last light, or they would turn to mud. */
const DUSK = sky(['#070f34', 0], ['#16306b', 0.13], ['#5a609c', 0.24], ['#f39d72', 0.335], ['#ffb27c', 0.352], ['#6a70ac', 0.385])
/** The ridge is further down in a tall picture. */
const TALL_DUSK = sky(['#070f34', 0], ['#16306b', 0.22], ['#5a609c', 0.315], ['#f39d72', 0.396], ['#ffb27c', 0.41], ['#6a70ac', 0.434])

export const TURNS: Turn[] = [
  {
    you: `Here is ${SCREENSHOT.file}, our ski map. I need a picture of it for the launch.`,
    calls: [
      // Whatever was open before, this starts from nothing.
      ['add_shot', { blank: true, name: 'Ski map' }],
      ['delete_shot', { shot: '1' }],
      ['set_canvas', { width: 2560, height: 1440 }],
      ['set_device', { model: 'iphone 17 pro', finish: 'cosmic orange', orientation: 'landscape' }],
      ['set_media', { source: SCREENSHOT.file }],
      ['set_set', { id: 'dunes', surface: 'plaster', color: '#f2f6fc' }],
      ['transform_device', { rotation: [-8, 0, 3] }],
      ['set_backdrop', NOON],
      ['set_lighting', { rig: 'sunlight', key: { azimuth: -40, elevation: 50, intensity: 2.6, softness: 0.05 } }],
      ['set_camera', { yaw: -16, pitch: 8, zoom: 1.2, lens: 85, panY: 0.1 }],
      ['render_preview', {}],
    ],
    claude: 'I put it out in the snow, on a phone in the orange of your route.',
  },
  {
    you: 'It looks like noon. People open this on the last run of the day.',
    calls: [
      ['set_backdrop', DUSK],
      [
        'set_lighting',
        {
          brightness: 36,
          temperature: 9200,
          key: { azimuth: -126, elevation: 5.5, intensity: 6.5, color: '#ff9458' },
        },
      ],
      ['set_set', { color: '#cfdcf8' }],
      ['set_screen', { glow: 3.6 }],
      ['set_camera', { yaw: -33, pitch: 4.5, zoom: 1.23, lens: 35, panX: 0.05, panY: 0.13 }],
      ['render_preview', {}],
    ],
    claude: 'The sun is nearly down now, so the screen lights the snow in front of it. I also moved in, lower and closer.',
  },
  {
    you: 'That is the one. Now for stories, with ‘Make the last lift’ on it.',
    calls: [
      ['export_image', { path: 'last-run.png' }],
      ['set_canvas', { format: '9:16' }],
      ['set_camera', { yaw: -26, pitch: 5, zoom: 1.04, lens: 40, panX: 0, panY: 0.55 }],
      ['set_backdrop', TALL_DUSK],
      ['add_text', { text: 'Make the\nlast lift', depth: 'behind', x: 0.5, y: 0.24, size: 0.115, color: '#fff6ea' }],
      ['render_preview', {}],
      ['export_image', { path: 'last-run-story.png' }],
    ],
    claude: 'Saved as last-run-story.png, 1080 by 1920. The wide one is last-run.png.',
  },
]

/** Tools that change the project. The others look at it or write a file. */
const changes = ([tool]: Turn['calls'][number]) => !/^(render|export)_/.test(tool)

/** Names in place of ids that are made up on the way, so that the same calls always give the same project. */
const named = (project: Project): Project => ({
  ...project,
  shots: project.shots.map((s) => ({
    ...s,
    id: 'main',
    devices: s.devices.map((d) => ({ ...d, id: 'phone' })),
    layers: s.layers.map((l) => ({ ...l, id: 'words' })),
  })),
})

/** The project as it is after each turn. The editor runs the same commands. */
export function afterEach(): Project[] {
  const { file, ...picture } = SCREENSHOT
  const assets = [{ id: 'last-lift', kind: 'image' as const, name: file, ...picture }]
  let project = createProject({ id: 'last-run', name: 'Last run', assets })
  return TURNS.map(({ calls }) => {
    for (const [tool, input] of calls.filter(changes)) project = runCommand(project, tool, input).project
    return named(project)
  })
}

/** Seconds. The film rests on both pictures for a moment. */
const [START, END, LENGTH] = [0.3, 3.3, 3.6]

/** The second picture with everything that is different in it on its way there from the first. */
export function change([before, after]: Project[]): Project {
  const [from, to] = [before.shots[0], after.shots[0]]
  const tracks: Record<string, Keyframe[]> = {}
  for (const path of animatablePaths(to)) {
    const [a, b] = [getPath(from, path), getPath(to, path)] as (number | string)[]
    if (a !== b) tracks[path] = [{ t: START, v: a, ease: [0.45, 0, 0.25, 1] }, { t: END, v: b, ease: 'smooth' }]
  }
  return { ...after, shots: [{ ...to, duration: LENGTH, tracks }] }
}
