import * as THREE from 'three'
import { GOBO_PARS, goboUniforms } from '../../lighting/gobo'
import { GROUND_SHADOW_PARS, type GroundShadow } from '../../lighting/ground-shadow'
import { GLOW_PARS, glowUniforms } from '../../lighting/screen-glow'
import { withLens } from '../../uniforms'
import { KICKER, ROOM_PARS, type RoomUniforms } from './light'

/** How the shader draws a material. Travels with the vertices, so one mesh can hold a whole workshop. */
export const GRAIN = { plain: 0, wood: 1, concrete: 2, wall: 3, cloth: 4, roll: 5, screen: 6, camera: 7 } as const

const VERTEX = /* glsl */ `
#include <common>
uniform mat4 uToSet;
varying vec3 vAt;
varying vec3 vFace;
varying vec3 vWorld;
varying vec2 vUv;
#ifdef PAINTED
  attribute vec4 paint;
  attribute vec2 finish;
  varying vec4 vPaint;
  varying vec2 vFinish;
#endif
void main() {
  vec3 transformed = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vAt = (uToSet * world).xyz;
  vFace = mat3(uToSet) * mat3(modelMatrix) * normal;
  vUv = uv;
  #ifdef PAINTED
    vPaint = paint;
    vFinish = finish;
  #endif
  #include <project_vertex>
}`

const PARS = /* glsl */ `
uniform mat4 uToSet;
varying vec3 vAt;
varying vec3 vFace;
varying vec3 vWorld;
varying vec2 vUv;
${ROOM_PARS}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
vec3 eye() { return (uToSet * vec4(cameraPosition, 1.0)).xyz; }
`

const THINGS = /* glsl */ `
varying vec4 vPaint;
varying vec2 vFinish;
uniform vec3 uColor;
uniform vec2 uSubject;
${PARS}

/** The back of the camera on the tripod shows what it sees: the subject on its paper, with some writing on it. */
vec3 finder(vec2 uv) {
  vec2 p = (uv - vec2(0.68, 0.47)) * vec2(1.5, 1.0);
  float corner = 0.28 * min(uSubject.x, uSubject.y);
  vec2 q = abs(p) - uSubject + corner;
  float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
  float soft = fwidth(p.y);
  vec3 c = uColor * (0.62 + 0.24 * uv.x + 0.2 * smoothstep(1.0, 0.2, uv.y));
  // Its shadow gets wider and weaker towards the left.
  float along = uSubject.x - p.x;
  float across = abs(p.y + uSubject.y + 0.16 * along) / (0.025 + 0.09 * along);
  c *= 1.0 - 0.45 * smoothstep(1.0, 0.0, across) * step(0.0, along) * exp(-1.6 * along);
  c = mix(vec3(0.018, 0.028, 0.075), c, smoothstep(-soft, soft, edge));
  vec3 lit = uColor * 1.12;
  vec2 at = p / uSubject;
  float line = step(abs(at.x + 0.12), 0.56) * smoothstep(0.3, 0.2, abs(fract(at.y * 6.0) - 0.5)) * step(-0.2, at.y) * step(at.y, 0.72);
  lit = mix(lit, vec3(0.05, 0.06, 0.12), 0.7 * line);
  lit = mix(lit, vec3(0.05, 0.07, 0.42), smoothstep(-0.42, -0.46, at.y));
  return mix(c, lit, smoothstep(soft, -soft, edge + 0.03));
}

void main() {
  vec3 n = normalize(vFace);
  vec3 toEye = normalize(eye() - vAt);
  // Boards and cloth are lit from both sides. Asking which side a triangle shows would turn the outline of every
  // round thing into dots, where the far side comes through between two pixels.
  if (dot(n, toEye) < -0.15) n = -n;
  vec3 albedo = vPaint.rgb;
  float rough = vPaint.a, metal = vFinish.x;
  int grain = int(vFinish.y + 0.5);
  float coat = 1.0;
  if (grain == ${GRAIN.wood}) {
    // The grain runs along the longest side, which is where u points.
    float ring = cloud(vec2(vUv.x * 0.35, vUv.y * 5.0) + vPaint.rg * 40.0);
    float fibre = cloud(vec2(vUv.x * 1.7, vUv.y * 46.0));
    albedo *= 0.8 + 0.26 * ring + 0.14 * fibre;
    rough *= 0.85 + 0.3 * fibre;
  } else if (grain == ${GRAIN.concrete}) {
    vec2 g = vAt.xz;
    float broad = cloud(g * 0.11) * 0.55 + cloud(g * 0.37 + 9.0) * 0.3 + cloud(g * 1.4 + 3.0) * 0.15;
    float fine = cloud(g * 7.0) * 0.6 + cloud(g * 19.0) * 0.4;
    // Saw cuts every two metres.
    vec2 cut = abs(fract((g + vec2(7.0, 4.0)) / 20.0) - 0.5) * 20.0;
    float joint = smoothstep(0.0, 0.05 + fwidth(g.x) + fwidth(g.y), 10.0 - max(cut.x, cut.y));
    albedo *= (0.62 + 0.62 * broad) * (0.9 + 0.2 * fine) * mix(0.35, 1.0, joint);
    rough *= 0.55 + 0.9 * broad;
    coat = joint * (0.7 + 0.5 * broad);
  } else if (grain == ${GRAIN.wall}) {
    vec2 g = vec2(vAt.x + vAt.z, vAt.y);
    albedo *= 0.88 + 0.16 * cloud(g * 0.13) + 0.08 * cloud(g * vec2(2.1, 0.7));
  } else if (grain == ${GRAIN.cloth}) {
    // Nylon with a fine weave: black from the front, silver where it turns away.
    float edge = 1.0 - max(dot(n, toEye), 0.0);
    albedo += 0.07 * edge * edge * edge;
    rough = 0.5;
    coat = 0.25;
  } else if (grain == ${GRAIN.roll}) {
    // Layers of paper seen from the end.
    albedo *= 0.8 + 0.2 * cloud(vec2(length(vUv - 0.5) * 90.0, 1.0));
  } else if (grain == ${GRAIN.screen}) {
    gl_FragColor = vec4(finder(vUv) * 0.8, 1.0);
    return;
  }
  // Thin rods turn through half a circle within a pixel. Their highlight has to be as wide, or it breaks into sparks.
  vec3 turn = fwidth(n);
  rough = min(1.0, sqrt(rough * rough + 0.35 * dot(turn, turn)));
  bool kicked = grain == ${GRAIN.camera};
  vec3 light = roomLight(vAt, n);
  if (kicked) light += lampLight(${KICKER}, vAt, n);
  light *= albedo * (1.0 - metal);
  float facing = max(dot(n, toEye), 0.0);
  // The last sliver before a surface turns away is thinner than a pixel, so what it mirrors would come and go in dots.
  float graze = pow(1.0 - facing, 5.0) * smoothstep(0.0, 0.3, facing);
  vec3 f0 = mix(vec3(0.04), albedo, metal);
  vec3 mirror = f0 + (max(vec3(1.0 - rough), f0) - f0) * graze;
  // Lamps are far brighter than white. Unclamped, no number of samples would smooth the edge of a highlight.
  light += min(mirror * coat * roomShine(vAt + n * 0.02, reflect(-toEye, n), rough, kicked), vec3(1.5));
  gl_FragColor = vec4(light, 1.0);
}`

const PAPER = /* glsl */ `
uniform vec3 uColor;
uniform float uBounce;
uniform float uDepth;
${PARS}
${GROUND_SHADOW_PARS}
${GOBO_PARS}
${GLOW_PARS}
void main() {
  vec3 n = normalize(gl_FrontFacing ? vFace : -vFace);
  vec3 toEye = normalize(eye() - vAt);
  // Devices only reach the part of the sheet that lies on the table.
  vec2 shade = groundLight(vWorld.xz) * touchLight(vWorld.xz, vAt.y);
  shade = mix(vec2(1.0), shade, smoothstep(0.3, 0.0, abs(vAt.y)));
  vec3 key = lampLight(0, vAt, n) * goboLight(vWorld);
  // A lamp behind the sheet shines through it.
  key += uColor * 0.3 * lampLight(0, vAt, -n);
  vec3 rest = uAir + lampLight(3, vAt, n);
  for (int i = 1; i < 3; i++) rest += lampLight(i, vAt, n) * lampOpen(i, vAt, n);
  // What lies on the table lights what hangs behind it, which makes the colour deeper in the bend.
  rest += uColor * uBounce * max(n.z, 0.0) * (1.0 - abs(vAt.y) / length(vec2(vAt.y, uDepth)));
  // Out of the key light, much of what arrives has been on the paper before. That keeps its shadows rich.
  rest *= (1.0 + 0.5 * uColor) / (1.0 + 0.5 * dot(uColor, vec3(0.2126, 0.7152, 0.0722)));
  // Matt paper still throws a little of a low light forward.
  float along = max(dot(reflect(-toEye, n), normalize(uLampAt[0] - vAt)), 0.0);
  key *= 1.0 + 0.35 * along * along * along;
  vec3 light = key * lampOpen(0, vAt, n) * mix(uShadowColor, vec3(1.0), shade.x);
  light += rest * mix(uShadowColor, vec3(1.0), shade.y * mix(1.0, shade.x, 0.35));
  light += screenGlow(vWorld, normalize(n * mat3(uToSet))) * shade.y;
  float fibre = 0.985 + 0.02 * cloud(vUv * 34.0) + 0.012 * hash(floor(vUv * 160.0));
  // A little light leaves the surface before it has taken on the colour, or a deep blue sheet would clip to one tone.
  gl_FragColor = vec4((uColor + 0.018) * light * fibre, 1.0);
}`

const DIFFUSER = /* glsl */ `
${PARS}
uniform vec3 uLamp;
void main() {
  if (!gl_FrontFacing) { gl_FragColor = vec4(vec3(0.004), 1.0); return; }
  vec2 p = vUv * 2.0 - 1.0;
  // Pulled tight at the rim, where the fabric puckers and the lip throws a shade on it.
  vec2 q = abs(p);
  float rim = max(q.x, q.y);
  float pucker = cloud(vec2((q.x > q.y ? p.y : p.x) * 26.0, rim * 2.0)) - 0.5;
  float shade = 1.0 - 0.5 * smoothstep(0.86, 1.0, rim) + 0.16 * pucker * smoothstep(0.45, 1.0, rim);
  // Hottest above the middle, where the flash points, and dimmer into the corners.
  p.y -= 0.12;
  float face = exp(-dot(p, p) * 1.25);
  gl_FragColor = vec4(uLamp * shade * mix(vec3(0.3, 0.292, 0.276), vec3(1.0), face), 1.0);
}`

function material(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines = {}) {
  return withLens(
    new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VERTEX, fragmentShader, side: THREE.DoubleSide }),
  )
}

/** Everything with paint on its vertices. `subject` is the size of the devices in the finder of the camera. */
export const thingsMaterial = (room: RoomUniforms, color: THREE.IUniform, subject: THREE.IUniform) =>
  material(THINGS, { ...room, uColor: color, uSubject: subject }, { PAINTED: '' })

export interface PaperUniforms {
  [name: string]: THREE.IUniform
  uColor: THREE.IUniform<THREE.Color>
  /** Light that the part on the table throws at the part behind it, and how deep that part is. */
  uBounce: THREE.IUniform<number>
  uDepth: THREE.IUniform<number>
}

export const paperMaterial = (room: RoomUniforms, paper: PaperUniforms, shadow: GroundShadow) =>
  material(PAPER, { ...room, ...shadow.uniforms, ...goboUniforms, ...glowUniforms, ...paper })

/** The white front of a softbox. */
export const diffuserMaterial = (room: RoomUniforms, lamp: THREE.IUniform) =>
  material(DIFFUSER, { ...room, uLamp: lamp })
