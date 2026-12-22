/**
 * wells.test.ts - a well turns a ship and lends it speed (lib/ships/wells.ts), flown by itself (wellFlight.ts).
 */
import { describe, expect, it } from 'vitest'
import { WALK_GRAVITY } from '../../../store/walkGravity'
import { falloff, radiusOf, coreRadiusOf } from '../../gravityWell/wellRules'
import { EMPTY_CRAWL, burned } from '../fuel'
import { SAILFIN, SHIP_KINDS, SKIFF, type ShipKind } from '../shipDef'
import { HULL, LENT_SHARE, PULL_MOST, PULL_SHARE, TURN_MAX, WELL_G, land, lend, pullAt, pullOf, swing, turnBy, type ShipWell } from '../wells'
import { SUB, flight, fly, speedOf, well, type Flight, type Hands, type Seen } from './wellFlight'

const far = (f: Flight): number => Math.hypot(f.p[0], f.p[1], f.p[2])
const near = (seen: readonly Seen[], w: ShipWell): number => Math.min(...seen.map((s) => Math.hypot(s.x - w.x, s.y - w.y, s.z - w.z)))
const peak = (seen: readonly Seen[]): number => Math.max(...seen.map((s) => s.v))
/** A pass begun at the well's edge, a straight course missing its centre by `aim`. */
const pass = (k: ShipKind, w: ShipWell, asked: number, aim: number, frame = SUB): { f: Flight; seen: Seen[] } => {
  const f = flight(k, -Math.sqrt(w.reach ** 2 - aim ** 2) - 1, aim, 0, asked)
  return { f, seen: fly(f, [w], { asked }, 120, { frame, until: (s) => far(s) > w.reach + 2 }) }
}
const swung = (f: Flight): number => (Math.atan2(f.v[1], f.v[0]) * 180) / Math.PI
/** A hand that turns the nose straight out from the origin, 0.3 s late and 120 degrees a second at most. */
const outward = (asked: number, empty = false): ((f: Flight) => Hands) => {
  const late: number[] = []
  return (f) => {
    const off = Math.atan2(f.p[1], f.p[0]) - Math.atan2(f.nose[1], f.nose[0])
    late.push(Math.atan2(Math.sin(off), Math.cos(off)))
    const e = late[Math.max(0, late.length - 19)]
    return { asked, empty, steer: Math.max(-2.1, Math.min(2.1, e * 2.5)) }
  }
}

describe('the pull', () => {
  it('is WALK\'s own falloff and gravity, by the ship\'s share and size', () => {
    expect(WELL_G).toBe(WALK_GRAVITY)
    for (const cores of [1, 2, 4, 8, 16, 32]) {
      const w = well(cores)
      expect([w.reach, w.core]).toEqual([radiusOf(cores), coreRadiusOf(cores)])
      for (const d of [0.5, cores, cores * 5, cores * 31.9, cores * 32, cores * 40]) {
        expect(pullOf(w, d)).toBeCloseTo((WELL_G * PULL_SHARE * falloff(d, cores)) / Math.sqrt(cores), 9)
      }
    }
  })

  it('of any number of wells together is never past WALK\'s 1 g', () => {
    const out = new Float64Array(3)
    pullAt(Float64Array.of(40, 0, 0), Array.from({ length: 64 }, () => well(32, 2)), out)
    expect(Math.hypot(...out)).toBeCloseTo(PULL_MOST, 9)
  })
})

describe('a pass', () => {
  it('fast: bent a little, thrown past the afterburner\'s own speed, and back to it within seconds', () => {
    const { f, seen } = pass(SKIFF, well(8), SKIFF.burn, 77)
    expect(peak(seen)).toBeGreaterThan(75)
    expect(swung(f)).toBeLessThan(-10)
    fly(f, [], { asked: SKIFF.burn }, 6)
    expect(speedOf(f)).toBeLessThan(SKIFF.burn + 1)
  })

  it('slow: swung much further than fast, and nearly twice its throttle\'s speed', () => {
    const slow = pass(SKIFF, well(8), 24, 100), fast = pass(SKIFF, well(8), 64, 100)
    expect(Math.abs(swung(slow.f))).toBeGreaterThan(3 * Math.abs(swung(fast.f)))
    expect(peak(slow.seen)).toBeGreaterThan(44)
  })

  it('never slower than the throttle asks, never past half the afterburner more, in any pass of any ship', () => {
    for (const k of SHIP_KINDS) for (const cores of [1, 4, 32]) for (const strength of [0.5, 2]) for (const asked of [k.steps[1], k.burn]) for (const aim of [0, 0.2, 0.6]) {
      const { seen } = pass(k, well(cores, strength), asked, aim * 32 * cores)
      expect(Math.min(...seen.map((s) => s.v))).toBeGreaterThan(asked - 0.01)
      expect(peak(seen)).toBeLessThanOrEqual(asked + LENT_SHARE * k.burn + 1e-6)
    }
  })

  it('straight at the middle: round the core in one curve, its speed kept, never inside, never at a stop', () => {
    for (const k of SHIP_KINDS) for (const cores of [1, 8, 32]) for (const strength of [1, 2]) for (const asked of [k.steps[1], k.steps[3], k.burn]) {
      const w = well(cores, strength)
      const { seen } = pass(k, w, asked, 0)
      expect(near(seen, w)).toBeGreaterThanOrEqual(cores + HULL - 1e-6)
      // No step changes its speed by more than its own engine and brakes could.
      for (let i = 1; i < seen.length; i++) expect(Math.abs(seen[i].v - seen[i - 1].v)).toBeLessThan(k.decel * SUB + 0.05)
      expect(Math.min(...seen.map((s) => s.v))).toBeGreaterThan(asked - 0.01)
    }
  })

  it('a nose held into the core by hand is slowed as it nears and held at the surface', () => {
    const w = well(8)
    const f = flight(SKIFF, -200, 0, 0, 64)
    const seen = fly(f, [w], (s) => {
      const off = Math.atan2(-s.p[1], -s.p[0]) - Math.atan2(s.nose[1], s.nose[0])
      return { asked: 64, steer: Math.max(-12, Math.min(12, Math.atan2(Math.sin(off), Math.cos(off)) * 20)) }
    }, 12)
    expect(near(seen, w)).toBeGreaterThanOrEqual(w.core + HULL - 1e-6)
    let worst = 0
    for (let i = 1; i < seen.length; i++) worst = Math.max(worst, seen[i - 1].v - seen[i].v)
    expect(worst).toBeLessThan(12)
    // Turned out, it leaves.
    fly(f, [w], outward(16), 60, { until: (s) => far(s) > w.reach })
    expect(far(f)).toBeGreaterThan(w.reach)
  })

  it('a thruster into a core sets it down softly', () => {
    const p = Float64Array.of(0, 0, 14), v = Float64Array.of(0, 0, -12)
    let held = false
    let before = 12
    for (let i = 0; i < 120; i++) {
      p[2] += v[2] * SUB
      held = land(p, v, [well(8)], SKIFF)
      expect(before + v[2]).toBeLessThan(2.5)
      before = -v[2]
      if (held) break
    }
    expect(p[2]).toBeGreaterThanOrEqual(10 - 1e-9)
    expect(p[2]).toBeLessThan(10.2)
  })
})

describe('two wells at once', () => {
  it('midway between two alike, neither turns it; off the middle, the nearer one does', () => {
    const pair = [well(8, 1, 0, 150), well(8, 1, 0, -150)]
    const mid = flight(SKIFF, -300, 0, 0, 32)
    fly(mid, pair, { asked: 32 }, 15)
    expect(Math.abs(mid.p[1])).toBeLessThan(1e-6)
    const off = flight(SKIFF, -300, 30, 0, 32)
    fly(off, pair, { asked: 32 }, 8)
    expect(off.p[1]).toBeGreaterThan(30)
  })

  it('cores that overlap are both kept out of', () => {
    const pair = [well(8, 2, 0, 6), well(8, 2, 0, -6)]
    for (const y of [0, 0.01, 3, -9]) for (const roll of [0, 1, Math.PI / 2]) {
      const f = flight(SKIFF, -150, y, 0, 64)
      turnBy(Float64Array.of(roll, 0, 0), f.up)
      const seen = fly(f, pair, { asked: 64 }, 6)
      for (const w of pair) expect(near(seen, w)).toBeGreaterThan(w.core + HULL - 0.01)
      expect(Math.min(...seen.map((s) => s.v))).toBeGreaterThan(30)
    }
  })

  it('64 of the largest in one tangle: never past the cap, and nothing that is not a number', () => {
    const many = Array.from({ length: 64 }, (_, i) => well(32, 2, 1500 * Math.sin(i * 12.9898), 1500 * Math.sin(i * 78.233), 300 * Math.sin(i * 37.719)))
    const f = flight(SKIFF, 0, 0, 0, 64)
    for (const s of fly(f, many, { asked: 64 }, 120)) {
      expect(Number.isFinite(s.x + s.y + s.z + s.v)).toBe(true)
      expect(s.v).toBeLessThanOrEqual(96 + 1e-6)
    }
  })
})

describe('circles and the way out', () => {
  it('a large well catches a cruising ship with nobody at the controls, and lends a circle nothing for ever', () => {
    const { f, seen } = pass(SKIFF, well(32), 24, 512)
    expect(seen[seen.length - 1].t).toBeGreaterThan(119)
    expect(far(f)).toBeLessThan(300)
    expect(f.ride.lent).toBeLessThan(1)
  })

  it('steering out always works, at the slowest step, from beside the core of any well, even many on one spot', () => {
    for (const k of SHIP_KINDS) for (const wells of [[well(1, 2)], [well(8)], [well(32, 2)], Array.from({ length: 64 }, () => well(32, 2))]) {
      const w = wells[0]
      const f = flight(k, w.core + HULL + 1, 0, 90, k.steps[1])
      fly(f, wells, outward(k.steps[1]), 120, { until: (s) => far(s) > w.reach })
      expect(far(f)).toBeGreaterThan(w.reach)
    }
  })

  it('the throttle at zero stops it beside any well in under a second and a half, and it never drifts', () => {
    const w = well(32, 2)
    const f = flight(SKIFF, -300, 60, 0, 64)
    fly(f, [w], { asked: 64 }, 3)
    expect(speedOf(f)).toBeGreaterThan(75)
    fly(f, [w], { asked: 0 }, 1.5)
    expect(speedOf(f)).toBeLessThan(1e-9)
    expect(f.ride.lent).toBe(0)
    const at = [...f.p]
    fly(f, [w], { asked: 0 }, 600)
    f.p.forEach((c, i) => expect(c).toBeCloseTo(at[i], 9))
  })

  it('an empty tank: carried round and out by a small well, and steered out of the largest at a crawl', () => {
    const small = well(1, 2)
    const f = flight(SAILFIN, -31, 4, 0, EMPTY_CRAWL)
    const seen = fly(f, [small], { asked: 22, empty: true }, 60, { until: (s) => far(s) > small.reach })
    expect(far(f)).toBeGreaterThan(small.reach)
    expect(peak(seen)).toBeGreaterThan(EMPTY_CRAWL + 3)
    expect(near(seen, small)).toBeGreaterThanOrEqual(small.core + HULL - 1e-6)
    for (const w of [well(8, 2), well(32, 2)]) {
      const g = flight(SAILFIN, w.core + HULL, 0, 90, 0)
      fly(g, [w], outward(22, true), 240, { until: (s) => far(s) > w.reach })
      expect(far(g)).toBeGreaterThan(w.reach)
    }
  })

  it('what a well lends costs no fuel: a slingshot burns what the same seconds of cruising do', () => {
    const { seen } = pass(SAILFIN, well(8), 22, 77)
    let thrown = 0
    for (let i = 1; i < seen.length; i++) thrown += burned(SUB, seen[i - 1].v, seen[i].v, 22, SAILFIN.decel)
    expect(peak(seen)).toBeGreaterThan(38)
    expect(thrown).toBeCloseTo((seen.length - 1) * burned(SUB, 22, 22, 22, SAILFIN.decel), 3)
  })
})

describe('frames', () => {
  it('20 and 60 frames a second and the longest frame WALK takes give one path; a frozen page loses time, not the way', () => {
    for (const [w, asked, aim] of [[well(1), 32, 11], [well(8), 32, 100], [well(8), 24, 0]] as const) {
      const end = (frame: number): Float64Array => {
        const f = flight(SKIFF, -w.reach, aim, 0, asked)
        fly(f, [w], { asked }, 6, { frame })
        return f.p
      }
      const smooth = end(SUB)
      for (const frame of [1 / 20, 0.25]) expect(Math.hypot(...end(frame).map((c, i) => c - smooth[i]))).toBeLessThan(0.01)
      const f = flight(SKIFF, -w.reach, aim, 0, asked)
      const seen = fly(f, [w], { asked }, 100, { frame: 2 })
      expect(near(seen, w)).toBeGreaterThanOrEqual(w.core + HULL - 1e-6)
    }
  })

  it('finer steps than 60 a second end within a gibson of it after a whole slingshot', () => {
    const end = (frame: number): Float64Array => {
      const f = flight(SKIFF, -230, 100, 0, 32)
      fly(f, [well(8)], { asked: 32 }, 14, { frame })
      return f.p
    }
    const fine = end(1 / 480)
    for (const frame of [1 / 60, 1 / 120]) expect(Math.hypot(...end(frame).map((c, i) => c - fine[i]))).toBeLessThan(1)
  })

  it('one step a second long, or a number that is none, still turns no more than it may and stays a number', () => {
    const turn = new Float64Array(3), up = Float64Array.of(0, 0, 1)
    const ask = { nose: Float64Array.of(1, 0, 0), up, asked: 16, low: 16, burn: 64, decel: 64 }
    swing(Float64Array.of(0, 20, 0), Float64Array.of(16, 0, 0), [well(8, 2)], ask, 1, turn)
    expect(Math.hypot(...turn)).toBeLessThanOrEqual(TURN_MAX + 1e-9)
    const ride = { lent: NaN }
    lend(ride, Float64Array.of(0, 20, 0), Float64Array.of(16, 0, 0), [well(8, 2)], ask, 1)
    expect(ride.lent).toBeGreaterThanOrEqual(0)
    swing(Float64Array.of(NaN, 0, 0), Float64Array.of(16, 0, 0), [well(8, 2)], ask, SUB, turn)
    expect([...turn]).toEqual([0, 0, 0])
    // At the very middle of a core, as a well placed on you: put out of it, along something.
    const p = Float64Array.of(0, 0, 0)
    expect(land(p, new Float64Array(3), [well(8)], SKIFF)).toBe(true)
    expect(Math.hypot(...p)).toBeCloseTo(8 + HULL, 9)
  })
})

describe('the turn', () => {
  it('turns the nose, the up and the way it goes as one, and leaves them square', () => {
    const f = flight(SKIFF, -200, 60, 0, 32, 40)
    fly(f, [well(8)], { asked: 32 }, 10)
    expect(Math.hypot(...f.nose)).toBeCloseTo(1, 6)
    expect(f.nose[0] * f.up[0] + f.nose[1] * f.up[1] + f.nose[2] * f.up[2]).toBeCloseTo(0, 6)
    const v = speedOf(f)
    expect((f.v[0] * f.nose[0] + f.v[1] * f.nose[1] + f.v[2] * f.nose[2]) / v).toBeCloseTo(1, 3)
    const a = Float64Array.of(1, 0, 0)
    turnBy(Float64Array.of(0, 0, Math.PI / 2), a)
    expect([a[0], a[1], a[2]].map((c) => Math.round(c * 1e9) / 1e9)).toEqual([0, 1, 0])
  })
})
