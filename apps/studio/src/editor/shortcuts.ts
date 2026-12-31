import { useEffect } from 'react'
import { create } from 'zustand'
import { storage } from '@/lib/storage'
import { type EditorState, currentShot, useEditor } from '@/store/store'
import { followRow, keepNear, removeRow, watchHands } from './keep-place'
import { stepFrame, togglePlay } from './playback'
import { openProjectFile, saveProjectFile } from './project-actions'
import { togglePanels } from './side-panels'
import { deleteSelection, duplicateSelection } from './subject/edit'
import { clearMarkers, toggleMarker } from './timeline/markers'
import { setAlone, showFlat, toggleAlone, useLooking } from './viewport/alone'
import { fitView } from './viewport/Hud'
import { ARROWS, isForPicture, nudge, PICTURE, rollBy, slide, zoomBy } from './viewport/nudge'
import { space } from './viewport/useNavigation'

export { printKeys } from './keys'

export interface Shortcut {
  /** Lower-case `KeyboardEvent.key`, with `mod` for Command or Control. */
  keys: string[]
  label: string
  group: 'Project' | 'Tools' | 'Picture' | 'Selection' | 'Timeline'
  run(e: KeyboardEvent): void
}

const s = () => useEditor.getState()

/** Steps to the shot before or after this one. */
function stepShot(by: number) {
  const { shots } = s().project
  const next = shots[shots.indexOf(currentShot(s())) + by]
  if (next) s().selectShot(next.id)
}

const TABBABLE = 'button:not(:disabled), input:not(:disabled), textarea, a[href], [tabindex="0"]'

/** Goes on to the next part of the window, such as a panel or the timeline, or back with Shift. */
function nextRegion(e: KeyboardEvent) {
  const parts = [...document.querySelectorAll<HTMLElement>('[data-region]')]
  const at = parts.findIndex((p) => p.contains(document.activeElement))
  const by = e.shiftKey ? -1 : 1
  const first = at < 0 ? (e.shiftKey ? parts.length - 1 : 0) : at + by
  for (let i = 0; i < parts.length; i++) {
    const part = parts[(first + i * by + parts.length * 2) % parts.length]
    const stop = [...part.querySelectorAll<HTMLElement>(TABBABLE)].find((el) => el.tabIndex >= 0 && el.getClientRects().length)
    if (stop) return stop.focus()
  }
}

/** Escape undoes one thing at a time: the look at the picture alone, the tool, the selection. */
function stepBack() {
  if (useLooking.getState().alone) setAlone(false)
  else if (s().tool !== 'orbit') s().setTool('orbit')
  else s().select({ layerId: null })
}

/** With the keyboard on a layer or device in its list, keys are about that one, also while another is chosen. */
function chooseRow() {
  const { row, id } = (document.activeElement as HTMLElement | null)?.dataset ?? {}
  if (row === 'layer') s().select({ layerId: id })
  else if (row === 'device') s().select({ deviceId: id, layerId: null })
}

function removeSelection() {
  chooseRow()
  const { layerId, deviceId } = s().selection
  removeRow(layerId ? 'layer' : 'device', layerId ?? deviceId, deleteSelection)
}

function copySelection() {
  chooseRow()
  const { layerId } = s().selection
  const chosen = () => (layerId ? s().selection.layerId : s().selection.deviceId)
  followRow(layerId ? 'layer' : 'device', chosen, duplicateSelection)
}

/** Shows the screenshot while it is down. */
const FLAT = 'b'

const open = (dialog: EditorState['dialog']) => () => s().open(dialog)

export const SHORTCUTS: Shortcut[] = [
  { keys: ['mod+z'], label: 'Undo', group: 'Project', run: () => keepNear(s().undo) },
  { keys: ['mod+shift+z', 'mod+y'], label: 'Redo', group: 'Project', run: () => keepNear(s().redo) },
  { keys: ['mod+o'], label: 'Open file', group: 'Project', run: () => void openProjectFile() },
  { keys: ['mod+s'], label: 'Save file', group: 'Project', run: () => void saveProjectFile() },
  { keys: ['t'], label: 'Templates', group: 'Project', run: open('templates') },
  { keys: ['e'], label: 'Export', group: 'Project', run: open('export') },
  { keys: ['?'], label: 'Shortcuts', group: 'Project', run: open('shortcuts') },
  { keys: ['\\'], label: 'Hide or show the panels', group: 'Project', run: togglePanels },
  { keys: ['f6'], label: 'Next part of the window', group: 'Project', run: nextRegion },
  { keys: ['1'], label: 'Orbit', group: 'Tools', run: () => s().setTool('orbit') },
  { keys: ['2'], label: 'Set focus', group: 'Tools', run: () => s().setTool('focus') },
  { keys: ['3'], label: 'Focus areas', group: 'Tools', run: () => s().setTool('areas') },
  { keys: ['f'], label: 'Fit to frame', group: 'Tools', run: fitView },
  { keys: ['mod+\\'], label: 'Only the picture, and back', group: 'Tools', run: toggleAlone },
  { keys: [FLAT], label: 'Hold to see the screenshot', group: 'Tools', run: () => showFlat(true) },
  { keys: ['escape'], label: 'Back to orbit, then deselect', group: 'Tools', run: stepBack },
  { keys: ['arrows'], label: 'Turn the camera, or move the layer or the focus', group: 'Picture', run: nudge },
  { keys: ['alt+arrows'], label: 'Slide the picture', group: 'Picture', run: slide },
  { keys: ['+', '-'], label: 'Zoom', group: 'Picture', run: (e) => zoomBy(name(e) === '+' ? 1 : -1) },
  {
    keys: ['pageup', 'pagedown'],
    label: 'Roll',
    group: 'Picture',
    run: (e) => rollBy((e.key === 'PageUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)),
  },
  { keys: ['d'], label: 'Duplicate', group: 'Selection', run: copySelection },
  { keys: ['backspace', 'delete'], label: 'Delete', group: 'Selection', run: removeSelection },
  { keys: ['space'], label: 'Play or pause', group: 'Timeline', run: () => s().mode === 'video' && togglePlay() },
  {
    keys: [',', '.'],
    label: 'Previous and next frame',
    group: 'Timeline',
    run: (e) => s().mode === 'video' && stepFrame(e.key === ',' ? -1 : 1),
  },
  { keys: ['['], label: 'Previous shot', group: 'Timeline', run: () => stepShot(-1) },
  { keys: [']'], label: 'Next shot', group: 'Timeline', run: () => stepShot(1) },
  { keys: ['m'], label: 'Set or remove a marker', group: 'Timeline', run: (e) => s().mode === 'video' && !e.repeat && toggleMarker() },
  { keys: ['shift+m'], label: 'Remove all markers', group: 'Timeline', run: () => s().mode === 'video' && clearMarkers() },
]

/** Keys that belong to whatever has the focus in the timeline. Listed with the others, handled there. */
export const TIMELINE_KEYS: { keys: string[]; label: string }[] = [
  { keys: ['left', 'right'], label: 'Move by a frame, 10 with Shift' },
  { keys: ['up', 'down'], label: 'Row of keyframes above and below' },
  { keys: ['mod+left', 'mod+right', 'pageup', 'pagedown'], label: 'Previous and next keyframe of the row' },
  { keys: ['home', 'end'], label: 'Start and end' },
  { keys: ['alt+left', 'alt+right'], label: 'Reorder a shot, or move a focus area' },
  { keys: ['f2'], label: 'Rename a shot' },
  { keys: ['enter'], label: 'Curve of the selected keyframes' },
  { keys: ['mod+a'], label: 'Select all keyframes' },
  { keys: ['mod+c', 'mod+v'], label: 'Copy and paste keyframes' },
]

/** Keys for the area that has the focus, handled on the picture. */
export const AREA_KEYS: { keys: string[]; label: string }[] = [
  { keys: ['arrows'], label: 'Move, further with Shift' },
  { keys: ['alt+arrows'], label: 'Resize' },
  { keys: ['backspace'], label: 'Delete' },
]

/** Pointer moves in the timeline. */
export const TIMELINE_GESTURES = [
  ['Drag the edge of a shot', 'Change its length'],
  ['Alt-drag the edge', 'Stretch the animation too'],
  ['Drag the frame of keyframes', 'Pull them apart or together'],
  ['Alt-drag a keyframe', 'Leave a copy'],
  ['Drag across the rows', 'Select keyframes'],
  ['Ctrl or ⌘ while dragging', 'Do not snap'],
] as const

/** Pointer moves worth knowing. Listed with the keys, handled by the viewport. */
export const GESTURES = [
  ['Drag', 'Orbit'],
  ['Right-drag or Space-drag', 'Pan'],
  ['Scroll or pinch', 'Zoom to the cursor'],
  ['Alt-drag', 'Roll'],
  ['Double-click', 'Focus here'],
  ['Shift while dragging', 'Keep to one axis'],
] as const

/** Pointer and typing tricks of the number fields, which work the same in every one of them. */
export const NUMBERS = [
  ['Drag sideways', 'Change'],
  ['Shift while dragging', 'In big steps'],
  ['Alt while dragging', 'Slowly'],
  ['Up and down', 'One step, 10 with Shift'],
  ['Click and type', '1920/2 and *1.5 work too'],
  ['Double-click', 'Reset'],
  ['Escape', 'Take it back'],
] as const

/* -------------------------------------------------------------- preference */

const SINGLE = 'single-keys'

/**
 * Whether letters and digits on their own do something. People who speak to
 * their computer, or whose hands slip, set things off by accident with them.
 */
export const useSingleKeys = create<{ on: boolean }>()(() => ({ on: storage.get(SINGLE) !== 'off' }))

/** The style sheet hides the hints for keys that do nothing. */
const showHints = ({ on }: { on: boolean }) => document.documentElement.toggleAttribute('data-no-single-keys', !on)

export function setSingleKeys(on: boolean) {
  storage.set(SINGLE, on ? 'on' : 'off')
  useSingleKeys.setState({ on })
}

/** A lone character that can be typed. The way to the list of shortcuts stays open. */
const isSingle = (key: string) => key.replace(/^shift\+/, '').length === 1 && key !== '?'

const byKey = new Map(SHORTCUTS.flatMap((x) => x.keys.map((k) => [k, x] as const)))

function name(e: KeyboardEvent): string {
  if (e.key in ARROWS) return e.altKey ? 'alt+arrows' : 'arrows'
  const mod = e.metaKey || e.ctrlKey
  // Where a backslash takes two keys, the one in its place does as well.
  const key = mod && e.code === 'Backslash' ? '\\' : e.key.toLowerCase()
  // Plus takes Shift on many keyboards, and is meant without it as well.
  if (!mod && key === '=') return '+'
  // Shift is part of the character for `?` and friends. It counts with Command, and where a letter has two jobs.
  if (!mod && e.shiftKey && byKey.has(`shift+${key}`)) return `shift+${key}`
  return mod ? `mod+${e.shiftKey ? 'shift+' : ''}${key}` : key
}

const FILES = new Set(['mod+s', 'mod+o'])
const HISTORY = new Set(['mod+z', 'mod+shift+z', 'mod+y'])
/** What a slider does with the keys. Everything else goes on working after somebody has dragged one. */
const SLIDES = new Set(['arrows', 'home', 'end', 'pageup', 'pagedown'])
/** A field that is only read, such as the name of the project after Enter, leaves the keys to the editor. */
const FIELD = 'input:not([readonly]), textarea, select, [contenteditable]'

/** True while keys belong to a field, a menu or a dialog. */
export function busy(target: EventTarget | null, key: string): boolean {
  const el = target as HTMLElement | null
  if (s().dialog || !el?.closest) return !!s().dialog
  // The way out of a field, but not of a window that has to be answered first.
  if (key === 'f6') return !!el.closest('[role=menu], [role=dialog]')
  // The browser would save the page or open a file of its own.
  if (FILES.has(key)) return false
  // In a number nobody has touched there is nothing else to undo.
  if (HISTORY.has(key) && el.matches('[role=spinbutton]') && !el.closest('[data-editing]')) return false
  // What was picked in a popover can be taken back right there. A window has to be answered first.
  if (HISTORY.has(key)) return !!el.closest(`${FIELD}, [role=menu], [data-dialog]`)
  if (el.closest(`${FIELD}, [role=menu], [role=dialog]`)) return true
  return SLIDES.has(key) && !!el.closest('[role=slider]')
}

const isButton = (t: EventTarget | null) => !!(t as HTMLElement | null)?.matches?.('button, a')
/** Longest press of Space that still counts as a tap. */
const TAP = 400

/** Keys for the whole editor. Mounted once. */
export function useShortcuts() {
  useEffect(() => {
    showHints(useSingleKeys.getState())
    return useSingleKeys.subscribe(showHints)
  }, [])
  useEffect(watchHands, [])
  useEffect(() => {
    let pressed = 0
    const down = (e: KeyboardEvent) => {
      const key = name(e)
      if (e.defaultPrevented || busy(e.target, key)) return
      if (e.key === ' ') {
        // A button reached with the keyboard keeps its own Space.
        if (isButton(e.target) && (e.target as HTMLElement).matches(':focus-visible')) return
        e.preventDefault()
        if (e.repeat) return
        pressed = performance.now()
        space.held = true
        space.used = false
        return
      }
      const hit = byKey.get(key)
      if (!hit) return
      const onPicture = (e.target as HTMLElement | null)?.hasAttribute?.(PICTURE)
      if (hit.group === 'Picture' ? !isForPicture(e.target) : e.altKey) return
      // What works on the picture alone cannot go off by accident elsewhere.
      if (isSingle(key) && !useSingleKeys.getState().on && !(onPicture && hit.group === 'Picture')) return
      e.preventDefault()
      // What is being typed belongs to the file too.
      if (FILES.has(key)) (document.activeElement as HTMLElement | null)?.blur()
      hit.run(e)
    }
    const up = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === FLAT) showFlat(false)
      if (e.key !== ' ' || !space.held) return
      // Without this, a button that was last clicked would fire again.
      e.preventDefault()
      space.held = false
      if (!space.used && performance.now() - pressed < TAP) byKey.get('space')!.run(e)
    }
    const drop = () => {
      space.held = false
      showFlat(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', drop)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', drop)
    }
  }, [])
}
