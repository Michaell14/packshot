/** What a picture from the clipboard is called. */
export const PASTED = 'Pasted image.png'

/** Clipboard pictures all arrive as "image.png". */
export const named = (file: File) => (file.name === 'image.png' ? new File([file], PASTED, { type: file.type }) : file)
