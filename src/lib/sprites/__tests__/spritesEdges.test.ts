/**
 * DECK-0011 edge cases the vectors do not reach: exact fdiv, equal median
 * times past, missing headers, plane boundaries, the ends of an axis, region
 * walls, ids, and the level of detail of §10.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { AXIS_MAX } from 'cyberspace-core'
import { describe, expect, it } from 'vitest'
import { kAt } from '../../terrain/generate'
import { fdiv } from '../fixed'
import { parseSpriteId, spriteBookmarkUrl, spriteOfId } from '../id'
import { findGlide, MtpBook, positionAt, targetWork } from '../motion'
import { classesForWidth, regionBox, regionCount, sightBoxes, viewBoxes, viewWidth } from '../near'
import { regionBytes, residentDigest, residentOf, type Resident, type Sprite } from '../resident'
import { sightCheck } from '../sight'
import { blockHashes, hash, MTP_FLOOR, spriteVectors as V, time } from './spritesFixture'

const homebody = (): Resident => spriteOfId(V.sprites[1].id) as Resident

describe('fdiv (DECK-0008 §5.1)', () => {
  it('rounds toward minus infinity, exactly, up to 2^53', () => {
    expect([fdiv(7, 2), fdiv(-7, 2), fdiv(7, -2), fdiv(-7, -2), fdiv(-8, 2), fdiv(0, 5)]).toEqual([3, -4, -4, 3, -4, 0])
    let seed = 12345
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed }
    for (let i = 0; i < 2000; i++) {
      const a = (rnd() * 2 ** 22 + rnd()) * (i % 2 ? -1 : 1)
      const b = (rnd() % 100_000) + 1
      if (!Number.isSafeInteger(a)) continue
      const A = BigInt(a), B = BigInt(b)
      const q = A / B - (A % B !== 0n && (A < 0n) !== (B < 0n) ? 1n : 0n)
      expect(fdiv(a, b)).toBe(Number(q))
    }
    // Next to 2^53, where Math.floor(a / b) rounds the wrong way.
    const a = 2 ** 53 - 1
    expect(fdiv(a, 3)).toBe(Number(BigInt(a) / 3n))
    expect(fdiv(a - 2, a - 1)).toBe(0)
  })
})

describe('equal median times past (§5.4 step 2)', () => {
  // A chain of ten-minute blocks where blocks 2049 and 2050 carry the same header time, as real blocks sometimes do:
  // MTP(2054) = t(2049) and MTP(2055) = t(2050), equal.
  const T0 = 1_800_000_000
  const times = new Map<number, number>()
  const hashes = new Map<number, string>()
  for (let h = 2000; h <= 2100; h++) {
    times.set(h, T0 + 600 * (h - 2000) - (h === 2050 ? 600 : 0))
    hashes.set(h, bytesToHex(sha256(new TextEncoder().encode(`block ${h}`))))
  }
  const tm = (h: number): number | undefined => times.get(h)
  const hs = (h: number): string | undefined => hashes.get(h)
  const lag = 21600_000

  it('the chain has the tie', () => {
    const m = new MtpBook(tm)
    expect(m.get(2055)).toBe(m.get(2054))
    expect(m.get(2054)).toBeGreaterThan(m.get(2053)!)
  })

  it('k_lo steps down over the tie, and no glide has zero length', () => {
    const m = new MtpBook(tm)
    const at = 1000 * m.get(2054)!
    const g = findGlide(at, 2100, m, 2010)
    expect(g).toMatchObject({ state: 'glide', k: 2055, kLo: 2054 })
    for (let s = 1000 * m.get(2020)!; s < 1000 * m.get(2090)!; s += 37_000) {
      const x = findGlide(s, 2100, m, 2010)
      expect(x.state).toBe('glide')
      if (x.state === 'glide') expect(x.m1).toBeGreaterThan(x.m0)
    }
  })

  it('nothing jumps: the glide after the tie starts where the last one ended', () => {
    const s = homebody()
    const m = new MtpBook(tm)
    const edge = 1000 * m.get(2054)! + lag
    const after = positionAt(s, edge, 2100, tm, hs, kAt, m, 2010)!
    const before = positionAt(s, edge - 1, 2100, tm, hs, kAt, m, 2010)!
    expect(after.kLo).toBe(2054)
    expect(after.k).toBe(2055)
    expect(after.f16).toBe(0)
    // The glide toward 2053 ended at T(2053); the next one starts there, skipping T(2054).
    expect(before.B).toEqual(after.A)
    expect(after.P).toEqual(after.A)
    for (let a = 0; a < 3; a++) expect(Math.abs(before.P[a] - after.P[a])).toBeLessThanOrEqual(Math.ceil(Math.abs(before.B![a] - before.A[a]) / 32768) + 1)
  })
})

describe('missing headers: no sprite rather than a wrong one', () => {
  const s = homebody()
  const p = V.sprites[0].positions[1]
  const without = (drop: number) => (h: number): number | undefined => (h === drop ? undefined : time(h))
  const withoutHash = (drop: number) => (h: number): string | undefined => (h === drop ? undefined : hash(h))

  it('a header in the median-time-past window, or either block hash, missing', () => {
    expect(positionAt(s, p.t_ms, 970600, time, hash, kAt, new MtpBook(time), MTP_FLOOR)).not.toBeNull()
    expect(positionAt(s, p.t_ms, 970600, without(970515), hash, kAt, new MtpBook(without(970515)), MTP_FLOOR)).toBeNull()
    expect(positionAt(s, p.t_ms, 970600, without(970600), hash, kAt, new MtpBook(without(970600)), MTP_FLOOR)).toBeNull()
    expect(positionAt(s, p.t_ms, 970600, time, withoutHash(970519), kAt, new MtpBook(time), MTP_FLOOR)).toBeNull()
    expect(positionAt(s, p.t_ms, 970600, time, withoutHash(970520), kAt, new MtpBook(time), MTP_FLOOR)).toBeNull()
  })

  it('names the missing height', () => {
    const m = new MtpBook(without(970515))
    expect(findGlide(p.t_ms - 21600_000, 970600, m, MTP_FLOOR)).toEqual({ state: 'missing', height: 970515 })
  })

  it('a time before every block held', () => {
    expect(positionAt(s, 1000 * (time(970400)! + 21600) - 3600_000 * 24, 970600, time, hash, kAt, new MtpBook(time), MTP_FLOOR)).toBeNull()
  })
})

describe('planes and the ends of the axes', () => {
  it('a region in ideaspace rolls apart from the same base in dataspace', () => {
    const a = residentDigest(3, 64n, 0n, 0n, 0)
    const b = residentDigest(3, 64n, 0n, 0n, 1)
    expect(bytesToHex(a)).not.toBe(bytesToHex(b))
  })

  it('ids carry the plane', () => {
    // The first class-3 resident along x in ideaspace.
    let s: Sprite | null = null
    for (let i = 0n; !s; i++) s = residentOf(3, (i % 4096n) * 8n, (i / 4096n) * 8n, 0n, 1)
    expect(s.id.endsWith(':3')).toBe(true)
    expect(parseInt(s.id[63], 16) & 1).toBe(1)
    expect(parseSpriteId(s.id)).toMatchObject({ plane: 1, n: 3, bx: s.bx, by: s.by })
    expect(spriteOfId(s.id)?.plane).toBe(1)
  })

  it('a sprite is never within sight from the other plane', () => {
    const s = homebody()
    const P = V.sprites[1].positions[1].P
    const [x, y, z] = V.sprites[1].sightings[0].action_C.map(BigInt)
    expect(sightCheck(s, P, { x, y, z }, 0).inSight).toBe(true)
    expect(sightCheck(s, P, { x, y, z }, 1)).toEqual({ inSight: false, delta: null })
  })

  it('regions at the top of an axis roll, and their targets stay inside', () => {
    for (const n of [3, 4]) {
      const side = 1n << BigInt(n)
      const top = AXIS_MAX - (side - 1n)
      // Rolls at the top of the axis: no throw, and any resident is aligned there.
      for (let i = 0n; i < 64n; i++) {
        const s = residentOf(n, top, top - i * side, top, 1)
        if (s) expect([s.bx, s.bz]).toEqual([top, top])
      }
      // Residents are rare (2^-(n + 17)), so move the vectors' sprite of this class to the top region: a genome there
      // still sends every candidate of every block inside the region.
      const v = V.sprites.find((x: { class: number }) => x.class === n)
      const s: Resident = { ...(spriteOfId(v.id) as Resident), bx: top, by: top, bz: top, plane: 1, idBytes: regionBytes(n, top, top, top, 1) }
      for (const [h, x] of blockHashes) {
        const w = targetWork(s, h, x)
        for (const c of w.candidates) for (const u of c.t) expect(u >= 0 && u < 2 ** (n + 16)).toBe(true)
      }
    }
  })

  it('region boxes clip to the axis at both ends', () => {
    const lo = regionBox(5, { x: 0n, y: 0n, z: 0n }, 32n)
    expect([lo.x0, lo.nx, lo.ny, lo.nz]).toEqual([0n, 2, 2, 2])
    const hi = regionBox(5, { x: AXIS_MAX, y: AXIS_MAX, z: AXIS_MAX }, 32n)
    expect([hi.x0, hi.nx]).toEqual([AXIS_MAX - 63n, 2])
  })
})

describe('region walls (§3.1, §5.3)', () => {
  it('every candidate of every block stays inside its region, unclamped', () => {
    const sprites: Resident[] = V.sprites.map((v: { id: string }) => spriteOfId(v.id) as Resident)
    for (const s of sprites) {
      const side = 2 ** (s.n + 16)
      for (const [h, x] of blockHashes) {
        const w = targetWork(s, h, x)
        for (const c of w.candidates) for (const v of c.t) expect(v >= 0 && v < side).toBe(true)
      }
    }
  }, 60_000)

  it('sight reaches across the region wall, one region width and no further', () => {
    const s = homebody()
    const P = V.sprites[1].positions[1].P // x: 277996 units from base x 16
    // Gibson 15 is in the region below (base 8): its centre is 310764 units from P, inside 2^19.
    expect(sightCheck(s, P, { x: 15n, y: 745026n, z: 5n }, 0)).toEqual({ inSight: true, delta: [-310764, -20897, 6427] })
    // Gibson 12: 507372 units, still inside; 11: 572908, out.
    expect(sightCheck(s, P, { x: 12n, y: 745026n, z: 5n }, 0).inSight).toBe(true)
    expect(sightCheck(s, P, { x: 11n, y: 745026n, z: 5n }, 0).inSight).toBe(false)
    // Far away on an 85-bit axis: out, with no number overflow.
    expect(sightCheck(s, P, { x: AXIS_MAX, y: 745026n, z: 5n }, 0)).toEqual({ inSight: false, delta: null })
  })
})

describe('ids and bookmarks (§4)', () => {
  const good = V.sprites[1].id as string
  it('accepts the vectors ids and refuses malformed ones', () => {
    for (const v of V.sprites) expect(parseSpriteId(v.id)).not.toBeNull()
    const base = good.slice(0, 64)
    const lettered = 'a'.padEnd(64, '0')
    expect(parseSpriteId(`${lettered}:3`)).not.toBeNull()
    expect(parseSpriteId(`${lettered.toUpperCase()}:3`)).toBeNull()
    expect(parseSpriteId(`${base}:03`)).toBeNull()
    expect(parseSpriteId(`${base}:2`)).toBeNull()
    expect(parseSpriteId(`${base}:16`)).toBeNull()
    expect(parseSpriteId(`${base}:+3`)).toBeNull()
    expect(parseSpriteId(`${base.slice(1)}:3`)).toBeNull()
    // Base (312, 119000, 0) is aligned to 2^3 but not to 2^4.
    expect(parseSpriteId(`${V.sprites[0].id.slice(0, 64)}:4`)).toBeNull()
    // The first draft's classes 5 to 15 are no ids now, however well their base is aligned (§4.3).
    for (let n = 5; n <= 15; n++) expect(parseSpriteId(`${'0'.repeat(64)}:${n}`)).toBeNull()
  })

  it('a traveller\'s id: class 10 to 15, a full stop, the lane 0 to 7, a base aligned to 128', () => {
    const t = V.travellers[2]
    const base = t.id.slice(0, 64)
    expect(parseSpriteId(t.id)).toEqual({ n: 12, lane: 2, bx: BigInt(t.base[0]), by: BigInt(t.base[1]), bz: BigInt(t.base[2]), plane: 0 })
    for (const bad of ['9.0', '16.0', '12.8', '12.', '12.02', '12.2.1', '3.0', '12']) expect(parseSpriteId(`${base}:${bad}`)).toBeNull()
    // One gibson up on x is not a home cell's base.
    expect(parseSpriteId(`${'0'.repeat(63)}8:12.2`)).toBeNull()
    expect(spriteBookmarkUrl(t.id)).toBe(`https://www.onosendai.tech/C/${base}?sprite=12.2`)
  })

  it('a valid id of an empty region names no sprite', () => {
    const nr = V.no_resident
    const id = `${'0'.repeat(64)}:${nr.class}`
    expect(parseSpriteId(id)).not.toBeNull()
    expect(spriteOfId(id)).toBeNull()
  })

  it('the https bookmark', () => {
    expect(spriteBookmarkUrl(good)).toBe(`https://www.onosendai.tech/C/${good.slice(0, 64)}?sprite=3`)
    expect(spriteBookmarkUrl('nope')).toBeNull()
  })
})

describe('§7 and §10: what a view checks', () => {
  it('the residents whose range is at least a quarter of the view', () => {
    expect(classesForWidth(viewWidth(0))).toEqual([3, 4])
    expect(classesForWidth(viewWidth(1))).toEqual([4])
    expect(classesForWidth(viewWidth(2))).toEqual([])
  })

  it('at most 216 regions per drawn class, and 54 within sight of a point', () => {
    const at = { x: 123_456_789n, y: 987_654_321n, z: 55_555n }
    for (let e = 0; e <= 13; e++) for (const b of viewBoxes(at, viewWidth(e))) expect(regionCount(b)).toBeLessThanOrEqual(216)
    const sight = sightBoxes(at)
    expect(sight.length).toBe(2)
    expect(sight.reduce((n, b) => n + regionCount(b), 0)).toBeLessThanOrEqual(54)
    for (const b of sight) expect([b.nx, b.ny, b.nz].every((c) => c === 3)).toBe(true)
  })
})
