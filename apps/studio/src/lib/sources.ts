/** Files that ship with the app. No scheme, no host, no segments made of dots, nothing to decode. */
const BUNDLED = /^\/?(samples|textures)(\/(?!\.+(\/|$))[\w. -]+)+$/

/** Whether an asset address from a project or template may be followed. */
export const isBundled = (src: string) => BUNDLED.test(src)
