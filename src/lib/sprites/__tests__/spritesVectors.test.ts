/**
 * Every DECK-0011 vector of the residents, byte for byte (the travellers' are travellers.test.ts): constants, the empty region, each
 * resident's digest and genome, homes, step digests, candidates, targets,
 * centres at four wall times, sightings and the hold (decks/sprites-vectors.json).
 */

import { bytesToHex } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { kAt } from '../../terrain/generate'
import { CANDIDATES, CLASS_MAX, CLASS_MIN, FRAC, HABITAT, LAG, LIGHTS, ODDS_SHIFT, RESIDENT_DOMAIN, SEASON, STEP_DOMAIN } from '../constants'
import { parseSpriteId, spriteOfId } from '../id'
import { homeAt, MtpBook, positionAt, targetAt, targetWork } from '../motion'
import { maxThreshold, residentDigest, residentOf, rollOf, type Resident } from '../resident'
import { sightCheck, spritesInSight } from '../sight'
import { hash, MTP_FLOOR, spriteVectors as V, time } from './spritesFixture'

const dec = new TextDecoder()
const noK = (): number => { throw new Error('K was read') }

/** "67+30452/65536" per axis, as the vectors write a position in gibsons. */
const gibsons = (s: Resident, P: number[]): string[] => [s.bx, s.by, s.bz].map((b, a) => `${b + BigInt(Math.floor(P[a] / 65536))}+${P[a] % 65536}/65536`)

const spriteOf = (v: { class: number; base: number[]; plane: 0 | 1 }): Resident => {
  const s = residentOf(v.class, BigInt(v.base[0]), BigInt(v.base[1]), BigInt(v.base[2]), v.plane)
  if (!s) throw new Error(`no resident for ${v.class} ${v.base}`)
  return s
}

describe('DECK-0011 vectors: constants', () => {
  it('match §2', () => {
    const c = V.constants
    expect(dec.decode(RESIDENT_DOMAIN)).toBe(c.RESIDENT_DOMAIN)
    expect(dec.decode(STEP_DOMAIN)).toBe(c.STEP_DOMAIN)
    expect([CLASS_MIN, CLASS_MAX, FRAC, LAG, SEASON, CANDIDATES]).toEqual([c.CLASS_MIN, c.CLASS_MAX, c.FRAC, c.LAG, c.SEASON, c.CANDIDATES])
    expect(ODDS_SHIFT).toBe(c.ODDS_SHIFT)
    expect(HABITAT).toEqual(c.HABITAT)
    expect(LIGHTS).toEqual(c.LIGHTS)
  })

  it('the embedded blocks have no equal median times past', () => {
    const m = new MtpBook(time)
    const ties: number[] = []
    for (let h = MTP_FLOOR + 1; h <= 970619; h++) if (m.get(h) === m.get(h - 1)) ties.push(h)
    expect(ties).toEqual(V.mtp_ties)
  })
})

describe('DECK-0011 vectors: residents (§3, §4)', () => {
  it('no resident: the roll fails before any K is read', () => {
    const nr = V.no_resident
    const d = residentDigest(nr.class, BigInt(nr.base[0]), BigInt(nr.base[1]), BigInt(nr.base[2]), nr.plane)
    expect(rollOf(d)).toBe(nr.roll)
    expect(maxThreshold(nr.class)).toBe(nr.max_threshold)
    expect(residentOf(nr.class, BigInt(nr.base[0]), BigInt(nr.base[1]), BigInt(nr.base[2]), nr.plane, noK)).toBeNull()
  })

  for (const v of V.sprites) {
    it(`class ${v.class} at ${v.base.join(',')}: digest, roll, habitat and genome`, () => {
      const s = spriteOf(v)
      expect(s.id).toBe(v.id)
      expect(bytesToHex(s.digest)).toBe(v.digest)
      expect(s.roll).toBe(v.roll)
      expect(s.threshold).toBe(v.threshold)
      expect(s.habitatK).toBe(v.habitat_K)
      expect(s.hardness).toBe(v.hardness)
      expect(s.side).toBe(v.side)
      expect(s.lights).toBe(v.lights)
      expect(s.reachQ).toBe(v.reach_q)
      expect(s.pref).toBe(v.pref)
      expect(s.size).toBe(v.size)
      expect(s.amp).toEqual(v.amp)
      expect(s.phase).toEqual(v.phase)
      expect(s.freq).toEqual(v.freq)
      expect(s.lineage).toBe(v.lineage)
      // The id names the sprite: parsed back, the same region and the same resident.
      const ref = parseSpriteId(v.id)
      expect(ref).toEqual({ n: v.class, bx: BigInt(v.base[0]), by: BigInt(v.base[1]), bz: BigInt(v.base[2]), plane: v.plane })
      expect(spriteOfId(v.id)?.digest).toEqual(s.digest)
    })
  }

  it('the slab scans find the same first resident after the same number of regions', () => {
    // sprites-reference.py main(): x first (64 regions a row), then y, along the z = 0 slab of plane 0, until the first resident.
    // The walks are up to 6 million regions: the reference checks them, and here each resident is the vectors' own
    // (checked above) and the regions just before it hold none of its kind.
    const slab = (n: number, i: number): [bigint, bigint, bigint] => {
      const side = 1n << BigInt(n)
      return [BigInt(i % 64) * side, BigInt(Math.floor(i / 64)) * side, 0n]
    }
    expect(Object.keys(V.scan).length).toBe(4)
    for (const [walk, checked] of Object.entries(V.scan) as [string, number][]) {
      const n = Number(walk[0])
      const nebula = walk.endsWith('nebula')
      const v = V.sprites.find((x: { class: number; hardness: number }) => x.class === n && x.hardness >= 5 === nebula)
      expect(slab(n, checked - 1).map(Number)).toEqual(v.base)
      for (let i = checked - 20_000; i < checked - 1; i++) { const s = residentOf(n, ...slab(n, i), 0); if (s) expect(s.hardness >= 5).toBe(!nebula) }
    }
  }, 60_000)

  it('§11: the class-3 sprite is a pale drifter', () => {
    const s = spriteOf(V.sprites[1])
    expect([s.family, s.side, s.habitatK]).toEqual(['drifter', 'pale', 5])
  })

  it('the odds are 2^-(n + 17), 32 and 256 times that in nebulas (ruling 15)', () => {
    for (const v of V.sprites) expect(v.threshold).toBe(HABITAT[v.hardness] * 2 ** (32 - v.class - 17))
    expect(maxThreshold(3)).toBe(2 ** 20)
    expect(() => residentOf(5, 0n, 0n, 0n, 0)).toThrow()
    expect(1 / V.expected.residents.reduce((a: number, r: { chunks_per_sprite: number }) => a + 1 / r.chunks_per_sprite, 0)).toBeCloseTo(V.expected.chunks_per_resident, 6)
  })
})

describe('DECK-0011 vectors: targets (§5.2, §5.3)', () => {
  for (const v of V.sprites) {
    it(`class ${v.class}: home, step digest, candidates and T(h) at blocks 970,500 to 970,503`, () => {
      const s = spriteOf(v)
      for (const t of v.targets) {
        expect(hash(t.height)).toBe(t.block_hash)
        expect(homeAt(s, t.height)).toEqual(t.home)
        const w = targetWork(s, t.height, t.block_hash)
        expect(bytesToHex(w.step)).toBe(t.step_digest)
        expect(w.home).toEqual(t.home)
        expect(w.candidates.map((c) => ({ v: c.v, t: c.t, K: c.K, score: c.score }))).toEqual(t.candidates)
        expect(w.chosen).toBe(t.chosen)
        expect(w.T).toEqual(t.T)
        // The short path (class 3 reads no K) gives the same target.
        expect(targetAt(s, t.height, t.block_hash)).toEqual(t.T)
        expect(gibsons(s, w.T)).toEqual(t.T_gibsons)
      }
    })
  }
})

describe('DECK-0011 vectors: centres and sightings (§5.4 to §5.6, §8.1)', () => {
  const CLOCK = 970600
  for (const v of V.sprites) {
    it(`class ${v.class}: centre at four wall times, reader at clock 970,600`, () => {
      const s = spriteOf(v)
      const mtp = new MtpBook(time)
      for (const p of v.positions) {
        const got = positionAt(s, p.t_ms, CLOCK, time, hash, kAt, mtp, MTP_FLOOR)
        expect(got).not.toBeNull()
        expect({ k: got!.k, k_lo: got!.kLo, hold: got!.hold, mtp_k: got!.m0 / 1000, mtp_k1: got!.m1! / 1000, f16: got!.f16, e16: got!.e16, A: got!.A, B: got!.B, P: got!.P })
          .toEqual({ k: p.k, k_lo: p.k_lo, hold: p.hold, mtp_k: p.mtp_k, mtp_k1: p.mtp_k1, f16: p.f16, e16: p.e16, A: p.A, B: p.B, P: p.P })
        expect(gibsons(s, got!.P)).toEqual(p.P_gibsons)
      }
    })

    it(`class ${v.class}: three sighting checks`, () => {
      const s = spriteOf(v)
      const P = v.positions[1].P
      for (const c of v.sightings) {
        const at = { x: BigInt(c.action_C[0]), y: BigInt(c.action_C[1]), z: BigInt(c.action_C[2]) }
        const got = sightCheck(s, P, at, c.plane)
        expect(got.inSight).toBe(c.in_sight)
        if (c.delta_units) expect(got.delta).toEqual(c.delta_units)
        // And through the whole §7 query at the action's time: the sprite is found exactly when it is in sight.
        const seen = spritesInSight(at, c.plane, c.t_ms, CLOCK, time, hash, undefined, MTP_FLOOR)
        expect(seen).not.toBeNull()
        expect(seen!.some((x) => x.sprite.id === s.id)).toBe(c.in_sight)
      }
    })
  }

  it('the hold: a reader whose clock is too low rests the sprite where the last glide ended', () => {
    const h = V.hold_example
    const s = spriteOfId(h.sprite)!
    const got = positionAt(s, h.t_ms, h.clock, time, hash, kAt, new MtpBook(time), MTP_FLOOR)
    expect({ k: got!.k, k_lo: got!.kLo, hold: got!.hold, f16: got!.f16, e16: got!.e16, A: got!.A, B: got!.B, P: got!.P })
      .toEqual({ k: h.k, k_lo: h.k_lo, hold: h.hold, f16: h.f16, e16: h.e16, A: h.A, B: h.B, P: h.P })
  })
})
