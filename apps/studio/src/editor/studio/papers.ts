/**
 * The plain backdrops, as rolls of paper with names. The first five are the
 * ones the website is shot on. After them neutrals, earth, water and night, all
 * muted enough to let a screen speak.
 */
export const PAPERS: { name: string; color: string }[] = [
  { name: 'Butter', color: '#f3dc8c' },
  { name: 'Vermilion', color: '#e0573b' },
  { name: 'Cobalt', color: '#2c4fb0' },
  { name: 'Sage', color: '#5f9c86' },
  { name: 'Chalk', color: '#efe9df' },
  { name: 'White', color: '#ffffff' },
  { name: 'Pearl', color: '#ececec' },
  { name: 'Soot', color: '#1a1a1c' },
  { name: 'Oat', color: '#e9dfd1' },
  { name: 'Clay', color: '#dcc3b4' },
  { name: 'Lichen', color: '#c8d1c4' },
  { name: 'Sky', color: '#b4c5d6' },
  { name: 'Lavender', color: '#b9b3d2' },
  { name: 'Stone', color: '#d9d7d2' },
  { name: 'Mist', color: '#c7ccd1' },
  { name: 'Pewter', color: '#8e9499' },
  { name: 'Mustard', color: '#cf9a3a' },
  { name: 'Terracotta', color: '#c4633f' },
  { name: 'Petrol', color: '#1f4e57' },
  { name: 'Pine', color: '#2f4a3c' },
  { name: 'Ink', color: '#23394f' },
  { name: 'Plum', color: '#3a2740' },
  { name: 'Graphite', color: '#3c3e42' },
  { name: 'Black', color: '#0b0b0c' },
]

const names = new Map(PAPERS.map((p) => [p.color, p.name]))

/** The name of a colour that hangs on the rack. */
export const paperName = (hex: string) => names.get(hex.toLowerCase())
