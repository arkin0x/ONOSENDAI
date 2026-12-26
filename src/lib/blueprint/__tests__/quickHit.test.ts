import { describe, expect, it } from 'vitest'
import { HIT_IMPACT_MS, HIT_MS, HIT_SWINGS, POSE_IDLE, hitBusy, hitPose, newPose, nextHit, nextHitVariant, type HammerPose, type HitClock } from '../hammerAnim'

const KEYS = ['x', 'y', 'depth', 'pitch', 'yaw', 'roll'] as const
const gap = (a: HammerPose, b: HammerPose): number => Math.max(...KEYS.map((k) => Math.abs(a[k] - b[k])))

describe('the quick hit', () => {
  it('has a small set of swings, each its own', () => {
    expect(HIT_SWINGS.length).toBeGreaterThanOrEqual(3)
    for (let i = 0; i < HIT_SWINGS.length; i++) for (let j = i + 1; j < HIT_SWINGS.length; j++) {
      expect(gap(HIT_SWINGS[i].raise, HIT_SWINGS[j].raise)).toBeGreaterThan(0.05)
    }
  })

  it('never repeats the last swing, and comes to every one', () => {
    const seen = new Set<number>()
    let last = -1
    for (let n = 0; n < 400; n++) {
      const v = nextHitVariant(last)
      expect(v).not.toBe(last)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(HIT_SWINGS.length)
      seen.add(v)
      last = v
    }
    expect(seen.size).toBe(HIT_SWINGS.length)
  })

  it('lands before it ends, and is over after HIT_MS', () => {
    expect(HIT_IMPACT_MS).toBeGreaterThan(0)
    expect(HIT_IMPACT_MS).toBeLessThan(HIT_MS)
    const c: HitClock = { at: 1000, variant: 0, from: null }
    expect(hitBusy(1000 + HIT_MS - 1, c)).toBe(true)
    expect(hitBusy(1000 + HIT_MS + 1, c)).toBe(false)
  })

  it('starts where the tool rests and ends there, with no snap in between, for every swing, calm or not', () => {
    for (const calm of [false, true]) for (let v = 0; v < HIT_SWINGS.length; v++) {
      const c: HitClock = { at: 0, variant: v, from: null }
      const start = hitPose(0, c, calm, newPose())
      expect(gap(start, POSE_IDLE)).toBeLessThan(1e-6)
      const end = hitPose(HIT_MS, c, calm, newPose())
      expect(gap(end, POSE_IDLE)).toBeLessThan(1e-6)
      let prev = start
      for (let t = 1; t <= HIT_MS; t++) {
        const p = hitPose(t, c, calm, newPose())
        // At most a few hundredths of a screen, or of a radian, between two milliseconds; depth, in tool lengths, a tenth.
        expect(Math.max(...(['x', 'y', 'pitch', 'yaw', 'roll'] as const).map((k) => Math.abs(p[k] - prev[k])))).toBeLessThan(0.05)
        expect(Math.abs(p.depth - prev.depth)).toBeLessThan(0.1)
        prev = p
      }
    }
  })

  it('a hit started during another begins from where the tool is, never from the corner', () => {
    const first = nextHit(null, 0, 0)
    const mid = hitPose(HIT_IMPACT_MS, first, false, newPose())
    const second = nextHit(first, HIT_IMPACT_MS, 1)
    expect(second.variant).not.toBe(first.variant)
    expect(gap(hitPose(HIT_IMPACT_MS, second, false, newPose()), mid)).toBeLessThan(1e-6)
  })

  it('a hit after the last one ended starts from rest', () => {
    const first = nextHit(null, 0, 0)
    const second = nextHit(first, HIT_MS + 50, 1)
    expect(second.from).toBeNull()
  })

  it('with reduced motion it stays close to rest', () => {
    for (let v = 0; v < HIT_SWINGS.length; v++) {
      const c: HitClock = { at: 0, variant: v, from: null }
      for (let t = 0; t <= HIT_MS; t += 10) expect(gap(hitPose(t, c, true, newPose()), POSE_IDLE)).toBeLessThan(0.35)
    }
  })
})
