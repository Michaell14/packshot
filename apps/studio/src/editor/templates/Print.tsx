import { type Template, createProject, totalDuration } from '@packshot/core'
import { Trash2 } from 'lucide-react'
import { memo, useState } from 'react'
import type { OwnTemplate } from '@/lib/own-templates'
import { publicUrl } from '@/lib/paths'
import { usePreviews } from './preview/previews'
import { StandIn } from './StandIn'
import s from './templates.module.css'

/** Files that turned out not to be there are not asked for again. */
const missing = new Set<string>()

const addresses = new WeakMap<Blob, string>()

/** Where the gallery picture of a template is. */
export function posterUrl(template: OwnTemplate): string {
  const { picture } = template
  if (!picture) return publicUrl(`templates/${template.id}.webp`)
  let url = addresses.get(picture)
  if (!url) addresses.set(picture, (url = URL.createObjectURL(picture)))
  return url
}

/** A picture that comes up softly once it is there, over whatever is below it. */
export function Developed({ src, lazy }: { src: string; lazy?: boolean }) {
  const [shown, setShown] = useState(false)
  if (missing.has(src)) return null
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      loading={lazy ? 'lazy' : undefined}
      data-shown={shown || undefined}
      ref={(el) => {
        // One that is in memory already has nothing to come up from.
        if (el?.complete && el.naturalWidth) setShown(true)
      }}
      onLoad={() => setShown(true)}
      onError={() => {
        missing.add(src)
        setShown(false)
      }}
    />
  )
}

/** Plays while `on`, and leaves as softly as it came. */
function Clip({ src, on }: { src: string; on: boolean }) {
  const [stays, setStays] = useState(on)
  const [runs, setRuns] = useState(false)
  if (on && !stays) setStays(true)
  if (!stays || missing.has(src)) return null
  const leave = () => {
    if (on) return
    setStays(false)
    setRuns(false)
  }
  return (
    <video
      src={src}
      muted
      loop
      autoPlay
      playsInline
      disablePictureInPicture
      data-shown={(on && runs) || undefined}
      onPlaying={() => setRuns(true)}
      onTransitionEnd={leave}
      onError={() => {
        missing.add(src)
        setStays(false)
      }}
    />
  )
}

const facts = new WeakMap<Template, { length: string; size: string }>()

function factsOf(template: Template) {
  let known = facts.get(template)
  if (!known) {
    const project = createProject(template.project)
    const { width, height } = project.canvas
    facts.set(template, (known = { length: `${Math.round(totalDuration(project))} s`, size: `${width} × ${height}` }))
  }
  return known
}

/** Nine pixels high, with corners as round as those of the letters beside it. */
const PlayMark = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M7 6.5v7a1 1 0 0 0 1.5.87l6-3.5a1 1 0 0 0 0-1.74l-6-3.5A1 1 0 0 0 7 6.5z" fill="currentColor" />
  </svg>
)

interface PrintProps {
  template: OwnTemplate
  width: number
  height: number
  /** The picture with the person's own screen, once it is drawn. */
  mine: string
  /** The kind of picture it was made for, when they have none of those. */
  wants?: string
  /** The pointer or the focus is on it. */
  near: boolean
  onPick(template: Template): void
  /** Only for templates people saved. */
  onDelete?(template: OwnTemplate): void
}

/** One print on the wall. */
export const Print = memo(function Print({ template: t, width, height, mine, wants, near, onPick, onDelete }: PrintProps) {
  const picture = usePreviews((x) => x.pictures[mine])
  const film = t.kind === 'video'
  const { length, size } = factsOf(t)
  return (
    <div className={s.print} style={{ width }}>
      <button
        type="button"
        className={s.card}
        data-template={t.id}
        data-film={film || undefined}
        // The rest is its description, or it would be read twice.
        aria-label={`${t.name}${film ? `, film, ${length}` : ''}${wants ? `, made for a ${wants}` : ''}`}
        title={`${t.description}\n${size}`}
        onClick={() => onPick(t)}
        onKeyDown={(e) => {
          if (onDelete && !e.repeat && (e.key === 'Delete' || e.key === 'Backspace')) onDelete(t)
        }}
      >
        <span className={s.sheet} style={{ height }}>
          <StandIn template={t} />
          <Developed src={posterUrl(t)} lazy />
          {picture && <Developed key={picture} src={picture} />}
          {film && !t.picture && <Clip src={publicUrl(`templates/${t.id}.mp4`)} on={near} />}
          {film && (
            <small>
              <PlayMark />
              {length}
            </small>
          )}
        </span>
        <span className={s.name}>
          {t.name}
          {wants && <small>Made for a {wants}</small>}
        </span>
      </button>
      {onDelete && (
        <button type="button" className={s.delete} aria-label={`Delete ${t.name}`} title="Delete" onClick={() => onDelete(t)}>
          <Trash2 size={14} />
        </button>
      )}
    </div>
  )
})
