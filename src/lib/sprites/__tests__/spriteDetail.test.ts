/**
 * spriteDetail.test.ts - a sprite's card, from its id (lib/sprites/detail.ts):
 * every value the engine's own for the DECK-0011 vectors
 * (decks/sprites-vectors.json), the words for its family, class, range and
 * ground, how far it is from a reader, and what is left unsaid while the
 * reader lacks the headers.
 */
import { bytesToHex } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { HABITAT } from '../constants'
import { spriteClassName, spriteDetail, spriteFamilyName, spriteGroundName, spriteRangeWords, spriteShortName, type SpriteDetailCtx } from '../detail'
import { spriteOfId } from '../id'
import { homeAt, positionAt, targetWork } from '../motion'
import { rhoOf } from '../resident'
import { sightCheck } from '../sight'
import { hash, spriteVectors as V, time } from './spritesFixture'

/** The vectors' reader: clock 970,600. */
const CLOCK = 970600
const ctx = (wallMs: number, over: Partial<SpriteDetailCtx> = {}): SpriteDetailCtx => ({ wallMs, clock: CLOCK, time, hash, ...over })

describe('spriteDetail: the engine\'s own values, for every vector sprite', () => {
  for (const v of V.sprites) {
    it(`class ${v.class} at ${v.base.join(', ')}: identity, ground and genome`, () => {
      const d = spriteDetail(v.id, null, ctx(v.positions[0].t_ms))!
      const s = spriteOfId(v.id)!
      expect(d.id).toBe(v.id)
      expect(d.sprite).toEqual(s)
      expect([d.cls, d.range, d.plane]).toEqual([v.class, 2 ** v.class, v.plane])
      expect([d.base.x, d.base.y, d.base.z]).toEqual(v.base.map((n: number) => BigInt(n)))
      const half = BigInt(2 ** (v.class - 1))
      expect([d.middle.x, d.middle.y, d.middle.z]).toEqual(v.base.map((n: number) => BigInt(n) + half))
      expect(`${d.coord}:${d.cls}`).toBe(v.id)
      expect(d.digest).toBe(v.digest)
      expect([d.ground.roll, d.ground.threshold, d.ground.k, d.ground.hardness]).toEqual([v.roll, v.threshold, v.habitat_K, v.hardness])
      expect(d.ground.multiplier).toBe(HABITAT[v.hardness])
      expect(d.ground.oneIn * d.ground.multiplier).toBe(2 ** v.class)
      // The threshold is the odds: threshold / 2^32 = 1 / oneIn.
      expect(v.threshold / 2 ** 32).toBe(1 / d.ground.oneIn)
      expect([d.side, d.lights, d.size]).toEqual([v.side, v.lights, v.size])
      expect(d.body).toBe(rhoOf(s))
      expect([s.reachQ, s.pref, s.lineage]).toEqual([v.reach_q, v.pref, v.lineage])
      expect([s.amp, s.phase, s.freq]).toEqual([v.amp, v.phase, v.freq])
      expect(d.name).toBe(spriteFamilyName(s.family))
      expect(d.className).toBe(spriteClassName(v.class))
      expect(d.rangeWords).toBe(spriteRangeWords(v.class))
      expect(d.ground.name).toBe(spriteGroundName(v.hardness))
    })

    it(`class ${v.class}: where it is at each of the vectors' wall times, its block, its home and its step`, () => {
      const s = spriteOfId(v.id)!
      for (const p of v.positions) {
        const d = spriteDetail(v.id, null, ctx(p.t_ms))!
        expect(d.now).not.toBe(null)
        expect(d.now!.units).toEqual(p.P)
        expect(d.now!.block).toBe(p.k)
        expect(d.now!.state).toBe(p.hold ? 'hold' : 'glide')
        expect(d.now!.along).toBe(p.e16 / 65536)
        expect([d.now!.at.x, d.now!.at.y, d.now!.at.z]).toEqual(p.P.map((u: number, a: number) => BigInt(v.base[a] + Math.floor(u / 65536))))
        // The engine's own, asked the same way.
        expect(d.now!.units).toEqual(positionAt(s, p.t_ms, CLOCK, time, hash)!.P)
        expect(d.home).toEqual({ block: p.k, units: homeAt(s, p.k), at: d.home!.at })
        const w = targetWork(s, p.k, hash(p.k)!)
        expect(d.step).toEqual({ block: p.k, hash: hash(p.k), digest: bytesToHex(w.step), chosen: w.chosen, target: w.T, at: d.step!.at })
        // Gliding, it is heading to this step's target.
        if (!p.hold) expect(d.step!.target).toEqual(p.B)
      }
    })

    it(`class ${v.class}: how far from a reader, and whether in sight (the vectors' sightings)`, () => {
      const s = spriteOfId(v.id)!
      for (const g of v.sightings) {
        const at = { position: { x: BigInt(g.action_C[0]), y: BigInt(g.action_C[1]), z: BigInt(g.action_C[2]) }, plane: g.plane as 0 | 1 }
        const d = spriteDetail(v.id, at, ctx(g.t_ms))!
        if (g.plane !== v.plane) { expect(d.away).toBe(null); continue }
        expect(d.away!.inSight).toBe(g.in_sight)
        expect(d.away!.inSight).toBe(sightCheck(s, d.now!.units, at.position, at.plane).inSight)
        const c = d.now!.at
        const each = [at.position.x - c.x, at.position.y - c.y, at.position.z - c.z].map((n) => (n < 0n ? -n : n))
        expect(d.away!.gibsons).toBe(each.reduce((a, b) => (a > b ? a : b)))
      }
    })
  }
})

describe('spriteDetail: the single values DECK-0011 §11 prints', () => {
  const ID = '0000000000000000000000000000000000000000000000000000000000200000:3'

  it('the class-3 drifter at (64, 0, 0) in dataspace', () => {
    const d = spriteDetail(ID, { position: { x: 67n, y: 3n, z: 5n }, plane: 0 }, ctx(1791502986000))!
    expect(d.digest).toBe('15dfb60dd086abffc553878e2ef342f8b814e6a4ac8cd6a0a6bf40dc2263c7da')
    expect([d.name, d.family, d.cls, d.className, d.range, d.rangeWords]).toEqual(['Drifter', 'drifter', 3, 'Homebody', 8, '1 cube'])
    expect(d.ground).toEqual({ k: 9, hardness: 1, name: 'ordinary ground', multiplier: 1, oneIn: 8, roll: 366982669, threshold: 536870912 })
    expect([d.side, d.lights, d.sprite.reachQ, d.sprite.pref, d.sprite.lineage]).toEqual(['pale', 13, 195, 0, 166])
    expect([d.sprite.amp, d.sprite.phase, d.sprite.freq]).toEqual([[197, 83, 135], [110, 1794, 1176], [1, 1, 1]])
    // At 1791502986000 ms: k = 970520, e = 7060, centre [225841, 250981, 356649].
    expect(d.now).toEqual({ state: 'glide', block: 970520, units: [225841, 250981, 356649], at: { x: 67n, y: 3n, z: 5n }, along: 7060 / 65536 })
    // The reader at (67, 3, 5) stands in its gibson: no gibsons away, and in sight.
    expect(d.away).toEqual({ gibsons: 0n, inSight: true })
    // (76, 3, 5) is 9 gibsons off on x, past the 8 a homebody is seen from.
    expect(spriteDetail(ID, { position: { x: 76n, y: 3n, z: 5n }, plane: 0 }, ctx(1791502986000))!.away).toEqual({ gibsons: 9n, inSight: false })
    // Ideaspace is another plane: no distance.
    expect(spriteDetail(ID, { position: { x: 67n, y: 3n, z: 5n }, plane: 1 }, ctx(1791502986000))!.away).toBe(null)
  })

  it('its home at block 970,500 is the one §11 prints (the same homeAt the card reads)', () => {
    expect(homeAt(spriteOfId(ID)!, 970500)).toEqual([291417, 303884, 254345])
  })

  it('a hold: a reader at clock 970,560 rests it where its last glide ended', () => {
    const h = V.hold_example
    expect([h.sprite, h.clock, h.P]).toEqual([ID, 970560, [357531, 208705, 240892]])
    const d = spriteDetail(h.sprite, null, { wallMs: h.t_ms, clock: h.clock, time, hash })!
    expect(d.now).toEqual({ state: 'hold', block: 970560, units: h.P, at: { x: 69n, y: 3n, z: 3n }, along: 0 })
  })
})

describe('spriteDetail: what it will not say', () => {
  const ID = '0000000000000000000000000000000000000000000000000000000000200000:3'

  it('an id that is not one, or that names an empty region: null', () => {
    expect(spriteDetail('nonsense', null, ctx(1791502986000))).toBe(null)
    expect(spriteDetail(`${'0'.repeat(64)}:3`, null, ctx(1791502986000))).toBe(null)
    expect(spriteDetail(`${'0'.repeat(64)}:2`, null, ctx(1791502986000))).toBe(null)
  })

  it('no clock yet, or a header missing: who it is still, where it is not yet', () => {
    for (const c of [ctx(1791502986000, { clock: null }), ctx(1791502986000, { time: () => undefined }), ctx(1791502986000, { hash: () => undefined })]) {
      const d = spriteDetail(ID, { position: { x: 67n, y: 3n, z: 5n }, plane: 0 }, c)!
      expect([d.name, d.cls, d.ground.k]).toEqual(['Drifter', 3, 9])
      expect([d.now, d.home, d.step, d.away]).toEqual([null, null, null, null])
    }
  })
})

describe('the words', () => {
  it('families, as the DECK names them, and short for a chip', () => {
    expect((['drifter', 'nebula', 'core'] as const).map(spriteFamilyName)).toEqual(['Drifter', 'Nebula flock', 'Core sprite'])
    expect((['drifter', 'nebula', 'core'] as const).map(spriteShortName)).toEqual(['Drifter sprite', 'Nebula sprite', 'Core sprite'])
  })

  it('classes: a homebody keeps to its cube, a legend crosses 1,024 chunks', () => {
    expect([3, 4, 7, 8, 14, 15].map(spriteClassName)).toEqual(['Homebody', 'Ranger', 'Ranger', 'Far ranger', 'Far ranger', 'Legend'])
    expect([3, 4, 5, 6, 8, 11, 15].map(spriteRangeWords)).toEqual(['1 cube', '2 cubes', '1 chunk', '2 chunks', '8 chunks', '64 chunks', '1,024 chunks'])
  })

  it('the ground: ordinary to hardness 4, then the nebula\'s tiers', () => {
    expect([0, 4, 5, 6, 7, 8].map(spriteGroundName)).toEqual(['ordinary ground', 'ordinary ground', 'a faint nebula', 'a soft nebula', 'a bright nebula', 'a nebula core'])
  })
})
