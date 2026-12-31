import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { IconButton } from '@/ui'
import s from './connect.module.css'

/** Text to take along to an AI tool. */
export function Copyable({ text, label, code }: { text: string; label: string; code?: boolean }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      // Without clipboard access the text can still be selected by hand.
      () => {},
    )
  return (
    <div className={s.copyable}>
      {code ? <pre tabIndex={0}>{text}</pre> : <q>{text}</q>}
      <IconButton label={copied ? 'Copied' : label} onClick={copy}>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </IconButton>
    </div>
  )
}
