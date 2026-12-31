import { SIZES, captures, editorUrl, explain, getStatus, originPattern, setStatus } from './shared.js'

const $ = (id) => document.getElementById(id)
const tell = (action, more = {}) => chrome.runtime.sendMessage({ to: 'background', do: action, ...more })

const activeTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]

/** Why the page in front cannot be captured, or nothing. Better known before a button is pressed than after. */
async function refusal() {
  const target = { tabId: (await activeTab()).id }
  const ask = chrome.scripting.executeScript({ target, func: () => {}, injectImmediately: true })
  return ask.then(
    () => '',
    (error) => explain(error.message),
  )
}

/** Where captures go, and whether Chrome lets them. */
async function editorAccess() {
  const url = await editorUrl()
  const origin = originPattern(url)
  return { origin, host: new URL(url).host, allowed: await chrome.permissions.contains({ origins: [origin] }) }
}

/* ------------------------------------------------------------------- view */

function clock(since) {
  const seconds = Math.floor((Date.now() - since) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const urls = []

function thumbnail({ id, name, type, blob }) {
  const url = URL.createObjectURL(blob)
  urls.push(url)
  const item = document.createElement('li')
  const picture = document.createElement(type.startsWith('video/') ? 'video' : 'img')
  picture.src = url
  if (picture instanceof HTMLImageElement) picture.alt = name
  else picture.muted = true
  picture.title = name
  const remove = document.createElement('button')
  remove.textContent = '\u00d7'
  remove.setAttribute('aria-label', `Remove ${name}`)
  remove.onclick = async () => {
    await captures.remove(id)
    tell('updateBadge')
    render()
  }
  item.append(picture, remove)
  return item
}

let ticking = 0
let refused = ''

async function render() {
  const { busy, capturing, error, recording } = await getStatus()
  const all = await captures.all()
  const problem = error || (recording ? '' : refused)
  $('error').hidden = !problem
  $('error').textContent = problem
  $('working').hidden = !busy
  $('busy').textContent = busy
  $('cancel').hidden = !capturing
  $('recording').hidden = !recording
  $('capture').hidden = !!recording
  for (const el of $('capture').querySelectorAll('button')) el.disabled = !!(busy || refused)
  for (const id of ['open', 'save', 'clear']) $(id).disabled = !!busy
  $('tray').hidden = !all.length

  clearInterval(ticking)
  if (recording) {
    const tick = () => ($('elapsed').textContent = clock(recording))
    tick()
    ticking = setInterval(tick, 500)
  }
  for (const url of urls.splice(0)) URL.revokeObjectURL(url)
  $('captures').replaceChildren(...all.map(thumbnail))
  const { host, allowed } = await editorAccess()
  $('where').textContent = allowed ? `Opens on ${host}` : `Opens on ${host}. Chrome asks for access first: choose Allow.`
}

/* ---------------------------------------------------------------- actions */

for (const button of document.querySelectorAll('[data-mode]')) {
  button.onclick = async () => {
    const { mode } = button.dataset
    tell('takePicture', { tabId: (await activeTab()).id, mode, size: $('size').value })
    // The page needs the pointer to pick an element.
    if (mode === 'element') window.close()
  }
}

$('cancel').onclick = () => {
  $('busy').textContent = 'Stopping'
  tell('cancelPicture')
}

$('record').onclick = async () => {
  await tell('startRecording', { tabId: (await activeTab()).id, sound: $('sound').checked })
  window.close()
}

$('stop').onclick = () => {
  setStatus({ busy: 'Saving recording' })
  chrome.runtime.sendMessage({ to: 'recorder', do: 'stop' })
}

$('open').onclick = async () => {
  const { origin, host, allowed } = await editorAccess()
  if (allowed) tell('openInPackshot')
  else tell('askAndOpen', { origin, host })
}

$('save').onclick = async () => {
  for (const { name, blob } of await captures.all()) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = name
    link.click()
  }
}

$('clear').onclick = async () => {
  await captures.clear()
  tell('updateBadge')
  render()
}

$('settings').onclick = () => chrome.runtime.openOptionsPage()

/* ---------------------------------------------------------------- startup */

for (const [value, { label, width, height }] of Object.entries(SIZES)) {
  $('size').append(new Option(`${label}, ${width} \u00d7 ${height}`, value))
}
const choices = await chrome.storage.local.get({ size: '', sound: false })
$('size').value = choices.size
$('sound').checked = choices.sound
$('size').onchange = () => chrome.storage.local.set({ size: $('size').value })
$('sound').onchange = () => chrome.storage.local.set({ sound: $('sound').checked })

chrome.storage.session.onChanged.addListener(render)
// Starts the background script in case Chrome ended it in the middle of something, which nobody would take back otherwise.
tell('updateBadge')
render()
refused = await refusal()
if (refused) render()
