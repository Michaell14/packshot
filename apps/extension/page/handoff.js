/**
 * Runs in the editor tab. Collects captures from the extension and passes them
 * to the page, which shares this window but not this script's scope.
 *
 * The page is only given data after it answers a random nonce, messages are
 * addressed to the editor's exact origin, and answers must come from this very
 * window.
 */
if (!globalThis.packshotHandoff) {
  globalThis.packshotHandoff = true
  const CHANNEL = 'packshot-handoff'

  /** Waits for one step of the conversation, repeating `ask` until it arrives. */
  const answerTo = (nonce, step, timeout, ask) =>
    new Promise((ok, fail) => {
      const stop = () => {
        clearInterval(repeat)
        clearTimeout(limit)
        window.removeEventListener('message', receive)
      }
      const receive = (event) => {
        if (event.source !== window || event.origin !== location.origin) return
        const data = event.data
        if (data?.channel !== CHANNEL || data.nonce !== nonce || data.step !== step) return
        stop()
        ok(data)
      }
      window.addEventListener('message', receive)
      const repeat = setInterval(() => ask?.(), 300)
      const limit = setTimeout(() => {
        stop()
        fail(new Error('Packshot did not answer. Is the editor address right?'))
      }, timeout)
      ask?.()
    })

  const deliver = async (sent) => {
    const files = sent.map(({ pieces, ...facts }) => ({ ...facts, buffer: new Blob(pieces, { type: facts.type }) }))
    const nonce = crypto.randomUUID()
    const post = (step, more) => window.postMessage({ channel: CHANNEL, step, nonce, ...more }, location.origin)
    // The editor may still be loading its first project.
    await answerTo(nonce, 'ready', 30_000, () => post('hello'))
    // Storing a long recording takes a while on a slow disk. A page that goes away ends the connection anyway.
    const done = answerTo(nonce, 'done', 600_000)
    post('files', { files })
    return done
  }

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'handoff' || port.sender?.id !== chrome.runtime.id) return
    const files = []
    let trusted = false
    let failed = false
    const take = async (message) => {
      if (message.step === 'begin') trusted = message.origin === location.origin
      if (!trusted) throw new Error('The editor moved to another address.')
      if (message.step === 'file') {
        const { name, type, density } = message
        files.push({ name, type, density, pieces: [] })
      }
      if (message.step === 'data') {
        const text = atob(message.data)
        const bytes = new Uint8Array(text.length)
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
        // Chrome can move blobs to disk. A long recording does not fit in memory as one buffer.
        files.at(-1).pieces.push(new Blob([bytes]))
      }
      if (message.step === 'end') {
        // Chrome ends the extension's own script when it hears nothing for half a minute.
        const alive = setInterval(() => port.postMessage({ step: 'storing' }), 10_000)
        const { count } = await deliver(files).finally(() => clearInterval(alive))
        port.postMessage({ count })
      }
    }
    port.onMessage.addListener(async (message) => {
      // After a failure the rest would arrive with holes in it.
      if (failed) return
      try {
        await take(message)
      } catch (error) {
        failed = true
        port.postMessage({ error: error.message })
      }
    })
  })
}
