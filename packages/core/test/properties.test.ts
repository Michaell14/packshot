import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  type Ease,
  Project,
  Shot,
  cloneShot,
  createShot,
  evaluateShot,
  repairProject,
  sampleKeys,
  splitShot,
  stretchShot,
} from '../src'

/** What has to be true of every project, tried on some that nobody would think of. The same ones in every run. */

type Random = () => number

function random(seed: number): Random {
  let a = Math.imul(seed + 1, 2654435761)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
const pick = <T>(r: Random, list: readonly T[]) => list[Math.floor(r() * list.length)]
const hex = (r: Random) => `#${Math.floor(r() * 0xffffff).toString(16).padStart(6, '0')}`
const round = (v: number, by = 1e4) => Math.round(v * by) / by

type Checks = { checks?: { _zod: { def: { check: string; minimum?: number } } }[] }
/** The fewest things a list has to hold. */
const fewest = (list: z.ZodArray) =>
  (list.def as Checks).checks?.find((c) => c._zod.def.check === 'min_length')?._zod.def.minimum ?? 0

/** Any value that a schema allows. Fields with a default are left out now and then. */
function any(node: unknown, r: Random): unknown {
  if (node instanceof z.ZodDefault || node instanceof z.ZodPrefault || node instanceof z.ZodOptional)
    return r() < 0.3 ? undefined : any(node.unwrap(), r)
  if (node instanceof z.ZodNullable) return r() < 0.3 ? null : any(node.unwrap(), r)
  if (node instanceof z.ZodPipe) return any(node.out, r)
  if (node instanceof z.ZodObject)
    return Object.fromEntries(Object.entries(node.shape).map(([key, value]) => [key, any(value, r)]))
  if (node instanceof z.ZodArray)
    return Array.from({ length: fewest(node) + Math.floor(r() * 3) }, () => any(node.element, r))
  if (node instanceof z.ZodTuple) return node.def.items.map((item) => any(item, r) ?? 0)
  if (node instanceof z.ZodRecord) return {}
  if (node instanceof z.ZodUnion) return any(pick(r, node.options), r)
  if (node instanceof z.ZodEnum) return pick(r, node.options)
  if (node instanceof z.ZodLiteral) return node.value
  if (node instanceof z.ZodBoolean) return r() < 0.5
  if (node instanceof z.ZodNumber) {
    const [least, most] = [node.minValue ?? -3, node.maxValue ?? 3].map((v, i) => (Math.abs(v) >= 1e6 ? [-3, 3][i] : v))
    const value = round(least + r() * (most - least))
    return node.safeParse(value).success ? value : Math.max(1, Math.round(value))
  }
  // Words are told from names and colours by what is let in.
  const digits = Array.from({ length: 96 }, () => Math.floor(r() * 10)).join('')
  return ['', 'x1', hex(r), digits].find((v) => (node as z.ZodType).safeParse(v).success)
}

function anyProject(seed: number): Project {
  const r = random(seed)
  const raw = any(Project, r) as Project
  const shots = Array.from({ length: 1 + Math.floor(r() * 3) }, () => {
    const shot = Shot.parse({ ...(any(Shot, r) as object), tracks: {}, duration: 1 + Math.floor(r() * 6) })
    const tracks = { 'camera.yaw': keys(r, shot.duration), 'camera.zoom': keys(r, shot.duration, 1, 2) }
    // Nothing is fitted without another shape that it came from.
    return { ...shot, tracks, fitted: shot.fitted && shot.compositions.length > 0 }
  })
  return Project.parse({ ...raw, shots })
}

const EASES: Ease[] = ['linear', 'smooth', 'in', 'out', 'hold', 'expo', 'back', 'spring', 'flow', [0.7, -0.4, 0.2, 1.3], [1, 0, 0, 1]]

const keys = (r: Random, duration: number, least = -40, most = 40) =>
  [0, duration / 3, duration / 2, duration].map((t) => {
    return { t: round(t), v: round(least + r() * (most - least)), ease: pick(r, EASES) }
  })

const file = (project: unknown) => JSON.parse(JSON.stringify(project))

/** Every field of a value, as the way to it. Long lists of keys are all alike, so the first of each will do. */
const fields = (value: unknown, path: string[] = []): string[][] =>
  value && typeof value === 'object'
    ? Object.entries(value)
        .filter(([key]) => !(Number(key) > 0))
        .flatMap(([key, v]) => [[...path, key], ...fields(v, [...path, key])])
    : []

const SEEDS = Array.from({ length: 60 }, (_, i) => i)

describe('any project', () => {
  it('comes back from a file as it was', () => {
    for (const seed of SEEDS) {
      const project = anyProject(seed)
      expect(repairProject(file(project)), `project ${seed}`).toEqual({ project, lost: [], mended: false })
    }
  })

  it('opens without any one of its fields, and with nonsense in it', () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const whole = file(anyProject(seed))
      for (const path of fields(whole)) {
        // Without a shot it is no project.
        if (path[0] === 'shots' && path.length < 3) continue
        for (const nonsense of [undefined, null, 'junk', true, []]) {
          const broken = structuredClone(whole)
          const parent = path.slice(0, -1).reduce((v, key) => v[key], broken)
          parent[path.at(-1)!] = nonsense
          const read = repairProject(file(broken))
          const said = `project ${seed}, ${path.join('.')} = ${JSON.stringify(nonsense)}`
          expect(read, said).not.toBeNull()
          // What was mended has nothing left to mend.
          expect(repairProject(file(read!.project)), said).toEqual({ project: read!.project, lost: [], mended: false })
        }
      }
    }
    // Thousands of projects are read here, which takes a while on a busy machine.
  }, 60_000)

  it('has shots that can be copied, and stretched there and back', () => {
    for (const seed of SEEDS)
      for (const shot of anyProject(seed).shots) {
        const before = shot.tracks['camera.yaw']
        expect(cloneShot(shot).tracks['camera.yaw']).toEqual(before)
        const back = stretchShot(stretchShot(shot, shot.duration * 1.7), shot.duration)
        expect(back.duration).toBeCloseTo(shot.duration)
        for (const [i, { t }] of back.tracks['camera.yaw'].entries()) expect(t).toBeCloseTo(before[i].t)
      }
  })
})

it('a shot that is cut in two moves the way it did in one piece', () => {
  for (const seed of SEEDS) {
    const r = random(seed)
    const shot = createShot({ duration: 4, tracks: { 'camera.yaw': keys(r, 4) } })
    const at = 0.2 + r() * 3.6
    const [first, second] = splitShot(shot, at)
    const yaw = shot.tracks['camera.yaw'].map((k) => Number(k.v))
    const span = Math.max(...yaw) - Math.min(...yaw)
    for (let t = 0; t < 4; t += 0.05) {
      const whole = Number(sampleKeys(shot.tracks['camera.yaw'], t))
      const cut = t < at ? evaluateShot(first, t) : evaluateShot(second, t - at)
      expect(Math.abs(cut.camera.yaw - whole) / span, `shot ${seed}, cut at ${at}, ${t} s`).toBeLessThan(0.01)
    }
  }
})
