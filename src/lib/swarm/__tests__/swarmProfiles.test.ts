/**
 * swarmProfiles.test.ts - SCATTER and FOCUS (owner, 2026-12-18): their numbers, the choice kept on the device, SCATTER
 * the first time; and the chips' place over the hotbar, clear of the controls there.
 */

import { beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
  }
}
import { DEFAULT_TUNING } from '../swarmFlight'
import { PROFILE_KEY, SWARM_PROFILES, keptProfile, otherProfile, useSwarmProfile } from '../swarmProfiles'
import { CHIPS_GAP, placeChips } from '../../../terrain/SwarmProfileChips'

beforeEach(() => { localStorage.removeItem(PROFILE_KEY); useSwarmProfile.setState({ active: 'scatter' }) })

describe('the two profiles', () => {
  it('SCATTER: 8 cells, every 50 ms, 0.4 s flight base, the wide swing and hard whip, wilder than the old defaults', () => {
    const s = SWARM_PROFILES.scatter
    expect([s.scatter, s.fireEveryMs, s.tuning.flightBase, s.tuning.sweep, s.tuning.exponent]).toEqual([8, 50, 0.4, 0.6, 1.6])
    expect(s.tuning.flightBase).toBeGreaterThan(DEFAULT_TUNING.flightBase)
    expect(s.tuning.angleChaos).toBeGreaterThanOrEqual(DEFAULT_TUNING.angleChaos)
    expect(s.tuning.wobble).toBeGreaterThanOrEqual(DEFAULT_TUNING.wobble)
  })

  it('FOCUS: 2 cells, every 150 ms, narrow and directed (barely a swing, no whip), little angle chaos, wobble or jitter', () => {
    const f = SWARM_PROFILES.focus, s = SWARM_PROFILES.scatter
    expect([f.scatter, f.fireEveryMs, f.tuning.sweep, f.tuning.exponent]).toEqual([2, 150, 0.05, 1])
    expect(f.tuning.sweep).toBeLessThan(s.tuning.sweep / 10)
    expect(f.tuning.exponent).toBeLessThan(s.tuning.exponent - 0.5)
    for (const k of ['angleChaos', 'lengthChaos', 'wobble', 'approach', 'wobbleGrowth', 'correction'] as const) expect(f.tuning[k]).toBeLessThan(s.tuning[k] * 0.3)
  })
})

describe('the choice', () => {
  it('SCATTER the first time, or when what is kept is not a profile', () => {
    expect(keptProfile()).toBe('scatter')
    localStorage.setItem(PROFILE_KEY, 'nonsense')
    expect(keptProfile()).toBe('scatter')
  })

  it('kept until the other is chosen', () => {
    useSwarmProfile.getState().choose('focus')
    expect(useSwarmProfile.getState().active).toBe('focus')
    expect(keptProfile()).toBe('focus')
    useSwarmProfile.getState().choose(otherProfile('focus'))
    expect(useSwarmProfile.getState().active).toBe('scatter')
    expect(keptProfile()).toBe('scatter')
  })
})

describe('the chips over the hotbar', () => {
  const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })

  it('centred just over the bar when nothing is there (a desktop)', () => {
    const bar = box(488, 784, 952, 832)
    const at = placeChips(bar, [], 176, 34, 1440)
    expect(at.top).toBe(784 - CHIPS_GAP - 34)
    expect(at.left).toBe(Math.round(720 - 88))
  })

  it('on a phone, slid along the bar clear of the MOVE stick, the action keys and JUMP; never off the screen', () => {
    // 390x844: the bar 6..384 from 745; the stick to 136 down to 711, PLACE 192..246 from 683, JUMP and DOWN higher.
    const bar = box(6, 745, 384, 793)
    const avoid = [box(0, 492, 136, 711), box(192, 683, 246, 737), box(254, 584, 318, 648), box(324, 612, 376, 664)]
    // The two chips as drawn on a phone, about 120 px across: the room right of PLACE, over the bar.
    const w = 120, h = 34
    const at = placeChips(bar, avoid, w, h, 390)
    expect(at.top).toBe(745 - CHIPS_GAP - h)
    const me = box(at.left, at.top, at.left + w, at.top + h)
    for (const r of avoid) expect(me.left < r.right && r.left < me.right && me.top < r.bottom && r.top < me.bottom).toBe(false)
    expect(at.left).toBeGreaterThanOrEqual(4)
    expect(at.left + w).toBeLessThanOrEqual(386)
    expect(me.bottom).toBeLessThanOrEqual(745)
  })
})
