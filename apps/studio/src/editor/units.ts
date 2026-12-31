import { type Shot, deviceFrame, rigKey } from '@packshot/core'
import { type Unit, bare, unit } from '@/ui/number'

/**
 * How every number of a shot is written, in one place, so that the panels, the
 * timeline and the readouts under the picture say the same. Lengths come in
 * millimetres and centimetres: one unit of the scene is 100 mm, and all models
 * have their true size.
 */

export const degrees = unit('°', { digits: 1, trim: true })
export const percent = unit('%', { scale: 100 })
export const times = unit('×', { digits: 2 })
export const millimetres = unit(' mm')
export const seconds = unit(' s', { digits: 2, trim: true })
export const beatsPerMinute = unit(' bpm', { digits: 1, trim: true })

/** For what is placed by eye, where a whole percent is a visible step. */
const fine = unit('%', { scale: 100, digits: 1, trim: true })
/** Stored as a percentage already. */
const level = unit('%')
const signed = unit('', { scale: 100, signed: true })
const kelvin = unit(' K')
const exposure = unit(' EV', { digits: 2, signed: true })
const shutter = unit('°', { digits: 1, trim: true, word: 'Off' })
const blades = unit('', { whole: true, word: 'Round', wordBelow: 3 })
const wrap = unit('%', { scale: 100, word: 'Off' })
const place = unit(' mm', { scale: 100, also: { cm: 10 } })

/**
 * Blur as the opening of the lens. What is stored is how far things blur in the
 * picture. An 85 mm lens on a full frame camera that fills the picture with a
 * phone needs f/15 for a blur of 1, and half the number for twice the blur.
 */
const F_NUMBER = 15
const invert = (v: number) => F_NUMBER / v
const aperture = unit('', {
  prefix: 'f/',
  digits: 1,
  trim: true,
  curve: { to: invert, from: invert },
  word: 'None',
  wordBelow: 0.01,
})
/** In the other modes it is an effect of the picture, measured in its height. */
const smear = unit('%', { scale: 0.4, digits: 1, trim: true })

/** One unit for each value that others depend on, or fields would draw themselves anew for nothing. */
function remembered(make: (v: number) => Unit): (v: number) => Unit {
  const known = new Map<number, Unit>()
  return (v) => {
    let u = known.get(v)
    if (!u) known.set(v, (u = make(v)))
    return u
  }
}

/** Distances from the camera, stored in radii of the first device so that a composition survives a change of model. */
const radii = remembered((radius) => unit(' cm', { scale: radius * 10, digits: 1, trim: true, also: { mm: 0.1, m: 100 } }))
const moves = remembered((radius) => unit(' mm', { scale: radius * 100, digits: 1, trim: true, also: { cm: 10 } }))
const radiusOf = ({ devices: [first] }: Shot) => (first ? deviceFrame(first).radius * first.scale : 1)

/** The darkest a lamp gets in stops. Below that it is off. */
const DARKEST = 5

/** Brightness of the key light in stops, from what the rig was designed with. */
const stops = remembered((designed) => {
  const off = designed * 2 ** -DARKEST
  return unit('', {
    digits: 1,
    signed: true,
    word: 'Off',
    wordBelow: off * 1.0001,
    even: true,
    curve: {
      to: (v) => (v <= off ? -DARKEST : Math.log2(v / designed)),
      from: (v) => (v <= -DARKEST ? 0 : designed * 2 ** v),
    },
  })
})
const keyStops = (shot: Shot) => stops(rigKey(shot.lighting.rig)?.intensity ?? 1)

/** Units that depend on the rest of the shot. */
const RELATIVE: Record<string, (shot: Shot) => Unit> = {
  'camera.panX': (shot) => moves(radiusOf(shot)),
  'camera.panY': (shot) => moves(radiusOf(shot)),
  'camera.panZ': (shot) => moves(radiusOf(shot)),
  'focus.strength': ({ focus }) => (focus.mode === 'lens' ? aperture : smear),
  'focus.distance': (shot) => radii(radiusOf(shot)),
  'focus.range': (shot) => radii(radiusOf(shot)),
  'lighting.key.intensity': keyStops,
}

const FIELDS: Record<string, Unit> = {
  'camera.yaw': degrees,
  'camera.pitch': degrees,
  'camera.roll': degrees,
  'camera.zoom': times,
  'camera.lens': millimetres,
  'camera.shake': percent,
  'focus.point': place,
  'focus.angle': degrees,
  'focus.centerX': percent,
  'focus.centerY': percent,
  'focus.size': percent,
  'focus.blades': blades,
  'background.blur': percent,
  'background.brightness': percent,
  'background.gradient.angle': degrees,
  'background.gradient.centerX': percent,
  'background.gradient.centerY': percent,
  'background.gradient.radius': percent,
  'background.gradient.stops.pos': percent,
  'background.animated.speed': times,
  'background.animated.scale': times,
  'background.animated.intensity': percent,
  'background.image.zoom': times,
  'background.image.offsetX': percent,
  'background.image.offsetY': percent,
  'lighting.rotation': degrees,
  'lighting.elevation': degrees,
  'lighting.brightness': level,
  'lighting.temperature': kelvin,
  'lighting.ambient': percent,
  'lighting.sheen': percent,
  'lighting.bounce': percent,
  'lighting.key.softness': percent,
  'lighting.key.azimuth': degrees,
  'lighting.key.elevation': degrees,
  'lighting.shadow.opacity': percent,
  'lighting.shadow.contact': percent,
  'lighting.gobo.strength': percent,
  'lighting.gobo.scale': percent,
  'lighting.gobo.rotation': degrees,
  'lighting.gobo.softness': percent,
  'lighting.gobo.offsetX': percent,
  'lighting.gobo.offsetY': percent,
  'set.gap': place,
  'set.reflection': percent,
  'set.roughness': percent,
  'set.scale': times,
  'set.rotation': degrees,
  'effects.exposure': exposure,
  'effects.contrast': signed,
  'effects.saturation': signed,
  'effects.temperature': signed,
  'effects.tint': signed,
  'effects.bloom.strength': percent,
  'effects.bloom.threshold': percent,
  'effects.bloom.radius': percent,
  'effects.halation.amount': percent,
  'effects.chromatic.amount': percent,
  'effects.vignette.amount': percent,
  'effects.vignette.softness': percent,
  'effects.grain.amount': percent,
  'effects.grain.size': times,
  'effects.shutter': shutter,
  'devices.position': place,
  'devices.rotation': degrees,
  'devices.scale': times,
  'devices.pose.lid': degrees,
  'devices.pose.unfold': percent,
  'devices.pose.strap': percent,
  'devices.pose.tilt': degrees,
  'devices.screen.scroll': percent,
  'devices.screen.zoom': times,
  'devices.screen.offsetX': percent,
  'devices.screen.offsetY': percent,
  'devices.screen.brightness': percent,
  'devices.screen.reflection': percent,
  'devices.screen.glow': percent,
  'devices.screen.videoStart': seconds,
  'devices.screen.videoSpeed': times,
  'layers.x': fine,
  'layers.y': fine,
  'layers.w': fine,
  'layers.h': fine,
  'layers.size': fine,
  'layers.rotation': degrees,
  'layers.opacity': percent,
  'layers.blur': percent,
  'layers.radius': percent,
  'layers.shadow': percent,
  'layers.weight': bare(0),
  'layers.tracking': fine,
  'layers.leading': bare(2),
  'layers.width': wrap,
  'layers.reveal': percent,
  'layers.refraction': percent,
  'layers.frost': percent,
  'layers.tintAmount': percent,
  'layers.bevel': percent,
  'layers.dispersion': percent,
  'layers.highlight': percent,
}

/** `devices.a1b2.position.0` without the parts that tell one device, axis or colour from the next. */
const kindOf = (path: string) =>
  path
    .replace(/^(devices|layers)\.[^.]+/, '$1')
    .replace(/\.\d+/g, '')
    .replace('.screen2', '.screen')

/** The unit of a number in a shot. Undefined for what is not a number, or has no unit of its own yet. */
export function unitOf(path: string, shot: Shot): Unit | undefined {
  const kind = kindOf(path)
  return RELATIVE[kind]?.(shot) ?? FIELDS[kind]
}
