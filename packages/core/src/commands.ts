import { type Recording, findRecording, findShot } from './commands/find'
import { closest, parseInput } from './commands/help'
import { historyCommands } from './commands/history'
import { layerCommands } from './commands/layers'
import { lookCommands } from './commands/look'
import { motionCommands } from './commands/motion'
import { projectCommands } from './commands/project'
import { readCommands } from './commands/read'
import { subjectCommands } from './commands/subject'
import { type Command, type CommandContext, CommandError, type CommandResult } from './commands/types'
import { type Project, Shot } from './schema'

export { CAMERA_ANGLES } from './commands/look'
export { parseInput } from './commands/help'
export { animatablePaths } from './commands/motion'
export { formatNote } from './commands/placement'
export * from './commands/protocol'
export { type Recording, recordingsIn } from './commands/find'
export { type Command, type CommandContext, CommandError, type CommandIds, type CommandResult, type Finding, type Findings } from './commands/types'

/**
 * Everything an AI tool can do to a project. Commands are pure: they take a
 * project and return a new one, so the editor, the MCP server and tests all
 * run the same code.
 */
export const COMMANDS: readonly Command[] = [
  ...readCommands,
  ...subjectCommands,
  ...lookCommands,
  ...layerCommands,
  ...motionCommands,
  ...projectCommands,
  ...historyCommands,
]

const byName = new Map(COMMANDS.map((c) => [c.name, c]))

export const commandByName = (name: string): Command | undefined => byName.get(name)

/** The shot an input is about, so a host can load it before running a command that measures. */
export function targetShot(project: Project, input: unknown, context: CommandContext): Shot {
  const ref = (input as { shot?: unknown } | null)?.shot
  return findShot(project, typeof ref === 'string' ? ref : undefined, context.shotId)
}

/** The same for the recording that a command is asked to `find` moments in. */
export function targetRecording(project: Project, input: unknown, context: CommandContext): Recording {
  const { device } = input as { device?: string }
  return findRecording(project, targetShot(project, input, context), device)
}

/** Validates input, applies the command and checks the result. Throws `CommandError` with advice on how to fix the call. */
export function runCommand(project: Project, name: string, input: unknown, context: CommandContext = {}): CommandResult {
  const command = byName.get(name)
  if (!command) {
    const near = closest(name, [...byName.keys()])
    throw new CommandError(`There is no command "${name}".${near.length ? ` Did you mean ${near.join(' or ')}?` : ''}`)
  }
  const result = command.apply(project, parseInput(name, command.input, input), context)
  const touched = result.project.shots.filter((s) => !project.shots.includes(s))
  for (const shot of touched) {
    const issue = Shot.safeParse(shot).error?.issues[0]
    if (issue) throw new CommandError(`${name} was not applied: ${issue.path.join('.')} ${issue.message}.`)
  }
  return result
}
