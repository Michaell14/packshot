import {
  type Crop,
  type Fit,
  type Project,
  type Shot,
  cropOf,
  isMotionPath,
  isPlanned,
  keepComposed,
  recompose,
  refitShot,
  sameShape,
  shapeOf,
  withCrop,
} from '@packshot/core'
import { original } from 'immer'
import { createFit } from '@/engine/layers/compose'
import { fontEpoch, loadLayerFont, measureText } from '@/engine/layers/fonts'
import { notify } from '@/lib/notices'
import { composeWith, currentShot, useEditor } from '@/store/store'
import { measure, planned, queue } from './overlays/motion'
import { onFrame } from './viewport/frames'

/** The canvas and its formats. Layers and camera find their place in each by themselves, see `formats.ts` in core. */

export interface Size {
  width: number
  height: number
}

const fitFor = ({ assets }: Project): Fit =>
  createFit({
    measure: measureText,
    imageAspect: (id) => {
      const picture = assets.find((a) => a.id === id)
      return picture?.width && picture.height ? picture.width / picture.height : 1
    },
    detail: (id) => assets.find((a) => a.id === id)?.detail,
  })

composeWith(fitFor)

// Text that was laid out before its font arrived is laid out once more.
let epoch = fontEpoch()
onFrame(() => {
  if (epoch === fontEpoch()) return
  epoch = fontEpoch()
  const { project } = useEditor.getState()
  const aspect = shapeOf(project.canvas)
  const shots = project.shots.map((s) => refitShot(s, aspect, fitFor(project)))
  if (shots.some((s, i) => s !== project.shots[i])) useEditor.setState({ project: { ...project, shots } })
})

/* ----------------------------------------------------------- camera moves */

/** Whether the camera still does what was planned, and nobody moved a key since. */
function isUntouched(shot: Shot, plan: Shot): boolean {
  const paths = [...new Set([...Object.keys(shot.tracks), ...Object.keys(plan.tracks)])].filter(isMotionPath)
  return paths.every((path) => {
    const [a, b] = [shot.tracks[path] ?? [], plan.tracks[path] ?? []]
    const close = (x: number, y: number) => Math.abs(x - y) < 0.01 + 0.01 * Math.abs(y)
    return a.length === b.length && a.every((k, i) => close(k.t, b[i].t) && close(Number(k.v), Number(b[i].v)))
  })
}

interface Replanned {
  shots: Map<Shot, Shot>
  /** Shots whose moves were changed by hand. They keep their keys, which were planned for another format. */
  kept: Shot[]
}

/** Points planned camera moves at their areas again, after the canvas changed from the one of `before`. */
async function replan(before: Project, after: Project): Promise<Replanned> {
  const result: Replanned = { shots: new Map(), kept: [] }
  const aspect = shapeOf(after.canvas)
  if (sameShape(shapeOf(before.canvas), aspect)) return result
  for (const shot of after.shots.filter(isPlanned)) {
    const old = before.shots.find((s) => s.id === shot.id)
    // A shot that has been in this format before came back with its moves.
    const back = old?.compositions.find((c) => sameShape(c.aspect, aspect))
    if (!old || (back && 'focus.point.0' in back.tracks)) continue
    const was = await measure(old, before.canvas)
    if (was && isUntouched(old, planned(old, was))) result.shots.set(shot, await plannedAgain(shot, after))
    else result.kept.push(shot)
  }
  return result
}

/** The other formats keep the moves they have. */
async function plannedAgain(shot: Shot, { canvas }: Project): Promise<Shot> {
  const measured = await measure(shot, canvas)
  return measured ? { ...planned(shot, measured), compositions: [...shot.compositions] } : shot
}

/** Swaps shots for others. One that was edited meanwhile keeps the edit. */
const swap = (shots: Map<Shot, Shot>, merge: string) =>
  useEditor.getState().commit(
    (p) => {
      p.shots.forEach((draft, i) => {
        const next = shots.get(original(draft)!)
        if (next) p.shots[i] = next
      })
    },
    { merge, held: true },
  )

/**
 * Plans the camera moves for the canvas the last undo step chose, as part of
 * that step, whose merge key is `merge`. Answers with the shots it left alone.
 */
export async function planForCanvas(merge: string): Promise<Shot[]> {
  let left: Shot[] = []
  await queue(async () => {
    const { past, project } = useEditor.getState()
    const before = past.at(-1)?.project
    if (!before) return
    const { shots, kept } = await replan(before, project)
    if (shots.size) swap(shots, merge)
    left = kept
  })
  return left
}

/* ----------------------------------------------------------------- canvas */

/** Sizes that were picked by hand, by project. A template leaves those alone, and brings its own otherwise. */
const picked = new Map<string, Size>()

/** The size somebody chose for a project, or null while it has the one it came with. */
export function pickedSize({ id, canvas: { width, height } }: Project): Size | null {
  const size = picked.get(id)
  return size?.width === width && size.height === height ? size : null
}

/**
 * Gives the project another canvas. Everything on it is laid out for the new shape, in one undo step. Changes that name
 * the same `step` are one as well, whatever time passes between them.
 */
export function setCanvas({ width, height }: Size, step?: string) {
  const merge = step ?? 'canvas'
  const before = useEditor.getState().project
  useEditor.getState().commit(
    (p) => {
      p.canvas.width = Math.round(width)
      p.canvas.height = Math.round(height)
    },
    { merge, held: !!step },
  )
  const after = useEditor.getState().project
  picked.set(after.id, { width: after.canvas.width, height: after.canvas.height })
  if (after === before) return
  clearTimeout(pause)
  // While a size is being dragged only the one it ends at counts.
  pause = setTimeout(async () => {
    if (useEditor.getState().project !== after) return
    const kept = await planForCanvas(merge)
    if (kept.length) offerPlan(kept)
  }, 150)
}

let pause: ReturnType<typeof setTimeout>

/** Gives up what was placed by hand in this format and takes the layout over from the one worked in before, or one much closer in shape. */
export function layOutAgain() {
  const before = useEditor.getState().project
  useEditor.getState().commit(() => recompose(before), { merge: 'recompose' })
  const { project } = useEditor.getState()
  const changed = project.shots.filter((s) => isPlanned(s) && !before.shots.includes(s))
  if (changed.length) void queue(() => planAgain(changed.map((s) => s.id), 'recompose'))
}

/**
 * Shows the wide device of the open shot closer in this format, or all of it. The shots nobody has placed anything in go
 * along, because a format is one decision.
 */
export function chooseCrop(as: Crop['as']) {
  const { project, shotId } = useEditor.getState()
  useEditor.getState().commit(() => withCrop(project, as, [shotId]))
  const shot = currentShot(useEditor.getState())
  if (as === 'closer' && cropOf(shot, shapeOf(project.canvas)) === 'whole')
    notify({ id: 'no-room-closer', text: 'There is no room to come closer in this format. Shorter words would make some.', seconds: 8 })
}

async function planAgain(ids: string[], merge: string) {
  const { project } = useEditor.getState()
  const shots = new Map<Shot, Shot>()
  for (const s of project.shots) if (ids.includes(s.id)) shots.set(s, await plannedAgain(s, project))
  swap(shots, merge)
}

function offerPlan(kept: Shot[]) {
  const ids = kept.map((s) => s.id)
  const one = kept.length === 1
  notify({
    id: 'planned-for-another-format',
    text: one
      ? `You changed the camera move in "${kept[0].name}" by hand, so it kept the framing of the old format.`
      : `You changed the camera moves in ${kept.length} shots by hand, so they kept the framing of the old format.`,
    actions: [
      { label: one ? 'Plan it again' : 'Plan them again', onSelect: () => void queue(() => planAgain(ids, 'plan-again')) },
    ],
    seconds: 12,
  })
}

/**
 * A project on another canvas, for an export or on its way into the editor, with wide devices `as` somebody wants them
 * there. The one that is open stays as it is.
 */
export async function inFormat(project: Project, size: Size, as?: Crop['as']): Promise<Project> {
  await Promise.all(project.shots.flatMap((s) => s.layers.map((l) => l.type === 'text' && loadLayerFont(l))))
  const ids = project.shots.map((s) => s.id)
  const chosen = as ? withCrop(project, as, ids, shapeOf(size)) : project
  const after = { ...chosen, canvas: { ...project.canvas, ...size } }
  const laidOut = keepComposed(project, after, fitFor(project))
  const { shots } = await replan(project, laidOut)
  return shots.size ? { ...laidOut, shots: laidOut.shots.map((s) => shots.get(s) ?? s) } : laidOut
}
