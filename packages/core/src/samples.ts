export interface Sample {
  id: string
  name: string
  /** The sample this one shows again, drawn for a screen of another shape. */
  of?: string
  /** The hardware the screen was drawn for. */
  kind: 'phone' | 'desktop' | 'tablet' | 'watch' | 'page'
  type: 'image' | 'video'
  /** Relative to the site root. */
  src: string
  width: number
  height: number
  /** Seconds, videos only. */
  duration?: number
  /** Colours picked from the screen, for lights and backdrops that belong to it. */
  accent: string
  background: string
}

const PHONE = { kind: 'phone', type: 'image', width: 1206, height: 2622 } as const
/** Outer screen of a foldable. The status bar leaves room for its camera. */
const COVER = { ...PHONE, width: 1398, height: 2034 } as const
const DESKTOP = { kind: 'desktop', type: 'image', width: 3024, height: 1964 } as const
const TABLET = { kind: 'tablet', type: 'image', width: 2064, height: 2752 } as const
/** Between the two 11-inch screens, which differ by a hair. */
const TABLET_11 = { ...TABLET, width: 1668, height: 2400 } as const
/** A phone held sideways. */
const WIDE_PHONE = { ...PHONE, width: 2622, height: 1206 } as const
const WATCH = { kind: 'watch', type: 'image', width: 422, height: 514 } as const
const ROUND = { ...WATCH, width: 480, height: 480 } as const

/**
 * Original screens of apps that do not exist, for templates and first runs.
 * Sources live in scripts/samples.
 */
export const SAMPLES: Sample[] = [
  { ...PHONE, id: 'tide-chart', name: 'Tide chart', src: 'samples/tide-chart.webp', accent: '#b3246b', background: '#fdfcf7' },
  { ...PHONE, id: 'night-train', name: 'Night train', src: 'samples/night-train.webp', accent: '#ffc46b', background: '#0b1613' },
  { ...COVER, id: 'night-train-cover', of: 'night-train', name: 'Night train', src: 'samples/night-train-cover.webp', accent: '#ffc46b', background: '#0b1613' },
  { ...PHONE, id: 'climb-log', name: 'Climbing log', src: 'samples/climb-log.webp', accent: '#ff4412', background: '#f1f0ec' },
  { ...PHONE, id: 'spending-letter', name: 'Spending letter', src: 'samples/spending-letter.webp', accent: '#2139d6', background: '#f9e59b' },
  { ...PHONE, id: 'plant-log', name: 'Plant log', src: 'samples/plant-log.webp', accent: '#143b29', background: '#f5c4bb' },
  { ...PHONE, id: 'bird-listener', name: 'Bird listener', src: 'samples/bird-listener.webp', accent: '#ffe3bd', background: '#07080b' },
  { ...PHONE, id: 'night-roster', name: 'Night roster', src: 'samples/night-roster.webp', accent: '#3d6bff', background: '#07123f' },
  { ...PHONE, id: 'money-owed', name: 'Money owed', src: 'samples/money-owed.webp', accent: '#ffe500', background: '#ffffff' },
  { ...PHONE, id: 'parcel-wall', name: 'Parcel wall', src: 'samples/parcel-wall.webp', accent: '#06352a', background: '#bdf0d8' },
  { ...PHONE, id: 'seating-plan', name: 'Seating plan', src: 'samples/seating-plan.webp', accent: '#47211a', background: '#f8dcd8' },
  { ...PHONE, id: 'word-journey', name: 'Journey of a word', src: 'samples/word-journey.webp', accent: '#9550f5', background: '#330681' },
  { ...PHONE, id: 'month-end-phone', name: 'Month-end close, on the phone', src: 'samples/month-end-phone.webp', accent: '#087a40', background: '#ffffff' },
  { ...WIDE_PHONE, id: 'last-lift', name: 'Ski map', src: 'samples/last-lift.webp', accent: '#ff5a1f', background: '#eef4fd' },
  { ...DESKTOP, id: 'field-mixer', name: 'Field recording mixer', src: 'samples/field-mixer.webp', accent: '#d8371c', background: '#dcddd8' },
  { ...DESKTOP, id: 'night-queue', name: 'Observatory queue', src: 'samples/night-queue.webp', accent: '#f0381a', background: '#0b0201' },
  { ...DESKTOP, id: 'code-review', name: 'Code review', src: 'samples/code-review.webp', accent: '#d6312b', background: '#fdfdfd' },
  { ...DESKTOP, id: 'type-tool', name: 'Type tool', src: 'samples/type-tool.webp', accent: '#ffd3e3', background: '#ff5421' },
  { ...DESKTOP, id: 'lamp-site', name: 'Lamp maker website', src: 'samples/lamp-site.webp', accent: '#ffd0a0', background: '#8d1206' },
  { ...DESKTOP, id: 'tram-board', name: 'Tram dispatch', src: 'samples/tram-board.webp', accent: '#ffb3cd', background: '#0a1a78' },
  { ...DESKTOP, id: 'month-end', name: 'Month-end close', src: 'samples/month-end.webp', accent: '#087a40', background: '#ffffff' },
  { ...DESKTOP, id: 'lease-changes', name: 'Lease comparison', src: 'samples/lease-changes.webp', accent: '#0a32ff', background: '#ffffff' },
  { ...DESKTOP, id: 'power-year', name: 'A year of electricity', src: 'samples/power-year.webp', accent: '#e4ff3a', background: '#6a35f0' },
  { ...DESKTOP, id: 'calm-site', name: 'Crane wind website', src: 'samples/calm-site.webp', accent: '#0c50c8', background: '#74c8ff' },
  { ...TABLET, id: 'bakery-board', name: 'Bakery board', src: 'samples/bakery-board.webp', accent: '#cf2e1f', background: '#bcd8ec' },
  { ...TABLET_11, id: 'bakery-board-11', of: 'bakery-board', name: 'Bakery board', src: 'samples/bakery-board-11.webp', accent: '#cf2e1f', background: '#bcd8ec' },
  { ...TABLET, id: 'weaving-draft', name: 'Weaving draft', src: 'samples/weaving-draft.webp', accent: '#b8321f', background: '#c4dccd' },
  { ...TABLET_11, id: 'weaving-draft-11', of: 'weaving-draft', name: 'Weaving draft', src: 'samples/weaving-draft-11.webp', accent: '#b8321f', background: '#c4dccd' },
  { ...WATCH, id: 'tide-watch', name: 'Tide on the wrist', src: 'samples/tide-watch.webp', accent: '#ff4f9a', background: '#05121a' },
  { ...ROUND, id: 'tide-watch-round', of: 'tide-watch', name: 'Tide on the wrist', src: 'samples/tide-watch-round.webp', accent: '#ff4f9a', background: '#05121a' },
  { ...WATCH, id: 'hang-timer', name: 'Hangboard timer', src: 'samples/hang-timer.webp', accent: '#ff4412', background: '#0b0a09' },
  { ...WATCH, id: 'owed-watch', name: 'Money owed on the wrist', src: 'samples/owed-watch.webp', accent: '#ffe500', background: '#000000' },
  { ...ROUND, id: 'shade-watch', name: 'Shade on the bench', src: 'samples/shade-watch.webp', accent: '#ffcb2e', background: '#0f3d2c' },
  { id: 'sail-freight', name: 'Sail freight page', kind: 'page', type: 'image', src: 'samples/sail-freight.webp', width: 2880, height: 10000, accent: '#e4432a', background: '#ffc48c' },
  { ...PHONE, id: 'tide-scrub', name: 'Tide chart, scrubbing', type: 'video', src: 'samples/tide-scrub.mp4', duration: 6, accent: '#b3246b', background: '#fdfcf7' },
  { ...PHONE, id: 'hearing-focus', name: 'Hearing one voice', type: 'video', src: 'samples/hearing-focus.mp4', duration: 6, accent: '#12110f', background: '#cdc8c0' },
  { ...DESKTOP, id: 'type-morph', name: 'Type tool, dragging', type: 'video', src: 'samples/type-morph.mp4', width: 1920, height: 1248, duration: 6, accent: '#ffd3e3', background: '#ff5421' },
  { ...DESKTOP, id: 'letter-sort', name: 'Support letters, sorting', type: 'video', src: 'samples/letter-sort.mp4', width: 1920, height: 1248, duration: 6, accent: '#052311', background: '#45cd82' },
]
