import * as THREE from 'three'
import { EDGE_SHARE, GROW, GROW_PARS } from './fine-edges'
import { GOBO_PARS, goboUniforms } from './gobo'
import { OCCLUSION_PARS, occlusionUniforms } from './occlusion'
import { pixelUniforms, shadeMiddle } from './pixel'
import { ROOM_PARS, roomUniforms } from './room'
import { GLOW_PARS, glowUniforms } from './screen-glow'
import { SHEEN_PARS, sheenUniforms } from './sheen'

/**
 * What every lit surface in the scene gets on top of three's own shading:
 * colour temperature for the environment, a gobo in the key light, shadows
 * without acne or gaps, occlusion between parts while the image refines, and
 * light from screens.
 *
 * `adoptMaterials` patches whatever is in the scene right before it is first
 * compiled, so devices and sets do not need to know about any of this. The
 * uniforms are shared by reference and written once per frame.
 */

export const lightUniforms = {
  /** Tint of all light that comes from the rig. */
  uLightTint: { value: new THREE.Color(1, 1, 1) },
  /** How much edges of dark metal shine to part them from the backdrop. */
  uEdgeLight: { value: 1 },
  /** How much of a lamp edges of dark metal keep, from a quiet grey line at 0 to all of it at 1. */
  uOutline: { value: 0 },
  /** 1 under lamps whose colour dyed metal takes on. */
  uVivid: { value: 0 },
  /** Apparent size of the key light, added to the roughness it is shaded with. */
  uKeySize: { value: 0 },
  uShadowSpin: { value: 0 },
  /** The taps of the tight shadow kernel that are taken now: the first of them, and how many. */
  uShadowTaps: { value: new THREE.Vector2(0, 4) },
  /** 1 while a frame has to look calm by itself, 0 for sub-samples, which are averaged. */
  uSteady: { value: 1 },
  /** xyz: centre of the studio, w: distance of its walls. */
  uStudio: { value: new THREE.Vector4(0, 0, 0, 1) },
  /** xyz: place of the key light, w: its squared distance from the subject. 0 for sun and moon. */
  uLamp: { value: new THREE.Vector4() },
  /** Colours of the light on either side, and the direction from one to the other. */
  uWashLeft: { value: new THREE.Color(1, 1, 1) },
  uWashRight: { value: new THREE.Color(1, 1, 1) },
  uWashAxis: { value: new THREE.Vector4() },
  ...goboUniforms,
  ...glowUniforms,
  ...occlusionUniforms,
  ...pixelUniforms,
  ...roomUniforms,
  ...sheenUniforms,
}

function mustFind(at: number): number {
  if (at < 0) throw new Error('three changed its light shaders, update light-shader.ts')
  return at
}

function edited(chunk: string, from: string, to: string): string {
  mustFind(chunk.indexOf(from))
  return chunk.replaceAll(from, to)
}

/** Share of the light on blasted metal that leaves in no particular direction. */
const SCATTER = '0.6'

/** Light that makes no difference, not even on black. */
const FAINT = '3e-4'

/** Deepest blocker the realtime penumbra looks for, as a fraction of the shadow map depth. */
const BLOCKER_REACH = 0.18

/**
 * Softboxes stand a few feet from the subject, not at infinity. Bending each
 * lookup by the position of the surface is what draws a gradient across a flat
 * lid or a glass back, where a plain environment map gives one dead tone.
 */
const STUDIO_PARS = /* glsl */ `
uniform vec4 uStudio;
vec3 worldPoint(vec3 view) {
  return ((vec4(view, 1.0) - viewMatrix[3]) * viewMatrix).xyz;
}
vec3 towardWall(vec3 ray) {
  vec3 from = (worldPoint(-vViewPosition) - uStudio.xyz) / uStudio.w;
  from *= min(1.0, 0.7 / max(length(from), 1e-4));
  float b = dot(from, ray);
  return from + ray * (sqrt(b * b + 1.0 - dot(from, from)) - b);
}
`

const PARS = /* glsl */ `
/** Takes a share of the colour out of light. */
vec3 greyed(vec3 light, float share) {
  return mix(light, vec3(dot(light, vec3(0.2126, 0.7152, 0.0722))), share);
}
/** 0 for a grey, up to 1 for a pure colour. */
float hueOf(vec3 c) {
  return 1.0 - min(c.r, min(c.g, c.b)) / max(max(c.r, max(c.g, c.b)), 1e-3);
}
/** Rolls light off above white, so that it never gets brighter than \`most\`. */
vec3 heldBack(vec3 light, float most) {
  float peak = max(light.r, max(light.g, light.b));
  return peak <= 1.0 ? light : light * (most - (most - 1.0) * exp((1.0 - peak) / (most - 1.0))) / peak;
}
${GOBO_PARS}
${GLOW_PARS}
#ifndef SET_SURFACE
  ${ROOM_PARS}
  ${SHEEN_PARS}
#endif
uniform vec3 uLightTint;
uniform float uKeySize;
uniform float uEdgeLight;
uniform float uOutline, uVivid;
uniform float uReflection;
uniform float uShadowSpin;
uniform vec2 uShadowTaps;
uniform float uSteady;
uniform vec4 uLamp, uWashAxis;
uniform vec3 uWashLeft, uWashRight;

/**
 * How much of the colour of a lamp dyed metal keeps to itself. Under vivid lamps only a light and strong dye does: blue
 * light would leave a green phone of an orange one.
 */
float swallowed(vec3 dye) {
  float hue = hueOf(dye);
  float loud = smoothstep(0.65, 0.95, hue) * smoothstep(0.05, 0.25, dot(dye, vec3(0.2126, 0.7152, 0.0722)));
  return 0.8 * hue * mix(1.0, loud, uVivid);
}

/**
 * Blasted metal scatters light in every direction besides its blurred mirror
 * image. Without that second lobe a beam across a laptop only shows at the
 * mirror angle, and a screen lights its keyboard but not the deck around it.
 */
float blasted(float metalness, float roughness) {
  return metalness * smoothstep(0.12, 0.4, roughness);
}

/**
 * A small round lamp that only camera lenses see. It is held next to the
 * camera, up and to the left, where every coated surface of a lens finds it.
 * \`r\` is a mirrored ray in the frame of the lens.
 */
vec3 lensLamp(mat3 frame, vec3 r, float roughness) {
  float soft = 0.002 + 0.05 * roughness;
  return uLightTint * 9.0 * smoothstep(0.968 - soft, 0.968 + soft, dot(r, normalize(vec3(-0.46, 0.52, 1.0)) * frame));
}

#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];

  // Depth of the receiver across the map. Offsetting each tap by it keeps wide
  // kernels from shadowing the very surface they start on.
  vec2 receiverSlope(mat4 m, vec3 normal) {
    vec3 scale = vec3(length(vec3(m[0].x, m[1].x, m[2].x)), length(vec3(m[0].y, m[1].y, m[2].y)), length(vec3(m[0].z, m[1].z, m[2].z)));
    vec3 n = mat3(m) * normal / scale;
    vec2 slope = -n.xy / (abs(n.z) < 1e-4 ? 1e-4 : n.z) * scale.z / scale.xy;
    return slope * min(1.0, 3.0 / max(length(slope), 1e-5));
  }

  // Kernels turn from pixel to pixel, and from one sub-sample to the next.
  float spin() {
    return (interleavedGradientNoise(gl_FragCoord.xy) + uShadowSpin) * PI2;
  }

  bool outsideMap(vec3 p) {
    return any(lessThan(p.xy, vec2(0.0))) || any(greaterThan(p, vec3(1.0)));
  }

  float litShare(sampler2DShadow map, vec3 p, vec2 slope, float radius, int from, int to, int all, float phi) {
    float lit = 0.0;
    for (int i = from; i < to; i++) {
      vec2 o = vogelDiskSample(i, all, phi) * radius;
      lit += texture(map, vec3(p.xy + o, p.z + dot(o, slope)));
    }
    return lit / float(to - from);
  }

  // Many sub-samples move the light, so a tight kernel is exact once averaged.
  // A realtime frame has one light position and widens the kernel with the gap
  // between blocker and receiver instead. A few sub-samples do a bit of both.
  float keyShadow(sampler2DShadow map, DirectionalLightShadow light, vec3 p, vec2 slope) {
    if (outsideMap(p)) return 1.0;
    float texel = 1.0 / light.shadowMapSize.x;
    p.z -= texel * (abs(slope.x) + abs(slope.y)) * 1.5 + 2e-5;
    float phi = spin();
    if (light.shadowRadius <= 0.0) {
      int from = int(uShadowTaps.x);
      return litShare(map, p, slope, texel, from, from + int(uShadowTaps.y), 4, phi);
    }
    float widest = light.shadowRadius * ${BLOCKER_REACH};
    float hits = 0.0, gaps = 0.0;
    int taps = uSteady > 0.5 ? 8 : 4;
    for (int i = 0; i < taps; i++) {
      vec2 o = vogelDiskSample(i, taps, phi) * widest;
      hits += 1.0 - texture(map, vec3(p.xy + o, p.z + dot(o, slope)));
    }
    // Most surfaces lie in full light or full shade, and need no penumbra.
    if (hits < 0.05) return litShare(map, p, slope, texel, 0, taps / 2, taps / 2, phi);
    if (hits > float(taps) - 0.05) return 0.0;
    for (int i = 0; i < taps; i++) {
      vec2 o = vogelDiskSample(i, taps, phi) * widest;
      gaps += 1.0 - texture(map, vec3(p.xy + o, p.z + dot(o, slope) - ${BLOCKER_REACH} * fract(float(i) * 0.618034 + 0.31)));
    }
    float radius = widest * gaps / hits;
    return litShare(map, p, slope, max(radius, texel * 1.5), 0, taps * 7 / 4, taps * 7 / 4, phi);
  }

  ${OCCLUSION_PARS}
#endif
`

/**
 * An edge that turns away within a pixel shows a lamp here and there, in dashes
 * of full brightness. Dimmer, it stays one line. `most` is what is left of a lamp.
 */
const DIMMED = (light: string, most: string) => `${light} *= min(1.0, mix(16.0, ${most}, smoothstep(0.25, 0.9, geometryRoughness))
      / max(max(${light}.r, max(${light}.g, ${light}.b)), 1e-3));`

/** Directional light 0 is the key. */
const KEY_LIGHT = /* glsl */ `
// Metal and black glass have no diffuse light, which saves looking up a good part of the surroundings.
bool dull = any(greaterThan(material.diffuseContribution, vec3(2e-4)));
#ifdef USE_SHEEN
  dull = true;
#endif
#ifdef PICTURE
  bool lit = uHasMap > 0.0 || dot(uFill, vec3(0.2126, 0.7152, 0.0722)) * uBrightness > 0.005;
#endif
// 1 for an edge that turns away within a pixel.
float thin = smoothstep(0.3, 1.0, geometryRoughness);
#if NUM_DIR_LIGHTS > 0 && defined( RE_Direct )
  vec3 litPosition = worldPoint(geometryPosition);
  vec3 litNormal = transformNormalByInverseViewMatrix(nonPerturbedNormal, viewMatrix);
  getDirectionalLightInfo(directionalLights[0], directLight);
  vec3 beam = directLight.color;
  #ifndef SET_SURFACE
    // A lamp a few feet away lights its own side more. That shapes flat backs and lids.
    if (uLamp.w > 0.0) {
      vec3 gap = uLamp.xyz - litPosition;
      beam *= clamp(uLamp.w / max(dot(gap, gap), 1e-4), 0.5, 1.7);
    }
    beam = greyed(beam, material.metalness * swallowed(material.diffuseColor));
  #endif
  float towardKey = dot(geometryNormal, directLight.direction);
  #ifdef PRINTED
    // Light of the lamp that a pattern or a shadow keeps from the paper, next to what reaches it.
    float keyMissed = dot(beam, vec3(0.2126, 0.7152, 0.0722)) * max(towardKey, 0.0) * RECIPROCAL_PI;
  #endif
  beam *= goboLight(litPosition);
  float litSide = towardKey;
  #ifdef USE_CLEARCOAT
    litSide = max(litSide, dot(geometryClearcoatNormal, directLight.direction));
  #endif
  if (edgeShare < 1.0) litSide = max(litSide, dot(edgeFace, directLight.direction));
  if (litSide > 0.0 && beam != vec3(0.0)) {

    float rough = material.roughness, narrow = rough;
    #ifdef USE_CLEARCOAT
      float coatRough = material.clearcoatRoughness, coatNarrow = coatRough;
    #endif
    float scatter = ${SCATTER} * blasted(material.metalness, rough);
    vec3 facing = geometryNormal, coatFacing = geometryClearcoatNormal;
    float share = 1.0;
    // An edge drawn wider than it is only counts for its real width. The rest of it shows the face next to it.
    // Few pixels need that or the second lobe. They are loops, because some drivers work out both ways of a condition
    // for every pixel, and all of them compile a call as often as it is written down.
    int faces = edgeShare < 1.0 ? 2 : 1, lobes = scatter > 0.0 ? 2 : 1;
    for (int face = 0; face < faces; face++) {
      for (int lobe = 0; lobe < lobes; lobe++) {
        // The key is a lamp with a size, not a point: give its highlight that size.
        material.roughness = lobe == 0 ? sqrt(min(1.0, narrow * narrow + uKeySize)) : 0.95;
        #ifdef USE_CLEARCOAT
          material.clearcoatRoughness = lobe == 0 ? sqrt(min(1.0, coatNarrow * coatNarrow + uKeySize)) : 0.95;
        #endif
        directLight.color = beam * (lobe == 0 ? 1.0 - scatter : scatter) * share;
        RE_Direct(directLight, geometryPosition, facing, geometryViewDir, coatFacing, material, reflectedLight);
        #ifdef PICTURE
          // No photographer lets a softbox fog a display that is on. Only the core of a hard light still glints.
          if (lit && face + lobe == 0) reflectedLight.directSpecular *= 0.005;
        #endif
      }
      if (face == 1) break;
      if (scatter > 0.0) {
        // The clear oxide on top of the dye adds a little light, which makes a beam show on black aluminium.
        float lambert = clamp(dot(geometryNormal, directLight.direction), 0.0, 1.0);
        vec3 dye = material.diffuseColor / max(dot(material.diffuseColor, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
        reflectedLight.directDiffuse += beam * dye * lambert * scatter * 0.04 * RECIPROCAL_PI;
      }
      ${DIMMED('reflectedLight.directSpecular', '0.12 + material.metalness')}
      reflectedLight.directDiffuse *= edgeShare;
      reflectedLight.directSpecular *= edgeShare;
      #ifdef USE_CLEARCOAT
        ${DIMMED('clearcoatSpecularDirect', '0.12')}
        clearcoatSpecularDirect *= edgeShare;
        coatNarrow = faceCoatRoughness;
      #endif
      narrow = faceRoughness;
      facing = coatFacing = edgeFace;
      share = 1.0 - edgeShare;
    }
    material.roughness = rough;
    #ifdef USE_CLEARCOAT
      material.clearcoatRoughness = coatRough;
    #endif

    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      // Until here only the key light has shone. Where nobody could see it, as on
      // glass away from its highlight, nobody misses its shadow either.
      vec3 seen = reflectedLight.directDiffuse + reflectedLight.directSpecular;
      #ifdef USE_CLEARCOAT
        seen += clearcoatSpecularDirect * material.clearcoat;
      #endif
      #ifdef USE_SHEEN
        seen += sheenSpecularDirect;
      #endif
      if (receiveShadow && towardKey > 0.0 && max(seen.r, max(seen.g, seen.b)) > ${FAINT}) {
        vec2 slope = receiverSlope(directionalShadowMatrix[0], litNormal);
        float lit = keyShadow(directionalShadowMap[0], directionalLightShadows[0], vDirectionalShadowCoord[0].xyz, slope);
        reflectedLight.directDiffuse *= lit;
        reflectedLight.directSpecular *= lit;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect *= lit;
        #endif
        #ifdef USE_SHEEN
          sheenSpecularDirect *= lit;
        #endif
      }
    #endif
  }
  #ifdef PRINTED
    keyMissed = max(keyMissed - dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722)) / max(material.diffuseContribution.g, 1e-3), 0.0);
  #endif
#endif
`

const ENVIRONMENT = /* glsl */ `
${edited(
  edited(THREE.ShaderChunk.lights_fragment_maps, 'irradiance += getIBL', 'if (dull) irradiance += getIBL'),
  '#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )',
  // Devices do so further down, where the driver finds it in one place only.
  '#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular ) && ( defined( SET_SURFACE ) || NUM_DIR_LIGHTS == 0 )',
)}
#if NUM_DIR_LIGHTS > 0 && defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
  {
    vec3 mirrored = reflect(-geometryViewDir, geometryNormal);
    vec3 dyed = vec3(1.0), dyedCoat = dyed;
    #ifndef SET_SURFACE
    #ifdef PICTURE
      const bool black = true;
    #elif defined( LENS_GLASS )
      const bool black = false;
    #else
      bool black = material.metalness <= 0.3 && faceRoughness < 0.15
        && max(material.diffuseColor.r, max(material.diffuseColor.g, material.diffuseColor.b)) < 0.004;
    #endif
    // What the face next to an edge mirrors, for the part of its width that the edge does not have in truth.
    vec3 faceRadiance = vec3(0.0), faceCoatRadiance = vec3(0.0);
    // By now all three hold what the sky light adds.
    vec3 sky = radiance, skyCoat = clearcoatRadiance, edgeIrradiance = irradiance;
    float edgeRoughness = material.roughness;
    for (int look = edgeShare < 1.0 ? 0 : 1; look < 2; look++) {
      bool own = look == 1;
      vec3 facing = own ? geometryNormal : edgeFace;
      material.roughness = own ? edgeRoughness : faceRoughness;
      irradiance = edgeIrradiance;
      // The face only stands in for what it mirrors.
      radiance = own ? sky : vec3(0.0);
      clearcoatRadiance = own ? skyCoat : vec3(0.0);
      #ifdef USE_ENVMAP
        #ifdef USE_ANISOTROPY
          radiance += getIBLAnisotropyRadiance(
            geometryViewDir, facing, material.roughness, material.anisotropyB, own ? material.anisotropy : 0.0
          );
        #else
          radiance += getIBLRadiance(geometryViewDir, facing, material.roughness);
        #endif
        #ifdef USE_CLEARCOAT
          vec3 coatFacing = own ? geometryClearcoatNormal : facing;
          float coatRoughness = own ? material.clearcoatRoughness : faceCoatRoughness;
          clearcoatRadiance += getIBLRadiance(geometryViewDir, coatFacing, coatRoughness);
        #endif
      #endif
      vec3 ray = transformDirectionByInverseViewMatrix(own ? mirrored : reflect(-geometryViewDir, facing), viewMatrix);
      vec3 normal = transformNormalByInverseViewMatrix(facing, viewMatrix);
      float pale = smoothstep(0.03, 0.4, dot(material.diffuseColor, vec3(0.2126, 0.7152, 0.0722)));
      // Black metal has nothing but reflections. On pink paper it would turn plum, but the eye knows it is black.
      float calm = 0.6 * (1.0 - pale) * step(0.3, material.metalness);
      if (uRoomMix.z > 0.0) {
        if (dull) {
          // Sides of a device look down as much as up.
          vec2 below = groundSeen(litPosition, normalize(normal - vec3(0.0, 0.5, 0.0)), 1.0);
          below.x = mix(1.0, below.x, 0.6);
          irradiance = PI * inRoom(irradiance * RECIPROCAL_PI, normal, 1.0, below);
        }
        float wide = material.roughness * material.roughness;
        vec3 lobe = normalize(mix(ray, normal, wide * wide));
        radiance += greyed(inRoom(radiance, lobe, wide, groundSeen(litPosition, lobe, wide)) - radiance, calm);
        #ifdef USE_CLEARCOAT
          vec3 coat = reflect(-geometryViewDir, own ? geometryClearcoatNormal : facing);
          coat = transformDirectionByInverseViewMatrix(coat, viewMatrix);
          wide = material.clearcoatRoughness * material.clearcoatRoughness;
          vec3 swapped = inRoom(clearcoatRadiance, coat, wide, groundSeen(litPosition, coat, wide));
          clearcoatRadiance += greyed(swapped - clearcoatRadiance, calm);
        #endif
      }
      vec3 wall = towardWall(ray);
      float satin = smoothstep(0.15, 0.35, material.roughness);
      // Lamps stand close to the subject, so a long wall is bright at the end that is next to one and darker
      // towards the other.
      vec3 gap = wall * 0.55 - (litPosition - uStudio.xyz) / uStudio.w;
      float near = clamp(0.3 / dot(gap, gap), 0.35, 1.5);
      if (material.metalness > 0.3) {
        // An edge mirrors a thin line of a lamp, while a flat face takes in all of it. For dark metal the
        // photographer moves lamps out until only the edges draw a line, and then turns them up until that line
        // parts the device from the background. Radii below a quarter of a millimetre belong to gaps and wells, which
        // stay quiet.
        float edge = own ? smoothstep(15.0, 60.0, curved) * (1.0 - smoothstep(330.0, 550.0, curved)) : 0.0;
        #ifdef KNURLED
          // On a crown there is an edge to every tooth, and together they would turn a black one to silver.
          edge *= 0.3;
        #endif

        // Dye lies on top of the metal, so it colours all that comes back, at glancing angles too. Greys stay grey.
        float deepest = max(material.diffuseColor.r, max(material.diffuseColor.g, material.diffuseColor.b));
        vec3 dye = material.diffuseColor / max(deepest, 1e-3);
        dye = mix(vec3(1.0), dye, smoothstep(0.08, 0.25, 1.0 - min(dye.r, min(dye.g, dye.b))));
        vec3 head = material.specularColorBlended * material.dfg.x;
        vec3 seen = head + dye * material.dfg.y;
        float mirror = max(dot(seen, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
        dyed = seen / (head + material.dfg.y);
        // Where an edge mirrors a lamp, the clear skin over a dark dye adds its white.
        dyed *= mix(vec3(1.0), mirror / max(seen, 1e-3), 0.6 * edge * (1.0 - pale));
        dyedCoat = mix(vec3(1.0), dye, 0.7);

        // The room colours its lamps: their light has been around in it before it gets here.
        vec3 bounce = irradiance / max(dot(irradiance, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
        bounce = dull ? mix(vec3(1.0), min(bounce, 2.0), 0.5 - 0.6 * calm) : vec3(1.0);

        // Edges are cut or polished and shine even when they are black. One thinner than a pixel is brighter in turn,
        // because it shares its pixel. A face starts to hold light back below white, an edge where it comes out white.
        // On a dark finish that is far lower: a strip draws a clear grey line, and a weak lamp a faint one.
        // Four points of a pixel miss some of a line that has no room to grow, so it stays darker until the view rests.
        // Where the outline is the picture, or a colour looks darker than white would, it keeps more of the lamp.
        float outline = uOutline * (1.0 - cramped);
        vec2 lines = mix(vec2(0.055, 0.25), vec2(0.3, 0.6), outline);
        float shine = max(mirror, mix(lines.x, mix(lines.y, 0.03, patchy), thin) * (1.0 - pale) * uEdgeLight);
        float dim = mix(mix(0.45, 0.22, thin) * mix(1.0, 3.6, outline), 1.0, pale);
        float knee = mix(mix(0.6, 1.0, pale), mix(0.35, 0.7, thin) * dim / mirror, edge);
        float most = mix(mix(1.2, 4.0, pale), 2.5, edge);
        float gain = mix(1.0, shine / mirror, edge) / knee;
        bounce *= knee * mix(near, max(near, 0.8), edge) * (1.0 - 0.55 * patchy * thin * edge * (1.0 - pale));
        // Dyed metal hands on little of the colour of what it mirrors. With all of it, a deck under an evening sun and
        // sides that face the floor would be two colours, and neither the one that was picked.
        float kept = 1.0 - outline * edge * (1.0 - pale);
        radiance = heldBack(greyed(radiance, kept * swallowed(material.diffuseColor)) * gain, most) * bounce;
        #ifdef USE_CLEARCOAT
          clearcoatRadiance = heldBack(clearcoatRadiance * gain, most) * bounce;
        #endif
      }
      float carded = 0.0;
      if (uSheenCount > 0 && uSheenShape.z > 0.0) {
        float footprint = own ? min(length(fwidth(wall)), 1.0) : 0.0;
        float rough = material.roughness * material.roughness;
        vec3 card = sheenCard(wall, footprint, rough);
        float there = card.y * (black ? 1.0 : min(uSheenShape.z, 1.0)) * (1.0 - smoothstep(0.5, 0.9, material.roughness));

        // Blasted metal and etched glass have no mirror image, so the card models them: it carries lids and backs
        // that the rig leaves dull. Dark ones get more of it, as they do in a studio.
        float shaped = mix(mix(0.38, 0.66, pale), mix(1.65, 1.3, pale), card.x);
        irradiance *= mix(1.0, shaped, there * satin);
        carded = there;
        vec3 modelled = radiance * shaped;
        modelled += max(mix(1.25, 0.4, pale) * card.x * greyed(uSheenLight, swallowed(material.diffuseColor)) - modelled, 0.0);
        radiance = mix(radiance, modelled, there * material.metalness);

        // Bare glass returns twice as much as coated glass, so its card is dimmed.
        float level = max(uSheenShape.z, 1.0) * mix(1.0, 0.6, smoothstep(0.02, 0.04, material.specularColor.g));
        level *= 1.0 + 1.2 * satin * (1.0 - pale) * (1.0 - smoothstep(0.42, 0.52, material.roughness));
        // Over a display that is on, only the brightest part of the light is left. The black glass around it keeps
        // a faint picture of all of it, or it would look like a hole.
        float shine = card.x;
        #ifdef PICTURE
          level *= mix(1.0, 0.12, card.z);
          shine *= mix(1.0, smoothstep(0.5, 0.56, card.x), card.z);
          float around = 0.0;
        #else
          float around = card.z * (1.0 - satin) * (1.0 - material.metalness);
          level *= mix(1.0, min(1.0, 0.06 / (material.specularColor.g * material.dfg.x + material.dfg.y)), around);
          shine *= mix(1.0, 0.12, around);
          if (own) reflectedLight.directSpecular *= mix(1.0, 0.03, around);
        #endif
        // Between the lights hangs the room, at a brightness that keeps black glass black.
        float glare = dot(radiance, vec3(0.2126, 0.7152, 0.0722));
        vec3 dark = uSheenDark * mix(vec3(1.0), min(radiance / max(glare, 1e-3), 3.0), uRoomMix.z) * (1.0 + 0.5 * around);
        #ifdef LENS_GLASS
          dark *= 0.25;
        #endif
        there *= 1.0 - material.metalness;
        vec3 sheen = mix(dark, uSheenLight, shine) * level;
        sheen /= 1.0 + around * max(sheen.r, max(sheen.g, sheen.b)) / 0.5;
        radiance = mix(radiance, sheen, there);
        #ifdef USE_CLEARCOAT
          card = sheenCard(wall, footprint, 2.0 * material.clearcoatRoughness * material.clearcoatRoughness);
          clearcoatRadiance = mix(clearcoatRadiance, mix(dark, uSheenLight, shine) * level, there);
        #endif
      }
      // Etched glass and plastic that no card looks after show their form by how far each spot is from the lamp.
      vec3 toLamp = 0.75 * normalize(uLamp.xyz - uStudio.xyz) - 1.6 * (litPosition - uStudio.xyz) / uStudio.w;
      float fall = clamp(0.56 / dot(toLamp, toLamp), 0.45, 1.8);
      fall = mix(1.0, fall, satin * (1.0 - 0.6 * carded) * (1.0 - material.metalness));
      irradiance *= fall;
      radiance *= fall;
      if (!own) {
        faceRadiance = radiance * dyed;
        faceCoatRadiance = clearcoatRadiance * dyedCoat;
        dyed = dyedCoat = vec3(1.0);
      }
    }
    #endif
    if (material.metalness <= 0.3) {
      ${DIMMED('radiance', '1.2')}
      #ifdef USE_CLEARCOAT
        ${DIMMED('clearcoatRadiance', '1.2')}
      #endif
    }
    #ifndef SET_SURFACE
      if (edgeShare < 1.0) {
        radiance = mix(faceRadiance, radiance * dyed, edgeShare);
        clearcoatRadiance = mix(faceCoatRadiance, clearcoatRadiance * dyedCoat, edgeShare);
        dyed = dyedCoat = vec3(1.0);
      }
    #endif
    #ifdef PICTURE
      // The photographer turns a polariser until the picture shows, however flat the camera looks along the glass.
      // The cut edges of a pane still shine.
      if (lit) {
        float held = min(1.0, 0.04 / (material.specularColor.g * material.dfg.x + material.specularF90 * material.dfg.y));
        held *= min(1.0, 0.4 / max(held * max(radiance.r, max(radiance.g, radiance.b)), 1e-3));
        radiance *= mix(held, 1.0, smoothstep(20.0, 60.0, curved));
      }
    #endif
    irradiance *= uLightTint * mix(uWashLeft, uWashRight, smoothstep(-1.0, 1.0, dot(uWashAxis, vec4(litPosition, 1.0))));
    radiance *= uLightTint * uReflection;
    clearcoatRadiance *= uLightTint * uReflection;

    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      if (uOcclusionViews > 0 && receiveShadow) {
        vec3 ray = transformDirectionByInverseViewMatrix(mirrored, viewMatrix);
        // The light of a picture drowns the grain of a few rays in the glass over it.
        int rays = dot(totalEmissiveRadiance, vec3(1.0)) > 0.1 ? 2 : uOcclusionRays;
        vec2 open = openness(litPosition, litNormal, ray, mix(3.0, 1.0, material.roughness), dull, rays, spin() / PI2);
        // Bright materials light each other's gaps.
        vec3 gap = 1.0 - 0.6 * material.diffuseColor;
        irradiance *= 1.0 - (1.0 - open.x) * gap;
        vec3 kept = 1.0 - (1.0 - open.y) * gap;
        radiance *= kept;
        clearcoatRadiance *= kept;
      }
    #endif

    // No screen shines into a socket.
    #ifndef ENCLOSED
    if (uGlowCount > 0) {
      vec3 ray = transformDirectionByInverseViewMatrix(mirrored, viewMatrix);
      float spread = ${SCATTER} * blasted(material.metalness, material.roughness);
      vec3 glow = vec3(0.0);
      if (dull || spread > 0.0) glow = screenGlow(litPosition, transformNormalByInverseViewMatrix(geometryNormal, viewMatrix));
      #ifdef SET_SURFACE
        // A pool of light belongs to the lamps and leaves the screens as they are. In a room that is dark but for
        // the pool, the camera opens up until the light of a screen shows on the floor.
        glow *= (1.0 + 7.0 * smoothstep(0.45, 0.75, uSpot.w)) / clamp(wallLight(litPosition - cameraPosition), 0.2, 1.0);
      #endif
      // Next to a blue picture, a cream deck would turn grey. Metal keeps the colour of its finish, above all if pale.
      float muted = mix(0.3, 0.85, smoothstep(0.1, 0.5, material.specularColorBlended.g)) * material.metalness;
      irradiance += PI * greyed(glow, muted);
      radiance += greyed(mix(screenReflection(litPosition, ray, material.roughness), glow, spread), muted);
      #ifdef USE_CLEARCOAT
        clearcoatRadiance += greyed(screenReflection(litPosition, ray, material.clearcoatRoughness), muted);
      #endif
    }
    #endif
    #ifndef SET_SURFACE
      if (black) {
        // Reflections that are turned down leave black glass altogether, or the room would show where the card was.
        // The cut edges of a pane still shine.
        float kept = min(uSheenShape.z, 1.0);
        kept = mix(kept * (2.0 - kept), 1.0, smoothstep(20.0, 60.0, curved));
        radiance *= kept;
        clearcoatRadiance *= kept;
        reflectedLight.directSpecular *= kept;
      }
    #endif
    radiance *= dyed;
    clearcoatRadiance *= dyedCoat;
  }
#endif
`

/**
 * three blurs reflections wherever a normal turns within a pixel. On an edge
 * radius that eats the whole highlight. Sub-samples add up to a clean line, so
 * they keep most of it. A realtime frame would break it up into dashes, and
 * keeps more of the blur the thinner an edge gets.
 */
const CRISP_EDGES = edited(
  edited(
    THREE.ShaderChunk.lights_physical_fragment,
    'vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );',
    /* glsl */ `
#ifdef FLAT_SHADED
  vec3 dxy = vec3(0.0);
  float curved = 0.0;
#else
  vec3 turnX = dFdx(vNormal), turnY = dFdy(vNormal), dxy = max(abs(turnX), abs(turnY));
  // One over the radius of the surface, in world units: 100 for a millimetre.
  float curved = max(length(turnX) / max(length(dFdx(vViewPosition)), 1e-6), length(turnY) / max(length(dFdy(vViewPosition)), 1e-6));
#endif
${EDGE_SHARE}
float faceRoughness = max(roughnessFactor, 0.045);
#ifdef USE_CLEARCOAT
  float faceCoatRoughness = max(clearcoatRoughness, 0.045);
#endif`,
  ),
  '+= geometryRoughness',
  '+= mix(0.2, mix(0.75, 1.0, uSteady), smoothstep(mix(0.3, 0.1, uSteady), mix(0.8, 0.4, uSteady), geometryRoughness)) * geometryRoughness',
)

/**
 * An edge can be thinner than a pixel, while its colour is worked out in the middle of that. Read there, a normal
 * would point far past the edge and find a lamp in one pixel and none in the next. This one stays on the edge.
 */
const NORMAL_ON_EDGE = edited(THREE.ShaderChunk.normal_fragment_begin, 'normalize( vNormal )', 'normalize( vOnEdge )')
const ON_EDGE = '#ifndef FLAT_SHADED\ncentroid varying vec3 vOnEdge;\nvarying vec4 vEdge;\nvarying float vFilled;\n#endif\n'

/** three's light loop with its directional section replaced by ours. */
const LIGHTS = (() => {
  const chunk = THREE.ShaderChunk.lights_fragment_begin
  const from = mustFind(chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'))
  const to = mustFind(chunk.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )'))
  return chunk.slice(0, from) + KEY_LIGHT + chunk.slice(to)
})()

/** three's environment lookups, taken from where the surface is instead of from the centre. */
const ENVIRONMENT_PARS = (() => {
  const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment
  for (const ray of ['reflectVec', 'worldNormal']) mustFind(chunk.indexOf(`envMapRotation * ${ray}`))
  return STUDIO_PARS + chunk.replace(/envMapRotation \* (reflectVec|worldNormal)/g, 'envMapRotation * towardWall($1)')
})()

const adopted = new WeakSet<THREE.Material>()

/** Goes up with every material whose shader has yet to be compiled: one that is new to the lights, or has been remade. */
export let adoptions = 0

/** Says that a material takes another shader from now on, so that it is there before the next picture needs it. */
export function remade(material: THREE.Material) {
  material.needsUpdate = true
  adoptions++
}

function adopt(material: THREE.Material) {
  if (adopted.has(material)) return
  adopted.add(material)
  adoptions++
  // Rendering both sides into the shadow map closes the gaps that back faces
  // alone leave at hinges and thin edges. The receiver slope takes care of acne.
  material.shadowSide = THREE.DoubleSide
  if (!(material as THREE.MeshStandardMaterial).isMeshStandardMaterial) return
  const lit = material as THREE.MeshStandardMaterial
  const compile = lit.onBeforeCompile
  const cacheKey = lit.customProgramCacheKey
  lit.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    Object.assign(shader.uniforms, lightUniforms, {
      // three ignores envMapIntensity for scene environments, so read it live.
      uReflection: {
        get value() {
          return lit.envMapIntensity
        },
      },
    })
    // Sets are the room, so they do not look at it. Their surfaces bring a pool of light of their own.
    const marker = shader.fragmentShader.includes('uPool') ? '#define SET_SURFACE\n' : ''
    const lens = shader.fragmentShader.includes('lensInside') ? '#define LENS_GLASS\n' : ''
    shader.vertexShader =
      ON_EDGE +
      GROW_PARS +
      shader.vertexShader
        .replace('#include <normal_vertex>', '#include <normal_vertex>\n#ifndef FLAT_SHADED\nvOnEdge = vNormal;\n#endif')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifndef FLAT_SHADED\n${GROW}\n#endif`)
    shader.fragmentShader = marker + lens + ON_EDGE + shadeMiddle(shader.fragmentShader)
      .replace('#include <normal_fragment_begin>', () => NORMAL_ON_EDGE)
      .replace('#include <envmap_physical_pars_fragment>', () => ENVIRONMENT_PARS)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${PARS}`)
      .replace('#include <lights_physical_fragment>', () => CRISP_EDGES)
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <lights_fragment_maps>', ENVIRONMENT)
  }
  lit.customProgramCacheKey = function () {
    return `${cacheKey.call(this)}|light`
  }
}

/** Patches every material under `root` that has not been seen before. Call it before drawing. */
export function adoptMaterials(root: THREE.Object3D) {
  root.traverse(visit)
}

function visit(o: THREE.Object3D) {
  const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
  if (Array.isArray(material)) material.forEach(adopt)
  else if (material) adopt(material)
}
