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
 * (scene/headlamp.ts), both by straight-line distance from the eye as theirs
 * are (scene/radialFog.ts), so a block and a shard the same distance off look
 * the same distance off, at the middle of the screen and at its edges.
 * Before, the blocks had a fog of their own from the first TERRAIN (#916),
 * made for a walker in a 3 by 3 by 3: black by FOG_FAR blocks from the eye,
 * so from a third-person camera most blocks were a dark silhouette while
 * shards past them kept their colour, and a lamp that took half their colour
 * 30 blocks off; and they faded into a colour of their own (BG, which comes
 * out a grey-blue on screen), not the fog's black the shards fade into, so
 * a fogged block stayed in sight as a grey shape where a shard is gone. Now
 * they fade into the scene fog's own colour.
 *
 * What does end is the blocks held round you (terrain/fieldRing.ts
 * fieldRing): past their edge there are none. So across the band (fieldEdge:
 * EDGE_BAND blocks, ending where the held blocks ever end), the blocks
 * drop out a few at a time: each DROP_GROUP cube of blocks (lib/terrain/mesh.ts)
 * has its own distance in that band, from a hash of where it is (edgeHash),
 * and past it the vertex shader folds its rectangles away, so it is simply
 * not there: nothing drawn, nothing hidden behind it, no veil of water. On
 * the way they dim toward the fog's colour (EDGE_DIM at most), so they fade
 * before they go. A chunk coming or going there is never seen: all of a
 * chunk outside the ring is past EDGE_FAR, and TerrainLayer.tsx does not draw
 * it at all. One program for every chunk, opaque and depth-correct, with no
 * discard (a tiled GPU, iPad, draws that fastest) and nothing more to compile
 * mid-play. A tap meets exactly the blocks drawn (blockDropped, the same
 * hash). Cyberspace TV's blocks (scene/TvTerrain.tsx) keep their own fog
 * distances and lamp, and never drop. Past the band a chunk with blocks keeps a
 * dark grey box that fades in across it (scene/ChunkFarCubes.tsx).
 *
 * The band was EDGE_NEAR to EDGE_FAR for every device; since 2026-12-09 it is
 * further on most (owner: "id like to make chunks visible at a greater
 * distance"), by the ring the device holds (terrain/fieldRing.ts).
 *
 * A chunk drawn for the first time comes in the same way, over APPEAR_MS
 * (TerrainLayer.tsx): its `appear` share rises from 0 to 1, and a group whose
 * hash is at or over it is dropped as one past the band is. With the field's
 * ring wider (terrain/fieldRing.ts), a chunk can arrive well inside it (others'
 * layers read from the relay once you come within two chunks, a build the
 * worker is still making); it dissolves in rather than popping. Only past the
 * old ring of two (terrain/fieldRing.ts comesIn): nearer, a chunk is drawn at
 * once, so a block you place into an empty chunk shows as it lands. At 1, the
 * resting value, nothing is dropped by it (a hash is always under 1). Taps take
 * no notice of it: a block coming in is tappable a moment early.
 *
 * Two centres (owner, 2026-12-03): while a third-person camera looks far
 * from you, the chunks round where it looks are held too
 * (terrain/lookCentre.ts), and every distance in the band is to the nearer
 * of you and the look centre: blocks near either draw fully, the band forms
 * at the edge of both rings, and a block is dropped only when it is past its
 * own distance from both. With no look centre the second is you.
 *
 * Seams inside solid rock (owner, 2026-12-10: "perf took a hit when I went
 * from 3 > 4 surveyed chunks in my local area visible (on my phone)"). The floors a dropped group
 * leaves (lib/terrain/mesh.ts Seams) lie every DROP_GROUP blocks through
 * all the rock, and with chunks lined up in front of the camera they were
 * about 40% of what the GPU drew and threw away behind the ground's face.
 * A seam is only seen by a line of sight that got into the rock where a
 * group is dropped (a dropped group's blocks still hide the faces of the
 * blocks beside it, so its pit has open walls). So the vertex shader folds
 * away a seam whose group above, and every group round that, is well inside
 * the blocks held round a centre, while the camera is inside them too
 * (seamCut): every point of such a seam, and the camera, lie in the cube
 * round that centre with no dropped block in it, and the cube is convex, so
 * no line of sight between them crosses a dropped block. Nothing else
 * changes: the same picture, no meshing again, and taps and walking read
 * the blocks, never the mesh. With the camera further out (zoomed out a
 * long way) every seam is drawn, as before; so too while the blocks are not
 * at rest (seamsHeld: a chunk hidden for its light, a mesh on its way, a
 * chunk coming in) or the camera is in the rock, and in a render from
 * another camera (withEverySeam).
 */

import { ClampToEdgeWrapping, Color, CustomBlending, Data3DTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, RGBAFormat, ShaderMaterial, SrcAlphaFactor, UnsignedByteType, Vector2, Vector3, Vector4, ZeroFactor } from 'three'
import { BG } from '../lib/palette'
import { STENCIL_MARK } from '../scene/shardFaces'
import { ATLAS, CELL, PER_ROW, buildAtlas } from '../lib/terrain/tiles'
import { BRIGHT_MAX, BRIGHT_SKY, LIGHT_SIDE } from '../lib/terrain/light'
import { HELD_SIDE } from '../lib/terrain/heldLight'
import { SHADE } from '../lib/terrain/mesh'
import { DITHER_GLSL } from '../game/occlusion'
import { DISTANCE_FLOOR, FALL_SHARE, NEAR_SHARE } from '../scene/headlamp'
import { DROP_GROUP, GROUPS_PER_SIDE, SEAM_FACE } from '../lib/terrain/mesh'
import { KINDS } from '../lib/terrain/blocks'
import { GOLD_FUNCTIONS, goldUniforms } from '../scene/goldEnv'
import { BASE_RING, edgeFarOf, edgeNearOf, fieldEdge } from './fieldRing'
import { withEveryFace } from '../scene/chunkFaces'
import { fieldCraft, type CraftPair } from './craftMaterial'
import { STEPS, writeMossSteps } from '../lib/materials/mossSteps'
import { SHIP_GLOW_MOST, SHIP_GLOWS, shipGlowUniforms } from '../lib/ships/shipGlow'

/** Where the fog starts and is whole, in blocks from the eye, for Cyberspace TV's blocks; your own field takes the scene's fog (setReach). */
export const FOG_NEAR = 24
export const FOG_FAR = 60

/**
 * Where the blocks held round you began to drop out, and where the last were
 * gone, in blocks from you (your gibson, Chebyshev, as the chunks are held),
 * with the field's old ring of two chunks (terrain/fieldRing.ts BASE_RING):
 * the last 16 blocks before EDGE_FAR, the nearest those held blocks ever end.
 * The band now is the device's ring's (fieldEdge), these where it is still
 * two: in tests, and before the app sets the ring.
 */
export const EDGE_NEAR = edgeNearOf(BASE_RING)
export const EDGE_FAR = edgeFarOf(BASE_RING)
/** The most a block dims toward the fog's colour across the band before it drops: never so dark that it reads as a black shape. */
export const EDGE_DIM = 0.6

/** How much toward the fog's colour a block `blocks` from you (Chebyshev) has dimmed: EDGE_DIM times three's smoothstep across the band (fieldEdge). Mirrors the shader. */
export function edgeShare(blocks: number): number {
  const [near, far] = fieldEdge()
  const t = Math.min(1, Math.max(0, (blocks - near) / (far - near)))
  return EDGE_DIM * t * t * (3 - 2 * t)
}

/**
 * The drop hash: a drop group's place (its index in groups, in the field's
 * cs offsets, any integers) to a share 0 <= t < 1. Each coordinate is folded
 * into a small prime, then a sum of products, taken mod 251: every step is a
 * whole number under 2^24, so float32 on the GPU and doubles here give the
 * same answer, bit for bit. One table, written out twice (edgeHash, and the
 * shader's EDGE_HASH_GLSL), so the two cannot drift.
 */
export const EDGE_HASH = {
  /** The primes each coordinate is folded into: x, y, z. */
  fold: [61, 59, 53] as const,
  /** [coefficient, power of a, power of b, power of c] for each term. */
  terms: [[13, 2, 0, 0], [31, 1, 1, 0], [7, 0, 2, 0], [17, 0, 0, 2], [23, 1, 0, 1], [11, 0, 1, 1], [41, 1, 0, 0], [5, 0, 1, 0], [29, 0, 0, 1]] as const,
  modulus: 251,
}

const fold = (n: number, m: number): number => ((n % m) + m) % m

/**
 * A chunk's first group folded as the hash folds it (each coordinate mod its
 * prime), for the shader: it adds the group within the chunk (0 to 7) and
 * folds again, so the numbers it hashes stay small whatever the field's
 * offsets (float32 holds whole numbers exactly only to 2^24).
 */
export function chunkFold(off: readonly [number, number, number]): [number, number, number] {
  const per = 32 / DROP_GROUP
  return [fold(per * off[0], EDGE_HASH.fold[0]), fold(per * off[1], EDGE_HASH.fold[1]), fold(per * off[2], EDGE_HASH.fold[2])]
}

/** The drop hash of the group at (gx, gy, gz), 0 <= t < 1. Mirrors EDGE_HASH_GLSL. */
export function edgeHash(gx: number, gy: number, gz: number): number {
  const [fa, fb, fc] = EDGE_HASH.fold
  const v = [fold(gx, fa), fold(gy, fb), fold(gz, fc)]
  let sum = 0
  for (const [k, pa, pb, pc] of EDGE_HASH.terms) sum += k * v[0] ** pa * v[1] ** pb * v[2] ** pc
  return (sum % EDGE_HASH.modulus) / EDGE_HASH.modulus
}

/** The same hash in GLSL, from the same table. */
export const EDGE_HASH_GLSL = (() => {
  const f = (n: number): string => n.toFixed(1)
  const [fa, fb, fc] = EDGE_HASH.fold
  const pow = (name: string, p: number): string[] => Array.from({ length: p }, () => name)
  const terms = EDGE_HASH.terms.map(([k, pa, pb, pc]) => [f(k), ...pow('a', pa), ...pow('b', pb), ...pow('c', pc)].join(' * ')).join(' + ')
  // A whole number folded into 0 .. m - 1 with the floor taken half a step off any multiple: GLSL's mod, done by a
  // reciprocal multiply on many GPUs, can give m itself for an exact multiple of m.
  return `float edgeFold(float x, float m) { return x - m * floor((x + 0.5) / m); }
float edgeHash(vec3 g) {
  float a = edgeFold(g.x, ${f(fa)}), b = edgeFold(g.y, ${f(fb)}), c = edgeFold(g.z, ${f(fc)});
  return edgeFold(${terms}, ${f(EDGE_HASH.modulus)}) / ${f(EDGE_HASH.modulus)};
}
`
})()

/** A place as the band measures it: a gibson's centre in cs offsets, as doubles. */
export type Cell3 = readonly [number, number, number]

/** A drop group's centre's distance from `c` (Chebyshev, blocks). */
function groupDistance(g: Cell3, c: Cell3): number {
  let d = 0
  for (let i = 0; i < 3; i++) d = Math.max(d, Math.abs((g[i] + 0.5) * DROP_GROUP - c[i]))
  return d
}

/**
 * Whether the drop group at `g` (its index in groups, cs offsets) is dropped:
 * its centre further from `you` (your gibson's centre, cs offsets), and from
 * `look` (the look centre's, terrain/lookCentre.ts) when there is one, than
 * its own distance in the band (fieldEdge), the band's start plus its hash's
 * share of the band. Mirrors the vertex shader.
 */
export function groupDropped(g: Cell3, you: Cell3, look: Cell3 | null = null): boolean {
  const d = look ? Math.min(groupDistance(g, you), groupDistance(g, look)) : groupDistance(g, you)
  const [near, far] = fieldEdge()
  return d > near + (far - near) * edgeHash(g[0], g[1], g[2])
}

/** Whether the block in `cell` (cs offsets) is dropped, so not drawn and never in a tap's way: its group's verdict. */
export function blockDropped(cell: Cell3, you: Cell3, look: Cell3 | null = null): boolean {
  return groupDropped([Math.floor(cell[0] / DROP_GROUP), Math.floor(cell[1] / DROP_GROUP), Math.floor(cell[2] / DROP_GROUP)], you, look)
}

/** A seam facing up, as its face float says (lib/terrain/mesh.ts SEAM_FACE): the only seams the mesh draws by default. */
export const UP_SEAM = 3 + SEAM_FACE
/** How much nearer than a dropped block's reach the camera must be for seamCut, in blocks: slack for a frame's move. */
export const SEAM_EYE_SLACK = 1

/**
 * How far from you, and from the look centre, a seam's group above may be
 * (its centre, Chebyshev, blocks) for the seam to be folded away, or -1 for
 * none (the shader's seamCut). A dropped group's centre is past EDGE_NEAR,
 * so its blocks are more than EDGE_NEAR - DROP_GROUP / 2 from both centres;
 * in the cube nearer than that round a centre there is none. A seam whose
 * group above is within EDGE_NEAR - DROP_GROUP lies wholly in that cube.
 * When the camera (`eye`, cs offsets) is in it too, every line of sight
 * from the camera to the seam stays in it, so the seam is reached only
 * through drawn faces of kept blocks: under the block over it, never seen.
 * With the camera outside (or within SEAM_EYE_SLACK of it), none is
 * folded away round that centre.
 *
 * Only at rest (seamsHeld): the proof takes every block's faces as the
 * mesh draws them now and every drop as the band makes it, so while that is
 * not so the caller gives no camera (null) and every seam is drawn.
 */
export function seamCut(eye: Cell3 | null, you: Cell3, look: Cell3 | null = null, edgeNear = EDGE_NEAR, out: [number, number] = [0, 0]): [number, number] {
  // A block less for the camera: the scene may move it after the blocks are told where it is, a frame behind.
  const clear = edgeNear - DROP_GROUP / 2 - SEAM_EYE_SLACK
  const reach = edgeNear - DROP_GROUP
  const l = look ?? you
  out[0] = eye !== null && Math.max(Math.abs(eye[0] - you[0]), Math.abs(eye[1] - you[1]), Math.abs(eye[2] - you[2])) <= clear ? reach : -1
  out[1] = eye !== null && Math.max(Math.abs(eye[0] - l[0]), Math.abs(eye[1] - l[1]), Math.abs(eye[2] - l[2])) <= clear ? reach : -1
  return out
}

/** What TerrainLayer.tsx knows each frame that seamCut's proof does not see. */
export interface SeamWatch {
  /** Chunks with blocks not drawn yet: hidden until their light comes (their blocks already hide the faces beside them). */
  hidden: number
  /** Meshes on their way, or chunks waiting to be meshed: a chunk's mesh lags its blocks and its neighbours' (a first survey, mining at a chunk's edge). */
  meshing: number
  /** Chunks coming in (#1209's appear): their groups drop anywhere in them, and the bound moves with you while they do. */
  appearing: number
  /** The camera in a solid cell: it sees from inside the rock, past any face. */
  eyeInRock: boolean
}

/**
 * Whether every seam is drawn this frame: something the proof of seamCut
 * does not see is going on (SeamWatch). Each lasts a moment (a light, a
 * mesh, APPEAR_MS) or is a view already from inside the rock; the fold comes
 * back once it is over.
 */
export function seamsHeld(w: SeamWatch): boolean {
  return w.hidden > 0 || w.meshing > 0 || w.appearing > 0 || w.eyeInRock
}

/** Every material's seamCut, so a render from another camera can draw every seam (withEverySeam). */
const cuts = new Set<Vector2>()
/** seamCut's values held while withEverySeam runs, restored after. */
const held: number[] = []

/**
 * Runs `draw` with every seam, and every way of facing (scene/chunkFaces.ts), drawn: for a render from a camera other than
 * the one seamCut was worked out for (scene/PortalMirrors.tsx's windows).
 * Restores every material's cut after, whatever happens.
 */
export function withEverySeam<T>(draw: () => T): T {
  held.length = 0
  for (const v of cuts) { held.push(v.x, v.y); v.set(-1, -1) }
  try {
    return withEveryFace(draw)
  } finally {
    let i = 0
    for (const v of cuts) { v.set(held[i], held[i + 1]); i += 2 }
  }
}

/**
 * Whether the seam facing up on top of the group at `g` (cs offsets, in
 * groups; the floor it leaves under the group above) is drawn, its own group
 * kept: unless the group above is within seamCut of you or the look centre,
 * and its chunk is all in (`appear`, 1 at rest). Mirrors the vertex shader.
 */
export function seamDrawn(g: Cell3, cut: readonly [number, number], you: Cell3, look: Cell3 | null = null, appear = 1): boolean {
  if (appear < 1) return true
  const up: Cell3 = [g[0], g[1] + 1, g[2]]
  return groupDistance(up, you) > cut[0] && groupDistance(up, look ?? you) > cut[1]
}

/** How near a chunk at `off` comes to `at` (Chebyshev, blocks; 0 inside it). */
export function chunkNear(off: Cell3, at: Cell3): number {
  let near = 0
  for (let i = 0; i < 3; i++) {
    const lo = 32 * off[i] - at[i]
    const hi = lo + 32
    near = Math.max(near, lo > 0 ? lo : hi < 0 ? -hi : 0)
  }
  return near
}

/**
 * Whether a chunk is drawn at all: some of it nearer you, or the look centre
 * when there is one, than the band's end (fieldEdge; Chebyshev, as the
 * chunks are held, store/useTerrain.ts), `at` and `look` gibsons' centres in
 * cs offsets. A chunk wholly past it from both has every group dropped.
 */
export function chunkDrawn(off: Cell3, at: Cell3, look: Cell3 | null = null): boolean {
  const far = fieldEdge()[1]
  return chunkNear(off, at) < far || (look !== null && chunkNear(off, look) < far)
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
/**
 * The light on a seam face (lib/terrain/mesh.ts Seams), the floor a dropped
 * group leaves: the cell in front of it is solid until the group drops, so its
 * own light would read near black. A pit in shade instead, about half of
 * full open light, with no corner darkening.
 */
export const SEAM_LIGHT = 0.5

/**
 * The Genesis shard's tile: its own design, a white glowing crystal (lib/terrain/tiles.ts case 197), whose gold strips
 * (the two diagonals and the bar down the middle) are the hyperspace blocks' polished gold (scene/goldEnv.ts
 * GOLD_FUNCTIONS), reflecting this world's sky and its black sun, and never bloom; the white facets glow as before.
 * Owner, 2026-12-16: "can you make the gold on the genesis block have the same gold look as the hyperspace blocks?",
 * then, of a first try that drew the whole block as a cube: "I liked the previous design, but I just wanted the gold
 * parts of the previous design to reflect like the hyperspace block. so, a white glowing block with reflective strips
 * of gold; the black sun should be seen in the reflection on the strips on the Z+ side ... not to look exactly like a
 * hyperspace block". The strips are found by the tile's own rule (GOLD_STRIP_GLSL), pixel for pixel.
 */
export const GOLD_TILE = KINDS.find((k) => k.id === 197)!.index
/** The Genesis shard's block id in a chunk (lib/terrain/blocks.ts DECK_TO_KIND): one carried is drawn as placed (HeldGenesis.tsx). */
export const GOLD_BLOCK_ID = 197
/** How dark the gold gets with no light round it (Block shading): dimmed, never black, as a cube in the dark still shows. */
export const GOLD_DARK_FLOOR = 0.45
/**
 * Whether a pixel of the tile (0 to 15 each way, as lib/terrain/tiles.ts draws it) is one of the Genesis shard's gold
 * strips: the tile's own test, `x === y || x + y === 15 || x === 7 || x === 8` (goldStrip); and whether a pixel is
 * next to one, side by side or above and below (goldStripBeside).
 *
 * A white facet pixel next to a strip is drawn glowing as ever but feeds no bloom. The world bloom is strong
 * (scene/worldBloom.tsx), and its halo from the glowing facets lay over the strips, which are one tile pixel wide on
 * the diagonals: they read as grey smudges, and the sun in them was lost. Held back a pixel, the halo stops at the
 * strips' edge, so the gold and the sun in it read crisp while the block still glows white.
 */
export const GOLD_STRIP_GLSL = /* glsl */ `
bool goldStrip(vec2 fc) {
  vec2 p = min(floor(fc * 16.0), vec2(15.0));
  return p.x == p.y || p.x + p.y == 15.0 || p.x == 7.0 || p.x == 8.0;
}
bool goldStripBeside(vec2 fc) {
  vec2 k = vec2(${(1 / 16).toFixed(4)}, 0.0);
  return goldStrip(fc + k) || goldStrip(fc - k) || goldStrip(fc + k.yx) || goldStrip(fc - k.yx);
}
`

const vertex = /* glsl */ `
attribute float tile;
attribute float face;
varying vec3 vLocal;
varying float vTile;
varying float vShade;
varying float vDist;
varying vec3 vNormal;
varying float vSeam;
#ifdef TV_CUTAWAY
varying vec3 vCutWorld;
#endif
/**
 * The chunk's lowest corner less you (your gibson's centre), in blocks:
 * worked out on the page in doubles (setReach, forChunk), so the numbers the
 * GPU sees stay small however far the field's origin is (it starts again
 * only past 2^30 blocks, where float32 keeps no whole blocks at all).
 */
uniform vec3 chunkRel;
/** The chunk's lowest corner less the look centre (terrain/lookCentre.ts), likewise; chunkRel when there is none. */
uniform vec3 lookRel;
/** The chunk's first group folded for the hash (chunkFold). */
uniform vec3 chunkFold;
/** How far a seam's group above may be from you (x) and the look centre (y) for the seam to be folded away, or -1 (seamCut). */
uniform vec2 seamCut;
/** Where the band of drops begins and ends, in blocks from you. */
uniform float edgeNear;
uniform float edgeFar;
/** How much of a chunk drawn for the first time is in yet, 0 to 1 (1 at rest): a group whose hash is at or over it is dropped. */
uniform float appear;
/** The point less you, and less the look centre, in blocks, for the dimming across the band. */
varying vec3 vRel;
varying vec3 vLookRel;
/** Where the pixel is in render space and its face's normal there, for the Genesis shard's gold (GOLD_TILE). */
varying vec3 vGoldPos;
varying vec3 vGoldNormal;
${EDGE_HASH_GLSL}
void main() {
  // The tile, and the drop group riding on it (lib/terrain/mesh.ts): 256 per group.
  float packed = floor(tile + 0.5);
  float gi = floor(packed / 256.0);
  vec3 inChunk = vec3(mod(gi, ${GROUPS_PER_SIDE.toFixed(1)}), mod(floor(gi / ${GROUPS_PER_SIDE.toFixed(1)}), ${GROUPS_PER_SIDE.toFixed(1)}), floor(gi / ${(GROUPS_PER_SIDE * GROUPS_PER_SIDE).toFixed(1)}));
  vec3 gd = abs(chunkRel + (inChunk + 0.5) * ${DROP_GROUP.toFixed(1)});
  vec3 gl = abs(lookRel + (inChunk + 0.5) * ${DROP_GROUP.toFixed(1)});
  // Hashed on the folded place (chunkFold): the same share as the group's own place, in small numbers.
  vec3 g = chunkFold + inChunk;
  // The nearer of you and the look centre (groupDropped).
  if (min(max(gd.x, max(gd.y, gd.z)), max(gl.x, max(gl.y, gl.z))) > edgeNear + (edgeFar - edgeNear) * edgeHash(g) || edgeHash(g) >= appear) {
    // Dropped (terrain/terrainMaterial.ts groupDropped): all four corners of the rectangle off past the clip box, so nothing of it is drawn.
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
#ifndef TV_CUTAWAY
  // A seam facing up under a group well inside the blocks held round you or the look centre, the camera inside them too
  // (seamCut): under solid rock, never seen. Off past the clip box as a dropped group is. TV's cutaway shows them, and a
  // chunk coming in (appear under 1) keeps them: its groups drop wherever they are.
  if (appear >= 1.0 && abs(face - ${UP_SEAM.toFixed(1)}) < 0.5) {
    vec3 su = (inChunk + vec3(0.5, 1.5, 0.5)) * ${DROP_GROUP.toFixed(1)};
    vec3 sd = abs(chunkRel + su);
    vec3 sl = abs(lookRel + su);
    if (max(sd.x, max(sd.y, sd.z)) <= seamCut.x || max(sl.x, max(sl.y, sl.z)) <= seamCut.y) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
  }
#endif
  vLocal = position;
  vRel = chunkRel + position;
  vLookRel = lookRel + position;
#ifdef TV_CUTAWAY
  vCutWorld = (modelMatrix * vec4(position, 1.0)).xyz;
#endif
  vTile = packed - 256.0 * gi;
  // Which way the face looks: -x, +x, -y, +y, -z, +z (lib/terrain/mesh.ts), its light by that, and its normal.
  // A seam face (lib/terrain/mesh.ts SEAM_FACE) looks the same way, plus 6.
  vSeam = step(${(SEAM_FACE - 0.5).toFixed(1)}, face);
  int f = int(face - ${SEAM_FACE.toFixed(1)} * vSeam + 0.5);
  float shades[6] = float[6](${SHADE.map((v) => v.toFixed(3)).join(', ')});
  vShade = shades[f];
  vec3 normals[6] = vec3[6](vec3(-1.0, 0.0, 0.0), vec3(1.0, 0.0, 0.0), vec3(0.0, -1.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, -1.0), vec3(0.0, 0.0, 1.0));
  vNormal = normals[f];
  vGoldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  vGoldNormal = mat3(modelMatrix) * vNormal;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // Straight-line distance from the eye, as the scene's fog and the headlamp take it (scene/radialFog.ts).
  vDist = length(mv.xyz);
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
uniform vec3 heldRel;
uniform vec3 chunkRel;
uniform vec3 bg;
uniform float fogNear;
uniform float fogFar;
/** Render units per gibson: 1 at a gibson's zoom, smaller as you zoom out. */
uniform float unit;
/** The shards' headlamp reach (scene/headlamp.ts), render units: the distance fall is theirs. 0 keeps the lamp blocks had (Cyberspace TV); below 0, off. */
uniform float lampReach;
/** The lights of the ship you fly (or one left on its pad) glowing onto the blocks (lib/ships/shipGlow.ts): place and reach (render units), colour, how many. */
uniform vec4 shipGlowPos[${SHIP_GLOWS}];
uniform vec4 shipGlowCol[${SHIP_GLOWS}];
uniform int shipGlowN;
/** The band of drops, as in the vertex shader; TV's is too far to reach. */
uniform float edgeNear;
uniform float edgeFar;
/** How much the blocks dim toward the fog across the band (FieldReach edgeDim). */
uniform float edgeDim;
varying vec3 vRel;
varying vec3 vLookRel;
/** GLOW in Settings: 1 lets the glowing texels feed the world bloom. */
uniform float glow;
/** 1 for the see-through pass: drawn part clear, never blooming. */
uniform float seeThrough;
varying vec3 vLocal;
varying float vTile;
varying float vShade;
varying float vDist;
varying vec3 vNormal;
varying float vSeam;
varying vec3 vGoldPos;
varying vec3 vGoldNormal;
${GOLD_FUNCTIONS}
${GOLD_STRIP_GLSL}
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
${DITHER_GLSL}
#endif
void main() {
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
    vec4 l = vec4(1.0);
    // A seam face (a dropped group's floor) has a solid cell in front of it: a fixed light of its own (SEAM_LIGHT), no corners.
    if (vSeam > 0.5) shine = vec3(${SEAM_LIGHT.toFixed(2)});
    else {
      // Half a block out from the face, in the open cell in front of it: the texture filters between the four cells round the point.
      vec3 p = (vLocal + 0.5 * vNormal + 1.0) / ${LIGHT_SIDE.toFixed(1)};
      l = texture(light, vec3(p.x, p.z, p.y));
      // The open cells' brightness alone: the filtered colour over the filtered share of open cells (solid cells hold 0), so no light leaks through a wall; stored as a square root.
      vec3 lv = l.rgb / max(l.a, 1.0 / 255.0);
      shine = lv * lv * ${BRIGHT_MAX.toFixed(2)};
    }
    if (heldOn > 0.5) {
      // The same point in the cube round the eye. Its solid cells hold 0 and its alpha is its own share of open cells, so over that it is the open
      // cells' light alone. Its own share, never the chunk's: the chunk's light is worked out later than an edit, and a face just mined
      // would read a fresh held light over an old share of nothing and flash white. Never past 1 either way.
      // Both corners less you (chunkRel, heldRel), so the sum stays small: the same point as the chunk's corner less the cube's.
      vec3 q = (chunkRel + vLocal + 0.5 * vNormal - heldRel) / ${HELD_SIDE.toFixed(1)};
      vec4 h = texture(held, vec3(q.x, q.z, q.y));
      vec3 hv = min(h.rgb / max(h.a, 1.0 / 255.0), vec3(1.0));
      shine = max(shine, hv * hv * ${BRIGHT_MAX.toFixed(2)});
    }
    float near = clamp(1.0 - gib / eyeReach, 0.0, 1.0);
    shine = max(shine, vec3(max(${LIGHT_FLOOR.toFixed(3)}, eyeLight * near * near)));
    shine *= mix(${AO_DARK.toFixed(3)}, 1.0, l.a);
  }
  vec3 col = tex.rgb * vShade * lamp * shine * (1.0 - em) + tex.rgb * em * 1.15;
  // A ship's lights on the blocks round it (lib/ships/shipGlow.ts): each fades to nothing at its reach, brighter on a
  // face turned toward it, a little on one turned away (no shadows). Past the lamp and the block light, so they light the dark.
  if (shipGlowN > 0) {
    vec3 sgN = normalize(vGoldNormal);
    vec3 sg = vec3(0.0);
    for (int i = 0; i < ${SHIP_GLOWS}; i++) {
      if (i >= shipGlowN) break;
      vec3 d = shipGlowPos[i].xyz - vGoldPos;
      float r = max(shipGlowPos[i].w, 1e-4);
      float q = clamp(1.0 - dot(d, d) / (r * r), 0.0, 1.0);
      float facing = clamp(dot(sgN, d) * inversesqrt(max(dot(d, d), 1e-8)) * 0.8 + 0.2, 0.0, 1.0);
      sg += shipGlowCol[i].rgb * (q * q * facing);
    }
    sg *= ${SHIP_GLOW_MOST.toFixed(3)} / max(${SHIP_GLOW_MOST.toFixed(3)}, max(sg.r, max(sg.g, sg.b)));
    col += tex.rgb * (1.0 - em) * sg;
  }
  // The Genesis shard's gold strips: the hyperspace blocks' polished gold, reflecting this world's sky (GOLD_TILE); its
  // white facets stay as drawn, glowing. The light round a strip dims it, never to black; a strip never blooms (lit).
  // t is the atlas's tile: three a kind (lib/terrain/tiles.ts buildAtlas: index * 3 + face).
  vec2 fc = fract(c);
  // The gold's eye ray and normal, and its glints' footprint (goldAt's w), here before any branch: fwidth inside the
  // gilded branch would be undefined (derivatives need every pixel of the quad on the same path).
  vec3 gI = normalize(vGoldPos - cameraPosition);
  vec3 gN = normalize(vGoldNormal);
  float gW = max(length(fwidth(normalize(goldSkyFrame * reflect(gI, gN)))), 1e-5);
  bool genesis = abs(floor(t / 3.0) - ${GOLD_TILE.toFixed(1)}) < 0.5;
  bool gilded = genesis && goldStrip(fc);
  // A white facet pixel beside a strip (goldStripBeside): drawn glowing as ever, but feeds no bloom (lit).
  bool moat = genesis && !gilded && goldStripBeside(fc);
  if (gilded) {
    float edge = min(min(fc.x, 1.0 - fc.x), min(fc.y, 1.0 - fc.y));
    vec3 gold = goldAt(gI, gN, edge, gW);
    float around = shading > 0.5 ? clamp(max(shine.r, max(shine.g, shine.b)), 0.0, 1.0) : 1.0;
    col = gold * mix(${GOLD_DARK_FLOOR.toFixed(2)}, 1.0, around);
  }
  // Dimmed toward the fog across the band before the block drops (edgeShare): Chebyshev from the nearer of you and the look centre, as the chunks are held.
  vec3 edgeD = abs(vRel);
  vec3 edgeL = abs(vLookRel);
  float fog = max(smoothstep(fogNear, fogFar, gib), edgeDim * smoothstep(edgeNear, edgeFar, min(max(edgeD.x, max(edgeD.y, edgeD.z)), max(edgeL.x, max(edgeL.y, edgeL.z)))));
  col = mix(col, bg, fog);
  // Rock writes the world's untagged colour (alpha 0): the world bloom passes it by, as it passes a shard's face.
  // A glowing texel writes alpha 1 while GLOW is on, and blooms.
  float lit = (gilded || moat) ? 0.0 : step(0.35, em) * glow * (1.0 - fog);
  gl_FragColor = seeThrough > 0.5 ? vec4(col, 0.55) : vec4(col, lit);
}
`

/** A CSS hex as raw 0..1 channels: the shader writes them as they are, with no colour-space step, as the tiles are. */
export function rawColor(hex: string): Color {
  const n = parseInt(hex.slice(1), 16)
  return new Color(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/** How far your own field's blocks are seen, each frame (TerrainLayer.tsx). */
export interface FieldReach {
  /** The scene's fog, where it begins and where it is black, in blocks straight out from the eye. */
  fogNear: number
  fogFar: number
  /** The scene fog's colour, what the shards fog into (black): the blocks fade into it, never into a grey of their own. */
  fogColor: Color
  /** The shards' headlamp reach in render units, or null with the headlamp off. */
  lampReach: number | null
  /** How much the blocks dim toward the fog across the band before they drop: EDGE_DIM when absent; less while their far copies stand past it (terrain/farTerrain.ts FAR_EDGE_DIM). */
  edgeDim?: number
  /** You, your gibson's centre in cs offsets from the field's origin, as doubles: the blocks drop out from EDGE_NEAR to EDGE_FAR blocks from here. Only differences from it reach the GPU. */
  youCell: readonly [number, number, number]
  /** The look centre's gibson's centre likewise (terrain/lookCentre.ts), or null (none): the blocks drop out by the nearer of the two. */
  lookCell?: readonly [number, number, number] | null
  /** The camera, in cs offsets from the field's origin, or null: seams inside the rock are folded away only while it is near enough (seamCut). */
  eyeAt?: readonly [number, number, number] | null
  /** Every seam drawn this frame (seamsHeld): seamCut is not told the camera. */
  seamsHeld?: boolean
}

/** What a chunk is drawn with: its rock's two materials, and its crafted pieces' two (terrain/craftMaterial.ts), made when first asked for. */
export interface ChunkMaterials { material: ShaderMaterial; clearMaterial: ShaderMaterial; craft: () => CraftPair; dispose: () => void }

export interface TerrainMaterial {
  material: ShaderMaterial
  /** The see-through pass: blended over what is behind, keeping its bloom tag (alpha) as it was, so water never blooms. */
  clearMaterial: ShaderMaterial
  /** The zoom (render units per gibson), GLOW, Block shading and Headlamp, each frame. */
  setView: (unit: number, glow: boolean, shading?: boolean, headlamp?: boolean) => void
  /** Your own field's fog, lamp and edge (FieldReach), each frame; without it (Cyberspace TV) the blocks keep FOG_NEAR, FOG_FAR, their old lamp and no edge. */
  setReach: (r: FieldReach) => void
  /**
   * A chunk's two materials (solid and see-through) reading its own light (null: full light, as before it is worked out
   * or with Block shading off), the chunk at `off` (chunk offsets), and how much of it is in (`appear`, the chunk's own,
   * shared by every pair it is given: all of it when absent); dispose them with the chunk. The texture is the caller's.
   */
  forChunk: (light: Data3DTexture | null, off?: readonly [number, number, number], appear?: { value: number }) => ChunkMaterials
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
  /** 1 while TV's chase runs, which writes uCutEye and uCutTarget every frame: Mossweave's vines keep out of its line of sight (tvCutGlsl.ts). 0 otherwise. */
  uCutLine: { value: number }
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
      // Every seam drawn until setReach says where the camera is (TV never does).
      seamCut: { value: new Vector2(-1, -1) },
      // No edge until setReach gives one (TV never does).
      edgeNear: { value: 1e9 },
      edgeFar: { value: 2e9 },
      // How much the blocks dim across the band (EDGE_DIM; less while far copies stand past it: FieldReach edgeDim).
      edgeDim: { value: EDGE_DIM },
      // Every chunk in, unless its own (forChunk) says otherwise.
      appear: { value: 1 },
      // The Genesis shard's gold: the hyperspace blocks' shared sky (scene/goldEnv.ts).
      ...goldUniforms(),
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
  // Your own field's blocks share the ship's glow (lib/ships/shipGlow.ts); Cyberspace TV's have their own, always off.
  Object.assign(material.uniforms, opts.cutaway ? { shipGlowPos: { value: shipGlowUniforms.shipGlowPos.value.map((v) => v.clone()) }, shipGlowCol: { value: shipGlowUniforms.shipGlowCol.value.map((v) => v.clone()) }, shipGlowN: { value: 0 } } : shipGlowUniforms)
  const none = noLight()
  let heldTex: Data3DTexture | null = null
  material.uniforms.held = { value: none }
  material.uniforms.heldOn = { value: 0 }
  material.uniforms.heldRel = { value: new Vector3() }
  // Mossweave's lit footfalls and where you stand on it (lib/materials/mossSteps.ts): read by the crafted pieces' shader alone.
  const mossSteps = Array.from({ length: STEPS }, () => new Vector4(0, 0, 0, 1e3)), mossStand = new Vector4()
  material.uniforms.uSteps = { value: mossSteps }
  material.uniforms.uStand = { value: mossStand }
  material.uniforms.chunkRel = { value: new Vector3(NO_CHUNK, NO_CHUNK, NO_CHUNK) }
  material.uniforms.lookRel = { value: new Vector3(NO_CHUNK, NO_CHUNK, NO_CHUNK) }
  material.uniforms.chunkFold = { value: new Vector3() }
  /** You (your gibson's centre), the look centre's (you when there is none) and the held cube's corner, in cs offsets, as doubles: the shader is given only differences of them. */
  const you: [number, number, number] = [0, 0, 0]
  const look: [number, number, number] = [0, 0, 0]
  const heldCorner: [number, number, number] = [0, 0, 0]
  /** seamCut's answer, filled in place each frame. */
  const cut: [number, number] = [-1, -1]
  cuts.add(material.uniforms.seamCut.value as Vector2)
  /** Every chunk's corner (cs offsets), its chunkRel and its lookRel, kept while its materials live, to move when you or the look centre do. */
  const chunks = new Set<{ at: readonly [number, number, number]; rel: { value: Vector3 }; lookRel: { value: Vector3 } }>()
  const relOf = (at: readonly [number, number, number], out: Vector3, from: readonly [number, number, number] = you): Vector3 => out.set(at[0] - from[0], at[1] - from[1], at[2] - from[2])
  const placeHeld = (): void => { (material.uniforms.heldRel.value as Vector3).set(heldCorner[0] - you[0], heldCorner[1] - you[1], heldCorner[2] - you[2]) }
  // A clone shares the program; its uniforms are put back to the shared ones (a clone copies the atlas texture, which would upload again).
  const see = (m: ShaderMaterial, light: Data3DTexture, rel: { value: Vector3 } = material.uniforms.chunkRel, folded: { value: Vector3 } = material.uniforms.chunkFold, lookRel: { value: Vector3 } = material.uniforms.lookRel, appear: { value: number } = material.uniforms.appear): ShaderMaterial => {
    const c = m.clone()
    c.uniforms = { ...material.uniforms, seeThrough: { value: 1 }, light: { value: light }, chunkRel: rel, chunkFold: folded, lookRel, appear }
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
  /** The crafted pieces' materials for this field, made with the first chunk that holds one. */
  let craftField: ReturnType<typeof fieldCraft> | null = null
  return {
    material,
    clearMaterial,
    setView: (unit, glow, shading = true, headlamp = true) => {
      const u = material.uniforms
      u.unit.value = unit; u.glow.value = glow ? 1 : 0; u.shading.value = shading ? 1 : 0
      const eye = headlamp ? EYE_LAMP : EYE_GLIMMER
      u.eyeLight.value = eye.light; u.eyeReach.value = eye.reach
    },
    setReach: (r) => {
      const u = material.uniforms
      u.fogNear.value = r.fogNear; u.fogFar.value = r.fogFar
      ;(u.bg.value as Color).copy(r.fogColor)
      u.lampReach.value = r.lampReach === null ? -1 : Math.max(1e-3, r.lampReach)
      const [edgeNear, edgeFar] = fieldEdge()
      u.edgeNear.value = edgeNear; u.edgeFar.value = edgeFar
      u.edgeDim.value = r.edgeDim ?? EDGE_DIM
      const youMoved = r.youCell[0] !== you[0] || r.youCell[1] !== you[1] || r.youCell[2] !== you[2]
      if (youMoved) { you[0] = r.youCell[0]; you[1] = r.youCell[1]; you[2] = r.youCell[2] }
      const l = r.lookCell ?? you
      const lookMoved = l[0] !== look[0] || l[1] !== look[1] || l[2] !== look[2]
      if (lookMoved) { look[0] = l[0]; look[1] = l[1]; look[2] = l[2] }
      if (youMoved || lookMoved) {
        for (const c of chunks) { if (youMoved) relOf(c.at, c.rel.value); relOf(c.at, c.lookRel.value, look) }
        if (youMoved) placeHeld()
      }
      writeMossSteps(mossSteps, mossStand, you, performance.now() / 1000)
      seamCut(r.seamsHeld ? null : r.eyeAt ?? null, you, look, u.edgeNear.value as number, cut)
      ;(u.seamCut.value as Vector2).set(cut[0], cut[1])
    },
    forChunk: (lit, off, appear = material.uniforms.appear as { value: number }) => {
      const rel = { value: new Vector3(NO_CHUNK, NO_CHUNK, NO_CHUNK) }
      const lookRel = { value: new Vector3(NO_CHUNK, NO_CHUNK, NO_CHUNK) }
      const entry = off ? { at: [32 * off[0], 32 * off[1], 32 * off[2]] as const, rel, lookRel } : null
      if (entry) { relOf(entry.at, rel.value); relOf(entry.at, lookRel.value, look); chunks.add(entry) }
      const folded = { value: new Vector3(...(off ? chunkFold(off) : [0, 0, 0])) }
      const light = lit ?? full
      const solid = material.clone()
      solid.uniforms = { ...material.uniforms, light: { value: light }, chunkRel: rel, chunkFold: folded, lookRel, appear }
      const clear = see(material, light, rel, folded, lookRel, appear)
      if (entry) {
        // Let go with the chunk's materials (either of the two).
        const forget = (): void => { chunks.delete(entry) }
        solid.addEventListener('dispose', forget); clear.addEventListener('dispose', forget)
      }
      let crafts: CraftPair | null = null
      return {
        material: solid, clearMaterial: clear,
        craft: () => {
          craftField ??= fieldCraft(material.uniforms, EDGE_HASH_GLSL, !!opts.cutaway)
          return (crafts ??= craftField.forChunk({ light: { value: light }, chunkRel: rel, chunkFold: folded, lookRel, appear }))
        },
        dispose: () => { solid.dispose(); clear.dispose(); crafts?.solid.dispose(); crafts?.glass.dispose() },
      }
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
      if (corner) { heldCorner[0] = corner[0]; heldCorner[1] = corner[1]; heldCorner[2] = corner[2]; placeHeld() }
      u.heldOn.value = 1
    },
    dispose: () => { cuts.delete(material.uniforms.seamCut.value as Vector2); material.dispose(); clearMaterial.dispose(); craftField?.dispose(); atlas.dispose(); full.dispose(); none.dispose(); heldTex?.dispose() },
  }
}
