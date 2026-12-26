/**
 * bodyCell.test.ts - the block your body is at (store/bodyCell.ts): the walk's gibson, moved by the whole blocks
 * fluid WALK's smooth position is from its middle; the gibson's own when nothing is walked smoothly, when the
 * smooth position counts from another gibson, and when the block beside it is filled.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  at: [3, 10, 5],
  head: { x: 3n, y: 10n, z: 5n },
  anchor: null as null | { x: bigint; y: bigint; z: bigint },
  frac: { x: 0, y: 0, z: 0 },
  zoom: 0 as number | undefined,
  block: (_x: number, _y: number, _z: number): number => 0,
  asked: [] as number[][],
}))
vi.mock('../useCyberspace', () => ({ useCyberspace: { getState: () => ({ scaleExp: h.zoom }) } }))
vi.mock('../walkFluid', () => ({ fluidState: () => ({ anchor: h.anchor, frac: h.frac }) }))
vi.mock('../useTerrain', () => ({ headNow: () => h.head, offsetOf: () => [...h.at] }))

import { bodyCell, bodyCellOf } from '../bodyCell'

const open = (): boolean => false
const world = { world: { blockCs: (x: number, y: number, z: number) => { h.asked.push([x, y, z]); return h.block(x, y, z) } } } as never

beforeEach(() => {
  Object.assign(h, { at: [3, 10, 5], head: { x: 3n, y: 10n, z: 5n }, anchor: { x: 3n, y: 10n, z: 5n }, frac: { x: 0, y: 0, z: 0 }, zoom: 0, block: () => 0, asked: [] })
})

describe('the cell a body stands in', () => {
  it('within half a block of the gibson\'s middle it is the gibson\'s', () => {
    for (const f of [0, 0.3, -0.3, 0.499, -0.499]) expect(bodyCellOf([3, 10, 5], { x: f, y: 0, z: f }, 1, open)).toEqual([3, 10, 5])
  })

  it('past half a block it is the block beside it, that way: a diagonal step leaves the body up to three quarters back', () => {
    expect(bodyCellOf([3, 10, 5], { x: -0.73, y: 0, z: 0.2 }, 1, open)).toEqual([2, 10, 5])
    expect(bodyCellOf([3, 10, 5], { x: 0, y: 0, z: 0.6 }, 1, open)).toEqual([3, 10, 6])
    expect(bodyCellOf([3, 10, 5], { x: -0.6, y: 0, z: -0.7 }, 1, open)).toEqual([2, 10, 4])
  })

  it('exactly half a block out is still the gibson\'s, the same either way; a hair past it is the next', () => {
    expect(bodyCellOf([3, 10, 5], { x: 0.5, y: 0, z: -0.5 }, 1, open)).toEqual([3, 10, 5])
    expect(bodyCellOf([3, 10, 5], { x: -0.5, y: 0, z: 0.5 }, 1, open)).toEqual([3, 10, 5])
    expect(bodyCellOf([3, 10, 5], { x: 0.5001, y: 0, z: -0.5001 }, 1, open)).toEqual([4, 10, 4])
    expect(bodyCellOf([3, 10, 5], { x: -0.5001, y: 0, z: 0.5001 }, 1, open)).toEqual([2, 10, 6])
    // And a block and a half out is one block, either way.
    expect(bodyCellOf([3, 10, 5], { x: 1.5, y: 0, z: -1.5 }, 1, open)).toEqual([4, 10, 4])
  })

  it('at a coarser zoom the smooth position is in steps of that many gibsons', () => {
    expect(bodyCellOf([3, 10, 5], { x: -0.7, y: 0, z: 0.2 }, 2, open)).toEqual([2, 10, 5])
    expect(bodyCellOf([3, 10, 5], { x: -0.7, y: 0, z: 0.3 }, 4, open)).toEqual([0, 10, 6])
    expect(bodyCellOf([3, 10, 5], { x: -0.4, y: 0, z: 0 }, 4, open)).toEqual([1, 10, 5])
  })

  it('never a filled block: there it is the gibson\'s; and with no smooth position, or one that is no number, the gibson\'s', () => {
    expect(bodyCellOf([3, 10, 5], { x: -0.7, y: 0, z: 0 }, 1, (c) => c[0] === 2)).toEqual([3, 10, 5])
    expect(bodyCellOf([3, 10, 5], null, 1, open)).toEqual([3, 10, 5])
    expect(bodyCellOf([3, 10, 5], { x: NaN, y: 0, z: 0 }, 1, open)).toEqual([3, 10, 5])
  })

  it('gives a cell of its own each time: the caller may move it', () => {
    const cell = [3, 10, 5]
    const a = bodyCellOf(cell, null, 1, open)
    a[1] -= 1
    expect(cell).toEqual([3, 10, 5])
  })
})

describe('yours, now', () => {
  it('fluid WALK walking the gibson you are at: the block its smooth position is in', () => {
    h.frac = { x: -0.7, y: 0, z: 0 }
    expect(bodyCell(world)).toEqual([2, 10, 5])
    // Asked only whether that block is filled.
    expect(h.asked).toEqual([[2, 10, 5]])
  })

  it('in the gibson\'s own block nothing is asked of the field', () => {
    h.frac = { x: -0.4, y: 0, z: 0.2 }
    expect(bodyCell(world)).toEqual([3, 10, 5])
    expect(h.asked).toEqual([])
  })

  it('a filled block beside you (rock, 1) is not where you are; a block that fills nothing (air) is', () => {
    h.frac = { x: -0.7, y: 0, z: 0 }
    h.block = (x) => (x === 2 ? 1 : 0)
    expect(bodyCell(world)).toEqual([3, 10, 5])
  })

  it('fluid WALK not walking, or its gibson another than yours (a move it has not seen): the gibson\'s', () => {
    h.frac = { x: -0.7, y: 0, z: 0 }
    h.anchor = null
    expect(bodyCell(world)).toEqual([3, 10, 5])
    h.anchor = { x: 4n, y: 10n, z: 5n }
    expect(bodyCell(world)).toEqual([3, 10, 5])
    h.anchor = { x: 3n, y: 10n, z: 5n }
    expect(bodyCell(world)).toEqual([2, 10, 5])
  })

  it('the zoom of the walk sets the step, and no zoom known is one gibson', () => {
    h.frac = { x: -0.4, y: 0, z: 0 }
    h.zoom = 2
    expect(bodyCell(world)).toEqual([1, 10, 5])
    h.zoom = 1
    expect(bodyCell(world)).toEqual([2, 10, 5])
    h.zoom = undefined
    expect(bodyCell(world)).toEqual([3, 10, 5])
    // The zoom is never under 0 (store/useCyberspace.ts); were it, a step is taken as one gibson, never a part of one.
    h.frac = { x: -0.7, y: 0, z: 0 }
    h.zoom = -2
    expect(bodyCell(world)).toEqual([2, 10, 5])
  })
})
