import { useEffect, useState } from 'react'
import s from './shots.module.css'

/** What a stored project looks like, beside its name. A plain tile until it has been drawn once. */
export function ProjectPicture({ picture }: { picture?: Blob }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!picture) return
    const address = URL.createObjectURL(picture)
    setUrl(address)
    return () => URL.revokeObjectURL(address)
  }, [picture])
  return <span className={s.project}>{url && <img src={url} alt="" />}</span>
}
