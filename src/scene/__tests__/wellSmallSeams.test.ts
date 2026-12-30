/**
 * wellSmallSeams.test.ts - drawing a well under 32 cells a face (DECK-0014 §3.5: N = 2r, one chunk a face): two blocks
 * that meet over a seam inside the chunk (at x = N or z = N) show no wall between them, and nothing is drawn past N.
 */

import { describe, expect, it } from 'vitest'
import { gridOf } from '../../lib/wellGrid/wellGrid'
import { FLOATS_PER_VERTEX, meshChunk } from '../../lib/terrain/mesh'
import { clearTable, seeThroughTable, tileTable } from '../../lib/terrain/blocks'
import { chunksOf, ownQuads, seamGhosts } from '../WellBuilds'

const ROCK = 1

/** The quads of face `f`'s one chunk: each as its cell (x, y, z in the chunk) and its face 0..5 (-x, +x, -y, +y, -z, +z). */
function quadsOf(r: number, blocks: Map<string, number>, f: number): Array<{ cell: number[]; face: number }> {
  const grid = gridOf(r)!
  const c = chunksOf(blocks).get(`${f}:0:0:0`)!
  const m = meshChunk(seamGhosts(grid, blocks, c), [null, null, null, null, null, null], tileTable(), clearTable(), seeThroughTable(), 1, 'none', false)
  const inds = ownQuads(m.vertices, m.indices, grid.N)
  const out: Array<{ cell: number[]; face: number }> = []
  for (let q = 0; q < inds.length; q += 6) {
    const o = inds[q] * FLOATS_PER_VERTEX
    const face = m.vertices[o + 4] % 6
    const p = [m.vertices[o], m.vertices[o + 1], m.vertices[o + 2]]
    if (face & 1) p[face >> 1] -= 1
    out.push({ cell: p, face })
  }
  return out
}

describe('a small well\'s seams inside its one chunk', () => {
  it('r 2 (N 4): a block on +x at its +i edge and the block over the seam on -z show no wall between them', () => {
    const blocks = new Map<string, number>([['0:3:1:0', ROCK], ['5:0:1:0', ROCK]])
    const q = quadsOf(2, blocks, 0)
    // The block's +x face (toward the seam) is hidden; its other five show.
    expect(q.filter((x) => x.cell[0] === 3 && x.cell[2] === 1).map((x) => x.face).sort()).toEqual([0, 2, 3, 4, 5])
    // Nothing of the seam's copy is drawn.
    expect(q.every((x) => x.cell[0] < 4 && x.cell[2] < 4)).toBe(true)
  })

  it('r 2: alone at the edge, the block shows all six faces', () => {
    const q = quadsOf(2, new Map([['0:3:1:0', ROCK]]), 0)
    expect(q.map((x) => x.face).sort()).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('r 1 (N 2): over the +j edge too', () => {
    const grid = gridOf(1)!
    expect(grid.N).toBe(2)
    expect(grid.layers).toBe(2)
    // +y's +j edge (j = N - 1) meets +z: find the cell over it from the grid itself.
    const blocks = new Map<string, number>([['2:0:1:1', ROCK]])
    const q0 = quadsOf(1, blocks, 2)
    expect(q0.some((x) => x.face === 5)).toBe(true)
    // With the block over the seam set, the +z face (toward +j, z = j) is hidden.
    blocks.set('4:0:0:1', ROCK)
    const q1 = quadsOf(1, blocks, 2)
    expect(q1.filter((x) => x.cell[0] === 0 && x.cell[2] === 1).map((x) => x.face).sort()).toEqual([0, 1, 2, 3, 4])
  })
})
