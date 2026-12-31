import * as THREE from 'three'

/**
 * Building blocks for light rigs: a domed room and flat emitters hung on it.
 *
 * Real softboxes are never evenly lit. They are hottest near the lamp, fall
 * off towards one side and end in a soft lip. Those gradients are what makes a
 * metal edge look machined instead of painted, so every emitter carries them.
 *
 * Emitters draw in list order, back to front. A black one is a flag: it hides
 * whatever hangs behind it and puts a dark, defining line into a highlight.
 */

type Direction = [azimuth: number, elevation: number]

export interface PanelOptions {
  /** Direction from the subject, in degrees. Azimuth 0 is behind the camera, 90 is to its right. */
  at: Direction
  /** Apparent width and height in degrees. */
  size: [number, number]
  /** Radiance at the brightest point. White paper in a well exposed shot is about 0.8. */
  level?: number
  color?: THREE.ColorRepresentation
  /** Soft lip as a fraction of the half size. */
  feather?: number
  /** Brightness lost towards the right and upper edge, -1..1. Negative values dim the other side. */
  fall?: [number, number]
  /** 0 is evenly lit, 1 is a tight hotspot in the middle. */
  core?: number
  /** Corner rounding, 1 is an ellipse. */
  round?: number
  /** Radius of a hole in the middle, 0..1. Turns an ellipse into a ring. */
  hole?: number
  /** Rotation in its own plane, in degrees. */
  spin?: number
}

export interface RoomOptions {
  /** Radiance of ceiling, horizon and floor. */
  top: number
  horizon: number
  bottom: number
  topColor?: THREE.ColorRepresentation
  horizonColor?: THREE.ColorRepresentation
  bottomColor?: THREE.ColorRepresentation
  /** How quickly the horizon gives way to ceiling and floor. Small is quick. */
  blend?: number
  /** A broad glow on the walls, such as a lit backdrop or the sky around the sun. */
  glow?: { at: Direction; level: number; color?: THREE.ColorRepresentation; /** Degrees. */ size: number }
}

const DISTANCE = 10
const RAD = Math.PI / 180

const direction = ([azimuth, elevation]: Direction) =>
  new THREE.Vector3(
    Math.sin(azimuth * RAD) * Math.cos(elevation * RAD),
    Math.sin(elevation * RAD),
    Math.cos(azimuth * RAD) * Math.cos(elevation * RAD),
  )

const radiance = (color: THREE.ColorRepresentation = '#ffffff', level = 1) => new THREE.Color(color).multiplyScalar(level)

const PANEL_VERTEX = /* glsl */ `
varying vec2 vPoint;
void main() {
  vPoint = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const PANEL_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec2 uHalf;
/** x: feather, y: core, z: corner radius, w: hole. */
uniform vec4 uShape;
uniform vec2 uFall;
varying vec2 vPoint;
void main() {
  vec2 p = vPoint / uHalf;
  float reach = min(uHalf.x, uHalf.y);
  vec2 q = abs(vPoint) - uHalf + reach * uShape.z;
  float outside = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - reach * uShape.z;
  // Discs and rings follow the ellipse instead of the box.
  if (uShape.z > 0.99) outside = (length(p) - 1.0) * reach;
  float lip = max(reach * uShape.x, 1e-3);
  float cover = smoothstep(0.0, lip, -outside);
  if (uShape.w > 0.0) cover *= smoothstep(0.0, lip, (length(p) - uShape.w) * reach);
  vec2 ramp = 1.0 - max(vec2(0.0), uFall * p * 0.5 + abs(uFall) * 0.5);
  float hot = mix(1.0, exp(-dot(p, p) * 2.2), uShape.y);
  gl_FragColor = vec4(uColor * ramp.x * ramp.y * hot, cover);
}`

export function panel(o: PanelOptions): THREE.Mesh {
  const half = o.size.map((degrees) => Math.tan(Math.min(degrees, 165) * 0.5 * RAD) * DISTANCE) as [number, number]
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(half[0] * 2, half[1] * 2),
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: radiance(o.color, o.level) },
        uHalf: { value: new THREE.Vector2(...half) },
        uShape: { value: new THREE.Vector4(o.feather ?? 0.12, o.core ?? 0.25, o.round ?? 0.08, o.hole ?? 0) },
        uFall: { value: new THREE.Vector2(...(o.fall ?? [0, 0])) },
      },
      vertexShader: PANEL_VERTEX,
      fragmentShader: PANEL_FRAGMENT,
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  )
  mesh.position.copy(direction(o.at)).multiplyScalar(DISTANCE)
  // Straight up and down, keep "up" on the panel pointing away from the camera.
  if (Math.abs(o.at[1]) > 89.9) mesh.up.set(0, 0, -Math.sign(o.at[1]))
  // Plane fronts look along +Z, and lookAt aims +Z of a mesh at the target: right stays right from the subject.
  mesh.lookAt(0, 0, 0)
  mesh.rotateZ((o.spin ?? 0) * RAD)
  return mesh
}

/** Negative fill: a matt black board. */
export const flag = (o: Omit<PanelOptions, 'level' | 'color' | 'core' | 'fall'>): THREE.Mesh =>
  panel({ feather: 0.3, ...o, color: '#000000', core: 0 })

export function room(o: RoomOptions): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 24),
    new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: radiance(o.topColor, o.top) },
        uHorizon: { value: radiance(o.horizonColor, o.horizon) },
        uBottom: { value: radiance(o.bottomColor, o.bottom) },
        uBlend: { value: o.blend ?? 0.7 },
        uGlow: { value: radiance(o.glow?.color, o.glow?.level ?? 0) },
        uGlowAt: { value: direction(o.glow?.at ?? [0, 0]) },
        uGlowSharp: { value: 1 / (1 - Math.cos((o.glow?.size ?? 60) * RAD)) },
      },
      vertexShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uTop, uHorizon, uBottom, uGlow, uGlowAt;
uniform float uBlend, uGlowSharp;
varying vec3 vDirection;
void main() {
  vec3 d = normalize(vDirection);
  vec3 c = mix(uHorizon, d.y > 0.0 ? uTop : uBottom, pow(abs(d.y), uBlend));
  c += uGlow * exp((dot(d, uGlowAt) - 1.0) * uGlowSharp);
  gl_FragColor = vec4(c, 1.0);
}`,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
    }),
  )
  mesh.renderOrder = -1
  return mesh
}

export function studio(...objects: THREE.Mesh[]): THREE.Scene {
  const scene = new THREE.Scene()
  objects.forEach((o, i) => {
    if (o.renderOrder === 0) o.renderOrder = i + 1
    scene.add(o)
  })
  return scene
}
