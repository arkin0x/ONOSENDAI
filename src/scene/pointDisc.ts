/**
 * pointDisc.ts - the glowing disc the terrain field draws its gibsons with,
 * lent to anything else that draws points.
 *
 * ShaderPointField earns its look two ways: the disc is computed from
 * gl_PointCoord, solid to its rim with a couple of feathered pixels, so a dot
 * is exactly the size it asked for and never a square; and it is sized in
 * pixels, so it stays dust however near the camera comes. A shard's points
 * want the same disc, but they are objects in a place rather than a field, so
 * here the size keeps its perspective (near points larger, far ones smaller)
 * between a floor and a ceiling in pixels. The ceiling is the whole point: a
 * point a metre from the camera used to fill a tenth of the screen.
 *
 * The core is brightened above the colour it was given so the bloom pass has
 * something to catch, which is the glow around a gibson.
 */

import { ShaderMaterial, UniformsLib, UniformsUtils, type BufferAttribute, type BufferGeometry } from 'three'
import { HEADLAMP_DISTANCE_GLSL, HEADLAMP_NEVER, headlampUniforms } from './headlamp'

/** How a family of points looks. Sizes are diameters: world units, then CSS pixels. */
export interface DiscProfile {
  /** Diameter in world units at the distance perspective makes it exact. */
  size: number
  /** Never smaller than this on screen, so a distant shard is dust and not nothing. */
  minPx: number
  /** Never larger than this on screen, whatever the camera does. */
  maxPx: number
  /** How much brighter the core is than the colour given, for the bloom pass. */
  glow: number
}

/** A shard drawn as points: its vertices are the shape, so they carry the size. */
export const SHARD_POINTS: DiscProfile = { size: 0.3, minPx: 1.6, maxPx: 10, glow: 1.1 }

/** The same vertices under a solid or wireframe shard: a hint that they are there,
 * never a second shape competing with the faces. */
export const SHARD_DOTS: DiscProfile = { size: 0.07, minPx: 0.7, maxPx: 2.4, glow: 0.25 }

const vertexShader = /* glsl */ `
  attribute vec3 aColor;
  // How many dots this one is in place of (scene/stackedDots.ts); absent, three's
  // generic attribute reads 0 or 1, and either is one dot.
  attribute float aStack;

  uniform float uSize;
  uniform float uMinPx;
  uniform float uMaxPx;
  uniform float uDpr;
  uniform float uBufferHeight;
  uniform float uViewShare;

  varying vec3 vColor;
  varying float vPx;
  varying float vHeadlampDistance;
  varying float vStack;

  #include <clipping_planes_pars_vertex>
  #include <fog_pars_vertex>

  void main() {
    vColor = aColor;
    vStack = clamp(aStack, 1.0, 64.0);
    vec4 at = vec4(position, 1.0);
    // Many of one object in one draw (scene/live/HeldThing.tsx).
    #ifdef USE_INSTANCING
      at = instanceMatrix * at;
    #endif
    vec4 mv = modelViewMatrix * at;
    // The name three's clipping chunk reads; with no planes it is unused.
    vec4 mvPosition = mv;
    #include <clipping_planes_vertex>

    // The perspective scale three's own attenuated points use, in drawing-buffer
    // pixels: half the buffer's height times the projection's vertical scale,
    // over the distance. Clamped at both ends, in CSS pixels times the device
    // ratio, since gl_PointSize is in drawing-buffer pixels.
    float attenuation = uBufferHeight * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.0001);
    vPx = clamp(uSize * attenuation, uMinPx * uDpr, uMaxPx * uDpr);
    // In a picture smaller than the screen (discView), smaller by as much, but never too small to show. (On a line of its
    // own: FarShardDots.tsx puts its own size in place of the line above.)
    vPx = max(vPx * uViewShare, min(vPx, 1.5));

    gl_PointSize = vPx;
    gl_Position = projectionMatrix * mv;
    vHeadlampDistance = length(mv.xyz);
    // The scene's fog, by straight-line distance (scene/radialFog.ts reads mvPosition).
    #include <fog_vertex>
  }
`

const fragmentShader = /* glsl */ `
  uniform float uGlow;
  uniform float uOpacity;

  varying vec3 vColor;
  varying float vPx;
  varying float vHeadlampDistance;
  varying float vStack;
${HEADLAMP_DISTANCE_GLSL}
  #include <clipping_planes_pars_fragment>
  #include <fog_pars_fragment>

  void main() {
    #include <clipping_planes_fragment>
    // 0 at the centre, 1 at the sprite's rim.
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;

    // Feather a constant couple of pixels, whatever the dot's size, so a small
    // one is not all edge and a large one is not a hard-cut circle.
    float edge = clamp(2.0 / max(vPx, 1.0), 0.04, 0.5);
    float alpha = (1.0 - smoothstep(1.0 - edge, 1.0, d)) * uOpacity;
    // One dot in place of several stacked at one place covers as all of them
    // would, drawn one over another (scene/stackedDots.ts).
    alpha = 1.0 - pow(1.0 - min(alpha, 1.0), vStack);
    if (alpha < 0.02) discard;

    // Brighter than the colour it was given, most at the centre: the bloom pass
    // keys off brightness, so this is where the glow comes from.
    vec3 color = vColor * (1.0 + uGlow * (1.0 - smoothstep(0.0, 0.8, d)));
    // The world's headlamp, distance only: a point has no face to turn
    // (scene/headlamp.ts). Off, and off the world, the colour is untouched.
    if (uHeadlamp > 0.5) color *= headlampDistance(vHeadlampDistance);

    gl_FragColor = vec4(color, alpha);
    // Into the scene's fog with the faces they sit on, so a shard's dots are
    // black by the fog's end as its faces are and never pop at the cull line
    // (scene/fog.ts). A canvas with no fog (the bench, thumbnails) compiles
    // this to nothing.
    #include <fog_fragment>
  }
`

/**
 * The height of the picture being drawn as a share of the screen's, one uniform every disc material shares: 1, but while
 * a gravity well's reflection is drawn (scene/wellMirror.ts), whose faces are far smaller than the screen. GL points are
 * sized in pixels, so without it a dot would cover several times its place there.
 */
export const discView = { value: 1 }

/**
 * A material for one family of points. The geometry must carry `aColor`;
 * `withDiscColors` puts it there beside the `color` every other material reads.
 * With `headlamp`, the points dim with distance as the world's faces do
 * (scene/headlamp.ts), through the uniforms every headlamp material shares;
 * without it (the bench, the thumbnails) the same program, never dimmed.
 * Either way they take the scene's fog where there is one, as faces do.
 * They did not until 2026-11-15: past the fog's end a shard's faces were
 * black and its dots still showed, the "only the dots" look far off.
 */
export function createDiscMaterial(profile: DiscProfile, opacity: number, headlamp = false): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uSize: { value: profile.size },
      uMinPx: { value: profile.minPx },
      uMaxPx: { value: profile.maxPx },
      uGlow: { value: profile.glow },
      uOpacity: { value: opacity },
      uDpr: { value: 1 },
      uBufferHeight: { value: 1000 },
      uViewShare: discView,
      uHeadlamp: headlamp ? headlampUniforms.uHeadlamp : HEADLAMP_NEVER,
      uHeadlampReach: headlampUniforms.uHeadlampReach,
      // three fills these from the scene's fog every frame (material.fog).
      ...UniformsUtils.clone(UniformsLib.fog),
    },
    fog: true,
    transparent: true,
    depthWrite: false,
    // Cut at a region's walls when a caller gives it planes (an item's
    // model in motion, scene/ItemModel.tsx); with none the chunks above
    // compile to nothing, so every other shard's program is as it was.
    clipping: true,
  })
}

/**
 * The colour attribute under the name the disc shader reads. The same
 * BufferAttribute as `color`, so one upload serves both and an animation that
 * writes the colours keeps writing to one place.
 */
export function withDiscColors(geometry: BufferGeometry, colors: BufferAttribute): BufferGeometry {
  geometry.setAttribute('aColor', colors)
  return geometry
}

/** The two uniforms that follow the canvas rather than the material. */
export function sizeDisc(material: ShaderMaterial, dpr: number, cssHeight: number): void {
  material.uniforms.uDpr.value = dpr
  material.uniforms.uBufferHeight.value = cssHeight * dpr
}
