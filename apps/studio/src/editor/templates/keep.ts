import { saveOwnTemplate } from '@/lib/own-templates'
import { useEditor } from '@/store/store'
import { currentPoster, drawPicture, pictureBlob } from './picture'

/** Keeps the open project as a template, with the picture that is on screen now. */
export async function keepTemplate(name: string, signal?: AbortSignal) {
  const { project } = useEditor.getState()
  const poster = currentPoster()
  const canvas = document.createElement('canvas')
  // A template without a picture is still a template.
  await drawPicture(project, poster, canvas, signal).catch(() => signal?.throwIfAborted())
  await saveOwnTemplate(name, project, { poster: poster.time, picture: await pictureBlob(canvas) })
}
