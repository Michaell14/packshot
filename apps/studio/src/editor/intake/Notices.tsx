import { X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { type Notice, dismiss, useNotices } from '@/lib/notices'
import { Button } from '@/ui'
import { keepPlace } from '../keep-place'
import { PICTURE } from '../viewport/nudge'
import s from './intake.module.css'
import { whenShown } from './shown'

/** Stays until somebody answers it. */
const lasts = ({ seconds, busy }: Notice) => seconds === 0 && !busy

/** Short messages at the top of the viewport. They wait while the pointer or focus is on them. */
export function Notices() {
  const notices = useNotices((x) => x.notices)
  const lasting = useRef<HTMLDivElement>(null)
  const stays = notices.some(lasts)

  // Dialogs keep clear of what does not go away by itself.
  useLayoutEffect(() => {
    if (!stays) return
    const { style } = document.documentElement
    const el = lasting.current!
    const sizes = new ResizeObserver(() => style.setProperty('--notices', `${el.offsetHeight}px`))
    sizes.observe(el)
    return () => {
      sizes.disconnect()
      style.removeProperty('--notices')
    }
  }, [stays])

  const row = (notice: Notice) => <NoticeRow key={notice.id} notice={notice} />
  return (
    <div className={s.notices} role="status">
      <div ref={lasting}>{notices.filter(lasts).map(row)}</div>
      {notices.filter((n) => !lasts(n)).map(row)}
    </div>
  )
}

function NoticeRow({ notice }: { notice: Notice }) {
  const { id, text, actions = [], seconds = 6, busy } = notice
  const timer = useRef(0)
  const read = useRef(false)
  /** What had the focus before somebody came here by keyboard. */
  const from = useRef<HTMLElement | null>(null)
  const wait = () => clearTimeout(timer.current)
  const resume = () => {
    wait()
    if (seconds && !read.current) timer.current = window.setTimeout(dismiss, seconds * 1000, id)
  }
  const hold = (on: boolean) => () => {
    read.current = on
    if (on) wait()
    else resume()
  }
  // A new notice under the same id starts its time again. It runs from when the picture shows what the notice talks about.
  useEffect(() => {
    const calledOff = whenShown(resume)
    return () => {
      calledOff()
      wait()
    }
  }, [notice])

  /** The notice goes with this, and the keyboard back to where it came from. */
  const answer = (act: () => void) => () =>
    keepPlace(act, () => (from.current?.isConnected ? from.current : document.querySelector<HTMLElement>(`[${PICTURE}]`)))

  return (
    <div
      className={s.notice}
      onPointerEnter={hold(true)}
      onPointerLeave={hold(false)}
      onFocus={(e) => {
        hold(true)()
        if (!e.currentTarget.contains(e.relatedTarget)) from.current = e.relatedTarget as HTMLElement | null
      }}
      onBlur={hold(false)}
    >
      {busy && <span className={s.spinner} aria-hidden="true" />}
      <p>{text}</p>
      {actions.map(({ label, onSelect }) => (
        <Button
          key={label}
          onClick={answer(() => {
            dismiss(id, { used: true })
            onSelect()
          })}
        >
          {label}
        </Button>
      ))}
      {!busy && (
        <Button variant="ghost" className={s.dismiss} aria-label="Dismiss" onClick={answer(() => dismiss(id))}>
          <X size={14} />
        </Button>
      )}
    </div>
  )
}
