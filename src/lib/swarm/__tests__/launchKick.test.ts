/**
 * launchKick.test.ts - the view's kick at each launch (owner, 2026-12-17): a small kick up and toward the launcher's
 * side, dying away; at 20 a second the kicks add up under a cap with a beat still in them, never a blur.
 */

import { describe, expect, it } from 'vitest'
import { KICK_CAP_DEG, KICK_TUNING, KickLog, kickAt, kickShape } from '../launchKick'
import { LAUNCH_EVERY_MS } from '../swarmRules'

const DEG = Math.PI / 180

describe('the launch kick', () => {
  it('nothing launched: no kick', () => {
    expect(kickAt(new KickLog(), 1000)).toEqual({ pitch: 0, yaw: 0, live: false })
  })

  it('one launch: a quick kick up, a fraction of a degree, toward its side, gone in well under a second', () => {
    const log = new KickLog()
    log.note(1000, 1)
    let peak = 0, peakAt = 0
    for (let t = 1000; t < 1400; t += 2) { const k = kickAt(log, t); if (k.pitch > peak) { peak = k.pitch; peakAt = t - 1000 } }
    expect(peak).toBeGreaterThan(0.05 * DEG)
    expect(peak).toBeLessThan(KICK_TUNING.kickDeg * DEG)
    expect(peakAt).toBeLessThan(60)
    expect(kickAt(log, 1040).yaw).toBeGreaterThan(0)
    log.note(1500, -1)
    expect(kickAt(log, 1540).yaw).toBeLessThan(0)
    expect(kickAt(log, 1500 + 6 * KICK_TUNING.kickDecayMs + 1).live).toBe(false)
    expect(kickShape(-1, 80)).toBe(0)
  })

  it('20 a second for 3 s: never past the cap, and each launch still a beat in it', () => {
    const log = new KickLog()
    let most = 0, side = 1 as 1 | -1
    const seen: number[] = []
    for (let t = 0; t < 3000; t += LAUNCH_EVERY_MS) {
      log.note(t, side); side = side === 1 ? -1 : 1
      for (let d = 0; d < LAUNCH_EVERY_MS; d += 5) {
        const k = kickAt(log, t + d)
        most = Math.max(most, k.pitch)
        expect(Math.abs(k.yaw)).toBeLessThanOrEqual(0.5 * KICK_CAP_DEG * DEG + 1e-9)
        if (t >= 2000) seen.push(k.pitch)
      }
    }
    expect(most).toBeLessThanOrEqual(KICK_CAP_DEG * DEG)
    // The beat: the pitch moves within each 50 ms by a visible share, not flattened to a constant.
    const lo = Math.min(...seen), hi = Math.max(...seen)
    expect(hi - lo).toBeGreaterThan(0.03 * DEG)
  })

  it('a kick of 0 degrees is still', () => {
    const log = new KickLog()
    log.note(0, 1)
    expect(kickAt(log, 20, { kickDeg: 0, kickDecayMs: 80 }).pitch).toBe(0)
  })
})
