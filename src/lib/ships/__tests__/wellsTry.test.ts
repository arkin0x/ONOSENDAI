/** wellsTry.test.ts - the two wells to try: ahead of you, in your room, over open ground, and near you (lib/ships/wellsTry.ts). */
import { describe, expect, it, vi } from 'vitest'
import { inRoom, roomBaseOf } from '../../aurora/auroraEntry'
import { radiusOf } from '../../gravityWell/wellRules'
import type { Position } from '../../space'
import { SAILFIN, SKIFF } from '../shipDef'
import { TRY_OWNER, TRY_WELLS, onTryWells, setTryWells, tryWellsIn, tryWellsNear, wellsAhead } from '../wellsTry'
import { flight, fly, well } from './wellFlight'

const BASE = 1n << 60n
const mid: Position = { x: BASE + 2048n, y: BASE + 2048n, z: BASE + 2048n }
const UP = [0, 1, 0] as const
// On the screen, right of a nose along +Z with +Y up is +X (as the app draws it).
const RIGHT = [1, 0, 0] as const
const off = (w: { at: Position }, from = mid): number[] => [Number(w.at.x - from.x), Number(w.at.y - from.y), Number(w.at.z - from.z)]
const far = (v: number[]): number => Math.hypot(...v)

describe('two wells to try', () => {
  it('a small one ahead of the nose and a large one behind it, level with you, neither reaching you', () => {
    const { wells: [small, large], way } = wellsAhead(mid, 0, [0, 0, 1], RIGHT, UP, () => true)!
    expect([small.cores, large.cores]).toEqual([1, 8])
    expect(off(small)).toEqual([14, 0, 60])
    expect(off(large)).toEqual([140, 0, 320])
    expect(way.map((v) => Math.round(v * 1e9))).toEqual([0, 0, 1e9])
    for (const w of [small, large]) expect(far(off(w))).toBeGreaterThan(radiusOf(w.cores) + 20)
    expect(TRY_OWNER).toMatch(/^[0-9a-f]{64}$/)
  })
  it('straight ahead, hands off, at the top step or the afterburner: thrown by both, out of both, touching neither', () => {
    // Nose along +X here, right of it -Y.
    const [small, large] = TRY_WELLS.map((w) => well(w.cores, 1, w.ahead, -w.right))
    for (const [kind, v] of [[SAILFIN, 22], [SAILFIN, 36], [SKIFF, 24], [SKIFF, 32]] as const) {
      const path = fly(flight(kind, 0, 0, 0, v), [small, large], { asked: v }, 60)
      for (const w of [small, large]) {
        const off = path.map((q) => Math.hypot(q.x - w.x, q.y - w.y, q.z - w.z)), near = Math.min(...off)
        expect(near).toBeGreaterThan(w.core + 1.9)
        expect(near).toBeLessThan(w.reach / 2)
        expect(Math.max(...path.filter((_, i) => off[i] < w.reach / 2).map((q) => q.v))).toBeGreaterThan(v + 5)
        expect(off.at(-1)).toBeGreaterThan(w.reach)
      }
    }
  })
  it('level whatever the nose does, straight up included', () => {
    for (const nose of [[0, 0.8, 0.6], [0, -1, 0], [0, 1, 0]] as const) {
      const { wells: [small, large], way } = wellsAhead(mid, 0, nose, RIGHT, UP, () => true)!
      expect(Math.abs(way[1])).toBeLessThan(1e-9)
      expect(off(small)[1]).toBe(0)
      expect(far(off(large))).toBeCloseTo(Math.hypot(320, 140), -1)
    }
  })
  it('another way when the ground ahead is not open, the first there is when none is', () => {
    expect(wellsAhead(mid, 0, [0, 0, 1], RIGHT, UP, (p) => p.z - mid.z < 40n)!.way[2]).toBeLessThan(0.2)
    expect(off(wellsAhead(mid, 0, [0, 0, 1], RIGHT, UP, () => false)!.wells[1])).toEqual([140, 0, 320])
  })
  it('two, always in your room, from any place in it, its corners too', () => {
    let n = 7
    const roll = (m: number): number => (n = (n * 1103515245 + 12345) % 2147483648) % m
    for (let i = 0; i < 400; i++) {
      const at = i < 8 ? { x: BASE + (i & 1 ? 4095n : 0n), y: BASE + (i & 2 ? 4095n : 0n), z: BASE + (i & 4 ? 4095n : 0n) } : { x: BASE + BigInt(roll(4096)), y: BASE + BigInt(roll(4096)), z: BASE + BigInt(roll(4096)) }
      const a = (roll(360) * Math.PI) / 180, { wells, way } = wellsAhead(at, 1, [Math.sin(a), 0, Math.cos(a)], [Math.cos(a), 0, -Math.sin(a)], UP, () => true)!
      expect(wells).toHaveLength(2)
      for (const x of wells) expect(inRoom(x.at, roomBaseOf(at)) && x.plane === 1).toBe(true)
      // As far along the way you are turned to, and as far aside, as the flight above has them.
      wells.forEach((x, k) => {
        const o = off(x, at), along = o[0] * way[0] + o[1] * way[1] + o[2] * way[2]
        expect(Math.abs(along - TRY_WELLS[k].ahead)).toBeLessThan(1.5)
        expect(Math.abs(Math.hypot(...o) - Math.hypot(TRY_WELLS[k].ahead, TRY_WELLS[k].right))).toBeLessThan(1.5)
      })
    }
  })
  it('stand where they were put while you are near, and are told when put', () => {
    const f = vi.fn(), stop = onTryWells(f)
    expect(tryWellsNear(mid, 0)).toBe(false)
    setTryWells(wellsAhead(mid, 0, [0, 0, 1], RIGHT, UP, () => true)!.wells)
    expect(f).toHaveBeenCalledTimes(1)
    expect(tryWellsIn(roomBaseOf(mid))).toHaveLength(2)
    expect(tryWellsIn({ x: 0n, y: 0n, z: 0n })).toHaveLength(0)
    expect(tryWellsNear(mid, 0)).toBe(true)
    expect(tryWellsNear(mid, 1)).toBe(false)
    expect(tryWellsNear({ ...mid, z: mid.z + 1000n }, 0)).toBe(false)
    setTryWells([]); stop()
  })
})
