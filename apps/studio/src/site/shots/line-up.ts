import {
  type DeviceInput,
  deviceInfo,
  fitDistance,
  lensToFov,
  type ProjectInput,
  SAMPLES,
  type ShotInput,
} from '@packshot/core'

/**
 * Every device there is, on one long sheet of paper from morning to night. The sheet is several photographs side by
 * side, each of one stretch of it and with the camera at a distance that suits what stands there: watches are not lost
 * and a television fits. `scripts/site-devices.mjs` renders and joins them. A phone shows the same day, some of it from
 * further away, so that the widest devices fit in its window.
 */
export interface Stretch {
  name: string
  /** Width of its part of the sheet, in heights of the picture. The photograph has `LAP` more on both sides. */
  wide: number
  project: ProjectInput
}

/** So much more paper than its own part has every photograph on both sides. There they lie over each other. */
export const LAP = 0.1

/** The colour of the paper at the first edge, at the joints and at the last edge. */
const DAY = ['#efc6ba', '#f7d283', '#f4b43f', '#ea843c', '#c04a38', '#5b3266', '#221b38']
/** How far the light has moved on from the top of the paper to its bottom, in heights of the picture. */
const LEAN = 0.22
const ANGLE = 90 + (Math.atan(LEAN) * 180) / Math.PI

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))

/** The colour at a time of the day, 1 at the first joint. It passes through all of them without a crease. */
function colourAt(time: number) {
  const n = Math.min(DAY.length - 2, Math.max(0, Math.floor(time)))
  const t = Math.min(1, Math.max(0, time - n))
  const near = [n - 1, n, n + 1, n + 2].map((i) => channels(DAY[Math.min(DAY.length - 1, Math.max(0, i))]))
  const mixed = [0, 1, 2].map((c) => {
    const [a, b, d, e] = near.map((rgb) => rgb[c])
    return b + (t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)))) / 2
  })
  const byte = (v: number) => Math.round(Math.min(255, Math.max(0, v)))
  return `#${mixed.map((v) => byte(v).toString(16).padStart(2, '0')).join('')}`
}

/** One stretch: what stands on it, and the camera, which looks at the point `x`, `y` and sees `high` of it. */
interface Scene extends Pick<ShotInput, 'lighting' | 'set' | 'effects'> {
  wide: number
  devices: DeviceInput[]
  camera: { x: number; y: number; high: number; pitch: number; lens: number }
}
type Scenes = Record<string, Scene>

interface Held {
  x: number
  z: number
  y?: number
  turn: number
  back?: number
  pose?: DeviceInput['pose']
  screen?: DeviceInput['screen']
  /** On its side, or flat on the paper with the screen up or down. */
  lies?: 'long' | 'up' | 'down'
}

/** A device, its finish, and the app on its screen. Without one it shows its back. */
const stand = (
  model: string,
  finish: string,
  app: string | null,
  { x, y = 0, z, turn, back = 0, pose, screen, lies }: Held,
): DeviceInput => ({
  id: model,
  model,
  finish,
  ...(lies === 'long' && { orientation: 'landscape' }),
  ...(pose && { pose }),
  position: [x, y, z],
  rotation: [lies === 'up' ? -90 : lies === 'down' ? 90 : -back, turn, 0],
  grounded: true,
  screen: { ...(app ? { assetId: app } : { background: '#050506' }), ...screen },
})

/** The sun from behind, so that everything lays its shadow on the paper in front of it. */
const sun = (azimuth: number, elevation: number, shade: string, opacity: number, color: string, intensity = 3.2) => ({
  rig: 'sunlight',
  key: { azimuth, elevation, intensity, softness: 0.08, color },
  shadow: { opacity, contact: 0.85, color: shade },
})

/** Part of a long page: the schooner under sail, right below the letters of a headline. */
const SCHOONER = { crop: { x: 0.27, y: 0.1097, w: 0.73, h: 0.1182 } }

/* In the order of the names on the page, and with paper between those that do not stand in front of each other. */
const SCENES: Scenes = {
  dawn: {
    wide: 2.05,
    devices: [
      stand('pixel-watch-4', 'polished-silver-active', 'shade-watch', { x: -1.78, z: 0.3, turn: 36 }),
      stand('apple-watch-series-11', 'rose-gold-sport', 'owed-watch', { x: -1.24, z: -0.34, turn: 28 }),
      stand('apple-watch-ultra-3', 'natural-ocean', 'hang-timer', { x: -0.66, z: 0.2, turn: 20 }),
      stand('iphone-17', 'sage', null, { x: 0.3, z: -0.55, turn: 196 }),
      stand('iphone-17-pro', 'deep-blue', 'spending-letter', { x: 0.84, z: -0.12, turn: 14, back: 12 }),
    ],
    camera: { x: -0.09, y: 0.74, high: 2.2, pitch: 18, lens: 85 },
    lighting: sun(-156, 27, '#8a4430', 0.55, '#ffe9cf'),
  },
  morning: {
    wide: 2.22,
    devices: [
      stand('iphone-duo', 'star-white', 'tide-chart', { x: -1.35, z: -0.1, turn: 24, pose: { unfold: 0.72 } }),
      stand('flip-phone', 'sand', 'climb-log', { x: -0.05, z: 0.05, turn: -12, pose: { unfold: 0.55 } }),
      stand('iphone-air', 'light-gold', 'plant-log', { x: 0.95, z: -0.55, turn: -42 }),
      stand('pixel-10-pro', 'porcelain', null, { x: 1.55, z: 0.35, turn: 66, lies: 'down' }),
    ],
    camera: { x: 0.235, y: 0.63, high: 2.4, pitch: 21, lens: 85 },
    lighting: sun(-160, 31, '#94501a', 0.55, '#fff4e0'),
  },
  noon: {
    wide: 2.05,
    devices: [
      stand('iphone-18-pro-max', 'burgundy', null, { x: -1.25, z: -0.52, turn: 184 }),
      stand('iphone-17-pro-max', 'silver', 'last-lift', { x: -1.15, z: -0.16, turn: 8, back: 15, lies: 'long' }),
      stand('iphone-18-pro', 'glacier', 'night-train', { x: 0.35, z: -0.3, turn: -10 }),
      stand('galaxy-s26-ultra', 'cobalt-violet', null, { x: 1.42, z: 0, turn: 198 }),
    ],
    camera: { x: 0.1, y: 0.7, high: 2.4, pitch: 20, lens: 85 },
    lighting: { ...sun(-168, 38, '#933c12', 0.58, '#ffffff'), ambient: 1.8 },
  },
  afternoon: {
    wide: 3.5,
    devices: [
      stand('macbook-air-13', 'sky-blue', 'letter-sort', { x: 2.15, z: -2.4, turn: 2, pose: { lid: 112 } }),
      stand('ipad-air-11', 'purple', null, { x: -5.5, z: -1.1, turn: 196 }),
      stand('ipad-pro-11', 'silver', 'bakery-board-11', { x: -4.75, z: 0.9, turn: 18, lies: 'up' }),
      stand('ipad-pro-13', 'space-black', 'type-tool', {
        x: -2.55,
        z: -1.35,
        turn: 14,
        lies: 'long',
        screen: { fit: 'extend', background: '#ff5421' },
      }),
      stand('ipad-air-13', 'blue', 'weaving-draft', { x: -0.1, z: -0.15, turn: -8 }),
      stand('macbook-neo', 'citrus', 'tram-board', { x: 5.55, z: -0.4, turn: -10 }),
    ],
    camera: { x: 0.4, y: 1.08, high: 4.5, pitch: 19, lens: 85 },
    lighting: { ...sun(-176, 36, '#7a2410', 0.6, '#ffeed8'), ambient: 1.6 },
  },
  sundown: {
    wide: 3.35,
    devices: [
      stand('macbook-pro-14', 'silver', 'field-mixer', { x: -4.02, z: -0.65, turn: 26, pose: { lid: 112 } }),
      stand('ultrabook-14', 'moss', 'power-year', { x: 0.15, z: -1.1, turn: -3, pose: { lid: 116 } }),
      stand('macbook-pro-16', 'space-black', 'month-end', { x: 4.38, z: -0.35, turn: -24 }),
    ],
    camera: { x: 0.1, y: 1.06, high: 4.5, pitch: 17, lens: 85 },
    lighting: sun(179, 32, '#3c0a1c', 0.65, '#ffb070', 5),
  },
  night: {
    wide: 3.65,
    devices: [
      stand('tv', 'graphite', 'lamp-site', { x: 12.8, z: -2, turn: -20, screen: { glow: 4 } }),
      stand('studio-display', 'silver', 'calm-site', { x: -11.2, z: 1.4, turn: 24, screen: { glow: 1.6 } }),
      stand('studio-display-xdr', 'silver', 'sail-freight', {
        x: -5.4,
        z: -0.6,
        turn: 10,
        screen: { glow: 2, ...SCHOONER },
      }),
      stand('monitor-32', 'white', 'lease-changes', {
        x: 0.9,
        z: 2.4,
        turn: -14,
        screen: { glow: 2.6, brightness: 0.9 },
      }),
    ],
    camera: { x: 0.9, y: 3.8, high: 12, pitch: 10, lens: 46 },
    // In the dark the paper is lit by the screens alone. Its own colour makes up for how little that is.
    set: { id: 'cyclorama', color: '#d07aae' },
    lighting: {
      rig: 'moonlight',
      brightness: 16,
      ambient: 0.5,
      key: { azimuth: 130, elevation: 20, intensity: 1.5, softness: 0.2, color: '#d8c0ff' },
      shadow: { opacity: 0.85, contact: 0.85 },
    },
    effects: { bloom: { enabled: true, strength: 0.1, threshold: 0.8, radius: 0.85 } },
  },
}

/** Moves devices to where they stand for another window. */
const moved = (devices: DeviceInput[], places: Record<string, Partial<Record<'x' | 'z' | 'turn', number>>>) =>
  devices.map((device): DeviceInput => {
    const [[x, y, z], [tilt, turn, roll]] = [device.position!, device.rotation!]
    const to = { x, z, turn, ...places[device.id] }
    return { ...device, position: [to.x, y, to.z], rotation: [tilt, to.turn, roll] }
  })

const { dawn, afternoon, sundown, night } = SCENES
const SMALL: Scenes = {
  ...SCENES,
  dawn: {
    ...dawn,
    wide: 1.72,
    devices: moved(dawn.devices, {
      'pixel-watch-4': { x: -1.6 },
      'apple-watch-series-11': { x: -1.16 },
      'apple-watch-ultra-3': { x: -0.7 },
      'iphone-17': { x: 0.06 },
      'iphone-17-pro': { x: 0.58 },
    }),
    camera: { ...dawn.camera, x: -0.01, y: 0.82, high: 2.35 },
  },
  afternoon: { ...afternoon, wide: 2.85, camera: { ...afternoon.camera, y: 1.25, high: 5.4 } },
  sundown: { ...sundown, wide: 2.6, camera: { ...sundown.camera, x: 0.25, y: 1.5, high: 6 } },
  night: {
    ...night,
    wide: 2.75,
    devices: moved(night.devices, {
      tv: { x: 13.6, z: -6, turn: -42 },
      'studio-display': { x: -15 },
      'studio-display-xdr': { x: -7.6, z: -1.6 },
      'monitor-32': { x: 0.4 },
    }),
    camera: { ...night.camera, x: 0.6, y: 4.8, high: 17 },
  },
}

/** The colour of a sheet at a place on it, in heights of the picture from its left edge. */
function paperOf(widths: number[]) {
  const starts = widths.map((_, n) => widths.slice(0, n).reduce((sum, wide) => sum + wide, 0))
  const colour = (place: number) => {
    const n = Math.max(0, starts.findLastIndex((start) => start <= place))
    return colourAt(n + (place - starts[n]) / widths[n])
  }
  return { starts, colour }
}

/** The photographs of one sheet. What they show of the paper follows from where their stretch is on it. */
function photograph(scenes: Scenes): Stretch[] {
  const list = Object.entries(scenes)
  const { starts, colour } = paperOf(list.map(([, { wide }]) => wide))
  return list.map(([name, { wide, devices, camera, ...shot }], n) => {
    const aspect = wide + 2 * LAP
    // The ground lies under the first device, and the camera is told its place by it.
    const [first, ...others] = devices
    const { size, anchor, radius } = deviceInfo(first.model!)
    const [x, , z] = first.position!
    const foot = size[1] / 200 - anchor[1]
    const { pitch, lens, high } = camera
    const distance = high / 2 / Math.tan(lensToFov(lens) / 2)
    const [panX, panY, panZ] = [camera.x - x, camera.y - foot, -z].map((v, i) => (v - anchor[i]) / radius)
    const across = aspect + LEAN
    const stops = Array.from({ length: 8 }, (_, i) => ({
      pos: i / 7,
      color: colour(starts[n] - LAP - LEAN / 2 + (across * i) / 7),
    }))
    const shown = new Set(devices.map(({ screen }) => screen?.assetId))
    return {
      name,
      wide,
      project: {
        name: `Every device, ${name}`,
        canvas: { width: Math.round((1440 * aspect) / 2) * 2, height: 1440 },
        assets: SAMPLES.filter(({ id }) => shown.has(id)).map(({ type, id, name, src, width, height }) => ({
          id,
          kind: type,
          name,
          src,
          width,
          height,
        })),
        shots: [
          {
            id: name,
            name: 'Line-up',
            devices: [{ ...first, position: [x, foot, z], grounded: false }, ...others],
            camera: {
              pitch,
              lens,
              zoom: fitDistance(radius, lensToFov(lens), aspect) / distance,
              panX,
              panY,
              panZ,
            },
            background: {
              type: 'gradient',
              gradient: { kind: 'linear', angle: ANGLE, stops },
            },
            set: { id: 'none' },
            ...shot,
            // Anything that darkens the edges of a picture would show where they meet.
            effects: { tone: 'photo', vignette: { enabled: false }, bloom: { enabled: false }, ...shot.effects },
          },
        ],
      },
    }
  })
}

export const LINE_UP = { wide: photograph(SCENES), small: photograph(SMALL) }

/** The bare paper of a whole sheet, as a gradient for the page to show before the pictures are there. */
export function bare(sheet: Stretch[]): string {
  const widths = sheet.map(({ wide }) => wide)
  const across = widths.reduce((sum, wide) => sum + wide, LEAN)
  const { colour } = paperOf(widths)
  const stops = Array.from({ length: 25 }, (_, i) => colour(-LEAN / 2 + (across * i) / 24))
  return `linear-gradient(${ANGLE.toFixed(1)}deg,${stops.join()})`
}

/** One device by itself, upright and with its screen to the camera, on the paper and in the light of its stretch. */
function onItsOwn({ project }: Stretch, device: DeviceInput): ProjectInput {
  const [{ background, lighting, camera, effects }] = project.shots!
  const { model, finish, orientation, pose, screen, rotation } = device
  const [tilt, turn] = rotation!
  const facing = Math.abs(turn) > 90 ? turn - 180 : turn
  const color = background!.gradient!.stops![4].color
  return {
    canvas: { width: 1920, height: 1200 },
    assets: project.assets!.filter((asset) => asset.id === screen?.assetId),
    shots: [
      {
        id: 'shot',
        devices: [
          {
            id: 'device',
            model,
            finish,
            ...(orientation && { orientation }),
            ...(pose && { pose }),
            rotation: [0, Math.abs(tilt) === 90 ? -20 : facing, 0],
            ...(screen?.assetId && { screen }),
          },
        ],
        camera: { pitch: camera!.pitch, lens: 85 },
        background: { color },
        set: { id: 'cyclorama', color },
        lighting,
        effects: { tone: effects!.tone },
      },
    ],
  }
}

/** What the studio opens for each device. */
export const alone = (): Record<string, ProjectInput> =>
  Object.fromEntries(
    LINE_UP.wide.flatMap((stretch) => stretch.project.shots![0].devices!.map((d) => [d.id, onItsOwn(stretch, d)])),
  )
