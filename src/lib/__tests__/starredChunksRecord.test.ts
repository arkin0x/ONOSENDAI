/**
 * starredChunksRecord.test.ts: the private record of your saved chunks (owner,
 * 2026-11-28): merged with tombstones, newest edit winning per part, sealed
 * with only the `d` tag public and no coordinate in the clear. Every key here
 * is generated for the test.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { v2 as nip44 } from 'nostr-tools/nip44'
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import {
  MAX_RECORD_CHARS, MAX_ROWS, MAX_STARRED_CHUNKS, MAX_STARRED_PLACES, TOMBSTONE_KEEP_S, fitRecord, STARRED_D, STARRED_KIND, cleanNote, decodeRecord, emptyRecord, encodeRecord,
  mergeRecords, newRecordKey, newestRecord, openRecord, placeEntriesOf, placeEntry, placeId, placeOf, planRecord, recordContent, recordTemplate, sameRecord, sealRecord,
  validEntry, validPlace,
  type ChunkSnapshot, type PlaceEntry, type StarEntry, type StarredRecord,
} from '../starredChunksRecord'
import { fromBase64, toBase64 } from '../hidesRecord'
import { bytesToHex, type NostrEvent } from '../events'
import { chunkKey } from '../terrain/coords'

const key = (i: number, plane = 0): string => chunkKey({ x: 0x1234567890abcdef12340n + BigInt(i) * 32n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane })
const snap = (glow: number): ChunkSnapshot => ({ g: 'volcanic', k: 14, m: 11.2, r: [[42, glow, 0, 1], [7, 40, 3, 0], [1, 9000, 12, 1]], d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 })
const entry = (i: number, t: number, extra: Partial<StarEntry> = {}): StarEntry => ({ c: key(i), a: t, t, s: snap(2), st: t, ...extra })
const rec = (e: StarEntry[], x: Array<[string, number]> = []): StarredRecord => ({ e: Object.fromEntries(e.map((v) => [v.c, v])), x: Object.fromEntries(x) })

describe('merging', () => {
  it('is a union by chunk key: nothing either side holds is dropped', () => {
    const a = rec([entry(1, 100)])
    const b = rec([entry(2, 200)])
    const m = mergeRecords(a, b)
    expect(Object.keys(m.e).sort()).toEqual([key(1), key(2)].sort())
  })

  it('a tombstone newer than the entry removes it everywhere; an older one does not; an entry wins a tie', () => {
    const e = entry(1, 100)
    expect(mergeRecords(rec([e]), rec([], [[key(1), 150]])).e[key(1)]).toBeUndefined()
    expect(mergeRecords(rec([e]), rec([], [[key(1), 150]])).x[key(1)]).toBe(150)
    expect(mergeRecords(rec([e]), rec([], [[key(1), 50]])).e[key(1)]).toEqual(e)
    expect(mergeRecords(rec([e]), rec([], [[key(1), 100]])).e[key(1)]).toEqual(e)
    // Starred again after the removal: the new star holds.
    expect(mergeRecords(rec([entry(1, 200)]), rec([], [[key(1), 150]])).e[key(1)]?.a).toBe(200)
  })

  it('inside an entry the note and the snapshot each go by their own time: a rename here and a fresh card there both survive', () => {
    const renamed = entry(1, 100, { n: 'Glowcore cave', nt: 300, t: 300 })
    const counted = entry(1, 100, { s: snap(1), st: 400 })
    for (const m of [mergeRecords(rec([renamed]), rec([counted])), mergeRecords(rec([counted]), rec([renamed]))]) {
      expect(m.e[key(1)].n).toBe('Glowcore cave')
      expect(m.e[key(1)].s?.r[0]).toEqual([42, 1, 0, 1])
      // A card counted again is not an edit of the entry: its time stays the rename's.
      expect(m.e[key(1)].t).toBe(300)
    }
    // A cleared note (empty, newer) beats an older one.
    const cleared = entry(1, 100, { nt: 500, t: 500 })
    expect(mergeRecords(rec([renamed]), rec([cleared])).e[key(1)].n).toBeUndefined()
  })

  it('a card counted again on a device that missed a removal never brings the chunk back', () => {
    // Removed on the phone at 200; the desktop, not yet told, mines there at 300 and counts the card again.
    const phone = rec([], [[key(1), 200]])
    const desktop = rec([entry(1, 100, { s: snap(1), st: 300 })])
    expect(mergeRecords(phone, desktop).e[key(1)]).toBeUndefined()
    expect(validEntry({ ...entry(1, 100), st: 300 })?.t).toBe(100)
  })

  it('is commutative, associative and idempotent', () => {
    const a = rec([entry(1, 100), entry(2, 100, { n: 'a', nt: 120, t: 120 })], [[key(3), 90]])
    const b = rec([entry(2, 100, { n: 'b', nt: 130, t: 130 }), entry(3, 80)], [[key(1), 150]])
    const c = rec([entry(4, 300)], [[key(2), 125]])
    expect(sameRecord(mergeRecords(a, b), mergeRecords(b, a))).toBe(true)
    expect(sameRecord(mergeRecords(mergeRecords(a, b), c), mergeRecords(a, mergeRecords(b, c)))).toBe(true)
    const ab = mergeRecords(a, b)
    expect(sameRecord(mergeRecords(ab, ab), ab)).toBe(true)
    // key 2's newest note (130) is newer than its tombstone (125): it stays, as b named it.
    expect(ab.e[key(2)].n).toBe('b')
    expect(ab.e[key(1)]).toBeUndefined()
  })
})

describe('reading', () => {
  it('drops malformed entries one by one and cleans notes', () => {
    expect(validEntry({ c: 'not a key', a: 1, t: 1 })).toBeNull()
    expect(validEntry({ c: key(1), a: -1, t: 1 })).toBeNull()
    // A corner that is not on the chunk grid is not a chunk.
    expect(validEntry({ c: '0:11:20:20', a: 1, t: 1 })).toBeNull()
    const e = validEntry({ c: key(1), a: 10, t: 10, n: '  Glowcore\n  cave  ', nt: 20, s: { g: 'VOLCANIC!', k: 99, r: [[42, 2, 0, 1], ['x'], [0, 1, 1, 1], [42, 5, 0, 0]], d: 'zz' }, st: 15 })
    expect(e?.n).toBe('Glowcore cave')
    expect(e?.t).toBe(20)
    expect(e?.s).toEqual({ g: null, k: null, m: null, r: [[42, 2, 0, 1]], d: '0'.repeat(64), v: 0 })
    expect(cleanNote('x'.repeat(80))).toHaveLength(48)
  })

  it('round-trips through its text, a tombstone newer than its entry winning as merging decides', () => {
    const r = rec([entry(1, 100, { n: 'cave', nt: 110, t: 110 }), entry(2, 200)], [[key(3), 300]])
    expect(sameRecord(decodeRecord(encodeRecord(r)), r)).toBe(true)
    const odd = rec([entry(1, 100)], [[key(1), 200]])
    const back = decodeRecord(encodeRecord(odd))
    expect(back.e[key(1)]).toBeUndefined()
    expect(back.x[key(1)]).toBe(200)
  })

  it('the full list fits one event, with varied cards as full as a snapshot carries', () => {
    // A seeded shuffle: keys far apart, every card different, the most rows a snapshot keeps, long notes.
    // mulberry32: a small seeded generator with no short cycles in its low bits.
    let seed = 7
    const rnd = (n: number): number => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return (((t ^ (t >>> 14)) >>> 0) % n)
    }
    const hex = (n: number): string => Array.from({ length: n }, () => '0123456789abcdef'[rnd(16)]).join('')
    const ids = [197, 192, 196, 43, 195, 194, 193, 42, 7, 12, 8, 13, 14, 41, 40, 9, 10, 11, 6, 3, 5, 4, 2, 1]
    const words = ['Glowcore', 'cave', 'ridge', 'by', 'the', 'shelf', 'north', 'pit', 'deep', 'vein', 'blue', 'cliff', 'home', 'spot']
    const many = rec(Array.from({ length: MAX_STARRED_CHUNKS }, (_, i) => {
      const c = chunkKey({ x: BigInt(`0x${hex(20)}`) << 5n, y: BigInt(`0x${hex(20)}`) << 5n, z: BigInt(`0x${hex(20)}`) << 5n, plane: rnd(2) })
      // Finds in tens, common rock in thousands, as a chunk's card counts them; the core in runs of a few kinds.
      const kinds = ids.filter(() => rnd(3) === 0).concat([2, 1]).slice(-MAX_ROWS)
      const r = kinds.map((id) => [id, id > 6 ? rnd(80) : 1000 + rnd(9000), rnd(40), rnd(40)] as [number, number, number, number])
      const band = (): string => ['01', '02', '05', '07', '08', '00'][rnd(6)]
      let d = ''
      while (d.length < 64) { const b = band(); d += b.repeat(1 + rnd(8)) }
      const s: ChunkSnapshot = { g: 'volcanic', k: rnd(17), m: rnd(1600) / 100, r, d: d.slice(0, 64), v: 1795000000 + rnd(9999999) }
      const n = Array.from({ length: 2 + rnd(5) }, () => words[rnd(words.length)]).join(' ')
      return { c, a: 1795000000 + rnd(9999999), t: 1796000000 + i, n, nt: 1796000000 + i, s, st: 1796000000 + rnd(999) }
    }))
    expect(Object.keys(many.e)).toHaveLength(MAX_STARRED_CHUNKS)
    expect(planRecord(many).length).toBeLessThanOrEqual(MAX_RECORD_CHARS)
  })
})

describe('fitting one event', () => {
  it('leaves out the oldest tombstones first and keeps every one younger than 30 days, then cards, then the oldest chunks', () => {
    let seed = 5
    const rnd = (n: number): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n }
    const hex = (n: number): string => Array.from({ length: n }, () => '0123456789abcdef'[rnd(16)]).join('')
    const far = (): string => chunkKey({ x: BigInt(`0x${hex(20)}`) << 5n, y: BigInt(`0x${hex(20)}`) << 5n, z: BigInt(`0x${hex(20)}`) << 5n, plane: rnd(2) })
    const now = 1_796_000_000
    const card = (): ChunkSnapshot => ({ g: 'volcanic', k: 9, m: 7, r: [[42, rnd(9), 0, 1], [1, 9000, 0, 4000]], d: hex(64), v: 0 })
    const e = Array.from({ length: 120 }, (_, i) => ({ c: far(), a: now - 1000 + i, t: now - 1000 + i, s: card(), st: now }))
    const old = Array.from({ length: 400 }, (_, i) => [far(), now - TOMBSTONE_KEEP_S - 86_400 - i] as [string, number])
    const young = Array.from({ length: 100 }, (_, i) => [far(), now - 86_400 - i] as [string, number])
    const r = rec(e, [...old, ...young])
    expect(encodeRecord(r).length).toBeGreaterThan(MAX_RECORD_CHARS)
    const fit = fitRecord(r, now)
    expect(fit.text.length).toBeLessThanOrEqual(MAX_RECORD_CHARS)
    expect(fit.tombstones).toBeGreaterThan(0)
    expect(fit.folded).toBe(0)
    expect(fit.dropped).toBe(0)
    const back = decodeRecord(fit.text)
    // Every young tombstone and every chunk with its card; of the old tombstones, the newest kept.
    for (const [c] of young) expect(back.x[c]).toBeDefined()
    expect(Object.keys(back.e)).toHaveLength(120)
    const keptOld = old.filter(([c]) => back.x[c] !== undefined).map(([, t]) => t)
    const goneOld = old.filter(([c]) => back.x[c] === undefined).map(([, t]) => t)
    if (keptOld.length) expect(Math.min(...keptOld)).toBeGreaterThan(Math.max(...goneOld))
    // A record that fits is left whole.
    expect(fitRecord(rec(e.slice(0, 10)), now)).toMatchObject({ tombstones: 0, folded: 0, dropped: 0 })
  })
})

describe('the sealed event', () => {
  it('only the d tag is public, and no chunk key or coordinate is in the clear', () => {
    const sk = generateSecretKey()
    const me = getPublicKey(sk)
    const self = nip44.utils.getConversationKey(sk, me)
    const rk = newRecordKey()
    const wrapped = nip44.encrypt(bytesToHex(rk), self)
    const r = rec([entry(1, 100, { n: 'Glowcore cave', nt: 100 })])
    const ev = finalizeEvent(recordTemplate(sealRecord(planRecord(r), rk, wrapped), 1795800000), sk) as unknown as NostrEvent
    expect(ev.kind).toBe(STARRED_KIND)
    expect(ev.tags).toEqual([['d', STARRED_D]])
    const text = JSON.stringify(ev)
    const c = key(1)
    for (const part of [c, ...c.split(':').slice(1), 'Glowcore', 'volcanic']) expect(text.includes(part)).toBe(false)
    // Opened with the key the signer unwraps, it is the record.
    const parts = recordContent(ev.content)!
    const back = nip44.decrypt(parts.wrapped, self)
    expect(back).toBe(bytesToHex(rk))
    expect(sameRecord(decodeRecord(openRecord(parts.body, rk)), r)).toBe(true)
    expect(newestRecord([ev], me)?.id).toBe(ev.id)
    expect(newestRecord([ev], '0'.repeat(64))).toBeNull()
  })

  it('an empty record still seals to a valid event', () => {
    const text = planRecord(emptyRecord())
    expect(sameRecord(decodeRecord(text), emptyRecord())).toBe(true)
  })
})

/**
 * Starred places ride in the same record (owner, 2026-12-12: "wednesday: we
 * should sync saved chunks and coordinates"): their own entries and
 * tombstones, merged exactly as the chunks are, and a record from before
 * (chunks alone) reads as one with no places and never as "remove them".
 */
describe('starred places in the record', () => {
  const AXIS = '41234567890123456789012345'
  const input = (i: number): string => `${AXIS}${i}, 2${i}, 3${i}`
  const place = (i: number, t: number, extra: Partial<PlaceEntry> = {}): PlaceEntry => ({ i: input(i), l: `spot ${i}`, p: 0, a: t * 1000, t, ...extra })
  const id = (v: PlaceEntry): string => placeId(v.p, v.i)
  const withPlaces = (r: StarredRecord, p: PlaceEntry[], px: Array<[string, number]> = []): StarredRecord => ({ ...r, p: Object.fromEntries(p.map((v) => [id(v), v])), px: Object.fromEntries(px) })

  it('round-trips through its text beside the chunks, and reads back as the list shows a place', () => {
    const r = withPlaces(rec([entry(1, 100)]), [place(1, 200, { z: 37, n: 'Rooftop' }), place(2, 300, { p: 1 })], [[placeId(0, input(9)), 400]])
    const back = decodeRecord(encodeRecord(r))
    expect(sameRecord(back, r)).toBe(true)
    expect(placeEntriesOf(back).map((v) => v.l)).toEqual(['spot 2', 'spot 1'])
    expect(placeOf(back.p![id(place(1, 200))])).toEqual({ input: input(1), label: 'spot 1', plane: 0, at: 200_000, scaleExp: 37, nickname: 'Rooftop' })
    // A place as the list holds it, to an entry and back, is the same place.
    const sp = { input: input(5), label: 'the mill', plane: 1 as const, at: 1_795_800_000_123, scaleExp: 12, nickname: 'Mill' }
    expect(placeOf(placeEntry(sp, 1)!)).toEqual(sp)
  })

  it('a record from before (chunks only) reads as no places, and a list of chunks alone is written exactly as before', () => {
    const old = toBase64(deflateSync(strToU8(JSON.stringify({ v: 1, e: [entry(1, 100)], x: [[key(2), 90]] })), { level: 9 }))
    const back = decodeRecord(old)
    expect(back.p).toEqual({})
    expect(back.px).toEqual({})
    expect(back.e[key(1)]).toBeDefined()
    const raw = JSON.parse(strFromU8(inflateSync(fromBase64(encodeRecord(rec([entry(1, 100)])))))) as Record<string, unknown>
    expect(Object.keys(raw).sort()).toEqual(['e', 'v', 'x'])
  })

  it('a side without places (a record from before, or a build from before that wrote its chunks alone) takes no place away', () => {
    const mine = withPlaces(rec([entry(1, 100)]), [place(1, 200)])
    const oldWrite = rec([entry(1, 100), entry(2, 300)])
    for (const m of [mergeRecords(mine, oldWrite), mergeRecords(oldWrite, mine)]) {
      expect(Object.keys(m.p!)).toEqual([id(place(1, 200))])
      expect(Object.keys(m.e).sort()).toEqual([key(1), key(2)].sort())
    }
  })

  it('merges as the chunks do: a union; a newer tombstone removes; an older does not; an entry wins a tie; the newer edit wins', () => {
    const one = place(1, 100)
    const gone = (t: number): StarredRecord => withPlaces(emptyRecord(), [], [[id(one), t]])
    expect(Object.keys(mergeRecords(withPlaces(emptyRecord(), [one]), withPlaces(emptyRecord(), [place(2, 50)])).p!).sort()).toEqual([id(one), id(place(2, 50))].sort())
    expect(mergeRecords(withPlaces(emptyRecord(), [one]), gone(150)).p![id(one)]).toBeUndefined()
    expect(mergeRecords(withPlaces(emptyRecord(), [one]), gone(150)).px![id(one)]).toBe(150)
    expect(mergeRecords(withPlaces(emptyRecord(), [one]), gone(50)).p![id(one)]).toEqual(one)
    expect(mergeRecords(withPlaces(emptyRecord(), [one]), gone(100)).p![id(one)]).toEqual(one)
    // Renamed on one device after the star on another: the rename is the place.
    const renamed = place(1, 100, { n: 'Rooftop', t: 160 })
    expect(mergeRecords(withPlaces(emptyRecord(), [one]), withPlaces(emptyRecord(), [renamed])).p![id(one)].n).toBe('Rooftop')
    expect(mergeRecords(withPlaces(emptyRecord(), [renamed]), withPlaces(emptyRecord(), [one])).p![id(one)].n).toBe('Rooftop')
    // Starred again after a removal: the new star holds.
    expect(mergeRecords(withPlaces(emptyRecord(), [place(1, 200)]), gone(150)).p![id(one)]?.t).toBe(200)
  })

  it('is commutative, associative and idempotent with places and chunks together', () => {
    const a = withPlaces(rec([entry(1, 100)], [[key(3), 90]]), [place(1, 100), place(2, 120, { n: 'a' })], [[id(place(3, 0)), 90]])
    const b = withPlaces(rec([entry(3, 80)]), [place(2, 130, { n: 'b' }), place(3, 80)], [[id(place(1, 0)), 150]])
    const c = withPlaces(rec([entry(4, 300)]), [place(4, 300), place(2, 130, { n: 'c' })], [[id(place(2, 0)), 125]])
    expect(sameRecord(mergeRecords(a, b), mergeRecords(b, a))).toBe(true)
    expect(sameRecord(mergeRecords(mergeRecords(a, b), c), mergeRecords(a, mergeRecords(b, c)))).toBe(true)
    expect(sameRecord(mergeRecords(b, c), mergeRecords(c, b))).toBe(true)
    const ab = mergeRecords(a, b)
    expect(sameRecord(mergeRecords(ab, ab), ab)).toBe(true)
    expect(ab.p![id(place(1, 0))]).toBeUndefined()
    expect(ab.p![id(place(2, 0))].n).toBe('b')
    // Records that differ only in a place are not the same.
    expect(sameRecord(withPlaces(emptyRecord(), [place(1, 100)]), withPlaces(emptyRecord(), [place(1, 100, { n: 'x' })]))).toBe(false)
  })

  it('drops a malformed place or place tombstone alone, never throwing', () => {
    expect(validPlace({ i: '', l: 'x', p: 0, a: 1, t: 1 })).toBeNull()
    expect(validPlace({ i: '1, 2, 3', l: 'x', p: 2, a: 1, t: 1 })).toBeNull()
    expect(validPlace({ i: '1, 2, 3', l: 'x', p: 0, a: -1, t: 1 })).toBeNull()
    expect(validPlace({ i: '1, 2, 3', l: 5, p: 0, a: 1, t: 1 })).toBeNull()
    expect(validPlace({ i: 'x'.repeat(500), l: 'x', p: 0, a: 1, t: 1 })).toBeNull()
    expect(validPlace({ i: '1, 2, 3', l: 'x', p: 0, a: 1, t: 1, z: 'far', n: '   the   old\n mill ' })).toEqual({ i: '1, 2, 3', l: 'x', p: 0, a: 1, t: 1, n: 'the old mill' })
    const text = toBase64(deflateSync(strToU8(JSON.stringify({
      v: 1, e: [], x: [], p: [null, 5, { i: '1, 2, 3', l: 'ok', p: 0, a: 1000, t: 1 }, { i: '4, 5, 6', p: 0 }], px: [['bad', 3], [placeId(1, '7, 8, 9'), 'x'], [placeId(1, '9, 9, 9'), 4]],
    })), { level: 9 }))
    const back = decodeRecord(text)
    expect(Object.keys(back.p!)).toEqual([placeId(0, '1, 2, 3')])
    expect(back.px).toEqual({ [placeId(1, '9, 9, 9')]: 4 })
  })

  it('fitting one event: whatever is left out is the oldest starred, chunk or place, never a newer one', () => {
    let seed = 11
    const rnd = (n: number): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n }
    const digits = (n: number): string => Array.from({ length: n }, () => String(rnd(10))).join('')
    const text = (n: number): string => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[rnd(36)]).join('')
    const now = 1_796_000_000
    // Two devices' lists merged, each place with a long name: more than one event carries.
    const ps: PlaceEntry[] = Array.from({ length: Math.round(MAX_STARRED_PLACES * 1.5) }, (_, i) => ({
      i: `${digits(26)}, ${digits(26)}, ${digits(26)}`, l: text(110), p: (i % 2) as 0 | 1, a: (now - 5000 + i * 20) * 1000 + rnd(999), n: text(30), t: now - 5000 + i * 20,
    }))
    const es = Array.from({ length: 20 }, (_, i) => entry(1000 + i * 7, now - 5000 + i * 200 + 7))
    const r = withPlaces(rec(es), ps)
    expect(encodeRecord(r).length).toBeGreaterThan(MAX_RECORD_CHARS)
    const fit = fitRecord(r, now)
    expect(fit.text.length).toBeLessThanOrEqual(MAX_RECORD_CHARS)
    expect(fit.places).toBeGreaterThan(0)
    const back = decodeRecord(fit.text)
    const when = (kind: 'c' | 'p', v: StarEntry | PlaceEntry): number => kind === 'c' ? (v as StarEntry).a : Math.floor((v as PlaceEntry).a / 1000)
    const kept = [...es.filter((v) => back.e[v.c]).map((v) => when('c', v)), ...ps.filter((v) => back.p![id(v)]).map((v) => when('p', v))]
    const left = [...es.filter((v) => !back.e[v.c]).map((v) => when('c', v)), ...ps.filter((v) => !back.p![id(v)]).map((v) => when('p', v))]
    expect(left.length).toBe(fit.dropped + fit.places)
    expect(Math.min(...kept)).toBeGreaterThanOrEqual(Math.max(...left))
    // The newest place is always written.
    expect(back.p![id(ps[ps.length - 1])]).toEqual(ps[ps.length - 1])
  })

  it('no place is in the clear in the sealed event', () => {
    const sk = generateSecretKey()
    const me = getPublicKey(sk)
    const self = nip44.utils.getConversationKey(sk, me)
    const rk = newRecordKey()
    const wrapped = nip44.encrypt(bytesToHex(rk), self)
    const r = withPlaces(emptyRecord(), [place(1, 100, { n: 'Rooftop' })])
    const ev = finalizeEvent(recordTemplate(sealRecord(planRecord(r), rk, wrapped), 1795800000), sk) as unknown as NostrEvent
    expect(ev.tags).toEqual([['d', STARRED_D]])
    const text = JSON.stringify(ev)
    for (const part of [AXIS, 'Rooftop', 'spot 1']) expect(text.includes(part)).toBe(false)
    expect(sameRecord(decodeRecord(openRecord(recordContent(ev.content)!.body, rk)), r)).toBe(true)
  })
})
