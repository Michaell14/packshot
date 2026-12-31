import * as THREE from 'three'
import { FILM } from './pipeline/film'
import { solidGlass } from './solid-glass'
import { filmUniforms, withLens } from './uniforms'

export interface MetalOptions {
  color: string
  roughness?: number
  /** 0..1 strength of the directional highlight on brushed surfaces. */
  brushed?: number
  /** Brush direction in radians, relative to the surface tangent (U axis). */
  brushAngle?: number
  /** Fine bead-blast sparkle. */
  grain?: number
  /** Hard anodised or PVD layer over the metal. */
  coat?: number
  metalness?: number
}

export interface GlassOptions {
  color?: string
  roughness?: number
  /** Visible tint through thin glass, 0 is opaque. */
  transparency?: number
  coat?: number
  envMapIntensity?: number
}

export interface PlasticOptions {
  color: string
  roughness?: number
  coat?: number
  sheen?: number
}

/** Uniforms a screen material exposes to the stage. */
export interface ScreenUniforms {
  uMap: { value: THREE.Texture | null }
  uHasMap: { value: number }
  /** Maps screen UV (origin top-left) to texture UV: scale.xy, offset.zw. */
  uFrame: { value: THREE.Vector4 }
  /** The part of the picture that is used, from its top left to its bottom right. */
  uCrop: { value: THREE.Vector4 }
  /** The part of the picture whose edges go on outside of it, like `uCrop`. Endless where they do not. */
  uHold: { value: THREE.Vector4 }
  /**
   * Fit `split`: where the line between two panes is and half its width, across the screen, and how much further on in the
   * picture the second one looks. The line is out of reach without panes.
   */
  uPane: { value: THREE.Vector4 }
  /** Corner radius of the picture and its size, in its own pixels. */
  uRounding: { value: THREE.Vector3 }
  uFill: { value: THREE.Color }
  uBrightness: { value: number }
  uTexSize: { value: THREE.Vector2 }
  /** 1 when the device lies on its side and the picture stays upright. */
  uTurned: { value: number }
}

let grainTexture: THREE.DataTexture | null = null

/** Tiling blue-ish noise used as a micro normal map on blasted metal. */
function grainNormals(): THREE.DataTexture {
  if (grainTexture) return grainTexture
  const n = 256
  const h = new Float32Array(n * n)
  let seed = 7
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < h.length; i++) h[i] = rand()
  const at = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)]
  const data = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = at(x + 1, y) - at(x - 1, y)
      const dy = at(x, y + 1) - at(x, y - 1)
      const v = new THREE.Vector3(-dx, -dy, 1.6).normalize()
      const i = (y * n + x) * 4
      data[i] = (v.x * 0.5 + 0.5) * 255
      data[i + 1] = (v.y * 0.5 + 0.5) * 255
      data[i + 2] = (v.z * 0.5 + 0.5) * 255
      data[i + 3] = 255
    }
  }
  grainTexture = new THREE.DataTexture(data, n, n)
  grainTexture.wrapS = grainTexture.wrapT = THREE.RepeatWrapping
  grainTexture.generateMipmaps = true
  grainTexture.minFilter = THREE.LinearMipmapLinearFilter
  grainTexture.magFilter = THREE.LinearFilter
  grainTexture.anisotropy = 8
  grainTexture.needsUpdate = true
  return grainTexture
}

/** Farther than any spot of a display is from the picture on it. */
export const FAR = 1e4

/** Finds a spot of a display in the picture on it, and tells whether there is any picture. */
export const PICTURE_AT = /* glsl */ `
uniform vec4 uFrame;
uniform vec4 uCrop;
uniform vec4 uHold;
uniform vec4 uPane;
vec2 pictureAt(vec2 spot, out float there) {
  vec2 uv = clamp(spot, 0.0, 1.0) * uFrame.xy + uFrame.zw + step(uPane.x, spot.x) * uPane.zw;
  // From afar a pixel covers many of the picture, and would catch the hairline at its edge again. Letters are not far.
  vec2 reach = min(fwidth(uv), (uHold.zw - uHold.xy) * 0.004);
  uv = clamp(uv, uHold.xy + reach, uHold.zw - reach);
  vec2 inside = step(uCrop.xy, uv) * step(uv, uCrop.zw);
  // At least a pixel to either side: the ones along it would take their size from the jump to the other pane.
  float near = fwidth(spot.x);
  there = inside.x * inside.y * clamp((abs(spot.x - uPane.x) - max(uPane.y, near)) / max(near, 1e-6) + 0.5, 0.0, 1.0);
  return uv;
}
`

const SCREEN_PARS = /* glsl */ `
${FILM}
${PICTURE_AT}
uniform float uPhoto;
uniform sampler2D uMap;
uniform float uHasMap;
uniform vec3 uFill;
uniform float uBrightness;
uniform vec2 uTexSize;
uniform vec3 uRounding;
varying vec2 vScreenUv;

// Catmull-Rom in five taps. Keeps interface text crisp when a macro shot
// magnifies the source, where plain bilinear goes soft.
vec4 sampleSharp(vec2 uv) {
  vec2 texel = uv * uTexSize;
  vec2 fw = fwidth(texel);
  float mag = max(fw.x, fw.y);
  if (mag > 0.9) return texture2D(uMap, uv);
  vec2 p1 = floor(texel - 0.5) + 0.5;
  vec2 f = texel - p1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 t0 = (p1 - 1.0) / uTexSize;
  vec2 t3 = (p1 + 2.0) / uTexSize;
  vec2 t12 = (p1 + w2 / w12) / uTexSize;
  vec4 c = textureLod(uMap, vec2(t12.x, t0.y), 0.0) * w12.x * w0.y
         + textureLod(uMap, vec2(t0.x, t12.y), 0.0) * w0.x * w12.y
         + textureLod(uMap, vec2(t12.x, t12.y), 0.0) * w12.x * w12.y
         + textureLod(uMap, vec2(t3.x, t12.y), 0.0) * w3.x * w12.y
         + textureLod(uMap, vec2(t12.x, t3.y), 0.0) * w12.x * w3.y;
  float total = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(c / total, 0.0);
}

/** How much of a spot is within the rounded corners of the picture. */
float rounded(vec2 uv) {
  if (uRounding.x <= 0.0) return 1.0;
  vec2 at = (uv - uCrop.xy) / (uCrop.zw - uCrop.xy) - 0.5;
  vec2 d = (abs(at) - 0.5) * uRounding.yz + uRounding.x;
  float beyond = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uRounding.x;
  return clamp(0.5 - beyond / max(fwidth(beyond), 1e-4), 0.0, 1.0);
}

vec3 screenColor() {
  float there;
  vec2 uv = pictureAt(vScreenUv, there);
  vec4 c = sampleSharp(uv);
  float a = c.a * there * rounded(uv) * uHasMap;
  vec3 light = mix(uFill, c.rgb, a) * uBrightness;
  return uPhoto > 0.5 ? unphoto(natural(light)) : light;
}
`

/**
 * Every material in the scene comes from here. The kit owns caching (devices
 * share programs and materials where they can) and makes sure depth of field
 * works on all of them.
 */
export class MaterialKit {
  private cache = new Map<string, THREE.Material>()

  private memo<T extends THREE.Material>(key: string, make: () => T): T {
    let m = this.cache.get(key) as T | undefined
    if (!m) {
      m = make()
      m.name ||= key
      this.cache.set(key, m)
    }
    return m
  }

  metal(o: MetalOptions): THREE.MeshPhysicalMaterial {
    return this.memo(`metal:${JSON.stringify(o)}`, () => {
      const m = new THREE.MeshPhysicalMaterial({
        color: o.color,
        metalness: o.metalness ?? 1,
        roughness: o.roughness ?? 0.32,
        clearcoat: o.coat ?? 0,
        clearcoatRoughness: 0.2,
      })
      if (o.brushed) {
        m.anisotropy = o.brushed
        m.anisotropyRotation = o.brushAngle ?? 0
      }
      if (o.grain) {
        const map = grainNormals()
        m.normalMap = map
        m.normalScale.setScalar(o.grain)
      }
      return withLens(m)
    })
  }

  glass(o: GlassOptions = {}): THREE.MeshPhysicalMaterial {
    return this.memo(`glass:${JSON.stringify(o)}`, () => {
      const m = new THREE.MeshPhysicalMaterial({
        color: o.color ?? '#050506',
        metalness: 0,
        roughness: o.roughness ?? 0.04,
        ior: 1.52,
        clearcoat: o.coat ?? 0,
        clearcoatRoughness: 0.03,
      })
      if (o.envMapIntensity !== undefined) m.envMapIntensity = o.envMapIntensity
      if (o.transparency) {
        m.transparent = true
        m.opacity = 1 - o.transparency
        m.depthWrite = false
      }
      return withLens(m)
    })
  }

  plastic(o: PlasticOptions): THREE.MeshPhysicalMaterial {
    return this.memo(`plastic:${JSON.stringify(o)}`, () => {
      const m = new THREE.MeshPhysicalMaterial({
        color: o.color,
        metalness: 0,
        roughness: o.roughness ?? 0.5,
        clearcoat: o.coat ?? 0,
        clearcoatRoughness: 0.25,
      })
      if (o.sheen) {
        m.sheen = o.sheen
        m.sheenRoughness = 0.5
        m.sheenColor.set('#ffffff')
      }
      return withLens(m)
    })
  }

  /** Matte modelling clay. Not shared, because every device picks its own colour and may animate it. */
  clay(): THREE.MeshPhysicalMaterial {
    return withLens(new THREE.MeshPhysicalMaterial({ metalness: 0, roughness: 0.72 }))
  }

  /** Clear glass for devices shown as a transparent shell. */
  clear(): THREE.MeshPhysicalMaterial {
    return this.custom('clear', solidGlass)
  }

  /** Light-absorbing black for ports, grilles and gaps. */
  void(): THREE.MeshBasicMaterial {
    return this.memo('void', () => withLens(new THREE.MeshBasicMaterial({ color: '#020202' })))
  }

  /** Self-lit accent such as a status LED. */
  emissive(color: string, intensity = 1): THREE.MeshBasicMaterial {
    return this.memo(`emissive:${color}:${intensity}`, () => {
      const m = new THREE.MeshBasicMaterial({ color })
      m.color.multiplyScalar(intensity)
      return withLens(m)
    })
  }

  /** Any custom built-in material, cached by key and lens-aware. */
  custom<T extends THREE.Material>(key: string, make: () => T): T {
    return this.memo(`custom:${key}`, () => withLens(make()))
  }

  /**
   * One material per screen (never shared). Emission is the media itself and
   * the cover glass adds studio reflections on top. Geometry must provide `uv`
   * with (0,0) at the bottom-left of the active area.
   */
  screen(): THREE.MeshPhysicalMaterial & { userData: { screen: ScreenUniforms } } {
    const m = new THREE.MeshPhysicalMaterial({
      color: '#000000',
      metalness: 0,
      roughness: 0.05,
      ior: 1.5,
      clearcoat: 0,
    })
    const u: ScreenUniforms = {
      uMap: { value: null },
      uHasMap: { value: 0 },
      uFrame: { value: new THREE.Vector4(1, 1, 0, 0) },
      uCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
      uHold: { value: new THREE.Vector4(-FAR, -FAR, FAR, FAR) },
      uPane: { value: new THREE.Vector4(FAR, 0, 0, 0) },
      uRounding: { value: new THREE.Vector3() },
      uFill: { value: new THREE.Color('#0b0b0c') },
      uBrightness: { value: 1 },
      uTexSize: { value: new THREE.Vector2(1, 1) },
      uTurned: { value: 0 },
    }
    // Tells the lights that this glass lies over a picture.
    m.defines = { ...m.defines, PICTURE: '' }
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u, filmUniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTurned;\nvarying vec2 vScreenUv;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvScreenUv = 1.0 - (uTurned > 0.5 ? uv.yx : vec2(1.0 - uv.x, uv.y));',
        )
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${SCREEN_PARS}`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = screenColor();')
    }
    m.customProgramCacheKey = () => 'screen'
    m.userData.screen = u
    return withLens(m) as THREE.MeshPhysicalMaterial & { userData: { screen: ScreenUniforms } }
  }

  dispose() {
    for (const m of this.cache.values()) m.dispose()
    this.cache.clear()
  }
}
