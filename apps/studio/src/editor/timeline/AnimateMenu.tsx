import {
  LAYER_MOVES,
  MOVES,
  type Shot,
  applyLayerMove,
  applyMove,
  cameraLost,
  layerMoveApplies,
  moveApplies,
  moveLength,
  moveStart,
  stillWritten,
  withoutAnimation,
} from '@packshot/core'
import { original } from 'immer'
import { ScanSearch, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { currentLayer, currentShot, localTime, useEditor } from '@/store/store'
import { Button, Menu, type MenuEntry } from '@/ui'
import { announce } from '../announce'
import { lookAt, revealed, showOpening } from '../overlays/opening'
import { playPart } from '../playback'
import { tellTimed, withTimedWords } from '../subject/words'
import { seconds } from '../units'
import { select, shotStart } from './keys'
import { type Trial, rehearse } from './rehearse'
import s from './timeline.module.css'

/** One-click moves. Each writes ordinary keyframes, ready to be edited. */

const GROUPS = ['Camera', 'Device', 'Entrance'] as const

const NOUN = { text: 'text', glass: 'glass', image: 'picture' }

/** Said as what happens to the layer in hand, because these stand on their own in the menu. */
const LAYER_LABELS: Record<string, (noun: string) => string> = {
  words: () => 'Bring words in one by one',
  'fade-rise': (noun) => `Fade ${noun} in`,
  'focus-in': (noun) => `Bring ${noun} into focus`,
}

/** Seconds a move that does not take all of the shot can be given, next to its own. */
const LENGTHS = [1, 1.5, 2, 3, 4, 6]

type Move = (shot: Shot, to: { aspect: number; at: number; fps: number }) => Shot

/** What a move makes of the shot on screen, from the first to the last of its keys. */
function plan(move: Move): Trial {
  const s = useEditor.getState()
  const before = currentShot(s)
  const { width, height, fps } = s.project.canvas
  const moved = move(before, { aspect: width / height, at: localTime(s), fps })
  const times = Object.entries(moved.tracks).flatMap(([path, keys]) =>
    keys.filter((k) => !before.tracks[path]?.includes(k)).map((k) => k.t),
  )
  return { shot: stillWritten(moved, withTimedWords(before, moved).shot), from: Math.min(...times), to: Math.max(...times) }
}

/** Whether the menu closes because a move was chosen, which plays now. */
let chosen = false

/** Writes a move and plays it once, from where it starts when that is before the playhead. */
function write(name: string, move: Move) {
  const s = useEditor.getState()
  const before = currentShot(s)
  const { shot, from, to } = plan(move)
  select([])
  s.commit((p) => {
    p.shots[p.shots.findIndex((x) => x.id === shot.id)] = shot
  })
  const text = 'The camera animation there was is gone. With this move as well, the device would have left the picture.'
  tellTimed(before, cameraLost(before, shot).length ? { id: 'move', text } : undefined)
  const start = shotStart(useEditor.getState())
  // The last frame of the shot, and not the first one of the next.
  const plays = playPart(start + Math.min(localTime(s), from), start + Math.min(to, shot.duration - 1 / s.project.canvas.fps))
  announce(plays ? `${name} added, playing. Space stops it` : `${name} added. Space plays it`)
}

/** An entry that shows its move on the picture while it is in hand, and writes it when it is chosen. */
const entry = (label: string, move: Move, more: Partial<MenuEntry> = {}): MenuEntry => ({
  label,
  preview: () => rehearse(() => plan(move)),
  onSelect: () => {
    chosen = true
    write(label, move)
  },
  ...more,
})

export function AnimateMenu() {
  const shot = useEditor(currentShot)
  const layer = useEditor(currentLayer)
  const deviceId = useEditor((x) => x.selection.deviceId) ?? shot.devices[0]?.id
  /** Seconds, or null for the pace each move has by itself. */
  const [length, setLength] = useState<number | null>(null)
  const wanted = length ?? undefined
  const { setTool, shot: edit } = useEditor.getState()

  const reveal = (name: string): Partial<MenuEntry> => ({
    onSelect: () => {
      chosen = true
      const before = currentShot(useEditor.getState())
      // Most of the time that is known already, from when the menu was opened.
      void lookAt(before.devices.find((d) => d.id === deviceId)).then(() => {
        if (currentShot(useEditor.getState()) !== before) return
        const at = moveStart(before, localTime(useEditor.getState()))
        const { rect } = revealed(before, deviceId, at, wanted)
        write(name, (now) => revealed(now, deviceId, at, wanted, rect).shot)
        if (rect) showOpening({ deviceId, rect, before, at, length: wanted })
      })
    },
  })
  const moves = GROUPS.map((group): MenuEntry => ({
    label: group,
    items: MOVES.filter((m) => m.group === group).map((m) => {
      const takes = moveLength(shot, m.id, moveStart(shot, localTime(useEditor.getState())), wanted) ?? shot.duration
      return entry(
        m.name,
        (now, to) =>
          m.id === 'reveal'
            ? revealed(now, deviceId, moveStart(now, to.at), wanted).shot
            : applyMove(now, m.id, { ...to, at: moveStart(now, to.at), deviceId, length: wanted }),
        {
          disabled: !moveApplies(shot, m.id, deviceId),
          note: seconds(Math.round(takes * 10) / 10),
          ...(m.id === 'reveal' && reveal(m.name)),
        },
      )
    }),
  }))
  const entrances = layer
    ? LAYER_MOVES.filter((m) => layerMoveApplies(layer, m.id)).map((m) =>
        entry(LAYER_LABELS[m.id](NOUN[layer.type]), (now, to) => applyLayerMove(now, m.id, layer.id, to)),
      )
    : []
  return (
    <Menu
      align="end"
      onOpen={() => {
        chosen = false
        void lookAt(shot.devices.find((d) => d.id === deviceId))
      }}
      // Space stops the move there, as it is said to, and does not open this menu again.
      next={() => (chosen ? document.querySelector<HTMLElement>('[data-play]') : null)}
      trigger={
        <Button aria-label="Animate" data-adds="key">
          <Sparkles size={14} />
          <span className={s.word}>Animate</span>
        </Button>
      }
      items={[
        ...entrances,
        ...(entrances.length ? (['rule'] as const) : []),
        {
          label: 'Move between focus areas',
          icon: <ScanSearch size={14} />,
          shortcut: '3',
          disabled: !shot.devices.length,
          onSelect: () => setTool('areas'),
        },
        'rule',
        ...moves,
        {
          label: length ? `Length of a move: ${seconds(length)}` : 'Length of a move',
          items: [
            { label: 'As it comes', checked: length === null, onSelect: () => setLength(null) },
            ...LENGTHS.filter((v) => v <= shot.duration || v === length).map((v) => ({
              label: seconds(v),
              checked: length === v,
              onSelect: () => setLength(v),
            })),
          ],
        },
        'rule',
        {
          label: 'Remove all animation',
          icon: <X size={14} />,
          disabled: !Object.keys(shot.tracks).length,
          onSelect: () => {
            select([])
            edit((s) => {
              Object.assign(s, withoutAnimation(original(s)!))
            })
            // Areas and keyframes that went along are part of that.
            announce('Animation removed')
          },
        },
      ]}
    />
  )
}
