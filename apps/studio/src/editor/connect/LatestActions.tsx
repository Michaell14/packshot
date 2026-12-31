import { Check, Clock, LoaderCircle, Square, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, IconButton } from '@/ui'
import { Copyable } from './Copyable'
import s from './connect.module.css'
import { type AgentAction, disconnect, hidePanel, percent, useConnect } from './session'
import { EXAMPLE } from './setup'

const focus = (el: HTMLElement | null) => el?.focus({ preventScroll: true })

/** What the connected AI tool did, in a corner that leaves the picture in sight. */
export function LatestActions() {
  const { client, status, actions } = useConnect()
  return (
    // Focus starts on the whole, so that Enter does not disconnect by accident.
    <div className={`${s.live} ${s.panel}`} tabIndex={-1} ref={focus}>
      <div className={s.state}>
        <i className={s.dot} data-status={status} data-busy={status === 'online' ? undefined : true} />
        <strong role="status">{status === 'waiting' ? `Reconnecting to ${client}` : `${client} is connected`}</strong>
        <Button onClick={disconnect}>Disconnect</Button>
        <IconButton label="Close" onClick={hidePanel}>
          <X size={14} />
        </IconButton>
      </div>
      {actions.length ? (
        <ol className={s.actions} aria-label="Latest actions">
          {actions.map((a) => (
            <Action key={a.id} action={a} />
          ))}
        </ol>
      ) : (
        <div className={s.quiet}>
          <p>Ask {client} for a shot and watch it happen here. Each thing it does is one undo step.</p>
          <Copyable text={EXAMPLE} label="Copy example" />
        </div>
      )}
    </div>
  )
}

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

const ICONS: Record<AgentAction['state'], ReactNode> = {
  waiting: <Clock size={14} aria-label="Waiting" />,
  running: <LoaderCircle size={14} className={s.spin} aria-label="Working" />,
  done: <Check size={14} aria-label="Done" />,
  failed: <X size={14} aria-label="Did not work" />,
}

function Action({ action: { state, title, detail, progress, at, stop } }: { action: AgentAction }) {
  const working = state === 'running' && progress !== undefined
  return (
    <li data-state={state}>
      {ICONS[state]}
      <div>
        <span>{title}</span>
        {detail && <small title={detail}>{detail.split('\n')[0]}</small>}
      </div>
      {working ? <b>{percent(progress)}</b> : <time dateTime={new Date(at).toISOString()}>{clock.format(at)}</time>}
      {working && (
        <IconButton label={`Stop: ${title}`} onClick={stop}>
          <Square size={12} fill="currentColor" />
        </IconButton>
      )}
    </li>
  )
}
