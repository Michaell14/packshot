import { extname } from 'node:path'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  EmptyResultSchema,
  ListToolsRequestSchema,
  type ServerNotification,
  type ServerRequest,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { COMMANDS, type Command, type CommandIds, createProject, parseInput, runCommand } from '@packshot/core'
import { z } from 'zod'
import type { EditorBridge } from './bridge'
import type { Config } from './config'
import { INSTRUCTIONS } from './guide'
import { UnreachableError } from './download'
import { isFileName, loadMedia, wrongType } from './media'
import { type Output, createOutput } from './output'

type Extra = RequestHandlerExtra<ServerRequest, ServerNotification>

/** What to write, and where. */
interface Target {
  path?: string
  overwrite?: boolean
  ratio?: string
  also?: string[]
  shot?: string
  shots?: string[]
}

interface StudioTool<S extends z.ZodObject = z.ZodObject> {
  name: string
  title: string
  description: string
  input: S
  /** Leaves the project and the disk alone. */
  reads?: boolean
  /** Can remove or replace something the person made. */
  destructive?: boolean
  /** Requests addresses the AI tool picks, which tells their servers whatever the address says. */
  online?: boolean
  run(input: z.output<S>, extra: Extra): Promise<CallToolResult>
}

const tool = <S extends z.ZodObject>(definition: StudioTool<S>) => definition as unknown as StudioTool

const text = (value: string, ids: CommandIds = {}): CallToolResult => {
  const known = Object.entries(ids).filter(([, id]) => id)
  const suffix = known.length ? `\nids: ${known.map(([kind, id]) => `${kind} ${id}`).join(', ')}` : ''
  return { content: [{ type: 'text', text: value + suffix }] }
}

/** Forwards progress, which also tells patient clients that a request is alive and what it waits for. */
function progress(extra: Extra) {
  const progressToken = extra._meta?.progressToken
  if (progressToken === undefined) return undefined
  return (value: number, message?: string) =>
    void extra.sendNotification({
      method: 'notifications/progress',
      params: { progressToken, progress: value, total: 1, message },
    })
}

/** Milliseconds a client gets to answer a ping. It is only made to wait for that once. */
const PATIENT = 5000

/**
 * Lets a client catch up on progress before it gets the result. One that finds both in the same read, as happens on a
 * busy computer, takes the result first and drops the rest. Once it has answered a ping it is past everything before.
 */
function caughtUp() {
  let answers = true
  return async ({ _meta, sendRequest, signal }: Extra) => {
    if (_meta?.progressToken === undefined || !answers || signal.aborted) return
    await sendRequest({ method: 'ping' }, EmptyResultSchema, { timeout: PATIENT, signal }).catch(() => {
      answers = signal.aborted
    })
  }
}

const at = {
  shot: z.string().optional().describe('Show this shot by itself: id, name or number. Defaults to the whole timeline.'),
  time: z
    .number()
    .min(0)
    .optional()
    .describe('Seconds, from the start of the shot when one is given, else of the video. Defaults to the start of that shot, or to the moment the person has open. Past the end it is the last picture, and the answer says so.'),
}

const RATIOS = z.enum(['16:9', '1:1', '4:5', '9:16', '4:5 closer', '4:5 whole', '9:16 closer', '9:16 whole'])

const ratio = {
  ratio: RATIOS.optional().describe(
    'Lay everything out for this format. The project keeps its own. In the tall ones a laptop, display or lying tablet may come so close that the far side of its page leaves the picture, and the answer says so. "closer" and "whole" decide that.',
  ),
}

const formats = {
  ...ratio,
  also: z
    .array(RATIOS)
    .max(8)
    .optional()
    .describe('Save these formats as well, for example to post in several places. Their names get the format added, like film-9x16.mp4 or film-9x16-whole.mp4.'),
}

const IMAGE = { png: ['.png'], jpeg: ['.jpg', '.jpeg'], webp: ['.webp'], avif: ['.avif'] }
const VIDEO = { mp4: ['.mp4'], webm: ['.webm'], gif: ['.gif'], png: ['.zip'] }

/** The format a file name asks for. Without a name it is the first one. */
function formatOf<F extends string>(formats: Record<F, string[]>, path: string | undefined, what: string): F {
  const all = Object.keys(formats) as F[]
  if (path === undefined) return all[0]
  const format = all.find((f) => formats[f].includes(extname(path).toLowerCase()))
  if (format) return format
  const known = Object.values<string[]>(formats).flat()
  throw new Error(`"${path}" does not say which format to use. End the name of ${what} in ${known.slice(0, -1).join(', ')} or ${known.at(-1)}.`)
}

/** Characters of a picture that every client passes on to its model. Claude Desktop refuses results beyond 1 MB. */
const MAX_PICTURE = 1_000_000

/** The editor chooses the size when nobody asks for one, and says it in its summary: "at 2 s, 960 x 600." */
const widthIn = (summary: string, asked = 960) => Number(/, (\d+) x \d+\./.exec(summary)?.[1] ?? asked)

/** "film.mp4" as "film-9x16.mp4". */
const nameWith = (name: string, part: string) => {
  const ext = extname(name)
  return `${name.slice(0, name.length - ext.length)}-${part}${ext}`
}

const nameIn = (name: string, ratio: string) => nameWith(name, ratio.replace(':', 'x').replace(' ', '-'))

/** What a shot was called in the call, as part of a file name. */
const nameOf = (shot: string) => shot.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'shot'

/** Pictures one answer holds at most. */
const MANY = 6

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')

export function createTools(bridge: EditorBridge, config: Config): StudioTool[] {
  const fromCommand = (command: Command): StudioTool => ({
    name: command.name,
    title: command.title,
    description: command.description,
    input: command.input,
    reads: command.reads,
    destructive: command.destructive,
    online: !!command.media,
    async run(input, extra) {
      if (command.offline && !bridge.connected)
        return text(runCommand(createProject(), command.name, input).summary)
      await bridge.ready()
      const source = command.media && typeof input.source === 'string' ? input.source : undefined
      const load = source ? loadMedia(source, command.media!, config.dir, extra.signal) : null
      let unreachable = ''
      // The editor then loads the address itself, as far as the site lets it.
      const file = await load?.catch((error) => {
        if (!(error instanceof UnreachableError)) throw error
        unreachable = error.message
        return null
      })
      try {
        const { summary, ids } = await bridge.request(
          { op: 'command', name: command.name, input: file ? { ...input, source: file.name } : input },
          { file: file ?? undefined, onProgress: progress(extra), signal: extra.signal },
        )
        return text(summary, ids)
      } catch (error) {
        const { message } = error as Error
        if (unreachable && !extra.signal.aborted)
          throw new Error(`${unreachable} The editor could not load it either: ${message} Save the file to disk and pass its path.`)
        // What looks like a file name was tried as one first.
        if (source && !file && isFileName(source) && message.startsWith(`"${source}" is not`))
          throw new Error(`There is no file "${source}" in ${config.dir}, and ${message}`)
        const wrong = source && !file && message.startsWith(`"${source}" is not`) ? wrongType(source, command.media!) : ''
        if (wrong) throw new Error(`${message} ${wrong}`)
        throw error
      } finally {
        await file?.close()
      }
    },
  })

  /** Exports go straight from the editor to disk, so length is no concern. */
  async function save(
    op: 'image' | 'video',
    extensions: string[],
    { path, overwrite, ratio, also = [], shot, shots, ...input }: Record<string, unknown> & Target,
    extra: Extra,
  ) {
    await bridge.ready()
    const name = path ?? `packshot-${stamp()}${extensions[0]}`
    // Several exports can start within the second that a made-up name tells apart.
    const existing = path === undefined ? 'number' : overwrite ? 'replace' : 'refuse'
    const others = [...new Set(also)].filter((r) => r !== ratio)
    const wanted = [...new Set(shots ?? [shot])]
    const called = wanted.map((s) => nameOf(s ?? ''))
    const works = wanted.flatMap((shot, i) => {
      // "Night!" and "Night?" would end in the same file.
      const part = called.indexOf(called[i]) < i ? `${called[i]}-${i + 1}` : called[i]
      const own = shots ? nameWith(name, part) : name
      return [{ name: own, shot, ratio }, ...others.map((r) => ({ name: nameIn(own, r), shot, ratio: r }))]
    })
    const report = progress(extra)
    const outputs: Output[] = []
    const saved: string[] = []
    try {
      // Every name is settled before the first one renders, which may take minutes.
      for (const work of works) outputs.push(await createOutput(config.dir, work.name, extensions, existing))
      for (const [i, output] of outputs.entries()) {
        const { shot, ratio } = works[i]
        const { summary } = await bridge.request(
          { op, input: { ...input, ...(shot !== undefined && { shot }), ratio } },
          {
            onChunk: output.write,
            onProgress: report && ((value, label) => report((i + value) / outputs.length, label)),
            signal: extra.signal,
          },
        )
        await output.commit()
        saved.push(`Saved ${output.path}. ${summary}`)
      }
      return text(saved.join('\n'))
    } catch (error) {
      for (const output of outputs.slice(saved.length)) await output.discard()
      if (!saved.length) throw error
      throw new Error(`${saved.join('\n')}\nThe others were not saved: ${(error as Error).message}`)
    }
  }

  const target = {
    path: z.string().optional().describe(`File to write, relative to ${config.dir}. Its extension sets the format.`),
    overwrite: z.boolean().optional().describe('Replace an existing file. Ask the person first.'),
  }

  return [
    tool({
      name: 'open_editor',
      title: 'Connect the editor',
      description:
        'Get the link that connects the Packshot editor to this session, and see whether one is connected. Give the link to the person: it only works in their browser.',
      input: z.strictObject({}),
      reads: true,
      run: async () =>
        text(
          bridge.connected
            ? `An editor is connected. To move the session to another tab, open ${bridge.link}`
            : `No editor is connected yet. ${bridge.invitation()}\nThe pairing code in it is valid until this session ends. When an editor is open already, the link offers to use the project in that tab. The person can also paste it there under Connect AI.`,
        ),
    }),
    ...COMMANDS.map(fromCommand),
    tool({
      name: 'render_preview',
      title: 'Render a preview',
      description:
        'See the picture as it is now. Look after every round of changes, and judge framing, light, legibility and edges before going on. For a film pass times. Takes seconds, more on a slow computer, where quick helps and a smaller width does not. Does not move the view of the person.',
      input: z.strictObject({
        ...at,
        shots: z
          .array(z.string())
          .min(1)
          .max(MANY)
          .optional()
          .describe('Several shots in one answer, for example versions to compare: ids, names or numbers. time then counts in each of them.'),
        times: z
          .array(z.number().min(0))
          .min(1)
          .max(MANY)
          .optional()
          .describe('Several moments in one answer, to judge a move or a whole film. Seconds, like time.'),
        ...ratio,
        width: z
          .number()
          .int()
          .min(160)
          .max(1600)
          .optional()
          .describe('Pixels. By default the longer side gets 960. Ask for more to check detail.'),
        quick: z
          .boolean()
          .optional()
          .describe('About half the wait, with some grain in shadows and blur. Enough to see where things are and what moves when, not to judge the light.'),
      }),
      reads: true,
      async run({ shots, times, ...input }, extra) {
        if (shots && times) throw new Error('Pass shots or times, not both. For moments of one shot, pass shot with times.')
        const moments = shots?.map((shot) => ({ shot })) ?? times?.map((time) => ({ time })) ?? [{}]
        const report = progress(extra)
        const look = async (view: object, width: number | undefined, from: number, part: number) => {
          const parts: Uint8Array[] = []
          const { summary, file } = await bridge.request(
            { op: 'preview', input: { ...input, ...view, width } },
            {
              onChunk: (bytes) => void parts.push(bytes),
              onProgress: report && ((value, label) => report((from + value * part) / moments.length, label)),
              signal: extra.signal,
            },
          )
          return { data: Buffer.concat(parts).toString('base64'), mimeType: file?.mime ?? 'image/png', summary }
        }
        const content: CallToolResult['content'] = []
        for (const [i, view] of moments.entries()) {
          const first = await look(view, input.width, i, 0.9)
          const share = MAX_PICTURE / moments.length / first.data.length
          // The number of pixels goes with the square of the width, and small pictures hold a little more per pixel.
          const { data, mimeType, summary } =
            share < 1
              ? await look(view, Math.max(160, Math.floor(widthIn(first.summary, input.width) * Math.sqrt(share) * 0.9)), i + 0.9, 0.1)
              : first
          const note = share < 1 ? ' Smaller than asked for, because the file would have been too large to show you.' : ''
          content.push({ type: 'image', data, mimeType }, { type: 'text', text: summary + note })
        }
        return { content }
      },
    }),
    tool({
      name: 'export_image',
      title: 'Export image',
      description:
        'Render the final still at full quality and save it to a file. With shots it saves a file for each, for a series such as pictures for a store page.',
      input: z.strictObject({
        ...target,
        ...at,
        shots: z
          .array(z.string())
          .min(1)
          .max(20)
          .optional()
          .describe('Several shots, each in a file of its own. The file names get the shot added as you wrote it, so names make better ones than ids: night-moonlight.png.'),
        ...formats,
        width: z.number().int().min(16).max(16384).optional().describe('Pixels. Defaults to the canvas width.'),
        quality: z.enum(['draft', 'high', 'best']).optional().describe('high by default. best takes four times as long.'),
        transparent: z.boolean().optional().describe('Leave out the backdrop and keep the alpha channel. Every format but JPEG.'),
      }),
      destructive: true,
      run(input, extra) {
        const format = formatOf(IMAGE, input.path, 'a picture')
        if (input.transparent && format === 'jpeg')
          throw new Error('JPEG has no transparency. Use a path that ends in .png, .webp or .avif.')
        return save('image', IMAGE[format], { ...input, format }, extra)
      },
    }),
    tool({
      name: 'export_video',
      title: 'Export video',
      description:
        'Render the whole timeline and save it to a file. Takes from seconds to minutes, and the editor tab has to stay open. Preview a few moments first, or export a draft.',
      input: z.strictObject({
        ...target,
        ...formats,
        width: z.number().int().min(16).max(7680).optional().describe('Pixels. Defaults to the canvas width.'),
        quality: z
          .enum(['draft', 'high', 'best'])
          .optional()
          .describe('draft renders many times faster but without motion blur, to check a film. high by default. best has the smoothest motion blur and the largest file, and takes twice as long.'),
        fps: z.number().min(1).max(120).optional().describe('Defaults to the frame rate of the canvas.'),
        transparent: z.boolean().optional().describe('Leave out the backdrop. .webm, .gif or .zip, a zip of PNGs.'),
        sound: z.boolean().optional().describe('Soundtrack and the sound of recordings. On by default.'),
      }),
      destructive: true,
      run(input, extra) {
        const format = formatOf(VIDEO, input.path, 'a film')
        return save('video', VIDEO[format], { ...input, format }, extra)
      },
    }),
  ]
}

const jsonSchema = (input: z.ZodObject) => {
  const { $schema: _, ...schema } = z.toJSONSchema(input, { io: 'input', target: 'draft-7' })
  return schema as Tool['inputSchema']
}

export function createServer(version: string, bridge: EditorBridge, config: Config): Server {
  const tools = new Map(createTools(bridge, config).map((t) => [t.name, t]))
  const listing: Tool[] = [...tools.values()].map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: jsonSchema(t.input),
    annotations: {
      readOnlyHint: !!t.reads,
      destructiveHint: !!t.destructive,
      openWorldHint: !!t.online,
    },
  }))
  const server = new Server(
    { name: 'packshot', title: 'Packshot', version },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  )
  const settle = caughtUp()
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listing }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
    try {
      const wanted = tools.get(params.name)
      if (!wanted) throw new Error(`There is no tool "${params.name}".`)
      return await wanted.run(parseInput(wanted.name, wanted.input, params.arguments), extra)
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: (error as Error).message }] }
    } finally {
      await settle(extra)
    }
  })
  return server
}
