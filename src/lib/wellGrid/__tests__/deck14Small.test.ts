/**
 * deck14Small.test.ts - the grid on the smallest wells against DECK-0014's own vectors (arkin0x/cyberspace
 * decks/well-surfaces-vectors.json at 908c0348a, the cases on core radii 1 to 8, copied into deck14Small.json): every
 * well size is buildable, N = 2r below a core radius of 16 and layers = min(cap, 2r, 32), one chunk a face.
 */

import { describe, expect, it } from 'vitest'
import vectors from './deck14Small.json'
import { cellOf, chunkOf, gridOf, neighbour, pointAt } from '../wellGrid'
import { wellFrameAt, wellShardMatrix } from '../shardPose'

const near = (a: readonly number[], b: readonly number[], eps = 1e-9): void => {
  expect(a.length).toBe(b.length)
  a.forEach((x, i) => expect(Math.abs(x - b[i])).toBeLessThan(eps))
}

describe('DECK-0014 on core radii 1 to 8', () => {
  it('sizes: N, the angle and height of a cell, the cap, the layers, the top, the chunk columns', () => {
    for (const { r, grid } of vectors.sizes) {
      const g = gridOf(r)!
      expect(g, `r ${r}`).toBeTruthy()
      expect(g.N).toBe(grid.N)
      expect(g.delta).toBeCloseTo(grid.delta, 12)
      expect(g.h).toBeCloseTo(grid.h, 12)
      expect(g.cap).toBe(grid.cap)
      expect(g.layers).toBe(grid.layers)
      expect(g.top).toBeCloseTo(grid.top, 12)
      expect(g.columns).toBe(grid.columns)
    }
  })

  it('the layer of a point straight up', () => {
    for (const { r, cases } of vectors.height_small) {
      const g = gridOf(r)!
      for (const c of cases) expect(cellOf(g, c.p[0], c.p[1], c.p[2]).k, `r ${r} ${c.p}`).toBe(c.k)
    }
  })

  it('points to cells and cells to points', () => {
    for (const c of vectors.point_to_cell) {
      const got = cellOf(gridOf(c.r)!, c.p[0], c.p[1], c.p[2])
      expect({ f: got.f, i: got.i, j: got.j, k: got.k }, `${c.r} ${c.note ?? ''}`).toEqual(c.cell)
    }
    for (const c of vectors.cell_to_point) near(pointAt(gridOf(c.r)!, c.f, c.u, c.v, c.w), c.point)
  })

  it('a step off every edge of every face, N 2 and 4 included', () => {
    for (const c of vectors.neighbors) {
      const got = neighbour(gridOf(c.r)!, c.cell, c.step[0], c.step[1])
      expect({ f: got.f, i: got.i, j: got.j, k: got.k }, `r ${c.r} ${JSON.stringify(c.cell)} ${c.step}`).toEqual(c.neighbor)
    }
  })

  it('one chunk a face: the chunk of a cell and its DECK-0009 index', () => {
    for (const c of vectors.chunks) {
      const p = chunkOf(c.cell)
      expect({ f: p.f, ci: p.ci, cj: p.cj, shell: p.shell, x: p.x, y: p.y, z: p.z }).toEqual({ f: c.chunk.f, ci: c.chunk.ci, cj: c.chunk.cj, shell: c.chunk.shell, x: c.chunk.x, y: c.chunk.y, z: c.chunk.z })
      expect(p.x + 32 * p.z + 1024 * p.y).toBe(c.chunk.index)
    }
  })

  it('a shard standing in a cell: its foot, east, up, north, and its axes at four spins', () => {
    for (const c of vectors.shards) {
      const g = gridOf(c.r)!
      const { foot, frame } = wellFrameAt(g, c.cell)
      near(foot, c.foot, 1e-9)
      near(frame.east, c.east, 1e-9)
      near(frame.up, c.up, 1e-9)
      near(frame.north, c.north, 1e-9)
      for (const a of c.axes) {
        const m = wellShardMatrix(g, c.cell, a.spin)
        near([m[0], m[1], m[2]], a.x, 1e-9)
        near([m[4], m[5], m[6]], a.y, 1e-9)
        near([m[8], m[9], m[10]], a.z, 1e-9)
      }
    }
  })
})
