import { type Asset, type DeviceInstance, type Project, changeSong, suitFor } from '@packshot/core'
import { ACCEPT, ADD_MEDIA, chooseFiles, importAddress, importFiles } from '@/lib/media'
import { notify, report, whileBusy } from '@/lib/notices'
import { openProjectBlob } from '@/editor/project-actions'
import { carry } from '@/store/step'
import { assetById, useEditor } from '@/store/store'
import { type ScreenSlotName, addAsset, addLayer, isPicked, showOnScreen } from '../subject/edit'
import { placeFonts } from '../subject/fonts'
import { inspect } from './inspect'
import { type Item, type Landing, land, landTogether, shownSize } from './landing'
import { say, tell, tellWhere } from './tell'

/** Where files go. Taken the moment they arrive, because by the time they are read the person may be elsewhere. */
export interface Target {
  projectId: string
  shotId: string
  /** The device files were dropped on, or were chosen for. */
  deviceId?: string
  slot?: ScreenSlotName
  /** Every file makes a new shot, right after this one or at the end, and the shots there are stay as they are. */
  fresh?: 'next' | 'last'
}

export function here(deviceId?: string, slot?: ScreenSlotName): Target {
  const { project, shotId } = useEditor.getState()
  const shot = project.shots.find((s) => s.devices.some((d) => d.id === deviceId))
  return { projectId: project.id, shotId: shot?.id ?? shotId, deviceId, slot }
}

/* ---------------------------------------------------------------- devices */

/** Devices nobody chose, with every model that came with media. They go on following it, also after an undo. */
const following = new Set<string>()
const pair = ({ id, model }: DeviceInstance) => `${id} ${model}`

/** Whether nothing of the person's is on a device: it is empty, or shows what the studio came with. */
function bare(device: DeviceInstance): boolean {
  const asset = assetById(useEditor.getState(), device.screen.assetId)
  return !asset || !!asset.src
}

/** Whether a device shows a picture of the person's own, which several files at once leave alone. */
export const holdsOwn = (device: DeviceInstance) => !bare(device)

/** Whether a device may be exchanged for one that suits what lands on it, because nobody chose it. */
export const free = (device: DeviceInstance) =>
  !isPicked(device) && (bare(device) || following.has(pair(device)))

/**
 * The device a single file is for: one it suits that waits for a picture, then
 * one it suits, the selected one first. A phone screenshot goes to the phone,
 * although the laptop beside it is selected.
 */
function leadFor(target: Target, { asset, findings }: Item): string | undefined {
  const { project, selection } = useEditor.getState()
  const devices = project.shots.find((s) => s.id === target.shotId)?.devices ?? []
  if (devices.some((d) => d.id === target.deviceId)) return target.deviceId
  const shown = devices.filter((d) => d.visible)
  const suited = shown.filter((d) => !suitFor(shownSize(asset, findings?.crop), d))
  const chosen = devices.find((d) => d.id === selection.deviceId)
  const inHand = chosen && suited.includes(chosen) ? chosen : suited[0]
  return (suited.find(bare) ?? inHand ?? shown.find(bare) ?? chosen ?? devices[0])?.id
}

/* ---------------------------------------------------------------- placing */

const CALM = matchMedia('(prefers-reduced-motion: reduce)')

function setSoundtrack(audio: Asset) {
  const { commit, mode, setMode } = useEditor.getState()
  commit(
    (p) => {
      addAsset(p, audio)
      p.soundtrack = changeSong(p.soundtrack, audio.id)
    },
    { merge: ADD_MEDIA },
  )
  notify({
    id: 'soundtrack',
    text: `${audio.name} is now the soundtrack.`,
    actions: mode === 'image' ? [{ label: 'Show timeline', onSelect: () => setMode('video') }] : [],
  })
}

/** Puts pictures and recordings on screens. One goes to the device in hand, several make a shot each. */
async function showVisuals(visual: Asset[], target: Target) {
  const looks = Promise.all(visual.map(inspect))
  const findings = await whileBusy(visual.length > 1 ? 'Looking at the pictures' : 'Looking at the picture', looks)
  const editor = useEditor.getState()
  if (editor.project.id !== target.projectId) return offerHere(visual)
  const items = visual.map((asset, i): Item => ({ asset, findings: findings[i] }))
  const [only] = items.length === 1 ? items : []
  const shotId = editor.project.shots.some((s) => s.id === target.shotId) ? target.shotId : editor.shotId
  const { width, height } = editor.project.canvas
  const aspect = width / height
  const { fresh } = target
  const rules = { aspect, free, taken: holdsOwn, fresh }
  const lead = only && !fresh ? leadFor({ ...target, shotId }, only) : target.deviceId

  const device = editor.project.shots.find((s) => s.id === shotId)?.devices.find((d) => d.id === lead)
  // A logo belongs over a picture that is already there, unless it was dropped on the screen itself.
  if (only?.findings?.kind === 'logo' && !target.deviceId && !fresh && device && holdsOwn(device)) {
    const layerId = addLayer('image', only.asset, {}, shotId)
    if (editor.shotId !== shotId) return tellWhere(shotId)
    const { name } = only.asset
    const onScreen = () => {
      const without = (p: Project) => {
        for (const s of p.shots) s.layers = s.layers.filter((l) => l.id !== layerId)
      }
      useEditor.getState().commit(without, { merge: ADD_MEDIA })
      void showVisuals(visual, { ...target, shotId, deviceId: device.id })
    }
    say(`${name} is over the picture now.`, [{ label: 'Put it on the screen', onSelect: onScreen }])
    return
  }

  const landing = land(editor.project, shotId, items, rules, lead)
  apply(landing)
  const { project: landed, shotId: seen, selectShot } = useEditor.getState()
  if (!fresh && seen !== shotId) return tellWhere(landing.shots[0])
  const inNew = landing.added.includes(landing.shots[0])
  if (inNew) selectShot(landing.shots[0])
  // The device in hand is not in a shot that has just been made.
  reveal(landing, items, inNew ? undefined : lead)
  if (fresh) return
  const without = () => undone(editor.project, landed, useEditor.getState().project)
  const plain = () => land(without(), shotId, items, { ...rules, free: () => false }, lead)
  const anew = () => void showVisuals(visual, { projectId: target.projectId, shotId, fresh: 'next' })
  const join = () => landTogether(without(), shotId, items, rules)
  const together = () => {
    const both = join()
    if (!both) return notify({ id: 'placed', text: 'This shot has changed, so the two no longer go together.' })
    apply(both)
    selectShot(both.shots[0])
    reveal(both, items, both.follow.at(-1)?.id)
  }
  tell({ landing, before: editor.project, items, without, plain, anew, together: join() ? together : undefined }, lead)
}

/**
 * The project as if what `landed` had never come, for the ways back and on. They are pressed some time later, and
 * nothing done meanwhile may be lost with them. Only how the new pictures were framed says nothing about the old ones.
 */
function undone(before: Project, landed: Project, now: Project): Project {
  const screens = ({ shots }: Project) => new Map(shots.flatMap((s) => s.devices).map((d) => [d.id, d.screen]))
  const [was, got] = [screens(before), screens(landed)]
  const next = carry(before, landed, now)
  const reframed = ({ id, screen }: DeviceInstance) => {
    const old = was.get(id)
    return !!old && old !== screen && old.assetId !== got.get(id)?.assetId
  }
  const old = (d: DeviceInstance) => (reframed(d) ? { ...d, screen: was.get(d.id)! } : d)
  return { ...next, shots: next.shots.map((s) => (s.devices.some(reframed) ? { ...s, devices: s.devices.map(old) } : s)) }
}

/** Puts what was decided into the project. */
function apply({ project, follow }: Landing) {
  for (const device of follow) following.add(pair(device))
  useEditor.getState().commit(
    (p) => {
      p.name = project.name
      p.assets = project.assets
      p.shots = project.shots
    },
    { merge: ADD_MEDIA },
  )
}

/** Shows what has landed: the device in hand, and a recording from its beginning, wherever the playhead was. */
function reveal({ shots }: Landing, items: Item[], deviceId?: string) {
  const { select, selectShot, setMode, setPlaying } = useEditor.getState()
  if (deviceId) select({ deviceId })
  if (!items.some(({ asset }) => asset.kind === 'video')) return
  setMode('video')
  if (shots.length > 1) return
  selectShot(shots[0])
  if (!CALM.matches) setPlaying(true)
}

/** Opened another project while the files were being read: nothing may land there unasked. */
function offerHere(assets: Asset[]) {
  const what = assets.length === 1 ? assets[0].name : `${assets.length} files`
  notify({
    id: 'late',
    text: `${what} arrived after you opened another project.`,
    actions: [{ label: 'Add here', onSelect: () => void placeAssets(assets) }],
    seconds: 0,
  })
}

/** Puts imported media where it belongs: pictures and videos on screens, audio under the film, fonts with the texts. */
export async function placeAssets(assets: Asset[], target = here()) {
  if (!assets.length) return
  if (useEditor.getState().project.id !== target.projectId) return offerHere(assets)
  const audio = assets.find((a) => a.kind === 'audio')
  if (audio) setSoundtrack(audio)
  const fonts = assets.filter((a) => a.kind === 'font')
  if (fonts.length) void placeFonts(fonts)
  const visual = assets.filter((a) => a.kind === 'image' || a.kind === 'video')
  if (!visual.length) return
  // A device that was deleted while its file was being read has no cover display either. The others have a screen.
  const { shots } = useEditor.getState().project
  const cover = target.slot === 'screen2' && shots.flatMap((s) => s.devices).find((d) => d.id === target.deviceId)
  if (cover) showOnScreen(cover.id, 'screen2', visual[0])
  else await showVisuals(visual, target)
}

/** File 2 before file 10, whatever order the system hands them over in. */
const inOrder = new Intl.Collator('en', { numeric: true })
const sorted = (files: File[]) => files.toSorted((a, b) => inOrder.compare(a.name, b.name))

/** The browser asks before the page goes while files are on their way. A pasted picture has no other copy. */
async function guarded<T>(work: Promise<T>): Promise<T> {
  const ask = (e: BeforeUnloadEvent) => e.preventDefault()
  addEventListener('beforeunload', ask)
  return work.finally(() => removeEventListener('beforeunload', ask))
}

const isProject = ({ name }: File) => /\.packshot$/i.test(name)

/** Whoever drops a project and more may want it as it is, so what came with it waits to be asked for. */
function offerRest(rest: File[]) {
  const [first, ...more] = rest
  const label = more.length ? 'Add them' : isProject(first) ? 'Open it' : 'Add it'
  const what = more.length ? `${rest.length} files came with the project and were` : `${first.name} came with the project and was`
  notify({
    id: 'rest',
    text: `${what} left out.`,
    actions: [{ label, onSelect: () => void takeFiles(rest) }],
    seconds: 14,
  })
}

/** Takes files from anywhere: dropped, pasted, captured or sent by the browser extension. Returns how many it could use. */
export const takeFiles = (files: File[], target = here()): Promise<number> => guarded(take(files, target))

async function take(files: File[], target: Target): Promise<number> {
  const project = files.find(isProject)
  if (project) {
    await openProjectBlob(project)
    const rest = files.filter((f) => f !== project)
    if (rest.length) offerRest(rest)
    return 1
  }
  const assets = await importFiles(sorted(files))
  await placeAssets(assets, target)
  return assets.length
}

/** Lets people choose files, on a phone as well. What they are for is settled before the picker opens. */
export async function chooseMedia(target = here(), multiple = true) {
  const files = await chooseFiles(ACCEPT.visual, multiple)
  if (files.length) await takeFiles(files, target)
}

/** Loads a picture or video from an address the person pasted or dropped. */
export async function takeAddress(url: string, target = here()) {
  try {
    await placeAssets(await importAddress(url), target)
  } catch (error) {
    report(error, 'That address could not be loaded.')
  }
}
