import { cancel, capture } from './capture.js'
import { SIZES, captures, editorUrl, explain, getStatus, originPattern, setStatus } from './shared.js'

const IDLE = { busy: '', capturing: false }

/* ----------------------------------------------------------------- badge */

/** Red means recording, as in the studio. A number says how many captures wait. */
async function updateBadge() {
  const { recording, busy } = await getStatus()
  const count = (await captures.all()).length
  await chrome.action.setBadgeBackgroundColor({ color: recording ? '#ff5a3c' : '#3a3a3d' })
  await chrome.action.setBadgeTextColor({ color: '#ffffff' })
  await chrome.action.setBadgeText({ text: recording ? 'REC' : busy ? '...' : count ? String(count) : '' })
}

/** Brings the popup back after a capture that closed it. Older versions of Chrome only show the badge. */
async function showResult() {
  await updateBadge()
  await chrome.action.openPopup?.().catch(() => {})
}

async function report({ message }) {
  await setStatus({ error: explain(message), ...IDLE })
  await showResult()
}

/* --------------------------------------------------------------- pictures */

const nameOf = (tab) => (tab.title || new URL(tab.url).hostname).replace(/[\s\\/:*?"<>|]+/g, ' ').trim().slice(0, 60)

async function takePicture({ tabId, mode, size }) {
  const tab = await chrome.tabs.get(tabId)
  await setStatus({ busy: mode === 'element' ? 'Click an element on the page' : 'Capturing', error: '' })
  await updateBadge()
  const onProgress = (i, n) =>
    setStatus({ busy: n > 1 ? `Capturing part ${i + 1} of ${n}` : 'Capturing', capturing: true })
  const result = await capture(tab, mode, SIZES[size], onProgress)
  if (result) await captures.add({ name: `${nameOf(tab)}.png`, type: 'image/png', ...result.picture })
  const subject = mode === 'element' ? 'The element' : 'This page'
  const error = result?.shortened ? `${subject} is longer than one picture can hold. The top part was captured.` : ''
  await setStatus({ ...IDLE, error })
  await showResult()
}

const cancelPicture = async () => cancel()

/* -------------------------------------------------------------- recording */

/** Only a page can use MediaRecorder, so an invisible one does the recording. */
async function startRecording({ tabId, sound }) {
  const tab = await chrome.tabs.get(tabId)
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => ({ width: innerWidth * devicePixelRatio, height: innerHeight * devicePixelRatio }),
  })
  if (!(await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA'],
      justification: 'Record the tab you chose.',
    })
  }
  const request = { to: 'recorder', do: 'start', streamId, sound, name: nameOf(tab), ...result }
  const answer = await chrome.runtime.sendMessage(request)
  if (answer?.error) throw new Error(answer.error)
  await setStatus({ recording: Date.now(), error: '' })
  await updateBadge()
}

async function finishRecording({ error }) {
  await chrome.offscreen.closeDocument().catch(() => {})
  await setStatus({ recording: 0, busy: '', error: error ?? '' })
  await showResult()
}

/* --------------------------------------------------------------- hand-off */

const CHUNK = 3 * 1024 * 1024

function toBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))

async function loaded(tabId) {
  for (;;) {
    const tab = await chrome.tabs.get(tabId)
    if (tab.status === 'complete') return tab
    await wait(150)
  }
}

/** Whether the page in a tab could be given the script that takes captures. */
const enter = (tabId) =>
  chrome.scripting.executeScript({ target: { tabId }, files: ['page/handoff.js'] }).then(
    () => true,
    () => false,
  )

/** The editor tab used last, or a new one, ready to take captures. */
async function editorTab(url) {
  const open = (await chrome.tabs.query({ url: originPattern(url) })).filter((t) => t.url?.startsWith(url))
  const [recent] = open.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))
  const tab = recent ?? (await chrome.tabs.create({ url }))
  await chrome.tabs.update(tab.id, { active: true })
  await chrome.windows.update(tab.windowId, { focused: true })
  for (let again = false; ; again = true) {
    const { url: reached } = await loaded(tab.id)
    // A sign-in page or a redirect must not receive the captures.
    if (!reached?.startsWith(url)) throw new Error('The editor address leads somewhere else. Check it in the settings.')
    if (await enter(tab.id)) return tab.id
    if (again) break
    // Chrome shows a page of its own where nothing answers, and keeps it when Packshot is started later.
    await chrome.tabs.reload(tab.id)
    await wait(300)
  }
  throw new Error(`Nothing answers at ${new URL(url).host}. Check your connection, or start Packshot if it runs on your computer. The settings have the address.`)
}

/** Sends every waiting capture to the editor and clears them once it has them all. */
async function openInPackshot() {
  await setStatus({ error: '', busy: 'Opening Packshot' })
  const url = await editorUrl()
  const files = await captures.all()
  const port = chrome.tabs.connect(await editorTab(url), { name: 'handoff', frameId: 0 })
  const answer = new Promise((ok, fail) => {
    port.onMessage.addListener((m) => {
      if (m.error) fail(new Error(m.error))
      else if ('count' in m) ok(m)
    })
    port.onDisconnect.addListener(() => fail(new Error('The editor was closed before the captures arrived.')))
  })
  const send = async () => {
    port.postMessage({ step: 'begin', origin: new URL(url).origin })
    // Messages between extension and page are text with a size limit, hence the pieces.
    for (const { name, type, blob, density } of files) {
      port.postMessage({ step: 'file', name, type, density })
      for (let at = 0; at < blob.size; at += CHUNK) {
        const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer())
        port.postMessage({ step: 'data', data: toBase64(bytes) })
      }
    }
    port.postMessage({ step: 'end' })
    return answer
  }
  // A failure is answered at once, however much there is left to send.
  const { count } = await Promise.race([answer, send()]).finally(() => port.disconnect())
  // The editor leaves out what it cannot read, and these may be the only copies. It knows files it has seen before.
  if (count !== files.length) throw new Error('Packshot could not take every capture. They are still here.')
  for (const { id } of files) await captures.remove(id)
  await setStatus({ busy: '' })
  await updateBadge()
}

/**
 * Asks for access to the editor before the first hand-off. The popup cannot do that: Chrome's question closes it, and
 * then nobody hears a no. Chrome only asks right after a press on a button, so nothing may come before the request.
 */
async function askAndOpen({ origin, host }) {
  if (await chrome.permissions.request({ origins: [origin] })) return openInPackshot()
  const again = 'Press Open in Packshot again and choose Allow, or save them and drop the files on the editor.'
  throw new Error(`Without access to ${host} the captures stay here. ${again}`)
}

/* ----------------------------------------------------------------- wiring */

const actions = { takePicture, cancelPicture, startRecording, finishRecording, askAndOpen, openInPackshot, updateBadge }

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.to !== 'background' || sender.id !== chrome.runtime.id) return
  actions[message.do]?.(message).catch(report)
})

// Work does not survive the end of this script, so a fresh start has nothing in progress.
setStatus(IDLE).then(updateBadge)
