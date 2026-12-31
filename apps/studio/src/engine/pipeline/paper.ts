import * as THREE from 'three'
import { Fullscreen, makeTarget, seldom } from './fullscreen'
import { COMMON } from './shaders'

/** Milliseconds a sheet takes from the top of the picture to the bottom. */
const FALL = 280
/** Longest time between two frames that the shutter follows. A slower machine would smear the hem over everything. */
const FRAME = 34

/** All in heights of the picture: how far the hem hangs through in its middle, its curl, and the shadow under it. */
const SAG = 0.02
const CURL = 0.026
const SHADE = 0.045

/**
 * Two finished pictures of the same scene in front of two papers, with the hem of the new sheet somewhere between them.
 * Where they hardly differ there is no paper but something in front of it, so the hem passes behind that by itself.
 */
const HEM = /* glsl */ `
uniform sampler2D tOld, tNew;
/** Upwards in the studio, for a camera that is tilted. */
uniform vec2 uUp;
/** How far apart the two colours of paper are on the screen. */
uniform float uChange;
uniform float uAspect, uHem, uTravel, uStrength;
${COMMON}
#define SHUTTER 8

/** What the hem does to the light \`y\` above it. */
vec3 lit(vec3 c, float y) {
  const vec3 dark = vec3(0.063, 0.043, 0.016);
  if (y < 0.0) return mix(c, dark, 0.6 * pow(max(0.0, 1.0 + y / ${SHADE}), 2.0));
  // A tube of paper: bright where it faces the lamps above, dark underneath and in the fold where it begins.
  float turn = 1.0 - y / ${CURL};
  if (turn < -0.3) return c;
  c = mix(c, min(2.0 * c, 1.0), 0.32 * exp(-pow((turn - 0.42) / 0.18, 2.0)));
  return mix(c, dark, 0.14 * exp(-pow(turn / 0.12, 2.0)) + 0.5 * pow(clamp((turn - 0.55) / 0.45, 0.0, 1.0), 1.5));
}
void main() {
  vec4 was = texture(tOld, vUv), is = texture(tNew, vUv);
  float paper = uStrength * smoothstep(0.12, 0.45, distance(was.rgb, is.rgb) / uChange);
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float across = 2.0 * dot(p, vec2(uUp.y, -uUp.x)) / (uAspect * abs(uUp.y) + abs(uUp.x));
  float y = dot(p, uUp) - uHem + ${SAG} * (1.0 - across * across);
  float pixel = fwidth(y);
  // The shutter is open while the hem moves on.
  float j = hash12(gl_FragCoord.xy);
  outColor = vec4(0.0);
  for (int i = 0; i < SHUTTER; i++) {
    float at = y + uTravel * ((float(i) + j) / float(SHUTTER) - 0.5);
    vec4 c = mix(was, is, clamp(0.5 + at / pixel, 0.0, 1.0));
    outColor += vec4(mix(c.rgb, lit(c.rgb, at), paper), c.a);
  }
  outColor /= float(SHUTTER);
}
`

/** Papers closer to each other than this have less and less of a hem, or noise in the picture would be taken for one. */
const APART = 0.12

const smooth = (k: number) => k * k * (3 - 2 * k)

/** What changes about the paper, and how the camera is held. */
export interface Change {
  from: string
  to: string
  /** Degrees. */
  roll: number
}

/** Draws new paper as it comes down over the picture that was there before. */
export class Paper {
  /** The picture before the change, and the one after it. Both are drawn once, so a frame of the fall is a single pass. */
  private old = picture()
  private next = picture()
  private hem = seldom(
    new Fullscreen(HEM, {
      tOld: { value: null as THREE.Texture | null },
      tNew: { value: null as THREE.Texture | null },
      uChange: { value: 1 },
      uUp: { value: new THREE.Vector2(0, 1) },
      uAspect: { value: 1 },
      uHem: { value: 0 },
      uTravel: { value: 0 },
      uStrength: { value: 0 },
    }),
  )
  private start = 0
  private last = 0

  /** Where to put the picture that the sheet covers. */
  before(width: number, height: number): THREE.WebGLRenderTarget {
    this.old.setSize(width, height)
    return this.old
  }

  /** Where to put the picture that comes with the sheet. The fall begins with the next `draw`. */
  after({ from, to, roll }: Change): THREE.WebGLRenderTarget {
    const { width, height } = this.old
    const u = this.hem.uniforms
    this.next.setSize(width, height)
    this.start = 0
    const [a, b] = [from, to].map((hex) => new THREE.Color(hex).convertLinearToSRGB())
    u.uChange.value = Math.max(0.01, Math.hypot(b.r - a.r, b.g - a.g, b.b - a.b))
    const turn = THREE.MathUtils.degToRad(roll)
    u.uUp.value.set(-Math.sin(turn), Math.cos(turn))
    u.uAspect.value = width / height
    return this.next
  }

  /** Draws the sheet where it is now. Returns whether it is still falling. */
  draw(renderer: THREE.WebGLRenderer, out: THREE.WebGLRenderTarget | null = null): boolean {
    const now = performance.now()
    // The picture after the change is due in this very frame, so the sheet has already come a little way.
    this.start ||= now - 16
    const x = Math.min(1, (now - this.start) / FALL)
    const k = smooth(x)
    const u = this.hem.uniforms
    const { x: side, y: up } = u.uUp.value
    const half = (u.uAspect.value * Math.abs(side) + Math.abs(up)) / 2
    const way = 2 * half + SAG + CURL + SHADE
    u.tOld.value = this.old.texture
    u.tNew.value = this.next.texture
    u.uHem.value = half - k * way
    u.uTravel.value = (way * 6 * x * (1 - x) * Math.min(FRAME, now - (this.last || now - 16))) / FALL / 2
    // It is still curled when it starts, and lies flat when it has arrived.
    u.uStrength.value = Math.min(1, k / 0.06, u.uChange.value / APART) * (1 - k ** 8)
    this.last = now
    this.hem.render(renderer, out)
    return x < 1
  }

  /** Stops a sheet where it is. That is the picture which the next one covers. */
  halt(renderer: THREE.WebGLRenderer) {
    const now = picture()
    now.setSize(this.old.width, this.old.height)
    this.draw(renderer, now)
    this.old.dispose()
    this.old = now
  }

  /** Lets go of the pictures. */
  rest() {
    this.start = this.last = 0
    this.old.setSize(4, 4)
    this.next.setSize(4, 4)
  }

  dispose() {
    this.old.dispose()
    this.next.dispose()
    this.hem.dispose()
  }
}

const picture = () => makeTarget(4, 4, { type: THREE.UnsignedByteType })
