import type { z } from 'zod'
import type { MotionRegion } from '../framing'
import type { Asset, FocusArea, Project, Shot } from '../schema'
import type { Template } from '../templates'

/** A part of a recording worth a visit, on the screen that shows it. */
export interface Finding extends FocusArea {
  /** Nothing happens there. It is what stands out on a page that stays for a while. */
  still: boolean
}

/** What came of looking through the recording of a shot. */
export interface Findings {
  /** The shot as it was then. */
  shot: Shot
  /** In their order. Null when the host cannot read the recording. */
  found: Finding[] | null
  /** How many more there are that the screen does not show. */
  hidden: number
}

/** What a command may know about the editor besides the document. */
export interface CommandContext {
  /** Shot used when the input names none. Defaults to the first. */
  shotId?: string
  /** Templates the person made, which the host keeps. Newest first. */
  templates?: readonly Template[]
  /** Font files they added, for all projects. */
  fonts?: readonly Asset[]
  /** Whether a font is installed on their computer. */
  installed?(family: string): boolean
  /** The projects the host keeps, by name, the open one included. */
  projects?: readonly Pick<Project, 'id' | 'name'>[]
  /** The moments of its recording, for a command that `finds` when its input asks for it. */
  findings?: Findings
  /** World placement of a rectangle on a device screen. The renderer provides it. */
  measure?(shot: Shot, area: Pick<FocusArea, 'deviceId' | 'x' | 'y' | 'w' | 'h'>): Omit<MotionRegion, 'hold'> | null
}

export interface CommandIds {
  shot?: string
  device?: string
  layer?: string
  asset?: string
}

export interface CommandResult {
  /** The same reference when nothing changed. */
  project: Project
  /** One or two plain sentences: what changed, and anything worth knowing. */
  summary: string
  ids: CommandIds
  /** History belongs to the host, so undo and redo only state how far to travel. Negative is undo. */
  history?: number
  /** So does the shelf with their templates: keep the project there under this name. */
  saveTemplate?: string
  /**
   * Id of the project to go to, which leaves the open one as it is: `project` where that is new, or else one the host
   * keeps.
   */
  opens?: string
  /**
   * That new project before it got the format that was asked for. Laying it out takes fonts, so the host opens this one
   * and then changes it into `project`, as it does with any other.
   */
  start?: Project
}

export interface Command {
  name: string
  title: string
  /** Written for an AI model choosing between tools. */
  description: string
  input: z.ZodObject
  /** Never changes the project. */
  reads?: boolean
  /** Answers from the catalogue alone, without an open project. */
  offline?: boolean
  /** Removes something the person may have made. */
  destructive?: boolean
  /** Calls `measure`, so the host has to load the shot named by the input first. */
  measures?: boolean
  /** With `find` in the input it needs `findings`, so the host has to look through the recording first. */
  finds?: boolean
  /** Looks at the templates and fonts of the person, so the host has to read them first. */
  own?: boolean
  /**
   * The `source` input names media. Commands only know assets already in the
   * project; the host imports files and URLs first and passes the asset id.
   */
  media?: Asset['kind'][]
  apply(project: Project, input: unknown, context?: CommandContext): CommandResult
}

/** Ties the type of `apply`'s input to its schema, then forgets it so commands fit in one list. */
export function defineCommand<S extends z.ZodObject>(
  command: Omit<Command, 'input' | 'apply'> & {
    input: S
    apply(project: Project, input: z.output<S>, context: CommandContext): CommandResult
  },
): Command {
  return {
    ...command,
    apply: (project, input, context = {}) => command.apply(project, input as z.output<S>, context),
  }
}

/** A mistake the caller can fix. The message says how. */
export class CommandError extends Error {
  override name = 'CommandError'
}
