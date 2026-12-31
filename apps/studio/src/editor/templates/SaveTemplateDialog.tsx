import { useEffect, useRef, useState } from 'react'
import { notify, report } from '@/lib/notices'
import { saveOwnTemplate } from '@/lib/own-templates'
import { useEditor } from '@/store/store'
import { Button, Dialog, TextInput } from '@/ui'
import { currentPoster, drawPicture, pictureBlob } from './picture'
import s from './templates.module.css'

/** Keeps the project as a template: a name, and the picture it has on the wall. */
export function SaveTemplateDialog() {
  const { project, open } = useEditor.getState()
  const [name, setName] = useState(project.name === 'Untitled' ? '' : project.name)
  const [busy, setBusy] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef<Promise<void>>(Promise.resolve())
  /** Closing the dialog now is no way to take it back. */
  const saving = useRef(false)
  const [poster] = useState(currentPoster)
  useEffect(() => {
    const stop = new AbortController()
    drawing.current = drawPicture(project, poster, canvas.current!, stop.signal).catch(() => {})
    return () => {
      if (!saving.current) stop.abort()
    }
  }, [project, poster])

  const save = async () => {
    const view = canvas.current!
    saving.current = true
    setBusy(true)
    try {
      await drawing.current
      const label = name.trim() || 'My template'
      await saveOwnTemplate(label, project, { poster: poster.time, picture: await pictureBlob(view) })
      if (useEditor.getState().dialog === 'save-template') open(null)
      notify({
        id: 'template',
        text: `Saved ${label} to your templates.`,
        actions: [{ label: 'Show', onSelect: () => open('templates') }],
      })
    } catch (error) {
      report(error, 'The template could not be saved. Browser storage may be full.')
      saving.current = false
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={() => open(null)} title="Save as template" width={420}>
      <form
        className={s.save}
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) void save()
        }}
      >
        <div className={s.saveView}>
          <canvas ref={canvas} width={1} height={1} role="img" aria-label="Picture of the template" />
        </div>
        <div className={s.saveRow}>
          <TextInput
            autoFocus
            data-first
            aria-label="Name"
            placeholder="Name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
          <Button type="submit" variant="solid" disabled={busy}>
            Save
          </Button>
        </div>
        <p>It keeps every shot with its light, camera, words and motion. New pictures go where these are now.</p>
      </form>
    </Dialog>
  )
}
