import type { DragEvent } from 'react'
import type { ExportResult } from '@/engine/export'

/** Milliseconds a folder or another program may take to fetch what was dropped there. */
const FETCHING = 60_000

/**
 * Lets a finished file be pulled out of the window: into a folder, a chat or a post. Chrome and Edge write it under its
 * name. Other browsers hand over pictures by themselves.
 */
export const dragOut = ({ blob, mime, name }: ExportResult) =>
  blob && {
    draggable: true,
    onDragStart({ dataTransfer }: DragEvent) {
      const url = URL.createObjectURL(blob)
      dataTransfer.effectAllowed = 'copy'
      dataTransfer.setData('DownloadURL', `${mime}:${name}:${url}`)
      setTimeout(() => URL.revokeObjectURL(url), FETCHING)
    },
  }

/** Fingers scroll where a mouse drags. */
export const canDragOut = () => matchMedia('(pointer: fine)').matches
