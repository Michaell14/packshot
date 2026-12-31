import * as THREE from 'three'
import { Fullscreen, makeTarget } from '../pipeline/fullscreen'
import { allDevices, depthTarget, drawCasters, projector } from './casters'

/**
 * The dark line where something touches the ground.
 *
 * Light has to squeeze through the wedge between the ground and what rests on
 * it, so the last millimetres go almost black. That is far finer than a shadow
 * of the whole device can hold. This map looks at the lowest few millimetres
 * only, from below: how high does the underside float over each spot of the
 * ground? Every spot then checks how much of its sky those heights hide.
 *
 * Each device gets a part of the map to itself. So the watch next to a
 * television has as fine a line as one that stands alone, and the empty ground
 * between the two takes up no texels.
 */

/** Edge of the map in texels while things move, and once they rest. */
const COARSE = 384
const FINE = 1024
/** How far from an edge the ground still darkens, in world units. */
const REACH = 0.06
/** Undersides higher than this many times the reach hide nothing. */
const HEIGHT = 2
/**
 * Rock and sand are not as level as a floor. The map is worked out for ground
 * this much below the plane, right on it and this much above, in world units.
 */
const UNEVEN = 0.03
/** Parts that the map is split into at the most. Devices beyond that share the last one. */
const PARTS = 8
/** Parts begin and end on a grid this fine, so that the coarse end of the map does not mix them. */
const GRID = 32

/** Something that may stand on the ground. */
export interface Standing {
  readonly group: THREE.Object3D
  readonly now: { readonly box: THREE.Box3 }
}

/** A piece of ground that has a part of the map to itself. */
interface Plot {
  groups: THREE.Object3D[]
  box: THREE.Box3
}

const GATHER = /* glsl */ `
uniform highp sampler2D tBelow;
uniform vec2 uSpan;
/** The part of the map that is worked on: its corner and its size. */
uniform vec4 uPart;
uniform float uReach;
/** Rise of the clearance for ground below, on and above the plane, in reaches. */
uniform vec3 uRise;
#define TURNS 8
#define STEPS 7
const float ORDER[16] = float[](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
void main() {
  // Every texel in a square of 4 by 4 looks another way. The blur afterwards adds them up.
  ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
  float turn = (ORDER[cell.y * 4 + cell.x] + 0.5) / 16.0;
  float shift = fract(turn * 9.888543 + 0.5);
  vec3 hidden = vec3(0.0);
  for (int i = 0; i < TURNS; i++) {
    float a = (float(i) + turn) * 6.28318530718 / float(TURNS);
    vec2 way = vec2(cos(a), sin(a)) * uReach / uSpan * uPart.zw;
    vec3 most = vec3(0.0);
    for (int j = 0; j < STEPS; j++) {
      float r = (float(j) + shift) / float(STEPS);
      r *= r;
      float height = textureLod(tBelow, vUv * uPart.zw + uPart.xy + way * r, 0.0).r;
      if (height >= 1.0) continue;
      vec3 clear = max(height * ${HEIGHT}.0 + uRise, 0.0);
      // Share of the sky this way that lies above the edge, less with distance.
      most = max(most, (1.0 - r) * (1.0 - r) * (r * r + 1e-6) / (r * r + clear * clear + 1e-6));
    }
    hidden += most;
  }
  outColor = vec4(hidden / float(TURNS), 1.0);
}`

const SOFTEN = /* glsl */ `
uniform sampler2D tInput;
void main() {
  vec2 t = 1.0 / vec2(textureSize(tInput, 0));
  vec3 c = textureLod(tInput, vUv + vec2(-t.x, -t.y), 0.0).rgb + textureLod(tInput, vUv + vec2(t.x, -t.y), 0.0).rgb;
  c += textureLod(tInput, vUv + vec2(-t.x, t.y), 0.0).rgb + textureLod(tInput, vUv + t, 0.0).rgb;
  c /= 4.0;
  outColor = vec4(c * (2.0 - c), 1.0);
}`

export class Contact {
  readonly uniforms = {
    uContactMap: { value: null as THREE.Texture | null },
    /** Ground that each part of the map shows. xy: centre, zw: one over the size. */
    uContactArea: { value: Array.from({ length: PARTS }, () => new THREE.Vector4()) },
    /** Where the parts are in the map: corner and size. */
    uContactPart: { value: Array.from({ length: PARTS }, () => new THREE.Vector4()) },
    uContactParts: { value: 0 },
  }
  private below = depthTarget(COARSE, COARSE)
  private raw = makeTarget(COARSE, COARSE, { type: THREE.UnsignedByteType })
  private soft = makeTarget(COARSE, COARSE, {
    type: THREE.UnsignedByteType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    anisotropy: 8,
  })
  /** Borrows the devices of one part, which stay where they are in the real scene. */
  private stage = new THREE.Scene()
  private caster = projector(
    /** xy: centre on the ground, z: height of the ground, w: one over the height of the map. */
    { uFloor: { value: new THREE.Vector4() }, uSpan: { value: new THREE.Vector2(1, 1) } },
    'uniform vec4 uFloor; uniform vec2 uSpan;',
    // What sinks into the ground touches it.
    'gl_Position = vec4((p.xz - uFloor.xy) / uSpan * 2.0, max(p.y - uFloor.z, 0.0) * uFloor.w * 2.0 - 1.0, 1.0);',
    'void main() { gl_FragColor = vec4(1.0); }',
  )
  private gather = new Fullscreen(GATHER, {
    tBelow: { value: null as THREE.Texture | null },
    uSpan: { value: new THREE.Vector2(1, 1) },
    uPart: { value: new THREE.Vector4(0, 0, 1, 1) },
    uReach: { value: REACH },
    uRise: { value: new THREE.Vector3() },
  })
  private soften = new Fullscreen(SOFTEN, { tInput: { value: null as THREE.Texture | null } })

  /** Draws the map for `devices`, which fill `bounds` and stand at height `groundY`. */
  render(
    renderer: THREE.WebGLRenderer,
    devices: readonly Standing[],
    { min, max }: THREE.Box3,
    groundY: number,
    fine: boolean,
  ) {
    // A television, and whatever stands next to it, is looked at from further away than a phone.
    const reach = REACH * Math.max(1, Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z) / 2) ** 0.5
    const plots = plotsOf(devices, groundY + reach * HEIGHT)
    this.uniforms.uContactParts.value = plots.length
    this.uniforms.uContactMap.value = this.soft.texture
    this.arrange(plots, reach * 2.2)
    const size = fine ? FINE : COARSE
    for (const t of [this.below, this.raw, this.soft]) t.setSize(size, size)

    renderer.setRenderTarget(this.below)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    plots.forEach(({ groups }, i) => {
      this.look(i, size, this.below)
      const { x, y, z, w } = this.uniforms.uContactArea.value[i]
      this.caster.uniforms.uFloor.value.set(x, y, groundY, 1 / (reach * HEIGHT))
      this.caster.uniforms.uSpan.value.set(1 / z, 1 / w)
      renderer.setRenderTarget(this.below)
      this.stage.children = groups
      drawCasters(renderer, this.stage, allDevices, this.caster)
    })
    this.stage.children = []

    const { tBelow, uSpan, uPart, uReach, uRise } = this.gather.uniforms
    tBelow.value = this.below.depthTexture
    uReach.value = reach
    uRise.value.set(UNEVEN / reach, 0, -UNEVEN / reach)
    renderer.setRenderTarget(this.raw)
    renderer.clear()
    plots.forEach((_, i) => {
      this.look(i, size, this.raw)
      const { z, w } = this.uniforms.uContactArea.value[i]
      uSpan.value.set(1 / z, 1 / w)
      uPart.value.copy(this.uniforms.uContactPart.value[i])
      this.gather.render(renderer, this.raw)
    })
    this.soften.uniforms.tInput.value = this.raw.texture
    this.soften.render(renderer, this.soft)
  }

  /** Lays the plots out next to each other, along the axis that leaves them the finest texels. */
  private arrange(plots: Plot[], margin: number) {
    const { uContactArea, uContactPart } = this.uniforms
    let [sumX, sumZ, mostX, mostZ] = [0, 0, 0, 0]
    plots.forEach(({ box: { min, max } }, i) => {
      const width = max.x - min.x + margin
      const depth = max.z - min.z + margin
      uContactArea.value[i].set((min.x + max.x) / 2, (min.z + max.z) / 2, 1 / width, 1 / depth)
      sumX += width
      sumZ += depth
      mostX = Math.max(mostX, width)
      mostZ = Math.max(mostZ, depth)
    })
    const row = Math.max(sumX, mostZ) <= Math.max(mostX, sumZ)
    // Small ones get more than their share, because their line is all that holds them to the ground.
    const share = (i: number) => (row ? uContactArea.value[i].z : uContactArea.value[i].w) ** -0.5
    const sum = plots.reduce((total, _, i) => total + share(i), 0)
    let from = 0
    let reached = 0
    plots.forEach((_, i) => {
      reached += share(i)
      // Everyone gets at least one step of the grid, also those that come after.
      const to = Math.min(Math.max(from + 1, Math.round((reached / sum) * GRID)), GRID - (plots.length - 1 - i))
      const part = uContactPart.value[i]
      if (row) part.set(from / GRID, 0, (to - from) / GRID, 1)
      else part.set(0, from / GRID, 1, (to - from) / GRID)
      from = to
    })
  }

  /** Limits drawing on `target` to one part of the map. */
  private look(part: number, size: number, target: THREE.WebGLRenderTarget) {
    const { x, y, z, w } = this.uniforms.uContactPart.value[part]
    target.viewport.set(x * size, y * size, z * size, w * size)
  }

  /** Gives the memory back until the next `render`. */
  free() {
    this.below.depthTexture?.dispose()
    for (const t of [this.below, this.raw, this.soft]) t.dispose()
  }

  dispose() {
    this.free()
    this.caster.dispose()
    this.gather.dispose()
    this.soften.dispose()
  }
}

/** The ground that needs a part of the map, for all that begins below `top`. */
function plotsOf(devices: readonly Standing[], top: number): Plot[] {
  const plots: Plot[] = []
  for (const { group, now } of devices) {
    if (now.box.min.y > top) continue
    const last = plots[PARTS - 1]
    if (last) {
      last.groups.push(group)
      last.box = last.box.clone().union(now.box)
    } else plots.push({ groups: [group], box: now.box })
  }
  return plots
}

export const CONTACT_PARS = /* glsl */ `
uniform sampler2D uContactMap;
uniform vec4 uContactArea[${PARTS}];
uniform vec4 uContactPart[${PARTS}];
uniform int uContactParts;
/** The place of a point on the ground in the part of a device, 0 to 1. */
vec2 inPart(int i, vec2 xz) { return (xz - uContactArea[i].xy) * uContactArea[i].zw + 0.5; }
bool covers(vec2 at) { return all(lessThanEqual(abs(at - 0.5), vec2(0.5))); }
/**
 * The wider shade next to a body, a few millimetres to a centimetre. It is what one sees where the gap is hidden.
 * The coarse end of the map holds it.
 */
float creaseAt(vec2 xz) {
  float lod = log2(float(textureSize(uContactMap, 0).x)) - 5.0;
  float wide = 0.0;
  for (int i = 0; i < uContactParts; i++) {
    vec2 at = inPart(i, xz);
    // A loop, because some drivers read the map for all parts if there is only a condition in the way.
    for (bool near = covers(at); near; near = false) {
      // Half a texel of that size away from the neighbours.
      vec4 part = uContactPart[i];
      vec2 uv = clamp(part.xy + at * part.zw, part.xy + 0.0156, part.xy + part.zw - 0.0156);
      wide = max(wide, textureLod(uContactMap, uv, lod).b);
    }
  }
  return smoothstep(0.0, 0.75, wide);
}
/** Share of the light that something touching the ground here squeezes out, on ground \`height\` above the plane. */
float contactAt(vec2 xz, float height) {
  vec2 across = dFdx(xz), along = dFdy(xz);
  vec3 c = vec3(0.0);
  // Only next to a device there is anything to read, and between two that nearly touch there is twice as much.
  for (int i = 0; i < uContactParts; i++) {
    vec2 at = inPart(i, xz);
    for (bool near = covers(at); near; near = false) {
      vec4 part = uContactPart[i];
      vec2 scale = uContactArea[i].zw * part.zw;
      c = max(c, textureGrad(uContactMap, part.xy + at * part.zw, across * scale, along * scale).rgb);
    }
  }
  float off = abs(height) / ${UNEVEN};
  float at = height < 0.0 ? mix(c.g, c.r, min(off, 1.0)) : mix(c.g, 1.0 - pow(1.0 - c.b, 3.0), min(off * 1.6, 1.0));
  // Sand and cloth that rise around a body cover the gap below it. What dips under its edge is as dark as what rises
  // next to it, or a pale ledge would frame the body.
  if (abs(height) > 5e-4) at = 1.0 - (1.0 - at) * (1.0 - 0.9 * creaseAt(xz) * smoothstep(0.0, 0.004, abs(height)));
  return at * (1.0 - smoothstep(1.0, 3.0, off));
}
`
