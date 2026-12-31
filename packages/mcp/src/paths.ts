import { isAbsolute, relative, sep } from 'node:path'

export const inside = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** Linux folders on the same Windows computer. They only look like a network. */
const WSL = /^\\\\wsl(\.localhost|\$)\\\w/i

/**
 * Keeps paths an AI picked away from other computers. Windows signs in to the
 * host named by a path as soon as anything touches it, and what it sends there
 * is enough to attack the password. Folders the person chose are fine.
 *
 * Expects a resolved path. Outside Windows none of them starts with two slashes.
 */
export function refuseNetwork(path: string, ...chosen: string[]) {
  if (!/^[\\/]{2}/.test(path) || WSL.test(path) || chosen.some((dir) => inside(dir, path))) return
  throw new Error(`"${path}" is on another computer. Use a drive letter mapped to it, or a copy in ${chosen[0]}.`)
}
