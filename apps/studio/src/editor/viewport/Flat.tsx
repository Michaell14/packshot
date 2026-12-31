import { type Asset, screenTiming, sourceTime } from '@packshot/core'
import { useEffect, useState } from 'react'
import { resolveAsset } from '@/lib/media'
import { assetById, currentShot, localTime, useEditor } from '@/store/store'
import { useLooking } from './alone'
import s from './viewport.module.css'

/** Height of a page, in widths, from which on it is shown from its top instead of as a whole. */
const PAGE = 2.6

/** The first screen with something on it: of the selected device, or else of any. */
function firstScreen() {
  const state = useEditor.getState()
  const { devices } = currentShot(state)
  const chosen = devices.find((d) => d.id === state.selection.deviceId)
  for (const device of chosen ? [chosen, ...devices] : devices) {
    const asset = assetById(state, device.screen.assetId)
    if (asset && (asset.kind === 'image' || asset.kind === 'video')) return { device, asset }
  }
  return null
}

/** What the picture was made from, flat and at the size of the picture. */
export function Flat() {
  const flat = useLooking((x) => x.flat)
  return flat ? <Screenshot /> : null
}

function Screenshot() {
  const [shown] = useState(firstScreen)
  const url = useSource(shown?.asset)
  if (!shown) return null
  const { asset, device } = shown
  const show = (video: HTMLVideoElement) => {
    const state = useEditor.getState()
    const timing = screenTiming(currentShot(state), `devices.${device.id}.screen`, device.screen, localTime(state))
    video.currentTime = sourceTime(timing, video.duration)
  }
  return (
    <div className={s.flat} data-page={asset.height > asset.width * PAGE || undefined}>
      {url && asset.kind === 'image' && <img src={url} alt="The screenshot as it is" />}
      {url && asset.kind === 'video' && (
        <video
          src={url}
          muted
          playsInline
          // Safari on phones shows no moment of it otherwise.
          preload="metadata"
          aria-label="The recording as it is"
          onLoadedMetadata={(e) => show(e.currentTarget)}
        />
      )}
    </div>
  )
}

function useSource(asset: Asset | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!asset) return
    let made = ''
    let mounted = true
    resolveAsset(asset).then(
      (source) => {
        if (!mounted) return
        setUrl(typeof source === 'string' ? source : (made = URL.createObjectURL(source)))
      },
      // The picture itself tells about missing media.
      () => {},
    )
    return () => {
      mounted = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [asset])
  return url
}
