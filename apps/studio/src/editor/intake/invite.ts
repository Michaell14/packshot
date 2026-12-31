import type { Project } from '@packshot/core'
import { create } from 'zustand'
import { storage } from '@/lib/storage'
import { useEditor } from '@/store/store'

/** Whether to say where a screenshot goes: until somebody has brought the first one, and never again after that. */

const BROUGHT = 'brought-a-file'

const holdsOwn = ({ assets }: Project) => assets.some((a) => !a.src && (a.kind === 'image' || a.kind === 'video'))

export const useInvite = create<{ open: boolean }>()(() => ({
  open: storage.get(BROUGHT) === null && !holdsOwn(useEditor.getState().project),
}))

if (useInvite.getState().open) {
  const stop = useEditor.subscribe(({ project }) => {
    if (!holdsOwn(project)) return
    stop()
    storage.set(BROUGHT, '1')
    useInvite.setState({ open: false })
  })
}
