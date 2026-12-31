import * as THREE from 'three'
import type { Block } from './light'
import { PAINT, type Paint, Parts } from './parts'
import { DISPLAY, inRack, type Lamp, type Plan, RACK, SPARE, spareLength, spareRoll, v3, viewer } from './plan'
import { softbox, yokeDepth } from './softbox'
import { centuryStand, gripHead, lightStand, sandbag } from './stands'

const { black, steel, satin, rubber, cloth, birch, card } = PAINT
const FLOOR: Paint = { color: '#666a72', rough: 0.15, grain: 'concrete' }
const WALL: Paint = { color: '#4f5b72', rough: 0.8, grain: 'wall' }
const TAPE: Paint = { color: '#d9d4c8', rough: 0.7 }

/** Half size of the overhead softbox and how deep it is. */
export const OVERHEAD = { half: [4.4, 3.3] as const, depth: 1.7 }

const euler = (x = 0, y = 0, z = 0) => new THREE.Euler(x, y, z)

function room(parts: Parts, { floor, walls: { back, side, front, height } }: Plan) {
  const wall = (w: number, turn: number, x: number, z: number) =>
    parts.add(new THREE.PlaneGeometry(w, height, 12, 8).rotateY(turn).translate(x, floor + height / 2, z), WALL)
  const depth = front - back
  parts.add(
    new THREE.PlaneGeometry(side * 2, depth, 24, 24).rotateX(-Math.PI / 2).translate(0, floor, back + depth / 2),
    FLOOR,
  )
  wall(side * 2, 0, 0, back)
  wall(depth, Math.PI / 2, -side, back + depth / 2)
  wall(depth, -Math.PI / 2, side, back + depth / 2)
  // A skirting board gives the wall a foot.
  parts.box(v3(0, floor + 0.7, back + 0.1), [side * 2, 1.4, 0.2], { ...WALL, color: '#333a48', rough: 0.4 })
}

function table(parts: Parts, { floor, table: { half, back, front, thick } }: Plan) {
  parts.box(v3(0, -thick / 2 - 0.02, (back + front) / 2), [half * 2, thick, front - back], birch, undefined, 0.05)
  const beam = -thick - 0.02
  const [near, far] = [front - 1.1, back + 1.1]
  // Wood this thin sags where nothing holds it up for more than one and a half metres.
  const spans = Math.ceil((2 * half - 3) / 15)
  for (let i = 0; i <= spans; i++) {
    const x = ((i / spans) * 2 - 1) * (half - 1.5)
    parts.box(v3(x, beam - 0.4, (near + far) / 2), [0.5, 0.8, near - far + 1.6], birch, undefined, 0.05)
    for (const z of [near, far]) {
      for (const lean of [-1, 1]) {
        const foot = v3(x + lean * 1.35, floor, z)
        const head = v3(x + lean * 0.3, beam - 0.12, z)
        const d = head.clone().sub(foot)
        parts.box(
          foot.clone().add(head).multiplyScalar(0.5),
          [0.42, d.length(), 0.62],
          birch,
          euler(0, 0, -Math.atan2(d.x, d.y)),
          0.04,
        )
      }
      parts.box(v3(x, floor + 2.3, z), [1.9, 0.5, 0.24], birch, undefined, 0.04)
    }
    parts.box(v3(x, floor + 2.3, (near + far) / 2), [0.24, 0.5, near - far], birch, undefined, 0.04)
  }
}

/** Two clips pull the hem straight. */
function clips(parts: Parts, { paper, table }: Plan) {
  for (const s of [-1, 1]) {
    const at = v3(s * (paper.half - 0.6), paper.hem + 0.1, table.front + 1.1)
    parts.box(at, [0.8, 0.44, 0.3], black, euler(-0.12), 0.08)
    for (const face of [-1, 1])
      parts.tube(
        [-0.2, -0.24, 0, 0.24, 0.2].map((x, i) => at.clone().add(v3(x, [0.1, -0.5, -0.78, -0.5, 0.1][i], face * 0.12))),
        0.035,
        steel,
        24,
        8,
      )
  }
}

function rollHolder(parts: Parts, { paper, roll }: Plan) {
  const side = v3(1, 0, 0)
  const end = paper.half + 1.35
  parts.bar(v3(-end - 0.5, roll.y, roll.z), v3(end + 0.5, roll.y, roll.z), 0.13, steel)
  for (const s of [-1, 1]) {
    const along = side.clone().multiplyScalar(s)
    const face = v3(s * paper.half, roll.y, roll.z)
    // The end of the roll, the card core in it and the hole down the middle.
    const disc = new THREE.RingGeometry(0.27, roll.radius, 40, 4).rotateY(s * Math.PI * 0.5)
    disc.translate(face.x, face.y, face.z)
    parts.add(disc, { color: '#efe7d2', rough: 0.9, grain: 'roll' })
    parts.lathe(
      face.clone().addScaledVector(along, -0.05),
      along,
      [[0.17, 0.3], [0.2, 0.42], [0.27, 0.42], [0.29, 0.4], [0.29, 0]],
      card,
      32,
    )
  }
}

/** One of the two stands that the bar rests on: -1 to the left of the sheet, 1 to its right. */
function holder(parts: Parts, { paper, roll, floor }: Plan, s: number) {
  const x = s * (paper.half + 1.35)
  lightStand(parts, x, roll.z, floor, roll.y + 0.5, s * 0.5)
  // Clamp between the bar and the stand.
  parts.box(v3(x, roll.y, roll.z), [0.62, 0.62, 0.5], black, undefined, 0.08)
  parts.bar(v3(x, roll.y, roll.z), v3(x, roll.y, roll.z + 0.75), 0.07, satin)
  parts.box(v3(x, roll.y, roll.z + 0.78), [0.12, 0.9, 0.12], satin, euler(0, 0, 0.5), 0.03)
  sandbag(parts, v3(x + s * 1.6, floor + 1.95, roll.z + 1.1), s * 1.1)
}

/** The softbox above the table, on a boom that reaches over from behind the sheet. */
function overhead(parts: Parts, plan: Plan, lamp: Lamp) {
  const { size, floor, roll } = plan
  const box = new Parts()
  softbox(box, OVERHEAD.half, OVERHEAD.depth)
  const g = box.build()
  const [u, v] = [lamp.u.clone().normalize(), lamp.v.clone().normalize()]
  const n = u.clone().cross(v)
  parts.addPainted(g, new THREE.Matrix4().makeBasis(u, v, n).scale(v3(size, size, size)).setPosition(lamp.at))
  const hold = lamp.at.clone().addScaledVector(n, -yokeDepth(OVERHEAD.depth) * size)
  const foot = v3(3.2 * size, 0, roll.z + 0.52 - 5.6 * size)
  const top = foot.clone().setY(hold.y - 0.9)
  lightStand(parts, foot.x, foot.z, floor, top.y, 0.9)
  const boom = hold.clone().sub(top)
  const tail = top.clone().addScaledVector(boom, -0.32)
  parts.bar(tail, hold, 0.13, steel)
  parts.bar(top.clone().addScaledVector(boom, 0.45), top.clone().addScaledVector(boom, 0.49), 0.19, black)
  gripHead(parts, top, v3(boom.z, 0, -boom.x).normalize())
  parts.lathe(
    tail.clone().add(v3(0, -0.2, 0)),
    v3(0, -1, 0),
    [[0, 0], [0.1, 0], [0.1, 0.7], [0.62, 0.8], [0.7, 0.9], [0.7, 2.1], [0.62, 2.2], [0, 2.2]],
    black,
    32,
  )
}

/** A black board that keeps light off something. */
interface Flag {
  at: THREE.Vector3
  half: readonly [number, number]
  /** 0 faces the camera. */
  turn: number
  /** Where its stand is. */
  post: THREE.Vector3
}

function flag(parts: Parts, { at, half: [w, h], turn, post }: Flag, floor: number) {
  const rot = euler(0, turn, 0)
  const local = (x: number, y: number) => v3(x, y, 0).applyEuler(rot).add(at)
  parts.add(
    new THREE.PlaneGeometry(w * 2, h * 2, 4, 4),
    cloth,
    new THREE.Matrix4().makeRotationFromEuler(rot).setPosition(at),
  )
  const corners = [local(-w, -h), local(w, -h), local(w, h), local(-w, h)]
  corners.forEach((c, i) => {
    // The cloth is sewn around the frame.
    parts.bar(c, corners[(i + 1) % 4], 0.07, cloth, 0.07, 10)
    parts.lathe(c.clone().add(v3(0, -0.07, 0)), v3(0, 1, 0), [[0, 0], [0.07, 0], [0.07, 0.14], [0, 0.14]], cloth, 10)
  })
  const grip = v3(post.x, at.y + h * 0.55, post.z)
  const near = local(Math.sign(post.x - at.x) * Math.sign(Math.cos(turn)) * w, h * 0.55)
  const arm = near.clone().sub(grip)
  centuryStand(parts, post.x, post.z, floor, grip.y + 0.9, 0.3 + turn)
  gripHead(parts, grip, v3(arm.z, 0, -arm.x).normalize())
  parts.bar(grip.clone().addScaledVector(arm, -0.35), near, 0.08, steel)
}

/** The camera on its tripod, looking at the devices. */
function camera(parts: Parts, plan: Plan) {
  const { floor } = plan
  const { at, grow, aim } = viewer(plan)
  const lit = (p: Paint): Paint => ({ ...p, grain: 'camera' })
  const [black, rubber] = [lit(PAINT.black), lit(PAINT.rubber)]
  const put = (draw: (p: Parts) => void) => {
    const p = new Parts()
    draw(p)
    parts.addPainted(p.build(), aim)
  }
  put((p) => {
    p.box(v3(0, 0, 0), [1.42, 0.92, 0.62], black, undefined, 0.09)
    p.box(v3(0.56, 0, -0.32), [0.34, 0.86, 0.34], rubber, undefined, 0.1)
    p.box(v3(-0.05, 0.56, 0.02), [0.62, 0.34, 0.66], black, undefined, 0.1)
    p.box(v3(-0.05, 0.56, 0.4), [0.42, 0.26, 0.16], rubber, undefined, 0.06)
    p.lathe(v3(0.5, 0.46, 0), v3(0, 1, 0), [[0.17, 0], [0.17, 0.12], [0.14, 0.15], [0, 0.15]], lit(satin), 24)
    p.lathe(v3(-0.52, 0.46, 0), v3(0, 1, 0), [[0.15, 0], [0.15, 0.1], [0.12, 0.13], [0, 0.13]], lit(satin), 24)
    p.box(v3(-0.12, -0.04, 0.33), [0.98, 0.66, 0.05], rubber, undefined, 0.02)
    p.add(new THREE.PlaneGeometry(...DISPLAY.size).translate(...DISPLAY.at), { ...black, grain: 'screen' })
    // Barrel, focus rings and hood, all along the optical axis.
    p.lathe(
      v3(-0.05, 0, -0.3),
      v3(0, 0, -1),
      [
        [0.44, 0], [0.44, 0.24], [0.4, 0.27], [0.4, 0.5], [0.45, 0.53], [0.45, 0.95], [0.41, 0.98], [0.41, 1.3],
        [0.47, 1.36], [0.52, 1.95], [0.49, 1.95], [0.42, 1.4], [0, 1.36],
      ],
      black,
      44,
    )
  })
  const { x, z } = at
  const plate = at.y - 0.5 * grow
  parts.box(v3(x, plate - 0.06, z), [0.7, 0.12, 0.7], satin, undefined, 0.03)
  parts.lathe(
    v3(x, plate - 0.95, z),
    v3(0, 1, 0),
    [[0.34, 0], [0.4, 0.05], [0.4, 0.42], [0.3, 0.5], [0.34, 0.62], [0.26, 0.8], [0.2, 0.84]],
    black,
    32,
  )
  parts.bar(v3(x + 0.35, plate - 0.7, z + 0.1), v3(x + 1.25, plate - 1.0, z + 0.9), 0.06, satin, 0.05)
  parts.bar(v3(x + 1.0, plate - 0.91, z + 0.68), v3(x + 1.6, plate - 1.12, z + 1.21), 0.11, rubber)
  const crown = plate - 0.95
  parts.lathe(v3(x, crown - 0.5, z), v3(0, 1, 0), [[0.24, 0], [0.55, 0.12], [0.55, 0.38], [0.4, 0.5]], black, 30)
  parts.bar(v3(x, crown - 2.2, z), v3(x, crown - 0.4, z), 0.15, satin)
  for (let i = 0; i < 3; i++) {
    const a = 0.75 + (i * Math.PI * 2) / 3
    const top = v3(x + Math.sin(a) * 0.42, crown - 0.25, z + Math.cos(a) * 0.42)
    const foot = v3(x + Math.sin(a) * 3.02, floor, z + Math.cos(a) * 3.02)
    const along = (k: number) => top.clone().lerp(foot, k)
    parts.bar(along(0), along(0.42), 0.15, black)
    parts.bar(along(0.42), along(0.74), 0.12, black)
    parts.bar(along(0.74), along(1), 0.09, satin)
    for (const k of [0.42, 0.74]) parts.bar(along(k - 0.018), along(k + 0.018), 0.2, rubber)
  }
}

/** Spare rolls of paper, as wide as the one in use, upright in a wooden rack. */
function rack(parts: Parts, plan: Plan): Block {
  const tall = spareLength(plan)
  const turn = euler(0, RACK.turn)
  const at = (dx: number, dy: number, dz: number) => inRack(plan, dx, dy, dz)
  const wide = SPARE.length * RACK.pitch + 0.5
  const board = (dy: number, dz: number, h: number, d: number) =>
    parts.box(at(0, dy, dz), [wide, h, d], birch, turn, 0.04)
  board(0.16, 0, 0.32, 2)
  board(0.75, 0.95, 0.9, 0.2)
  board(0.75, -0.95, 0.9, 0.2)
  board(tall * 0.62, -0.95, 0.5, 0.2)
  for (const s of [-1, 1]) {
    parts.box(at((s * wide) / 2, tall * 0.33, -0.95), [0.24, tall * 0.66, 0.24], birch, turn, 0.04)
    parts.box(at((s * wide) / 2, 0.6, 0), [0.24, 1.2, 2.1], birch, turn, 0.04)
  }
  SPARE.forEach((color, i) => {
    const [foot, head] = spareRoll(plan, i)
    const lean = head.clone().sub(foot).normalize()
    parts.bar(foot, head, RACK.radius, { color, rough: 0.85 }, RACK.radius, 40)
    parts.lathe(
      head.clone().addScaledVector(lean, -0.02),
      lean,
      [[0.2, 0], [0.22, 0.2], [0.27, 0.22], [0.29, 0.2], [0.29, 0.02], [0.56, 0.02], [0.56, 0]],
      card,
      28,
    )
  })
  return { at: at(0, tall / 2, 0), half: v3(wide / 2 - 0.6, tall / 2, 0.08), turn: RACK.turn }
}

function clutter(parts: Parts, { floor, apart }: Plan) {
  // Apple boxes, a roll of tape on top.
  const [bx, bz] = [9 * apart, 4.6 * apart]
  parts.box(v3(bx, floor + 1, bz), [5, 2, 3], birch, euler(0, 0.42), 0.06)
  parts.box(v3(bx + 0.15, floor + 2.5, bz - 0.05), [5, 1, 3], birch, euler(0, 0.3), 0.06)
  parts.lathe(
    v3(bx - 0.9, floor + 3, bz + 0.1),
    v3(0, 1, 0),
    [[0.38, 0], [0.62, 0], [0.62, 0.45], [0.38, 0.45], [0.38, 0]],
    TAPE,
    36,
  )
}

const cable = (parts: Parts, floor: number, points: [number, number][]) =>
  parts.tube(points.map(([x, z]) => v3(x, floor + 0.08, z)), 0.08, rubber, points.length * 14, 7)

export interface Room {
  /** The room itself, the table and all that holds the sheet. */
  fixed: THREE.BufferGeometry
  /** The softbox above the table. */
  overhead: THREE.BufferGeometry
  /** Whatever else stands around, each on its own feet. */
  loose: THREE.BufferGeometry[]
  /** Boxes that all of it casts shadows with. */
  blocks: Block[]
}

/** Everything but the two lamps that follow the light. */
export function furnish(plan: Plan, lamp: Lamp): Room {
  const parts = new Parts()
  const apiece = (draw: (parts: Parts) => void) => {
    const own = new Parts()
    draw(own)
    return own.build()
  }
  const { size, apart, floor, paper, roll } = plan
  room(parts, plan)
  table(parts, plan)
  clips(parts, plan)
  rollHolder(parts, plan)

  let spare!: Block
  const rolls = apiece((p) => (spare = rack(p, plan)))
  const { at: view, grow } = viewer(plan)
  // The board keeps its size and its distance from the lamp behind it.
  const [fx, fz] = [12.4 * apart, 0.6 * apart]
  const small: Flag = {
    at: v3(fx, -0.7 * size, fz),
    half: [1.15, 1.6],
    turn: -0.9,
    post: v3(fx + 2 * size, 0, fz + 1.2 * size),
  }
  const board = apiece((p) => {
    flag(p, small, floor)
    sandbag(p, v3(small.post.x - 1.2, floor + 1.5, small.post.z + 1.2), 0.8)
  })

  // They run around the table and end in the wall.
  const out = Math.max(1, apart)
  const lead = (points: [number, number][], end: number) => {
    const run = points.map(([x, z]): [number, number] => [x * out, z * out])
    cable(parts, floor, [...run, [end * out, plan.walls.back + 0.4]])
  }
  lead([[-10, 1], [-14, 4], [-17, 2], [-15, -6], [-20, -14]], -19)
  lead([[13, -4], [16, 1], [21, 2], [18, -8], [23, -15]], 21)
  lead([[-10.5, -10.5], [-7, -13], [-2, -12], [2, -17]], 6)

  const { half, back, front, thick } = plan.table
  const hanging = (roll.y - paper.bend) / 2
  const flap = -paper.hem / 2
  const blocks: Block[] = [
    { at: v3(0, -thick / 2 - 0.02, (back + front) / 2), half: v3(half, thick / 2, (front - back) / 2), turn: 0 },
    // Behind the waves of the sheet, not in them, or the sheet would throw a shadow on itself.
    { at: v3(0, paper.bend + hanging + 0.4, paper.back - 0.3), half: v3(paper.half, hanging, 0.03), turn: 0 },
    { at: v3(0, -flap - 0.3, front + 0.45), half: v3(paper.half, flap - 0.2, 0.02), turn: 0 },
    { at: view, half: v3(0.62, 0.38, 0.25).multiplyScalar(grow), turn: Math.atan2(-view.x, -view.z) },
    { at: small.at, half: v3(small.half[0], small.half[1], 0.02), turn: small.turn },
    { at: v3(9 * apart, floor + 1.45, 4.6 * apart), half: v3(2.4, 1.4, 1.4), turn: 0.38 },
  ]
  return {
    fixed: parts.build(),
    overhead: apiece((p) => overhead(p, plan, lamp)),
    loose: [
      rolls,
      board,
      apiece((p) => camera(p, plan)),
      apiece((p) => clutter(p, plan)),
      ...[-1, 1].map((s) => apiece((p) => holder(p, plan, s))),
    ],
    blocks: [...blocks, spare].map(shrink),
  }
}

/** Keeps a surface from standing in its own shadow. */
const shrink = (b: Block): Block => ({ ...b, half: b.half.clone().subScalar(0.02).max(v3(0.005, 0.005, 0.005)) })
