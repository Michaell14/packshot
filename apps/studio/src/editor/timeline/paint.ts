import { useCallback, useEffect, useRef } from 'react'
import { useView } from './view'

export interface Palette {
  panel: string
  field: string
  fill: string
  line: string
  lineStrong: string
  text: string
  text2: string
  text3: string
  tally: string
  tallyDim: string
  mono: string
}

function readPalette(el: Element): Palette {
  const css = getComputedStyle(el)
  const v = (name: string) => css.getPropertyValue(`--${name}`).trim()
  return {
    panel: v('panel'),
    field: v('field'),
    fill: v('fill'),
    line: v('line'),
    lineStrong: v('line-strong'),
    text: v('text'),
    text2: v('text-2'),
    text3: v('text-3'),
    tally: v('tally'),
    tallyDim: v('tally-dim'),
    mono: v('mono'),
  }
}

export type Paint = (g: CanvasRenderingContext2D, width: number, height: number, css: Palette) => void

/**
 * A canvas that repaints after each render of its component and whenever the
 * timeline scrolls or zooms, at most once per frame. Returns the canvas's ref.
 */
export function usePainter(paint: Paint) {
  const latest = useRef(paint)
  latest.current = paint
  const request = useRef(() => {})
  useEffect(() => request.current())

  return useCallback((el: HTMLCanvasElement) => {
    const g = el.getContext('2d')!
    let raf = 0
    const draw = () => {
      raf = 0
      const k = devicePixelRatio
      const w = el.clientWidth
      const h = el.clientHeight
      if (el.width !== Math.round(w * k) || el.height !== Math.round(h * k)) {
        el.width = Math.round(w * k)
        el.height = Math.round(h * k)
      }
      g.setTransform(k, 0, 0, k, 0, 0)
      g.clearRect(0, 0, w, h)
      if (w && h) latest.current(g, w, h, readPalette(el))
    }
    const ask = () => {
      raf ||= requestAnimationFrame(draw)
    }
    request.current = ask
    ask()
    const sizes = new ResizeObserver(ask)
    sizes.observe(el)
    const theme = new MutationObserver(ask)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const stop = useView.subscribe(ask)
    void document.fonts.ready.then(ask)
    return () => {
      request.current = () => {}
      cancelAnimationFrame(raf)
      sizes.disconnect()
      theme.disconnect()
      stop()
    }
  }, [])
}
