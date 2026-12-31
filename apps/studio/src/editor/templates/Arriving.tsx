import { useEffect, useRef, useState } from 'react'
import { still } from '@/ui/fold'
import s from './arriving.module.css'
import { useArriving } from './arriving'

/** Milliseconds the stand-in takes to dissolve into the live picture. */
const DISSOLVE = 200

/** Stands in the frame of the picture while a scene loads. Most are there before anybody could see it. */
export function Arriving() {
  const now = useArriving()
  /** What is on show, which goes on for a moment after there is nothing to wait for. */
  const [shown, setShown] = useState(now)
  if (now.picture && now !== shown) setShown(now)
  const image = useRef<HTMLImageElement>(null)
  const leaving = !now.picture && !!shown.picture
  useEffect(() => {
    if (!leaving) return
    // An animation begins with the frame that shows it, a timer would run out behind the first heavy ones.
    // It is slow at first, because the live picture has grain until it has gathered some light.
    const fade = image.current!.animate(
      { opacity: 0 },
      { duration: still() ? 0 : DISSOLVE, easing: 'ease-in', fill: 'forwards' },
    )
    fade.onfinish = () => setShown(useArriving.getState())
    return () => fade.cancel()
  }, [leaving])
  const { picture, known } = shown
  if (!picture) return null
  return (
    <img
      key={picture}
      ref={image}
      className={s.arriving}
      data-known={known || undefined}
      src={picture}
      alt=""
      draggable={false}
      decoding="sync"
    />
  )
}
