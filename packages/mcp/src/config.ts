import { randomBytes } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DEFAULT_EDITOR } from '@packshot/core'

/** Filled in from package.json at build time. */
declare const PACKAGE_VERSION: string

export const VERSION = PACKAGE_VERSION

export interface Config {
  /** First port to try. */
  port: number
  /** Editor page that pairing links point to. */
  editor: string
  /** Origins allowed besides localhost. */
  origins: string[]
  /** Relative paths start here, and exports never leave it. */
  dir: string
  token: string
  /** Seconds without a sign of life before a request is given up. */
  patience: number
}

/** Desktop apps start servers in `/` or a system folder, where nobody looks for an export. */
function workingDir(cwd: string): string {
  if (dirname(cwd) !== cwd && !/[\\/]system32$/i.test(cwd)) return cwd
  const downloads = join(homedir(), 'Downloads')
  return existsSync(downloads) ? downloads : homedir()
}

function chosenDir(path: string): string {
  const dir = resolve(path)
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`PACKSHOT_DIR is "${path}", expected a folder that exists.`)
  return dir
}

const origin = (url: string) => {
  try {
    return new URL(url).origin
  } catch {
    throw new Error(`"${url}" is not a URL. PACKSHOT_EDITOR and PACKSHOT_ORIGINS need full URLs, https included.`)
  }
}

/** Browsers let a tab that has been hidden for a while do something once a minute, and it has to get a word in. */
const PATIENCE = 90

/** A day. Timers cannot count much further, and fire at once when asked to. */
const LONGEST_PATIENCE = 86_400

/** An empty setting counts as none: that is how some clients write down a field left blank. */
export function readConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): Config {
  const port = Number(env.PACKSHOT_PORT || 7421)
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(`PACKSHOT_PORT is "${env.PACKSHOT_PORT}", expected a port between 1 and 65535.`)
  const patience = Number(env.PACKSHOT_TIMEOUT || PATIENCE)
  if (!(patience > 0 && patience <= LONGEST_PATIENCE))
    throw new Error(`PACKSHOT_TIMEOUT is "${env.PACKSHOT_TIMEOUT}", expected seconds as a number up to ${LONGEST_PATIENCE}.`)
  const editor = env.PACKSHOT_EDITOR || DEFAULT_EDITOR
  const extra = (env.PACKSHOT_ORIGINS ?? '').split(/[\s,]+/).filter(Boolean)
  return {
    port,
    editor,
    origins: [...new Set([editor, ...extra].map(origin))],
    dir: env.PACKSHOT_DIR ? chosenDir(env.PACKSHOT_DIR) : workingDir(cwd),
    token: randomBytes(16).toString('base64url'),
    patience,
  }
}
