import { existsSync, readFileSync } from 'node:fs'
import {
  createProject,
  deviceInfo,
  evaluateShot,
  type ProjectInput,
  resolveCamera,
  shotFraming,
  type Vec3,
} from '@packshot/core'
import { side } from '../../engine/sets/studio/paper'
import { DISPLAY, inRack, type Plan, planOf, RACK, SPARE, spareRoll, v3, viewer } from '../../engine/sets/studio/plan'
import { type Camera, type Point, through, type Track } from '../reveal/view'
import { REVEAL } from '../shots/reveal'

/** `scripts/site.mjs` writes down here which moments of the move it has rendered. */
const MADE = new URL('../../../public/site/pull/made.json', import.meta.url)

const neat = (v: number) => Number(v.toPrecision(6))

/** The two ways back from the picture to the studio, or nothing as long as there are no frames of them. */
export function moves(): Record<string, Track> | null {
  const made: Record<string, { times?: number[] }> = existsSync(MADE) ? JSON.parse(readFileSync(MADE, 'utf8')) : {}
  const shapes = Object.entries(REVEAL).flatMap(([shape, project]) => {
    const times = made[shape]?.times
    return times ? [[shape, measure(project, times)] as const] : []
  })
  return shapes.length === Object.keys(REVEAL).length ? Object.fromEntries(shapes) : null
}

/** What the camera sees at a moment of a project, and the few places in the room that the page has to find again. */
function look(input: ProjectInput) {
  const { shots, canvas } = createProject(input)
  const [shot] = shots
  const aspect = canvas.width / canvas.height
  const { anchor, radius } = shotFraming(shot, aspect)
  const rigAt = (t: number) => {
    const { position, target, up, fov, distance } = resolveCamera(evaluateShot(shot, t).camera, anchor, radius, aspect)
    const ahead = target.map((v, i) => (v - position[i]) / distance)
    const right = [0, 1, 2].map((i) => ahead[(i + 1) % 3] * up[(i + 2) % 3] - ahead[(i + 2) % 3] * up[(i + 1) % 3])
    return { position, up, ahead, right, distance, reach: Math.tan(fov / 2) }
  }
  /** Across and down in fractions of the picture, still to be divided by the depth, which is the third row. */
  const cameraAt = (t: number): Camera => {
    const { position, up, ahead, right, reach } = rigAt(t)
    const row = (axis: number[], by: number) => [...axis, -axis.reduce((sum, v, i) => sum + v * position[i], 0)].map((v) => v / by)
    const [across, down, depth] = [row(right, 2 * reach * aspect), row(up, -2 * reach), row(ahead, 1)]
    return [across.map((v, i) => v + depth[i] / 2), down.map((v, i) => v + depth[i] / 2), depth].flat().map(neat)
  }
  const [device] = shot.devices
  const half = deviceInfo(device.model).size[1] / 200
  const floor = [anchor[0], anchor[1] - half, anchor[2]] as Vec3
  return { shot, canvas, aspect, device, half, floor, rigAt, cameraAt, plan: planOf({ across: 1, height: 2 * half }, shot.set.scale) }
}

/** Set space to the world of the shot: the phone stands on the origin of the set. */
const place = (floor: Vec3) => ([x, y, z]: Vec3) => [floor[0] + x, floor[1] + y, floor[2] + z].map(neat) as Vec3

/** The roll from behind its top to where the sheet leaves it, as [height, depth]. A quarter of a turn is one. */
const round = ({ roll }: Plan, from: number, to: number, steps: number) =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const turn = ((from + ((to - from) * i) / steps) * Math.PI) / 2
    return [roll.y + roll.radius * Math.cos(turn), roll.z + roll.radius * Math.sin(turn)]
  })

/** The sheet from the roll to the hem, with as many points as its curves need. */
function downSheet(plan: Plan) {
  // The engine goes the other way and has points for a smooth shade, not only for the outline.
  const points = side(plan).reverse().map(([z, y]) => [y, z])
  const sharp = (i: number) => i === points.length - 1 || Math.abs(points[i][0] - points[i + 1]?.[0]) > 1e-3
  return [...round(plan, -0.5, 1, 6), ...points.filter((_, i) => i > 0 && i % 4 === 0 && sharp(i)), points.at(-1)!]
}

function measure(input: ProjectInput, times: number[]): Track {
  const { shot, canvas, aspect, device, half, floor, rigAt, cameraAt, plan } = look(input)
  const world = place(floor)
  // The first frame, carried back to where the paper hangs. The opening words are set on this plane.
  const { position, ahead, right, up, distance, reach } = rigAt(times[0])
  const depth = distance - plan.paper.back
  const corner = (a: number, b: number) =>
    position.map((v, i) => neat(v + (ahead[i] + right[i] * a * reach * aspect + up[i] * b * reach) * depth)) as Vec3
  // The front of the phone: its corners as they stand, turned like the hardware.
  const [w, , d] = deviceInfo(device.model).size.map((v) => v / 200)
  const turn = (device.rotation[1] * Math.PI) / 180
  const front = ([x, y]: number[]) =>
    world([x * w * Math.cos(turn) + d * Math.sin(turn), half + y * half, d * Math.cos(turn) - x * w * Math.sin(turn)])
  const line = (points: number[][]) => points.map(([h, z]) => world([0, h, z]).slice(1) as Point)
  const { aim } = viewer(plan)
  const [dx, dy, dz] = DISPLAY.at
  const display = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) =>
    world(v3(dx + (x * DISPLAY.size[0]) / 2, dy + (y * DISPLAY.size[1]) / 2, dz).applyMatrix4(aim).toArray()),
  )
  return {
    ratio: neat(aspect),
    duration: shot.duration,
    fps: canvas.fps,
    times,
    cameras: times.map(cameraAt),
    phone: [world([0, 2 * half, 0]), world([0, half, 0]), world([0, 0, 0])],
    words: [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)],
    body: [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(front),
    sheet: { sides: [floor[0] - plan.paper.half, floor[0] + plan.paper.half].map(neat) as Point, line: line(downSheet(plan)) },
    under: line(round(plan, 1, 2, 3)),
    display,
  }
}

/** Where two lines cross, each given by two of its points. */
function meet([[ax, ay], [bx, by]]: readonly [Point, Point], [[cx, cy], [dx, dy]]: readonly [Point, Point]): Point {
  const k = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / ((bx - ax) * (dy - cy) - (by - ay) * (dx - cx))
  return [ax + (bx - ax) * k, ay + (by - ay) * k]
}

/** Outlines of the spare rolls in the last picture, as far as they can be seen, from left to right, in fractions of it. */
export function spareRolls(input: ProjectInput): [x: number, y: number][][] {
  const { shot, floor, cameraAt, rigAt, plan } = look(input)
  const view = through(cameraAt(shot.duration))
  const world = place(floor)
  const { right: aside } = rigAt(shot.duration)
  // The upper edge of the front board of the rack, as `furniture.ts` builds it.
  const board = [-1, 1].map((x) => view(world(inRack(plan, x, 1.2, 1.05).toArray()))) as [Point, Point]
  return SPARE.map((_, i) => {
    const [foot, head] = spareRoll(plan, i)
    const at = (p: { x: number; y: number; z: number }, s: number) =>
      view(world([p.x + aside[0] * s * RACK.radius, p.y, p.z + aside[2] * s * RACK.radius]))
    const [left, right] = [-1, 1].map((s) => [at(head, s), at(foot, s)] as const)
    return [left[0], right[0], meet(right, board), meet(left, board)]
  })
}
