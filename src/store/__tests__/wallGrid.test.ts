/**
 * wallGrid.test.ts - WALK's broad phase grid (store/wallGrid.ts) answers
 * exactly what looking at every box answers: on randomized boxes of every
 * size, with queries of every size (a point, a step, one that covers more
 * cells than it may look in), boxes that touch the query only at an edge,
 * boxes too big for the cells, negative coordinates, and cells 1,024 apart
 * that share a key.
 */
import { describe, expect, it } from 'vitest'
import { GRID_BOX_CELLS, GRID_QUERY_CELLS, buildWallGrid, queryWallGrid } from '../wallGrid'

/** A small seeded generator, so a failure is the same every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function brute(lo: Float64Array, hi: Float64Array, ids: readonly number[], qlo: number[], qhi: number[]): number[] {
  return ids.filter((id) => [0, 1, 2].every((q) => lo[id * 3 + q] <= qhi[q] && hi[id * 3 + q] >= qlo[q])).sort((a, b) => a - b)
}

function scene(r: () => number, n: number, spread: number, size: number): { lo: Float64Array; hi: Float64Array; ids: number[] } {
  const lo = new Float64Array(n * 3), hi = new Float64Array(n * 3)
  const ids: number[] = []
  for (let id = 0; id < n; id++) {
    for (let q = 0; q < 3; q++) {
      const a = Math.round((r() - 0.5) * spread)
      // Mostly small, now and then very big (a floor across the city).
      const side = r() < 0.05 ? Math.round(r() * size * 40) : Math.round(r() * size)
      lo[id * 3 + q] = a
      hi[id * 3 + q] = a + side
    }
    // Some ids are left out of the grid: they are never returned.
    if (r() > 0.1) ids.push(id)
  }
  return { lo, hi, ids }
}

describe('wallGrid', () => {
  it('returns exactly the boxes that meet the query, each once, on randomized scenes', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed)
      const spread = [64, 1_000, 100_000][seed % 3]
      const { lo, hi, ids } = scene(r, 50 + Math.floor(r() * 500), spread, [2, 16, 300][seed % 3])
      const g = buildWallGrid(lo, hi, ids)
      for (let k = 0; k < 200; k++) {
        const c = [0, 1, 2].map(() => Math.round((r() - 0.5) * spread))
        const reach = r() < 0.1 ? Math.round(r() * spread) : Math.round(r() * 8)
        const qlo = c.map((v) => v - Math.round(r() * reach))
        const qhi = c.map((v) => v + Math.round(r() * reach))
        const got = queryWallGrid(g, qlo, qhi)
        expect(new Set(got).size).toBe(got.length)
        expect([...got].sort((a, b) => a - b)).toEqual(brute(lo, hi, ids, qlo, qhi))
      }
    }
  })

  it('counts a box touching the query at an edge or a corner as meeting it', () => {
    const lo = new Float64Array([0, 0, 0, 10, 10, 10]), hi = new Float64Array([4, 4, 4, 12, 12, 12])
    const g = buildWallGrid(lo, hi, [0, 1], 4)
    expect(queryWallGrid(g, [4, 4, 4], [10, 10, 10]).sort()).toEqual([0, 1])
    expect(queryWallGrid(g, [4.5, 4.5, 4.5], [9.5, 9.5, 9.5])).toEqual([])
    expect(queryWallGrid(g, [12, 0, 0], [20, 20, 20])).toEqual([1])
  })

  it('asks a box too big for the cells every time, and a query too big for them looks at every box', () => {
    const lo = new Float64Array([0, 0, 0, -1_000, -1_000, -1_000, 50, 50, 50]), hi = new Float64Array([1, 1, 1, 1_000, 1_000, 1_000, 51, 51, 51])
    const g = buildWallGrid(lo, hi, [0, 1, 2], 4)
    expect(g.big).toEqual([1])
    expect((2_000 / 4) ** 3).toBeGreaterThan(GRID_BOX_CELLS)
    expect(queryWallGrid(g, [500, 500, 500], [500, 500, 500])).toEqual([1])
    // A query wider than GRID_QUERY_CELLS cells.
    expect(((200 / 4) + 1) ** 3).toBeGreaterThan(GRID_QUERY_CELLS)
    expect(queryWallGrid(g, [-100, -100, -100], [100, 100, 100]).sort((a, b) => a - b)).toEqual([0, 1, 2])
    // Infinite sides look at every box too.
    expect(queryWallGrid(g, [-Infinity, -Infinity, -Infinity], [Infinity, Infinity, Infinity]).sort((a, b) => a - b)).toEqual([0, 1, 2])
  })

  it('tells apart boxes in cells 1,024 apart, which share a key', () => {
    const cell = 4
    const far = 1_024 * cell
    const lo = new Float64Array([0, 0, 0, far, 0, 0, -far, -far, -far]), hi = new Float64Array([1, 1, 1, far + 1, 1, 1, -far + 1, -far + 1, -far + 1])
    const g = buildWallGrid(lo, hi, [0, 1, 2], cell)
    expect(queryWallGrid(g, [0, 0, 0], [1, 1, 1])).toEqual([0])
    expect(queryWallGrid(g, [far, 0, 0], [far, 0, 0])).toEqual([1])
    expect(queryWallGrid(g, [-far, -far, -far], [-far, -far, -far])).toEqual([2])
  })

  it('appends to the list it is given', () => {
    const lo = new Float64Array([0, 0, 0]), hi = new Float64Array([1, 1, 1])
    const g = buildWallGrid(lo, hi, [0])
    expect(queryWallGrid(g, [0, 0, 0], [0, 0, 0], [7, 9])).toEqual([7, 9, 0])
  })
})
