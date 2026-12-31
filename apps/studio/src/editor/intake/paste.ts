import { PASTED, named } from '@/lib/pasted'
import { takeAddress, takeFiles } from './place'

/** Whether what is pasted goes into a field. One that is only read, such as the project's name after Enter, takes nothing. */
const editable = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !(el as HTMLInputElement).readOnly))

/** Safari and its relatives, on Linux too. */
const WEBKIT = navigator.vendor.startsWith('Apple')

/** The picture on the clipboard, for browsers whose paste event does not mention it. */
async function hiddenPicture(): Promise<File[]> {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((t) => t.startsWith('image/'))
    if (type) return [new File([await item.getType(type)], PASTED, { type })]
  }
  return []
}

/** Takes pictures, files and addresses from the clipboard. */
export function paste(e: ClipboardEvent) {
  if (e.defaultPrevented || !e.clipboardData) return
  const { files, types } = e.clipboardData
  const text = e.clipboardData.getData('text/plain').trim()
  // Office apps put a picture of the words beside them, and in a field the words are meant. The names of copied files are
  // no words, though the Finder hands them over like that.
  if (editable(e.target) && text && ![...files].some((file) => text.includes(file.name))) return
  if (files.length) {
    e.preventDefault()
    void takeFiles([...files].map(named))
    return
  }
  // WebKitGTK leaves pictures out of the event. It lets the clipboard be read for as long as the event lasts, so nothing
  // may come before that. Every other browser would ask the person first, and has nothing to add.
  if (WEBKIT && !types.includes('text/plain')) {
    void hiddenPicture().then(
      (found) => found.length && takeFiles(found),
      () => {},
    )
    return
  }
  if (!/^https?:\/\/\S+$/.test(text)) return
  e.preventDefault()
  void takeAddress(text)
}
