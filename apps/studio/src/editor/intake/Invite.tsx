import { currentShot, useEditor } from '@/store/store'
import { FIRST_DEVICES, addFirst } from '../subject/first-device'
import { useInvite } from './invite'
import s from './invite.module.css'
import { chooseMedia, here } from './place'

/** Phones have no windows to drop files from, and nothing to paste with. */
const TOUCH = matchMedia('(hover: none)').matches

/** A label on the picture, but not part of it, that says what is missing: the first screenshot, or a device to show it on. */
export function Invite() {
  const open = useInvite((x) => x.open)
  const empty = useEditor((x) => !currentShot(x).devices.length)
  // Words alone are a title card, which is not missing anything.
  const bare = useEditor((x) => !currentShot(x).devices.length && !currentShot(x).layers.length)
  const playing = useEditor((x) => x.playing)
  if (playing) return null
  if (bare)
    return (
      <div className={s.invite} data-middle="" role="group" aria-label="Add a device">
        <p>Add a device</p>
        {FIRST_DEVICES.map(({ name, model }) => (
          <button key={name} type="button" onClick={() => addFirst(model)}>
            {name}
          </button>
        ))}
      </div>
    )
  if (!open || empty) return null
  return (
    <div className={s.invite}>
      <p>
        {TOUCH ? 'Your screenshot goes here' : 'Drop your screenshot here'}
        {!TOUCH && <span>, or paste it</span>}
      </p>
      <button type="button" onClick={() => void chooseMedia(here())}>
        Choose file
      </button>
    </div>
  )
}
