/** wellsTry.test.ts - the two wells to try: ahead of you, in your room, over open ground, and near you (lib/ships/wellsTry.ts). */
import { describe, expect, it, vi } from 'vitest'
import { inRoom, roomBaseOf } from '../../aurora/auroraEntry'
import { radiusOf } from '../../gravityWell/wellRules'
import type { Position } from '../../space'
import { TRY_OWNER, onTryWells, setTryWells, tryWellsIn, tryWellsNear, wellsAhead } from '../wellsTry'

const BASE = 1n << 60n
const mid: Position = { x: BASE + 2048n, y: BASE + 2048n, z: BASE + 2048n }
const UP = [0, 1, 0] as const
const off = (w: { at: Position }, from = mid): number[] => [Number(w.at.x - from.x), Number(w.at.y - from.y), Number(w.at.z - from.z)]
const far = (v: number[]): number => Math.hypot(...v)

describe('two wells to try', () => {
  it('a small one ahead of the nose and a large one behind it, level with you, neither reaching you', () => {
    const [small, large] = wellsAhead(mid, 0, [0, 0, 1], UP, () => true)
    expect([small.cores, large.cores]).toEqual([1, 8])
    // Right of a nose along +Z with +Y up is -X.
    expect(off(small)).toEqual([-5, 0, 60])
    expect(off(large)).toEqual([-16, 0, 350])
    for (const w of [small, large]) expect(far(off(w))).toBeGreaterThan(radiusOf(w.cores) + 20)
    expect(TRY_OWNER).toMatch(/^[0-9a-f]{64}$/)
  })
  it('level whatever the nose does, straight up included', () => {
    for (const nose of [[0, 0.8, 0.6], [0, -1, 0], [0, 1, 0]] as const) {
      const w = wellsAhead(mid, 0, nose, UP, () => true)
      expect(off(w[0])[1]).toBe(0)
      expect(far(off(w[1]))).toBeCloseTo(Math.hypot(350, 16), -1)
    }
  })
  it('another way when the ground ahead is not open, straight ahead when none is', () => {
    const w = wellsAhead(mid, 0, [0, 0, 1], UP, (p) => p.z - mid.z < 40n)
    expect(off(w[1])[2]).toBeLessThan(40)
    expect(off(wellsAhead(mid, 0, [0, 0, 1], UP, () => false)[1])).toEqual([-16, 0, 350])
  })
  it('always in your room with the large one\'s whole reach, from any place in it', () => {
    let n = 7
    const roll = (m: number): number => (n = (n * 1103515245 + 12345) % 2147483648) % m
    for (let i = 0; i < 400; i++) {
      const at = i < 8 ? { x: BASE + (i & 1 ? 4095n : 0n), y: BASE + (i & 2 ? 4095n : 0n), z: BASE + (i & 4 ? 4095n : 0n) } : { x: BASE + BigInt(roll(4096)), y: BASE + BigInt(256 + roll(3584)), z: BASE + BigInt(roll(4096)) }
      const a = roll(360), w = wellsAhead(at, 1, [Math.cos(a), 0, Math.sin(a)], UP, () => true)
      if (i < 8) { for (const x of w) expect(inRoom(x.at, roomBaseOf(at))).toBe(true); continue }
      expect(w).toHaveLength(2)
      for (const x of w) expect(inRoom(x.at, roomBaseOf(at)) && x.plane === 1).toBe(true)
    }
  })
  it('stand where they were put while you are near, and are told when put', () => {
    const f = vi.fn(), stop = onTryWells(f)
    expect(tryWellsNear(mid, 0)).toBe(false)
    setTryWells(wellsAhead(mid, 0, [0, 0, 1], UP, () => true))
    expect(f).toHaveBeenCalledTimes(1)
    expect(tryWellsIn(roomBaseOf(mid))).toHaveLength(2)
    expect(tryWellsIn({ x: 0n, y: 0n, z: 0n })).toHaveLength(0)
    expect(tryWellsNear(mid, 0)).toBe(true)
    expect(tryWellsNear(mid, 1)).toBe(false)
    expect(tryWellsNear({ ...mid, z: mid.z + 1000n }, 0)).toBe(false)
    setTryWells([]); stop()
  })
})
