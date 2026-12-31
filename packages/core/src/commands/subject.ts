import { z } from 'zod'
import { setPath } from '../anim'
import { fitSamples } from '../bundled'
import { deviceInfo } from '../catalog'
import { createDevice } from '../create'
import { canTurn, deviceFrame, deviceToWorld, isTurned, screenSize, standing } from '../framing'
import { exchangeDevice, withinReach } from '../exchange'
import { fitLength, showMedia } from '../media'
import { DeviceInstance, DevicePose, type Project, ScreenSettings, type Shot, type Vec3 } from '../schema'
import { addBeside } from '../room'
import { reseated } from '../seat'
import { isAlike } from '../swap'
import { type Size, suitFor } from '../suit'
import { filmNote, freshNote } from './describe'
import { findAsset, findDevice, findFinish, findModel, findShot, replaceDevice, replaceShot } from './find'
import { animatedNote, describeChange, leaves, mergePatch, patchShape, patchShot, show } from './patch'
import { crossingNote, leavingNote } from './placement'
import { shotRef } from './project'
import { CommandError, defineCommand } from './types'

const deviceRef = z.string().optional().describe('Device id, name or number. Defaults to the first.')
const screenRef = z.enum(['main', 'cover']).optional().describe('cover is the outer display of a foldable. Defaults to main.')

const place = patchShape(DeviceInstance.pick({ position: true, rotation: true }), {
  position:
    '[x, y, z] in units of 100 mm. +x is right, +y up, +z towards the camera. For a grounded device y is the height above the ground.',
  rotation: '[x, y, z] in degrees. y turns the device, x tips it back or forward, z rolls it.',
})
const GROUNDED = 'Stand on the same ground as the first device, whatever the pose, rotation and scale.'

const appearance = {
  model: z
    .string()
    .optional()
    .describe('Model id or loose name such as "iphone 17 pro", "macbook pro 14" or "browser". See list_devices.'),
  finish: z.string().optional().describe('Finish id or colour name for this model. See list_devices.'),
  orientation: z
    .enum(['portrait', 'landscape'])
    .optional()
    .describe('Phones and tablets: landscape holds the device sideways and lays the media out for it. Never roll a device by 90 degrees for this.'),
  look: z
    .enum(['real', 'clay', 'glass'])
    .optional()
    .describe('real is the true finish, clay a single matte colour that puts all attention on the screen, glass a clear shell.'),
  clayColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Expected a #rrggbb colour')
    .optional()
    .describe('Colour of the clay look, as #rrggbb.'),
  cutout: z.boolean().optional().describe('Draw the camera cutout over the screen.'),
  pose: z
    .strictObject(
      patchShape(DevicePose, {
        lid: 'Laptops: opening angle in degrees, 0 closed, 100 to 115 looks natural.',
        unfold: 'Foldables: 0 closed, 1 flat.',
        strap: 'Watches: 0 open strap, 1 closed loop.',
        tilt: 'Displays: tilt in degrees.',
      }),
    )
    .optional(),
}

/** Size and centre of a device the way it is held. Lying down, its top edge is on the left. */
function held(d: DeviceInstance) {
  const { size, anchor } = deviceInfo(d.model)
  return isTurned(d) ? { size: [size[1], size[0]], anchor: [-anchor[1], anchor[0]] } : { size, anchor }
}

/** Rough upright box of a device, enough to stand another one beside it. */
function box(d: DeviceInstance) {
  const { size, anchor } = held(d)
  const at = (axis: 0 | 1) => {
    const half = (size[axis] / 200) * d.scale
    const middle = d.position[axis] + anchor[axis] * d.scale
    return [middle - half, middle + half]
  }
  const [left, right] = at(0)
  const [bottom, top] = at(1)
  return { left, right, bottom, top }
}

/** Camera values that put every device of a shot in frame. */
function framing(shot: Shot): { zoom: number; panX: number; panY: number } {
  const boxes = standing(shot).map(box)
  const left = Math.min(...boxes.map((b) => b.left))
  const right = Math.max(...boxes.map((b) => b.right))
  const bottom = Math.min(...boxes.map((b) => b.bottom))
  const top = Math.max(...boxes.map((b) => b.top))
  const first = shot.devices[0]
  const { anchor, radius } = deviceFrame(first)
  const [x, y] = deviceToWorld(first, anchor)
  const unit = radius * first.scale
  const round = (v: number) => Number(v.toFixed(2))
  return {
    zoom: round(unit / (Math.hypot(right - left, top - bottom) / 2)),
    panX: round(((left + right) / 2 - x) / unit),
    panY: round(((bottom + top) / 2 - y) / unit),
  }
}

/** Says so when a pose field has no effect on this hardware, or not as much as was asked. */
function poseNote(model: string, pose: Partial<DevicePose> | undefined): string {
  const { name, pose: allowed = [], maxLid } = deviceInfo(model)
  if (maxLid && pose?.lid && pose.lid > maxLid) return ` The lid of ${name} opens to ${maxLid} degrees at most.`
  const idle = Object.keys(pose ?? {}).filter((k) => !allowed.includes(k as never))
  if (!idle.length) return ''
  return ` ${name} has no ${idle.join(' or ')} to move${allowed.length ? `, it uses ${allowed.join(' and ')}` : ''}.`
}

/** Says so when hardware with one way up was asked to lie down. */
const turnNote = (model: string, orientation: string | undefined) =>
  orientation === 'landscape' && !canTurn(model) ? ` ${deviceInfo(model).name} has only one way up.` : ''

/** What other hardware brought along: how it stands, and where the camera went to keep it in the picture. */
function swapNote(before: Shot, after: Shot, { id }: DeviceInstance): string {
  const tip = (shot: Shot) => shot.devices.find((d) => d.id === id)!.rotation[0]
  const posed = tip(before) === tip(after) ? '' : tip(after) ? ' Laid it on its back.' : ' Stood it up.'
  const paths = leaves(after.camera).map((path) => `camera.${path}`)
  const moved = describeChange(before, after, paths)
  return `${posed}${moved && ` Moved the camera to fit: ${moved}.`}`
}

/** Whether a device is the empty one that a new project starts with, so that nobody minds which it is. */
function unchosen(device: DeviceInstance): boolean {
  const plain = (d: DeviceInstance) => JSON.stringify(DeviceInstance.parse({ ...d, id: 'any' }))
  return !device.screen.assetId && plain(device) === plain(createDevice())
}

/** Says that other hardware took the place of what nobody had chosen. */
function suitedNote(before: DeviceInstance, after: DeviceInstance): string {
  const [was, is] = [before, after].map(({ model }) => deviceInfo(model).name)
  if (was !== is) return ` It took the place of the empty ${was}, because it suits the picture. set_device chooses another.`
  return before.orientation === after.orientation ? '' : ' Turned the device to suit the picture.'
}

const FITS =
  'cover fills the screen, width lets a tall page scroll, contain shows all of it on the background, extend carries its edges on, and on a wide screen inset gives a phone picture a margin and split shows it in two panes.'

/** How media sits on a screen of another shape. `chosen` is hardware somebody has just asked for, so nothing else is proposed. */
function mediaNote(device: DeviceInstance, cover: boolean, asset: Size, fit: string, chosen = false) {
  const screen = screenSize(device, cover)
  if (!asset.width || !asset.height) return ''
  const off = asset.width / asset.height / (screen.width / screen.height)
  if (off > 0.93 && off < 1.08) return ''
  const sizes = `The media is ${asset.width} x ${asset.height} and the screen ${screen.width} x ${screen.height}`
  const better = cover || chosen ? null : suitFor(asset, device)
  const other = better && better.model !== device.model ? ` set_device model "${better.model}" suits it better.` : ''
  if (off < 1 && (fit === 'cover' || fit === 'width'))
    return ` ${sizes}, so it starts at the top. Animate screen.scroll to travel down it.${other}`
  const turned = asset.width / asset.height / (screen.height / screen.width)
  if (canTurn(device.model) && turned > 0.85 && turned < 1.18)
    return ` ${sizes}. set_device orientation "${isTurned(device) ? 'portrait' : 'landscape'}" makes it fit.`
  if (fit === 'cover') return ` ${sizes}, so its sides are cropped.${other || ' Fit "contain" shows all of it.'}`
  if (fit === 'split') return ` ${sizes}, so it fills two panes side by side, the second one further down.${other}`
  if (fit === 'inset') return ` ${sizes}, so it stands in the middle with a margin.${other}`
  if (fit === 'extend') return ` ${sizes}, so its first and last line go on above and below it.${other}`
  return ` ${sizes}.${other}`
}

/** What other hardware, or a turn of it, does to a picture that somebody brought. */
function croppedNote({ shots, assets }: Project, before: DeviceInstance): string {
  const device = shots.flatMap((s) => s.devices).find((d) => d.id === before.id)!
  if (device.model === before.model && device.orientation === before.orientation) return ''
  const asset = assets.find((a) => a.id === device.screen.assetId)
  return asset && !asset.src ? mediaNote(device, false, asset, device.screen.fit, true) : ''
}

export const subjectCommands = [
  defineCommand({
    name: 'set_device',
    title: 'Change device',
    description: 'Change a device that is in the shot: model, finish, portrait or landscape, material look, lid or fold angle. For a second device use add_device.',
    input: z.strictObject({
      shot: shotRef,
      device: deviceRef,
      ...appearance,
      visible: z.boolean().optional().describe('Hide the device without removing it.'),
    }),
    apply(project, { shot: shotName, device: ref, model, finish, ...patch }, { shotId }) {
      const shot = findShot(project, shotName, shotId)
      const before = findDevice(shot, ref)
      const info = model ? findModel(model) : deviceInfo(before.model)
      const { width, height } = project.canvas
      const hardware = { model: info.id, finish: finish === undefined ? undefined : findFinish(info, finish), orientation: patch.orientation }
      const placed = exchangeDevice(shot, before.id, hardware, width / height, (d) => mergePatch(d, patch))
      const next = findDevice(placed, before.id)
      const changes = describeChange(before, next, leaves({ model: 1, finish: 1, ...patch }))
      const changed = changes ? replaceShot(project, placed) : project
      const samples = isAlike(before, next) ? changed : fitSamples(changed, next.id, project)
      const fitted = reseated(samples, project, next.id, !!finish)
      return {
        project: fitted,
        summary: `${info.name}: ${changes || 'already looks like that'}.${swapNote(shot, placed, before)}${freshNote(fitted, project)}${poseNote(info.id, patch.pose)}${turnNote(info.id, patch.orientation)}${croppedNote(fitted, before)}${animatedNote(shot, `devices.${before.id}`, leaves(patch))}${leavingNote(project, shot, placed)}${crossingNote(project, shot, placed)}`,
        ids: { shot: shot.id, device: before.id },
      }
    },
  }),

  defineCommand({
    name: 'add_device',
    title: 'Add device',
    description:
      'Put another device beside those in the shot, on the same ground and at true relative size. The camera moves back to show all of them, unless you give a position. Two look like a pair when each is turned 10 to 20 degrees towards the other, and both stay sharp without focus.',
    input: z.strictObject({
      shot: shotRef,
      ...appearance,
      model: z.string().describe('Model id or loose name such as "macbook pro 14". See list_devices.'),
      ...place,
      scale: z.number().min(0.01).max(20).optional().describe('1 is true to life.'),
      grounded: z.boolean().default(true).describe(`${GROUNDED} false lets it float at its position.`),
    }),
    apply(project, { shot: shotName, model, finish, position, rotation, ...rest }, { shotId }) {
      const shot = findShot(project, shotName, shotId)
      const info = findModel(model)
      const device = withinReach(
        createDevice({
          ...rest,
          model: info.id,
          finish: finish === undefined ? '' : findFinish(info, finish),
          ...(rotation && { rotation }),
        }),
      )
      const { width, height } = project.canvas
      const next = position
        ? { ...shot, devices: [...shot.devices, { ...device, position }] }
        : addBeside(shot, device, width / height, !!rotation)
      const moved = describeChange(shot, next, leaves(next.camera).map((path) => `camera.${path}`))
      const f = framing(next)
      const hint = moved
        ? ` Moved the camera to show all of them: ${moved}.`
        : next.devices.length > 1
          ? ` To frame all ${next.devices.length} devices: set_camera zoom ${f.zoom}, panX ${f.panX}, panY ${f.panY}.`
          : ''
      return {
        project: replaceShot(project, next),
        summary: `Added ${info.name} in ${device.finish} to "${shot.name}" at ${show(next.devices.at(-1)!.position)}.${hint}${poseNote(info.id, rest.pose)}${turnNote(info.id, rest.orientation)}${crossingNote(project, shot, next)}`,
        ids: { shot: shot.id, device: device.id },
      }
    },
  }),

  defineCommand({
    name: 'remove_device',
    title: 'Remove device',
    description: 'Remove a device from a shot, along with its animation.',
    destructive: true,
    input: z.strictObject({ shot: shotRef, device: z.string().describe('Device id, name or number.') }),
    apply(project, { shot: shotName, device: ref }, { shotId }) {
      const shot = findShot(project, shotName, shotId)
      const device = findDevice(shot, ref)
      const next: Shot = {
        ...shot,
        devices: shot.devices.filter((d) => d !== device),
        tracks: Object.fromEntries(Object.entries(shot.tracks).filter(([p]) => !p.startsWith(`devices.${device.id}.`))),
        motion: { ...shot.motion, areas: shot.motion.areas.filter((a) => a.deviceId !== device.id) },
        focus: shot.focus.deviceId === device.id ? { ...shot.focus, deviceId: null, target: 'auto' } : shot.focus,
      }
      const reframed = shot.devices[0] === device && next.devices.length ? ' The camera now frames the next device.' : ''
      return {
        project: replaceShot(project, next),
        summary: `Removed ${deviceInfo(device.model).name} from "${shot.name}".${reframed}`,
        ids: { shot: shot.id },
      }
    },
  }),

  defineCommand({
    name: 'transform_device',
    title: 'Move device',
    description:
      'Move, turn or scale a device in space. For another viewpoint use set_camera: turning the device changes how light falls on it.',
    input: z.strictObject({
      shot: shotRef,
      device: deviceRef,
      ...place,
      scale: z.number().min(0.01).max(20).optional().describe('1 is true to life.'),
      relative: z.boolean().optional().describe('Add to the current values instead of replacing them.'),
      grounded: z.boolean().optional().describe(`${GROUNDED} Without a position it is set right down.`),
    }),
    apply(project, { shot: shotName, device: ref, relative, scale, grounded, ...rest }, { shotId }) {
      const shot = findShot(project, shotName, shotId)
      const device = findDevice(shot, ref)
      const combine = (now: Vec3, v?: Vec3): Vec3 => (v ? (relative ? now.map((n, i) => n + v[i]) : v) as Vec3 : now)
      const next: DeviceInstance = {
        ...device,
        position: combine(device.position, rest.position),
        rotation: combine(device.rotation, rest.rotation),
        scale: scale === undefined ? device.scale : Math.min(20, Math.max(0.01, relative ? device.scale * scale : scale)),
        grounded: grounded ?? device.grounded,
      }
      // A height that was measured from elsewhere would lift the device off the ground.
      if (next.grounded && !device.grounded && !rest.position) next.position = [device.position[0], 0, device.position[2]]
      // Let go of, it stays where it stands.
      if (!next.grounded && device.grounded && !rest.position)
        next.position = standing(shot).find((d) => d.id === device.id)!.position
      const changes = describeChange(device, next, ['position', 'rotation', 'scale', 'grounded'])
      const axes = (field: 'position' | 'rotation') => (rest[field] ? [0, 1, 2].map((i) => `${field}.${i}`) : [])
      const named = [...axes('position'), ...axes('rotation'), ...(scale === undefined ? [] : ['scale'])]
      const animated = animatedNote(shot, `devices.${device.id}`, named)
      const moved = replaceDevice(shot, next)
      return {
        project: changes ? replaceShot(project, moved) : project,
        summary: `${deviceInfo(device.model).name}: ${changes || 'already there'}.${animated}${leavingNote(project, shot, moved)}${crossingNote(project, shot, moved)}`,
        ids: { shot: shot.id, device: device.id },
      }
    },
  }),

  defineCommand({
    name: 'set_media',
    title: 'Set screen media',
    description:
      'Put a screenshot or screen recording on a device. In a new project the empty device is exchanged for one that suits it, and a shot gets the length of its recording. Do this before you frame and light the shot.',
    media: ['image', 'video'],
    input: z.strictObject({
      source: z.string().min(1).describe('File path, https URL, data URL or asset id. PNG, JPEG, WebP, AVIF, GIF, SVG, MP4, MOV or WebM.'),
      shot: shotRef,
      device: deviceRef,
      screen: screenRef,
      fit: ScreenSettings.shape.fit
        .unwrap()
        .optional()
        .describe(`${FITS} Left out, it is what shows the most of this picture.`),
    }),
    apply(project, { source, shot: shotName, device: ref, screen, fit }, { shotId }) {
      const found = findShot(project, shotName, shotId)
      const first = findDevice(found, ref)
      const asset = findAsset(project, source, ['image', 'video'])
      const suit = !screen && unchosen(first) ? suitFor(asset, first) : null
      const { width, height } = project.canvas
      const shot = suit ? exchangeDevice(found, first.id, suit, width / height) : found
      const device = findDevice(shot, first.id)
      const key = screenKey(device, screen)
      const before = project.assets.find((a) => a.id === device[key]?.assetId)
      const shown = fitLength(showMedia(shot, device.id, key, asset, before), asset, before)
      const path = `devices.${device.id}.${key}`
      // Where the busiest part of a wide picture is matters only while it fills the screen.
      const next = fit ? setPath(fit === 'cover' ? shown : setPath(shown, `${path}.offsetX`, 0), `${path}.fit`, fit) : shown
      const settings = findDevice(next, device.id)[key]!
      const gone = Object.keys(shot.tracks).filter((path) => !next.tracks[path])
      const length = shown.duration === shot.duration ? '' : ` The shot now lasts ${show(shown.duration)} s${shown.duration < asset.duration - 0.02 ? ` of the recording's ${show(asset.duration)} s` : ', like the recording'}.`
      const added = replaceShot(project, next)
      const cleared = gone.length ? ` Removed keyframes made for the old media: ${gone.join(', ')}.` : ''
      return {
        project: added,
        summary: `"${asset.name}" is on the ${key === 'screen2' ? 'cover screen' : 'screen'} of ${deviceInfo(device.model).name} in "${shot.name}".${suitedNote(first, device)}${mediaNote(device, key === 'screen2', asset, settings.fit)}${length}${filmNote(project, added)}${settings.sound && asset.kind === 'video' ? ' Its sound is on; set_screen turns it off.' : ''}${cleared}`,
        ids: { shot: shot.id, device: device.id, asset: asset.id },
      }
    },
  }),

  defineCommand({
    name: 'set_screen',
    title: 'Adjust screen',
    description: 'Adjust what a screen shows: fit, crop, zoom and scroll of the media, brightness, glow, start and speed of a recording. set_media puts new media on it.',
    input: z.strictObject({
      shot: shotRef,
      device: deviceRef,
      screen: screenRef,
      ...patchShape(
        ScreenSettings,
        {
          assetId:
            'Asset id to show, or null to clear the screen. A cleared cover screen shows what the main one shows. set_media is easier for new files.',
          fit: FITS,
          crop: 'Part of the source to use, in fractions of it with the origin top-left.',
          zoom: '1 is the natural fit.',
          offsetX: 'Shift in fractions of the screen.',
          offsetY: 'Shift in fractions of the screen.',
          scroll: '0 is the top of a tall page, 1 the bottom. Animate it to scroll.',
          background: 'Colour behind the media, as #rrggbb.',
          brightness: '1 keeps the exact colours of the screenshot.',
          reflection: 'Studio reflections on the glass. 0.3 to 1 feels real, 0 looks pasted on.',
          glow: 'Light the screen throws on its surroundings.',
          videoStart: 'Seconds into the recording to start from.',
          videoSpeed: 'Playback speed.',
          videoLoop: 'Repeat when the shot is longer than the recording.',
          sound: 'Whether the sound of the recording is heard, next to the soundtrack. On by itself when it has some.',
        },
        ['videoLoopStart'],
      ),
    }),
    apply(project, { shot: shotName, device: ref, screen, ...patch }, { shotId }) {
      const shot = findShot(project, shotName, shotId)
      const device = findDevice(shot, ref)
      if (patch.assetId) patch.assetId = findAsset(project, patch.assetId, ['image', 'video']).id
      const key = screenKey(device, screen)
      if (key === 'screen2' && patch.assetId === null) {
        const { screen2, ...rest } = device
        const own = `devices.${device.id}.screen2.`
        const tracks = Object.fromEntries(Object.entries(shot.tracks).filter(([path]) => !path.startsWith(own)))
        return {
          project: screen2 ? replaceShot(project, { ...replaceDevice(shot, rest), tracks }) : project,
          summary: `The cover screen of ${deviceInfo(device.model).name} shows what the main screen shows.`,
          ids: { shot: shot.id, device: device.id },
        }
      }
      const ready = device[key] ? shot : replaceDevice(shot, { ...device, [key]: ScreenSettings.parse({}) })
      const { shot: next, changes, note } = patchShot<ScreenSettings>(ready, `devices.${device.id}.${key}`, patch)
      return {
        project: changes ? replaceShot(project, next) : project,
        summary: `Screen of ${deviceInfo(device.model).name}: ${changes || 'already looks like that'}.${note}`,
        ids: { shot: shot.id, device: device.id },
      }
    },
  }),
]

function screenKey(device: DeviceInstance, screen: 'main' | 'cover' | undefined): 'screen' | 'screen2' {
  if (screen !== 'cover') return 'screen'
  const info = deviceInfo(device.model)
  if (!info.screen2) throw new CommandError(`${info.name} has one screen. Leave out screen, or use a foldable.`)
  return 'screen2'
}
