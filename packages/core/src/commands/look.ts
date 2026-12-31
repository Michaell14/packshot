import { z } from 'zod'
import { type Viewpoint, seenFrom } from '../angles'
import { evaluateShot, getPath, setPath } from '../anim'
import { frameRegion, raised, shotFraming, worldToDevice } from '../framing'
import { contrast } from '../ink'
import { ANIMATED_PRESETS, BACKDROP_LOOP_SECONDS } from '../presets/backgrounds'
import { RIG_PRESETS } from '../presets/lighting'
import { SET_PRESETS, SURFACE_PRESETS } from '../presets/sets'
import { Background, Camera, Effects, Focus, Lighting, type Project, type Shot, StageSet, type Vec3 } from '../schema'
import { groundPath, shadowOn } from '../tone'
import { backdropLine } from './describe'
import { findAsset, findDevice, findShot, replaceShot } from './find'
import { joined, pickPreset } from './help'
import { inkFollows } from './ink'
import { areaShape, measureArea } from './measure'
import { type DeepPartial, patchShape, patchShot } from './patch'
import { crossingNote, leavingNote } from './placement'
import { backdropColors, drawsPattern, rigKey, withSet } from './presets'
import { shotRef } from './project'
import { CommandError, type CommandResult, defineCommand } from './types'

/** Viewpoints with a name. Each one is a complete framing, so angles never mix. Without a zoom they show the whole device. */
export const CAMERA_ANGLES: Record<string, Viewpoint & { description: string }> = {
  front: { description: 'Straight on. Clear and calm, best when the interface is the story.', camera: { lens: 85 } },
  'three-quarter-right': {
    description: 'The classic product view from the right, showing screen and edge.',
    camera: { yaw: 32, pitch: 12 },
  },
  'three-quarter-left': {
    description: 'The classic product view from the left.',
    camera: { yaw: -32, pitch: 12 },
  },
  hero: { description: 'Slightly turned, level, and so close that a phone runs out of the picture. A confident opener.', camera: { yaw: 20, pitch: 6, zoom: 1.3 } },
  low: {
    description: 'From below, as far down as the ground allows, which makes the device feel tall.',
    camera: { yaw: 24, pitch: -14 },
    as: 'low',
  },
  high: {
    description: 'Looking down at a desk angle. A phone or tablet on its own leans back for it, as on a table.',
    camera: { yaw: 26, pitch: 40 },
    as: 'high',
  },
  'top-down': {
    description:
      'Flat lay from straight above. Phones and tablets are laid on their backs for it. A watch stays up on its strap: set_device pose strap 0 and transform_device rotation [-90, 0, 0] lay it down with its face up.',
    camera: { pitch: 89.9, lens: 100 },
    as: 'flat',
  },
  isometric: {
    description: 'Almost no perspective. Graphic and orderly.',
    camera: { yaw: 45, pitch: 35.3, lens: 300 },
  },
  profile: { description: 'Nearly side on, about thinness and edges.', camera: { yaw: 76, pitch: 8 } },
  macro: {
    description: 'Very close, for a detail of the interface. Add lens blur with set_focus.',
    camera: { yaw: 34, pitch: 18, zoom: 3.2, panY: 0.3, lens: 100 },
  },
  wide: { description: 'Short lens with strong perspective.', camera: { yaw: 28, pitch: 12, lens: 28 } },
}

const VIEW = ['yaw', 'pitch', 'roll', 'zoom', 'panX', 'panY', 'panZ', 'lens'] as const
/** The lens of an angle that does not name one. */
const LENS = 70

/** What the camera sees from a named angle, and the devices the way they lie or stand for it. */
function viewFrom(shot: Shot, { camera, as }: Viewpoint, patch: Partial<Camera>, aspect: number) {
  const wanted = { camera: { lens: LENS, ...camera, ...patch }, as: patch.pitch !== undefined && as === 'low' ? undefined : as }
  const seen = seenFrom(shot, wanted, aspect)
  const now = evaluateShot(shot, 0).devices
  const devices = shot.devices.map((d, i) => {
    const [, y, z] = d.rotation
    const tilt = seen.devices[i].rotation[0]
    return tilt === now[i].rotation[0] ? d : { ...d, rotation: [tilt, y, z] as Vec3 }
  })
  const turned = devices.some((d, i) => d !== shot.devices[i])
  return {
    view: Object.fromEntries(VIEW.map((f) => [f, seen.camera[f]])) as Partial<Camera>,
    posed: turned ? { ...shot, devices } : shot,
  }
}

/** Touching a switched-off group turns it on, because that is what the caller meant. */
function wake<T extends object>(base: T, patch: DeepPartial<T>): DeepPartial<T> {
  const out = { ...patch } as Record<string, unknown>
  for (const [key, value] of Object.entries(out)) {
    const group = (base as Record<string, unknown>)[key]
    if (group && typeof group === 'object' && 'enabled' in group && value && typeof value === 'object' && !('enabled' in value))
      out[key] = { ...value, enabled: true }
  }
  return out as DeepPartial<T>
}

/** Sets that bring a ground of their own, whatever their colour says. */
const OWN_GROUND = ['none', 'studio', 'desk', 'water']

/** The colour of what the shadow falls on. */
function groundOf(shot: Shot): string | null {
  const path = groundPath(shot)
  return path && (getPath(shot, path) as string)
}

/** A shadow in a tone of the ground gets one of the new ground. */
function shadowFollows(before: Shot, after: Shot): { shot: Shot; note: string } {
  const [from, to, { color }] = [groundOf(before), groundOf(after), after.lighting.shadow]
  const next = from && to ? shadowOn(color, from, to) : color
  if (next === color) return { shot: after, note: '' }
  return { shot: setPath(after, 'lighting.shadow.color', next), note: ` The shadow was in a tone of the ground and followed, ${color} to ${next}.` }
}

/** The shot without the keyframes of colours that others are about to take the place of. They would still decide. */
function withoutOldColours(shot: Shot, { gradient, animated }: DeepPartial<Background>): Shot {
  const lists = [...(gradient?.stops ? ['background.gradient.stops.'] : []), ...(animated?.colors ? ['background.animated.colors.'] : [])]
  const kept = Object.entries(shot.tracks).filter(([path]) => !lists.some((list) => path.startsWith(list)))
  return kept.length === Object.keys(shot.tracks).length ? shot : { ...shot, tracks: Object.fromEntries(kept) }
}

/** Says so when a light floor lies under a dark sky, or the other way round. Few people who ask for one want the other. */
function groundNote(shot: Shot): string {
  const { set, background } = shot
  if (OWN_GROUND.includes(set.id) || contrast(set.color, shot) < 2) return ''
  const { color, gradient, animated } = background
  const near = { color, gradient: gradient.stops.at(-1)!.color, animated: animated.colors[0], image: '', transparent: '' }[background.type]
  return near ? ` The set is ${set.color}, far from the backdrop. set_set color "${near}" makes one room of them.` : ''
}

function finish(project: Project, shot: Shot, what: string, r: ReturnType<typeof patchShot>, extra = ''): CommandResult {
  return {
    project: r.changes ? replaceShot(project, r.shot) : project,
    summary: `${what} in "${shot.name}": ${r.changes || 'already looks like that'}.${r.note}${extra}`,
    ids: { shot: shot.id },
  }
}

/** What a frame decides about the camera. */
const FRAMED = ['zoom', 'panX', 'panY', 'panZ'] as const

export const lookCommands = [
  defineCommand({
    name: 'set_camera',
    title: 'Set camera',
    description:
      'Place the camera: start from a named angle, then adjust. It orbits the first device, and zoom 1 fits that device in the frame whatever the lens. For a close-up of part of the interface pass frame instead of guessing zoom and pan.',
    measures: true,
    input: z.strictObject({
      shot: shotRef,
      angle: z
        .enum(Object.keys(CAMERA_ANGLES) as [string, ...string[]])
        .optional()
        .describe('A complete viewpoint to start from. Other fields in the same call override it.'),
      frame: z
        .strictObject({ ...areaShape, fill: z.number().min(0.1).max(1.5).optional().describe('Share of the picture the area takes up. Default 0.75.') })
        .optional()
        .describe('Part of a screen to fill the picture with. Sets zoom and pan for the chosen angle.'),
      ...patchShape(Camera, {
        yaw: 'Degrees around the device. Positive moves the camera to the right.',
        pitch: 'Degrees up or down. Positive looks from above.',
        roll: 'Degrees of tilt. Up to 12 adds energy.',
        zoom: '1 fits the first device, 1.3 is a confident close framing, 3 or more is a macro. Left out with an angle, it shows all of the devices.',
        panX: 'Move the framing right, in device radii. Positive leaves space on the right and puts the device left.',
        panY: 'Move the framing up, in device radii. Seen from above use panZ.',
        panZ: 'Move the orbit centre forward, in device radii. Seen from above that is down the picture, so positive puts the device higher.',
        lens: 'Focal length in mm. 24 to 35 is dramatic, 70 to 100 natural, 200 and up almost flat.',
        shake: 'Handheld drift in video, 0 to 1. 0.15 is subtle.',
      }),
    }),
    apply(project, { shot: ref, angle, frame, ...patch }, context) {
      const shot = findShot(project, ref, context.shotId)
      const { width, height } = project.canvas
      const from = angle ? viewFrom(shot, CAMERA_ANGLES[angle], patch, width / height) : undefined
      let view: Partial<Camera> = { ...from?.view, ...patch }
      const posed = from?.posed ?? shot
      if (frame) {
        if (posed !== shot)
          throw new CommandError(`Set angle "${angle}" first, which turns the device. Then call set_camera again with frame.`)
        const { zoom, panX, panY, panZ } = frameRegion(
          measureArea(shot, frame, context),
          shotFraming(shot, width / height),
          { ...shot.camera, ...view },
          frame.fill ?? 0.75,
        )
        view = { ...view, zoom, panX, panY, panZ }
      }
      const unused = frame ? FRAMED.filter((field) => patch[field] !== undefined) : []
      const left = unused.length ? ` Left out ${joined(unused)}, which frame sets itself.` : ''
      const poses = { flat: ' Laid the device on its back.', high: ' Leaned the device back, as on a table.', low: '' }
      // Whoever asks for an angle or a detail gets what that shows.
      const lost = angle || frame ? '' : leavingNote(project, shot, setPath(shot, 'camera', { ...shot.camera, ...view }), 0.5)
      const turned = posed === shot ? '' : (poses[CAMERA_ANGLES[angle!].as ?? 'low'] || ' Stood the device up again.')
      const result = patchShot<Camera>(posed, 'camera', view)
      const base = posed === shot ? project : replaceShot(project, posed)
      return finish(base, posed, 'Camera', result, turned + left + lost + crossingNote(project, shot, result.shot))
    },
  }),

  defineCommand({
    name: 'set_focus',
    title: 'Set focus',
    description:
      'Control depth of field. Real lens blur is what separates a photograph from a render: use it on macros and angled views. Any field you set switches it on.',
    measures: true,
    input: z.strictObject({
      shot: shotRef,
      on: z
        .strictObject({ device: areaShape.device, x: areaShape.x, y: areaShape.y })
        .optional()
        .describe('Spot on a screen to focus on, in fractions from its top left. The easiest way to place focus.'),
      ...patchShape(Focus, {
        enabled: 'false makes everything sharp.',
        mode: 'lens is physical depth of field, tilt a miniature look, radial and directional are stylised.',
        strength: '0 to 40. 3 to 6 is subtle, 8 to 14 a clear macro look. With two devices 1 to 2 keeps both readable: from 3 on one that stands further back is soft.',
        target:
          'auto focuses on the display nearest the camera and the middle of the picture, or on the rear lenses seen from behind. point sticks to a spot on a device, distance is manual.',
        deviceId: 'Device that carries the focus point.',
        point: 'Spot in the local space of the device, in units of 100 mm from its centre. +y is up, the screen faces +z.',
        distance: 'Distance from the camera in device radii, for target distance.',
        range: 'Depth that stays perfectly sharp, in device radii. Raise it to keep more of the screen readable.',
        angle: 'Degrees, for tilt and directional.',
        centerX: 'Centre of the clear area for tilt and radial, 0 to 1.',
        centerY: 'Centre of the clear area for tilt and radial, 0 to 1 from the top.',
        size: 'Size of the clear area for tilt and radial.',
        blades: '0 gives round highlights, 6 to 9 polygonal ones.',
      }),
    }),
    apply(project, { shot: ref, on, ...patch }, context) {
      const shot = findShot(project, ref, context.shotId)
      if (on) {
        const { center, deviceId, lift = 0 } = measureArea(shot, { ...on, w: 0, h: 0 }, context)
        patch.deviceId = deviceId
        patch.point = worldToDevice(raised(findDevice(shot, deviceId), lift), center)
      }
      const point = patch.point || patch.deviceId
      const deviceId = point ? findDevice(shot, patch.deviceId ?? undefined).id : patch.deviceId
      const target = patch.target ?? (point ? 'point' : patch.distance !== undefined ? 'distance' : undefined)
      const full = { ...patch, enabled: patch.enabled ?? true, deviceId, target }
      return finish(project, shot, 'Focus', patchShot<Focus>(shot, 'focus', full))
    },
  }),

  defineCommand({
    name: 'set_backdrop',
    title: 'Set backdrop',
    description:
      'Set what is behind the device: a colour, gradient, animated preset, picture or transparency. Quiet backdrops sell the product, so take colours from the interface and keep them muted. A brand colour at full strength wants the opposite: less light (set_lighting brightness 45 to 70, ambient 0.25), white words and a dark finish.',
    media: ['image'],
    input: z.strictObject({
      shot: shotRef,
      source: z
        .string()
        .optional()
        .describe('Picture for an image backdrop: file path, https URL, data URL or asset id.'),
      ...patchShape(Background, {
        type: 'Usually left out: it follows from the other fields. transparent is for exports with alpha.',
        color: 'Plain colour, as #rrggbb. A set of the same colour changes along, so the ground stays seamless.',
        gradient: 'Two to eight stops, each with color (#rrggbb) and pos (0 to 1).',
        'gradient.kind': 'linear, radial, conic or mesh.',
        'gradient.angle': 'Degrees, for linear and conic. 180 runs top to bottom.',
        'animated.preset': 'Animated preset id from list_presets with kind "backdrops".',
        'animated.colors': 'Two to five #rrggbb colours, the base first. A new preset brings its own when left out.',
        'animated.speed': `One loop lasts ${BACKDROP_LOOP_SECONDS} s divided by speed, so ${BACKDROP_LOOP_SECONDS} divided by the shot length closes the loop.`,
        image: 'How the picture sits. Which picture it is goes into source.',
        blur: 'Soften the backdrop, 0 to 1.',
        brightness: '1 is unchanged.',
      }),
    }),
    apply(project, { shot: ref, source, ...patch }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      const picture = source || patch.image?.assetId
      if (picture !== undefined && picture !== null) patch.image = { ...patch.image, assetId: findAsset(project, picture, ['image']).id }
      if (patch.animated?.preset) {
        const { id } = pickPreset(patch.animated.preset, ANIMATED_PRESETS, 'animated backdrop', 'backdrops')
        const fresh = id !== shot.background.animated.preset
        patch.animated = { ...(fresh && { colors: backdropColors(id) }), ...patch.animated, preset: id }
      }
      const implied = (['image', 'animated', 'gradient', 'color'] as const).find((k) => patch[k] !== undefined)
      patch.type ??= implied
      const still = withoutOldColours(shot, patch)
      const result = patchShot<Background>(still, 'background', patch)
      if (still !== shot) result.changes ||= 'the same colours'
      const { width, height } = project.canvas
      const inked = inkFollows(shot, result.shot, width / height)
      result.shot = inked.shot
      const shows = result.shot.background.type === shot.background.type ? '' : ` It is ${backdropLine(result.shot)} now.`
      const stopped = still === shot ? '' : ' The colours before moved. Their keyframes are gone, so these stand still.'
      const note = shows + stopped + inked.note
      // A set in the colour of the backdrop is part of it for the eye.
      const { background, set } = shot
      const seamless = background.type === 'color' && set.id !== 'none' && set.color === background.color
      if (!patch.color || !seamless || !result.changes) {
        const { shot: next, note: shaded } = shadowFollows(shot, result.shot)
        return finish(project, shot, 'Backdrop', { ...result, shot: next }, note + shaded + (result.changes ? groundNote(next) : ''))
      }
      const { shot: next, note: shaded } = shadowFollows(shot, { ...result.shot, set: { ...set, color: result.shot.background.color } })
      return finish(project, shot, 'Backdrop', { ...result, shot: next }, `${note} The set had the same colour and changed along.${shaded}`)
    },
  }),

  defineCommand({
    name: 'set_lighting',
    title: 'Set lighting',
    description:
      'Choose a light rig and shape it: rotation, brightness, warmth, key light, patterned shadows and ground shadow. Rotate the rig until a highlight runs along the edge of the device.',
    input: z.strictObject({
      shot: shotRef,
      ...patchShape(Lighting, {
        rig: 'Light rig id from list_presets with kind "rigs". A new rig places the key light it was designed with, unless key says otherwise, and takes off a pattern that light cannot draw.',
        rotation: 'Degrees around the subject. Small moves change where highlights fall.',
        elevation: 'Degrees up or down for the whole rig.',
        brightness: 'Percent, 100 is neutral.',
        temperature: 'Kelvin. 4500 is warm, 6500 neutral, 8000 cool.',
        ambient: 'Fill that lifts shadows. 1 is neutral, 0.3 moody.',
        followCamera: 'Keep the light fixed to the camera while it moves.',
        sheen: 'Studio light mirrored in the glass, clearest on dark screens. 1 is natural, 0 leaves the glass plain.',
        bounce: 'How much the devices take on the colour of the backdrop and the ground, 0 to 1.',
        key: 'The main light, which casts the shadow.',
        'key.azimuth': 'Degrees around the subject, positive to the right.',
        'key.elevation': 'Degrees above the horizon.',
        'key.softness': '0 is hard sun, 1 a very large softbox.',
        gobo: 'Pattern in the key light, for example window or leaves. Looks best from above, and on a light ground with a strength of 0.4 to 0.6.',
        shadow: 'Shadow on the ground.',
        'shadow.color': 'As #rrggbb, black unless a template chose another. A deeper tone of the ground looks like daylight, and follows when the ground gets another colour.',
        'shadow.contact': 'Darkening where objects touch the ground.',
      }),
    }),
    apply(project, { shot: ref, ...patch }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      if (patch.rig) patch.rig = pickPreset(patch.rig, RIG_PRESETS, 'light rig', 'rigs').id
      const next = wake(shot.lighting, patch)
      if (patch.rig && patch.rig !== shot.lighting.rig) {
        next.key = { ...rigKey(patch.rig), ...next.key }
        const { gobo, key } = shot.lighting
        if (gobo.pattern !== 'none' && !patch.gobo && !drawsPattern({ ...key, ...next.key })) next.gobo = { pattern: 'none' }
      }
      return finish(project, shot, 'Lighting', patchShot<Lighting>(shot, 'lighting', next))
    },
  }),

  defineCommand({
    name: 'set_set',
    title: 'Set the set',
    description: 'Choose what the device stands on: set, surface material, colour, reflection. It makes a scene of a plain picture. "none" lets the device float over the backdrop.',
    input: z.strictObject({
      shot: shotRef,
      ...patchShape(StageSet, {
        id: 'Set id from list_presets with kind "sets". A new set brings the surface it looks best with, unless one is given.',
        surface: 'Surface id from list_presets with kind "surfaces".',
        color: 'Colour of the set, as #rrggbb. With the same one in set_backdrop the ground runs on into it.',
        gap: 'Lift the device above the ground, in units of 100 mm.',
        roughness: '0 is polished, 1 matte.',
        reflection: 'Mirror image of the device in the ground, 0 to 1.',
        scale: 'Size of the set and its texture.',
        rotation: 'Degrees.',
      }),
    }),
    apply(project, { shot: ref, ...patch }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      const chosen = patch.color !== undefined
      const touched = Object.keys(patch).some((k) => k !== 'id' && k !== 'gap')
      if (patch.id) {
        const { id } = pickPreset(patch.id, SET_PRESETS, 'set', 'sets')
        if (id === 'none' && shot.set.id === 'none' && Object.keys(patch).length === 1)
          return { project, summary: `There is no set in "${shot.name}".`, ids: { shot: shot.id } }
        Object.assign(patch, { ...withSet(shot.set, id), ...patch, id })
      }
      if (patch.surface) patch.surface = pickPreset(patch.surface, SURFACE_PRESETS, 'surface', 'surfaces').id
      const unseen = (patch.id ?? shot.set.id) === 'none' ? ' The set is "none", so its surface is not visible yet.' : ''
      const result = patchShot<StageSet>(shot, 'set', patch)
      const { shot: next, note } = shadowFollows(shot, result.shot)
      return finish(project, shot, 'Set', { ...result, shot: next }, (touched ? unseen : '') + note + (chosen ? '' : groundNote(next)))
    },
  }),

  defineCommand({
    name: 'set_effects',
    title: 'Set effects',
    description:
      'Finish the image: tone curve, exposure, contrast, bloom, film grain, vignette. Keep it light: one or two effects at low amounts. Any group you touch switches on.',
    input: z.strictObject({
      shot: shotRef,
      ...patchShape(Effects, {
        exposure: 'Stops. 0.3 is a gentle lift.',
        tone: 'photo looks like a studio photograph and keeps screenshot colours exact, natural leaves every colour alone, filmic and punchy grade the whole image.',
        contrast: '-1 to 1.',
        saturation: '-1 to 1.',
        temperature: '-1 cool to 1 warm.',
        tint: '-1 green to 1 magenta.',
        bloom: 'Glow around highlights.',
        halation: 'Red film glow at bright edges.',
        grain: 'Film grain. 0.1 to 0.2 adds texture.',
        vignette: 'Darker corners.',
        chromatic: 'Colour fringing towards the corners.',
        shutter: 'Motion blur in video. 180 is film-like, 0 turns it off.',
      }),
    }),
    apply(project, { shot: ref, ...patch }, { shotId }) {
      const shot = findShot(project, ref, shotId)
      return finish(project, shot, 'Effects', patchShot<Effects>(shot, 'effects', wake(shot.effects, patch)))
    },
  }),
]
