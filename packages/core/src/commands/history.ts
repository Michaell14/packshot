import { z } from 'zod'
import { defineCommand } from './types'

const steps = z.number().int().min(1).max(50).optional().describe('How many steps, 1 by default.')

/** One step is one tool call or one edit by hand. */
export const historyCommands = [
  defineCommand({
    name: 'undo',
    title: 'Undo',
    description: 'Undo the last change, whether you or the person made it. Each tool call is one step.',
    input: z.strictObject({ steps }),
    apply: (project, { steps: n = 1 }) => ({ project, summary: `Undid ${n} step${n > 1 ? 's' : ''}.`, ids: {}, history: -n }),
  }),
  defineCommand({
    name: 'redo',
    title: 'Redo',
    description: 'Bring back what undo took away.',
    input: z.strictObject({ steps }),
    apply: (project, { steps: n = 1 }) => ({ project, summary: `Redid ${n} step${n > 1 ? 's' : ''}.`, ids: {}, history: n }),
  }),
]
