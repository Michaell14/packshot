import { type DeviceInstance, type Project, applyMove, deviceInfo, isTurned, recordingLength } from '@packshot/core'
import { ADD_MEDIA } from '@/lib/media'
import { type NoticeAction, dismiss, notify, useNotices } from '@/lib/notices'
import { useEditor } from '@/store/store'
import { addLayer, changeModel, pick } from '../subject/edit'
import type { Item, Landing } from './landing'

/** What people are told when media has landed, with the ways back and on. */

const nameOf = (d: DeviceInstance) => deviceInfo(d.model).name

/** "an iPhone 17 Pro", "a floating card". */
function named({ model }: DeviceInstance): string {
  const { name, family } = deviceInfo(model)
  if (family === 'flat') return name.startsWith('Slab') ? 'a slab' : name.startsWith('TV') ? 'a TV' : `a ${name.toLowerCase()}`
  return `${/^(i[A-Z]|[AEIOU])/.test(name) ? 'an' : 'a'} ${name}`
}

const CUT = { browser: 'without the browser window', border: 'without its empty border' } as const

/** What was placed and what it was placed into, for the ways back. */
export interface Placed {
  landing: Landing
  before: Project
  items: Item[]
  /** How the project would be if the files had never come: `before`, with everything that was done since they landed. */
  without(): Project
  /** The same media on the devices as they were. */
  plain(): Landing
  /** Puts the media into a shot of its own as well. */
  anew(): void
  /** Puts it into one picture with what was there, when the two make one: a website and a phone. */
  together?(): void
}

/** Two are a choice, three are a menu. */
const MOST_ACTIONS = 2

/**
 * Says what became of a file. Undo takes the place that is left beside the
 * other ways on, for as long as it takes back this and nothing else.
 */
export function say(text: string, ways: NoticeAction[] = [], seconds = 10) {
  const actions = ways.slice(0, MOST_ACTIONS)
  if (actions.length === MOST_ACTIONS) return notify({ id: 'placed', text, actions, seconds })
  const undo = { label: 'Undo', onSelect: () => useEditor.getState().undo() }
  const notice = { id: 'placed', text, actions: [...actions, undo], seconds }
  notify(notice)
  const { project } = useEditor.getState()
  const stop = useEditor.subscribe((s) => {
    if (s.project === project) return
    stop()
    if (!useNotices.getState().notices.includes(notice)) return
    if (actions.length) notify({ ...notice, actions })
    else dismiss('placed', { used: true })
  })
}

/** Says which shot something went to, unless it is the one on screen. */
export function tellWhere(shotId: string) {
  const { project, shotId: seen, selectShot } = useEditor.getState()
  const shot = project.shots.find((s) => s.id === shotId)
  if (shot && shotId !== seen) say(`Added to "${shot.name}".`, [{ label: 'Show it', onSelect: () => selectShot(shotId) }])
}

/** The media stays, on the device that was there before. From now on that one is the person's choice. */
function keep({ landing, plain }: Placed, { from, to }: Landing['changed'][number]) {
  pick(from)
  const { project, commit } = useEditor.getState()
  const at = project.shots.findIndex((s) => s.devices.some((d) => d.id === to.id))
  if (at < 0) return
  const landed = landing.project.shots.find((s) => s.id === project.shots[at].id)
  // As long as nobody touched the shot, pose and camera go back as well.
  if (landed && landed === project.shots[at]) commit((p) => void (p.shots[at] = plain().project.shots[at]))
  else changeModel(to.id, from.model, from.orientation)
}

let unwatch = () => {}

/** Takes the notice away once the media is no longer where it landed, after an undo for example. Its ways back lead nowhere then. */
function watch({ landing, items }: Placed) {
  unwatch()
  const ids = new Set<string | null>(items.map((i) => i.asset.id))
  const shows = ({ shots }: Project) =>
    shots.some((s) => landing.shots.includes(s.id) && s.devices.some((d) => ids.has(d.screen.assetId)))
  unwatch = useEditor.subscribe(({ project }, { project: before }) => {
    if (project === before || shows(project)) return
    unwatch()
    dismiss('placed')
  })
}

const BOTH = 'Put both in one picture'

/** Says what happened by itself, with a way back, and offers what only makes sense for this file. */
export function tell(placed: Placed, lead?: string) {
  watch(placed)
  const { landing, items, together } = placed
  const { shots, added, changed, cropped } = landing
  const both: NoticeAction[] = together ? [{ label: BOTH, onSelect: together }] : []
  if (items.length > 1) {
    const suited = changed.length ? ', each on a device that suits it' : ''
    // The picture that was there keeps its shot, so all of these are new.
    const text =
      added.length === shots.length
        ? `Added ${shots.length === 1 ? 'a new shot' : `${shots.length} new shots`} after this one${suited}.`
        : shots.length > 1
          ? `${items.length} files are now ${shots.length} shots${suited}.`
          : `${items.length} files are in this shot${suited}.`
    say(text, both)
    return
  }
  const more = lead && items.length === 1 ? offerFor(placed, lead) : null
  // With a picture to share, what became of the device is no question.
  const actions: NoticeAction[] = [...both, ...(more ? [more.action] : [])]
  const parts: string[] = []
  const [change] = changed
  if (change) {
    const same = change.from.model === change.to.model
    const way = isTurned(change.to) ? 'landscape' : 'portrait'
    parts.push(same ? `Turned to ${way} to suit the picture` : `Shown on ${named(change.to)}`)
    actions.push({ label: same ? 'Turn back' : `Keep ${nameOf(change.from)}`, onSelect: () => keep(placed, change) })
  }
  const kind = cropped.find((k) => k === 'browser' || k === 'border')
  if (kind) {
    parts.push(parts.length ? CUT[kind] : `Shown ${CUT[kind]}`)
    actions.push({ label: 'Show all of it', onSelect: () => uncrop(shots[0], items) })
  }
  if (!parts.length && !more) parts.push(whereabouts(placed))
  const text = [parts.join(', '), more?.text].filter(Boolean).map((x) => `${x}.`).join(' ')
  say(text, actions, more ? 14 : 10)
}

/** For a file that needed nothing changed, so that it can be told what it replaced and how to get that back. */
function whereabouts({ landing: { project, shots }, items: [{ asset }] }: Placed): string {
  const { devices } = project.shots.find((s) => s.id === shots[0])!
  return `${asset.name} is on ${named(devices.find((d) => d.screen.assetId === asset.id)!)}`
}

/** Takes the crop off again that a picture came with. */
function uncrop(shotId: string, items: Item[]) {
  const ids = new Set(items.map((i) => i.asset.id))
  useEditor.getState().commit((p) => {
    for (const d of p.shots.find((s) => s.id === shotId)?.devices ?? [])
      if (d.screen.assetId && ids.has(d.screen.assetId)) d.screen.crop = { x: 0, y: 0, w: 1, h: 1 }
  })
}

/** Travels down a long page over the shot. */
function scrollThrough(shotId: string, deviceId: string) {
  const { project, commit, selectShot, setMode, setPlaying } = useEditor.getState()
  const at = project.shots.findIndex((s) => s.id === shotId)
  if (at < 0) return
  const { width, height, fps } = project.canvas
  const shot = project.shots[at]
  // A long page needs longer than a shot has by default.
  const roomy = shot.duration === 4 && !Object.keys(shot.tracks).length ? { ...shot, duration: 7 } : shot
  const next = applyMove(roomy, 'scroll', { aspect: width / height, deviceId, fps })
  commit((p) => void (p.shots[at] = next))
  selectShot(shotId)
  setMode('video')
  setPlaying(true)
}

/** What only makes sense for this one picture or recording. */
function offerFor(placed: Placed, deviceId: string): { text: string; action: NoticeAction } | null {
  const { landing, before, items: [item] } = placed
  const { asset, findings } = item
  const [shotId] = landing.shots
  if (findings?.kind === 'logo') {
    const over = () => {
      const was = before.shots.flatMap((s) => s.devices).find((d) => d.id === deviceId)
      useEditor.getState().commit(
        (p) => {
          const device = p.shots.flatMap((s) => s.devices).find((d) => d.id === deviceId)
          if (device && was) device.screen = was.screen
        },
        { merge: ADD_MEDIA },
      )
      addLayer('image', asset, {}, shotId)
    }
    return { text: 'Shown as a splash screen', action: { label: 'Put it over the picture instead', onSelect: over } }
  }
  const shot = landing.project.shots.find((x) => x.id === shotId)
  const fitted = asset.kind === 'video' && shot?.duration === recordingLength(asset)
  if (fitted && asset.duration > recordingLength(asset) + 0.05) {
    const whole = recordingLength(asset, 600)
    const all = () =>
      useEditor.getState().commit((p) => {
        const target = p.shots.find((s) => s.id === shotId)
        if (target) target.duration = whole
      })
    const label = whole < 120 ? `Use all ${Math.round(whole)} s` : `Use all ${Math.round(whole / 60)} min`
    return { text: 'The shot shows the first minute', action: { label, onSelect: all } }
  }
  if (asset.kind === 'image' && isLong(landing, shotId, deviceId, item))
    return {
      text: 'The page goes on below',
      action: { label: 'Scroll through it', onSelect: () => scrollThrough(shotId, deviceId) },
    }
  const old = before.shots.flatMap((s) => s.devices).find((d) => d.id === deviceId)?.screen.assetId
  const replaced = before.assets.find((a) => a.id === old && !a.src && a.id !== asset.id)
  if (!replaced) return null
  const label = placed.together ? 'Make two shots' : 'Keep both'
  return { text: `Replaced ${replaced.name}`, action: { label, onSelect: () => keepBoth(placed) } }
}

/** Gives the old picture its shot back, and the new one a shot in the same look. */
function keepBoth({ landing, without, anew }: Placed) {
  const [shotId] = landing.shots
  const was = without().shots.find((s) => s.id === shotId)
  useEditor.getState().commit(
    (p) => {
      const at = p.shots.findIndex((s) => s.id === shotId)
      if (was && at >= 0) p.shots[at] = was
    },
    { merge: ADD_MEDIA },
  )
  anew()
}

/** Whether a picture is clearly taller than the screen it is on. */
function isLong({ project }: Landing, shotId: string, deviceId: string, { asset, findings }: Item): boolean {
  const device = project.shots.find((s) => s.id === shotId)?.devices.find((d) => d.id === deviceId)
  if (!device || device.screen.fit !== 'cover') return false
  const { width, height } = deviceInfo(device.model).screen
  const shape = isTurned(device) ? width / height : height / width
  const { w, h } = findings?.crop ?? { w: 1, h: 1 }
  return (asset.height * h) / (asset.width * w) > shape * 1.6
}
