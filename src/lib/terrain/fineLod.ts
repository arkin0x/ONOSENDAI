/**
 * fineLod.ts - a chunk as it is drawn between its far copy and its real blocks (owner, 2026-12-22: the copies "look so
 * bleh when approaching them"): 16 by 16 by 16 cells, one for each 2 by 2 by 2 blocks, half the size of the far copy's
 * (lib/terrain/farLod.ts), and with colours of its own: each cell's face is the mean of the blocks seen on it, not one
 * block standing for all, and its corners are darkened where cells close round them, as the real blocks' are.
 *
 * Made in the blocks worker (lib/terrain/blocksJob.ts) from the same blocks. Only ever drawn.
 *
 * A rectangle is FINE_BYTES: its face, its first cell (x, y, z), its width and height in cells along the face's two axes
 * (farLod.ts FACE_AXES), its colour (r, g, b, the face's shade in it), and how open each corner is (two bits a corner,
 * 3 fully open, in quadCorners' order).
 */

import { EMPTY } from './blocks'
import { FACE_AXES, lodColour } from './farLod'

/** Blocks along a cell, and cells along a chunk. */
export const FINE_CELL = 2
export const FINE_SIDE = 32 / FINE_CELL
export const FINE_BYTES = 10
/** How many of a cell's 8 blocks make it stand: a quarter, so a floor one block thick stands and a lone block does not. */
export const FINE_MIN = 2
/** A corner's light by how open it is, 0 to 3. */
export const FINE_CORNER = [0.55, 0.72, 0.86, 1] as const

const at = (x: number, y: number, z: number): number => x + FINE_SIDE * (z + FINE_SIDE * y)
const OPEN = 0b11111111

/** The rectangles of a chunk's fine copy. */
export function fineQuads(blocks: Uint8Array): Uint8Array {
  const N = FINE_SIDE
  const solid = new Uint8Array(N * N * N)
  for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    let n = 0
    for (let k = 0; k < 8; k++) if (blocks[(2 * x + (k & 1)) | ((2 * z + ((k >> 1) & 1)) << 5) | ((2 * y + (k >> 2)) << 10)] !== EMPTY) n++
    if (n >= FINE_MIN) solid[at(x, y, z)] = 1
  }
  const has = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && z >= 0 && x < N && y < N && z < N && solid[at(x, y, z)] === 1
  let out = new Uint8Array(4096 * FINE_BYTES), n = 0
  const colour = new Uint32Array(N * N), open = new Uint8Array(N * N), rgb = [0, 0, 0]
  const p = [0, 0, 0], q = [0, 0, 0]
  for (let face = 0; face < 6; face++) {
    const axis = face >> 1, plus = (face & 1) === 1, dir = plus ? 1 : -1
    const [u, v] = FACE_AXES[axis]
    // The four corners' two neighbours each, along u and v, in quadCorners' order for this side.
    const cu = plus ? [-1, 1, 1, -1] : [-1, -1, 1, 1], cv = plus ? [-1, -1, 1, 1] : [-1, 1, 1, -1]
    for (let layer = 0; layer < N; layer++) {
      let any = false
      for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
        const m = a + N * b
        colour[m] = 0
        p[axis] = layer; p[u] = a; p[v] = b
        if (!has(p[0], p[1], p[2])) continue
        q[axis] = layer + dir; q[u] = a; q[v] = b
        if (has(q[0], q[1], q[2])) continue
        // The mean of what is seen on it: for each of its four columns of two blocks the first one from outside.
        let r = 0, g = 0, bl = 0, k = 0
        for (let i = 0; i < 4; i++) for (let deep = 0; deep < 2; deep++) {
          q[axis] = 2 * layer + (plus ? 1 - deep : deep); q[u] = 2 * a + (i & 1); q[v] = 2 * b + (i >> 1)
          const id = blocks[q[0] | (q[2] << 5) | (q[1] << 10)]
          if (id === EMPTY) continue
          lodColour(id, face, rgb)
          r += rgb[0]; g += rgb[1]; bl += rgb[2]; k++
          break
        }
        // Five bits a channel is finer than the eye tells at this distance, and lets like faces merge.
        const c5 = (s: number): number => Math.min(31, Math.round((s / k) * 31))
        colour[m] = 0x8000 | (c5(r) << 10) | (c5(g) << 5) | c5(bl)
        let o = 0
        for (let i = 0; i < 4; i++) {
          q[axis] = layer + dir
          q[u] = a + cu[i]; q[v] = b; const s1 = has(q[0], q[1], q[2])
          q[u] = a; q[v] = b + cv[i]; const s2 = has(q[0], q[1], q[2])
          q[u] = a + cu[i]; q[v] = b + cv[i]; const s3 = has(q[0], q[1], q[2])
          o |= (s1 && s2 ? 0 : 3 - (s1 ? 1 : 0) - (s2 ? 1 : 0) - (s3 ? 1 : 0)) << (2 * i)
        }
        open[m] = o
        any = true
      }
      if (!any) continue
      for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
        const m = a + N * b, c = colour[m]
        if (!c) continue
        let w = 1, h = 1
        if (open[m] === OPEN) {
          const same = (i: number): boolean => colour[i] === c && open[i] === OPEN
          while (a + w < N && same(m + w)) w++
          grow: while (b + h < N) { for (let k = 0; k < w; k++) if (!same(m + k + N * h)) break grow; h++ }
        }
        for (let bb = 0; bb < h; bb++) for (let aa = 0; aa < w; aa++) colour[m + aa + N * bb] = 0
        if ((n + 1) * FINE_BYTES > out.length) { const more = new Uint8Array(out.length * 2); more.set(out); out = more }
        p[axis] = layer; p[u] = a; p[v] = b
        const to8 = (s: number): number => Math.round((s * 255) / 31)
        out.set([face, p[0], p[1], p[2], w, h, to8((c >> 10) & 31), to8((c >> 5) & 31), to8(c & 31), open[m]], n * FINE_BYTES)
        n++
      }
    }
  }
  return out.slice(0, n * FINE_BYTES)
}
