/**
 * fieldRing.ts - how many chunks round you your field draws in full, by
 * device (owner, 2026-12-09: "id like to make chunks visible at a greater
 * distance. they disappear too soon").
 *
 * Before, the field held and drew the chunks within two of yours (a 5 by 5 by
 * 5, store/terrainShare.ts READ_RING), the ring whose others' layers are read
 * from the relay, and the blocks dropped out from 48 to 64 blocks off
 * (terrain/terrainMaterial.ts): two chunks is the nearest that ring ever ends.
 * WALK's fog is clear to 80 blocks and black at 300 (scene/fog.ts), so the
 * blocks went a long way before the shards past them did.
 *
 * What held it there was that one fixed radius, not the drawing: a chunk is
 * one mesh (two with water), frustum culled, and the field holds only the
 * chunks with blocks (surveyed by you, or others' layers), a few dozen even at
 * block 101 (scripts/chunk-distance-probe.mjs measures it). So the ring is
 * now wider where the device can afford it: MOUSE_RING with a mouse, while a
 * touch screen (a phone or a tablet, scene/renderBudget.ts touchScreen) keeps
 * TOUCH_RING, the old two, and has the far boxes alone. The relay ring does
 * not grow: the chunks past READ_RING load from
 * the device alone (your own blocks, the generator's ground, and others'
 * layers this page holds or the device kept, store/terrainShare.ts
 * drawCached), as the chunks round the look centre always have
 * (terrain/lookCentre.ts). Nothing more is asked of the relay, per frame or
 * per move.
 *
 * The band where the blocks drop out moves out with it: EDGE_BAND blocks
 * wide, ending at the nearest the ring ever ends (32 blocks a chunk).
 * Past it, a chunk with blocks keeps a dark grey box (scene/ChunkFarCubes.tsx)
 * that fades in across the same band.
 *
 * Module state, set once by the app at start (boot.tsx). Until
 * then, and in tests, the ring is BASE_RING, so every distance is what it
 * always was.
 */

/** The ring before 2026-12-09, and the relay's (store/terrainShare.ts READ_RING): two chunks round yours. */
export const BASE_RING = 2
/**
 * On a touch screen: two chunks round yours, as before, the band 48 to 64
 * blocks off. A phone gets the far boxes (one draw) and no more blocks: at
 * block 101 a ring of three drew 73% more triangles on a 390 by 844 view and
 * 6 more draws (scripts/chunk-distance-probe.mjs), and the owner's Android
 * already runs at 9 to 30 frames a second (scene/renderBudget.ts). 3 is the
 * step to try once phones have the headroom.
 */
export const TOUCH_RING = 2
/** With a mouse: three, the band 80 to 96 blocks off (owner, 2026-12-09: three, not four). */
export const MOUSE_RING = 3
/** How wide the band is where the blocks drop out, in blocks. */
export const EDGE_BAND = 16
/** Blocks a chunk. */
const CHUNK = 32

let ring = BASE_RING
/** The band for the ring now, kept so a call allocates nothing (blockDropped asks it for every cell a ray walks). */
let edge: readonly [number, number] = [CHUNK * BASE_RING - EDGE_BAND, CHUNK * BASE_RING]

/** The chunks round yours the field holds and draws in full, on each axis (Chebyshev). */
export function fieldRing(): number {
  return ring
}

/** Set the ring (boot.tsx at start; tests). Whole chunks, at least BASE_RING. */
export function setFieldRing(r: number): void {
  ring = Math.max(BASE_RING, Math.floor(r))
  edge = [edgeNearOf(ring), edgeFarOf(ring)]
}

/**
 * Whether a chunk drawn for the first time at `off` (chunk offsets) dissolves
 * in (terrain/terrainMaterial.ts `appear`) with you at `at` (cs offsets): only
 * past BASE_RING, the old ring, where it can arrive late. Within it a chunk is
 * drawn at once, as before: the one you stand in, and a block you place into an
 * empty chunk beside you shows the moment it lands.
 */
export function comesIn(off: readonly number[], at: readonly number[]): boolean {
  const d = Math.max(Math.abs(off[0] - Math.floor(at[0] / CHUNK)), Math.abs(off[1] - Math.floor(at[1] / CHUNK)), Math.abs(off[2] - Math.floor(at[2] / CHUNK)))
  return d > BASE_RING
}

/** The ring for a device: TOUCH_RING on a touch screen, else MOUSE_RING. */
export function ringFor(touch: boolean): number {
  return touch ? TOUCH_RING : MOUSE_RING
}

/** Where the last blocks are gone for a ring, in blocks from you (Chebyshev): the nearest the ring ever ends. */
export function edgeFarOf(r: number): number {
  return CHUNK * r
}

/** Where the blocks begin to drop out for a ring: EDGE_BAND before edgeFarOf. */
export function edgeNearOf(r: number): number {
  return CHUNK * r - EDGE_BAND
}

/** The band for the ring now: [near, far], blocks from you. */
export function fieldEdge(): readonly [number, number] {
  return aheadEdge ?? edge
}

/** The band while the field leans ahead (terrain/ahead.ts): past every chunk drawn in full, so none is cut by distance; each comes and goes whole, over time. */
let aheadEdge: readonly [number, number] | null = null
export function setAheadEdge(far: number | null): void {
  aheadEdge = far === null ? null : [far - EDGE_BAND, far]
}

/** The ring's own band, whichever is in use: where the far terrain's look is measured from. */
export function ringEdge(): readonly [number, number] {
  return edge
}
