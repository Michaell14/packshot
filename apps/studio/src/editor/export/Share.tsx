import { Share as Icon } from 'lucide-react'
import { useMemo } from 'react'
import type { ExportResult } from '@/engine/export'
import { report } from '@/lib/notices'
import { Button } from '@/ui'

/** Phones keep downloads where few people look. Their share sheet leads to Photos and to every app. */
const TOUCH = matchMedia('(hover: none)').matches

/** Hands finished files to the system. Shown on phones and tablets, where that is how files travel. */
export function Share({ files: results, className }: { files: ExportResult[]; className?: string }) {
  const files = useMemo(
    () => results.flatMap(({ blob, name, mime }) => (blob ? [new File([blob], name, { type: mime })] : [])),
    [results],
  )
  if (!TOUCH || !files.length || !navigator.canShare?.({ files })) return null
  return (
    <Button
      className={className}
      onClick={() => navigator.share({ files }).catch((error) => report(error, 'That could not be shared.'))}
    >
      <Icon size={14} />
      Share
    </Button>
  )
}
