import * as THREE from 'three'
import type { Plan } from './plan'

const { smoothstep } = THREE.MathUtils
const COLUMNS = 56

/** The sheet from its hem in front of the table to where it leaves the roll, as points in the YZ plane. */
export function side({ paper, table, roll }: Plan): [z: number, y: number][] {
  const line: [number, number][] = []
  const { back, bend, lip, hem } = paper
  const front = table.front + 0.25
  // It was rolled up for months, so the hem still curls.
  const drop = 10
  for (let i = 0; i <= drop; i++) {
    const k = i / drop
    line.push([front + lip - 0.1 + 0.55 * (1 - k) ** 2.2, hem + (-lip - hem) * k])
  }
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * (Math.PI / 2)
    line.push([front - 0.1 + lip * Math.cos(a), -lip + lip * Math.sin(a)])
  }
  const flat = back + bend
  for (let i = 1; i <= 26; i++) line.push([front - 0.1 + ((flat - front + 0.1) * i) / 26, 0])
  for (let i = 1; i <= 36; i++) {
    const a = (i / 36) * (Math.PI / 2)
    line.push([flat - bend * Math.sin(a), bend - bend * Math.cos(a)])
  }
  for (let i = 1; i <= 22; i++) line.push([back, bend + ((roll.y - bend) * i) / 22])
  return line
}

export function sheet(plan: Plan): THREE.BufferGeometry {
  const { paper, roll } = plan
  const line = side(plan)
  // A longer sheet has longer waves, not more of them.
  const long = paper.top / (9.4 * plan.size)
  const at: number[] = []
  const uv: number[] = []
  const index: number[] = []
  let along = 0
  line.forEach(([z, y], i) => {
    if (i > 0) along += Math.hypot(z - line[i - 1][0], y - line[i - 1][1])
    // Hanging paper is never quite flat. It is where it meets the table and the roll.
    const free = smoothstep(y, paper.bend * 0.8, paper.bend * 2) * (1 - smoothstep(y, paper.top * 0.75, roll.y))
    const loose = Math.min(paper.half / 9, 0.72 * plan.size) * free
    for (let c = 0; c <= COLUMNS; c++) {
      const s = (c / COLUMNS) * 2 - 1
      const wave = 0.07 * Math.sin(s * 4.1 + (y / long) * 0.22) + 0.03 * Math.sin(s * 9.3 - (y / long) * 0.5)
      at.push(s * paper.half, y, z + loose * wave)
      uv.push(s * paper.half, along)
      if (c < COLUMNS && i < line.length - 1) {
        const a = i * (COLUMNS + 1) + c
        const b = a + COLUMNS + 1
        index.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** What is left on the roll. It takes the light of the sheet, so it is drawn with the same material. */
export function rolled({ paper, roll }: Plan): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(roll.radius, roll.radius, paper.half * 2, 56, 24, true)
    .rotateZ(Math.PI / 2)
    .translate(0, roll.y, roll.z)
}
