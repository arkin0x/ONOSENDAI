import { describe, expect, it } from 'vitest'
import { HAMMER_HIT_SWINGS, HAMMER_HIT_TILTS, HIT_IMPACT_MS, HIT_MS, HIT_RAISE_MS, HIT_SWINGS, POSE_IDLE, POSE_IMPACT, POSE_WINDUP, hitBusy, hitPose, newPose, nextHit, nextHitVariant, type HammerPose, type HitClock } from '../hammerAnim'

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

describe("the Hammer's own quick hit (owner, 2026-12-26: like the Compiler's overhead smash, sped up, a different tilt each hit)", () => {
  it('has as many swings as the Compiler, each leaned its own way', () => {
    expect(HAMMER_HIT_SWINGS.length).toBe(HIT_SWINGS.length)
    expect(new Set(HAMMER_HIT_TILTS).size).toBe(HAMMER_HIT_TILTS.length)
    for (let i = 0; i < HAMMER_HIT_SWINGS.length; i++) for (let j = i + 1; j < HAMMER_HIT_SWINGS.length; j++) {
      expect(Math.abs(HAMMER_HIT_SWINGS[i].strike.roll - HAMMER_HIT_SWINGS[j].strike.roll)).toBeGreaterThan(0.2)
    }
  })

  it("is the smash's arc: from overhead and behind down to where the smash lands, only leaned", () => {
    for (const w of HAMMER_HIT_SWINGS) {
      for (const k of ['y', 'depth', 'pitch', 'yaw'] as const) {
        expect(w.raise[k]).toBeCloseTo(POSE_WINDUP[k], 6)
        expect(w.strike[k]).toBeCloseTo(POSE_IMPACT[k], 6)
      }
      expect(w.strike.x).toBeCloseTo(POSE_IMPACT.x, 6)
      const c: HitClock = { at: 0, variant: HAMMER_HIT_SWINGS.indexOf(w), from: null }
      expect(gap(hitPose(HIT_RAISE_MS, c, false, newPose(), HAMMER_HIT_SWINGS), w.raise)).toBeLessThan(1e-6)
      expect(gap(hitPose(HIT_IMPACT_MS, c, false, newPose(), HAMMER_HIT_SWINGS), w.strike)).toBeLessThan(0.08)
    }
  })

  it("is faster than the smash's swing: the whole hit is over in HIT_MS", () => {
    expect(HIT_IMPACT_MS - HIT_RAISE_MS).toBeLessThan(180)
    const c: HitClock = { at: 0, variant: 0, from: null }
    expect(gap(hitPose(HIT_MS, c, false, newPose(), HAMMER_HIT_SWINGS), POSE_IDLE)).toBeLessThan(1e-6)
  })

  it('starts and ends at rest with no jump between two milliseconds, calm or not', () => {
    for (const calm of [false, true]) for (let v = 0; v < HAMMER_HIT_SWINGS.length; v++) {
      const c: HitClock = { at: 0, variant: v, from: null }
      let prev = hitPose(0, c, calm, newPose(), HAMMER_HIT_SWINGS)
      expect(gap(prev, POSE_IDLE)).toBeLessThan(1e-6)
      for (let t = 1; t <= HIT_MS; t++) {
        const p = hitPose(t, c, calm, newPose(), HAMMER_HIT_SWINGS)
        // Its blow is a fast one: a little more per millisecond than the Compiler's, still no jump.
        expect(Math.max(...(['x', 'y', 'pitch', 'yaw', 'roll'] as const).map((k) => Math.abs(p[k] - prev[k])))).toBeLessThan(0.08)
        expect(Math.abs(p.depth - prev.depth)).toBeLessThan(0.1)
        prev = p
      }
    }
  })

  it('a hit started during another begins from where the Hammer is', () => {
    const first = nextHit(null, 0, 0, false, HAMMER_HIT_SWINGS)
    const mid = hitPose(HIT_IMPACT_MS, first, false, newPose(), HAMMER_HIT_SWINGS)
    const second = nextHit(first, HIT_IMPACT_MS, 1, false, HAMMER_HIT_SWINGS)
    expect(second.variant).not.toBe(first.variant)
    expect(gap(hitPose(HIT_IMPACT_MS, second, false, newPose(), HAMMER_HIT_SWINGS), mid)).toBeLessThan(1e-6)
  })

  it("leaves the Compiler's own swings as they were", () => {
    const c: HitClock = { at: 0, variant: 0, from: null }
    expect(gap(hitPose(HIT_RAISE_MS, c, false, newPose()), HIT_SWINGS[0].raise)).toBeLessThan(1e-6)
  })
})
