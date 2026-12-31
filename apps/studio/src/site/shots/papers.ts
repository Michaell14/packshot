/** A sheet for the roll in the studio. */
export interface Paper {
  id: string
  name: string
  color: string
  /** What the colour looks like on the table under the lamps. */
  lit: string
}

/** From left to right as the spare rolls stand in their rack. The first is the paper of the opening picture. */
export const PAPERS: Paper[] = [
  { id: 'butter', name: 'Butter', color: '#f3dc8c', lit: '#f8df88' },
  { id: 'vermilion', name: 'Vermilion', color: '#e0573b', lit: '#f0472e' },
  { id: 'cobalt', name: 'Cobalt', color: '#2c4fb0', lit: '#2f55d4' },
  { id: 'sage', name: 'Sage', color: '#5f9c86', lit: '#5aa98c' },
  { id: 'chalk', name: 'Chalk', color: '#efe9df', lit: '#e9e1d8' },
]
