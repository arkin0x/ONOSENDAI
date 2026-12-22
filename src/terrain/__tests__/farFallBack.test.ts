/**
 * Far terrain falls back by itself on a phone whose frames stay slow (owner, 2026-12-22; terrain/farTerrain.ts
 * farFallBack, scene/renderBudget.ts DprGovernor `spent`, scene/frameDriver.tsx).
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FAR_FALL_FLOOR, FAR_REACH_PILOT, FAR_REACH_TOUCH, farFallBack, farFell, farReach, nebulaExtraLevels, onFarReach, setFarReach, startFarTerrain } from '../farTerrain'
import { DprGovernor, SLOW_WINDOWS, WINDOW_MS } from '../../scene/renderBudget'

const KEY = 'onosendai:far-terrain'
// The tests run without a browser: what the device keeps is a map here.
beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)) }, removeItem: (k: string) => { kept.delete(k) }, clear: () => kept.clear() })
})
afterEach(() => { localStorage.clear(); startFarTerrain(false, ''); vi.unstubAllGlobals() })

describe('far terrain falls back by itself', () => {
  it("a phone's default steps 8, 4, off, the nebulas' further levels with it, and nothing is kept", () => {
    startFarTerrain(true, '')
    expect(farReach()).toBe(FAR_REACH_TOUCH)
    expect(nebulaExtraLevels()).toBe(1)
    let heard = 0
    const stop = onFarReach(() => { heard++ })
    expect(farFallBack()).toBe(true)
    expect(farReach()).toBe(4)
    expect(farReach()).toBeGreaterThanOrEqual(FAR_FALL_FLOOR)
    expect(nebulaExtraLevels()).toBe(0)
    expect(farFallBack()).toBe(true)
    expect(farReach()).toBe(0)
    // Nothing left to drop.
    expect(farFallBack()).toBe(false)
    expect(heard).toBe(2)
    expect(farFell()).toBe(2)
    stop()
    expect(localStorage.getItem(KEY)).toBeNull()
    // The next visit tries the default again.
    startFarTerrain(true, '')
    expect(farReach()).toBe(FAR_REACH_TOUCH)
    expect(farFell()).toBe(0)
  })

  it("never lowers a reach the player chose: Settings, the address, or kept on the device", () => {
    startFarTerrain(true, '')
    setFarReach(16, true)
    expect(farFallBack()).toBe(false)
    expect(farReach()).toBe(16)
    startFarTerrain(true, '')
    expect(farReach()).toBe(16)
    expect(farFallBack()).toBe(false)
    localStorage.clear()
    startFarTerrain(true, '?far=8')
    expect(farFallBack()).toBe(false)
    expect(farReach()).toBe(8)
  })

  it('a default on a mouse steps the same way, should anything ever ask it to', () => {
    startFarTerrain(false, '')
    expect(farReach()).toBe(FAR_REACH_PILOT)
    expect(farFallBack()).toBe(true)
    expect(farReach()).toBe(8)
  })

  it('end to end with the governor: slow frames at the lowest ratio drop it about 6 s apart, fine frames never', () => {
    startFarTerrain(true, '')
    const g = new DprGovernor(1)
    const reaches: Array<[number, number]> = []
    let t = 0
    // The driver's own line (frameDriver.tsx).
    const frame = (every: number): void => { g.frame(t); if (g.spent && farFallBack()) { g.eased(); reaches.push([Math.round(t / 100) / 10, farReach()]) } t += every }
    while (t < 5 * SLOW_WINDOWS * WINDOW_MS) frame(45)
    expect(reaches.map((r) => r[1])).toEqual([4, 0])
    expect(reaches[0][0]).toBeGreaterThan(5)
    expect(reaches[0][0]).toBeLessThan(8)
    expect(reaches[1][0] - reaches[0][0]).toBeGreaterThan(5)
    startFarTerrain(true, '')
    const fine = new DprGovernor(1)
    for (t = 0; t < 120_000; t += 24) { fine.frame(t); expect(fine.spent).toBe(false) }
    expect(farReach()).toBe(FAR_REACH_TOUCH)
  })

  it('the driver asks for it where it reads the frames', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../scene/frameDriver.tsx'), 'utf8')
    expect(src).toContain('if (governor.spent && farFallBack()) governor.eased()')
  })
})
