import * as THREE from 'three'
import { type Lamp, v3 } from './plan'

/**
 * Light in the room comes from the lamps that stand in it, not from an
 * environment at infinity: exact irradiance of every softbox, shadow rays
 * against a few boxes, and blurred mirror images in metal and on the floor.
 * That is what makes a sheet glow and lets the room behind it fall away.
 */

/** Softbox, strip and overhead cast shadows. The bright sheet, the wash on the wall and the edge light do not. */
export const LAMPS = 6
const SHADED = 3
/** One more behind the camera on the tripod, flagged off everything but that. */
export const KICKER = LAMPS
/** Most boxes that cast shadows. */
export const BLOCKS = 10

/** A box that keeps light away, turned around Y. Made a little smaller than what it stands for. */
export interface Block {
  at: THREE.Vector3
  half: THREE.Vector3
  turn: number
}

const vectors = (n: number) => Array.from({ length: n }, () => v3())

export const roomUniforms = () => ({
  /** World to set space. */
  uToSet: { value: new THREE.Matrix4() },
  uLampAt: { value: vectors(LAMPS + 1) },
  uLampU: { value: vectors(LAMPS + 1) },
  uLampV: { value: vectors(LAMPS + 1) },
  uLampLight: { value: vectors(LAMPS + 1) },
  uBlockAt: { value: vectors(BLOCKS) },
  uBlockHalf: { value: vectors(BLOCKS) },
  uBlockTurn: { value: Array.from({ length: BLOCKS }, () => new THREE.Vector2(1, 0)) },
  uBlocks: { value: 0 },
  /** Light that has bounced around the room so often that it has no direction left. */
  uAir: { value: v3() },
  /** Where the shadow rays of this frame begin in their sequence. */
  uSeed: { value: 0 },
  /** Shadow rays per lamp. Sub-samples add up, a realtime frame has only itself. */
  uRays: { value: 6 },
})
export type RoomUniforms = ReturnType<typeof roomUniforms>

export function setBlocks(uniforms: RoomUniforms, blocks: Block[]) {
  uniforms.uBlocks.value = blocks.length
  blocks.forEach(({ at, half, turn }, i) => {
    uniforms.uBlockAt.value[i].copy(at)
    uniforms.uBlockHalf.value[i].copy(half)
    uniforms.uBlockTurn.value[i].set(Math.cos(turn), Math.sin(turn))
  })
}

const EDGES = [
  [-1, -1],
  [-1, 1],
  [1, 1],
  [1, -1],
]

/** Share of the view from `p` that a lamp fills, weighted as diffuse light is. The same sum as in the shader. */
export function formFactor({ at, u, v }: Lamp, p: THREE.Vector3, n: THREE.Vector3): number {
  const corners = EDGES.map(([x, y]) => at.clone().sub(p).addScaledVector(u, x).addScaledVector(v, y).normalize())
  const sum = v3()
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % 4]
    const c = Math.min(0.9999, Math.max(-0.9999, a.dot(b)))
    sum.addScaledVector(a.clone().cross(b), Math.acos(c) / Math.sqrt(1 - c * c))
  })
  sum.divideScalar(Math.PI * 2)
  const l = sum.length()
  return Math.max(0, (l * l + sum.dot(n)) / (l + 1))
}

export const ROOM_PARS = /* glsl */ `
uniform vec3 uLampAt[${LAMPS + 1}];
uniform vec3 uLampU[${LAMPS + 1}];
uniform vec3 uLampV[${LAMPS + 1}];
uniform vec3 uLampLight[${LAMPS + 1}];
uniform vec3 uBlockAt[${BLOCKS}];
uniform vec3 uBlockHalf[${BLOCKS}];
uniform vec2 uBlockTurn[${BLOCKS}];
uniform int uBlocks;
uniform vec3 uAir;
uniform float uSeed;
uniform int uRays;

/** Two unrelated numbers per pixel, so what is left of the noise looks like grain and not like a weave. */
vec2 scatter(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}

vec3 lampEdge(vec3 a, vec3 b) {
  float c = clamp(dot(a, b), -0.9999, 0.9999);
  return cross(a, b) * (acos(c) / sqrt(1.0 - c * c));
}

/** Whether something stands between p and p + ray. */
bool blocked(vec3 p, vec3 ray) {
  for (int i = 0; i < uBlocks; i++) {
    vec2 t = uBlockTurn[i];
    vec3 o = p - uBlockAt[i];
    o.xz = vec2(o.x * t.x - o.z * t.y, o.x * t.y + o.z * t.x);
    vec3 d = vec3(ray.x * t.x - ray.z * t.y, ray.y, ray.x * t.y + ray.z * t.x);
    d = mix(d, vec3(1e-6), step(abs(d), vec3(1e-6)));
    vec3 a = (-uBlockHalf[i] - o) / d, b = (uBlockHalf[i] - o) / d;
    vec3 lo = min(a, b), hi = max(a, b);
    float near = max(max(lo.x, lo.y), lo.z), far = min(min(hi.x, hi.y), hi.z);
    if (far > max(near, 0.0) && near < 0.97) return true;
  }
  return false;
}

/** Light from one lamp on a surface in the open, divided by pi. */
vec3 lampLight(int i, vec3 p, vec3 n) {
  vec3 to = uLampAt[i] - p, u = uLampU[i], v = uLampV[i];
  if (dot(to, cross(u, v)) >= 0.0) return vec3(0.0);
  vec3 a = normalize(to - u - v), b = normalize(to - u + v), c = normalize(to + u + v), d = normalize(to + u - v);
  vec3 f = (lampEdge(a, b) + lampEdge(b, c) + lampEdge(c, d) + lampEdge(d, a)) / 6.2831853;
  float l = length(f);
  return uLampLight[i] * max((l * l + dot(f, n)) / (l + 1.0), 0.0);
}

/** Share of a lamp that is in view from p. */
float lampOpen(int i, vec3 p, vec3 n) {
  vec2 noise = scatter(gl_FragCoord.xy + float(i) * 191.0);
  float open = 0.0;
  for (int k = 0; k < uRays; k++) {
    vec2 r = fract(noise + (float(k) + uSeed) * vec2(0.7548777, 0.5698403)) * 2.0 - 1.0;
    if (!blocked(p + n * 0.05, uLampAt[i] - p + uLampU[i] * r.x + uLampV[i] * r.y)) open += 1.0;
  }
  return open / float(uRays);
}

/** All light on a surface, divided by pi. */
vec3 roomLight(vec3 p, vec3 n) {
  vec3 sum = uAir * (0.65 + 0.35 * n.y);
  for (int i = ${SHADED}; i < ${LAMPS}; i++) sum += lampLight(i, p, n);
  for (int i = 0; i < ${SHADED}; i++) {
    vec3 light = lampLight(i, p, n);
    if (light.x + light.y + light.z > 1e-4) sum += light * lampOpen(i, p, n);
  }
  return sum;
}

/** How much of a mirrored ray ends in a lamp, blurred as a rough surface does. Sets how far away that is. */
float lampShine(int i, vec3 p, vec3 ray, float rough, out float reach) {
  reach = 0.0;
  vec3 u = uLampU[i], v = uLampV[i];
  vec2 size = vec2(length(u), length(v));
  vec3 side = u / size.x, up = v / size.y, n = cross(side, up), to = uLampAt[i] - p;
  float down = dot(ray, n), ahead = dot(to, n);
  if (down >= -0.02 || ahead >= 0.0) return 0.0;
  reach = ahead / down;
  vec3 hit = ray * reach - to;
  float soft = 0.03 + rough * reach;
  vec2 q = abs(vec2(dot(hit, side), dot(hit, up)));
  vec2 cover = smoothstep(size + soft, size - soft, q) * size / (size + soft);
  return cover.x * cover.y;
}

/** Blurred picture of the room along a mirrored ray. */
vec3 roomShine(vec3 p, vec3 ray, float rough, bool kicked) {
  vec3 sum = uAir * (0.5 + 0.5 * ray.y);
  vec3 stray = scatter(gl_FragCoord.xy).xyx * vec3(1.0, 1.0, 7.31) + uSeed * vec3(0.8191725, 0.6710436, 0.5497005);
  stray = fract(stray) * 2.0 - 1.0;
  float reach;
  for (int i = 0; i < ${LAMPS}; i++) {
    float share = lampShine(i, p, ray, rough, reach);
    if (share > 1e-3 && !blocked(p, (ray + stray * rough) * reach)) sum += uLampLight[i] * share;
  }
  if (kicked) sum += uLampLight[${KICKER}] * lampShine(${KICKER}, p, ray, rough, reach);
  return sum;
}
`
