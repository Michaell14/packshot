import { Check, Copy, Download, GripVertical } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ExportResult } from '@/engine/export'
import { Button, IconButton } from '@/ui'
import { announce } from '../announce'
import { canDragOut, dragOut } from './drag-out'
import s from './export.module.css'
import { canCopy, copyImage, download } from './files'
import { Share } from './Share'
import type { Done } from './useJob'
import { ended, factsOf, placeOf, titleOf } from './words'

interface FinishedProps {
  phase: Done
  /** The file on show. */
  shown: number
  /** The picture of a zip that was picked out, if any. */
  chosen: number | null
  onShow(index: number): void
  onChange(phase: Done): void
}

export function Finished({ phase, shown, chosen, onShow, onChange }: FinishedProps) {
  const { files, folder, copied, unsaved, note } = phase
  const print = phase.prints?.[chosen ?? -1]
  const [file] = files
  const one = files.length === 1
  const title = copied ? 'Copied' : titleOf(phase)
  const place = placeOf(phase)
  /** The picture of a zip that is on the clipboard. */
  const [taken, setTaken] = useState<ExportResult>()
  const copyOne = (still: ExportResult) =>
    copyImage(still.blob!).then(
      () => {
        setTaken(still)
        announce('Copied')
      },
      () => {
        const failed = 'The browser did not allow copying. Save the picture instead.'
        onChange({ ...phase, note: failed })
        announce(failed)
      },
    )
  return (
    <div className={s.side}>
      <div className={s.finished}>
        <Check size={20} aria-hidden="true" />
        {one && !copied && file.blob && canDragOut() ? (
          // Everybody else has the file with the downloads, and the buttons below.
          <b className={s.file} title="Drag it into a folder, a chat or a post" {...dragOut(file)}>
            <GripVertical size={14} aria-hidden="true" />
            {title}
          </b>
        ) : (
          <b>{title}</b>
        )}
        {one ? (
          <>
            <p>{factsOf(file)}</p>
            {!copied && !unsaved && <p>{place}</p>}
          </>
        ) : (
          <ul>
            {files.map((f, i) => (
              <li key={f.name}>
                <button type="button" aria-pressed={i === shown} onClick={() => onShow(i)}>
                  <span>{f.name}</span>
                  <small>{factsOf(f)}</small>
                </button>
                {!folder && (
                  <IconButton label={`Save ${f.name} again`} onClick={() => download(f)}>
                    <Download size={14} />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        )}
        {!one && place && <p>{place}</p>}
        {phase.prints && !print && (
          <p>{`Press a picture to copy or save it alone${canDragOut() ? ', or drag it out of the window' : ''}.`}</p>
        )}
        {print && (
          <div className={s.alone}>
            <p>
              <span>{phase.parts?.[chosen!]?.name}</span>
              <small>{factsOf(print)}</small>
            </p>
            {canCopy() && print.mime.startsWith('image/') && (
              <IconButton label="Copy this picture" onClick={() => copyOne(print)}>
                {taken === print ? <Check size={14} /> : <Copy size={14} />}
              </IconButton>
            )}
            <IconButton label="Save this picture" onClick={() => download(print)}>
              <Download size={14} />
            </IconButton>
          </div>
        )}
        {note && <p className={s.note}>{note}</p>}
      </div>
    </div>
  )
}

interface NextProps {
  phase: Done
  onChange(phase: Done): void
  onAgain(): void
  onClose(): void
}

/** What to do with a finished file. */
export function Next({ phase, onChange, onAgain, onClose }: NextProps) {
  const { files, copied, unsaved } = phase
  const [file] = files
  const last = useRef<HTMLButtonElement>(null)
  const change = (next: Done) => {
    onChange(next)
    announce(ended(next))
  }
  /** The button that was pressed goes with its work, and the focus on to the one that stays. */
  const finish = (next: Done) => {
    change({ ...next, note: undefined })
    last.current?.focus()
  }
  const copy = (blob: Blob) =>
    copyImage(blob).then(
      () => finish({ ...phase, copied: true }),
      () => change({ ...phase, note: 'The browser did not allow copying. Save the image instead.', unsaved: true }),
    )
  const canBeCopied = files.length === 1 && file.mime.startsWith('image/') && file.mime !== 'image/gif' && canCopy()
  return (
    <div className={s.actions}>
      <Share className={s.big} files={files} />
      {canBeCopied && file.blob && !copied && (
        <Button className={s.big} onClick={() => copy(file.blob!)}>
          <Copy size={14} />
          Copy
        </Button>
      )}
      {unsaved && !copied && (
        <Button
          className={s.big}
          onClick={() => {
            download(file)
            finish({ ...phase, unsaved: false })
          }}
        >
          <Download size={14} />
          Save
        </Button>
      )}
      <Button className={s.big} wide onClick={onAgain}>
        Export again
      </Button>
      <Button className={s.big} wide variant="solid" autoFocus ref={last} onClick={onClose}>
        Done
      </Button>
    </div>
  )
}
