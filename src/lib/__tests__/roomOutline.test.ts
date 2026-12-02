/**
 * roomOutline.test.ts: the breath's timing, the faint VIEW line under it, and
 * which room you stand in (lib/roomOutline.ts; owner, 2026-12-02).
 */
import { describe, expect, it } from 'vitest'
import { BREATH_MS, BREATH_PEAK, VIEW_FAINT, breathAlpha, outlineAlpha, roomChipLabel, roomHere, standsIn, type OpenRoom } from '../roomOutline'

const room = (key: string, height: number, at = { x: 1000n, y: 2000n, z: 3000n }, plane = 1, name = ''): OpenRoom => ({ key, doorId: key, at, height, plane, name })

describe('the breath', () => {
  it('is one breath: nothing before or at its start, its peak halfway, nothing at its end or after', () => {
    expect(breathAlpha(-1)).toBe(0)
    expect(breathAlpha(0)).toBe(0)
    expect(breathAlpha(BREATH_MS / 2)).toBeCloseTo(BREATH_PEAK, 6)
    expect(breathAlpha(BREATH_MS)).toBe(0)
    expect(breathAlpha(BREATH_MS * 3)).toBe(0)
    expect(breathAlpha(Number.NaN)).toBe(0)
  })

  it('eases in and out the same way, rising then falling with no jump', () => {
    const q = BREATH_MS / 4
    expect(breathAlpha(q)).toBeCloseTo(breathAlpha(BREATH_MS - q), 9)
    let last = 0
    for (let t = 0; t <= BREATH_MS / 2; t += 50) {
      const a = breathAlpha(t)
      expect(a).toBeGreaterThanOrEqual(last)
      expect(a - last).toBeLessThan(0.07)
      last = a
    }
    expect(breathAlpha(30)).toBeLessThan(0.01)
  })

  it('in VIEW in the room: the faint line all the time, and a breath rises from it without dimming it', () => {
    expect(outlineAlpha(null, true)).toBe(VIEW_FAINT)
    expect(outlineAlpha(null, false)).toBe(0)
    expect(outlineAlpha(BREATH_MS / 2, true)).toBeCloseTo(BREATH_PEAK, 6)
    expect(outlineAlpha(10, true)).toBe(VIEW_FAINT)
    expect(outlineAlpha(BREATH_MS + 1, true)).toBe(VIEW_FAINT)
    expect(outlineAlpha(BREATH_MS + 1, false)).toBe(0)
    expect(VIEW_FAINT).toBeLessThan(BREATH_PEAK / 2)
  })
})

describe('the room you stand in', () => {
  it('is the innermost open room holding you, in your plane only', () => {
    const outer = room('outer', 12)
    const inner = room('inner', 6)
    const p = { x: 1001n, y: 2001n, z: 3001n }
    expect(roomHere([outer, inner], p, 1)?.key).toBe('inner')
    expect(roomHere([inner, outer], p, 1)?.key).toBe('inner')
    expect(roomHere([outer, inner], p, 0)).toBeNull()
    // Out of the inner room, still in the outer one.
    const q = { x: 1000n + 200n, y: 2000n, z: 3000n }
    expect(standsIn(q, inner.at, inner.height)).toBe(false)
    expect(roomHere([outer, inner], q, 1)?.key).toBe('outer')
    // Out of both.
    expect(roomHere([outer, inner], { x: 1n << 30n, y: 0n, z: 0n }, 1)).toBeNull()
  })

  it('names itself by its door, or only ROOM', () => {
    expect(roomChipLabel(room('a', 3, undefined, 1, 'North Door'))).toBe('ROOM · North Door')
    expect(roomChipLabel(room('a', 3))).toBe('ROOM')
  })
})
