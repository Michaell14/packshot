import type { Lighting } from '@packshot/core'

const LEAVES = [
  [9, 9, 30],
  [21, 6, -25],
  [33, 12, 50],
  [15, 20, -40],
  [27, 23, 20],
  [40, 24, -30],
  [5, 27, 60],
  [43, 5, 10],
]
const DAPPLE = [
  [8, 8, 4],
  [19, 14, 6],
  [32, 7, 4.5],
  [41, 16, 3.5],
  [11, 24, 3.5],
  [28, 24, 5],
  [40, 27, 3],
]

/** The light a pattern lets through, as it falls on a wall. */
export function GoboGlyph({ pattern }: { pattern: Lighting['gobo']['pattern'] }) {
  const light = 'var(--text-2)'
  return (
    <svg viewBox="0 0 48 32" width="100%" height="100%" aria-hidden="true">
      {pattern === 'none' && <path d="M17 23L31 9" stroke="var(--text-3)" strokeWidth="1.2" strokeLinecap="round" />}
      {pattern === 'blinds' &&
        [4, 9.5, 15, 20.5, 26].map((y) => <path key={y} d={`M6 ${y + 2}L42 ${y - 1}v3L6 ${y + 5}z`} fill={light} />)}
      {pattern === 'window' &&
        [0, 1].flatMap((i) =>
          [0, 1].map((j) => (
            <path key={`${i}${j}`} d={`M${12 + i * 13 + j * 3} ${5 + j * 12}h11l2.6 10h-11z`} fill={light} />
          )),
        )}
      {pattern === 'leaves' && (
        <>
          <rect width="48" height="32" fill={light} />
          {LEAVES.map(([x, y, r]) => (
            <path
              key={`${x}${y}`}
              d="M-8 0Q0-6 8 0Q0 6-8 0z"
              fill="var(--field)"
              transform={`translate(${x} ${y}) rotate(${r})`}
            />
          ))}
        </>
      )}
      {pattern === 'slash' && <path d="M27-2h9L21 34h-9z" fill={light} />}
      {pattern === 'spot' && <circle cx="24" cy="16" r="9.5" fill={light} />}
      {pattern === 'dapple' && DAPPLE.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill={light} />)}
    </svg>
  )
}
