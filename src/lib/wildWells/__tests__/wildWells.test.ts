/**
 * wildWells.test.ts - the wild wells' math (lib/wildWells/wildWells.ts) against the prototype it was ported from
 * (ideation/wild-wells/wildWells.mjs, fixtures/prototype-vectors.json) and the plan's numbers (WILD-WELLS-PLAN.md):
 * the byte map, the one-step position and its exact velocity, the odds and what terrain does to them, the 27 regions,
 * and how many a Sailfin meets in an hour.
 */
import { describe, expect, it } from 'vitest'
import { hexToBytes } from '@noble/hashes/utils.js'
import proto from './fixtures/prototype-vectors.json'
import deck from './fixtures/deck-vectors.json'
import { SIGHT, T0_MS, TIERS, digestOf, elementsOf, regionKey, regionsAround, rollOf, stateAt, thresholdOf, wellOf, wellsNear, type KReader, type WildWell } from '../wildWells'

const p = new Float64Array(6)
const v = new Float64Array(6)
const q = new Float64Array(6)
const qv = new Float64Array(6)

describe('the prototype, ported', () => {
  it('reads the same elements from the same digest, every byte of the map', () => {
    expect(proto.cases.length).toBeGreaterThanOrEqual(18)
    for (const c of proto.cases) {
      const e = elementsOf(c.tier, hexToBytes(c.digest))
      for (const [k, want] of Object.entries(c.elements)) {
        const got = (e as unknown as Record<string, unknown>)[k]
        if (Array.isArray(want)) (want as number[]).forEach((x, i) => expect((got as number[])[i]).toBeCloseTo(x, 12))
        else if (typeof want === 'number') expect(got as number).toBeCloseTo(want, 12)
        else expect(got).toBe(want)
      }
    }
  })

  it('puts each well where the prototype does, and moves it as fast, at every time given (pairs: both members)', () => {
    for (const c of proto.cases) {
      const e = elementsOf(c.tier, hexToBytes(c.digest))
      for (const s of c.states) {
        stateAt(e, s.t, p, v)
        for (let i = 0; i < 6; i++) {
          expect(p[i]).toBeCloseTo(s.p[i], 9)
          expect(v[i]).toBeCloseTo(s.vel[i], 9)
        }
      }
    }
  })
})

describe('the build\'s own vectors (DECK-0013, the V1 name: coord_bytes and terrain K)', () => {
  it('rolls, reads and places each region as the vectors say', () => {
    for (const c of deck.cases) {
      const [bx, by, bz] = c.base.map(BigInt)
      const d = digestOf(TIERS[c.tier].n, bx, by, bz, c.plane as 0 | 1)
      expect(Buffer.from(d).toString('hex')).toBe(c.digest)
      expect(rollOf(d)).toBe(c.roll)
      const w = wellOf(c.tier, bx, by, bz, c.plane as 0 | 1)
      if (c.well === null) { expect(w).toBeNull(); continue }
      expect(w).not.toBeNull()
      expect(w!.reach).toBe(c.well.reach)
      expect(w!.pair).toBe(c.well.pair)
      expect(w!.hardness).toBe(c.hardness)
      for (const s of c.states!) {
        stateAt(w!, s.t, p, v)
        for (let i = 0; i < 6; i++) { expect(p[i]).toBeCloseTo(s.p[i], 9); expect(v[i]).toBeCloseTo(s.vel[i], 9) }
      }
    }
  })
})

/** Wells found along a line of regions of each size: real hashes, real terrain. */
function sampleWells(perTier: number): WildWell[] {
  const out: WildWell[] = []
  for (let t = 0; t < 3; t++) {
    const n = BigInt(TIERS[t].n)
    for (let i = 0, got = 0; got < perTier && i < perTier * 40; i++) {
      const w = wellOf(t, (5_000_000n + BigInt(i)) << n, 77n << n, (9_000_000n + BigInt(i % 13)) << n, 0)
      if (w) { out.push(w); got++ }
    }
  }
  return out
}

describe('how they move', () => {
  const wells = sampleWells(60)
  const now = Date.UTC(2026, 11, 26, 12)

  it('its velocity is the exact derivative of its position: within 0.001 gibsons a second of a millisecond\'s difference', () => {
    let worst = 0
    for (const w of wells) for (let k = 0; k < 40; k++) {
      const t = now + k * 977_000
      stateAt(w, t, p, v)
      stateAt(w, t + 1, q, qv)
      for (let i = 0; i < 6; i++) worst = Math.max(worst, Math.abs((q[i] - p[i]) * 1000 - v[i]))
    }
    expect(worst).toBeLessThan(1e-3)
  })

  it('never leaves its region, core and all, members of a pair too', () => {
    for (const w of wells) {
      const side = 2 ** w.n
      // The nearest any point comes to a wall, gathered first and checked once a well (a check per point is slow).
      let lo = Infinity, hi = -Infinity
      for (let k = 0; k < 200; k++) {
        stateAt(w, now + k * 3_141_000, p, v)
        for (let i = 0; i < 6; i++) { if (p[i] < lo) lo = p[i]; if (p[i] > hi) hi = p[i] }
      }
      expect(lo - w.core).toBeGreaterThanOrEqual(0)
      expect(hi + w.core).toBeLessThanOrEqual(side)
    }
  })

  it('keeps to the plan\'s speeds and laps for each size, and to within 30 degrees of level', () => {
    const most = [7.5, 4.5, 2.8]
    for (const w of wells) {
      for (let k = 0; k < 50; k++) { stateAt(w, now + k * 1_000_003, p, v); expect(Math.hypot(v[0], v[1], v[2])).toBeLessThan(most[w.tier]) }
      const lapMin = w.P / 60
      const [lo, hi] = [[4, 54], [26, 4.7 * 60], [2.8 * 60, 28.5 * 60]][w.tier]
      expect(lapMin).toBeGreaterThan(lo)
      expect(lapMin).toBeLessThan(hi)
      expect(w.tilt).toBeLessThanOrEqual(Math.PI / 6 + 1e-12)
      expect(w.core).toBe(w.reach / 32)
    }
  })

  it('a pair swings round each other: the two always opposite across the ellipse\'s centre', () => {
    const pairs = wells.filter((w) => w.pair)
    expect(pairs.length).toBeGreaterThan(0)
    for (const w of pairs) {
      stateAt(w, now, p, v)
      for (let i = 0; i < 3; i++) { expect((p[i] + p[3 + i]) / 2).toBeCloseTo(w.C[i], 9); expect(v[i] + v[3 + i]).toBeCloseTo(0, 9) }
    }
  })

  it('has turned since the genesis block: at time zero it is at its phase on an unturned ellipse', () => {
    const w = wells[0]
    stateAt(w, T0_MS, p, v)
    const th = w.sense * 2 * Math.PI * w.phase
    const k = w.pair ? 0.5 : 1
    for (let i = 0; i < 3; i++) expect(p[i]).toBeCloseTo(w.C[i] + w.a * k * Math.cos(th) * w.U0[i] + w.b * k * Math.sin(th) * w.V0[i], 6)
  })
})

describe('the odds', () => {
  /** Shares of regions holding a well, over `count` regions of `tier`, with terrain K given. */
  function share(tier: number, count: number, k?: KReader): { wells: number; pairs: number } {
    const n = BigInt(TIERS[tier].n)
    let wells = 0, pairs = 0
    for (let i = 0; i < count; i++) {
      const w = wellOf(tier, (7_000_000n + BigInt(i)) << n, 31n << n, 12n << n, 1, k)
      if (w) { wells++; if (w.pair) pairs++ }
    }
    return { wells: wells / count, pairs: wells ? pairs / wells : 0 }
  }
  const K8 = (): number => 8
  const K0 = (): number => 0
  const K14 = (): number => 14

  it('on ordinary ground: one small and one large region in 8, one giant region in 4; one small or large well in 8 a pair, giants alone', () => {
    const s = share(0, 6000, K8), l = share(1, 6000, K8), g = share(2, 6000, K8)
    expect(s.wells).toBeGreaterThan(0.11); expect(s.wells).toBeLessThan(0.14)
    expect(l.wells).toBeGreaterThan(0.11); expect(l.wells).toBeLessThan(0.14)
    expect(g.wells).toBeGreaterThan(0.23); expect(g.wells).toBeLessThan(0.27)
    expect(s.pairs).toBeGreaterThan(0.08); expect(s.pairs).toBeLessThan(0.17)
    expect(g.pairs).toBe(0)
  })

  it('terrain raises the odds of small and large wells (2x at hardness 5 and 6, 4x at 7 and 8) and never lowers them; giants ignore it', () => {
    expect(share(0, 4000, K14).wells / share(0, 4000, K8).wells).toBeGreaterThan(1.8)
    expect(share(0, 4000, K0).wells / share(0, 4000, K8).wells).toBeGreaterThan(3.6)
    expect(share(1, 4000, K0).wells).toBeGreaterThan(0.45)
    expect(share(2, 3000, K0).wells).toBe(share(2, 3000, K8).wells)
    for (let h = 0; h <= 8; h++) expect(thresholdOf(0, h)).toBeGreaterThanOrEqual(thresholdOf(0, 0))
  })

  it('a region the roll rules out at every hardness reads no terrain at all', () => {
    let asked = 0
    const k: KReader = () => { asked++; return 8 }
    const n = BigInt(TIERS[0].n)
    let none = 0
    for (let i = 0; i < 400; i++) {
      const before = asked
      const d = digestOf(12, (3_000_000n + BigInt(i)) << n, 5n << n, 5n << n, 0)
      wellOf(0, (3_000_000n + BigInt(i)) << n, 5n << n, 5n << n, 0, k)
      if (rollOf(d) >= thresholdOf(0, 8)) { none++; expect(asked).toBe(before) }
    }
    expect(none).toBeGreaterThan(150)
  })
})

describe('finding them', () => {
  it('the 27 regions of each size round you hold every well that can reach you or be seen across a region', () => {
    const now = Date.UTC(2026, 11, 26, 18)
    const at = { x: (9_000_123n << 12n) + 77n, y: (44n << 16n) + 1234n, z: (5_000_321n << 12n) + 4000n }
    const near = new Set(wellsNear(at.x, at.y, at.z, 0).map((w) => w.id))
    // Every well of the 125 regions round the point, for each size: any that reaches the point is among the 27's.
    for (const T of TIERS) {
      const s = BigInt(T.n)
      for (let i = -2n; i <= 2n; i++) for (let j = -2n; j <= 2n; j++) for (let l = -2n; l <= 2n; l++) {
        const w = wellOf(T.tier, ((at.x >> s) + i) << s, ((at.y >> s) + j) << s, ((at.z >> s) + l) << s, 0)
        if (!w) continue
        stateAt(w, now, p, v)
        for (let m = 0; m < (w.pair ? 2 : 1); m++) {
          const d = Math.hypot(Number(w.bx - at.x) + p[3 * m], Number(w.by - at.y) + p[3 * m + 1], Number(w.bz - at.z) + p[3 * m + 2])
          if (d < w.reach || d < 2 ** T.n) expect(near.has(w.id)).toBe(true)
        }
      }
    }
    expect(regionsAround(at.x, at.y, at.z)).toHaveLength(81)
  })

  it('a lookup is due exactly when you cross into another region of some size', () => {
    const a = regionKey(4096n * 7n + 4095n, 100n, 100n, 0)
    expect(regionKey(4096n * 7n + 1n, 100n, 100n, 0)).toBe(a)
    expect(regionKey(4096n * 8n, 100n, 100n, 0)).not.toBe(a)
    expect(regionKey(4096n * 7n + 1n, 100n, 100n, 1)).not.toBe(a)
  })
})

describe('how many a Sailfin meets (the plan: about 2 small an hour, a large every 2.5 hours, a giant every 4)', () => {
  it('flying straight at cruise, 22 gibsons a second, for 12 flights of 6 hours', () => {
    const now = Date.UTC(2026, 11, 25, 12)
    const runs = 12, hours = 6, step = 20, speed = 22
    const seen = [0, 0, 0]
    for (let k = 0; k < runs; k++) {
      let rng = 17 + k * 7919
      const r = (): number => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648)
      let x = 2 ** 40 * (1 + r()), y = 2 ** 40 * (1 + r()), z = 2 ** 40 * (1 + r())
      const th = r() * 6.283, ph = (r() - 0.5) * 2
      const dir = [Math.cos(th) * Math.cos(ph), Math.sin(ph), Math.sin(th) * Math.cos(ph)]
      const met = [new Set<string>(), new Set<string>(), new Set<string>()]
      let ws: WildWell[] = []
      let last = ''
      for (let s = 0; s < hours * 3600; s += step) {
        const gx = BigInt(Math.floor(x)), gy = BigInt(Math.floor(y)), gz = BigInt(Math.floor(z))
        const key = regionKey(gx, gy, gz, 0)
        if (key !== last) { ws = wellsNear(gx, gy, gz, 0); last = key }
        for (const w of ws) {
          stateAt(w, now + s * 1000, p, v)
          for (let m = 0; m < (w.pair ? 2 : 1); m++) {
            const d = Math.hypot(Number(w.bx - gx) + p[3 * m] - (x % 1), Number(w.by - gy) + p[3 * m + 1] - (y % 1), Number(w.bz - gz) + p[3 * m + 2] - (z % 1))
            if (d < SIGHT[w.tier]) met[w.tier].add(w.id)
          }
        }
        x += dir[0] * speed * step; y += dir[1] * speed * step; z += dir[2] * speed * step
      }
      for (let i = 0; i < 3; i++) seen[i] += met[i].size / hours / runs
    }
    expect(seen[0]).toBeGreaterThan(1.4); expect(seen[0]).toBeLessThan(2.8)
    expect(seen[1]).toBeGreaterThan(0.2); expect(seen[1]).toBeLessThan(0.8)
    expect(seen[2]).toBeGreaterThan(0.1); expect(seen[2]).toBeLessThan(0.5)
  }, 30_000)
})
