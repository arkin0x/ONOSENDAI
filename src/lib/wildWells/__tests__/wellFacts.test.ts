/**
 * A wild well's facts in its details (terrain/BagCodexWells.tsx WellDetails; owner, 2026-12-27): its orbit in gibsons
 * and metres ("orbit radius in gibsons and metric"), its EFFECT ("the distance where you start getting pulled toward
 * it"), its distances in both ("we need gibsons as well as the metric for distance"), and where its HOME is.
 */
import { describe, expect, it } from 'vitest'
import { formatDistance } from 'sno-core/scale'
import { T0_MS, TIERS, stateAt, wellOf, wildKey, type WildWell } from '../wildWells'
import { ORBIT_FLAT_UNDER, effectWords, farBothWords, gibsonsWords, homeDistance, memberDistances, nearerMemberAt, orbitRadii, orbitWords, wildCentreAt, wildHomeAt } from '../watch'
import { radiusOf } from '../../gravityWell/wellRules'
import { WellField } from '../../gravityWell/wellField'
import { appliedOf } from '../../../store/useWildWells'

const NOW = T0_MS + 555_000_000_000

function wells(tier: 0 | 1 | 2, want: (w: WildWell) => boolean, n = 1): WildWell[] {
  const out: WildWell[] = []
  const sh = BigInt(TIERS[tier].n)
  for (let i = 0; i < 60000 && out.length < n; i++) {
    const w = wellOf(tier, (300_000n + BigInt(i)) << sh, 77n << sh, (400_000n + BigInt(i % 7)) << sh, 0)
    if (w && want(w)) out.push(w)
  }
  if (out.length < n) throw new Error('no well')
  return out
}

describe('its orbit, in gibsons and in metres', () => {
  it('round: its radius in gibsons (spelled out: a lone G beside a well reads as gravity), then in metres', () => {
    for (const tier of [0, 1, 2] as const) {
      const w = wells(tier, (x) => !x.pair && x.b >= x.a * ORBIT_FLAT_UNDER)[0]
      const a = Math.round(w.a)
      expect(orbitWords(w)).toBe(`${a.toLocaleString('en-US')} gibsons · ${formatDistance(BigInt(a))}`)
      expect(orbitWords(w)).toMatch(/^[\d,]+ gibsons · [\d.]+ (pm|nm|μm)$/)
    }
  })

  it('flat (short radius under 0.9 of the long): both radii, in gibsons and in metres, one unit said once', () => {
    for (const tier of [0, 1, 2] as const) {
      const w = wells(tier, (x) => !x.pair && x.b < x.a * 0.8)[0]
      const s = orbitWords(w)
      expect(s).toMatch(/^[\d,]+ × [\d,]+ gibsons · [\d.]+( (pm|nm|μm))? × [\d.]+ (pm|nm|μm)$/)
      expect(s.startsWith(`${Math.round(w.a).toLocaleString('en-US')} × ${Math.round(w.b).toLocaleString('en-US')} gibsons · `)).toBe(true)
      const [ma, mb] = [formatDistance(BigInt(Math.round(w.a))), formatDistance(BigInt(Math.round(w.b)))]
      if (ma.split(' ')[1] === mb.split(' ')[1]) expect(s.endsWith(`${ma.split(' ')[0]} × ${mb}`)).toBe(true)
      else expect(s.endsWith(`${ma} × ${mb}`)).toBe(true)
    }
    // Two units when the radii read in two: a micrometre long radius, a nanometre short one.
    expect(orbitWords({ a: 9000, b: 7000, pair: false })).toBe(`9,000 × 7,000 gibsons · ${formatDistance(9000n)} × ${formatDistance(7000n)}`)
    expect(formatDistance(9000n).split(' ')[1]).not.toBe(formatDistance(7000n).split(' ')[1])
  })

  it('a pair\'s two wells circle at half size: the orbit each travels', () => {
    const w = wells(0, (x) => x.pair)[0]
    expect(orbitRadii(w)).toEqual([w.a / 2, w.b / 2])
    // Where it actually goes: never further from the ellipse's centre than its long radius.
    const p = new Float64Array(6), v = new Float64Array(6)
    let most = 0
    for (let i = 0; i < 200; i++) { stateAt(w, NOW + (i / 200) * w.P * 1000, p, v); most = Math.max(most, Math.hypot(p[0] - w.C[0], p[1] - w.C[1], p[2] - w.C[2])) }
    expect(most).toBeLessThanOrEqual(orbitRadii(w)[0] + 1e-6)
    expect(most).toBeGreaterThan(orbitRadii(w)[1] - 1e-6)
  })
})

describe('its EFFECT: how far its pull reaches, the pull\'s own radius', () => {
  it('the radius the field pulls with, for every size, placed or wild', () => {
    const field = new WellField()
    for (const tier of [0, 1, 2] as const) {
      const w = wells(tier, (x) => !x.pair)[0]
      field.setWild(appliedOf([w]), 0)
      const i = field.slotOf(wildKey(w, 0))
      expect(i).toBeGreaterThanOrEqual(0)
      expect((field as unknown as { R: Float64Array }).R[i]).toBe(radiusOf(w.core))
      expect(radiusOf(w.core)).toBe(w.reach)
      expect(effectWords(w.core)).toBe(gibsonsWords(w.reach))
    }
    expect(effectWords(4)).toBe('128 gibsons')
    expect(effectWords(64)).toBe('2,048 gibsons')
    expect(gibsonsWords(1)).toBe('1 gibson')
  })
})

describe('its distances, in gibsons and in metres', () => {
  it('near in full, far as a power of 2, then the metres every marker says', () => {
    expect(farBothWords(8220)).toBe(`8,220 gibsons · ${formatDistance(8220n)}`)
    expect(farBothWords(1)).toBe(`1 gibson · ${formatDistance(1n)}`)
    expect(farBothWords(131072)).toBe(`131,072 gibsons · ${formatDistance(131072n)}`)
    // One past the app's plain counts (lib/terrain/starredChunk.ts PLAIN_COUNT_MAX, 2^17): as a power of 2.
    expect(farBothWords(131073)).toBe(`2^17 gibsons · ${formatDistance(131073n)}`)
    expect(farBothWords(2 ** 72)).toBe(`2^72 gibsons · ${formatDistance(2n ** 72n)}`)
    expect(farBothWords(Number.NaN)).toBe('Not known')
  })

  it('the nearer member of a pair, and its HOME where its HOME line measures to', () => {
    const w = wells(0, (x) => x.pair)[0]
    const at = { x: w.bx + 10n, y: w.by + 10n, z: w.bz + 10n }
    const d = memberDistances(w, at, NOW)
    const m = nearerMemberAt(w, at, NOW)
    expect(Math.hypot(Number(m.x - at.x), Number(m.y - at.y), Number(m.z - at.z))).toBeCloseTo(Math.min(...d), -0.5)
    const h = wildHomeAt(w)
    expect(h).toEqual(wildCentreAt(w, T0_MS))
    expect(homeDistance(w, h)).toBeLessThan(2)
  })
})
