import type { Darkroom } from './darkroom'
import { el, idle, thrifty } from './dom'
import type { Easel } from './easel'
import type { Sized } from './scenes'

/** Quiet time before the engine starts on a picture. */
const SETTLED = 500
/** Milliseconds for one frame of the preview, above which the engine waits to be asked. */
const CAPABLE = 40

export interface FinishOptions {
  root: HTMLElement
  /** `auto` renders by itself where that is quick and free. */
  engine: 'auto' | 'ask' | 'never'
  easel: () => Easel | null
  /** Resolves when the easel is there, or never will be. */
  ready: () => Promise<void>
  /** The picture as the engine needs it. It is rendered as large as the studio would. */
  project: () => Sized
}

/**
 * Has the 3D engine render what the preview shows, and lays that over it for as long as nothing changes. So long the
 * visitor can also take it with them.
 */
export function createFinish({ root, engine, easel, ready, project }: FinishOptions) {
  const canvas = el('canvas', { class: 'hands-canvas print-final', 'aria-hidden': true })
  const status = el('span', { class: 'print-status', role: 'status' })
  const percent = el('span', { class: 'print-percent', 'aria-hidden': true })
  const ask = el('button', { class: 'hands-link', type: 'button', click: () => void want() }, 'Render it in full')
  const stop = el('button', { class: 'hands-link', type: 'button', hidden: true, click: () => callOff() }, 'Stop')
  const name = 'packshot.png'
  const save = el(
    'a',
    { class: 'hands-link', hidden: true, download: name, click: (e: Event) => send(e) },
    'Save the picture',
  )
  let print: File | null = null
  /** A phone knows best where a picture can go: to its photos, or into a message. */
  let shares = matchMedia('(pointer: coarse)').matches
  let darkroom: Promise<Darkroom> | null = null
  let order: AbortController | null = null
  let timer = 0
  /** Somebody has asked for the picture before there was a camera to take it. */
  let wanted = false

  function say(text: string, state: 'idle' | 'busy' | 'done') {
    status.textContent = text
    percent.textContent = ''
    ask.hidden = state !== 'idle' || engine === 'never' || automatic()
    stop.hidden = state !== 'busy' || automatic()
    save.hidden = state !== 'done' || !print
  }
  function keep(blob: Blob | null) {
    if (print) URL.revokeObjectURL(save.href)
    print = blob && new File([blob], name, { type: blob.type })
    if (print) save.href = URL.createObjectURL(print)
  }
  function send(e: Event) {
    const files = print ? [print] : []
    if (!shares || !navigator.canShare?.({ files })) return
    e.preventDefault()
    navigator.share({ files }).catch(({ name }: DOMException) => {
      // Somebody has changed their mind.
      if (name === 'AbortError') return
      shares = false
      save.click()
    })
  }
  function cancel() {
    clearTimeout(timer)
    order?.abort()
    order = null
  }
  /** Takes the finished picture away, or stops working on it. */
  function withdraw() {
    cancel()
    root.classList.remove('is-final')
    keep(null)
    if (root.classList.contains('is-live')) say('Preview', 'idle')
  }
  /** Phones, slow machines and people who save data are asked first: the engine is a megabyte and real work. */
  function automatic() {
    const cost = easel()?.compositor.cost ?? Infinity
    return engine === 'auto' && !thrifty() && matchMedia('(pointer: fine)').matches && cost < CAPABLE
  }
  /** Starts as soon as nothing has changed for a moment. */
  function settle() {
    clearTimeout(timer)
    if (automatic()) timer = window.setTimeout(() => idle(() => void develop(false)), SETTLED)
  }
  /** It was asked for. With no camera yet the answer comes at once all the same, and the picture later. */
  async function want() {
    wanted = true
    if (!root.classList.contains('is-live')) say('Starts when the camera is ready', 'busy')
    await ready()
    if (!wanted) return
    wanted = false
    await develop(true)
  }
  function callOff() {
    wanted = false
    withdraw()
    if (!root.classList.contains('is-live')) say('', 'idle')
  }
  async function develop(asked: boolean) {
    const preview = easel()
    if (!preview || order || (!asked && document.hidden)) return
    const mine = new AbortController()
    order = mine
    say('Loading the studio engine', 'busy')
    // The engine takes the whole machine for a while. The preview gets sharp first, so that nobody waits in front of a coarse one.
    if (!preview.compositor.swift) await preview.complete()
    if (order !== mine) return
    try {
      darkroom ??= import('./darkroom').then((m) => new m.Darkroom())
      const room = await darkroom
      const scene = project()
      const { width, height } = scene.canvas
      say('Rendering on your machine', 'busy')
      const picture = await room.develop({
        project: scene,
        ...{ width, height, signal: mine.signal },
        onProgress: (done) => {
          if (order === mine) percent.textContent = `${Math.round(done * 100)}%`
        },
      })
      if (!picture || order !== mine) return picture?.close()
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d')!.drawImage(picture, 0, 0)
      picture.close()
      // Before anybody can ask for it, because a phone only shares right after a tap.
      const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
      if (order !== mine) return
      keep(file)
      root.classList.add('is-final')
      say(`Rendered at ${width} × ${height}`, 'done')
    } catch {
      if (order !== mine) return
      darkroom = null
      say('The engine did not start. This is still the preview.', 'idle')
    } finally {
      if (order === mine) order = null
    }
  }

  return {
    canvas,
    controls: el('span', { class: 'print-state' }, status, percent, ask, stop, save),
    withdraw,
    settle,
    /** There is nothing to render from, and this is why. */
    fail(reason: string, forGood = false) {
      wanted = false
      say(reason, 'idle')
      ask.hidden ||= forGood
    },
  }
}
