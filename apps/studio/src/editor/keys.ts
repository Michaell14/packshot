/** Keys the way the keyboard in front of the person prints them. */

const mac = /Mac|iP(hone|ad)/.test(navigator.platform)
const SYMBOLS: Record<string, string> = {
  mod: mac ? '⌘' : 'Ctrl',
  shift: mac ? '⇧' : 'Shift',
  alt: mac ? '⌥' : 'Alt',
  arrows: 'Arrows',
  left: '←',
  right: '→',
  up: '↑',
  down: '↓',
  home: 'Home',
  end: 'End',
  pageup: 'Page Up',
  pagedown: 'Page Down',
  enter: 'Enter',
  space: 'Space',
  escape: 'Esc',
  backspace: mac ? '⌫' : 'Backspace',
  delete: 'Delete',
}

/** "mod+z" as ⌘Z or Ctrl Z. */
export function printKeys(keys: string): string {
  // The plus key would be taken for the sign between two keys.
  if (keys === '+') return keys
  return keys
    .split('+')
    .map((k) => SYMBOLS[k] ?? k.toUpperCase())
    .join(mac ? '' : ' ')
}
