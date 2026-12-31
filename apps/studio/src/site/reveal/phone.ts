import { type Place, type Point, through, type Track } from './view'

/** The phone of the opening, in millimetres. */
const [WIDTH, HEIGHT, DEPTH] = [71.85, 150.01, 8.75]
const RADIUS = 13
/** From the edge of the body to the panel. Metal first, then black glass. */
const RIM = 2.64

const along = ([ax, ay]: Point, [bx, by]: Point, k: number): Point => [ax + (bx - ax) * k, ay + (by - ay) * k]
/** A place on the front, from the four corners of the body as the picture shows them. */
const at = ([a, b, c, d]: Point[], x: number, y: number) => along(along(a, b, x / WIDTH), along(d, c, x / WIDTH), y / HEIGHT)

/** Corners of the panel. */
export const panelOf = (body: Point[]): Point[] => [
  at(body, RIM, RIM),
  at(body, WIDTH - RIM, RIM),
  at(body, WIDTH - RIM, HEIGHT - RIM),
  at(body, RIM, HEIGHT - RIM),
]

/** The rounded edge of the front, or a line that runs `inset` further in, with so many `steps` to a corner. */
function edge(inset: number, steps: number): Point[] {
  const r = RADIUS - inset
  const corners = [
    [WIDTH - RADIUS, RADIUS],
    [WIDTH - RADIUS, HEIGHT - RADIUS],
    [RADIUS, HEIGHT - RADIUS],
    [RADIUS, RADIUS],
  ]
  return corners.flatMap(([x, y], i) =>
    Array.from({ length: steps + 1 }, (_, step): Point => {
      const turn = ((i - 1 + step / steps) * Math.PI) / 2
      return [x + r * Math.cos(turn), y + r * Math.sin(turn)]
    }),
  )
}

/** The line around the panel that runs through the middle of the rim. */
export const rimOf = (body: Point[]): Point[] => edge(RIM / 2, 5).map(([x, y]) => at(body, x, y))

/** The outline of the whole phone in the first picture, `out` millimetres away from the metal, sides and all. */
export function outlineOf({ cameras: [camera], body: [a, b, , d] }: Pick<Track, 'cameras' | 'body'>, out: number): Point[] {
  const towards = (to: Place, long: number) => to.map((v, i) => (v - a[i]) / long)
  const [across, down] = [towards(b, WIDTH), towards(d, HEIGHT)]
  const long = Math.hypot(...across)
  const back = [1, 2, 0].map((i, n) => (across[i] * down[(n + 2) % 3] - across[(n + 2) % 3] * down[i]) / long)
  const see = through(camera)
  const seen = edge(-out, 12).flatMap(([x, y]) =>
    [0, DEPTH].map((z) => see(a.map((v, i) => v + across[i] * x + down[i] * y + back[i] * z) as Place)),
  )
  // Whatever sticks out furthest, in every direction.
  return Array.from({ length: 180 }, (_, i) => {
    const [x, y] = [Math.cos((i * Math.PI) / 90), Math.sin((i * Math.PI) / 90)]
    return seen.reduce((far, p) => (p[0] * x + p[1] * y > far[0] * x + far[1] * y ? p : far))
  })
}
