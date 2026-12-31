import { type Angle } from '../viewport/navigate'

type Point = [number, number, number]

const W = 0.72
const H = 1.5
const D = 0.1
const CORNERS: Point[] = [
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
].map(([x, y, z]) => [(x * W) / 2, (y * H) / 2, (z * D) / 2])
/** Corner loops, counter-clockwise seen from outside. The first is the screen. */
const FACES = [
  [0, 1, 2, 3],
  [1, 5, 6, 2],
  [4, 0, 3, 7],
  [3, 2, 6, 7],
  [4, 5, 1, 0],
  [5, 4, 7, 6],
]
const RAD = Math.PI / 180

/** A phone-sized slab seen from the preset's own angle, so the picture is the setting. */
export function AngleGlyph({ angle }: { angle: Angle }) {
  const { yaw = 0, pitch = 0, zoom = 1 } = angle.view
  // A device on its back seen from above looks like an upright one seen from the front.
  const [y, p] = angle.as === 'flat' ? [0, 0] : [yaw * RAD, pitch * RAD]
  const project = ([px, py, pz]: Point) => {
    const x = px * Math.cos(y) - pz * Math.sin(y)
    const z = px * Math.sin(y) + pz * Math.cos(y)
    const v = py * Math.cos(p) - z * Math.sin(p)
    const depth = 4 - (py * Math.sin(p) + z * Math.cos(p))
    const k = (62 * zoom) / depth
    return [24 + x * k, 16 - v * k]
  }
  const points = CORNERS.map(project)
  const visible = FACES.map((loop, i) => ({ i, pts: loop.map((c) => points[c]) })).filter(({ pts: [a, b, c] }) => {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    return area < -0.01
  })
  return (
    <svg viewBox="0 0 48 32" width="100%" height="100%" aria-hidden="true">
      {angle.as === 'flat' && <rect x="10" y="3" width="28" height="26" rx="2" fill="var(--fill)" />}
      {visible.map(({ i, pts }) => (
        <polygon
          key={i}
          points={pts.map((q) => q.map((n) => n.toFixed(2)).join()).join(' ')}
          fill={i === 0 ? 'var(--text-2)' : 'var(--text-3)'}
          stroke={i === 0 ? 'var(--text-2)' : 'var(--text-3)'}
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  )
}
