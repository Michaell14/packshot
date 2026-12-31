import { GROUND_SHADOW_PARS } from '../../lighting/ground-shadow'
import { WALL_LIGHT_PARS } from '../../lighting/wall-light'
import { UNDEVELOPED } from '../../pipeline/film'
import { MIRROR_PARS } from './reflection'
import { SOLID_SHADOW_PARS } from './solid-shadow'

/** Most solids a set may hand to the shader for ambient occlusion. */
export const MAX_PIECES = 8

/**
 * Hills between the camera and the devices give way. They would hide what the
 * picture is about, or swallow the camera. Returns how much of the slope is left.
 */
export const YIELD_PARS = /* glsl */ `
uniform vec2 uYield;
float giveWay(inout vec3 p) {
  float t = distance((modelMatrix * vec4(p, 1.0)).xz, cameraPosition.xz) * uYield.y;
  if (t >= 1.0) return 1.0;
  float look = max(1.0 - t, 0.0);
  float most = look * (uYield.x - 0.45 * abs(uYield.x) - 0.04) + 3.0 * smoothstep(0.82, 1.0, t);
  float soft = 0.02 + 0.3 * abs(uYield.x) * look;
  float over = clamp(0.5 + 0.5 * (p.y - most) / soft, 0.0, 1.0);
  p.y = mix(p.y, most, over) - soft * over * (1.0 - over);
  return 1.0 - over;
}
`

export const VERTEX_PARS = /* glsl */ `
#include <common>
#ifdef HAZE
  ${YIELD_PARS}
#endif
varying vec3 vWorld;
varying vec3 vSurface;
varying vec3 vFacing;
varying vec4 vClip;
#ifdef OFFSET_SURFACE
  attribute vec3 surface;
#endif
#ifdef BAKED_OCCLUSION
  /** x: open sky, y: how far devices are, from 0 at their outline to 1. */
  attribute vec2 occlusion;
  varying vec2 vOcclusion;
#endif
`

/**
 * The ground continues behind the camera, where a circle of confusion has no
 * meaning. Extending the lens model linearly keeps triangles that cross the
 * camera plane straight. Goes after `project_vertex`.
 */
export const LENS_BEHIND = /* glsl */ `
if (uFocus.x > 0.0 && -mvPosition.z < 1e-3) {
  gl_Position.xy = (projectionMatrix * mvPosition).xy + lensShift(1e6) * (uFocus.y * 0.5 - mvPosition.z - uFocus.z);
}
`

export const VERTEX_PROJECT = /* glsl */ `
// Where ground gives way it keeps the light it had, or it would lie in the shadow of its former self.
vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vFacing = objectNormal;
#ifdef HAZE
  vFacing = mix(vec3(0.0, 1.0, 0.0), objectNormal, giveWay(transformed));
#endif
#include <project_vertex>
#ifdef OFFSET_SURFACE
  vSurface = surface;
#else
  vSurface = transformed;
#endif
#ifdef BAKED_OCCLUSION
  vOcclusion = occlusion;
#endif
${LENS_BEHIND}
vClip = gl_Position;
`

export const FRAGMENT_PARS = /* glsl */ `
varying vec3 vWorld;
varying vec3 vSurface;
varying vec3 vFacing;
uniform mat3 normalMatrix;
#ifdef BAKED_OCCLUSION
  varying vec2 vOcclusion;
#endif
#ifdef HAS_MAP
  uniform sampler2D tSurface;
#endif
#ifdef HAS_DETAIL
  uniform sampler2D tDetail;
#endif
/** Tint that turns the average of the map into the wanted colour. */
uniform vec3 uTint;
/** Average of the map, or negative where patches may simply cross-fade. */
uniform vec3 uMean;
/** x: repeats per unit, y: relief, z and w: scale and offset of roughness. */
uniform vec4 uGrain;
/** x: gloss, y: glow, z: opacity of the ground, w: how far exposure adapts to the rig. */
uniform vec4 uCharacter;
/** Where the ground fades into the backdrop: slopes below the horizon, or distances past \`uHaze\`. */
uniform vec2 uHorizon;
uniform float uHaze;
/** xyz: brightest spot, w: one over the distance at which half of the falloff has happened. */
uniform vec4 uPool;
/** Share of the light that is lost far away from the brightest spot. */
uniform float uFalloff;
uniform float uLift;
uniform float uFlare;
/** Towards the centre of the key light. */
uniform vec3 uSun;
/** Height of the plane the devices stand on. */
uniform float uGround;
uniform float uLevel;
${GROUND_SHADOW_PARS}
${WALL_LIGHT_PARS}
${UNDEVELOPED}

/**
 * The normal to mirror things with. It leans no further than about \`most\` out of the way the surface is facing. Grain
 * and pores are finer than a mirror image can follow. What they scatter is blur, and an edge that follows each of them
 * looks like fur, so where they are what makes it lean it goes no further than \`least\`.
 */
vec3 settled(vec3 n, vec3 facing, float most, float least) {
  vec3 lean = n - facing * dot(n, facing);
  most = mix(most, least, min(uGrain.y * 5.0, 1.0));
  return normalize(facing + lean * (most / (most + length(lean))));
}

${MIRROR_PARS}
#ifdef HAS_SOLIDS
  ${SOLID_SHADOW_PARS}
  uniform mat4 uToSet;
  uniform vec4 uPieceCenter[${MAX_PIECES}];
  uniform vec4 uPieceHalf[${MAX_PIECES}];
  uniform vec2 uPieceTurn[${MAX_PIECES}];
  uniform int uPieces;
  /** x: height of the floor, y: how far occlusion reaches. */
  uniform vec2 uRoom;

  float pieceDistance(int i, vec3 p) {
    vec4 half_ = uPieceHalf[i];
    p -= uPieceCenter[i].xyz;
    vec2 t = uPieceTurn[i];
    p.xz = vec2(t.x * p.x - t.y * p.z, t.y * p.x + t.x * p.z);
    float kind = uPieceCenter[i].w;
    if (kind > 0.5 && kind < 1.5) {
      vec2 d = vec2(length(p.xz) - half_.x, abs(p.y) - half_.y);
      return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
    }
    vec3 q = abs(p) - half_.xyz;
    float box = min(max(q.x, max(q.y, q.z)), 0.0) + length(max(q, 0.0));
    if (kind < 1.5) return box;
    // An arch is a box minus a round-topped opening of half width w.
    float spring = half_.y - (half_.x - half_.w) - half_.w;
    vec2 o = vec2(abs(p.x), p.y - spring);
    float opening = o.y > 0.0 ? length(o) - half_.w : o.x - half_.w;
    return max(box, -opening);
  }

  /** Share of the sky a point sees between the parts of a set. */
  float openness(vec3 world, vec3 normal) {
    vec3 p = (uToSet * vec4(world, 1.0)).xyz;
    vec3 n = mat3(uToSet) * normal;
    float hidden = 0.0;
    for (int s = 1; s <= 5; s++) {
      float h = uRoom.y * float(s * s) / 25.0;
      vec3 q = p + n * h;
      float d = max(q.y - uRoom.x, 0.0);
      for (int i = 0; i < uPieces; i++) d = min(d, pieceDistance(i, q));
      hidden += clamp((h - d) / h, 0.0, 1.0);
    }
    return 1.0 - 0.7 * hidden / 5.0;
  }
#endif

float hash1(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float softNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash1(i), hash1(i + vec2(1.0, 0.0)), f.x), mix(hash1(i + vec2(0.0, 1.0)), hash1(i + 1.0), f.x), f.y);
}

/** One look at the surface: colour, slope along u and v, roughness. */
struct Texel { vec3 color; vec2 slope; float rough; float weight; };

#ifdef CAST
  /** How far the key light moves across the surface being read while it comes down by one. Zero where it is not asked for. */
  vec2 lean = vec2(0.0);
  /** Key light that the grain of the stone lets through. */
  float grainLight = 1.0;
  /** How deep a point at height \`own\` lies in the shade of what stands \`way\` from it, towards the light. */
  float shadeFrom(vec2 uv, vec2 way, vec2 dx, vec2 dy, float own) {
    return (textureGrad(tDetail, uv + way, dx, dy).b - own) * CAST - length(way) / length(lean);
  }
#endif

void addTexel(inout Texel t, vec2 uv, vec2 dx, vec2 dy, mat2 turn, float w) {
  uv = turn * uv;
  #ifdef HAS_MAP
    vec3 c = textureGrad(tSurface, uv, turn * dx, turn * dy).rgb;
    // Veins and chips win over plain ground, so blending never leaves half a chip.
    if (uMean.r >= 0.0) w *= 0.03 + distance(c, uMean);
    t.color += w * c;
  #else
    t.color += w;
  #endif
  t.weight += w;
  #ifdef HAS_DETAIL
    vec3 d = textureGrad(tDetail, uv, turn * dx, turn * dy).rgb;
    #ifdef FINE
      // The same relief again, much smaller, for grain where the photograph has none left.
      vec3 e = textureGrad(tDetail, uv * FINE + 0.37, turn * dx * FINE, turn * dy * FINE).rgb;
      d.xy += 0.85 * (e.xy - 0.5);
      #ifdef CAST
        // A pixel that holds several grains shows their average, which the map has already.
        float seen = 1.0 - smoothstep(0.002, 0.005, sqrt(max(dot(dx, dx), dot(dy, dy))));
        if (seen > 0.0 && dot(lean, lean) > 0.01) {
          vec2 way = normalize(lean) * 0.006;
          float deep = shadeFrom(uv, way * 1.6, dx, dy, d.b);
          float small = shadeFrom(uv * FINE + 0.37, way, dx * FINE, dy * FINE, e.b);
          grainLight = (1.0 - smoothstep(-0.0006, 0.0012, deep)) * (1.0 - smoothstep(-0.0006, 0.0012, small));
          grainLight = mix(0.8, grainLight, seen);
        }
      #endif
      #ifdef SHADE
        t.color *= 1.0 + SHADE * (e.b - 0.5);
      #endif
    #endif
    #ifdef SHADE
      t.color *= 1.0 + SHADE * (d.b - 0.5);
    #endif
    t.slope += w * ((d.xy * 2.0 - 1.0) * turn);
    #ifdef CAST
      t.rough += w;
    #else
      t.rough += w * d.b;
    #endif
  #else
    t.rough += w;
  #endif
}

const mat2 STRAIGHT = mat2(1.0, 0.0, 0.0, 1.0);

#if TILING == 1
  /** A patch of the texture with its own shift and turn. */
  void addPatch(inout Texel t, vec2 uv, vec2 dx, vec2 dy, vec2 cell, float w) {
    if (w < 0.004) return;
    float a = hash1(cell + 17.3) * 6.2831853;
    float c = cos(a), s = sin(a);
    addTexel(t, uv + vec2(hash1(cell), hash1(cell + 5.7)) * 7.0, dx, dy, mat2(c, s, -s, c), w);
  }
#endif

#ifdef WOOD
  /** Repeats of the log along and across the grain for one repeat of the surface. */
  const vec2 LOG = vec2(1.0, 4.0);

  /** The sawn end of a board: growth rings and rows of open pores, darker because it soaks up more oil. */
  Texel endGrain(vec2 uv, vec2 dx, vec2 dy) {
    vec2 p = uv * 210.0;
    float pixel = max(length(dx), length(dy)) * 210.0;
    float board = floor(p.x / 25.0);
    vec2 pith = vec2((board + 0.2 + 0.6 * hash1(vec2(board, 7.0))) * 25.0, -30.0 - 40.0 * hash1(vec2(board, 2.0)));
    float r = length(p - pith) + 0.5 * softNoise(p * 0.35);
    float ring = fract(r);
    float late = smoothstep(0.25, 0.85, ring) * (1.0 - smoothstep(0.94, 1.0, ring));
    float pores = smoothstep(0.62, 0.8, softNoise(p * 4.5)) * (1.0 - late);
    float seen = 1.0 - smoothstep(0.25, 0.9, pixel);
    vec3 tone = textureLod(tSurface, vec2(0.5), 20.0).rgb;
    float shade = 0.68 + seen * (0.17 * (0.45 - late) - 0.16 * pores);
    return Texel(pow(tone, vec3(1.12)) * shade, vec2(0.0), 1.1, 1.0);
  }
#endif

Texel surfaceAt(vec2 uv, vec2 dx, vec2 dy) {
  Texel t = Texel(vec3(0.0), vec2(0.0), 0.0, 0.0);
  #ifdef WOOD
    uv *= LOG;
    dx *= LOG;
    dy *= LOG;
  #endif
  #if TILING == 1
    // Random patches on a triangle grid, blended over narrow seams.
    vec2 skew = mat2(1.0, 0.0, -0.57735027, 1.15470054) * uv * 1.6;
    vec2 cell = floor(skew);
    vec3 b = vec3(fract(skew), 0.0);
    b.z = 1.0 - b.x - b.y;
    bool lower = b.z > 0.0;
    vec3 w = lower ? b.zyx : vec3(-b.z, 1.0 - b.y, 1.0 - b.x);
    w = w * w * w;
    w = w * w;
    w /= w.x + w.y + w.z;
    addPatch(t, uv, dx, dy, cell + (lower ? vec2(0.0) : vec2(1.0)), w.x);
    addPatch(t, uv, dx, dy, cell + (lower ? vec2(0.0, 1.0) : vec2(1.0, 0.0)), w.y);
    addPatch(t, uv, dx, dy, cell + (lower ? vec2(1.0, 0.0) : vec2(0.0, 1.0)), w.z);
  #elif TILING == 4
    #ifdef FROM
      uv += FROM;
    #endif
    // Slow noise picks the part of the slab. Where it moves on to the next one, veins fade out and others come up.
    float part = softNoise(uv * 0.9 + 3.0) * 5.0;
    float next = smoothstep(0.3, 0.7, fract(part));
    vec2 id = vec2(floor(part), 4.0);
    if (next < 1.0) addTexel(t, uv + vec2(hash1(id), hash1(id + 7.7)), dx, dy, STRAIGHT, 1.0 - next);
    id.x += 1.0;
    if (next > 0.0) addTexel(t, uv + vec2(hash1(id), hash1(id + 7.7)), dx, dy, STRAIGHT, next);
  #elif TILING >= 2
    #if TILING == 2
      // Floor boards with staggered ends and a small bevel all around.
      const vec2 SIZE = vec2(2.1, 0.78);
      const float GAP = 0.0007, DARK = 0.6;
      float row = floor(uv.y / SIZE.y);
      float along = uv.x / SIZE.x + hash1(vec2(row, 3.0)) * 5.0;
      vec2 id = vec2(floor(along), row);
      float end = (0.5 - abs(fract(along) - 0.5)) * SIZE.x;
    #else
      // A table top glued up from staves that run its whole length.
      const vec2 SIZE = vec2(1.0, 0.46);
      const float GAP = 0.0002, DARK = 0.3;
      vec2 id = vec2(0.0, floor(uv.y / SIZE.y));
      const float end = 1.0;
    #endif
    // Each is cut from another part of the log, clear of its edges, and some are turned around.
    float across = fract(uv.y / SIZE.y) * SIZE.y;
    vec2 flip = sign(vec2(hash1(id + 4.7), hash1(id + 7.9)) - 0.5);
    vec2 cut = vec2(hash1(id), hash1(id + 9.1) * (1.0 - SIZE.y) + (flip.y < 0.0 ? SIZE.y : 0.0));
    addTexel(t, vec2(uv.x, across) + flip * cut, dx, dy, mat2(flip.x, 0.0, 0.0, flip.y), 1.0);
    float edge = min(end, min(across, SIZE.y - across) / LOG.y);
    float soft = max(length(dx), length(dy / LOG)) * 0.75;
    float joint = (1.0 - smoothstep(GAP, GAP + soft + 0.0004, edge)) * min(1.0, GAP / (soft + 1e-5) + 0.1);
    t.color *= (0.92 + 0.16 * hash1(id + 2.3)) * (1.0 - DARK * joint);
  #else
    addTexel(t, uv, dx, dy, STRAIGHT, 1.0);
  #endif
  t.color /= t.weight;
  t.slope /= t.weight;
  t.rough /= t.weight;
  #ifdef VEINS
    float vein = clamp((t.color.g - VEINS.x) / (VEINS.y - VEINS.x), 0.0, 1.0);
    t.color *= mix(1.0, VEINS.z, vein * vein * (3.0 - 2.0 * vein));
  #endif
  return t;
}

#if TILING == 1
  #define CLOUDS 0.07
#else
  #define CLOUDS 0.025
#endif

#ifdef RIVEN
  /** One size of sheets. x: how far a span of a sheet stands out, y: distance from the cracks, z: tilt. */
  vec3 sheets(float v, float along, float length_) {
    v += 0.6 * softNoise(vec2(v * 0.37, 5.0));
    float id = floor(v), f = v - id;
    float span = along * length_ + hash1(vec2(id, 1.7)) * 40.0 + 0.7 * softNoise(vec2(along * 7.0, id * 3.1));
    vec2 cell = vec2(id, floor(span));
    float crack = smoothstep(0.0, 0.22, f) * smoothstep(0.0, 0.16, 1.0 - f);
    return vec3(hash1(cell), mix(crack, 1.0, 0.7 * hash1(cell + 3.3)), hash1(cell + 8.1) - 0.5 + 0.8 * (f - 0.5));
  }

  /** Where slate is broken across, the thin sheets it is made of show as fine horizontal lines. */
  void splitEdge(vec3 p, vec3 n, inout vec3 color, inout float rough, inout vec3 normal) {
    float side = 1.0 - smoothstep(0.35, 0.8, abs(n.y));
    if (side <= 0.0) return;
    float along = dot(p.xz, abs(n.x) > abs(n.z) ? vec2(0.35, 1.0) : vec2(1.0, 0.35));
    float v = p.y + 0.012 * softNoise(vec2(along * 1.7, 3.0));
    float pixel = fwidth(v);
    vec2 seen = side * (1.0 - smoothstep(vec2(0.3), vec2(1.1), pixel * vec2(26.0, 75.0)));
    vec3 a = sheets(v * 26.0, along, 1.6);
    vec3 b = sheets(v * 75.0, along + 3.0, 3.7);
    vec3 tone = textureLod(tSurface, vec2(0.5), 20.0).rgb;
    color = mix(color, tone * (0.5 + 0.5 * color / tone), side);
    color *= 1.0 + seen.x * (0.75 * a.y + 0.35 * a.x - 0.85);
    color *= 1.0 + seen.y * (0.5 * b.y + 0.3 * b.x - 0.6);
    rough = mix(rough, 0.85, side);
    normal = normalize(normal + vec3(0.0, 0.45 * a.z * seen.x + 0.35 * b.z * seen.y, 0.0));
  }
#endif

/** Colour, roughness and shading normal, projected along the axes of the mesh. */
void readSurface(out vec3 color, out float rough, out vec3 normal) {
  vec3 n = normalize(vFacing);
  #ifdef CATCHER
    color = vec3(1.0);
    rough = 1.0;
    normal = n;
  #else
    vec3 p = vSurface * uGrain.x;
    vec3 dx = dFdx(p), dy = dFdy(p);
    color = vec3(0.0);
    rough = 0.0;
    vec3 tilt = vec3(0.0);
    #ifdef FLAT_GROUND
      Texel t = surfaceAt(p.xz, dx.xz, dy.xz);
      color = t.color;
      rough = t.rough;
      tilt.xz = t.slope;
    #else
      vec3 w = abs(n);
      w *= w;
      w *= w;
      w *= w;
      w /= w.x + w.y + w.z;
      #ifdef CAST
        // Only where the surface mostly faces one axis, which is nearly everywhere.
        vec3 sun = mat3(uToSet) * uSun;
        lean = w.y > 0.5 ? sun.xz / max(sun.y * sign(n.y), 0.05) : vec2(0.0);
      #endif
      if (w.y > 0.01) {
        Texel t = surfaceAt(p.xz, dx.xz, dy.xz);
        color += w.y * t.color;
        rough += w.y * t.rough;
        tilt.xz += w.y * t.slope;
      }
      #ifdef CAST
        lean = w.z > 0.5 ? sun.xy / max(sun.z * sign(n.z), 0.05) : vec2(0.0);
      #endif
      if (w.z > 0.01) {
        Texel t = surfaceAt(p.xy + 3.7, dx.xy, dy.xy);
        color += w.z * t.color;
        rough += w.z * t.rough;
        tilt.xy += w.z * t.slope;
      }
      #ifdef CAST
        lean = w.x > 0.5 ? sun.zy / max(sun.x * sign(n.x), 0.05) : vec2(0.0);
      #endif
      if (w.x > 0.01) {
        #ifdef WOOD
          Texel t = endGrain(p.zy + 8.3, dx.zy, dy.zy);
        #else
          Texel t = surfaceAt(p.zy + 8.3, dx.zy, dy.zy);
        #endif
        color += w.x * t.color;
        rough += w.x * t.rough;
        tilt.zy += w.x * t.slope;
      }
      float sum = dot(step(vec3(0.01), w), w);
      color /= sum;
      rough /= sum;
    #endif
    #ifdef CAST
      // Broken faces are flat and meet in sharp edges. The level top was worn smooth.
      vec3 face = normalize(cross(dFdx(vSurface), dFdy(vSurface)));
      n = normalize(mix(n, face * sign(dot(face, n)), 0.8 * (1.0 - smoothstep(0.86, 0.97, n.y))));
    #endif
    normal = normalize(n + tilt * uGrain.y);
    #ifdef RIVEN
      splitEdge(vSurface, n, color, rough, normal);
    #endif
    #if defined(PAINTED) || TILING == 1
      // Broad clouds hide repeats and keep paint from looking like plastic. Seen at a glancing
      // angle they would smear into streaks, so they go where the surface turns away.
      float facing = abs(dot(n, normalize(cameraPosition - vWorld)));
      vec2 broad = vSurface.xz + vSurface.y * 0.7;
      float cloud = 0.55 * softNoise(broad * 0.31) + 0.45 * softNoise(broad * 0.83 + 4.0) - 0.5;
      color *= 1.0 + CLOUDS * cloud * smoothstep(0.08, 0.6, facing);
    #endif
  #endif
}

float brightness(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 skyLight = vec3(1.0);
vec3 mirrorLight = vec3(1.0);
/** Key light that devices and set let through, without the pattern in front of the lamp. */
float keyOpen = 1.0;

/** Light from the rig on an open, level surface. */
vec3 openSky(vec3 up) {
  vec3 e = getIBLIrradiance(up) * uLightTint;
  #if NUM_HEMI_LIGHTS > 0
    e += getHemisphereLightIrradiance(hemisphereLights[0], up);
  #endif
  return e;
}
vec3 shadedIrradiance(vec3 n) { return getIBLIrradiance(n) * skyLight; }
vec3 shadedRadiance(vec3 view, vec3 n, float r) { return getIBLRadiance(view, n, r) * mirrorLight; }
vec3 shadedHemisphere(HemisphereLight l, vec3 n) { return getHemisphereLightIrradiance(l, n) * skyLight; }
#ifdef USE_ANISOTROPY
  vec3 shadedAnisotropy(vec3 view, vec3 n, float r, vec3 along, float amount) {
    return getIBLAnisotropyRadiance(view, n, r, along, amount) * mirrorLight;
  }
  #define getIBLAnisotropyRadiance shadedAnisotropy
#endif
/** Lit screens in the surface, blurred by its grain like everything else that it mirrors. */
vec3 grainedScreens(vec3 position, vec3 ray, float r) {
  if (uGrain.y > 0.0) {
    vec3 view = normalize(cameraPosition - position);
    vec3 facing = normalize(transformNormalByInverseViewMatrix(normalMatrix * vFacing, viewMatrix));
    r = sqrt(r * r + 0.02 * uGrain.y);
    ray = reflect(-view, settled(normalize(ray + view), facing, 1.0, 0.2 * r * r));
  }
  return screenReflection(position, ray, r);
}
#define screenReflection grainedScreens
#define getIBLIrradiance shadedIrradiance
#define getIBLRadiance shadedRadiance
#define getHemisphereLightIrradiance shadedHemisphere

/**
 * Device shadow for any point of a set. Points above or below the baked plane
 * look it up where their own ray towards the light crosses that plane.
 */
vec2 deviceLight(vec3 p) {
  float drop = uGround - p.y;
  float key = groundLight(p.xz + uSun.xz / max(uSun.y, 0.12) * drop).x;
  float sky = mix(1.0, groundLight(p.xz).y, exp(-abs(drop) * 3.0));
  // The box is so large that a device right in front of the ground hides a good part of it too.
  return vec2(key * mix(1.0, sky, 0.75), sky);
}
`

/** Replaces `map_fragment`: fills the surface variables before three shades them. */
export const FRAGMENT_SURFACE = /* glsl */ `
vec3 setColor;
float setRough;
vec3 setNormal;
readSurface(setColor, setRough, setNormal);
diffuseColor.rgb = setColor * uTint;
vec3 worldFacing = normalize(transformNormalByInverseViewMatrix(normalize(normalMatrix * vFacing), viewMatrix));
//SURFACE_HOOK
float tintedEdge = uCharacter.y * (1.0 - abs(worldFacing.y));
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.42, 0.72, 0.64), tintedEdge);
`

export const FRAGMENT_ROUGHNESS = /* glsl */ `
float roughnessFactor = clamp(setRough * uGrain.z + uGrain.w, 0.02, 1.0);
`

export const FRAGMENT_NORMAL = /* glsl */ `
normal = normalize(normalMatrix * setNormal);

vec2 setLight = deviceLight(vWorld) * touchLight(vWorld.xz, vWorld.y - uGround);
// Polish mirrors the dark underside of a body where it meets the ground.
if (uCharacter.x > 0.0 && worldFacing.y > 0.9) {
  setLight *= 1.0 - 0.6 * uCharacter.x * min(1.0, uShadowAmount.y * 1.55) * creaseAt(vWorld.xz);
}
#ifdef HAS_SOLIDS
  // Something already in the shade of one body gets no darker behind a second one.
  setLight.x = min(setLight.x, mix(1.0, solidLight(vWorld, worldFacing), uShadowAmount.x));
  #ifndef BAKED_OCCLUSION
    setLight.y *= mix(1.0, openness(vWorld, worldFacing), min(1.0, uShadowAmount.y * 1.5));
  #endif
#endif
#ifdef BAKED_OCCLUSION
  setLight.y *= vOcclusion.x;
#endif
// Light also reaches a translucent body through its unshaded parts.
setLight = mix(setLight, vec2(1.0), uCharacter.y * 0.45);
// The rig's softboxes sit where the key light is, so its shadow also dims the environment. A pattern is only
// ever cut into the lamp itself.
setLight.y *= mix(1.0, setLight.x, 0.55 * (1.0 - uGoboAmount));
// Pattern and device block the same lamp, so where they cross it gets no darker.
float pattern = goboLight(vWorld);
keyOpen = setLight.x;
setLight.x = min(keyOpen, pattern);
vec3 keyLight = shadowTint(diffuseColor.rgb, vec3(setLight.x)) / max(pattern, 1e-3);
#ifdef CAST
  keyLight *= grainLight;
#endif
skyLight = shadowTint(diffuseColor.rgb, vec3(setLight.y));
mirrorLight = mix(vec3(1.0), skyLight, 0.35 + 0.65 * roughnessFactor);
`

/** Brush lines run along the X axis on level faces and horizontally on walls. The warp of cloth follows its folds. */
export const FRAGMENT_BRUSH = /* glsl */ `
#include <lights_physical_fragment>
#ifdef USE_ANISOTROPY
  vec3 flatNormal = normalize(vFacing);
  #ifdef HAZE
    vec3 brush = vec3(1.0, 0.0, 0.0);
  #else
    vec3 brush = abs(flatNormal.y) > 0.7 ? vec3(1.0, 0.0, 0.0) : cross(vec3(0.0, 1.0, 0.0), flatNormal);
  #endif
  material.anisotropyT = normalize(cross(normalize(normalMatrix * brush), normal));
  material.anisotropyB = cross(normal, material.anisotropyT);
#endif
`

/** Runs between the key light and everything else, while `reflectedLight.direct*` holds only the key. */
export const FRAGMENT_KEY = /* glsl */ `
#include <lights_fragment_begin>
reflectedLight.directDiffuse *= keyLight;
#ifndef PAINTED
  // Wood and sand are warm already. All of the colour of an evening sun would turn them orange.
  vec3 keyHue = directionalLights[0].color;
  reflectedLight.directDiffuse *= greyed(keyHue, 0.8 * clamp(1.0 - keyHue.b / max(keyHue.r, 1e-3), 0.0, 1.0)) / max(keyHue, 1e-3);
  #ifdef HAZE
    // The far side of a dune looks at the sunlit one across from it as much as at the sky. Lit by a sky alone, sand
    // would be grey there.
    vec3 sun = keyHue * max(dot(directionalLights[0].direction, normalize(viewMatrix[1].xyz)), 0.0);
    float open = max(brightness(sun * diffuseColor.rgb) * RECIPROCAL_PI, 1e-4);
    float shaded = 1.0 - min(brightness(reflectedLight.directDiffuse) / open, 1.0);
    vec3 sandy = diffuseColor.rgb / max(max(diffuseColor.r, diffuseColor.g), max(diffuseColor.b, 1e-3));
    irradiance += sun * sandy * (0.22 * shaded);
    skyLight *= pow(sandy, vec3(0.4 * shaded));
  #endif
#endif
// Large metal faces would burn out around the lamp.
reflectedLight.directSpecular *= keyLight * (1.0 - 0.6 * metalnessFactor);
`

/**
 * Light that bounces around in paint, paper or cloth comes out in its colour.
 * Treated as a white gloss it would turn black studios grey and red ones pink.
 * Polished level faces mirror the backdrop instead of the room the rig stands in.
 */
export const FRAGMENT_POLISH = /* glsl */ `
#ifdef PAINTED
  // A little white is left, or black floors would show no light at all.
  vec3 pigment = 0.04 + 0.96 * diffuseColor.rgb / (diffuseColor.rgb + 0.07);
  vec3 gloss = mix(vec3(1.0), pigment, smoothstep(0.25, 0.6, roughnessFactor));
  #ifdef USE_ANISOTROPY
    // Except on satin, whose long threads shine even when they are black.
    float hue = max(max(diffuseColor.r, diffuseColor.g), max(diffuseColor.b, 0.02));
    gloss = mix(vec3(1.0), diffuseColor.rgb / hue, 0.9);
  #endif
  reflectedLight.directSpecular *= gloss;
  reflectedLight.indirectSpecular *= gloss;
#endif
float polished = uCharacter.x * smoothstep(0.7, 0.95, worldFacing.y);
reflectedLight.indirectSpecular *= 1.0 - polished;
`

/**
 * Ends `main`, in a scope of its own. The code of the lights stands in the same function, and a name that both of them
 * and the hook of a set use would leave the ground without a shader.
 */
export const FRAGMENT_OUTPUT = /* glsl */ `
{
#ifdef CATCHER
  // The backdrop is taken to be a surface facing this way, lit as it should be.
  vec3 up = normalize(normalMatrix * vFacing);
#else
  vec3 up = normalize(viewMatrix[1].xyz);
#endif
float openKey = brightness(directionalLights[0].color) * max(dot(directionalLights[0].direction, up), 0.0);
float openRest = brightness(openSky(up));
// A photographer exposes for the scene: pull bright and dim rigs towards the picked colour.
float exposure = pow(max((openKey + openRest) * RECIPROCAL_PI / max(uLevel, 1e-3), 0.02), -uCharacter.w);
float share = openKey / max(openKey + openRest, 1e-4);
vec3 toEye = normalize(cameraPosition - vWorld);

float near = 1.0;
#ifdef FLAT_GROUND
  vec3 fall = cameraPosition - vWorld;
  near = smoothstep(uHorizon.x, uHorizon.y, fall.y / max(length(fall.xz), 1e-4));
#endif
#ifdef HAZE
  // Uneven ground dissolves with distance behind the devices.
  near = 1.0 - smoothstep(uHorizon.x, uHorizon.y, length(vWorld.xz - cameraPosition.xz) - uHaze);
#endif
float cover = uCharacter.z * near;

// Lamps stand a few metres away, so light falls off around the subject. It comes back
// towards the horizon, or a dark band would lie between the ground and the backdrop.
vec3 off = (vWorld - uPool.xyz) * uPool.w;
float away = dot(off, off);
exposure *= 1.0 - uFalloff * near * away / (1.0 + away);
vec3 pool = wallLight(vWorld - cameraPosition);
#ifdef PAINTED
  // On near-black paint nobody could tell where the subject stands without a pool of light.
  if (uSpotAcross.w <= 0.0) exposure *= 1.0 + uLift * near * exp(-3.0 * away);
#else
  pool = min(pool, 1.0);
#endif

// A pattern of light ends with the ground. Shading the open backdrop with it would draw the horizon.
float light = mix(keyOpen, setLight.x, near) * share + setLight.y * (1.0 - share);

// A lamp mirrored towards the camera stays below white, and whatever stands in front of it readable.
vec3 flare = reflectedLight.directSpecular;
float burn = brightness(flare) * exposure * uFlare;
vec3 rgb = (outgoingLight - flare * burn / (1.0 + burn)) * exposure * pool;
#ifdef PAINTED
  // Paint is a colour somebody picked, and meets a backdrop of the same colour.
  rgb = undeveloped(rgb);
#endif
rgb *= cover;
rgb += uShadowColor * (1.0 - light) * (1.0 - cover);
float alpha = 1.0 - (1.0 - cover) * light;
vec3 bent = normalize(transformNormalByInverseViewMatrix(normal, viewMatrix));
float graze = 1.0 - clamp(dot(bent, toEye), 0.0, 1.0);
graze *= graze * graze;
float show = polished * (0.04 + 0.96 * graze * sqrt(max(1.0 - dot(bent, toEye), 0.0)));
rgb *= 1.0 - show;
alpha *= 1.0 - show;
//LIGHT_HOOK
if (uMirror.x > 0.0 && abs(vWorld.y - uMirror.y) < 0.012 && worldFacing.y > 0.9) {
  vec4 m = mirrorSample(vWorld, toEye, bent, roughnessFactor) * uMirror.x * mix(0.5, 1.0, graze);
  rgb = rgb * (1.0 - m.a) + m.rgb;
  alpha = alpha * (1.0 - m.a) + m.a;
}
gl_FragColor = vec4(rgb, alpha);
}
`
