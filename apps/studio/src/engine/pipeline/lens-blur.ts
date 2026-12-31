import * as THREE from 'three'
import { Fullscreen, makeTarget, seldom, wanted } from './fullscreen'
import { lensShrink } from './sampling'

/**
 * Lens blur as a filter over a rendered picture and its depth.
 *
 * In realtime it is the whole blur. While the image refines, every sub-sample
 * already looks through another point of the lens, and this only closes the gap
 * to the neighbouring points, so a few samples look like glass.
 *
 * What lies nearer than a pixel spreads over it, what lies behind shows through
 * the pixel's own blur. The two are kept apart until the end, so sharp things
 * keep clean edges against a blurred background and the other way round.
 */

/** Widest blur, as a share of frame height. */
const MAX_BLUR = 0.12
/** Taps of the realtime disk, and of the soft kernel of a sub-sample. */
const DISK_TAPS = 36
const SAMPLE_TAPS = 14
/** Radius over which the realtime disk is smoothed, as a share of its own. */
const SMOOTH = 0.3
/** Rings of tiles searched for things that blur into this one. */
const RINGS = 5

/** Signed blur radius in pixels of the full-size frame, from a depth buffer value. */
const LENS_COC = /* glsl */ `
uniform vec2 uProj;
/** x: pixels per unit of blur, y: half the sharp range, z: focus distance, w: largest radius. */
uniform vec4 uBlurring;
float blurRadius(float z) {
  // The far plane can round to a distance behind the camera.
  float depth = uProj.y / min(z * 2.0 - 1.0 + uProj.x, -1e-6);
  float d = depth - uBlurring.z;
  return clamp(sign(d) * max(0.0, abs(d) - uBlurring.y) * uBlurring.x / max(depth, 1e-4), -uBlurring.w, uBlurring.w);
}
`

/** Marks pixels without anything in them. They have no blur of their own and take any. */
const EMPTY = /* glsl */ `
#define EMPTY 1000.0
`

/**
 * How much of a blur is shown, given its radius in half-size pixels. One narrower than a pixel is none. What a thing
 * loses inside of its outline and what it sends beyond have to agree on that, or the outline moves and shows steps.
 */
const SHOWN = /* glsl */ `
float shown(float radius) { return smoothstep(0.4, 1.0, abs(radius)); }
`

/** Half the size. Output 1 holds the blur radius of whatever is nearest, in half-size pixels. */
const HALVE = /* glsl */ `
layout(location = 1) out vec4 outRadius;
uniform sampler2D tColor;
uniform sampler2D tDepth;
${LENS_COC}
${EMPTY}
void main() {
  ivec2 size = textureSize(tDepth, 0);
  ivec2 at = ivec2(gl_FragCoord.xy) * 2;
  outColor = textureLod(tColor, vec2(at + 1) / vec2(size), 0.0);
  float z = 1.0;
  for (int i = 0; i < 4; i++) z = min(z, texelFetch(tDepth, min(at + ivec2(i & 1, i >> 1), size - 1), 0).r);
  // The smooth edge of a thing can have its colour without its depth. With that of what lies behind, its light would
  // fly off and leave a halo of sparks. No edge gets past the corners of the pixels around.
  if (outColor.a > 0.0 && outColor.a < 1.0) for (int i = 0; i < 4; i++) {
    ivec2 near = clamp(at - 1 + 3 * ivec2(i & 1, i >> 1), ivec2(0), size - 1);
    z = min(z, texelFetch(tDepth, near, 0).r);
  }
  // The ground without a set has depth everywhere, and a colour only where a shadow falls on it.
  outRadius = vec4(outColor.a <= 0.0 ? EMPTY : 0.5 * blurRadius(z));
}
`

/** Radii in each tile. x: largest in front of the focus, y: largest of anything, z: smallest. */
const TILES = /* glsl */ `
uniform sampler2D tRadius;
uniform int uTile;
${EMPTY}
void main() {
  ivec2 last = textureSize(tRadius, 0) - 1;
  ivec2 at = ivec2(gl_FragCoord.xy) * uTile;
  vec2 most = vec2(0.0);
  float least = EMPTY;
  for (int y = 0; y < uTile; y++) for (int x = 0; x < uTile; x++) {
    float r = texelFetch(tRadius, min(at + ivec2(x, y), last), 0).r;
    least = min(least, abs(r));
    if (r < EMPTY) most = max(most, vec2(-r, abs(r)));
  }
  outColor = vec4(most, least, 1.0);
}
`

/** Largest radii that reach a tile from the ones around it, and the smallest one next to it. */
const SPREAD = /* glsl */ `
uniform sampler2D tTiles;
uniform int uTile;
${EMPTY}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(tTiles, 0) - 1;
  vec2 most = vec2(0.0);
  float least = EMPTY;
  for (int y = -${RINGS}; y <= ${RINGS}; y++) for (int x = -${RINGS}; x <= ${RINGS}; x++) {
    ivec2 from = at + ivec2(x, y);
    if (from != clamp(from, ivec2(0), last)) continue;
    vec3 r = texelFetch(tTiles, from, 0).rgb;
    float gap = length(max(abs(vec2(x, y)) - 1.0, 0.0)) * float(uTile);
    most = max(most, r.xy * step(gap, r.xy));
    if (gap == 0.0) least = min(least, r.z);
  }
  outColor = vec4(most, least, 1.0);
}
`

/** Taps of a soft kernel and a disk start from here. Neighbouring pixels turn and stretch them in small even steps. */
const SPIRAL = /* glsl */ `
#define PI 3.14159265359
#define GOLDEN 2.39996323
uniform sampler2D tColor;
uniform sampler2D tRadius;
uniform sampler2D tReach;
uniform int uTile;
uniform vec2 uTexel;
uniform float uScale;
uniform float uNoise;
${EMPTY}
${SHOWN}
/** Any three by three pixels hold nine evenly spread values. */
float dither() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uNoise);
}
`

/**
 * The gather. SOFT is a kernel that fades out, for closing gaps. Without it the
 * kernel is the shape of the aperture. Taps are denser near the middle, where
 * the edges of slightly blurred things need them in front of a wide blur.
 */
const GATHER = /* glsl */ `
layout(location = 1) out vec4 outFront;
uniform float uBlades;
uniform float uShare;
${SPIRAL}

// How far a polygon reaches in a direction, as a share of the circle around it.
float aperture(float angle) {
  if (uBlades < 3.0) return 1.0;
  float side = PI / uBlades;
  return cos(side) / cos(mod(angle - 0.5 * PI, 2.0 * side) - side);
}

float kernel(float r, float radius, float angle) {
#ifdef SOFT
  float q = r / max(radius, 0.01);
  return max(1.0 - q * q, 0.0);
#else
  return clamp(radius * aperture(angle) - r + 0.5, 0.0, 1.0);
#endif
}

void main() {
  outColor = textureLod(tColor, vUv, 0.0);
  outFront = vec4(0.0);
  float c = textureLod(tRadius, vUv, 0.0).r;
  vec2 around = texelFetch(tReach, ivec2(gl_FragCoord.xy) / uTile, 0).rg;
  float own = (c < EMPTY ? abs(c) : around.y) * uScale;
  float reach = max(own, around.x * uScale);
  if (reach < 0.4) return;
  // Half the taps look for things in front, which can blur much wider than the pixel itself.
  vec2 radii = vec2(own < 0.5 ? reach : own, reach);

  float noise = dither();
  float total = 0.5 / float(TAPS) * radii.x * radii.x;
  vec4 behind = outColor * total;
  vec4 between = vec4(0.0);
  for (int i = 0; i < TAPS; i++) {
    float q = (float(i) + noise) / float(TAPS);
    float r = q * radii[i & 1];
    float a = (float(i) * GOLDEN) + noise * 2.0 * PI;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uTexel;
    float s = textureLod(tRadius, uv, 0.0).r;
    // The area this tap stands for, given how densely both halves cover the place.
    float area = 2.0 * r / dot(step(vec2(r), radii), 1.0 / radii);
    vec4 tap = textureLod(tColor, uv, 0.0) * area;
    // A surface that leans towards the lens is still one surface.
    bool nearer = s < c - 0.25 - 0.4 * r;
    float radius = nearer ? abs(s) * uScale : own;
    // Seen from the tap, this pixel lies the other way, and once more so in front of the focus.
    float w = kernel(r, radius, s > 0.0 ? a + PI : a);
    if (nearer) {
      tap *= w * shown(s) / max(radius * radius, 0.01);
      if (s < 0.0) outFront += tap;
      else between += tap;
    } else {
      behind += tap * w;
      total += area * w;
    }
  }
  // More than all of the light cannot come from in front.
  between *= uShare * 2.0 / float(TAPS);
  between /= max(between.a, 1.0);
  outColor = between + behind / total * (1.0 - between.a);
  outFront *= uShare * 2.0 / float(TAPS);
  outFront /= max(outFront.a, 1.0);
#ifndef SOFT
  // Inside a blurred thing in front, the picture moves to the front layer as it is. The layer then has no hard
  // edge that smoothing would drag into view.
  float inside = c < 0.0 ? smoothstep(0.4, 0.8, -c / max(around.x, 0.01)) * smoothstep(1.5, 3.0, -c) : 0.0;
  if (inside > 0.0) {
    vec4 whole = outFront + outColor * (1.0 - outFront.a);
    vec4 moved = mix(outFront, whole, inside);
    outColor *= (1.0 - inside) * (1.0 - outFront.a) / max(1.0 - moved.a, 1e-3) + step(0.999, moved.a);
    outFront = moved;
  }
#endif
}
`

/** Smooths both layers of a gather over the space between its taps. */
const FILL = /* glsl */ `
layout(location = 1) out vec4 outFront;
uniform sampler2D tFront;
${SPIRAL}
void main() {
  outColor = textureLod(tColor, vUv, 0.0);
  outFront = textureLod(tFront, vUv, 0.0);
  vec3 around = texelFetch(tReach, ivec2(gl_FragCoord.xy) / uTile, 0).rgb;
  float c = min(textureLod(tRadius, vUv, 0.0).r, around.y);
  float own = abs(c) * uScale;
  // A slope counts as one surface.
  float least = c - 0.25 - own;
  int corners = around.z < least || around.x > -least ? 4 : 0;
  if (max(own, around.x * uScale) < 0.4 * uScale) return;

  float noise = dither();
  float total = 1.0;
  vec4 front = vec4(0.0);
  float grid = around.x * uScale * 0.7;
  for (int i = 0; i < 9; i++) {
    front += textureLod(tFront, vUv + vec2(i % 3 - 1, i / 3 - 1) * grid * uTexel, 0.0);
    float q = (float(i) + noise) / 9.0;
    float a = float(i) * GOLDEN + noise * 2.0 * PI;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * sqrt(q) * own * uTexel;
    // Leaves out what is clearly nearer, and any place next to it, where its colour would come along.
    float nearest = c;
    for (int j = 0; j < corners; j++)
      nearest = min(nearest, textureLod(tRadius, uv + (vec2(j & 1, j >> 1) - 0.5) * uTexel, 0.0).r);
    if (nearest < least) continue;
    outColor += textureLod(tColor, uv, 0.0) * (1.0 - q);
    total += 1.0 - q;
  }
  outColor /= total;
  outFront = front / 9.0;
}
`

export interface LensView {
  /** Size of the picture, and the height of the whole frame it is part of. */
  width: number
  height: number
  frameHeight: number
  projection: THREE.Matrix4
  strength: number
  range: number
  distance: number
  blades: number
}

const tex = (value: THREE.Texture | null = null) => ({ value })

const spiral = () => ({
  tColor: tex(),
  tRadius: tex(),
  tReach: tex(),
  uTile: { value: 8 },
  uTexel: { value: new THREE.Vector2() },
  uScale: { value: 1 },
  uNoise: { value: 0 },
})

const gather = (taps: number, defines = '') =>
  new Fullscreen(`#define TAPS ${taps}\n${defines}\n${GATHER}`, {
    ...spiral(),
    uBlades: { value: 0 },
    /** Makes a layer in front that covers everything add up to one. The soft kernel holds half as much as the disk. */
    uShare: { value: 2 },
  })

/** Shared by every pass that measures blur. */
const lensCoc = {
  uProj: { value: new THREE.Vector2() },
  uBlurring: { value: new THREE.Vector4() },
}

/**
 * Blends the result into the sharp picture. Pixels of sharp things next to
 * blurred ones are sorted one by one, everywhere else a few reads are enough.
 */
export const FOCUSED = /* glsl */ `
uniform sampler2D tDepth;
uniform sampler2D tBehind;
uniform sampler2D tFront;
uniform sampler2D tRadius;
uniform sampler2D tReach;
uniform int uTile;
${LENS_COC}
${EMPTY}
${SHOWN}

/**
 * The gather of a sub-sample is not smoothed. In front of a white screen its dither would still show after a dozen
 * of them, so wide blurs are read as the average of three by three pixels, which hold all steps of it. A realtime
 * frame has no grain left, and reads once.
 */
vec4 calm(sampler2D layer, vec2 uv, float radius) {
#ifdef MEAN
  vec2 s = 0.75 * clamp(0.3 * radius - 0.6, 0.0, 1.0) / vec2(textureSize(layer, 0));
  return 0.25 * (textureLod(layer, uv + s, 0.0) + textureLod(layer, uv - s, 0.0)
    + textureLod(layer, uv + vec2(s.x, -s.y), 0.0) + textureLod(layer, uv + vec2(-s.x, s.y), 0.0));
#else
  return textureLod(layer, uv, 0.0);
#endif
}

float blurred(ivec2 at) {
  float z = texelFetch(tDepth, clamp(at, ivec2(0), textureSize(tDepth, 0) - 1), 0).r;
  return z >= 1.0 ? 1.0 : shown(0.5 * blurRadius(z));
}

vec4 focused(vec4 sharp) {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 around = texelFetch(tReach, at / (2 * uTile), 0).rgb;
  if (max(around.x, around.y) < 0.4) return sharp;
  ivec2 size = textureSize(tBehind, 0);
  vec2 place = gl_FragCoord.xy * 0.5;
  vec2 uv = place / vec2(size);
  bool empty = sharp.a <= 0.0;
  // Where the picture is empty, whatever blurs into it is seen.
  float own = empty ? 1.0 : blurred(at);
  vec4 behind;
  if (around.z > 1.0 || own == 0.0) behind = calm(tBehind, uv, around.z);
  else {
    // A soft mask keeps the smooth edge that a sharp thing has against the blur behind it.
    if (!empty) {
      own += blurred(at + ivec2(1, 0)) + blurred(at - ivec2(1, 0)) + blurred(at + ivec2(0, 1)) + blurred(at - ivec2(0, 1));
      own *= 0.2;
    }
    ivec2 corner = ivec2(floor(place - 0.5));
    vec2 f = fract(place - 0.5);
    behind = vec4(0.0);
    // Neighbours that are sharp have no blur to give. Those that are like this pixel stand in for them.
    vec4 like = vec4(0.0);
    float total = 0.0, missing = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 beside = ivec2(i & 1, i >> 1), from = clamp(corner + beside, ivec2(0), size - 1);
      vec2 near = mix(1.0 - f, f, vec2(beside));
      float w = near.x * near.y, radius = texelFetch(tRadius, from, 0).r, soft = shown(radius);
      vec4 there = texelFetch(tBehind, from, 0) * w;
      behind += there * soft;
      missing += w * (1.0 - soft);
      if (empty) soft = step(EMPTY, radius);
      like += there * soft;
      total += w * soft;
    }
    behind += missing * (total > 1e-3 ? like / total : sharp);
  }
  vec4 front = calm(tFront, uv, around.x);
  return mix(sharp, behind, own) * (1.0 - front.a) + front;
}
`

const focusedUniforms = () => ({
  tDepth: tex(),
  tBehind: tex(),
  tFront: tex(),
  tRadius: tex(),
  tReach: tex(),
  uTile: { value: 8 },
  ...lensCoc,
})

/** Largest blur radius for a filter that covers `share` of the lens, as a share of frame height. */
export const lensReach = (share: number) => MAX_BLUR * Math.min(1, share * 2.5)

/** Area of a polygon with `n` sides, as a share of the circle around it. */
const polygonArea = (n: number) => (n < 3 ? 1 : (Math.sin((2 * Math.PI) / n) * n) / (2 * Math.PI))

export class LensBlur {
  /** Shared with the passes that use `FOCUSED`. */
  readonly uniforms = focusedUniforms()
  private half = halfTarget()
  private tiles = radiusTarget()
  private reach = radiusTarget()
  private layers = [makeTarget(4, 4, { count: 2 }), makeTarget(4, 4, { count: 2 })]
  private passes = {
    halve: seldom(new Fullscreen(HALVE, { tColor: tex(), tDepth: tex(), ...lensCoc })),
    tiles: seldom(new Fullscreen(TILES, { tRadius: tex(), uTile: { value: 8 } })),
    spread: seldom(new Fullscreen(SPREAD, { tTiles: tex(), uTile: { value: 8 } })),
    disk: seldom(gather(DISK_TAPS)),
    fill: seldom(new Fullscreen(FILL, { ...spiral(), tFront: tex() })),
    sample: seldom(gather(SAMPLE_TAPS, '#define SOFT')),
  }

  /** Has the passes of a realtime picture compiled along with its scene. */
  expect(samples: boolean) {
    const { halve, tiles, spread, disk, fill, sample } = this.passes
    for (const pass of [halve, tiles, spread, ...(samples ? [sample] : [disk, fill])]) wanted(pass.material)
  }

  /**
   * `share` of the blur is left to this filter: all of it in realtime. Every
   * sub-sample brings a different `turn`, 0..1, so its taps fall elsewhere.
   */
  render(r: THREE.WebGLRenderer, picture: THREE.WebGLRenderTarget, view: LensView, share = 1, turn?: number) {
    const w = Math.ceil(view.width / 2)
    const h = Math.ceil(view.height / 2)
    const widest = Math.max(2, view.frameHeight * lensReach(share))
    const m = view.projection.elements
    lensCoc.uProj.value.set(m[10], m[14])
    lensCoc.uBlurring.value.set(
      view.strength * 0.02 * view.frameHeight * share,
      view.range / 2,
      view.distance,
      widest,
    )
    const { halve, tiles, spread, disk, fill, sample } = this.passes

    this.half.setSize(w, h)
    halve.uniforms.tColor.value = picture.texture
    halve.uniforms.tDepth.value = picture.depthTexture
    halve.render(r, this.half)
    const [color, radius] = this.half.textures

    const tile = Math.max(4, Math.ceil(widest / 2 / RINGS))
    this.tiles.setSize(Math.ceil(w / tile), Math.ceil(h / tile))
    this.reach.setSize(this.tiles.width, this.tiles.height)
    tiles.uniforms.tRadius.value = radius
    tiles.uniforms.uTile.value = tile
    tiles.render(r, this.tiles)
    spread.uniforms.tTiles.value = this.tiles.texture
    spread.uniforms.uTile.value = tile
    spread.render(r, this.reach)

    const [first, second] = this.layers
    first.setSize(w, h)
    const aim = (u: ReturnType<typeof spiral>, from: THREE.Texture, scale: number) => {
      u.tColor.value = from
      u.tRadius.value = radius
      u.tReach.value = this.reach.texture
      u.uTile.value = tile
      u.uTexel.value.set(1 / w, 1 / h)
      u.uScale.value = scale
      u.uNoise.value = turn ?? 0
    }
    const pass = turn === undefined ? disk : sample
    aim(pass.uniforms, color, turn === undefined ? lensShrink(SMOOTH) : 1)
    pass.uniforms.uBlades.value = view.blades
    pass.uniforms.uShare.value = turn === undefined ? 1 / polygonArea(view.blades) : 2
    pass.render(r, first)
    if (turn === undefined) {
      second.setSize(w, h)
      aim(fill.uniforms, first.textures[0], SMOOTH)
      fill.uniforms.tFront.value = first.textures[1]
      fill.render(r, second)
    }

    const [behind, front] = (turn === undefined ? second : first).textures
    const u = this.uniforms
    u.tDepth.value = picture.depthTexture
    u.tBehind.value = behind
    u.tFront.value = front
    u.tRadius.value = radius
    u.tReach.value = this.reach.texture
    u.uTile.value = tile
  }

  dispose() {
    for (const t of [this.half, this.tiles, this.reach, ...this.layers]) t.dispose()
    for (const p of Object.values(this.passes)) p.dispose()
  }
}

/**
 * Picture and blur radius. Neither is ever filtered: halfway between near and far is neither, and a tap beside an
 * edge would carry the colour of one side as far as the other one blurs.
 */
function halfTarget() {
  const target = makeTarget(4, 4, { count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  target.textures[1].format = THREE.RedFormat
  return target
}

const radiusTarget = () =>
  makeTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
