import { type Asset, type DeviceInstance, deviceInfo, suitFor } from '@packshot/core'
import { useEditor } from '@/store/store'
import { useFindings } from '../intake/inspect'
import { shownSize } from '../intake/landing'
import { changeModel } from './edit'
import s from './subject.module.css'

const uncut = ({ x, y, w, h }: DeviceInstance['screen']['crop']) => x === 0 && y === 0 && w === 1 && h === 1

/**
 * What would make a better picture, for as long as it is true. The notices say
 * the same when a file arrives, but they pass.
 */
export function MediaOffers({ device, asset }: { device: DeviceInstance; asset: Asset }) {
  const findings = useFindings(asset)
  const { crop } = device.screen
  const suit = findings?.kind !== 'logo' && !asset.src ? suitFor(shownSize(asset, crop), device) : null
  const cut = findings?.crop && findings.kind !== 'logo' && uncut(crop) ? findings.crop : null
  const cutAway = () =>
    useEditor.getState().commit((p) => {
      const target = p.shots.flatMap((x) => x.devices).find((d) => d.id === device.id)
      if (target && cut) target.screen.crop = cut
    })
  if (!suit && !cut) return null
  return (
    <div className={s.offers}>
      {/* First what is known at once, so that it stays where it is when the rest follows. */}
      {suit && (
        <button type="button" onClick={() => changeModel(device.id, suit.model, suit.orientation)}>
          {suit.model === device.model ? `Turn to ${suit.orientation}` : `Show on ${deviceInfo(suit.model).name}`}
        </button>
      )}
      {cut && (
        <button type="button" onClick={cutAway}>
          Crop away the {findings!.kind === 'browser' ? 'browser window' : 'empty border'}
        </button>
      )}
    </div>
  )
}
