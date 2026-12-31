import * as THREE from 'three'
import { lensUniforms } from '../../uniforms'

/** Light on the sheet has to change by this much before the devices see a new one. */
const NOTICEABLE = 1e-3
/** White cards beside the devices keep a blue phone blue on yellow paper: the share of the sheet they cover. */
const CARD = 0.5
const WHITE = new THREE.Color('#ffffff')

/**
 * What the devices reflect. A rig knows softboxes but not the coloured sheet
 * they stand on, and yellow paper without yellow in the metal looks pasted
 * together. So the sheet is photographed from where the devices are, in front
 * of the rig, and that picture takes the place of the rig's.
 */
export class SheetMirror {
  private scene = new THREE.Scene()
  private filter: THREE.PMREMGenerator | undefined
  private target: THREE.WebGLRenderTarget | undefined
  private source: THREE.Texture | null = null
  private seen: number[] = []

  /** `sheet` shares geometry and material with the one in the room, `color` is what that material draws. */
  constructor(
    private sheet: THREE.Mesh,
    private color: THREE.Color,
  ) {
    sheet.matrixAutoUpdate = false
    sheet.frustumCulled = false
    this.scene.add(sheet)
  }

  shows(scene: THREE.Scene): boolean {
    return this.target !== undefined && scene.environment === this.target.texture
  }

  /**
   * Takes the place of the rig in `scene`, with its turn and its brightness in
   * the picture. `state` is all that the light on the sheet depends on, `from`
   * the middle of the devices.
   */
  hang(renderer: THREE.WebGLRenderer, scene: THREE.Scene, room: THREE.Matrix4, from: THREE.Vector3, state: number[]) {
    if (!scene.environment) return
    const { x, y } = scene.environmentRotation
    const now = [...state, x, y, from.x, from.y, from.z]
    const same = this.source === scene.environment && now.every((v, i) => Math.abs(v - this.seen[i]) < NOTICEABLE)
    if (!same) {
      this.source = scene.environment
      this.seen = now
      this.sheet.matrix.copy(room)
      this.scene.background = scene.environment
      this.scene.backgroundRotation.copy(scene.environmentRotation)
      this.scene.backgroundIntensity = scene.environmentIntensity
      this.shoot(renderer, from)
    }
    scene.environment = this.target!.texture
    scene.environmentRotation.set(0, 0, 0)
    scene.environmentIntensity = 1
  }

  private shoot(renderer: THREE.WebGLRenderer, position: THREE.Vector3) {
    const { uLens, uFocus } = lensUniforms
    const lens = uLens.value.clone()
    const strength = uFocus.value.x
    const color = this.color.clone()
    // This camera has no aperture.
    uLens.value.set(0, 0)
    uFocus.value.x = 0
    this.color.lerp(WHITE, CARD)
    this.filter ??= new THREE.PMREMGenerator(renderer)
    const next = this.filter.fromScene(this.scene, 0, 0.05, 400, { size: 256, position })
    this.target?.dispose()
    this.target = next
    uLens.value.copy(lens)
    uFocus.value.x = strength
    this.color.copy(color)
  }

  dispose() {
    this.target?.dispose()
    this.filter?.dispose()
  }
}
