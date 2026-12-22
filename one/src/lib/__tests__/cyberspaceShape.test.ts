/**
 * cyberspaceShape.test.ts - the shape shared with Cyberspace TV's minimap (lib/cyberspaceShape.ts) is the minimap's
 * own, unchanged: its colours, its divisions and its axis scale, as scene/tvPainter.ts drew them before they were
 * shared. The CODEX's 45 degree view (lib/codexView.ts) is its own and never reaches the TV.
 */

import { describe, expect, it } from 'vitest'
import { SHAPE_BOTTOM, SHAPE_CENTRE, SHAPE_DIVISIONS, SHAPE_SUN, SHAPE_TOP, axisUnit } from '../cyberspaceShape'

describe('the TV minimap\'s shape', () => {
  it('keeps its colours and divisions', () => {
    expect([SHAPE_TOP, SHAPE_BOTTOM, SHAPE_CENTRE, SHAPE_SUN, SHAPE_DIVISIONS]).toEqual(['#2f7dff', '#c4207e', '#8a5cff', '#b45cff', 8])
  })

  it('keeps its axis scale: the minimap\'s own formula, -1 to 1 over the whole axis', () => {
    const was = (v: bigint): number => (Number(v >> 53n) / 2 ** 32) * 2 - 1
    for (const v of [0n, 1n << 84n, (1n << 85n) - 1n, 123456789n << 40n]) expect(axisUnit(v)).toBe(was(v))
    expect(axisUnit(0n)).toBe(-1)
    expect(axisUnit(1n << 84n)).toBe(0)
  })
})
