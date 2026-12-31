import { seenFrom } from '@packshot/core'
import { currentShot, localTime, useEditor, valueAt } from '@/store/store'
import { More, Section, Segmented, Tiles } from '@/ui'
import { millimetres, NumberRow, times, useValue } from '../controls'
import { glide } from '../viewport/gesture'
import { type Angle, ANGLES, cameraPaths, currentView, viewOf } from '../viewport/navigate'
import { AngleGlyph } from './AngleGlyph'

const LENSES = [24, 35, 50, 85, 135, 200]
/** Where the last angle led, which depends on the device and the ground. */
let taken: { id: string; yaw: number; pitch: number } | undefined

/** Glides to a preset, as close as shows all of the devices. The lens stays unless the preset sets it. */
function takeAngle({ id, view: camera, as }: Angle) {
  const state = useEditor.getState()
  const { width, height } = state.project.canvas
  const from = currentView(state)
  const seen = seenFrom(currentShot(state), { camera, as }, width / height, localTime(state))
  const view = viewOf(seen.camera)
  // Turn the short way round when the camera has been spun more than once.
  view.yaw += Math.round((from.yaw - view.yaw) / 360) * 360
  taken = { id, yaw: view.yaw, pitch: view.pitch }
  const start = cameraPaths(from)
  const end = cameraPaths(view)
  for (const { id, rotation } of seen.devices) {
    const path = `devices.${id}.rotation.0`
    const tip = valueAt(state, path) as number
    if (tip !== rotation[0]) [start[path], end[path]] = [tip, rotation[0]]
  }
  glide(start, end, 520)
}

function CameraState() {
  const lens = useValue<number>('camera.lens')
  const zoom = useValue<number>('camera.zoom')
  return `${millimetres(lens)}, ${times(zoom)}`
}

export function CameraSection() {
  const lens = useValue<number>('camera.lens')
  const yaw = useValue<number>('camera.yaw')
  const pitch = useValue<number>('camera.pitch')
  const zoom = useValue<number>('camera.zoom')
  const near = (a: number, b = a) => Math.abs(a - b) < 0.5
  const there = taken && near(yaw, taken.yaw) && near(pitch, taken.pitch) ? taken.id : undefined
  const current = ANGLES.find(({ id, view }) => {
    if (there) return id === there
    return near(yaw, view.yaw) && near(pitch, view.pitch) && Math.abs(zoom - (view.zoom ?? zoom)) < 0.05
  })
  return (
    <Section title="Camera" state={<CameraState />}>
      <Tiles
        label="Angle"
        value={current?.id}
        onChange={(id) => takeAngle(ANGLES.find((a) => a.id === id)!)}
        options={ANGLES.map((a) => ({ value: a.id, label: a.name, thumb: <AngleGlyph angle={a} /> }))}
      />
      <NumberRow
        path="camera.yaw"
        label="Turn"
        min={-180}
        max={180}
        hardMin={-3600}
        hardMax={3600}
        step={0.5}
        reset={0}
      />
      <NumberRow path="camera.pitch" label="Height" min={-89.9} max={89.9} step={0.5} reset={0} />
      <NumberRow
        path="camera.zoom"
        label="Zoom"
        min={0.2}
        max={10}
        hardMin={0.05}
        hardMax={40}
        curve={2.4}
        reset={1}
      />
      <NumberRow
        path="camera.lens"
        label="Lens"
        min={14}
        max={250}
        hardMin={12}
        hardMax={400}
        step={1}
        curve={1.8}
        reset={70}
      />
      <Segmented
        label="Common lenses, in millimetres"
        value={String(Math.round(lens))}
        onChange={(mm) => glide({ 'camera.lens': lens }, { 'camera.lens': Number(mm) })}
        options={LENSES.map((mm) => ({ value: String(mm), label: mm, title: `${mm} mm` }))}
      />
      <More id="camera">
        <NumberRow
          path="camera.roll"
          label="Roll"
          min={-90}
          max={90}
          hardMin={-3600}
          hardMax={3600}
          step={0.5}
          reset={0}
        />
        <NumberRow path="camera.panX" label="Pan across" min={-2} max={2} hardMin={-50} hardMax={50} reset={0} />
        <NumberRow path="camera.panY" label="Pan up or down" min={-2} max={2} hardMin={-50} hardMax={50} reset={0} />
        <NumberRow path="camera.panZ" label="Pan in depth" min={-2} max={2} hardMin={-50} hardMax={50} reset={0} />
        <NumberRow path="camera.shake" label="Handheld shake" min={0} max={1} reset={0} />
      </More>
    </Section>
  )
}
