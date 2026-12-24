/**
 * quarryPlusBox.test.ts - Quarry Charge+'s blast without the app: a box of 15 centred on the charge (owner, 2026-12-24),
 * the chunks it reaches, how it is kept while it burns, and its blocks as drops.
 */

import { describe, expect, it } from 'vitest'
import { BLAST_SIDE, DROPS_MOST, PLUS_BLAST_SIDE, blastCells, blastChunkBases, blastDrops, blastMiddle, boxOf, dropBlocks, tidyDrops, tidyKeptCharges } from '../quarry'

const PLUS = boxOf({ kind: 'plus' })
const span = (cells: ReadonlyArray<readonly number[]>, a: number): [number, number] => { const v = cells.map((c) => c[a]); return [Math.min(...v), Math.max(...v)] }

describe('the box', () => {
  it('3,375 cells: seven on each side of the charge on every axis, the charge\'s own first and in the middle', () => {
    expect(PLUS_BLAST_SIDE).toBe(15)
    const cells = blastCells([10, 20, 30], PLUS)
    expect(cells).toHaveLength(15 ** 3)
    expect(new Set(cells.map(String)).size).toBe(3375)
    expect(cells[0]).toEqual([10, 20, 30])
    expect([span(cells, 0), span(cells, 1), span(cells, 2)]).toEqual([[3, 17], [13, 27], [23, 37]])
    expect(blastMiddle([10, 20, 30], PLUS)).toEqual([10.5, 20.5, 30.5])
  })

  it('the same box whoever placed it, and from wherever', () => {
    const at = [10, 20, 30] as const, cells = blastCells(at, PLUS)
    for (const far of [[1, 1, 1], [-1, -1, -1], [1, -1, 1]]) expect(blastCells(at, boxOf({ kind: 'plus', far } as never))).toEqual(cells)
  })

  it('a Quarry Charge\'s is as it was', () => {
    const cells = blastCells([10, 20, 30], boxOf({ kind: 'charge' }))
    expect(cells).toEqual(blastCells([10, 20, 30]))
    expect(cells).toHaveLength(BLAST_SIDE ** 3)
    expect(blastMiddle([10, 20, 30], boxOf({}))).toEqual([10.5, 20.5, 30.5])
  })

  it('names every chunk the box reaches, and no other, on either side of a chunk\'s edge', () => {
    for (const x of [0n, 5n, 6n, 7n, 8n, 24n, 25n, 31n, -1n, -26n]) {
      const at = { x, y: 16n, z: -16n, plane: 0 }
      const want = new Set(blastCells([Number(x), 16, -16], PLUS).map((c) => c.map((v) => Math.floor(v / 32) * 32).join(',')))
      expect(new Set(blastChunkBases(at, PLUS).map((b) => `${b.x},${b.y},${b.z}`)), `${x}`).toEqual(want)
    }
  })
})

describe('kept while it burns', () => {
  const row = { key: 'k', x: '1', y: '2', z: '3', plane: 0, armedWall: 1000, from: { x: '1', y: '2', z: '4' } }
  it('its kind comes back as it was; a row without it is a Quarry Charge', () => {
    expect(tidyKeptCharges([{ ...row, kind: 'plus' }, row], 1000)).toEqual([{ ...row, kind: 'plus' }, row])
  })
  it('a row kept by an earlier version, with the side it reached further, is the same centred box; a kind from a later version is a Quarry Charge', () => {
    expect(tidyKeptCharges([{ ...row, kind: 'plus', far: [-1, 1, -1] }, { ...row, kind: 'later' }], 1000)).toEqual([{ ...row, kind: 'plus' }, row])
  })
})

describe('its blocks as drops', () => {
  const o = { x: 1n << 70n, y: 0n, z: -(1n << 60n) }
  const rock = (c: readonly number[]): number => (c[1] > 28 ? 0 : (c[0] * 7 + c[2] * 3 + (c[1] >> 1)) % 11 === 0 ? 7 : c[1] % 5 ? 1 : 2)

  it('few enough: one a block, in its own cell', () => {
    const taken = blastCells([10, 20, 30]).map((at) => ({ at, carry: rock(at) }))
    const { drops, blocks } = blastDrops(taken, o, 0, 5000)
    expect(drops).toHaveLength(taken.filter((t) => t.carry).length)
    expect(drops.every((d) => d.n === undefined)).toBe(true)
    expect(blocks.every((b) => b.length === 1)).toBe(true)
  })

  it('a whole box: no more than DROPS_MOST, every block in exactly one of its kind and its chunk, near together', () => {
    // Over the corner of eight chunks.
    const taken = blastCells([32, 32, 32], PLUS).map((at) => ({ at, carry: at[1] > 36 ? 0 : 1 + (at[0] % 3) }))
    const { drops, blocks } = blastDrops(taken, o, 1, 5000)
    const carried = taken.flatMap((t, i) => (t.carry ? [i] : []))
    expect(drops.length).toBeLessThanOrEqual(DROPS_MOST)
    expect(drops.length).toBeGreaterThan(DROPS_MOST * 0.8)
    expect(blocks.flat().sort((a, b) => a - b)).toEqual(carried)
    expect(new Set(drops.map((d) => d.key)).size).toBe(drops.length)
    drops.forEach((d, i) => {
      expect(dropBlocks(d)).toBe(blocks[i].length)
      expect(new Set(blocks[i].map((p) => taken[p].carry))).toEqual(new Set([d.id]))
      expect(new Set(blocks[i].map((p) => taken[p].at.map((v) => Math.floor(v / 32)).join())).size).toBe(1)
    })
    // Read back from storage they stand for the same.
    expect(tidyDrops(JSON.parse(JSON.stringify(drops)), 5000)).toEqual(drops)
  })
})
