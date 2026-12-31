import type { Background, GradientStop } from '@packshot/core'
import * as THREE from 'three'
import { Fullscreen } from '../pipeline/fullscreen'
import { FROM_OKLAB, toOklab } from './oklab'

const MAX_STOPS = 8
const KINDS = { linear: 0, radial: 1, conic: 2, mesh: 3 } as const

const FRAGMENT = /* glsl */ `
uniform vec3 uLab[${MAX_STOPS}];
uniform vec3 uTangent[${MAX_STOPS}];
uniform float uPos[${MAX_STOPS}];
uniform vec2 uPoint[${MAX_STOPS}];
uniform int uCount;
uniform int uKind;
uniform float uAspect;
uniform float uAngle;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uGain;
${FROM_OKLAB}

vec3 along(float t) {
  if (t <= uPos[0]) return uLab[0];
  for (int i = 1; i < uCount; i++) {
    if (t > uPos[i]) continue;
    float span = uPos[i] - uPos[i - 1];
    float k = (t - uPos[i - 1]) / span;
    float k2 = k * k, k3 = k2 * k;
    return (2.0 * k3 - 3.0 * k2 + 1.0) * uLab[i - 1] + (k3 - 2.0 * k2 + k) * span * uTangent[i - 1]
         + (3.0 * k2 - 2.0 * k3) * uLab[i] + (k3 - k2) * span * uTangent[i];
  }
  return uLab[uCount - 1];
}

// Each stop is a point in the frame, and the nearest ones win. The gentle bend
// in the coordinates keeps the borders from reading as straight Voronoi edges.
vec3 mesh(vec2 p) {
  p += 0.07 * vec2(
    sin(p.y * 3.1 + 0.7) + 0.5 * sin(p.y * 5.3 + p.x * 2.0),
    sin(p.x * 2.7 + 2.1) + 0.5 * sin(p.x * 4.9 - p.y * 2.3)
  );
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < uCount; i++) {
    vec2 d = p - uPoint[i];
    float w = 1.0 / (dot(d, d) + 0.035);
    w *= w;
    sum += uLab[i] * w;
    total += w;
  }
  return sum / total;
}

void main() {
  // Origin top-left with height 1, like the document.
  vec2 p = (vec2(vUv.x, 1.0 - vUv.y) - uCenter) * vec2(uAspect, 1.0);
  vec2 dir = vec2(sin(uAngle), -cos(uAngle));
  vec3 c;
  if (uKind == 0) c = along(dot(p, dir) / (abs(dir.x) * uAspect + abs(dir.y)) + 0.5);
  else if (uKind == 1) c = along(length(p) / (0.5 * length(vec2(uAspect, 1.0)) * uRadius));
  else if (uKind == 2) {
    // Out and back, so a sweep closes without a seam.
    float turn = (atan(p.x, -p.y) - uAngle) / 6.28318530718;
    c = along(abs(fract(turn) * 2.0 - 1.0));
  } else c = mesh(p);
  outColor = vec4(fromOklab(c) * uGain, 1.0);
}
`

const vectors = () => Array.from({ length: MAX_STOPS }, () => new THREE.Vector3())

/** Slopes for a monotone cubic through the stops: no visible crease at a stop, no overshoot between them. */
function tangents(lab: THREE.Vector3[], pos: number[], count: number, out: THREE.Vector3[]) {
  const secant = (i: number, axis: 'x' | 'y' | 'z'): number => {
    // The colour holds before the first and after the last stop, unless the stop sits on the end.
    if (i < 0) return pos[0] > 0 ? 0 : secant(0, axis)
    if (i >= count - 1) return pos[count - 1] < 1 ? 0 : secant(count - 2, axis)
    const span = pos[i + 1] - pos[i]
    return span > 1e-5 ? (lab[i + 1][axis] - lab[i][axis]) / span : 0
  }
  for (let i = 0; i < count; i++)
    for (const axis of ['x', 'y', 'z'] as const) {
      const a = secant(i - 1, axis)
      const b = secant(i, axis)
      out[i][axis] = a * b > 0 ? (2 * a * b) / (a + b) : 0
    }
}

const byPosition = (a: GradientStop, b: GradientStop) => a.pos - b.pos

export function createGradient() {
  const pass = new Fullscreen(FRAGMENT, {
    uLab: { value: vectors() },
    uTangent: { value: vectors() },
    uPos: { value: new Array<number>(MAX_STOPS).fill(1) },
    uPoint: { value: Array.from({ length: MAX_STOPS }, () => new THREE.Vector2()) },
    uCount: { value: 2 },
    uKind: { value: 0 },
    uAspect: { value: 1 },
    uAngle: { value: 0 },
    uCenter: { value: new THREE.Vector2() },
    uRadius: { value: 1 },
    uGain: { value: 1 },
  })
  return {
    pass,
    set(b: Background, aspect: number) {
      const g = b.gradient
      const u = pass.uniforms
      const stops = [...g.stops].sort(byPosition)
      const angle = THREE.MathUtils.degToRad(g.angle)
      stops.forEach((s, i) => {
        toOklab(s.color, u.uLab.value[i])
        u.uPos.value[i] = s.pos
        // Mesh points keep their place along the gradient direction and fan out across it.
        const down = (s.pos - 0.5) * 1.5 * g.radius
        const side = (((i * 0.618034 + 0.2) % 1) - 0.5) * 1.5 * g.radius * aspect
        u.uPoint.value[i].set(
          Math.sin(angle) * down + Math.cos(angle) * side,
          -Math.cos(angle) * down + Math.sin(angle) * side,
        )
      })
      tangents(u.uLab.value, u.uPos.value, stops.length, u.uTangent.value)
      u.uCount.value = stops.length
      u.uKind.value = KINDS[g.kind]
      u.uAspect.value = aspect
      u.uAngle.value = angle
      u.uCenter.value.set(g.centerX, g.centerY)
      u.uRadius.value = g.radius
      u.uGain.value = b.brightness
    },
  }
}
