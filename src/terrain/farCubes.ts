/**
 * farCubes.ts - what stands in for a chunk past the distance your field draws
 * it in full (owner, 2026-12-09: "when they disappear id like something to
 * remain to indicate they are there, maybe just a dark gray cube that fades
 * in?"). The rules, with no scene, so a test can hold them; the drawing is
 * scene/ChunkFarCubes.tsx.
 *
 * Each chunk known to hold blocks keeps one box, a close fit round its blocks
 * (contentBox) where the page has held them, else the whole chunk:
 * - a chunk the field holds now, from its blocks;
 * - one it held before this visit let it go (ExtentMemory), as it was then;
 * - one you surveyed, or someone else's layer this page holds, that the field
 *   has not held this visit: the whole chunk, since surveyed ground is rock
 *   through most of a chunk (lib/terrain/generate.ts). A plot (open ground,
 *   DECK-0009 §3.10a) holds only what was built on it, so one never held has
 *   no box until it is.
 *
 * The box fades in across the band where the chunk's blocks drop out
 * (terrain/fieldRing.ts, terrain/terrainMaterial.ts): each point of it by its
 * own distance from the nearer of you and the look centre, as each block's
 * group is, so where blocks go the box comes, and nowhere is there neither.
 * Out at the boxes' reach (cubeReach: the fog's end, within limits) they fade
 * away again over CUBE_FADE_OUT, so one never pops at the line. A box new to
 * the set fades in over CUBE_APPEAR_MS.
 */

import type { Cell3 } from './terrainMaterial'

/** A box round a chunk's blocks, in cells of the chunk: [x0, y0, z0, x1, y1, z1], the ends exclusive. */
export type CellBox = readonly [number, number, number, number, number, number]

/** The whole chunk. */
export const FULL_BOX: CellBox = [0, 0, 0, 32, 32, 32]

/**
 * The boxes' colour, linear 0..1 (the screen's colour step brightens it, as it does the blocks): a dark grey, a little
 * cool. Over the black of the scene its top comes out near 55 of 255, its sides darker (lib/terrain/mesh.ts SHADE).
 */
export const CUBE_GREY: readonly [number, number, number] = [0.045, 0.05, 0.06]
/** How much of what is behind a whole box hides: some shows through. */
export const CUBE_OPACITY = 0.75
/** Over how many blocks the boxes fade away at their reach. */
export const CUBE_FADE_OUT = 32
/** The least reach of the boxes, in blocks from you: ten chunks. */
export const CUBE_REACH_MIN = 320
/** The most: 64 chunks, however far the fog is (zoomed out). */
export const CUBE_REACH_MAX = 2048
/** The most boxes drawn at once (the nearest first). */
export const CUBES_MAX = 1024
/** How long a box new to the set takes to fade in, ms. */
export const CUBE_APPEAR_MS = 450
/** How many chunks the page remembers the box of after the field lets them go. */
export const EXTENTS_KEPT = 4096

/** three's smoothstep. */
export function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * How much of a box shows at a point `d` blocks from the nearer of you and the
 * look centre (Chebyshev), with the band from `near` to `far` and the boxes'
 * reach `reach`: none inside the band's start, all of CUBE_OPACITY past its end,
 * fading away over the last CUBE_FADE_OUT before the reach. Mirrors the shader.
 */
export function cubeShare(d: number, near: number, far: number, reach: number): number {
  return CUBE_OPACITY * smooth(near, far, d) * (1 - smooth(reach - CUBE_FADE_OUT, reach, d))
}

/**
 * How far the boxes reach, in blocks: the fog's end (`fogFar`, blocks; past it
 * nothing shows), rounded up to a whole chunk, within CUBE_REACH_MIN and
 * CUBE_REACH_MAX.
 */
export function cubeReach(fogFar: number): number {
  const f = Number.isFinite(fogFar) ? Math.ceil(fogFar / 32) * 32 : CUBE_REACH_MAX
  return Math.min(CUBE_REACH_MAX, Math.max(CUBE_REACH_MIN, f))
}

/**
 * The box round a chunk's blocks (any cell not 0), or null when it holds none.
 * Cells are x fastest, then z, then y (lib/terrain/coords.ts idx).
 */
export function contentBox(blocks: Uint8Array): CellBox | null {
  let x0 = 32, y0 = 32, z0 = 32, x1 = -1, y1 = -1, z1 = -1
  for (let y = 0; y < 32; y++) {
    const row = y << 10
    for (let z = 0; z < 32; z++) {
      const at = row | (z << 5)
      for (let x = 0; x < 32; x++) {
        if (blocks[at | x] === 0) continue
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (z < z0) z0 = z
        if (z > z1) z1 = z
        if (y < y0) y0 = y
        y1 = y
      }
    }
  }
  return x1 < 0 ? null : [x0, y0, z0, x1 + 1, y1 + 1, z1 + 1]
}

/**
 * The boxes of chunks the field has held, by chunk key, kept after it lets
 * them go (null: it held no blocks), the longest unmet let go first past
 * EXTENTS_KEPT.
 */
export class ExtentMemory {
  private readonly map = new Map<string, CellBox | null>()
  constructor(private readonly max: number = EXTENTS_KEPT) {}
  /** Note a chunk's box (null: no blocks). */
  note(key: string, box: CellBox | null): void {
    this.map.delete(key)
    this.map.set(key, box)
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string)
  }
  /** Its box, null for none, undefined when never held. */
  get(key: string): CellBox | null | undefined {
    return this.map.get(key)
  }
  keys(): IterableIterator<string> {
    return this.map.keys()
  }
  get size(): number {
    return this.map.size
  }
  clear(): void {
    this.map.clear()
  }
}

/** A box in the field: its lowest and highest corner in cs offsets (blocks from the field's origin). */
export interface FieldBox { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }

/** A chunk's box in the field, from its chunk offset and its box in cells. */
export function fieldBox(off: Cell3, box: CellBox, out: FieldBox = { x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0 }): FieldBox {
  out.x0 = 32 * off[0] + box[0]; out.y0 = 32 * off[1] + box[1]; out.z0 = 32 * off[2] + box[2]
  out.x1 = 32 * off[0] + box[3]; out.y1 = 32 * off[1] + box[4]; out.z1 = 32 * off[2] + box[5]
  return out
}

/** The nearest a box comes to `at` (Chebyshev, blocks; 0 inside). */
export function boxNear(b: FieldBox, at: Cell3): number {
  const dx = Math.max(b.x0 - at[0], 0, at[0] - b.x1)
  const dy = Math.max(b.y0 - at[1], 0, at[1] - b.y1)
  const dz = Math.max(b.z0 - at[2], 0, at[2] - b.z1)
  return Math.max(dx, dy, dz)
}

/** The furthest a box's corner lies from `at` (Chebyshev, blocks). */
export function boxFar(b: FieldBox, at: Cell3): number {
  return Math.max(Math.abs(b.x0 - at[0]), Math.abs(b.x1 - at[0]), Math.abs(b.y0 - at[1]), Math.abs(b.y1 - at[1]), Math.abs(b.z0 - at[2]), Math.abs(b.z1 - at[2]))
}

/**
 * Whether any of a box can show: some of it past the band's start from both
 * you and the look centre (the far corner from each, an upper bound), and some
 * of it within the reach of either.
 */
export function cubeWanted(b: FieldBox, you: Cell3, look: Cell3 | null, near: number, reach: number): boolean {
  const far = look ? Math.min(boxFar(b, you), boxFar(b, look)) : boxFar(b, you)
  if (far <= near) return false
  const close = look ? Math.min(boxNear(b, you), boxNear(b, look)) : boxNear(b, you)
  return close < reach
}

/** A chunk the boxes might stand for: its key, chunk offset in the field and its box in cells. */
export interface KnownChunk { key: string; off: Cell3; box: CellBox }

/**
 * The box a chunk is drawn with, or null for none: the field's blocks while it
 * holds them (`held`: undefined when not held, null when it holds no blocks),
 * else the box remembered (`kept`), else the whole chunk for one known by its
 * survey (`surveyed`, and not a plot: `plot`).
 */
export function boxFor(held: CellBox | null | undefined, kept: CellBox | null | undefined, surveyed: boolean, plot: boolean): CellBox | null {
  if (held !== undefined) return held
  if (kept !== undefined) return kept
  return surveyed && !plot ? FULL_BOX : null
}

/**
 * The boxes to draw: of `known`, those that can show (cubeWanted), nearest the
 * nearer of you and the look centre first, CUBES_MAX at most. `out` is filled
 * in place and returned.
 */
export function pickCubes(known: Iterable<KnownChunk>, you: Cell3, look: Cell3 | null, near: number, reach: number, out: KnownChunk[] = [], max = CUBES_MAX): KnownChunk[] {
  out.length = 0
  const fb: FieldBox = { x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0 }
  const dist = new Map<KnownChunk, number>()
  for (const k of known) {
    fieldBox(k.off, k.box, fb)
    if (!cubeWanted(fb, you, look, near, reach)) continue
    dist.set(k, look ? Math.min(boxNear(fb, you), boxNear(fb, look)) : boxNear(fb, you))
    out.push(k)
  }
  out.sort((a, b) => dist.get(a)! - dist.get(b)! || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  if (out.length > max) out.length = max
  return out
}
