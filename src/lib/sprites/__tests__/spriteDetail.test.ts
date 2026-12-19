/**
 * spriteDetail.test.ts - a sprite's card, from its id (lib/sprites/detail.ts):
 * every value the engine's own for the DECK-0011 vectors
 * (decks/sprites-vectors.json), the words for its family, class, range and
 * ground, how far it is from a reader, and what is left unsaid while the
 * reader lacks the headers.
 */
import { bytesToHex } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { HABITAT, ODDS_SHIFT } from '../constants'
import { spriteClassName, spriteDetail, spriteFamilyName, spriteGroundName, spriteRangeWords, type SpriteDetailCtx } from '../detail'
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
      // Odds 2^-(n + ODDS_SHIFT), times the ground's multiplier (§3.3, §3.4).
      expect(V.constants.ODDS_SHIFT).toBe(ODDS_SHIFT)
      expect(d.ground.oneIn * d.ground.multiplier).toBe(2 ** (v.class + ODDS_SHIFT))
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
  // §11's class-3 example: the cube of 8 at base (312, 24, 0) in dataspace, the first class-3 resident of the walk.
  const ID = '000000000000000000000000000000000000000000000000000000000804d800:3'
  const v = V.sprites.find((s: { id: string }) => s.id === ID)
  const T = 1791502986000
  const p = v.positions.find((x: { t_ms: number }) => x.t_ms === T)
  /** A gibson of the sprite's region, from its base and sprite units. */
  const gibsonOf = (P: number[]) => ({ x: BigInt(v.base[0] + Math.floor(P[0] / 65536)), y: BigInt(v.base[1] + Math.floor(P[1] / 65536)), z: BigInt(v.base[2] + Math.floor(P[2] / 65536)) })
  /** A reader at one of the vectors' sightings. */
  const readerAt = (g: { action_C: number[]; plane: number }) => ({ position: { x: BigInt(g.action_C[0]), y: BigInt(g.action_C[1]), z: BigInt(g.action_C[2]) }, plane: g.plane as 0 | 1 })

  it('the class-3 drifter at (312, 24, 0) in dataspace', () => {
    expect([v.class, v.base, v.plane]).toEqual([3, [312, 24, 0], 0])
    const [near, far, other] = v.sightings
    const d = spriteDetail(ID, readerAt(near), ctx(T))!
    expect(d.digest).toBe('0016276f6bd646826985b02cd046db77aaae389bdae1098708ee0fc96fc9f518')
    expect([d.name, d.family, d.cls, d.className, d.range, d.rangeWords]).toEqual(['Drifter', 'drifter', 3, 'Homebody', 8, '1 cube'])
    // roll 1451887 under 8388608 = 2^23 = 2^32 / 2^(3 + 6): one region in 512 on ordinary ground.
    expect(d.ground).toEqual({ k: 8, hardness: 0, name: 'ordinary ground', multiplier: 1, oneIn: 512, roll: 1451887, threshold: 8388608 })
    expect([d.side, d.lights, d.sprite.reachQ, d.sprite.pref, d.sprite.lineage]).toEqual(['pale', 3, 235, 0, 8])
    expect([d.sprite.amp, d.sprite.phase, d.sprite.freq]).toEqual([[105, 133, 176], [1392, 2011, 394], [1, 1, 2]])
    // At 1791502986000 ms: k = 970520, e = 7060, centre [264236, 283084, 283988].
    expect(p.P).toEqual([264236, 283084, 283988])
    expect(d.now).toEqual({ state: 'glide', block: 970520, units: [264236, 283084, 283988], at: gibsonOf(p.P), along: 7060 / 65536 })
    // The reader at (316, 28, 4) stands in its gibson: no gibsons away, and in sight.
    expect(near.action_C).toEqual([316, 28, 4])
    expect(d.now!.at).toEqual({ x: 316n, y: 28n, z: 4n })
    expect(d.away).toEqual({ gibsons: 0n, inSight: near.in_sight })
    expect(near.in_sight).toBe(true)
    // (325, 28, 4) is 9 gibsons off on x, past the 8 a homebody is seen from.
    expect([far.action_C, far.in_sight]).toEqual([[325, 28, 4], false])
    expect(spriteDetail(ID, readerAt(far), ctx(T))!.away).toEqual({ gibsons: 9n, inSight: false })
    // Ideaspace is another plane: no distance.
    expect([other.action_C, other.plane]).toEqual([[316, 28, 4], 1])
    expect(spriteDetail(ID, readerAt(other), ctx(T))!.away).toBe(null)
  })

  it('at 1791504349000 ms it glides on toward block 970,521, from where the last glide ended', () => {
    const q = v.positions.find((x: { t_ms: number }) => x.t_ms === 1791504349000)
    expect([q.k, q.e16, q.P, q.A]).toEqual([970521, 45579, [309253, 251662, 352903], [306235, 307627, 344498]])
    const d = spriteDetail(ID, null, ctx(q.t_ms))!
    expect(d.now).toEqual({ state: 'glide', block: 970521, units: q.P, at: gibsonOf(q.P), along: q.e16 / 65536 })
  })

  it('its home at block 970,500 is the one §11 prints (the same homeAt the card reads)', () => {
    expect(v.targets[0].home).toEqual([291015, 303734, 258189])
    expect(homeAt(spriteOfId(ID)!, 970500)).toEqual([291015, 303734, 258189])
  })

  it('a hold: a reader at clock 970,560 rests it where its last glide ended', () => {
    const h = V.hold_example
    expect([h.sprite, h.clock, h.P]).toEqual([ID, 970560, [300129, 303976, 174531]])
    const d = spriteDetail(h.sprite, null, { wallMs: h.t_ms, clock: h.clock, time, hash })!
    expect(d.now).toEqual({ state: 'hold', block: 970560, units: h.P, at: gibsonOf(h.P), along: 0 })
  })
})

describe('spriteDetail: what it will not say', () => {
  const ID = '000000000000000000000000000000000000000000000000000000000804d800:3'

  it('an id that is not one, or that names an empty region: null', () => {
    expect(spriteDetail('nonsense', null, ctx(1791502986000))).toBe(null)
    expect(spriteDetail(`${'0'.repeat(64)}:3`, null, ctx(1791502986000))).toBe(null)
    expect(spriteDetail(`${'0'.repeat(64)}:2`, null, ctx(1791502986000))).toBe(null)
    // The cube at (64, 0, 0) held a homebody at odds 2^-n; at 2^-(n + 6) it is empty.
    expect(spriteDetail('0000000000000000000000000000000000000000000000000000000000200000:3', null, ctx(1791502986000))).toBe(null)
  })

  it('no clock yet, or a header missing: who it is still, where it is not yet', () => {
    for (const c of [ctx(1791502986000, { clock: null }), ctx(1791502986000, { time: () => undefined }), ctx(1791502986000, { hash: () => undefined })]) {
      const d = spriteDetail(ID, { position: { x: 316n, y: 28n, z: 4n }, plane: 0 }, c)!
      expect([d.name, d.cls, d.ground.k]).toEqual(['Drifter', 3, 8])
      expect([d.now, d.home, d.step, d.away]).toEqual([null, null, null, null])
    }
  })
})

describe('the words', () => {
  it('families, as the DECK names them, and short for a chip', () => {
    expect((['drifter', 'nebula', 'core'] as const).map(spriteFamilyName)).toEqual(['Drifter', 'Nebula flock', 'Core sprite'])
  })

  it('classes: a homebody keeps to its cube, a legend crosses 1,024 chunks', () => {
    expect([3, 4, 7, 8, 14, 15].map(spriteClassName)).toEqual(['Homebody', 'Ranger', 'Ranger', 'Far ranger', 'Far ranger', 'Legend'])
    expect([3, 4, 5, 6, 8, 11, 15].map(spriteRangeWords)).toEqual(['1 cube', '2 cubes', '1 chunk', '2 chunks', '8 chunks', '64 chunks', '1,024 chunks'])
  })

  it('the ground: ordinary to hardness 4, then the nebula\'s tiers', () => {
    expect([0, 4, 5, 6, 7, 8].map(spriteGroundName)).toEqual(['ordinary ground', 'ordinary ground', 'a faint nebula', 'a soft nebula', 'a bright nebula', 'a nebula core'])
  })
})
