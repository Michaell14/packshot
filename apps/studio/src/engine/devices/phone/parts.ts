import * as THREE from 'three'
import { GRAIN_TILE } from '../kit/assembly'
import { merge, mesh, mm } from '../kit/geometry'

/** What a surface is made of. Each role becomes one mesh, so a phone is about twenty-five draw calls. */
export type Role =
  | 'frame'
  | 'button'
  | 'key'
  | 'band'
  | 'bore'
  | 'gasket'
  | 'bezel'
  | 'fabric'
  | 'mesh'
  | 'back'
  | 'deck'
  | 'skirt'
  | 'trim'
  | 'lens'
  | 'cover'
  | 'flash'
  | 'diode'
  | 'sensor'
  | 'thermal'
  | 'steel'
  | 'contact'
  | 'void'
  | 'stylus'

/** Roles big enough to matter for shadows and for how the phone rests on the ground. */
const CASTERS = new Set<Role>(['frame', 'button', 'bezel', 'back', 'deck', 'skirt', 'trim', 'lens', 'stylus'])
/** Roles that live inside gaps. Their materials are already dark, and sampling occlusion in there only adds noise. */
const HIDDEN = new Set<Role>([
  'bore',
  'gasket',
  'fabric',
  'mesh',
  'cover',
  'void',
])
/** Collects geometry by role and turns it into meshes once everything is in place. */
export class Parts {
  private lists = new Map<Role, THREE.BufferGeometry[]>()

  add(role: Role, geometry: THREE.BufferGeometry | THREE.BufferGeometry[], at?: THREE.Matrix4) {
    const list = this.lists.get(role) ?? []
    for (const g of Array.isArray(geometry) ? geometry : [geometry]) list.push(at ? g.applyMatrix4(at) : g)
    this.lists.set(role, list)
  }

  /** Kit geometry carries UVs in world units. This brings them to the scale of the surface grain. */
  build(material: (role: Role) => THREE.Material): Map<Role, THREE.Mesh> {
    const out = new Map<Role, THREE.Mesh>()
    for (const [role, list] of this.lists) {
      const g = merge(list)
      const uv = g.getAttribute('uv') as THREE.BufferAttribute
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / mm(GRAIN_TILE), uv.getY(i) / mm(GRAIN_TILE))
      const m = mesh(g, material(role), CASTERS.has(role) ? 'both' : HIDDEN.has(role) ? 'none' : 'receive')
      m.name = role
      out.set(role, m)
    }
    return out
  }
}
