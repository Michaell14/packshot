import { type Asset, type Project, applyTemplate, createId, templateById, usedAssets } from '@packshot/core'
import { Inflate, deflateSync, strFromU8, strToU8 } from 'fflate'
import { PlainError } from './notices'
import { parseProject } from './project-file'

/**
 * Addresses that open a project: `#open=<template id>` and `#project=<data>`,
 * where the data is the project as JSON, deflated, in URL-safe base64.
 *
 * Anyone can write such an address, so it is read like a file from a stranger.
 * Media never travels in a link. Only files that ship with the app are kept.
 */

const LIMITS = { encoded: 400_000, json: 4_000_000 }
const DAMAGED = 'That link is damaged. Copy it again and make sure it is complete.'

function encode(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const decode = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** Unpacks piece by piece, so a small link cannot fill the memory. */
function inflate(bytes: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = []
  let size = 0
  let done = false
  const stream = new Inflate((part, final) => {
    size += part.length
    if (size > LIMITS.json) throw new PlainError('That link holds more than Packshot can open.')
    parts.push(part)
    done = final
  })
  for (let i = 0; i < bytes.length; i += 1024) stream.push(bytes.subarray(i, i + 1024), i + 1024 >= bytes.length)
  if (!done) throw new PlainError(DAMAGED)
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** The part of an address after `#` that opens this project somewhere else. */
export const projectHash = (project: Project) =>
  `#project=${encode(deflateSync(strToU8(JSON.stringify({ ...project, assets: usedAssets(project) })), { level: 9 }))}`

/** Files of the person's own that a project shows. They stay in this browser, so a link to it would arrive without them. */
export const privateFiles = (project: Project): Asset[] => usedAssets(project).filter((a) => !a.src)

/** An address that opens this project on `page`. */
export function projectLink(project: Project, page: string): string {
  const hash = projectHash(project)
  if (hash.length > LIMITS.encoded) throw new PlainError('This project is too large for a link. Save a file and send that.')
  return page.replace(/[?#].*$/s, '') + hash
}

/** The project an address asks for, always as a new one. Null when it asks for none. */
export function projectFromHash(hash: string): Project | null {
  const [, kind, value] = /^#(open|project)=(.*)$/s.exec(hash) ?? []
  if (kind === 'open') {
    const template = templateById(value)
    if (!template) throw new PlainError('That template is not in this version of Packshot.')
    return applyTemplate(template)
  }
  if (kind !== 'project') return null
  if (value.length > LIMITS.encoded) throw new PlainError('That link holds more than Packshot can open.')
  try {
    return { ...parseProject(JSON.parse(strFromU8(inflate(decode(value))))), id: createId('prj') }
  } catch (error) {
    throw error instanceof PlainError ? error : new PlainError(DAMAGED)
  }
}
