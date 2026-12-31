import { totalDuration } from '@packshot/core'
import { ChevronLeft, ChevronRight, Copy, Minus, Pause, Play, Plus, Repeat, Trash2 } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import { useEditor } from '@/store/store'
import { Button, IconButton, useRove } from '@/ui'
import { removeAll } from '../keep-place'
import { seek, stepFrame, toggleLoop, togglePlay, useTransport } from '../playback'
import { AnimateMenu } from './AnimateMenu'
import { clockParts, readClock, typedClock } from './clock'
import { ClockText } from './ClockText'
import { EaseButton } from './EaseEditor'
import { copyKeys, deleteKeys, pasteKeys, selection } from './keys'
import { ShotLength } from './ShotStrip'
import s from './timeline.module.css'
import { fitAll, useView, zoomBy } from './view'

/**
 * Current time, to read and to type. Written straight to the page, because it changes on every frame. At rest it shows
 * seconds and frames. The field under that holds plain seconds, which is what people type.
 */
function Clock() {
  const now = useRef<HTMLInputElement>(null)
  const face = useRef<HTMLSpanElement>(null)
  /** Set while there is something in the field that is not the time. */
  const typed = useRef(false)
  const fps = useEditor((x) => x.project.canvas.fps)
  const total = useEditor((x) => totalDuration(x.project))
  const show = () => {
    typed.current = false
    const { time } = useEditor.getState()
    if (now.current) now.current.value = typedClock(time)
    const [seconds, frames] = clockParts(time, fps)
    if (face.current) face.current.firstChild!.textContent = seconds
    if (face.current) face.current.lastChild!.textContent = frames
  }
  useEffect(() => {
    show()
    return useEditor.subscribe((x, before) => x.time !== before.time && show())
  }, [fps])
  const apply = () => {
    const time = typed.current ? readClock(now.current!.value, fps) : null
    if (time !== null) seek(Math.min(time, total))
    show()
  }
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = { ArrowUp: 1, ArrowDown: -1 }[e.key]
    if (step) {
      e.preventDefault()
      stepFrame(step * (e.shiftKey ? 10 : 1))
      e.currentTarget.select()
    } else if (e.key === 'Enter') e.currentTarget.blur()
    else if (e.key === 'Escape') {
      show()
      e.currentTarget.blur()
    }
  }
  return (
    <div className={s.clock}>
      <input
        ref={now}
        aria-label="Time in seconds"
        title="Seconds and frames. Type 2.5 for seconds or 14f for frames."
        size={6}
        inputMode="decimal"
        enterKeyHint="go"
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => {
          useEditor.getState().setPlaying(false)
          e.target.select()
        }}
        onChange={() => {
          typed.current = true
        }}
        onBlur={apply}
        onKeyDown={key}
      />
      <span ref={face} className={s.face} aria-hidden="true">
        <span />
        <small />
      </span>
      <span className={s.total}>
        <ClockText time={total} fps={fps} />
      </span>
    </div>
  )
}

export function Transport() {
  const playing = useEditor((x) => x.playing)
  const autoKey = useEditor((x) => x.autoKey)
  const loop = useTransport((x) => x.loop)
  const picked = useView((v) => v.selected.size > 0)
  const fits = useView((v) => v.scale === null)
  const { setAutoKey } = useEditor.getState()
  const playback = useRove()
  const tools = useRove()
  return (
    <div className={s.transport}>
      <div className={s.cluster} role="toolbar" aria-label="Playback" {...playback}>
        <IconButton label="Back one frame" side="top" className={s.wide} onClick={() => stepFrame(-1)}>
          <ChevronLeft size={16} />
        </IconButton>
        <IconButton data-play="" label={playing ? 'Pause' : 'Play'} shortcut="Space" side="top" onClick={togglePlay}>
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </IconButton>
        <IconButton label="Forward one frame" side="top" className={s.wide} onClick={() => stepFrame(1)}>
          <ChevronRight size={16} />
        </IconButton>
        <Clock />
        <IconButton label="Loop" side="top" pressed={loop} onClick={toggleLoop}>
          <Repeat size={14} />
        </IconButton>
        <IconButton
          label="Record changes as keyframes"
          side="top"
          pressed={autoKey}
          className={s.record}
          onClick={() => setAutoKey(!autoKey)}
        >
          <i />
        </IconButton>
        {autoKey && <span className={s.recording}>Recording changes</span>}
      </div>

      <div className={s.cluster} role="toolbar" aria-label="Timeline" {...tools}>
        {picked && (
          <>
            <EaseButton />
            <IconButton
              label="Duplicate at playhead"
              side="top"
              onClick={() => {
                copyKeys(selection())
                pasteKeys()
              }}
            >
              <Copy size={14} />
            </IconButton>
            <IconButton label="Delete keyframes" side="top" onClick={() => removeAll('key', () => deleteKeys(selection()))}>
              <Trash2 size={14} />
            </IconButton>
            <span className={s.rule} />
          </>
        )}
        <ShotLength />
        <AnimateMenu />
        <span className={`${s.rule} ${s.wide}`} />
        <IconButton label="Zoom out" side="top" className={s.wide} disabled={fits} onClick={() => zoomBy(1 / 1.6)}>
          <Minus size={14} />
        </IconButton>
        <Button variant="ghost" className={s.wide} disabled={fits} onClick={fitAll}>
          Fit
        </Button>
        <IconButton label="Zoom in" side="top" className={s.wide} onClick={() => zoomBy(1.6)}>
          <Plus size={14} />
        </IconButton>
      </div>
    </div>
  )
}
