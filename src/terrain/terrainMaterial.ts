/**
 * terrainMaterial.ts - how TERRAIN's blocks look: the previews' 16 by 16
 * tiles (lib/terrain/tiles.ts), one per block across a merged rectangle,
 * picked by the tile attribute and laid out from the position (tops and
 * bottoms by x and z, sides by their own across and cyberspace y, so a skin's
 * fringe hangs from the top). Lit by which way a face looks and by a lamp at
 * your eye that fades with distance, glowing where the tile's alpha says,
 * and fogged into the scene's black.
 *
 * Block shading (Settings, Effects; on by default): each chunk's light
 * (lib/terrain/light.ts), a 34 cube 3D texture, read half a block out from
 * every face and filtered between the four cells round the point, so caves
 * darken with depth, creases and corners darken where blocks close in, and
 * glowing blocks light what is round them in their colour. The greedy mesh
 * is unchanged: the light is per pixel, from the texture. Off, every chunk
 * draws as it did before, fully lit.
 *
 * One material for every chunk (`material`), and one for each chunk's light
 * (`forChunk`): the same program, the same shared uniforms, its own texture.
 *
 * A glowing block in hand (lib/terrain/heldLight.ts): one more small 3D
 * texture, the cube round your eye, shared by every chunk, read at the same
 * point as the chunk's own light and placed by the chunk's corner; the
 * brighter of the two lights the face. Off (nothing glowing in hand), it is
 * not read.
 *
 * How far blocks are seen (owner, 2026-12-03: "can we make the fade on
 * blocks be less aggressive? you can see shards way beyond the blocks that
 * are grayed out"). Your own field takes the scene's fog, the one every shard
 * wears (scene/fog.ts), and the shards' headlamp fall with distance
 * (scene/headlamp.ts), so a block and a shard the same distance off look the
 * same distance off. Before, the blocks had a fog of their own from the first
 * TERRAIN (#916), made for a walker in a 3 by 3 by 3: black by FOG_FAR blocks
 * from the eye, so from a third-person camera most blocks were a dark
 * silhouette while shards past them kept their colour, and a lamp that took
 * half their colour 30 blocks off. What does end is the blocks held round you
 * (store/useTerrain.ts DRAW_RING): past their edge there are none. So near
 * that edge the blocks thin out (EDGE_FADE: a 4 by 4 dither, as the cutaway
 * does), from EDGE_NEAR to EDGE_FAR blocks from you, the nearest the held
 * blocks ever end, and a chunk coming or going there is never seen to pop.
 * Only the chunks that reach into that band wear the dithering program
 * (TerrainLayer.tsx); every other chunk keeps the one with no discard, which
 * a tiled GPU (iPad) draws fastest, and a chunk wholly past it is not drawn.
 * Cyberspace TV's blocks (scene/TvTerrain.tsx) keep their own fog and lamp,
 * as they were.
 */

import { ClampToEdgeWrapping, Color, CustomBlending, Data3DTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, RGBAFormat, ShaderMaterial, SrcAlphaFactor, UnsignedByteType, Vector3, ZeroFactor } from 'three'
import { BG } from '../lib/palette'
import { STENCIL_MARK } from '../scene/shardFaces'
import { ATLAS, CELL, PER_ROW, buildAtlas } from '../lib/terrain/tiles'
import { BRIGHT_MAX, BRIGHT_SKY, LIGHT_SIDE } from '../lib/terrain/light'
import { HELD_SIDE } from '../lib/terrain/heldLight'
import { SHADE } from '../lib/terrain/mesh'
import { DITHER_GLSL } from '../game/occlusion'
import { DISTANCE_FLOOR, FALL_SHARE, NEAR_SHARE } from '../scene/headlamp'

/** Where the fog starts and is whole, in blocks from the eye, for Cyberspace TV's blocks; your own field takes the scene's fog (setReach). */
export const FOG_NEAR = 24
export const FOG_FAR = 60

/**
 * Where the blocks held round you begin to thin out, and where they are gone,
 * in blocks from you (your gibson, Chebyshev, as the chunks are held): the
 * last 16 blocks before EDGE_FAR. EDGE_FAR is the nearest the held blocks
 * ever end: two chunks out from yours (store/useTerrain.ts DRAW_RING), so 64
 * blocks or more on every side.
 */
export const EDGE_NEAR = 48
export const EDGE_FAR = 64

/**
 * How far a chunk is from you, in blocks, Chebyshev (as the chunks are held,
 * store/useTerrain.ts): the nearest and the farthest any of its cells' points
 * can be from `at` (your gibson's centre, cs offsets).
 */
export function chunkSpan(off: readonly [number, number, number], at: readonly [number, number, number]): { near: number; far: number } {
  let near = 0
  let far = 0
  for (let i = 0; i < 3; i++) {
    const lo = 32 * off[i] - at[i]
    const hi = lo + 32
    near = Math.max(near, lo > 0 ? lo : hi < 0 ? -hi : 0)
    far = Math.max(far, Math.abs(lo), Math.abs(hi))
  }
  return { near, far }
}

/**
 * How a chunk is drawn against the edge of the blocks held round you
 * (EDGE_NEAR, EDGE_FAR; scene/TerrainLayer.tsx dresses each chunk by it): not at all when all of it
 * is past the edge, thinning when some of it reaches into the band, plain
 * (the program with no discard) when all of it is nearer.
 */
export function edgeDress(off: readonly [number, number, number], at: readonly [number, number, number]): 'gone' | 'edge' | 'plain' {
  const { near, far } = chunkSpan(off, at)
  return near >= EDGE_FAR ? 'gone' : far > EDGE_NEAR ? 'edge' : 'plain'
}

/**
 * Block shading's look. The texture holds each cell's brightness
 * (lib/terrain/light.ts BRIGHT_SKY, BRIGHT_BLOCK): open light steep, so a
 * space sealed off from the open is dark, and block light gentle and a
 * little brighter than full open light, so a glowing block lights a room.
 * Never darker than LIGHT_FLOOR, a faint read of the walls. The lamp at your
 * eye lights the nearest blocks, fading to nothing by its reach: a real lamp
 * with Headlamp on in Settings (EYE_LAMP), only a glimmer with it off
 * (EYE_GLIMMER). Then the corners: where the open cells round a point fall
 * to none, the face darkens to AO_DARK of its light (a crease, half open, to
 * halfway).
 */
export const LIGHT_FLOOR = 0.02
export const EYE_LAMP = { light: 0.18, reach: 6 } as const
export const EYE_GLIMMER = { light: 0.05, reach: 3 } as const
export const AO_DARK = 0.15

const vertex = /* glsl */ `
attribute float tile;
attribute float face;
varying vec3 vLocal;
varying float vTile;
varying float vShade;
varying float vDist;
varying vec3 vNormal;
#ifdef TV_CUTAWAY
varying vec3 vCutWorld;
#endif
#ifdef EDGE_FADE
varying vec3 vRender;
#endif
void main() {
  vLocal = position;
#ifdef TV_CUTAWAY
  vCutWorld = (modelMatrix * vec4(position, 1.0)).xyz;
#endif
#ifdef EDGE_FADE
  vRender = (modelMatrix * vec4(position, 1.0)).xyz;
#endif
  vTile = tile;
  // Which way the face looks: -x, +x, -y, +y, -z, +z (lib/terrain/mesh.ts), its light by that, and its normal.
  int f = int(face + 0.5);
  float shades[6] = float[6](${SHADE.map((v) => v.toFixed(3)).join(', ')});
  vShade = shades[f];
  vec3 normals[6] = vec3[6](vec3(-1.0, 0.0, 0.0), vec3(1.0, 0.0, 0.0), vec3(0.0, -1.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, -1.0), vec3(0.0, 0.0, 1.0));
  vNormal = normals[f];
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const fragment = /* glsl */ `
precision highp sampler3D;
uniform sampler2D atlas;
/** The chunk's light (lib/terrain/light.ts): the light's red, green and blue and 1 in an open cell, 0 in all four in a solid one, over the chunk and one cell round it. */
uniform sampler3D light;
/** Block shading in Settings: 1 reads the light, 0 draws fully lit as before. */
uniform float shading;
/** The lamp at your eye: its light, and the blocks it reaches (Headlamp in Settings). */
uniform float eyeLight;
uniform float eyeReach;
/** A glowing block in hand (lib/terrain/heldLight.ts): its light round your eye, on or off, the cube's lowest corner and this chunk's, in cells of the field. */
uniform sampler3D held;
uniform float heldOn;
uniform vec3 heldAt;
uniform vec3 chunkAt;
uniform vec3 bg;
uniform float fogNear;
uniform float fogFar;
/** Render units per gibson: 1 at a gibson's zoom, smaller as you zoom out. */
uniform float unit;
/** The shards' headlamp reach (scene/headlamp.ts), render units: the distance fall is theirs. 0 keeps the lamp blocks had (Cyberspace TV); below 0, off. */
uniform float lampReach;
/** GLOW in Settings: 1 lets the glowing texels feed the world bloom. */
uniform float glow;
/** 1 for the see-through pass: drawn part clear, never blooming. */
uniform float seeThrough;
varying vec3 vLocal;
varying float vTile;
varying float vShade;
varying float vDist;
varying vec3 vNormal;
#ifdef TV_CUTAWAY
// Cyberspace TV's ant-farm cutaway (lib/tv/terrainCamera.ts): the cut-out the game's camera uses (game/occlusion.ts cutShare), term for term.
varying vec3 vCutWorld;
uniform vec3 uCutEye;
uniform vec3 uCutTarget;
uniform float uCutRadius;
uniform float uCutSoft;
uniform float uCutKeep;
/** Where the cut stops along the line (x), the height below which nothing is cut (y), and the level (z). */
uniform vec3 uCutParams;
#endif
#ifdef EDGE_FADE
/** You, in render space, and where the blocks round you begin to thin and are gone, in blocks (EDGE_NEAR, EDGE_FAR). */
varying vec3 vRender;
uniform vec3 edgeAt;
uniform float edgeNear;
uniform float edgeFar;
#endif
#if defined(TV_CUTAWAY) || defined(EDGE_FADE)
${DITHER_GLSL}
#endif
void main() {
#ifdef EDGE_FADE
  // Chebyshev, as the chunks are held: the field's axes are the scene's, turned and scaled.
  vec3 edgeD = abs(vRender - edgeAt) / unit;
  float edge = smoothstep(edgeNear, edgeFar, max(edgeD.x, max(edgeD.y, edgeD.z)));
  if (edge > 0.0 && gfBayer4(gl_FragCoord.xy) + 0.03125 < edge) discard;
#endif
#ifdef TV_CUTAWAY
  if (uCutParams.z > 0.0) {
    vec3 cutAb = uCutTarget - uCutEye;
    float cutLen = max(length(cutAb), 1e-6);
    vec3 cutP = vCutWorld - uCutEye;
    float cutS = dot(cutP, cutAb) / cutLen;
    float cutC = clamp(cutS, 0.0, cutLen) / cutLen;
    float cutD = length(cutP - cutAb * cutC);
    float cutR = max(uCutRadius * cutC, 1e-3);
    float cut = uCutParams.z * (1.0 - uCutKeep)
      * (1.0 - smoothstep(cutR * uCutSoft, cutR, cutD))
      * (1.0 - smoothstep(uCutParams.x - 0.2, uCutParams.x, cutS))
      * step(uCutParams.y, vCutWorld.y);
    if (cut > 0.0 && gfBayer4(gl_FragCoord.xy) + 0.03125 < cut) discard;
  }
#endif
  vec3 n = abs(normalize(cross(dFdx(vLocal), dFdy(vLocal))));
  float t = floor(vTile + 0.5);
  // The two coordinates across the face: x and z on a top or bottom, the horizontal and -y on a side.
  vec2 c;
  if (n.y > 0.5) c = vec2(vLocal.x, vLocal.z);
  else if (n.x > 0.5) c = vec2(vLocal.z, -vLocal.y);
  else c = vec2(vLocal.x, -vLocal.y);
  vec2 cell = vec2(mod(t, ${PER_ROW.toFixed(1)}), floor(t / ${PER_ROW.toFixed(1)})) * ${CELL.toFixed(1)};
  vec2 uv = (cell + 8.0 + fract(c) * 16.0) / ${ATLAS.toFixed(1)};
  vec2 g = vec2(16.0 / ${ATLAS.toFixed(1)});
  vec4 tex = textureGrad(atlas, uv, dFdx(c) * g, dFdy(c) * g);
  float em = 1.0 - tex.a;
  float gib = vDist / unit;
  // The shards' fall with distance (scene/headlamp.ts headlampDistance), or with no reach the old lamp: half its colour 30 blocks off.
  float lamp = lampReach < 0.0 ? 1.0
    : lampReach > 0.0 ? ${DISTANCE_FLOOR.toFixed(4)} + ${(1 - DISTANCE_FLOOR).toFixed(4)} * exp(-max(0.0, vDist - lampReach * ${NEAR_SHARE.toFixed(4)}) / (lampReach * ${FALL_SHARE.toFixed(4)}))
    : 0.5 + 0.5 * clamp(1.0 - gib / 30.0, 0.0, 1.0);
  vec3 shine = vec3(1.0);
  if (shading > 0.5) {
    // Half a block out from the face, in the open cell in front of it: the texture filters between the four cells round the point.
    vec3 p = (vLocal + 0.5 * vNormal + 1.0) / ${LIGHT_SIDE.toFixed(1)};
    vec4 l = texture(light, vec3(p.x, p.z, p.y));
    // The open cells' brightness alone: the filtered colour over the filtered share of open cells (solid cells hold 0), so no light leaks through a wall; stored as a square root.
    vec3 lv = l.rgb / max(l.a, 1.0 / 255.0);
    shine = lv * lv * ${BRIGHT_MAX.toFixed(2)};
    if (heldOn > 0.5) {
      // The same point in the cube round the eye. Its solid cells hold 0 and its alpha is its own share of open cells, so over that it is the open
      // cells' light alone. Its own share, never the chunk's: the chunk's light is worked out later than an edit, and a face just mined
      // would read a fresh held light over an old share of nothing and flash white. Never past 1 either way.
      vec3 q = (chunkAt + vLocal + 0.5 * vNormal - heldAt) / ${HELD_SIDE.toFixed(1)};
      vec4 h = texture(held, vec3(q.x, q.z, q.y));
      vec3 hv = min(h.rgb / max(h.a, 1.0 / 255.0), vec3(1.0));
      shine = max(shine, hv * hv * ${BRIGHT_MAX.toFixed(2)});
    }
    float near = clamp(1.0 - gib / eyeReach, 0.0, 1.0);
    shine = max(shine, vec3(max(${LIGHT_FLOOR.toFixed(3)}, eyeLight * near * near)));
    shine *= mix(${AO_DARK.toFixed(3)}, 1.0, l.a);
  }
  vec3 col = tex.rgb * vShade * lamp * shine * (1.0 - em) + tex.rgb * em * 1.15;
  float fog = smoothstep(fogNear, fogFar, gib);
  col = mix(col, bg, fog);
  // Rock writes the world's untagged colour (alpha 0): the world bloom passes it by, as it passes a shard's face.
  // A glowing texel writes alpha 1 while GLOW is on, and blooms.
  float lit = step(0.35, em) * glow * (1.0 - fog);
  gl_FragColor = seeThrough > 0.5 ? vec4(col, 0.55) : vec4(col, lit);
}
`

/** A CSS hex as raw 0..1 channels: the shader writes them as they are, with no colour-space step, as the tiles are. */
export function rawColor(hex: string): Color {
  const n = parseInt(hex.slice(1), 16)
  return new Color(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/** A chunk's materials: solid and see-through, each plain and thinning toward the edge of the blocks held (EDGE_FADE). */
export interface ChunkMaterials {
  material: ShaderMaterial
  /** The see-through pass: blended over what is behind, keeping its bloom tag (alpha) as it was, so water never blooms. */
  clearMaterial: ShaderMaterial
  /** The same two with the edge's dithering, for a chunk reaching into the band from EDGE_NEAR to EDGE_FAR. */
  edgeMaterial: ShaderMaterial
  clearEdgeMaterial: ShaderMaterial
}

/** How far your own field's blocks are seen, each frame (TerrainLayer.tsx): all distances from the eye in blocks unless said. */
export interface FieldReach {
  /** The scene's fog, where it begins and where it is black, in blocks. */
  fogNear: number
  fogFar: number
  /** The shards' headlamp reach in render units, or null with the headlamp off. */
  lampReach: number | null
  /** You, in render space: the blocks thin out from EDGE_NEAR to EDGE_FAR blocks from here. */
  edgeAt: Vector3
}

export interface TerrainMaterial extends ChunkMaterials {
  /** The zoom (render units per gibson), GLOW, Block shading and Headlamp, each frame. */
  setView: (unit: number, glow: boolean, shading?: boolean, headlamp?: boolean) => void
  /** Your own field's fog, lamp and edge (FieldReach), each frame; without it (Cyberspace TV) the blocks keep FOG_NEAR, FOG_FAR and their old lamp. */
  setReach: (r: FieldReach) => void
  /** A chunk's materials reading its own light, the chunk at `off` (chunk offsets); dispose them with the chunk. The texture is the caller's. */
  forChunk: (light: Data3DTexture, off?: readonly [number, number, number]) => ChunkMaterials
  /** The light of a glowing block in hand (lib/terrain/heldLight.ts computeHeldLight's bytes), its cube's lowest corner in cells of the field; null puts it out. */
  setHeld: (bytes: Uint8Array | null, corner?: readonly [number, number, number]) => void
  dispose: () => void
}

/** A chunk's light as a 3D texture (lib/terrain/light.ts computeLight's bytes), filtered between cells. */
export function lightTexture(bytes: Uint8Array<ArrayBuffer>): Data3DTexture {
  const t = new Data3DTexture(bytes, LIGHT_SIDE, LIGHT_SIDE, LIGHT_SIDE)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.minFilter = LinearFilter
  t.magFilter = LinearFilter
  t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping
  t.unpackAlignment = 1
  t.generateMipmaps = false
  t.needsUpdate = true
  return t
}

/** No light: what the held light reads before a glowing block is first in hand. */
function noLight(): Data3DTexture {
  const t = new Data3DTexture(new Uint8Array(4), 1, 1, 1)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}

/** Where a chunk with no light of its own reads the held light: far outside the cube, where it is dark (its outer layer is 0 and the edge is clamped). */
const NO_CHUNK = -1e5

/** Full open light everywhere (BRIGHT_SKY at level 15, which decodes to 1): what a chunk reads before its own light is worked out. */
function fullLight(): Data3DTexture {
  const t = new Data3DTexture(new Uint8Array([BRIGHT_SKY[15], BRIGHT_SKY[15], BRIGHT_SKY[15], 255]), 1, 1, 1)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}

/**
 * Cyberspace TV's cutaway (lib/tv/terrainCamera.ts), as the shader reads it:
 * the eye and the avatar, in the render frame; where the cut stops along the
 * line (from the eye), the height below which nothing is cut and the level,
 * 0 (off) to 1 (uCutParams); the cone's radius at the avatar, its soft edge
 * and the share kept. One shared object: TV's camera writes it each frame.
 */
export interface CutawayUniforms {
  uCutEye: { value: Vector3 }
  uCutTarget: { value: Vector3 }
  /** x: where the cut stops along the line, from the eye; y: the height below which nothing is cut; z: the level. One vector, so a frame's writes go into it in place. */
  uCutParams: { value: Vector3 }
  uCutRadius: { value: number }
  uCutSoft: { value: number }
  uCutKeep: { value: number }
}

/**
 * The materials. With `cutaway` (Cyberspace TV's own, scene/TvTerrain.tsx),
 * a program apart that wears the cutaway; without it (your own field), the
 * program is as it always was.
 */
export function makeTerrainMaterial(opts: { cutaway?: CutawayUniforms } = {}): TerrainMaterial {
  const atlas = new DataTexture(buildAtlas(), ATLAS, ATLAS, RGBAFormat)
  atlas.magFilter = NearestFilter
  atlas.minFilter = LinearMipmapLinearFilter
  atlas.generateMipmaps = true
  atlas.needsUpdate = true
  const full = fullLight()
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      atlas: { value: atlas },
      bg: { value: rawColor(BG) },
      fogNear: { value: FOG_NEAR },
      fogFar: { value: FOG_FAR },
      unit: { value: 1 },
      glow: { value: 1 },
      shading: { value: 1 },
      eyeLight: { value: EYE_LAMP.light },
      eyeReach: { value: EYE_LAMP.reach },
      lampReach: { value: 0 },
      edgeAt: { value: new Vector3() },
      edgeNear: { value: EDGE_NEAR },
      edgeFar: { value: EDGE_FAR },
    },
  })
  // Rock is a face to the bloom (tagged with alpha 0, or alpha 1 where it
  // glows), so it leaves the face stencil mark as a shard's face does: a glow
  // drawn over it then keeps whatever alpha it wrote (shardFaces.ts
  // ADDITIVE_OVER_FACES). Its clones (each chunk's, the see-through pass) copy it.
  Object.assign(material, STENCIL_MARK)
  if (opts.cutaway) {
    material.defines = { ...material.defines, TV_CUTAWAY: '' }
    Object.assign(material.uniforms, opts.cutaway)
  }
  material.uniforms.seeThrough = { value: 0 }
  material.uniforms.light = { value: full }
  const none = noLight()
  let heldTex: Data3DTexture | null = null
  material.uniforms.held = { value: none }
  material.uniforms.heldOn = { value: 0 }
  material.uniforms.heldAt = { value: new Vector3() }
  material.uniforms.chunkAt = { value: new Vector3(NO_CHUNK, NO_CHUNK, NO_CHUNK) }
  // A clone shares the program; its uniforms are put back to the shared ones (a clone copies the atlas texture, which would upload again).
  const see = (m: ShaderMaterial, light: Data3DTexture, at: { value: Vector3 } = material.uniforms.chunkAt): ShaderMaterial => {
    const c = m.clone()
    c.uniforms = { ...material.uniforms, seeThrough: { value: 1 }, light: { value: light }, chunkAt: at }
    c.transparent = true
    c.depthWrite = false
    c.blending = CustomBlending
    c.blendSrc = SrcAlphaFactor
    c.blendDst = OneMinusSrcAlphaFactor
    c.blendSrcAlpha = ZeroFactor
    c.blendDstAlpha = OneFactor
    return c
  }
  const clearMaterial = see(material, full)
  /** The same material thinning toward the edge of the blocks held: its own program (a define), shared by every chunk wearing it. */
  const edged = (m: ShaderMaterial): ShaderMaterial => {
    const c = m.clone()
    c.uniforms = m.uniforms
    c.defines = { ...m.defines, EDGE_FADE: '' }
    return c
  }
  const edgeMaterial = edged(material)
  const clearEdgeMaterial = edged(clearMaterial)
  return {
    material,
    clearMaterial,
    edgeMaterial,
    clearEdgeMaterial,
    setView: (unit, glow, shading = true, headlamp = true) => {
      const u = material.uniforms
      u.unit.value = unit; u.glow.value = glow ? 1 : 0; u.shading.value = shading ? 1 : 0
      const eye = headlamp ? EYE_LAMP : EYE_GLIMMER
      u.eyeLight.value = eye.light; u.eyeReach.value = eye.reach
    },
    setReach: (r) => {
      const u = material.uniforms
      u.fogNear.value = r.fogNear; u.fogFar.value = r.fogFar
      u.lampReach.value = r.lampReach === null ? -1 : Math.max(1e-3, r.lampReach)
      ;(u.edgeAt.value as Vector3).copy(r.edgeAt)
    },
    forChunk: (light, off) => {
      const at = { value: off ? new Vector3(32 * off[0], 32 * off[1], 32 * off[2]) : new Vector3(NO_CHUNK, NO_CHUNK, NO_CHUNK) }
      const solid = material.clone()
      solid.uniforms = { ...material.uniforms, light: { value: light }, chunkAt: at }
      const clear = see(material, light, at)
      return { material: solid, clearMaterial: clear, edgeMaterial: edged(solid), clearEdgeMaterial: edged(clear) }
    },
    setHeld: (bytes, corner) => {
      const u = material.uniforms
      if (!bytes) { u.heldOn.value = 0; return }
      if (!heldTex) {
        heldTex = new Data3DTexture(new Uint8Array(HELD_SIDE * HELD_SIDE * HELD_SIDE * 4), HELD_SIDE, HELD_SIDE, HELD_SIDE)
        heldTex.format = RGBAFormat
        heldTex.type = UnsignedByteType
        heldTex.minFilter = LinearFilter
        heldTex.magFilter = LinearFilter
        heldTex.wrapS = heldTex.wrapT = heldTex.wrapR = ClampToEdgeWrapping
        heldTex.unpackAlignment = 1
        heldTex.generateMipmaps = false
        u.held.value = heldTex
      }
      ;(heldTex.image.data as Uint8Array).set(bytes)
      heldTex.needsUpdate = true
      if (corner) (u.heldAt.value as Vector3).set(corner[0], corner[1], corner[2])
      u.heldOn.value = 1
    },
    dispose: () => { material.dispose(); clearMaterial.dispose(); edgeMaterial.dispose(); clearEdgeMaterial.dispose(); atlas.dispose(); full.dispose(); none.dispose(); heldTex?.dispose() },
  }
}
