import { type Background, type Template, createProject, deviceInfo, locate } from '@packshot/core'
import { memo, useId } from 'react'

/** Shares of the height and the width that devices take together. */
const TALL = 0.66
const WIDE = 0.68

const colorsOf = ({ type, color, gradient, animated }: Background): [string, string] => {
  if (type === 'gradient') return [gradient.stops[0].color, gradient.stops.at(-1)!.color]
  if (type === 'animated') return [animated.colors[0], animated.colors.at(-1)!]
  return [color, color]
}

/** A few shapes in the colours of a template. They show until its picture is there, and when there is none. */
export const StandIn = memo(function StandIn({ template }: { template: Template }) {
  const id = useId()
  const project = createProject(template.project)
  const { width, height } = project.canvas
  const shot = locate(project, template.poster ?? 0)?.from.shot ?? project.shots[0]
  const [from, to] = colorsOf(shot.background)
  const shapes = shot.devices.slice(0, 4).map((d) => {
    const [w, h] = deviceInfo(d.model).size
    return d.orientation === 'landscape' && h > w ? [h, w] : [w, h]
  })
  const [across, up] = [shapes.reduce((sum, [w]) => sum + w * 1.1, 0), Math.max(...shapes.map(([, h]) => h))]
  const k = Math.min((height * TALL) / up, (width * WIDE) / across)
  let x = (width - across * k) / 2
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <linearGradient id={id} x2="0" y2="1">
        <stop stopColor={from} />
        <stop offset="1" stopColor={to} />
      </linearGradient>
      <rect width={width} height={height} fill={`url(#${id})`} />
      {shapes.map(([w, h], i) => {
        const at = x + w * k * 0.05
        x += w * k * 1.1
        const edge = Math.min(w, h) * k
        return (
          <g key={shot.devices[i].id}>
            <rect x={at} y={(height - h * k) / 2} width={w * k} height={h * k} rx={edge * 0.09} fill="#1d1e21" />
            <rect
              x={at + edge * 0.03}
              y={(height - h * k) / 2 + edge * 0.03}
              width={w * k - edge * 0.06}
              height={h * k - edge * 0.06}
              rx={edge * 0.065}
              fill="#fff"
              opacity="0.14"
            />
          </g>
        )
      })}
    </svg>
  )
})
