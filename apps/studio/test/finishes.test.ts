import './no-page'
import { DEVICES } from '@packshot/core'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { DeviceModel } from '@/engine/contracts'
import { loadBuilder } from '@/engine/devices'
import { MaterialKit } from '@/engine/materials'

/** The colours of all visible parts, in order. */
function paint({ root }: DeviceModel): string {
  const colours: string[] = []
  root.traverseVisible((o) => {
    const { isMesh, material } = o as THREE.Mesh
    if (!isMesh) return
    for (const m of [material].flat() as THREE.MeshPhysicalMaterial[]) colours.push(m.color?.getHexString() ?? '')
  })
  return colours.join()
}

describe.each(DEVICES.map((info) => ({ info, name: info.name })))('finishes of $name', ({ info }) => {
  // The engine shows the first finish in place of one that it does not know, and nobody would notice.
  it('each have colours of their own in the engine', async () => {
    const build = await loadBuilder(info.family)
    const model = build({ info, kit: new MaterialKit() }, info.finishes[0].id)
    const seen = new Map<string, string>()
    for (const { id } of info.finishes) {
      model.setFinish(id)
      const same = seen.get(paint(model))
      expect(same && `${id} looks like ${same}`).toBeUndefined()
      seen.set(paint(model), id)
    }
    model.dispose()
  }, 30_000)
})
