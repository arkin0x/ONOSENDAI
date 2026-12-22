/**
 * blueprintSheet.test.ts: the lines on a blueprint's sheet as it floats out
 * of a chest (arkinox, 2026-12-04: "I'd like blueprints to have a blueprint
 * appearance"). The grid and the frame stay on the sheet's flat face, right
 * of its roll; the drawing of what it builds shows its front and its plan at
 * one scale, outline apart from the edges between blocks, and nothing is
 * drawn for a shape with no blocks.
 */
import { describe, expect, it } from 'vitest'
import { SHEET, lootModels } from '../lootModels'
import { FRAME, GRID_MAJOR, GRID_STEP, drawingLines, frameLines, gridLines } from '../blueprintSheet'
import type { FinderView } from '../blueprint/format'

/** A view `size` big with blocks at these cells (x, y, z). */
function view(size: [number, number, number], blocks: Array<[number, number, number]>): FinderView {
  const occupied = Array.from({ length: size[0] * size[1] * size[2] }, () => false)
  for (const [x, y, z] of blocks) occupied[x + size[0] * (z + size[2] * y)] = true
  return { size, occupied, revealed: new Map() }
}

/** Every x, y pair of a flat segments list. */
const points = (xy: number[]): Array<[number, number]> => Array.from({ length: xy.length / 2 }, (_, i) => [xy[2 * i], xy[2 * i + 1]])

describe('the sheet’s grid and frame', () => {
  it('lie on the flat face, clear of the roll and inside the paper', () => {
    const { fine, strong } = gridLines()
    for (const [x, y] of points([...fine, ...strong, ...frameLines()])) {
      expect(x).toBeGreaterThan(SHEET.rollX + SHEET.rollR)
      expect(x).toBeLessThanOrEqual(SHEET.x1)
      expect(Math.abs(y)).toBeLessThanOrEqual(SHEET.y1)
    }
  })

  it('has strong lines every fourth, square to the frame', () => {
    const { fine, strong } = gridLines()
    expect(strong.length).toBeGreaterThan(0)
    expect(fine.length).toBeGreaterThan(strong.length * (GRID_MAJOR - 2))
    // A strong upright line every GRID_MAJOR steps from the frame's left side.
    const uprights = points(strong).filter((_, i, all) => i % 2 === 0 && all[i + 1] && all[i + 1][0] === all[i][0]).map((p) => p[0])
    expect(uprights.length).toBeGreaterThan(0)
    for (const x of uprights) {
      const k = (x - FRAME.x0) / (GRID_STEP * GRID_MAJOR)
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-9)
    }
  })

  it('the sheet is a model of its own, never the scroll', () => {
    expect(lootModels().blueprint).not.toBe(lootModels().scroll)
    expect(lootModels().blueprint.name).toBe('Blueprint')
  })
})

describe('the drawing of what it builds', () => {
  it('one block: a square outline in each view, nothing between blocks', () => {
    const { outline, inner } = drawingLines(view([1, 1, 1], [[0, 0, 0]]))
    expect(outline.length / 4).toBe(8)
    expect(inner).toEqual([])
  })

  it('two blocks side by side: one outline round both and one edge between them, in each view', () => {
    const { outline, inner } = drawingLines(view([2, 1, 1], [[0, 0, 0], [1, 0, 0]]))
    expect(outline.length / 4).toBe(12)
    expect(inner.length / 4).toBe(2)
  })

  it('a tower: tall in front, one square in plan, both inside the frame and at one scale', () => {
    const { outline } = drawingLines(view([1, 3, 1], [[0, 0, 0], [0, 1, 0], [0, 2, 0]]))
    const xs = points(outline).map((p) => p[0])
    const ys = points(outline).map((p) => p[1])
    for (const [x, y] of points(outline)) {
      expect(x).toBeGreaterThan(FRAME.x0)
      expect(x).toBeLessThan(FRAME.x1)
      expect(y).toBeGreaterThan(FRAME.y0)
      expect(y).toBeLessThan(FRAME.y1)
    }
    // At one scale: the front three cells tall, the plan one cell square, so the drawing is three cells high.
    const cell = Math.min(...Array.from({ length: outline.length / 4 }, (_, i) => Math.hypot(outline[4 * i + 2] - outline[4 * i], outline[4 * i + 3] - outline[4 * i + 1])))
    expect(cell).toBeGreaterThan(0)
    expect((Math.max(...ys) - Math.min(...ys)) / cell).toBeCloseTo(3, 9)
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2 * cell)
  })

  it('nothing for a shape with no blocks', () => {
    expect(drawingLines(view([2, 2, 2], []))).toEqual({ outline: [], inner: [] })
  })
})
