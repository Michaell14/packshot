import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import type { SetBuilder, SetContext } from '../contracts'
import { backdropUniforms } from '../lighting/backdrop'
import { StageModel, footprint, groundGrid, horizon } from './kit/stage-set'
import type { SurfaceMaterial } from './kit/surface-material'
import { WAVES, WAVES_BODY } from './kit/waves'

/**
 * Water in a studio. It ends at a wall and mirrors it: brightly at a glancing
 * angle, while a wave that leans towards the camera lets one see the dark
 * depth. A lamp that lights the wall lies on the waves as a broken path.
 */
const STUDIO = {
  pars: /* glsl */ `
uniform sampler2D uBackdrop;
/** Slope below the horizon at which the water ends. */
uniform float uEdge;
/** Lamp behind the devices. xy: way to it on the level, z: its slope above the horizon. */
uniform vec3 uPath;
#define LOOKS 6
`,
  light: /* glsl */ `
vec3 ray = reflect(-toEye, bent);
float level = max(length(ray.xz), 1e-3);
// The wall is near, so the water shows it as far above its edge as the look goes below it. Waves too small for a
// pixel lean the look up and down, and what they mirror is always above the edge. Every sub-sample looks at other
// heights in between, but it takes a few looks each, or a sunset in the backdrop leaves grains on the water. Ripples
// also throw the look to the sides, here more and there less, which breaks up the mirror image of something upright.
float rise = max(ray.y / level, 0.0);
float blur = 4.0 * sqrt(waves.lost);
float first = uMirror.z == 0.0 ? 0.5 : fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uMirror.z * 0.15915494);
float broken = softNoise(vSurface.xz * vec2(1.7, 6.3));
float aside = 0.16 * blur + 0.06 * broken * broken;
vec4 wall = vec4(0.0);
for (int i = 0; i < LOOKS; i++) {
  float to = abs(rise + blur * ((float(i) + first) / float(LOOKS) - 0.5)) - 2.0 * uEdge;
  vec2 way = ray.xz + vec2(-ray.z, ray.x) * aside * (fract(3.0 * first + 0.381966 * float(i)) - 0.5);
  vec4 spot = uMirrorProject * vec4(way.x / level, to, way.y / level, 0.0);
  wall += texture2D(uBackdrop, clamp(spot.xy / max(spot.w, 1e-3) * 0.5 + 0.5, 0.004, 0.996)) / float(LOOKS);
}
rise -= 2.0 * uEdge;
vec3 toWall = vec3(ray.x / level, rise, ray.z / level);
wall.rgb *= wallLight(toWall);
float steep = sqrt(pow(max(dot(bent, toEye), 0.0), 2.0) + 0.009 + waves.lost);
float mirrored = 0.02 + 0.98 * pow(1.0 - min(steep, 1.0), 5.0);
vec2 miss = vec2(dot(toWall.xz, vec2(-uPath.y, uPath.x)) / 0.085, (rise - uPath.z) / (0.05 + 2.0 * sqrt(waves.lost)));
// It stands out against any wall and never burns out.
vec3 lamp = mix(wall.rgb, vec3(brightness(wall.rgb)), 0.3) * mix(5.0, 2.4, min(brightness(wall.rgb) * 1.3, 1.0)) * exp(-dot(miss, miss));
// From above one looks into it, and light that went through a coloured room makes it glow a little.
vec3 deep = diffuseColor.rgb * (0.6 + 6.0 * brightness(wall.rgb));
deep = (deep + pow(wall.rgb, vec3(1.3)) * 0.42 * smoothstep(0.2, 0.75, steep)) * mix(0.4, 1.0, setLight.y);
rgb = (mix(deep, wall.rgb, mirrored) + lamp * mirrored) * cover;
alpha = cover * (1.0 - mirrored * (1.0 - wall.a));
`,
}

/** Open water. Every wave shows another part of the sky than the one before, and the lamps on the side it leans to. */
const GLINT = /* glsl */ `
float lean = dot(bent.xz, normalize(toEye.xz + 1e-4));
vec3 lamps = uGlint.rgb;
float there = near * exp(-waves.far * uGlint.w);
float dark = smoothstep(0.0, 0.05, -lean) * 0.4 * there;
rgb = rgb * (1.0 - dark) + lamps * (smoothstep(0.0, 0.06, lean) * 0.22 * there * setLight.y);
alpha += (1.0 - alpha) * dark;
`

/** Dark water. The devices stand in it and send out a few rings. */
class Water extends StageModel {
  protected readonly face: SurfaceMaterial
  private plane: THREE.Mesh
  private shore = { value: new THREE.Vector2() }
  private glint = { value: new THREE.Vector4() }
  private edge = { value: 0 }
  private lamp = { value: new THREE.Vector3() }
  /** Extents of the devices: across the ground, and the larger one of that and their height. */
  private width = 1
  private size = 1

  /** `open` water is a backdrop of its own. This adds what the devices do to it: a reflection, and rings around them. */
  constructor(
    ctx: SetContext,
    private open: boolean,
  ) {
    super(ctx)
    this.face = this.surface({
      ground: true,
      catcher: open,
      hook: {
        pars: `${WAVES}
/** Colour of the light on open water, and how soon the waves of the devices die out on it. */
uniform vec4 uGlint;
${open ? '' : STUDIO.pars}`,
        body: WAVES_BODY,
        light: open ? GLINT : STUDIO.light,
        uniforms: {
          uShore: this.shore,
          uClock: ctx.clock,
          uGlint: this.glint,
          uEdge: this.edge,
          uPath: this.lamp,
          uBackdrop: backdropUniforms.uBackdrop,
          uWaves: { value: open ? new THREE.Vector2(0.035, 0.12) : new THREE.Vector2(0.03, 1) },
        },
      },
    })
    if (open) this.face.opacity = 0
    this.plane = new THREE.Mesh(groundGrid(), this.face.material)
    this.plane.renderOrder = -10
    this.root.add(this.plane)
    this.sunken.push(this.plane)
  }

  protected layout(shot: Shot, ctx: SetContext) {
    const { set } = shot
    const scale = this.open ? 1 : set.scale
    const f = footprint(shot, ctx)
    this.root.position.set(f.x, ctx.groundY, f.z)
    this.plane.scale.set(scale, 1, scale)
    this.shore.value.set(f.width, f.depth).multiplyScalar(0.4 / scale)
    this.width = f.width
    this.size = Math.max(f.across, f.height)
    this.face.apply('water', set)
    if (!this.open) return
    const { r, g, b } = tint.set(shot.background.animated.colors.at(-1)!)
    this.glint.value.set(r * GLOW, g * GLOW, b * GLOW, 0.9)
  }

  protected aim(camera: THREE.PerspectiveCamera) {
    const { groundY, light } = this.ctx
    const last = horizon(camera, groundY)
    if (this.open) {
      this.face.fade(last, last + 0.09)
      return
    }
    away.copy(this.root.position).sub(camera.position)
    const height = -away.y
    away.y = 0
    const distance = Math.max(away.length(), 1e-3)
    away.divideScalar(distance)
    // Seen from low above it, the water goes on to the horizon. A sunset or a sky in the backdrop has its own there.
    const wall = height / (distance + FAR_EDGE * this.size)
    const edge = Math.max(last, wall * THREE.MathUtils.smoothstep(wall, 0.01, 0.05))
    this.edge.value = edge
    this.face.fade(edge, edge + Math.max(edge * 0.05, SOFT_EDGE))
    // The lamp stands on the side that the key light comes from, just far enough to look past the devices.
    const side = -away.z * light.direction.x + away.x * light.direction.z < 0 ? -1 : 1
    const aside = (side * (0.5 * this.width + 0.12 * this.size)) / distance
    this.lamp.value.set(away.x - away.z * aside, away.z + away.x * aside, 0.1 - edge).normalize()
    this.lamp.value.z = 0.1 - edge
  }

  dispose() {
    this.plane.geometry.dispose()
    super.dispose()
  }
}

const tint = new THREE.Color()
const away = new THREE.Vector3()
/** Distance from the devices to the wall behind the water, in sizes of the devices. */
const FAR_EDGE = 9
/** Slope over which water emerges from the wall. A backdrop has a horizon of its own, and a sharp edge would add a second. */
const SOFT_EDGE = 0.008
/** Share of the light on the backdrop that the waves of the devices throw back. They must not outshine it. */
const GLOW = 0.3

export const water: SetBuilder = (ctx) => new Water(ctx, false)
export const pond: SetBuilder = (ctx) => new Water(ctx, true)
