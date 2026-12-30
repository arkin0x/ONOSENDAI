/**
 * digPocket.test.ts: the hop to the dig chunk lands in the open, in daylight, facing colorful blocks a tap can reach
 * (first five minutes report, 2026-12-30: the survey put players inside a dark gray wall).
 */
import { describe, expect, it } from 'vitest'
import { EMPTY, liquid } from '../../lib/terrain/blocks'
import { idx } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import { raycast } from '../../lib/terrain/raycast'
import { CURSOR_REACH } from '../../lib/terrain/world'
import { digPocket } from '../digPocket'
import { digChunk, tutorialLayout } from '../layout'

const spawns = Array.from({ length: 6 }, (_, i) => ({ at: { x: 7n ** 40n * BigInt(i + 1) % (1n << 84n), y: 11n ** 40n * BigInt(i + 3) % (1n << 84n), z: 13n ** 40n * BigInt(i + 5) % (1n << 84n) }, plane: (i % 2) as 0 | 1 }))

describe('digPocket', () => {
  it('is an open cell with a block to mine ahead in reach, brighter and more colorful than nothing, wherever you spawned', () => {
    for (const { at, plane } of spawns) {
      const dig = digChunk(tutorialLayout(at, plane))!
      const { blocks } = generate({ ...dig.base, plane } as Parameters<typeof generate>[0], undefined, 5)
      const p = digPocket(blocks)!
      expect(p).not.toBeNull()
      const at3 = (x: number, y: number, z: number): number => (Math.min(x, y, z) < 0 || Math.max(x, y, z) > 31 ? EMPTY : blocks[idx(x, y, z)])
      expect(at3(...p.cell)).toBe(EMPTY)
      const hit = raycast(p.cell, [p.face.x, 0, p.face.z], CURSOR_REACH, (x, y, z) => at3(x, y, z) !== EMPTY)!
      expect(hit).not.toBeNull()
      expect(hit.distance).toBeGreaterThan(2)
      expect(liquid(at3(...hit.cell))).toBe(false)
      expect(p.score).toBeGreaterThan(0.15)
      // The same ground, the same place.
      expect(digPocket(blocks)).toEqual(p)
    }
  }, 60_000)

  it('has none in solid rock or in open space', () => {
    expect(digPocket(new Uint8Array(32768).fill(1))).toBeNull()
    expect(digPocket(new Uint8Array(32768))).toBeNull()
  })
})
