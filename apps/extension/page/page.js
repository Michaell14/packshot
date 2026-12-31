/**
 * Runs inside the captured page, in the extension's own isolated world.
 * Everything it changes is recorded and put back by `restore`.
 *
 * Rows are counted in an unrolled page: what one very tall window would show.
 */
globalThis.packshotPage ??= (() => {
  const undo = []
  const pinned = []
  /** The element that scrolls: the document, or the main pane of an app. */
  let scroller = document.scrollingElement
  let picked = null

  const IN_PLACE = { position: 'relative', top: 'auto', right: 'auto', bottom: 'auto', left: 'auto' }

  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
  /** Lets the page draw. Covered windows draw no frames, so this never waits long. */
  const frames = (n) => {
    const drawn = new Promise((ok) => {
      const next = () => (n-- > 0 ? requestAnimationFrame(next) : ok())
      next()
    })
    return Promise.race([drawn, wait(250)])
  }

  function override(el, styles, log = undo) {
    if (!el.hasAttribute('style')) log.push(() => el.getAttribute('style') || el.removeAttribute('style'))
    for (const [name, value] of Object.entries(styles)) {
      const old = [el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]
      log.push(() => (old[0] ? el.style.setProperty(name, ...old) : el.style.removeProperty(name)))
      el.style.setProperty(name, value, 'important')
    }
  }
  const rollBack = (log) => {
    while (log.length) log.pop()()
  }

  function* everyElement(root = document) {
    for (const el of root.querySelectorAll('*')) {
      yield el
      if (el.shadowRoot) yield* everyElement(el.shadowRoot)
    }
  }

  const isDocument = () => scroller === document.scrollingElement
  const viewHeight = () => (isDocument() ? innerHeight : scroller.clientHeight)

  /** Web apps often keep the window still and scroll one large pane. */
  function findScroller() {
    const root = document.scrollingElement
    if (root.scrollHeight > innerHeight + 8) return root
    let best = root
    let most = innerWidth * innerHeight * 0.4
    for (const el of everyElement()) {
      if (el.scrollHeight <= el.clientHeight + 8) continue
      const area = el.clientWidth * el.clientHeight
      if (area > most && /auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) {
        best = el
        most = area
      }
    }
    return best
  }

  async function imagesReady(limit) {
    const loading = [...document.images].filter((i) => !i.complete)
    const loaded = loading.map((i) => new Promise((ok) => (i.onload = i.onerror = ok)))
    await Promise.race([Promise.all(loaded), wait(limit)])
  }

  /** Ends what slides or fades in, so no picture shows it half way. Loops go on. */
  function finishMotion() {
    for (const motion of document.getAnimations()) {
      if (motion.playState !== 'running' || motion.timeline !== document.timeline) continue
      try {
        motion.finish()
      } catch {
        /* It has no end. */
      }
    }
  }

  /** Scrolls through once, so content that loads on sight is there before the first picture. */
  async function warmUp() {
    const step = viewHeight()
    for (let i = 1; i <= 40 && i * step < scroller.scrollHeight; i++) {
      scroller.scrollTo(0, i * step)
      await wait(70)
    }
    scroller.scrollTo(0, 0)
    await imagesReady(3000)
  }

  /**
   * Pinned elements would repeat in every picture. Sticky ones go back to
   * their place in the page. Fixed ones show once: headers in the first
   * picture, bars at the bottom in the last. Ones that fill the window are
   * backdrops and stay.
   */
  function settlePinned(first, last) {
    rollBack(pinned)
    for (const el of everyElement()) {
      const { position } = getComputedStyle(el)
      if (position === 'sticky') override(el, IN_PLACE, pinned)
      if (position !== 'fixed') continue
      const box = el.getBoundingClientRect()
      if (box.width * box.height > innerWidth * innerHeight * 0.8) continue
      const visible = box.top < innerHeight * 0.4 ? first : last
      if (!visible) override(el, { opacity: '0', transition: 'none' }, pinned)
    }
  }

  return {
    async prepare({ unroll }) {
      const before = [scrollX, scrollY]
      override(document.documentElement, { 'scroll-behavior': 'auto', 'scrollbar-width': 'none' })
      scroller = unroll ? findScroller() : document.scrollingElement
      if (!isDocument()) {
        const top = scroller.scrollTop
        const pane = scroller
        undo.push(() => pane.scrollTo(0, top))
        override(pane, { 'scroll-behavior': 'auto', 'scrollbar-width': 'none' })
      }
      undo.push(() => scrollTo(...before))
      if (unroll) {
        await warmUp()
        settlePinned(true, false)
      }
      await frames(2)
      if (unroll) finishMotion()
      const box = isDocument() ? { left: 0, top: 0 } : scroller.getBoundingClientRect()
      return {
        width: innerWidth,
        height: innerHeight,
        density: devicePixelRatio,
        /** Height of the unrolled page. */
        total: innerHeight + scroller.scrollHeight - viewHeight(),
        pane: {
          x: Math.max(0, box.left),
          y: Math.max(0, box.top),
          width: isDocument() ? innerWidth : scroller.clientWidth,
          height: viewHeight(),
        },
      }
    },

    /** Moves to a scroll offset and returns where the page ended up. */
    async scroll({ to, first, last }) {
      scroller.scrollTo(0, to)
      // Headers often turn into pinned ones only after the page has moved.
      await frames(2)
      settlePinned(first, last)
      await imagesReady(800)
      finishMotion()
      await frames(2)
      return scroller.scrollTop
    },

    /**
     * Lets the person point at an element. What lies under the pointer is the innermost one, so the arrow keys walk
     * outwards and back. Resolves to false when they press Escape.
     */
    pick() {
      const host = document.createElement('div')
      const root = host.attachShadow({ mode: 'closed' })
      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none'
      root.innerHTML = `<style>
        div { position: fixed; box-shadow: 0 0 0 2px #fff, 0 0 0 3px #000a, 0 0 0 100vmax #0006; border-radius: 2px }
        p { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); margin: 0; padding: 9px 14px;
          border-radius: 7px; background: #1d1d1f; color: #ededee; font: 500 13px/1.3 system-ui, sans-serif;
          box-shadow: 0 0 0 1px #ffffff1f, 0 12px 40px #000a }
      </style><div hidden></div><p>Click an element to capture it. Arrow up takes the one around it, Escape cancels.</p>`
      const frame = root.querySelector('div')
      document.documentElement.append(host)
      // The keys are for this now, and not for the address bar.
      focus()
      return new Promise((ok) => {
        /** Elements under the pointer from the inside out, without those that look the same as the one before. */
        let around = []
        let level = 0
        const show = () => {
          if (!around.length) return
          frame.hidden = false
          for (const [side, value] of Object.entries(around[level].box)) frame.style[side] = `${value}px`
        }
        // The page must not react to what picks.
        const swallow = (e) => {
          e.preventDefault()
          e.stopImmediatePropagation()
        }
        const listeners = {
          mousemove(e) {
            // A hand moves a little when it clicks. What was chosen with the keys stays until the pointer leaves it.
            const chosen = level && around[level].el
            around = []
            for (const el of e.composedPath()) {
              if (!(el instanceof Element)) continue
              const { left, top, width, height } = el.getBoundingClientRect()
              const box = { left, top, width, height }
              if (JSON.stringify(box) !== JSON.stringify(around.at(-1)?.box)) around.push({ el, box })
            }
            level = Math.max(0, around.findIndex(({ el }) => el === chosen))
            show()
          },
          click(e) {
            swallow(e)
            if (around.length) finish(around[level].el)
          },
          keydown(e) {
            const step = { ArrowUp: 1, ArrowDown: -1 }[e.key]
            if (e.key !== 'Escape' && !step) return
            swallow(e)
            if (!step) return finish(null)
            level = Math.max(0, Math.min(around.length - 1, level + step))
            show()
          },
        }
        const quiet = ['mousedown', 'mouseup', 'pointerdown', 'pointerup']
        const finish = (el) => {
          for (const [type, fn] of Object.entries(listeners)) removeEventListener(type, fn, true)
          for (const type of quiet) removeEventListener(type, swallow, true)
          host.remove()
          picked = el
          ok(!!el)
        }
        for (const [type, fn] of Object.entries(listeners)) addEventListener(type, fn, true)
        for (const type of quiet) addEventListener(type, swallow, true)
      })
    },

    /** Brings the picked element into view and tells whether one picture can hold it. */
    async reveal() {
      picked.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      for (const el of everyElement()) {
        const { position } = getComputedStyle(el)
        if ((position === 'fixed' || position === 'sticky') && !el.contains(picked) && !picked.contains(el))
          override(el, { opacity: '0', transition: 'none' })
      }
      await imagesReady(1500)
      await frames(2)
      finishMotion()
      await frames(2)
      return this.locate()
    },

    /** Where the picked element is, in the window and in the unrolled page. */
    locate() {
      const { left, top, width, height } = picked.getBoundingClientRect()
      const row = top + (isDocument() || scroller.contains(picked) ? scroller.scrollTop : 0)
      return { x: left, y: top, row, width, height, fits: height <= innerHeight && top >= 0 }
    },

    restore() {
      rollBack(pinned)
      rollBack(undo)
      picked = null
    },
  }
})()
