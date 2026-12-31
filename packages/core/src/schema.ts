import { z } from 'zod'
import { ANIMATED_PRESETS } from './presets/backgrounds'
import { fontTracking } from './presets/fonts'

/**
 * The Packshot project format.
 *
 * Everything the studio can show is described by this one JSON document. The
 * editor, the renderer, templates, exports and the MCP server all read and
 * write the same shape, so anything a person can do by hand an agent can do
 * too.
 *
 * Conventions
 * - World units: 1 unit = 100 mm. Devices are modelled at true scale.
 * - Angles are degrees. Colours are `#rrggbb` (sRGB). Time is seconds.
 * - Camera pan, focus distance and focus range are expressed in "frame
 *   radii": multiples of the first device's framing radius. Swapping a phone
 *   for a laptop therefore keeps the composition.
 * - Every object field has a default, so `Project.parse({})` is valid and
 *   older files keep loading when new fields are added.
 */

/** What a backdrop shows when it first starts to move. */
const [firstPattern] = ANIMATED_PRESETS

// Zod would try to write code at run time, which the pages of a build forbid. Reading a project takes as long without.
z.config({ jitless: true })

const num = z.number().finite()
const unit = num.min(0).max(1)
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a #rrggbb colour')
const id = z.string().min(1).max(64)
export const Vec3 = z.tuple([num, num, num])

/**
 * The most of anything that has a length, in whatever it is measured: world units, frames, pixels or seconds. Far more
 * than a picture can show, and little enough to still calculate with.
 */
const FARTHEST = 1e6
const length = num.min(-FARTHEST).max(FARTHEST)
const lengthFrom = (least: number) => num.min(least).max(FARTHEST)
const Place = z.tuple([length, length, length])

/* ------------------------------------------------------------------ media */

/** What a font file says about itself. A family can come in several files. */
export const FontFacts = z.object({
  family: z.string().min(1).max(100),
  /** Lightest and boldest weight in the file, the same one twice unless it is variable. */
  weights: z.tuple([num.min(1).max(1000), num.min(1).max(1000)]).default([400, 400]),
  italic: z.boolean().default(false),
})

export const Asset = z.object({
  id,
  kind: z.enum(['image', 'video', 'audio', 'font']),
  name: z.string().default('Untitled'),
  /** Set for bundled samples. User media lives in IndexedDB, keyed by id. */
  src: z.string().optional(),
  mime: z.string().default(''),
  width: length.default(0),
  height: length.default(0),
  duration: length.default(0),
  bytes: num.default(0),
  /** Pixels per point of the screen a picture was taken on. Missing unless whoever took it said so. */
  density: num.min(0.1).max(10).optional(),
  /** Whether a recording has sound. Missing when nobody has looked. */
  sound: z.boolean().optional(),
  /** Whether much of a picture is transparent, as in a logo. Missing when nobody has looked. */
  cutout: z.boolean().optional(),
  /** Colours down the sides of a picture, from top to bottom, for whatever goes on where it ends. */
  sides: z.array(color).max(16).optional(),
  /** First and last row that little happens along, 0..1 from the top, where there are such at both ends of a picture. It can go on from there. */
  calm: z.tuple([unit, unit]).optional(),
  /** The strongest colour of a picture. Missing when it is all grey. */
  accent: color.optional(),
  /** Where something is on a wide picture: a digit for each part of a grid, row by row, 0 for nothing. */
  detail: z.string().regex(/^\d{96}$/).optional(),
  /** Set for fonts. Texts name the family, not the file. */
  font: FontFacts.optional(),
})

/* ---------------------------------------------------------------- devices */

export const ScreenSettings = z.object({
  assetId: id.nullable().default(null),
  /**
   * `contain` shows everything on `background`. `extend` does too, and the edges of the media go on to those of the screen.
   * `inset` keeps a margin and gives it round corners, for a phone picture on a wide screen. `split` fills two panes side
   * by side, the second one further down the picture, with a line in the colour of `background` between them.
   */
  fit: z.enum(['cover', 'contain', 'fill', 'width', 'extend', 'inset', 'split']).default('cover'),
  /** Crop in source UV space, origin top-left. */
  crop: z.object({ x: unit.default(0), y: unit.default(0), w: unit.default(1), h: unit.default(1) }).prefault({}),
  zoom: num.min(0.1).max(10).default(1),
  offsetX: length.default(0),
  offsetY: length.default(0),
  /** 0..1 travel through a source taller than the screen. Keyframe it to scroll. */
  scroll: unit.default(0),
  /** Fill behind contained media and while no media is set. */
  background: color.default('#0b0b0c'),
  brightness: num.min(0).max(4).default(1),
  /** Strength of studio reflections on the cover glass. */
  reflection: num.min(0).max(2).default(1),
  /** How much light the screen throws on its surroundings. */
  glow: num.min(0).max(4).default(0.6),
  /** Source time when the shot starts. Negative holds the first frame for that long. */
  videoStart: length.default(0),
  /** Where a loop starts over, `videoStart` while null. Cutting a shot sets it, so the parts loop like the whole. */
  videoLoopStart: lengthFrom(0).nullable().default(null),
  videoSpeed: num.min(0.1).max(8).default(1),
  videoLoop: z.boolean().default(true),
  /** Whether the sound of a recording is heard. */
  sound: z.boolean().default(false),
})

export const DevicePose = z.object({
  /** Laptop lid angle in degrees. 0 is closed. */
  lid: num.min(0).max(180).default(108),
  /** Foldables: 0 closed, 1 flat. */
  unfold: unit.default(1),
  /** Watches: 0 open strap, 1 closed loop. */
  strap: unit.default(1),
  /** Displays: tilt in degrees. */
  tilt: num.min(-20).max(30).default(0),
})

export const DeviceInstance = z.object({
  id,
  model: z.string().default('iphone-17-pro'),
  finish: z.string().default(''),
  /** How it is held. Laptops, displays, watches and phones that open like a book only have one way up. */
  orientation: z.enum(['portrait', 'landscape']).default('portrait'),
  /** `real` uses the true finish, `clay` a single matte colour, `glass` a clear shell. */
  look: z.enum(['real', 'clay', 'glass']).default('real'),
  clayColor: color.default('#e9e7e4'),
  position: Place.default([0, 0, 0]),
  rotation: Vec3.default([0, 0, 0]),
  scale: num.min(0.01).max(20).default(1),
  /**
   * Stands on the ground of the scene in any pose, turn and size. The height in
   * `position` then counts from there. The first device is what the ground lies
   * under, so it stays where it is.
   */
  grounded: z.boolean().default(false),
  visible: z.boolean().default(true),
  /** Draw the camera cutout (island, notch or punch hole). */
  cutout: z.boolean().default(true),
  pose: DevicePose.prefault({}),
  screen: ScreenSettings.prefault({}),
  /** Second screen: a foldable's cover display. */
  screen2: ScreenSettings.optional(),
})

/* ----------------------------------------------------------------- camera */

export const Camera = z.object({
  /** Orbit around the target. Positive yaw moves the camera to the right. */
  yaw: num.default(0),
  /** Positive pitch raises the camera. */
  pitch: num.min(-89.9).max(89.9).default(0),
  roll: num.default(0),
  /** 1 fits the first device in frame. 3 is a macro. */
  zoom: num.min(0.05).max(40).default(1),
  panX: length.default(0),
  panY: length.default(0),
  panZ: length.default(0),
  /** Full-frame equivalent focal length in millimetres. */
  lens: num.min(12).max(400).default(70),
  /** Handheld drift. */
  shake: unit.default(0),
})

export const Focus = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(['lens', 'radial', 'directional', 'tilt']).default('lens'),
  /** Blur strength. 0..20, roughly percent of frame height at twice the focus distance. */
  strength: num.min(0).max(40).default(7.5),
  /** `auto` finds the display or lenses the picture is about, `point` sticks to a spot on a device, `distance` is manual. */
  target: z.enum(['auto', 'point', 'distance']).default('auto'),
  deviceId: id.nullable().default(null),
  /** Position used by `point`, in the frame of the upright hardware whichever way it is held. */
  point: Place.default([0, 0, 0]),
  distance: lengthFrom(0.01).default(2.3),
  /** Depth that stays perfectly sharp around the focus plane. */
  range: lengthFrom(0).default(0),
  /** Direction of `directional` streaks and of the `tilt` band. */
  angle: num.default(0),
  centerX: length.default(0.5),
  centerY: length.default(0.5),
  /** Size of the clear area for `radial` and `tilt`. */
  size: unit.default(0.25),
  /** Aperture blades. 0 is a perfect circle. */
  blades: num.int().min(0).max(12).default(0),
})

/* ------------------------------------------------------------- background */

export const GradientStop = z.object({ color, pos: unit })

export const Background = z.object({
  type: z.enum(['color', 'gradient', 'animated', 'image', 'transparent']).default('color'),
  color: color.default('#ececec'),
  gradient: z
    .object({
      kind: z.enum(['linear', 'radial', 'conic', 'mesh']).default('linear'),
      angle: num.default(180),
      centerX: length.default(0.5),
      centerY: length.default(0.5),
      radius: lengthFrom(0.01).default(0.9),
      stops: z
        .array(GradientStop)
        .min(2)
        .max(8)
        .default([
          { color: '#f4f4f2', pos: 0 },
          { color: '#c9ccd1', pos: 1 },
        ]),
    })
    .prefault({}),
  animated: z
    .object({
      preset: z.string().default(firstPattern.id),
      colors: z.array(color).min(2).max(5).default(() => [...firstPattern.colors]),
      speed: num.min(0).max(5).default(0.5),
      scale: num.min(0.05).max(10).default(1),
      intensity: num.min(0).max(2).default(1),
      seed: num.default(1),
    })
    .prefault({}),
  image: z
    .object({
      assetId: id.nullable().default(null),
      zoom: num.min(0.1).max(10).default(1),
      offsetX: length.default(0),
      offsetY: length.default(0),
    })
    .prefault({}),
  blur: unit.default(0),
  brightness: num.min(0).max(4).default(1),
})

/* --------------------------------------------------------------- lighting */

export const Lighting = z.object({
  rig: z.string().default('softbox'),
  /** Rotation of the whole rig around the subject. */
  rotation: num.default(0),
  elevation: num.min(-90).max(90).default(0),
  /** Percent. 100 is neutral. */
  brightness: num.min(0).max(400).default(100),
  /** Colour temperature in kelvin. */
  temperature: num.min(1500).max(15000).default(6500),
  /** Fill light that lifts shadows. */
  ambient: num.min(0).max(4).default(1),
  /** Keep the rig fixed to the camera instead of the world. */
  followCamera: z.boolean().default(false),
  /** Light that glass mirrors at the camera. 0 leaves only the room. */
  sheen: num.min(0).max(2).default(1),
  /** How much devices take on the colour of the backdrop and the ground. */
  bounce: unit.default(0.75),
  key: z
    .object({
      enabled: z.boolean().default(true),
      intensity: num.min(0).max(20).default(2),
      azimuth: num.default(35),
      elevation: num.min(-10).max(90).default(50),
      /** Apparent size of the light. Larger is softer. */
      softness: unit.default(0.4),
      color: color.default('#ffffff'),
    })
    .prefault({}),
  /** Pattern cut into the key light. */
  gobo: z
    .object({
      pattern: z.enum(['none', 'blinds', 'window', 'leaves', 'slash', 'spot', 'dapple']).default('none'),
      scale: num.min(0.05).max(10).default(1),
      rotation: num.default(0),
      offsetX: length.default(0),
      offsetY: length.default(0),
      softness: unit.default(0.25),
      strength: unit.default(1),
    })
    .prefault({}),
  shadow: z
    .object({
      enabled: z.boolean().default(true),
      opacity: unit.default(0.55),
      /** Occlusion where objects meet the ground. */
      contact: unit.default(0.6),
      color: color.default('#000000'),
    })
    .prefault({}),
})

/** What the devices stand on. */
export const StageSet = z.object({
  id: z.string().default('none'),
  surface: z.string().default('matte'),
  color: color.default('#e6e6e4'),
  /** Offset of the ground below the lowest device, in world units. */
  gap: lengthFrom(0).default(0),
  roughness: unit.default(0.6),
  /** Mirror-like reflection of the devices in the ground. */
  reflection: unit.default(0),
  scale: num.min(0.05).max(20).default(1),
  rotation: num.default(0),
})

/* ---------------------------------------------------------------- effects */

export const Effects = z.object({
  exposure: num.min(-5).max(5).default(0),
  /**
   * `natural` leaves every colour alone and only rolls off highlights. `photo` develops the scene like a studio
   * photograph and still keeps screenshots colour-accurate. The others grade screens too.
   */
  tone: z.enum(['natural', 'photo', 'filmic', 'punchy', 'linear']).default('natural'),
  contrast: num.min(-1).max(1).default(0),
  saturation: num.min(-1).max(1).default(0),
  temperature: num.min(-1).max(1).default(0),
  tint: num.min(-1).max(1).default(0),
  bloom: z
    .object({
      enabled: z.boolean().default(false),
      strength: num.min(0).max(3).default(0.2),
      threshold: num.min(0).max(4).default(0.35),
      radius: unit.default(0.85),
    })
    .prefault({}),
  halation: z.object({ enabled: z.boolean().default(false), amount: unit.default(0.25) }).prefault({}),
  grain: z
    .object({ enabled: z.boolean().default(false), amount: unit.default(0.18), size: num.min(0.5).max(4).default(1) })
    .prefault({}),
  vignette: z
    .object({ enabled: z.boolean().default(false), amount: unit.default(0.35), softness: unit.default(0.6) })
    .prefault({}),
  chromatic: z.object({ enabled: z.boolean().default(false), amount: unit.default(0.15) }).prefault({}),
  /** Physical shutter angle for video export. 180 is film-like, 0 disables motion blur. */
  shutter: num.min(0).max(360).default(180),
})

/* ----------------------------------------------------------------- layers */

const LayerBase = {
  id,
  name: z.string().default(''),
  visible: z.boolean().default(true),
  /** `behind` sits between the background and the devices. */
  depth: z.enum(['front', 'behind']).default('front'),
  /** Anchor position as a fraction of the frame, origin top-left. */
  x: length.default(0.5),
  y: length.default(0.5),
  rotation: num.default(0),
  opacity: unit.default(1),
  /** Soft-focus the layer. Keyframe it for a blur-in. */
  blur: unit.default(0),
}

export const TextLayer = z.object({
  ...LayerBase,
  type: z.literal('text'),
  text: z.string().default('Headline'),
  font: z.string().default('Geist'),
  weight: num.min(100).max(900).default(600),
  italic: z.boolean().default(false),
  /** Fraction of frame height. */
  size: num.min(0.005).max(1).default(0.08),
  /** Wrap width as a fraction of the frame. 0 disables wrapping. */
  width: num.min(0).max(2).default(0),
  /**
   * The words the size and the width were chosen for. Others break, and get smaller where they have to, to keep to about
   * the room those take. Empty makes that two lines, whatever the words. Null leaves the size alone.
   */
  fit: z.string().nullable().default(null),
  align: z.enum(['left', 'center', 'right']).default('center'),
  leading: num.min(0.5).max(3).default(1.05),
  /** In em. A layer that says nothing gets what suits its font. */
  tracking: num.min(-0.2).max(1).default(fontTracking('Geist')),
  color: color.default('#111111'),
  /** Somebody picked the colour, so it stays when the backdrop changes. Otherwise it gives way to one that can be read. */
  colorChosen: z.boolean().default(false),
  /** 0..1 per-word reveal. Keyframe from 0 to 1 to animate the text in. */
  reveal: unit.default(1),
})

export const GlassLayer = z.object({
  ...LayerBase,
  type: z.literal('glass'),
  /** Fractions of frame height, so shapes keep their proportions. */
  w: num.min(0.005).max(4).default(0.4),
  h: num.min(0.005).max(4).default(0.12),
  /** 0 is square, 1 is a full pill. */
  radius: unit.default(1),
  refraction: num.min(0).max(2).default(0.6),
  /** Thickness of the curved rim. */
  bevel: unit.default(0.35),
  frost: unit.default(0.15),
  dispersion: unit.default(0.2),
  tint: color.default('#ffffff'),
  tintAmount: unit.default(0.06),
  highlight: num.min(0).max(2).default(0.8),
  shadow: unit.default(0.25),
})

export const ImageLayer = z.object({
  ...LayerBase,
  type: z.literal('image'),
  assetId: id.nullable().default(null),
  /** Height as a fraction of the frame. */
  size: num.min(0.005).max(4).default(0.1),
  radius: unit.default(0),
  /** Follows the outline of pictures with transparency. */
  shadow: unit.default(0),
})

const AnyLayer = z.discriminatedUnion('type', [TextLayer, GlassLayer, ImageLayer])

export const Layer = z.preprocess((l: z.input<typeof AnyLayer>) => {
  if (l?.type !== 'text' || l.tracking !== undefined || typeof l.font !== 'string') return l
  return { ...l, tracking: fontTracking(l.font) }
}, AnyLayer)

/* -------------------------------------------------------------- animation */

/** `flow` runs on through keys that lead the same way, and rests at the others. */
export const EaseName = z.enum(['linear', 'smooth', 'flow', 'in', 'out', 'expo', 'back', 'spring', 'hold'])
export const Ease = z.union([EaseName, z.tuple([length, length, length, length])])

/** `ease` shapes the segment from this key to the next one. */
export const Keyframe = z.object({
  t: lengthFrom(0),
  v: z.union([length, color]),
  ease: Ease.default('smooth'),
})

/**
 * Tracks map a dotted path inside the shot to keyframes, for example
 * `camera.yaw`, `devices.<deviceId>.pose.lid` or `layers.<layerId>.opacity`.
 * Any numeric or colour field can be animated.
 */
export const Tracks = z.record(z.string(), z.array(Keyframe))

/** A region of a device screen, in screen UV with the origin top-left. */
export const FocusArea = z.object({
  id,
  deviceId: id,
  x: length,
  y: length,
  w: length,
  h: length,
  /** Seconds to rest on the area. */
  hold: lengthFrom(0).default(1),
  /** Second of the shot by which the camera is there. Without one, areas share the shot between them. */
  at: lengthFrom(0).nullable().default(null),
})

export const Motion = z.object({
  areas: z.array(FocusArea).default([]),
  style: z.string().default('glide'),
  /** Fraction of the frame a focus area should fill. */
  fill: num.min(0.1).max(1.5).default(0.7),
  /** How far the camera leans off-axis, 0..1. */
  drama: unit.default(0.5),
  /** Finish on the opening composition, which also makes the shot loop. */
  pullOut: z.boolean().default(true),
  /** The lens blur was switched on for the areas, and goes with them. */
  blurred: z.boolean().default(false),
})

export const Transition = z.object({
  type: z.enum(['cut', 'fade', 'dip', 'blur', 'slide', 'zoom']).default('cut'),
  /** Overlap with the next shot. */
  duration: num.min(0).max(5).default(0.6),
  color: color.default('#000000'),
})

/** Longest shot, in seconds. */
export const LONGEST = 600

/** Shapes of frame a shot remembers something about. */
export const MOST_SHAPES = 32

/** How a wide device stands in one shape of frame: whole, or so close that a side of its page leaves the picture. */
export const Crop = z.object({
  /** Width over height of the frame. */
  aspect: num.positive().max(FARTHEST),
  as: z.enum(['closer', 'whole']),
})

/** Where the camera and the layers sit in one shape of frame. */
export const Composition = z.object({
  /** Width over height of the frame. */
  aspect: num.positive().max(FARTHEST),
  /** Pan and zoom, and the turn (yaw, pitch and roll) where it is another than that of the shot. */
  camera: z.record(z.string(), length).default({}),
  /** Position and size of each layer, by id. */
  layers: z.record(z.string(), z.record(z.string(), length)).default({}),
  /** The words the size of each text was chosen for, see `fit` of a text. Files from before there was this have none. */
  fits: z.record(z.string(), z.string()).optional(),
  /** Keyframes of those fields. */
  tracks: Tracks.default({}),
  /** The shape the shot was made in. Whoever turns the camera there turns it for the others as well. */
  home: z.boolean().default(false),
  /** Somebody turned the camera in this shape. Unless it is the home, it stays when that one turns. */
  turned: z.boolean().default(false),
})

export const Shot = z.object({
  id,
  name: z.string().default('Shot'),
  duration: num.min(0.1).max(LONGEST).default(4),
  devices: z.array(DeviceInstance).max(100).default([]),
  camera: Camera.prefault({}),
  focus: Focus.prefault({}),
  background: Background.prefault({}),
  lighting: Lighting.prefault({}),
  set: StageSet.prefault({}),
  effects: Effects.prefault({}),
  layers: z.array(Layer).max(500).default([]),
  tracks: Tracks.default({}),
  /**
   * Seconds already gone when the shot starts. Cutting a shot leaves them, so
   * handheld drift and moving backdrops run on across the cut.
   */
  elapsed: lengthFrom(0).default(0),
  motion: Motion.prefault({}),
  /** How this shot hands over to the next one. */
  transition: Transition.prefault({}),
  /** How the shot is composed in other shapes of frame. It returns to these when the canvas does. */
  compositions: z.array(Composition).max(MOST_SHAPES).default([]),
  /** Nobody has composed the shot for this canvas: it was fitted from one of `compositions`. */
  fitted: z.boolean().default(false),
  /** Somebody turned the camera on this canvas, see `Composition`. */
  turned: z.boolean().default(false),
  /** What somebody chose for a wide device in tall frames. Whoever lays the shot out decides in all others. */
  crops: z.array(Crop).max(MOST_SHAPES).default([]),
})

/** Where the beats of a piece of music are. */
export const Beat = z.object({
  /** Beats per minute. */
  tempo: num.min(20).max(300),
  /** Second of the file a bar begins at. */
  at: length.default(0),
  /** Beats in a bar. */
  bar: num.int().min(1).max(12).default(4),
})

export const Soundtrack = z.object({
  assetId: id,
  volume: num.min(0).max(2).default(1),
  /** Where in the source the music starts. */
  trim: lengthFrom(0).default(0),
  fadeIn: lengthFrom(0).default(0.2),
  /** Null leaves it to the end of the film, see `musicFades`. */
  fadeOut: lengthFrom(0).nullable().default(1),
  loop: z.boolean().default(true),
  /** What cuts and moves can be set to. Null when nobody has found it yet. */
  beat: Beat.nullable().default(null),
})

export const Canvas = z.object({
  width: num.int().min(16).max(16384).default(1920),
  height: num.int().min(16).max(16384).default(1200),
  fps: num.min(1).max(120).default(60),
})

export const PROJECT_VERSION = 1

export const Project = z.object({
  version: z.literal(PROJECT_VERSION).default(PROJECT_VERSION),
  id: id.default('project'),
  name: z.string().default('Untitled'),
  canvas: Canvas.prefault({}),
  assets: z.array(Asset).default([]),
  shots: z.array(Shot).max(1000).default([]),
  soundtrack: Soundtrack.nullable().default(null),
  /** How the end of the film hands over to its beginning. Null when it stops there. */
  loop: Transition.nullable().default(null),
  /** Seconds of the film that somebody marked, for cuts and keyframes to snap to. They stay there when shots change. */
  markers: z.array(lengthFrom(0)).default([]),
})

export type Vec3 = [number, number, number]
export type Asset = z.infer<typeof Asset>
export type ScreenSettings = z.infer<typeof ScreenSettings>
export type DevicePose = z.infer<typeof DevicePose>
export type DeviceInstance = z.infer<typeof DeviceInstance>
export type Camera = z.infer<typeof Camera>
export type Focus = z.infer<typeof Focus>
export type GradientStop = z.infer<typeof GradientStop>
export type Background = z.infer<typeof Background>
export type Lighting = z.infer<typeof Lighting>
export type StageSet = z.infer<typeof StageSet>
export type Effects = z.infer<typeof Effects>
export type TextLayer = z.infer<typeof TextLayer>
export type GlassLayer = z.infer<typeof GlassLayer>
export type ImageLayer = z.infer<typeof ImageLayer>
export type Layer = z.infer<typeof Layer>
export type EaseName = z.infer<typeof EaseName>
export type Ease = z.infer<typeof Ease>
export type Keyframe = z.infer<typeof Keyframe>
export type Tracks = z.infer<typeof Tracks>
export type FocusArea = z.infer<typeof FocusArea>
export type Motion = z.infer<typeof Motion>
export type Transition = z.infer<typeof Transition>
export type Composition = z.infer<typeof Composition>
export type Crop = z.infer<typeof Crop>
export type Shot = z.infer<typeof Shot>
export type Beat = z.infer<typeof Beat>
export type Soundtrack = z.infer<typeof Soundtrack>
export type Canvas = z.infer<typeof Canvas>
export type Project = z.infer<typeof Project>
/** Input shape: every defaulted field is optional. Templates are written in this. */
export type ProjectInput = z.input<typeof Project>
export type ShotInput = z.input<typeof Shot>
export type DeviceInput = z.input<typeof DeviceInstance>
