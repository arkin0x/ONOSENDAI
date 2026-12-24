/**
 * sheetViews.test.ts: the drawings EXAMINE has of every blueprint beyond the first three views (lib/blueprint/draw):
 * each axis from its other side, the build from the opposite corner, and the two cuts through its middle.
 */
import { describe, expect, it } from 'vitest'
import { cellIndex, fullView } from '../format'
import { axisGrid, middleCuts, turnView, type AxisView } from '../draw'

/** Every cell a different block, so a cell is known by its id. */
const SIZE: [number, number, number] = [3, 2, 4]
const VIEW = fullView({ size: SIZE, cells: Uint16Array.from({ length: 24 }, (_, i) => i + 1) })
const at = (x: number, y: number, z: number): number => cellIndex(SIZE, x, y, z)
const grid = (axis: AxisView): number[][] => {
  const g = axisGrid(VIEW, axis)
  return Array.from({ length: g.rows }, (_, r) => Array.from({ length: g.cols }, (_, c) => g.cells[r * g.cols + c]!.index))
}

describe('the views from the other side', () => {
  it('each has the far faces, left and right swapped, the same way up', () => {
    // The nearest block of each view from its corners: the far end of the axis for the other side.
    expect(grid('z')[0]).toEqual([at(0, 1, 0), at(1, 1, 0), at(2, 1, 0)])
    expect(grid('-z')[0]).toEqual([at(2, 1, 3), at(1, 1, 3), at(0, 1, 3)])
    expect(grid('y')[0]).toEqual([at(0, 1, 3), at(1, 1, 3), at(2, 1, 3)])
    expect(grid('-y')[0]).toEqual([at(2, 0, 3), at(1, 0, 3), at(0, 0, 3)])
    expect(new Set(grid('x').flat())).toEqual(new Set([0, 1].flatMap((y) => [0, 1, 2, 3].map((z) => at(2, y, z)))))
    expect(new Set(grid('-x').flat())).toEqual(new Set([0, 1].flatMap((y) => [0, 1, 2, 3].map((z) => at(0, y, z)))))
    expect(grid('-x')[0]!.map((i) => i - at(0, 1, 0))).toEqual([...grid('x')[0]!.map((i) => i - at(2, 1, 0))].reverse())
  })
})

describe('the opposite corner', () => {
  it('is the build turned half round about its upright, nothing lost, twice round is itself', () => {
    const t = turnView(VIEW)
    expect(t.size).toEqual(SIZE)
    expect(t.revealed.get(at(0, 1, 0))).toBe(VIEW.revealed.get(at(2, 1, 3)))
    expect([...turnView(t).revealed].sort((a, b) => a[0] - b[0])).toEqual([...VIEW.revealed].sort((a, b) => a[0] - b[0]))
  })

  it('an unknown block stays unknown, in its turned place', () => {
    const some = { ...VIEW, revealed: new Map([...VIEW.revealed].filter(([i]) => i !== at(0, 0, 0))) }
    const t = turnView(some)
    expect(t.occupied[at(2, 0, 3)]).toBe(true)
    expect(t.revealed.has(at(2, 0, 3))).toBe(false)
    expect(t.revealed.size).toBe(some.revealed.size)
  })
})

describe('the two cuts', () => {
  it('run through the middle, lengthwise along the longer level side', () => {
    expect(middleCuts([3, 2, 4])).toEqual({ lengthwise: { seen: 'x', at: 1 }, crosswise: { seen: 'z', at: 2 } })
    expect(middleCuts([7, 2, 4])).toEqual({ lengthwise: { seen: 'z', at: 2 }, crosswise: { seen: 'x', at: 3 } })
    expect(middleCuts([1, 1, 1])).toEqual({ lengthwise: { seen: 'x', at: 0 }, crosswise: { seen: 'z', at: 0 } })
  })
})
