/**
 * quarryPlusBox.test.ts - Quarry Charge+'s blast without the app: a box of 14 whose longer side lies away from whoever
 * placed it, the chunks it reaches, how it is kept while it burns, and its blocks as drops.
 */

import { describe, expect, it } from 'vitest'
import { BLAST_SIDE, DROPS_MOST, awayFrom, blastCells, blastChunkBases, blastDrops, blastMiddle, boxOf, dropBlocks, tidyDrops, tidyKeptCharges, type Far } from '../quarry'

const PLUS = (far: Far) => boxOf({ kind: 'plus', far })
const span = (cells: ReadonlyArray<readonly number[]>, a: number): [number, number] => { const v = cells.map((c) => c[a]); return [Math.min(...v), Math.max(...v)] }

describe('the box', () => {
  it('2,744 cells: six on the near side of every axis and seven on the far side, the charge\'s own first', () => {
    const cells = blastCells([10, 20, 30], PLUS([1, -1, 1]))
    expect(cells).toHaveLength(14 ** 3)
    expect(new Set(cells.map(String)).size).toBe(2744)
    expect(cells[0]).toEqual([10, 20, 30])
    expect([span(cells, 0), span(cells, 1), span(cells, 2)]).toEqual([[4, 17], [13, 26], [24, 37]])
    expect(blastMiddle([10, 20, 30], PLUS([1, -1, 1]))).toEqual([11, 20, 31])
  })

  it('a Quarry Charge\'s is as it was, whichever way it was placed', () => {
    const cells = blastCells([10, 20, 30], boxOf({ kind: 'charge', far: [-1, -1, -1] }))
    expect(cells).toEqual(blastCells([10, 20, 30]))
    expect(cells).toHaveLength(BLAST_SIDE ** 3)
    expect(blastMiddle([10, 20, 30], boxOf({}))).toEqual([10.5, 20.5, 30.5])
  })

  it('the far side is away from you: across by where it stands, down level with your feet, up from your head', () => {
    const feet = [5, 5, 5] as const
    expect(awayFrom([8, 5, 2], feet)).toEqual([1, -1, -1])
    expect(awayFrom([2, 4, 8], feet)).toEqual([-1, -1, 1])
    expect(awayFrom([5, 6, 5], feet)).toEqual([1, 1, 1])
  })

  it('names every chunk the box reaches, and no other, on either side of a chunk\'s edge', () => {
    for (const x of [0n, 5n, 6n, 7n, 24n, 25n, 31n, -1n, -26n]) for (const far of [[1, 1, 1], [-1, -1, -1]] as const) {
      const at = { x, y: 16n, z: -16n, plane: 0 }
      const want = new Set(blastCells([Number(x), 16, -16], PLUS(far)).map((c) => c.map((v) => Math.floor(v / 32) * 32).join(',')))
      expect(new Set(blastChunkBases(at, PLUS(far)).map((b) => `${b.x},${b.y},${b.z}`)), `${x} ${far}`).toEqual(want)
    }
  })
})

describe('kept while it burns', () => {
  const row = { key: 'k', x: '1', y: '2', z: '3', plane: 0, armedWall: 1000, from: { x: '1', y: '2', z: '4' } }
  it('its kind and its far side come back as they were; a row without them is a Quarry Charge', () => {
    expect(tidyKeptCharges([{ ...row, kind: 'plus', far: [-1, 1, -1] }, row], 1000)).toEqual([{ ...row, kind: 'plus', far: [-1, 1, -1] }, row])
  })
  it('a far side that does not read is the plain one, and a kind from a later version is a Quarry Charge', () => {
    expect(tidyKeptCharges([{ ...row, kind: 'plus', far: [0, 1, 9] }, { ...row, kind: 'later' }], 1000)).toEqual([{ ...row, kind: 'plus', far: [1, 1, 1] }, row])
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
    const taken = blastCells([32, 32, 32], PLUS([1, 1, 1])).map((at) => ({ at, carry: at[1] > 36 ? 0 : 1 + (at[0] % 3) }))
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
