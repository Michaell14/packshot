import { sourceLinks } from '@packshot/core'
import { ChevronDown, LayoutTemplate, Redo2, Trash2, Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { publicUrl } from '@/lib/paths'
import { Mark } from '@/ui/Logo'
import { Button, Dialog, IconButton, Menu, type MenuEntry, Segmented, TextInput } from '@/ui'
import { type Mode, useEditor } from '@/store/store'
import s from './app.module.css'
import { AgentStatus } from './connect/AgentStatus'
import { showConnect } from './connect/session'
import {
  copyLink,
  deleteProject,
  duplicateProject,
  listProjects,
  newProject,
  openProject,
  openProjectFile,
  saveProjectFile,
} from './project-actions'
import { ProjectPicture } from './shots/ProjectPicture'
import { printKeys } from './shortcuts'
import { togglePanels, usePanels } from './side-panels'
import { CanvasPicker } from './studio/CanvasPicker'
import { setTheme, type Theme, useTheme } from './theme'
import { ALONE_KEYS, setAlone } from './viewport/alone'
import { useRoomForWords } from './use-room'

const THEMES: { value: Theme; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'Match system' },
]

const visit = (address: string) => window.open(address, '_blank', 'noopener')

/** The guide and the source are on the web once the repository has an address. */
const { guide, source } = sourceLinks()
const READING: MenuEntry[] = [
  ...(guide ? [{ label: 'Guide', onSelect: () => visit(guide) }] : []),
  ...(source ? [{ label: 'Source on GitHub', onSelect: () => visit(source) }] : []),
]

/** Connect AI, whether it is saved, and Templates. */
const DROPPED = 3

export function TopBar({ compact }: { compact: boolean }) {
  const mode = useEditor((x) => x.mode)
  const canUndo = useEditor((x) => x.past.length > 0)
  const canRedo = useEditor((x) => x.future.length > 0)
  const { open, setMode, undo, redo } = useEditor.getState()
  const name = useEditor((x) => x.project.name)
  const bar = useRef<HTMLDivElement>(null)
  useRoomForWords(bar, DROPPED, name, compact)
  return (
    <div ref={bar} className={s.bar}>
      <div className={s.barStart}>
        <MainMenu compact={compact} />
        {!compact && <ProjectName />}
      </div>
      <div className={s.barCentre}>
        <Segmented<Mode>
          label="Mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'image', label: 'Image' },
            { value: 'video', label: 'Video' },
          ]}
        />
        {!compact && <CanvasPicker />}
      </div>
      <div className={s.barEnd}>
        <IconButton label="Undo" shortcut={printKeys('mod+z')} disabled={!canUndo} onClick={undo}>
          <Undo2 size={16} />
        </IconButton>
        <IconButton label="Redo" shortcut={printKeys('mod+shift+z')} disabled={!canRedo} onClick={redo}>
          <Redo2 size={16} />
        </IconButton>
        {!compact && (
          <>
            <i className={s.rule} />
            <Button variant="ghost" title="Templates" onClick={() => open('templates')}>
              <LayoutTemplate size={14} />
              <span data-word="templates">Templates</span>
            </Button>
          </>
        )}
        <AgentStatus compact={compact} />
        <Button variant="solid" className={s.export} onClick={() => open('export')}>
          Export
        </Button>
      </div>
    </div>
  )
}

function MainMenu({ compact }: { compact: boolean }) {
  const theme = useTheme()
  const name = useEditor((x) => x.project.name)
  const [renaming, setRenaming] = useState(false)
  const [recent, setRecent] = useState<MenuEntry[]>([])
  const panels = usePanels((x) => !x.hidden)
  const { open } = useEditor.getState()
  const loadRecent = async () => {
    const current = useEditor.getState().project.id
    const projects = await listProjects()
    setRecent(
      projects
        .filter((p) => p.id !== current)
        .map((p) => ({
          label: p.name || 'Untitled',
          icon: <ProjectPicture picture={p.picture} />,
          note: ago(p.updated),
          onSelect: () => void openProject(p.id),
          aside: {
            label: `Delete ${p.name || 'Untitled'}`,
            icon: <Trash2 size={14} />,
            onSelect: () => void deleteProject(p.id),
          },
        })),
    )
  }
  return (
    <>
      <Menu
        onOpen={() => void loadRecent()}
        trigger={
          <button type="button" className={s.mark} aria-label="Main menu">
            <Mark size={20} />
            <ChevronDown size={12} />
          </button>
        }
        items={[
          ...(compact ? ([{ label: name || 'Untitled', note: 'Rename', onSelect: () => setRenaming(true) }, 'rule'] as const) : []),
          { label: 'New project', onSelect: () => void newProject() },
          { label: 'Open file', shortcut: printKeys('mod+o'), onSelect: () => void openProjectFile() },
          { label: 'Save file', shortcut: printKeys('mod+s'), onSelect: () => void saveProjectFile() },
          { label: 'Projects', items: recent },
          'rule',
          { label: 'Duplicate', onSelect: () => void duplicateProject() },
          { label: 'Save as template', onSelect: () => open('save-template') },
          { label: 'Copy link', onSelect: () => void copyLink() },
          ...(compact
            ? ([
                'rule',
                { label: 'Connect AI', onSelect: showConnect },
              ] as const)
            : []),
          'rule',
          ...(compact ? [] : [{ label: panels ? 'Hide panels' : 'Show panels', shortcut: '\\', onSelect: togglePanels }]),
          { label: 'Only the picture', shortcut: ALONE_KEYS, onSelect: () => setAlone(true) },
          {
            label: 'Theme',
            items: THEMES.map((t) => ({
              label: t.label,
              checked: t.value === theme,
              onSelect: () => setTheme(t.value),
            })),
          },
          { label: 'Shortcuts', shortcut: '?', onSelect: () => open('shortcuts') },
          ...READING,
          { label: 'Licences', onSelect: () => visit(publicUrl('THIRD-PARTY-NOTICES.txt')) },
        ]}
      />
      {renaming && <Rename onClose={() => setRenaming(false)} />}
    </>
  )
}

function rename(to: string) {
  const name = to.trim()
  const { project, commit } = useEditor.getState()
  if (name && name !== project.name)
    commit((p) => {
      p.name = name
    })
}

/** Phones name a project here, the top bar has no room for it. */
function Rename({ onClose }: { onClose(): void }) {
  const [text, setText] = useState(() => useEditor.getState().project.name)
  const apply = () => {
    rename(text)
    onClose()
  }
  return (
    <Dialog open onClose={onClose} title="Project name" width={340}>
      <form
        className={s.rename}
        onSubmit={(e) => {
          e.preventDefault()
          apply()
        }}
      >
        <TextInput
          autoFocus
          data-first
          aria-label="Project name"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.target.select()}
        />
        <Button type="submit" variant="solid">
          Done
        </Button>
      </form>
    </Dialog>
  )
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' })

/** "2h ago" for a timestamp in milliseconds. */
function ago(then: number): string {
  const minutes = (then - Date.now()) / 60000
  if (minutes > -1) return 'now'
  if (minutes > -60) return relative.format(Math.round(minutes), 'minute')
  if (minutes > -1440) return relative.format(Math.round(minutes / 60), 'hour')
  return relative.format(Math.round(minutes / 1440), 'day')
}

const SAVED = { saved: 'Saved', saving: 'Saving', unsaved: 'Not saved yet' }

function ProjectName() {
  const name = useEditor((x) => x.project.name)
  const saved = useEditor((x) => x.saved)
  const [text, setText] = useState<string | null>(null)
  /** Done with, but still where the keyboard is. The keys mean what they mean elsewhere until somebody wants to go on. */
  const [resting, setResting] = useState(false)
  const apply = () => {
    rename(text ?? name)
    setText(null)
  }
  const goOn = (field: HTMLInputElement) => {
    flushSync(() => setResting(false))
    field.select()
  }
  return (
    <>
      <input
        className={s.name}
        aria-label="Project name"
        value={text ?? name}
        size={Math.max(6, (text ?? name).length)}
        spellCheck={false}
        readOnly={resting}
        onFocus={(e) => e.target.select()}
        onPointerDown={() => setResting(false)}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          apply()
          setResting(false)
        }}
        onKeyDown={(e) => {
          if (resting) {
            if (e.key === 'Enter' || e.key === 'F2') goOn(e.currentTarget)
            return
          }
          if (e.key === 'Enter') apply()
          else if (e.key === 'Escape') setText(null)
          else return
          e.stopPropagation()
          getSelection()?.collapseToEnd()
          setResting(true)
        }}
      />
      <span className={s.saved}>{SAVED[saved]}</span>
    </>
  )
}
