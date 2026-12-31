/**
 * watch.test.ts - the wild wells you WATCH (lib/wildWells/watch.ts): the record, a well named by its id and worked out
 * again, which wells reach you, how far one has drifted, its HOME, and its ORBIT, HOME round to HOME.
 */
import { describe, expect, it } from 'vitest'
import { T0_MS, TIERS, stateAt, wellOf, type WildWell } from '../wildWells'
import {
  DISTANCE_NOT_KNOWN, DRIFT_GIBSONS_UNDER, NO_WILD_WATCH, driftBetween, driftWords, farWords, homeDistance, isWildId, memberDistances, orbitPoints, readWildWatch, wildCentreAt, wildCyclical, wildCycleS,
  wildHomeOffset, wildKeysOf, wildSizeWords, wildWellOfId, wildWellsHere, withWildWatch, withoutWildWatch, writeWildWatch,
} from '../watch'

/** The first wild wells of a size found from a corner, as many as asked. */
function found(tier: 0 | 1, count: number, pair?: boolean): WildWell[] {
  const out: WildWell[] = []
  const n = BigInt(TIERS[tier].n)
  for (let i = 0; i < 40000 && out.length < count; i++) {
    const w = wellOf(tier, (100_000n + BigInt(i)) << n, 90n << n, (200_000n + BigInt(i % 11)) << n, 0)
    if (w && (pair === undefined || w.pair === pair)) out.push(w)
  }
  expect(out.length).toBe(count)
  return out
}

describe('the record: device-local, an id and a mark each', () => {
  const [w] = found(0, 1)
  it('a well\'s id is one, anything else is not', () => {
    expect(isWildId(w.id)).toBe(true)
    expect(isWildId(`near:${w.id}@1,2,3`)).toBe(false)
    expect(isWildId('13:1,2,3:0')).toBe(false)
    expect(isWildId('12:1,2,3:2')).toBe(false)
  })
  it('watched and unwatched, the first mark kept, read back as written, junk read as nothing', () => {
    const r1 = withWildWatch(NO_WILD_WATCH, w.id, { at: 5, block: 900 })
    expect(withWildWatch(r1, w.id, { at: 9, block: 901 }).watched[w.id]).toEqual({ at: 5, block: 900, name: 'v1' })
    expect(withWildWatch(r1, 'nope', { at: 9, block: 1 })).toBe(r1)
    expect(readWildWatch(writeWildWatch(r1))).toEqual(r1)
    expect(withoutWildWatch(r1, w.id).watched).toEqual({})
    for (const junk of [null, '', '{', '[]', '{"watched":3}', JSON.stringify({ watched: { nope: { at: 1, block: 1 } } })]) expect(readWildWatch(junk)).toEqual(NO_WILD_WATCH)
    expect(readWildWatch(JSON.stringify({ watched: { [w.id]: { at: 7 } } })).watched[w.id]).toEqual({ at: 7, block: -1 })
  })
})

describe('a watched well is followed by its id, never a place', () => {
  const wells = [...found(0, 3, false), ...found(0, 1, true), ...found(1, 1)]
  it('the id gives the very same well again', () => {
    for (const w of wells) expect(wildWellOfId(w.id)).toEqual(w)
    // A region with no well (CYBERSPACE_WILD_WELL_V1; under the draft name it was 12:1,2,3:0).
    expect(wildWellOfId('12:1,2,4:0')).toBeNull()
  })
  it('reaches you within its reach of either core, not past it, and only in its plane', () => {
    const t = T0_MS + 123_456_789
    for (const w of wells) {
      const at = wildCentreAt(w, t)
      expect(Math.min(...memberDistances(w, at, t))).toBeLessThan(2)
      expect(wildWellsHere([w], at, w.plane, t)).toEqual([w])
      expect(wildWellsHere([w], at, w.plane === 0 ? 1 : 0, t)).toEqual([])
      const far = { ...at, x: at.x + BigInt(Math.ceil(w.reach + (w.pair ? w.a : 0) + 4)) }
      expect(wildWellsHere([w], far, w.plane, t)).toEqual([])
      expect(wildKeysOf(w)).toHaveLength(w.pair ? 2 : 1)
    }
  })
  it('how far it has drifted: nothing at once, as far as its centre went', () => {
    const w = wells[0]
    const t0 = T0_MS + 1_000_000_000
    expect(driftBetween(w, t0, t0)).toBe(0)
    const p = new Float64Array(6), v = new Float64Array(6), q = new Float64Array(6)
    stateAt(w, t0, p, v); stateAt(w, t0 + 30_000, q, v)
    expect(driftBetween(w, t0, t0 + 30_000)).toBeCloseTo(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), 9)
    expect(driftBetween(w, t0, t0 + 30_000)).toBeGreaterThan(0)
  })
  it('says its size in words', () => {
    expect(wildSizeWords({ tier: 0, pair: false })).toBe('Small')
    expect(wildSizeWords({ tier: 1, pair: true })).toBe('Large pair')
  })
})

describe('HOME, and the ORBIT round to it', () => {
  const wells = [...found(0, 4), ...found(1, 2)]
  it('every well comes back HOME after a turn of its ellipse, a whole number of laps (the draft: Pp = P (6 + n))', () => {
    for (const w of wells) {
      expect(wildCyclical(w)).toBe(true)
      const laps = wildCycleS(w) / w.P
      expect(laps).toBeGreaterThanOrEqual(6)
      expect(laps).toBeLessThanOrEqual(20)
      const home = wildHomeOffset(w)
      const p = new Float64Array(6), v = new Float64Array(6)
      for (const k of [1, 2, 7]) {
        stateAt(w, T0_MS + k * wildCycleS(w) * 1000, p, v)
        expect(Math.hypot(p[0] - home[0], p[1] - home[1], p[2] - home[2])).toBeLessThan(1e-6)
      }
    }
  })
  it('the ORBIT starts and ends at HOME, and passes where the well is now', () => {
    for (const w of wells) {
      const now = T0_MS + 987_654_321
      const pts = orbitPoints(w, now)
      const n = pts.length / 3
      const home = wildHomeOffset(w)
      expect([pts[0], pts[1], pts[2]].map((x, k) => Math.abs(x - home[k]) < 1e-6)).toEqual([true, true, true])
      expect([pts[n * 3 - 3], pts[n * 3 - 2], pts[n * 3 - 1]].map((x, k) => Math.abs(x - home[k]) < 1e-6)).toEqual([true, true, true])
      const p = new Float64Array(6), v = new Float64Array(6)
      stateAt(w, now, p, v)
      let nearest = Infinity
      for (let i = 0; i < n; i++) nearest = Math.min(nearest, Math.hypot(pts[i * 3] - p[0], pts[i * 3 + 1] - p[1], pts[i * 3 + 2] - p[2]))
      // A lap in 96 points: never further from the line than a step of it.
      expect(nearest).toBeLessThan((2 * Math.PI * w.a) / 96)
    }
  })
  it('how far HOME is from you', () => {
    const w = wells[0]
    const h = wildHomeOffset(w)
    const at = { x: w.bx + BigInt(Math.floor(h[0])), y: w.by + BigInt(Math.floor(h[1])), z: w.bz + BigInt(Math.floor(h[2])) }
    expect(homeDistance(w, at)).toBeLessThan(2)
    expect(homeDistance(w, { ...at, y: at.y + 100n })).toBeGreaterThan(98)
  })
})

describe('distances in the WELLS row: short at any distance, never cut off', () => {
  it('how far, as every marker says it: "1230 AU", never a long count of gibsons', () => {
    expect(farWords(1583895360352689300000000)).toBe('1230 AU')
    expect(farWords(2 ** 85)).toBe('30100 AU')
    expect(farWords(1e12)).toBe('116 m')
    expect(farWords(28)).toBe('3.26 nm')
    expect(farWords(0)).toBe('0')
    for (const g of [1, 7, 999, 123_456, 1e9, 1e15, 1e20, 1e24, 2 ** 85, 2 ** 90]) expect(farWords(g).length).toBeLessThanOrEqual(10)
  })
  it('how far it drifted: gibsons while near, then as the markers say it', () => {
    expect(driftWords(0)).toBe('0 gibsons')
    expect(driftWords(1)).toBe('1 gibson')
    expect(driftWords(28.4)).toBe('28 gibsons')
    expect(driftWords(DRIFT_GIBSONS_UNDER - 1)).toBe('99,999 gibsons')
    expect(driftWords(DRIFT_GIBSONS_UNDER)).toBe(farWords(DRIFT_GIBSONS_UNDER))
    expect(driftWords(1e20)).toBe('0.0778 AU')
  })
  it('a distance that is not a number says it is not known, and never stops the row drawing', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(farWords(bad)).toBe(DISTANCE_NOT_KNOWN)
      expect(driftWords(bad)).toBe(DISTANCE_NOT_KNOWN)
    }
    expect(DISTANCE_NOT_KNOWN).toBe('Not known')
  })
})
