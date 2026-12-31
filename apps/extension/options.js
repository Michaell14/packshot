import { EDITORS, editorUrl, originPattern, parseEditorUrl } from './shared.js'

const form = document.getElementById('form')
const other = document.getElementById('other')
const status = document.getElementById('status')

const show = () => {
  other.hidden = form.editor.value !== 'other'
  status.textContent = ''
}

const current = await editorUrl()
const known = Object.keys(EDITORS).find((key) => EDITORS[key] === current)
form.editor.value = known ?? 'other'
document.getElementById('web').hidden = !EDITORS.web
for (const input of form.editor) if (EDITORS[input.value]) input.parentElement.querySelector('small').textContent = EDITORS[input.value]
if (!known) other.value = current
show()
form.onchange = show

form.onsubmit = async (event) => {
  event.preventDefault()
  const url = EDITORS[form.editor.value] ?? parseEditorUrl(other.value)
  if (!url) {
    status.textContent = 'Enter a full https address.'
    return
  }
  const granted = await chrome.permissions.request({ origins: [originPattern(url)] })
  await chrome.storage.local.set({ editor: url })
  status.textContent = granted ? 'Saved' : 'Saved. Chrome will ask for access when you open a capture.'
  // Access to an address that is no longer used is given back.
  const { origins = [] } = await chrome.permissions.getAll()
  const unused = origins.filter((o) => o !== originPattern(url))
  if (unused.length) await chrome.permissions.remove({ origins: unused }).catch(() => {})
}
