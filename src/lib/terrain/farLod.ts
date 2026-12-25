/**
 * farLod.ts - a chunk as it is drawn far away (owner, 2026-12-21: "we need to
 * increase the draw distance significantly on chunks and stuff so that we
 * don't lose ourselves after only 3 chunks of travel").
 *
 * A far chunk is not its blocks. It is a copy made FROM its blocks: an 8 by 8
 * by 8 grid, one cell for each 4 by 4 by 4 blocks, holding the commonest
 * block there (or nothing where under LOD_MIN of the 64 hold anything), 512
 * bytes a chunk. Its cells are the drop groups the real blocks dissolve in
 * (lib/terrain/mesh.ts DROP_GROUP), so a cell of the copy can stand in
 * exactly where a group of real blocks left (scene/FarCopies.tsx).
 *
 * The copy is only ever drawn. Nothing that reads blocks reads it: it is
 * never in a TerrainWorld, so SURVEY, SMASH, PLACE, the walls WALK is held
 * by, taps and light see the real blocks or nothing. The terrain itself, as
 * every client generates and shares it, is untouched.
 *
 * Its mesh is flat rectangles, one colour each (the block's own,
 * lib/terrain/blocks.ts), a face only where a cell with blocks meets one
 * without (a chunk's own edge counts as without). `greedy` merges
 * neighbouring faces of one block into one rectangle, for chunks drawn whole;
 * off, every cell keeps its own faces, for chunks whose cells come and go one
 * by one across the band where the real blocks dissolve.
 */

import { EMPTY, UNKNOWN_KIND, blockKind } from './blocks'
import { DROP_GROUP, SHADE } from './mesh'
import { makeTile } from './tiles'

/** Blocks along a cell of the copy: the drop group's. */
export const LOD_CELL = DROP_GROUP
/** Cells along a chunk. */
export const LOD_SIDE = 32 / LOD_CELL
export const LOD_CELLS = LOD_SIDE ** 3
/** The fewest of a cell's 64 blocks that make it stand: an eighth. A floor one block thick across the cell (16) stands; a lone post (4) does not. */
export const LOD_MIN = (LOD_CELL ** 3) / 8

/** A cell's index in a copy, laid out as a chunk's blocks are (lib/terrain/coords.ts idx): x, then z, then y. */
export const lodIdx = (x: number, y: number, z: number): number => x + LOD_SIDE * (z + LOD_SIDE * y)

const tally = new Uint16Array(256)

/** The copy of a chunk's blocks: for each cell the commonest block in it, or EMPTY. */
export function lodOf(blocks: Uint8Array): Uint8Array {
  const out = new Uint8Array(LOD_CELLS)
  for (let cy = 0; cy < LOD_SIDE; cy++) for (let cz = 0; cz < LOD_SIDE; cz++) for (let cx = 0; cx < LOD_SIDE; cx++) {
    let held = 0, best = EMPTY, bestN = 0
    for (let y = 0; y < LOD_CELL; y++) for (let z = 0; z < LOD_CELL; z++) {
      const row = (cx * LOD_CELL) | ((cz * LOD_CELL + z) << 5) | ((cy * LOD_CELL + y) << 10)
      for (let x = 0; x < LOD_CELL; x++) {
        const id = blocks[row + x]
        if (id === EMPTY) continue
        held++
        const n = ++tally[id]
        // Ties go to the lower id, so the same blocks always make the same copy.
        if (n > bestN || (n === bestN && id < best)) { best = id; bestN = n }
      }
    }
    if (held > 0) {
      // Only the ids met are cleared.
      for (let y = 0; y < LOD_CELL; y++) for (let z = 0; z < LOD_CELL; z++) {
        const row = (cx * LOD_CELL) | ((cz * LOD_CELL + z) << 5) | ((cy * LOD_CELL + y) << 10)
        for (let x = 0; x < LOD_CELL; x++) tally[blocks[row + x]] = 0
      }
    }
    out[lodIdx(cx, cy, cz)] = held >= LOD_MIN ? best : EMPTY
  }
  return out
}

/** Whether a copy holds nothing. */
export function lodEmpty(lod: Uint8Array): boolean {
  for (let i = 0; i < lod.length; i++) if (lod[i] !== EMPTY) return false
  return true
}

/** Bytes a rectangle: its face (0 to 5: -x, +x, -y, +y, -z, +z, as lib/terrain/mesh.ts SHADE), its first cell (x, y, z), its width and height in cells along the face's two axes, and its block. */
export const QUAD_BYTES = 7
/** The two axes a face's rectangle runs along, by the face's own axis (0 x, 1 y, 2 z): the next two in turn, so u cross v is the axis. */
export const FACE_AXES: ReadonlyArray<readonly [number, number]> = [[1, 2], [2, 0], [0, 1]]

/**
 * A copy's faces as rectangles (QUAD_BYTES each). `greedy` merges faces of one block in one plane; off, one rectangle
 * a cell's face.
 */
export function lodQuads(lod: Uint8Array, greedy: boolean): Uint8Array {
  const out: number[] = []
  const at = (p: number[]): number => (p[0] < 0 || p[1] < 0 || p[2] < 0 || p[0] >= LOD_SIDE || p[1] >= LOD_SIDE || p[2] >= LOD_SIDE ? EMPTY : lod[lodIdx(p[0], p[1], p[2])])
  const mask = new Uint8Array(LOD_SIDE * LOD_SIDE)
  const p = [0, 0, 0], q = [0, 0, 0]
  for (let face = 0; face < 6; face++) {
    const n = face >> 1, dir = face & 1 ? 1 : -1
    const [u, v] = FACE_AXES[n]
    for (let layer = 0; layer < LOD_SIDE; layer++) {
      let any = false
      for (let b = 0; b < LOD_SIDE; b++) for (let a = 0; a < LOD_SIDE; a++) {
        p[n] = layer; p[u] = a; p[v] = b
        q[n] = layer + dir; q[u] = a; q[v] = b
        const id = at(p)
        const shown = id !== EMPTY && at(q) === EMPTY ? id : EMPTY
        mask[a + LOD_SIDE * b] = shown
        if (shown) any = true
      }
      if (!any) continue
      for (let b = 0; b < LOD_SIDE; b++) for (let a = 0; a < LOD_SIDE; a++) {
        const id = mask[a + LOD_SIDE * b]
        if (!id) continue
        let w = 1, h = 1
        if (greedy) {
          while (a + w < LOD_SIDE && mask[a + w + LOD_SIDE * b] === id) w++
          grow: while (b + h < LOD_SIDE) {
            for (let k = 0; k < w; k++) if (mask[a + k + LOD_SIDE * (b + h)] !== id) break grow
            h++
          }
        }
        for (let bb = 0; bb < h; bb++) for (let aa = 0; aa < w; aa++) mask[a + aa + LOD_SIDE * (b + bb)] = 0
        p[n] = layer; p[u] = a; p[v] = b
        out.push(face, p[0], p[1], p[2], w, h, id)
      }
    }
  }
  return Uint8Array.from(out)
}

/** How many rectangles a list holds. */
export const quadCount = (quads: Uint8Array): number => quads.length / QUAD_BYTES

/**
 * One rectangle's four corners, in blocks from its chunk's lowest corner, wound so its front looks out along its
 * face: written into `out` (12 numbers) and returned.
 */
export function quadCorners(quads: Uint8Array, i: number, out: number[] = new Array<number>(12)): number[] {
  const o = i * QUAD_BYTES
  const face = quads[o], n = face >> 1, plus = (face & 1) === 1
  const [u, v] = FACE_AXES[n]
  const c = [quads[o + 1], quads[o + 2], quads[o + 3]]
  const w = quads[o + 4], h = quads[o + 5]
  const plane = (c[n] + (plus ? 1 : 0)) * LOD_CELL
  const u0 = c[u] * LOD_CELL, u1 = (c[u] + w) * LOD_CELL, v0 = c[v] * LOD_CELL, v1 = (c[v] + h) * LOD_CELL
  // u cross v is the axis: that order looks along +axis, the other way round along -axis.
  const us = plus ? [u0, u1, u1, u0] : [u0, u0, u1, u1]
  const vs = plus ? [v0, v0, v1, v1] : [v0, v1, v1, v0]
  for (let k = 0; k < 4; k++) { out[k * 3 + n] = plane; out[k * 3 + u] = us[k]; out[k * 3 + v] = vs[k] }
  return out
}

let colours: Float32Array | null = null

/**
 * A block's colour on a face of its copy, as raw 0..1 channels (written as they are, as the tiles are:
 * terrain/terrainMaterial.ts rawColor): the mean of its own tile for that face (lib/terrain/tiles.ts: top, side or
 * bottom), shaded by which way the face looks as the real blocks' faces are (lib/terrain/mesh.ts SHADE). Worked out
 * once for every block.
 */
export function lodColour(id: number, face: number, out: number[] = [0, 0, 0]): number[] {
  if (!colours) {
    colours = new Float32Array(256 * 3 * 3)
    for (let k = 0; k < 256; k++) {
      const kind = blockKind(k) ?? UNKNOWN_KIND
      for (let f = 0; f < 3; f++) {
        const t = makeTile(kind, f)
        let r = 0, g = 0, b = 0
        for (const p of t) { r += p[0]; g += p[1]; b += p[2] }
        const o = (k * 3 + f) * 3
        colours[o] = Math.min(1, Math.max(0, r / t.length / 255))
        colours[o + 1] = Math.min(1, Math.max(0, g / t.length / 255))
        colours[o + 2] = Math.min(1, Math.max(0, b / t.length / 255))
      }
    }
  }
  // Tile 0 is the top (+y, face 3), 2 the bottom (-y, face 2), 1 every side.
  const tile = face === 3 ? 0 : face === 2 ? 2 : 1
  const o = (id * 3 + tile) * 3, s = SHADE[face]
  out[0] = colours[o] * s; out[1] = colours[o + 1] * s; out[2] = colours[o + 2] * s
  return out
}

/** A number that tells one chunk's blocks from another's: two that differ by a single block never share it by accident of place. */
export function blocksSum(blocks: Uint8Array): number {
  let h = 0x811c9dc5
  if (blocks.byteOffset % 4 === 0 && blocks.length % 4 === 0) {
    const w = new Uint32Array(blocks.buffer, blocks.byteOffset, blocks.length >> 2)
    for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w[i], 0x01000193) ^ (h >>> 15)
  } else for (let i = 0; i < blocks.length; i++) h = Math.imul(h ^ blocks[i], 0x01000193) ^ (h >>> 15)
  return h >>> 0
}
