/**
 * A wild well's tail shows where it has been (owner, 2026-12-27: "the tail on wells should show where it has been";
 * "the length of the tail currently is good"): the last twelfth of a lap behind it, from its core's edge, worked out
 * from the clock alone.
 */
import { describe, expect, it } from 'vitest'
import { stateAt, wellOf, type WildWell } from '../wildWells'
import { TAIL_POINTS, TAIL_SHARE, tailInto, tailTime } from '../tail'

const NOW = Date.UTC(2026, 11, 27, 13, 58)
const scratch = (): { p: Float64Array; v: Float64Array; q: Float64Array; qv: Float64Array } => ({ p: new Float64Array(6), v: new Float64Array(6), q: new Float64Array(6), qv: new Float64Array(6) })

function wells(tier: 0 | 1 | 2, pair: boolean, n: number): WildWell[] {
  const out: WildWell[] = []
  const sh = BigInt([12, 14, 16][tier])
  for (let i = 0; i < 40000 && out.length < n; i++) {
    const w = wellOf(tier, BigInt(1000 + i * 7) << sh, BigInt(40 + (i % 13)) << sh, BigInt(2000 + i * 3) << sh, 0)
    if (w && w.pair === pair) out.push(w)
  }
  return out
}

describe('a wild well\'s tail', () => {
  it('is a twelfth of a lap long, as it was, from now back into the past', () => {
    expect(TAIL_SHARE).toBe(1 / 12)
    expect(TAIL_POINTS).toBe(48)
    const w = wells(0, false, 1)[0]
    expect(tailTime(w, NOW, 0)).toBe(NOW)
    expect(tailTime(w, NOW, TAIL_POINTS - 1)).toBeCloseTo(NOW - (w.P * 1000) / 12, 3)
    for (let i = 1; i < TAIL_POINTS; i++) expect(tailTime(w, NOW, i)).toBeLessThan(tailTime(w, NOW, i - 1))
  })

  for (const [tier, pair] of [[0, false], [0, true], [1, false], [2, false]] as const) it(`its points are where the well was, behind its motion (${['small', 'large', 'giant'][tier]}${pair ? ', a pair' : ''})`, () => {
    for (const w of wells(tier, pair, 6)) for (const member of pair ? [0, 1] : [0]) {
      const out = new Float64Array(TAIL_POINTS * 3)
      const s = scratch()
      tailInto(w, member, NOW, w.core, out, s)
      const j = 3 * member
      const now = new Float64Array(6), vel = new Float64Array(6), was = new Float64Array(6), wv = new Float64Array(6)
      stateAt(w, NOW, now, vel)
      let outside = 0
      for (let i = 0; i < TAIL_POINTS; i++) {
        stateAt(w, tailTime(w, NOW, i), was, wv)
        const d = [was[j] - now[j], was[j + 1] - now[j + 1], was[j + 2] - now[j + 2]]
        const got = [out[3 * i], out[3 * i + 1], out[3 * i + 2]]
        const r = Math.hypot(...got)
        // Never inside the core: on its surface at most.
        expect(r).toBeGreaterThanOrEqual(w.core - 1e-6)
        if (Math.hypot(...d) >= w.core) {
          outside++
          for (let k = 0; k < 3; k++) expect(got[k]).toBeCloseTo(d[k], 6)
        }
      }
      expect(outside).toBeGreaterThan(TAIL_POINTS / 2)
      // Behind: its oldest point lies against the way it goes now, and so does the start of the line.
      const v = [vel[j], vel[j + 1], vel[j + 2]]
      const dot = (i: number): number => out[3 * i] * v[0] + out[3 * i + 1] * v[1] + out[3 * i + 2] * v[2]
      expect(dot(TAIL_POINTS - 1)).toBeLessThan(0)
      expect(dot(0)).toBeLessThan(0)
    }
  })

  it('starts at the core\'s edge: the points that would be inside the ball are on its surface where the tail leaves it', () => {
    const w = wells(0, false, 1)[0]
    const out = new Float64Array(TAIL_POINTS * 3)
    // A core as big as most of the tail: the first points are all on its surface, in one spot.
    const raw = new Float64Array(TAIL_POINTS * 3)
    tailInto(w, 0, NOW, 0, raw, scratch())
    // A hair under the 21st point's distance, so which point is the first outside never rests on a rounding tie.
    const big = Math.hypot(raw[60], raw[61], raw[62]) * (1 - 1e-9)
    tailInto(w, 0, NOW, big, out, scratch())
    expect(Math.hypot(out[0], out[1], out[2])).toBeCloseTo(big, 6)
    // On the surface toward the first point outside it, where the line goes on from.
    let f = 0
    while (Math.hypot(raw[3 * f], raw[3 * f + 1], raw[3 * f + 2]) < big) f++
    const df = Math.hypot(raw[3 * f], raw[3 * f + 1], raw[3 * f + 2])
    for (let k = 0; k < 3; k++) expect(out[k]).toBeCloseTo((raw[3 * f + k] / df) * big, 6)
    for (let i = 1; i < 20; i++) for (let k = 0; k < 3; k++) expect(out[3 * i + k]).toBeCloseTo(out[k], 9)
    expect(Math.hypot(out[3 * 21], out[3 * 21 + 1], out[3 * 21 + 2])).toBeGreaterThan(big)
  })

  it('right on the first frame after a long time away: worked out from the time asked, nothing kept from before', () => {
    const w = wells(0, false, 1)[0]
    const s = scratch()
    const a = new Float64Array(TAIL_POINTS * 3), b = new Float64Array(TAIL_POINTS * 3), fresh = new Float64Array(TAIL_POINTS * 3)
    tailInto(w, 0, NOW, w.core, a, s)
    const later = NOW + 29 * 60_000
    tailInto(w, 0, later, w.core, b, s)
    tailInto(w, 0, later, w.core, fresh, scratch())
    expect([...b]).toEqual([...fresh])
    expect([...b]).not.toEqual([...a])
  })
})
