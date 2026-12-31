import { Unplug } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, Popover } from '@/ui'
import s from './connect.module.css'
import { LatestActions } from './LatestActions'
import { hidePanel, percent, showConnect, useConnect } from './session'

/** Long enough to read what just happened. Most actions take a few milliseconds. */
const LINGER = 2400

/**
 * The way to an AI tool in the top bar. Once one is connected it says which and
 * what it is doing, and opens the latest actions beside the picture.
 */
export function AgentStatus({ compact }: { compact: boolean }) {
  const status = useConnect((x) => x.status)
  const client = useConnect((x) => x.client)
  const panel = useConnect((x) => x.panel)
  // The oldest one at work. Those asked for after it are still waiting.
  const latest = useConnect((x) => x.actions.find((a) => a.state === 'running') ?? x.actions[0])
  const running = latest?.state === 'running'
  const [recent, setRecent] = useState(false)
  useEffect(() => {
    if (!latest) return
    setRecent(true)
    if (running) return
    const timer = setTimeout(() => setRecent(false), LINGER)
    return () => clearTimeout(timer)
  }, [latest?.id, running])
  const live = status === 'online' || status === 'waiting'
  if (!live && compact) return null
  const text = status === 'waiting' ? 'Reconnecting' : latest && (running || recent) ? latest.title : client
  // One button for both, so the focus stays where it is when a connection comes or goes.
  return (
    <Popover
      label="Connect AI"
      align="end"
      open={live && panel}
      onOpenChange={(open) => (open ? showConnect() : hidePanel())}
      trigger={
        live ? (
          <Button
            variant="ghost"
            className={s.agent}
            aria-label={`${client}: ${status === 'waiting' ? 'reconnecting' : 'connected'}. Show details`}
          >
            <i className={s.dot} data-status={status} data-busy={running || undefined} />
            {/* A phone has no room for more than the dot, which pulses while something happens. */}
            {!compact && <span>{text}</span>}
            {!compact && running && latest.progress !== undefined && <b>{percent(latest.progress)}</b>}
          </Button>
        ) : (
          <Button variant="ghost" title="Connect AI">
            <Unplug size={14} />
            <span data-word="connect">Connect AI</span>
          </Button>
        )
      }
    >
      <LatestActions />
    </Popover>
  )
}
