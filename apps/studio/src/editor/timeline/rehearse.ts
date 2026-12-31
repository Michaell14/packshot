import { type Shot, segments } from '@packshot/core'
import { getEngine } from '@/store/engine'
import { useEditor } from '@/store/store'
import { useLooking } from '../viewport/alone'
import { reducedMotion } from '../viewport/gesture'

/** A shot with a move that nobody has decided on yet, and the seconds of it in which something is new. */
export interface Trial {
  shot: Shot
  from: number
  to: number
}

/** Milliseconds until a move plays, so that nothing flickers while somebody passes over a list of them. */
const PAUSE = 120
/** Seconds its end stays before it starts over. */
const REST = 0.6
/** How often a second the plan of the studio follows. */
const PACE = 15

/** The moment to show some seconds after a trial began. */
export function trialTime({ from, to }: Pick<Trial, 'from' | 'to'>, seconds: number): number {
  return Math.min(to, from + (seconds % (to - from + REST)))
}

/**
 * Plays a move on the picture, over and over, until the returned function is
 * called. The project knows nothing of it: only the engine gets to see the
 * changed shot, and gets back what is in the store.
 */
export function rehearse(plan: () => Trial): () => void {
  if (reducedMotion.matches) return () => {}
  let frame = 0
  let resume = false
  const start = () => {
    const { project, playing, setPlaying } = useEditor.getState()
    const trial = plan()
    const at = project.shots.findIndex((s) => s.id === trial.shot.id)
    if (at < 0 || !(trial.to > trial.from)) return
    resume = playing
    if (playing) setPlaying(false)
    useLooking.setState({ rehearsal: true })
    const opens = segments(project.shots)[at].start
    const engine = getEngine()
    engine?.setLive(true)
    engine?.setProject({ ...project, shots: project.shots.with(at, trial.shot) })
    const began = performance.now()
    let told = -1
    const tick = () => {
      frame = requestAnimationFrame(tick)
      const passed = (performance.now() - began) / 1000
      const time = trialTime(trial, passed)
      getEngine()?.setView({ time: opens + time })
      if (Math.floor(passed * PACE) === told) return
      told = Math.floor(passed * PACE)
      useLooking.setState({ trial: { shot: trial.shot, time } })
    }
    tick()
  }
  const timer = setTimeout(start, PAUSE)
  return () => {
    clearTimeout(timer)
    if (!frame) return
    cancelAnimationFrame(frame)
    frame = 0
    useLooking.setState({ rehearsal: false, trial: null })
    if (resume) useEditor.getState().setPlaying(true)
    const { project, time, playing } = useEditor.getState()
    const engine = getEngine()
    engine?.setProject(project)
    engine?.setView({ time })
    engine?.setLive(playing)
  }
}
