import * as THREE from 'three'
import { ahead, atRest } from '../pipeline/fullscreen'
import { sobol } from '../pipeline/sampling'
import { DEVICE_CASTERS, SET_CASTERS, depthTarget, drawCasters } from './casters'

/**
 * Ambient occlusion between parts, measured instead of guessed.
 *
 * Every pixel sends out a few rays in each sub-sample: half of them go where
 * its diffuse light comes from, the others around the direction that it
 * mirrors. Each ray either gets out into the studio or hits another part, and
 * the average over all sub-samples is the share of light that arrives.
 *
 * What a ray hits is read from depth maps that look at the subject from a
 * handful of directions, spread evenly over the sphere and kept in an atlas.
 * The one that looks along the ray most closely answers. Every sub-sample
 * trades one direction for a new one, so the steps between them fade as well.
 */

const COLUMNS = 4
const ROWS = 4
const VIEWS = COLUMNS * ROWS
/** Edge of one depth map in the atlas. */
const SIZE = 1024
/** How far towards the light blockers count, in radii of the subject. */
const REACH = 3
/** Furthest a ray leans away from the direction of its map, as a slope. Moving things have few maps at a time. */
const LEAN = { still: 0.5, moving: 0.28 }

/** Rays that a pixel sends out in the course of a picture. With fewer sub-samples it sends more at a time. */
const RAYS = 256
const LEAST_RAYS = 2
const MOST_RAYS = 8

/** Cells along the edge of the unfolded octahedron on which directions are looked up. */
const GRID = 16

const vectors = () => Array.from({ length: VIEWS }, () => new THREE.Vector3())

export const occlusionUniforms = {
  uOcclusionMap: { value: null as THREE.Texture | null },
  /** Number of directions in the atlas. 0 switches occlusion off. */
  uOcclusionViews: { value: 0 },
  /** Rays that a pixel sends out, a power of two. */
  uOcclusionRays: { value: 2 },
  /** Furthest a ray leans away from its map, as a slope. */
  uOcclusionLean: { value: 0 },
  /**
   * Where the rays go. xy: to which side of their lobe, as a point on the unit circle, z: how far, w: where along
   * the ray to look first. The spots for pixels with 2 rays come first, then those for pixels with 4, and so on.
   */
  uOcclusionSpots: { value: Array.from({ length: 2 * MOST_RAYS - 2 }, () => new THREE.Vector4()) },
  /** The map that looks along a direction most closely, for every cell of a grid over the sphere. Four bits each. */
  uOcclusionNearest: { value: new Uint32Array((GRID * GRID) / 8) },
  uOcclusionToward: { value: vectors() },
  uOcclusionSide: { value: vectors() },
  uOcclusionUp: { value: vectors() },
  /** xyz: centre of the subject, w: one over its diameter. */
  uOcclusionVolume: { value: new THREE.Vector4() },
}

export const OCCLUSION_PARS = /* glsl */ `
uniform highp sampler2D uOcclusionMap;
uniform int uOcclusionViews;
uniform int uOcclusionRays;
uniform float uOcclusionLean;
uniform vec4 uOcclusionSpots[${2 * MOST_RAYS - 2}];
uniform vec3 uOcclusionToward[${VIEWS}];
uniform uvec4 uOcclusionNearest[${(GRID * GRID) / 32}];
uniform vec3 uOcclusionSide[${VIEWS}];
uniform vec3 uOcclusionUp[${VIEWS}];
uniform vec4 uOcclusionVolume;

/** How far above \`plane\` the outermost surface lies in map \`i\`. Everything in diameters of the subject. */
float blockerOver(int i, vec2 at, vec2 from, vec2 slope, float height) {
  vec2 texel = clamp(floor((at + 0.5) * ${SIZE}.0), 0.0, ${SIZE - 1}.0);
  float depth = texelFetch(uOcclusionMap, ivec2(texel) + ivec2(i % ${COLUMNS}, i / ${COLUMNS}) * ${SIZE}, 0).r;
  // The surface that asks is a slope in this map. Comparing at the middle of the texel keeps it from shading itself.
  vec2 off = (texel + 0.5) / ${SIZE}.0 - 0.5 - from;
  float own = length(at - from) > 2.0 / ${SIZE}.0 ? 0.0 : dot(off, slope);
  return ${(REACH / 2).toFixed(4)} - depth * ${((REACH + 1) / 2).toFixed(4)} - height + own;
}

/**
 * Sixteen spots that cover a square evenly, dealt out over 4 by 4 pixels. What
 * one pixel misses its neighbours see, so the grain is as fine as it gets. Each
 * group of pixels moves them by a step of its own. Otherwise what is left after
 * a few sub-samples would repeat every 4 pixels, and the eye finds such a grid.
 */
vec2 spotAt(vec2 pixel) {
  vec2 group = floor(pixel / 4.0);
  vec2 step = fract(sin(vec2(dot(group, vec2(12.9898, 78.233)), dot(group, vec2(39.3461, 11.1351)))) * 43758.5453);
  ivec2 p = ivec2(pixel) & 3, q = p ^ p.yx;
  int order = ((q.x & 1) << 3) | ((p.y & 1) << 2) | (q.x & 2) | (p.y >> 1);
  int mirrored = ((order & 1) << 3) | ((order & 2) << 1) | ((order & 4) >> 1) | (order >> 3);
  return fract((vec2(order, mirrored) + 0.5) / 16.0 + step);
}

/** Two directions at right angles to \`axis\` and to each other. */
mat2x3 beside(vec3 axis) {
  float s = axis.z < 0.0 ? -1.0 : 1.0;
  float a = -1.0 / (s + axis.z), b = axis.x * axis.y * a;
  return mat2x3(1.0 + s * axis.x * axis.x * a, s * b, -s * axis.x, b, s + axis.y * axis.y * a, -axis.y);
}

/** Unfolds the sphere into a square, by way of an octahedron, and looks up who is in charge there. */
int nearestMap(vec3 ray) {
  vec2 spot = ray.xz / (abs(ray.x) + abs(ray.y) + abs(ray.z));
  if (ray.y < 0.0) spot = (1.0 - abs(spot.yx)) * mix(vec2(-1.0), vec2(1.0), step(0.0, spot));
  ivec2 at = clamp(ivec2((spot * 0.5 + 0.5) * ${GRID}.0), 0, ${GRID - 1});
  int cell = at.y * ${GRID} + at.x;
  return int(uOcclusionNearest[cell >> 5][(cell >> 3) & 3] >> uint((cell & 7) * 4)) & 15;
}

/**
 * 1 for a ray from \`p\` that gets out into the studio, 0 for one that hits something. Negative when the only map
 * around looks at the back of the surface, which hides from it whatever the ray would meet.
 */
float unblocked(vec3 p, vec3 normal, vec3 ray, float guess) {
  int i = nearestMap(ray);
  vec3 toward = uOcclusionToward[i], side = uOcclusionSide[i], up = uOcclusionUp[i];
  vec2 lean = vec2(dot(ray, side), dot(ray, up)) / max(dot(ray, toward), 0.1);
  lean *= min(1.0, uOcclusionLean / max(length(lean), 1e-4));
  if (dot(normal, toward + side * lean.x + up * lean.y) <= 0.02) return -1.0;
  vec2 from = vec2(dot(p, side), dot(p, up));
  float height = dot(p, toward);
  vec2 slope = vec2(dot(normal, side), dot(normal, up)) / max(dot(normal, toward), 0.1);
  slope *= min(1.0, 4.0 / max(length(slope), 1e-4));

  // The map knows what is straight ahead. To find where a leaning ray meets something, look for it
  // some way along the ray, then once more close by, and check whether it really is that far away.
  float far = blockerOver(i, from + lean * (0.45 * guess), from, slope, height);
  if (far <= 0.002) far = blockerOver(i, from + lean * (0.08 * guess * guess), from, slope, height);
  if (far <= 0.0006) return 1.0;
  return step(blockerOver(i, from + lean * far, from, slope, height), 0.7 * far);
}

/**
 * Share of the surroundings a point sees. x: as diffuse light, y: around a
 * mirrored ray, in a lobe that gets tighter with \`power\`. Surfaces that are
 * not \`dull\` have no diffuse light and spend all rays on their mirror image.
 */
vec2 openness(vec3 position, vec3 normal, vec3 ray, float power, bool dull, int rays, float noise) {
  vec3 p = (position - uOcclusionVolume.xyz) * uOcclusionVolume.w + normal * ${(1.5 / SIZE).toFixed(6)};
  // Every pixel turns the spots by its own angle and moves them by its own step.
  vec2 grain = spotAt(gl_FragCoord.xy);
  float turn = grain.x * PI2;
  mat2 turned = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  mat2x3 aroundNormal = beside(normal), aroundRay = beside(ray);
  vec2 open = vec2(0.0), all = vec2(0.0);
  for (int j = rays - 2; j < 2 * rays - 2; j++) {
    vec4 spot = uOcclusionSpots[j];
    vec2 side = spot.xy;
    // Every other spot lies on the same half of the circle. With half of the rays to go around, that has to be all of it.
    if (dull) side = vec2(side.x * side.x - side.y * side.y, 2.0 * side.x * side.y);
    side = turned * side;
    float share = fract(spot.z + grain.y);
    bool scatters = dull && (j & 1) == 0;
    // As likely as the cosine to the axis, to the power of one or of \`power\`.
    float along = scatters ? sqrt(share) : pow(share, 1.0 / (power + 1.0));
    side *= sqrt(1.0 - along * along);
    vec3 way = scatters ? normal * along + aroundNormal * side : ray * along + aroundRay * side;
    // Rays that would start into the surface leave it at the same angle.
    way -= normal * (2.0 * min(dot(way, normal) - 0.05, 0.0));
    float free = unblocked(p, normal, way, fract(spot.w + noise));
    if (free < 0.0) continue;
    vec2 kind = scatters ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    open += kind * free;
    all += kind;
  }
  // Without a single answer the other kind of ray is the best guess.
  if (all.x == 0.0) return vec2(all.y > 0.0 ? open.y / all.y : 1.0);
  return vec2(open.x / all.x, all.y > 0.0 ? open.y / all.y : open.x / all.x);
}
`

/** An additive sequence: any run of neighbours covers the sphere evenly. */
function direction(index: number, out: THREE.Vector3): THREE.Vector3 {
  const y = 1 - 2 * ((0.5 + index * 0.7548776662466927) % 1)
  const a = Math.PI * 2 * ((0.5 + index * 0.5698402909980532) % 1)
  const r = Math.sqrt(1 - y * y)
  return out.set(Math.cos(a) * r, y, Math.sin(a) * r)
}

/** Middle of every cell of the grid. */
const cells = Array.from({ length: GRID * GRID }, (_, i) => {
  const x = (((i % GRID) + 0.5) / GRID) * 2 - 1
  const z = ((Math.floor(i / GRID) + 0.5) / GRID) * 2 - 1
  const y = 1 - Math.abs(x) - Math.abs(z)
  if (y >= 0) return new THREE.Vector3(x, y, z).normalize()
  return new THREE.Vector3((1 - Math.abs(z)) * Math.sign(x), y, (1 - Math.abs(x)) * Math.sign(z)).normalize()
})

/** Finds the closest of the first `views` directions for every cell. */
function sortDirections(views: number) {
  const { uOcclusionToward, uOcclusionNearest } = occlusionUniforms
  uOcclusionNearest.value.fill(0)
  cells.forEach((cell, i) => {
    let nearest = 0
    let most = -1
    for (let k = 0; k < views; k++) {
      const along = cell.dot(uOcclusionToward.value[k])
      if (along <= most) continue
      most = along
      nearest = k
    }
    uOcclusionNearest.value[i >> 3] |= nearest << ((i & 7) * 4)
  })
}

export class Occlusion {
  private target: THREE.WebGLRenderTarget | null = null
  private depth = atRest({
    material: ahead(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })),
  }).material
  private camera = new THREE.OrthographicCamera()
  /** Which direction each part of the atlas holds. */
  private held: number[] = []
  private subject: unknown = null

  constructor(private renderer: THREE.WebGLRenderer) {
    this.camera.layers.set(DEVICE_CASTERS)
    this.camera.layers.enable(SET_CASTERS)
  }

  /** Call when something in `scene` moved. */
  forget(scene: THREE.Scene) {
    if (this.subject === scene) this.held.length = 0
  }

  /**
   * Gets the directions for sub-sample `sample` of `total` ready. Each trades
   * one direction for a new one, and the last ones lead back to the first, so
   * the next picture of the same scene finds nearly all of them in place.
   * While things move between sub-samples nothing can be kept, so each makes
   * do with a few of its own.
   */
  prepare(scene: THREE.Scene, center: THREE.Vector3, radius: number, sample: number, total: number, moving: boolean) {
    if (this.subject !== scene) this.held.length = 0
    this.subject = scene
    const views = moving ? VIEWS / 4 : VIEWS
    const first = moving ? sample * views : sample
    const cycle = Math.ceil(moving ? total : total / views) * views
    const wanted = 2 ** Math.ceil(Math.log2(RAYS / total))
    occlusionUniforms.uOcclusionViews.value = views
    occlusionUniforms.uOcclusionRays.value = Math.min(MOST_RAYS, Math.max(LEAST_RAYS, wanted))
    occlusionUniforms.uOcclusionLean.value = moving ? LEAN.moving : LEAN.still
    for (let rays = 2; rays <= MOST_RAYS; rays *= 2)
      for (let j = 0; j < rays; j++) {
        const n = sample * rays + j
        const [u, v] = sobol(n)
        const a = u * Math.PI * 2
        occlusionUniforms.uOcclusionSpots.value[rays - 2 + j].set(Math.cos(a), Math.sin(a), v, (n * 0.618034) % 1)
      }
    occlusionUniforms.uOcclusionVolume.value.set(center.x, center.y, center.z, 0.5 / radius)
    let changed = this.held.length > views
    if (changed) this.held.length = views
    for (let n = first; n < first + views; n++) {
      const slot = n % views
      const index = n % cycle
      if (this.held[slot] === index) continue
      this.held[slot] = index
      this.draw(scene, center, radius, index, slot)
      changed = true
    }
    if (changed) sortDirections(views)
  }

  private draw(scene: THREE.Scene, center: THREE.Vector3, radius: number, index: number, slot: number) {
    const { renderer, camera: c } = this
    const target = (this.target ??= atlas())
    occlusionUniforms.uOcclusionMap.value = target.depthTexture
    const toward = direction(index, occlusionUniforms.uOcclusionToward.value[slot])
    const side = occlusionUniforms.uOcclusionSide.value[slot].set(0, 1, 0).cross(toward).normalize()
    occlusionUniforms.uOcclusionUp.value[slot].crossVectors(toward, side)

    c.left = c.bottom = -radius
    c.right = c.top = radius
    c.near = 0
    c.far = radius * (REACH + 1)
    c.position.copy(center).addScaledVector(toward, radius * REACH)
    c.lookAt(center)
    c.updateProjectionMatrix()
    // `lookAt` starts from straight up as well, so the axis above is the right-hand one of the map.
    c.updateMatrixWorld()

    const x = (slot % COLUMNS) * SIZE
    const y = Math.floor(slot / COLUMNS) * SIZE
    target.viewport.set(x, y, SIZE, SIZE)
    target.scissor.set(x, y, SIZE, SIZE)
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    renderer.clear()
    drawCasters(renderer, scene, c, this.depth)
    renderer.setRenderTarget(before)
  }

  dispose() {
    this.target?.depthTexture?.dispose()
    this.target?.dispose()
    this.depth.dispose()
  }
}

function atlas(): THREE.WebGLRenderTarget {
  const target = depthTarget(SIZE * COLUMNS, SIZE * ROWS)
  target.scissorTest = true
  return target
}
