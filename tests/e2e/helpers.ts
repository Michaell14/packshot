import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { type Download, type Page, expect as impatient } from '@playwright/test'
import { patience } from './patience'

/** A page can be busy drawing for seconds on end. */
export const expect = impatient.configure({ timeout: 25_000 * patience })

/** Screens and recordings that ship with the studio. */
export const SAMPLES = resolve(import.meta.dirname, '../../apps/studio/public/samples')

/**
 * Prepares a page for a machine without a graphics card, before it opens. Files arrive as ordinary downloads instead of
 * asking where to save, and films come out smaller than the dialog offers, because every pixel is drawn by the processor.
 */
export async function lightweight(page: Page, shortSide = 180) {
  // Small enough to be quick, wide enough for both panels and the timeline.
  await page.setViewportSize({ width: 1024, height: 640 })
  await page.addInitScript((size) => {
    Reflect.deleteProperty(window, 'showSaveFilePicker')
    Reflect.deleteProperty(window, 'showDirectoryPicker')
    const video = { size: String(size), fps: '24', samples: '1' }
    localStorage.setItem('packshot:export', JSON.stringify({ video }))
  }, shortSide)
}

/** Opens the editor and waits until it can be used. */
export async function openEditor(page: Page, address = '/editor/') {
  await page.goto(address)
  await expect(page.getByRole('application', { name: /^Picture/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled()
}

/** Lets go of files over the middle of the window, as from a folder on the desktop. */
export async function dropFiles(page: Page, paths: string[], type: string) {
  const read = async (path: string) => ({ data: (await readFile(path)).toString('base64'), name: basename(path), type })
  const dataTransfer = await page.evaluateHandle((files) => {
    const transfer = new DataTransfer()
    for (const { data, name, type } of files)
      transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }))
    return transfer
  }, await Promise.all(paths.map(read)))
  for (const event of ['dragenter', 'dragover', 'drop']) await page.dispatchEvent('main', event, { dataTransfer })
}

export const dropFile = (page: Page, path: string, type: string) => dropFiles(page, [path], type)

/** A click track as a WAV file: silence with a sharp tick at each of the given seconds. */
export function clickTrack(seconds: number, ticks: number[], rate = 48_000): Buffer {
  const samples = Math.round(seconds * rate)
  const wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(36 + samples * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(samples * 2, 40)
  for (const tick of ticks) {
    const from = Math.round(tick * rate)
    for (let i = 0; i < rate / 20 && from + i < samples; i++) {
      const loud = Math.exp(-i / (rate / 200)) * Math.cos((i / rate) * 2 * Math.PI * 1500)
      wav.writeInt16LE(Math.round(loud * 26_000), 44 + (from + i) * 2)
    }
  }
  return wav
}

/** What somebody sees and hears who plays a film. */
export interface Film {
  width: number
  height: number
  duration: number
  /** The picture at each moment asked for, as 32 by 32 shades of grey. */
  pictures: number[][]
  /** Seconds at which the sound suddenly gets loud. */
  beats: number[]
}

/** Plays a finished film in a page of its own and looks at it at each of the given moments. */
export async function watch(page: Page, film: Download | string, moments: number[]): Promise<Film> {
  const path = typeof film === 'string' ? film : await film.path()
  const name = typeof film === 'string' ? film : film.suggestedFilename()
  const data = (await readFile(path)).toString('base64')
  const room = await page.context().newPage()
  const seen = await room.evaluate(
    async ({ data, type, moments }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const video = document.createElement('video')
      video.muted = true
      // The event for a finished seek can come before the picture does. This waits for what is really on show.
      const shown = () =>
        new Promise((ok, fail) => {
          video.requestVideoFrameCallback(ok)
          video.addEventListener('error', () => fail(new Error(video.error?.message)), { once: true })
        })
      const opening = shown()
      video.src = URL.createObjectURL(new Blob([bytes], { type }))
      await opening

      const canvas = new OffscreenCanvas(32, 32)
      const g = canvas.getContext('2d', { willReadFrequently: true })!
      const pictures: number[][] = []
      for (const moment of moments) {
        const there = shown()
        video.currentTime = moment
        await there
        g.drawImage(video, 0, 0, 32, 32)
        const { data: rgba } = g.getImageData(0, 0, 32, 32)
        pictures.push(Array.from({ length: 1024 }, (_, i) => (rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2]) / 3))
      }

      const rate = 48_000
      const sound = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes.buffer).catch(() => null)
      const beats: number[] = []
      sound?.getChannelData(0).forEach((v, i) => {
        if (Math.abs(v) > 0.2 && i / rate - (beats.at(-1) ?? -1) > 0.1) beats.push(i / rate)
      })
      return { width: video.videoWidth, height: video.videoHeight, duration: video.duration, pictures, beats }
    },
    { data, type: name.endsWith('.webm') ? 'video/webm' : 'video/mp4', moments },
  )
  await room.close()
  return seen
}

/** How far two pictures are apart, from 0 for the same to 255. */
export const apart = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length

const MCP = resolve(import.meta.dirname, '../../packages/mcp')

/** The real MCP server, built and started the way an AI tool does it, with a working folder of its own. */
export async function startServer(editor: string) {
  execFileSync(process.execPath, ['build.mjs'], { cwd: MCP })
  const folder = await mkdtemp(join(tmpdir(), 'packshot-e2e-'))
  const env = { PATH: process.env.PATH!, PACKSHOT_EDITOR: editor, PACKSHOT_PORT: String(7700 + (process.pid % 200)) }
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(MCP, 'dist/index.js')], cwd: folder, env })
  const client = new Client({ name: 'e2e', version: '1.0.0' })
  await client.connect(transport)
  return {
    folder,
    /** Calls a tool and returns what it says. Fails with its words when it refuses. */
    async call(name: string, args: Record<string, unknown> = {}): Promise<string> {
      const result = (await client.callTool({ name, arguments: args }, undefined, { timeout: 240_000 })) as CallToolResult
      const said = result.content.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
      if (result.isError) throw new Error(`${name}: ${said}`)
      return said
    },
    async stop() {
      await client.close()
      await rm(folder, { recursive: true, force: true })
    },
  }
}
