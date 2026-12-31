import { Suspense, useEffect } from 'react'
import { initPersistence } from '@/editor/project-actions'
import { later } from '../later'
import { watchProjectPicture } from '../shots/project-picture'
import { DropZone } from './DropZone'
import { listenToExtension } from './extension'
import { watchFonts, watchMedia } from './load-watch'
import { Notices } from './Notices'
import { paste } from './paste'
import { useIntake } from './state'

const CropDialog = later(() => import('../CropDialog').then((m) => m.CropDialog))
const Recorder = later(() => import('./Recorder').then((m) => m.Recorder))
const Trim = later(() => import('./Recorder').then((m) => m.Trim))

// Waiting here, before anything renders, means the last project is the first thing drawn.
// A slow disk may not hold up the editor, though.
await Promise.race([initPersistence(), new Promise((ok) => setTimeout(ok, 1500))])

/** Every way media gets into the editor: drop, paste, screen capture and the browser extension. */
export function Intake() {
  const { cropping, stream, take } = useIntake()
  useEffect(() => {
    window.addEventListener('paste', paste)
    const stops = [listenToExtension(), watchFonts(), watchMedia(), watchProjectPicture()]
    return () => {
      window.removeEventListener('paste', paste)
      for (const stop of stops) stop()
    }
  }, [])
  return (
    <>
      <DropZone />
      <Notices />
      <Suspense>
        {stream && <Recorder stream={stream} />}
        {take && <Trim take={take} />}
        {cropping && <CropDialog {...cropping} onClose={() => useIntake.setState({ cropping: null })} />}
      </Suspense>
    </>
  )
}
