/**
 * kindsVisitors.test.ts - a sprite's kind (kinds.ts: family -> kind, by its genome and its habitat, with weights) and
 * seasonal visitors (visitor.ts, DECK-0011 §3.9 draft): who they are, that an id names one for ever, that they are
 * here only in their season, that the worker and a plain search find the same ones, and the CODEX's KINDS.
 */

import { describe, expect, it } from 'vitest'
import { bytesToHex } from '@noble/hashes/utils.js'
import * as C from '../constants'
import { isSpriteIdEver } from '../gone'
import { knownSprite, parseSpriteId, spriteBookmarkUrl, spriteOfId } from '../id'
import { handleTravellers, SpritesCache } from '../job'
import { fits, kindFamilyOf, KINDS, kindById, kindOf, kindsOf, kindsThere, weightIn, type Habitat, type SpriteKind } from '../kinds'
import { BODIES } from '../../../scene/sprites/bodies'
import { MtpBook, positionAt } from '../motion'
import { travellersNear } from '../near'
import { offsetsAt, sightCheck } from '../sight'
import { travellerOf } from '../traveller'
import { hereAt, isVisitor, seasonAt, seasonBlocks, seasonPick, V_MAX_THRESHOLD, visitorOf, type Visitor } from '../visitor'
import { spriteDetail } from '../detail'
import { kindTiles } from '../../codexSprites'
import { pathClock, pathNow, readSprites, writeSprites, type PathNow } from '../watch'
import { hash, MTP_FLOOR, spriteVectors as V, time } from './spritesFixture'

const CLOCK = 970600
const SEASON_NOW = seasonAt(CLOCK)
const big = (v: string[]): { x: bigint; y: bigint; z: bigint } => ({ x: BigInt(v[0]), y: BigInt(v[1]), z: BigInt(v[2]) })

/** The first visitor of season `p` on lane `j` along a row of home cells from `from`, and how many cells that took. */
function firstVisitor(p: number, j: number, from: { x: bigint; y: bigint; z: bigint }, plane: 0 | 1 = 0): { v: Visitor; scanned: number } {
  for (let i = 0; i < 400_000; i++) {
    const v = visitorOf(j, p, from.x + BigInt(i) * 128n, from.y, from.z, plane)
    if (v) return { v, scanned: i + 1 }
  }
  throw new Error('no visitor found')
}

const T0 = big(V.travellers[0].base)

describe('kinds: family -> kind -> body', () => {
  it('every family has a kind for any habitat, every traveller class one kind, ids are unique, weights whole', () => {
    expect(new Set(KINDS.map((k) => k.id)).size).toBe(KINDS.length)
    for (const k of KINDS) for (const w of Object.values(k.in)) expect(Number.isInteger(w) && w! >= 1).toBe(true)
    for (const f of C.FAMILIES) expect(kindsOf(f).some((k) => k.where === undefined)).toBe(true)
    for (let n = C.T_CLASS_MIN; n <= C.T_CLASS_MAX; n++) expect(kindsThere('traveller', { hardness: 2, side: 'pale', n }).length).toBe(1)
    // The designed cast: 17 kinds and today's Lights, each its own entry, each drawn with a body the scene has.
    expect(KINDS.length).toBe(18)
    for (const k of KINDS) expect(BODIES[k.body]).toBeDefined()
  })

  it('a kind in two families is one kind, with its share in each', () => {
    const pale = { hardness: 2, side: 'pale' as const, n: 3 }
    const blue = { hardness: 6, side: 'blue' as const, n: 3 }
    const count = (f: 'drifter' | 'nebula', h: Habitat): Record<string, number> => {
      const out: Record<string, number> = {}
      for (let b = 0; b < 256; b++) { const id = kindOf(f, b, h).id; out[id] = (out[id] ?? 0) + 1 }
      return out
    }
    // 20 of 100 on ordinary ground, 15 of 100 in a nebula: floor(b x 100 / 256) dealt out.
    expect(count('drifter', pale).lights).toBe(51)
    expect(count('nebula', blue).lights).toBe(39)
    expect(kindFamilyOf('drifter', 12)).toBe('traveller')
    expect(kindFamilyOf('core', 4)).toBe('core')
    expect(kindFamilyOf('wall', 6)).toBe('wall')
  })

  it('the pick byte is dealt out by weight, in the table\'s order, among the kinds whose habitat fits', () => {
    const table: SpriteKind[] = [
      { id: 'a', in: { drifter: 3 }, name: 'A', body: 'ember' },
      { id: 'b', in: { drifter: 1 }, name: 'B', body: 'ember' },
      { id: 'blue', in: { drifter: 4 }, name: 'Blue', where: { side: 'blue' }, body: 'ember' },
      { id: 'n', in: { nebula: 1 }, name: 'N', body: 'ember' },
    ]
    const pale = { hardness: 2, side: 'pale' as const, n: 10 }
    const blue = { hardness: 6, side: 'blue' as const, n: 10 }
    const count = (h: Habitat): Record<string, number> => {
      const out: Record<string, number> = {}
      for (let b = 0; b < 256; b++) { const id = kindOf('drifter', b, h, table).id; out[id] = (out[id] ?? 0) + 1 }
      return out
    }
    expect(count(pale)).toEqual({ a: 192, b: 64 })
    expect(count(blue)).toEqual({ a: 96, b: 32, blue: 128 })
    expect(kindOf('drifter', 0, pale, table).id).toBe('a')
    expect(kindOf('drifter', 255, pale, table).id).toBe('b')
    expect(fits(table[2], pale)).toBe(false)
    expect(() => kindOf('core', 0, pale, table)).toThrow()
  })

  it('a resident and a traveller are of their family\'s kind', () => {
    for (const v of V.travellers) {
      const b = big(v.base)
      const t = travellerOf(v.class, v.lane, b.x, b.y, b.z, v.plane)!
      expect(weightIn(kindById(t.kindId)!, 'traveller')).toBeGreaterThan(0)
    }
    for (const v of V.sprites) {
      const s = spriteOfId(v.id)!
      expect(weightIn(kindById(s.kindId)!, kindFamilyOf(s.family, s.n))).toBeGreaterThan(0)
    }
  })
})

describe('visitors (§3.9)', () => {
  const { v: first, scanned } = firstVisitor(SEASON_NOW, 0, T0)

  it('a home cell holds one with odds 2^-13 times T_HABITAT, and the roll alone decides most', () => {
    expect(V_MAX_THRESHOLD).toBe(4 * 2 ** (32 - C.V_ODDS_SHIFT))
    expect(first.roll).toBeLessThan(first.threshold)
    expect(first.threshold).toBe(C.T_HABITAT[first.hardness] * 2 ** (32 - C.V_ODDS_SHIFT))
    // One in 8,192 on ordinary ground: a scan of up to some tens of thousands finds one.
    expect(scanned).toBeLessThan(100_000)
  })

  it('it is a slow traveller of one season, of that season\'s kind, family visitor', () => {
    expect(first.kind).toBe('traveller')
    expect([first.n, first.lane, first.visit, first.family]).toEqual([C.V_CLASS, 0, SEASON_NOW, 'visitor'])
    expect(isVisitor(first)).toBe(true)
    expect(first.kindId).toBe(kindOf('visitor', seasonPick(SEASON_NOW), { hardness: first.hardness, side: first.side, n: C.V_CLASS }).id)
    expect(first.idBytes.length).toBe(38)
  })

  it('its dice are its own: never the traveller of the same cell and lane, nor last season\'s', () => {
    const t = travellerOf(C.V_CLASS, 0, first.bx, first.by, first.bz, first.plane)
    if (t) expect(bytesToHex(t.digest)).not.toBe(bytesToHex(first.digest))
    const last = visitorOf(0, SEASON_NOW - 1, first.bx, first.by, first.bz, first.plane)
    if (last) expect(bytesToHex(last.digest)).not.toBe(bytesToHex(first.digest))
  })

  it('its id names it for ever, parses, keeps in the record, and shares', () => {
    expect(first.id).toMatch(new RegExp(`^[0-9a-f]{64}:v${SEASON_NOW}\\.0$`))
    expect(parseSpriteId(first.id)).toEqual({ n: 10, lane: 0, visit: SEASON_NOW, bx: first.bx, by: first.by, bz: first.bz, plane: first.plane })
    expect(spriteOfId(first.id)!.digest).toEqual(first.digest)
    expect(knownSprite(first.id)!.id).toBe(first.id)
    expect(isSpriteIdEver(first.id)).toBe(true)
    expect(readSprites(writeSprites({ watched: {}, seen: { [first.id]: 100 } })).seen).toEqual({ [first.id]: 100 })
    expect(spriteBookmarkUrl(first.id)).toBe(`https://www.onosendai.tech/C/${first.id.slice(0, 64)}?sprite=v${SEASON_NOW}.0`)
    // Not a lane, a base off the grid, a season too large.
    expect(parseSpriteId(`${first.id.slice(0, 64)}:v${SEASON_NOW}.8`)).toBeNull()
    const off = (parseInt(first.id[63], 16) ^ 0xe).toString(16)
    expect(parseSpriteId(`${first.id.slice(0, 63)}${off}:v${SEASON_NOW}.0`)).toBeNull()
    expect(parseSpriteId(`${first.id.slice(0, 64)}:v4294967296.0`)).toBeNull()
  })

  it('is here only while its glide heads to a block of its season', () => {
    const [from, to] = seasonBlocks(SEASON_NOW)
    expect([seasonAt(from), seasonAt(to), seasonAt(from - 1), seasonAt(to + 1)]).toEqual([SEASON_NOW, SEASON_NOW, SEASON_NOW - 1, SEASON_NOW + 1])
    expect([hereAt(first, from), hereAt(first, to), hereAt(first, from - 1), hereAt(first, to + 1)]).toEqual([true, true, false, false])
    expect(hereAt({ kind: 'traveller' }, 0)).toBe(true)
  })

  it('how far it has travelled stops at its season\'s end', () => {
    const [, end] = seasonBlocks(SEASON_NOW)
    expect(pathClock(first, CLOCK)).toBe(CLOCK)
    expect(pathClock(first, end + 500)).toBe(end)
    expect(pathClock({ kind: 'traveller' }, end + 500)).toBe(end + 500)
    expect(pathClock({ kind: 'resident' }, end + 500)).toBe(end + 500)
    // In its season its path is a traveller's on the same current.
    const ctx = { clock: CLOCK, time, hash, mtp: new MtpBook(time) }
    const a = pathNow(first, V.search.t_ms, ctx) as PathNow
    const b = pathNow({ ...first, visit: undefined }, V.search.t_ms, ctx) as PathNow
    expect(a.P).toEqual(b.P)
  })

  it('a card says its season: here in it, before, after; and in sight only when here', () => {
    const tMs = V.search.t_ms
    const ctx = { wallMs: tMs, clock: CLOCK, time, hash }
    const d = spriteDetail(first.id, null, ctx)!
    expect(d.season).toEqual({ visit: SEASON_NOW, from: SEASON_NOW * 2016, to: SEASON_NOW * 2016 + 2015, state: 'here' })
    expect(d.name).toBe(kindById(first.kindId)!.name)
    const next = visitorOf(0, SEASON_NOW + 1, first.bx, first.by, first.bz, first.plane) ?? firstVisitor(SEASON_NOW + 1, 0, T0).v
    const later = spriteDetail(next.id, null, ctx)!
    expect(later.season!.state).toBe('before')
    expect(later.ground.oneIn).toBe(2 ** C.V_ODDS_SHIFT / C.T_HABITAT[next.hardness])
    // Standing right on it: in sight in its season, never out of it.
    const p = positionAt(next, tMs, CLOCK, time, hash, undefined, new MtpBook(time), MTP_FLOOR)!
    const at = { x: next.bx + BigInt(Math.floor(p.P[0] / 65536)), y: next.by + BigInt(Math.floor(p.P[1] / 65536)), z: next.bz + BigInt(Math.floor(p.P[2] / 65536)) }
    expect(sightCheck(next, p.P, at, next.plane).inSight).toBe(true)
    expect(spriteDetail(next.id, { position: at, plane: next.plane }, ctx)!.away?.inSight).toBe(false)
  })

  it('the worker and a plain search find the same visitors, and only for the seasons asked', () => {
    const tMs = V.search.t_ms
    const offsets = offsetsAt(tMs, CLOCK, hash, new MtpBook(time), MTP_FLOOR)!
    // Round the first visitor's place at that moment, so there is one to find.
    const p = positionAt(first, tMs, CLOCK, time, hash, undefined, new MtpBook(time), MTP_FLOOR)!
    const at = { x: first.bx + BigInt(Math.floor(p.P[0] / 65536)), y: first.by + BigInt(Math.floor(p.P[1] / 65536)), z: first.bz + BigInt(Math.floor(p.P[2] / 65536)) }
    const plain = travellersNear(at, first.plane, C.T_SIGHT, offsets, undefined, [SEASON_NOW]).filter(isVisitor).map((v) => v.id)
    expect(plain).toContain(first.id)
    const req = { type: 'travellers' as const, id: 1, plane: first.plane, at, reach: C.T_SIGHT, points: 1, offsets }
    const asked = handleTravellers({ ...req, seasons: [SEASON_NOW] }, new SpritesCache()).answer.travellers.filter(isVisitor).map((v) => v.id)
    expect(asked.sort()).toEqual([...plain].sort())
    expect(handleTravellers(req, new SpritesCache()).answer.travellers.filter(isVisitor)).toEqual([])
  })
})

describe('the CODEX\'s KINDS', () => {
  it('no family of one kind is listed: the landfall\'s, the walls\' and the routes\' are not', () => {
    expect(kindTiles({ seen: {} }).map((t) => t.kind.id)).toEqual(KINDS.filter((k) => !['corona', 'tessel', 'lifeship'].includes(k.id)).map((k) => k.id))
    const table: SpriteKind[] = [{ id: 'x', in: { swarm: 1 }, name: 'X', body: 'ember' }, { id: 'y', in: { wall: 1 }, name: 'Y', body: 'ember' }]
    expect(kindTiles({ seen: {} }, table)).toEqual([])
    expect(kindTiles({ seen: {} }, [...table, { id: 'z', in: { swarm: 1 }, name: 'Z', body: 'ember' }]).map((t) => t.kind.id)).toEqual(['x', 'z'])
  })

  it('every kind of a listed family, lit with what you have seen of it, the first you saw named; the rest dark', () => {
    const resident = V.sprites[0].id
    const { v } = firstVisitor(SEASON_NOW, 1, T0)
    // Every family given a second kind nobody has, so all are listed.
    const table: SpriteKind[] = [...KINDS, ...KINDS.map((k) => ({ ...k, id: `${k.id}-2`, name: `${k.name} 2` }))]
    const tiles = kindTiles({ seen: { [resident]: 50, [v.id]: 40, 'not an id': 1 } }, table)
    expect(tiles.map((t) => t.kind.id)).toEqual(table.map((k) => k.id))
    const of = (id: string) => tiles.find((t) => t.kind.id === id)!
    const rk = spriteOfId(resident)!.kindId
    expect([of(rk).count, of(rk).first, of(rk).id]).toEqual([1, 50, resident])
    expect([of(v.kindId).count, of(v.kindId).first, of(v.kindId).id]).toEqual([1, 40, v.id])
    for (const t of tiles) if (t.kind.id !== rk && t.kind.id !== v.kindId) expect([t.count, t.first, t.sprite]).toEqual([0, null, null])
  })
})
