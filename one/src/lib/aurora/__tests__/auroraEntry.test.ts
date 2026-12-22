/**
 * auroraEntry.test.ts - an Aurora entry as DECK-0010 §8.8 writes and reads it: the template's tags; every check of
 * §8.8.7 refusing its case; one standing per owner (earliest placed, then the lower id; picked-up ones out); the order
 * of §8.8.8 and its tie; mutes, by owner and by Aurora; your own always seen; the 64-entry cap with your own not
 * counted and bags without an Aurora not counted; newest bags never older than seen; one entry per owner on rewrite.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { positionHex, type NostrEvent } from '../../events'
import type { Position } from '../../space'
import {
  AURORA_KIND, ROOM_CHECKS, auroraMuteTag, auroraMutesIn, auroraTemplate, checkOrder, firstAurora, firstOrder, newestBags, oneAuroraEntry,
  oneStanding, pickUpFields, placingFields, readAuroraEntry, readRoom, recolourFields, roomBaseOf, tidyColor, viewerSees,
  type Aurora, type AuroraMutes, type ReadContext,
} from '../auroraEntry'

const SK = generateSecretKey()
const PK = getPublicKey(SK)
const BASE: Position = roomBaseOf({ x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n })
const AT: Position = { x: BASE.x + 17n, y: BASE.y + 4000n, z: BASE.z + 9n }
const T = 1_795_000_000
const NONE: AuroraMutes = { owners: new Set(), auroras: new Set() }

const sign = (t: ReturnType<typeof auroraTemplate>, sk = SK): NostrEvent => finalizeEvent(t, sk) as NostrEvent
const ctx = (o: Partial<ReadContext> = {}): ReadContext => ({ bagPubkey: PK, bagCreatedAt: T + 100, roomBase: BASE, nowS: T + 100, verify: () => true, ...o })
const entry = (o: { at?: Position; plane?: 0 | 1; color?: string; placed?: number; createdAt?: number; out?: boolean } = {}): NostrEvent =>
  sign(auroraTemplate({ at: o.at ?? AT, plane: o.plane ?? 0, color: o.color ?? '#3a2fd0', placed: o.placed ?? T, createdAt: o.createdAt ?? T + 10, out: o.out }))
/** An entry with its tags edited, signed again (so only the edited rule can refuse it). */
const edited = (f: (tags: string[][]) => string[][]): NostrEvent => {
  const e = entry()
  return sign({ kind: e.kind, created_at: e.created_at, content: e.content, tags: f(e.tags.map((t) => [...t])) })
}

describe('an Aurora entry, written (§8.8.4, §8.8.6)', () => {
  it('carries exactly the spec\'s tags, in its order, and no content', () => {
    const t = auroraTemplate({ at: AT, plane: 1, color: '#ff00aa', placed: T, createdAt: T + 5 })
    expect(t.kind).toBe(3344)
    expect(t.content).toBe('')
    expect(t.tags).toEqual([['version', '1'], ['C', positionHex(AT, 1)], ['color', '#ff00aa'], ['placed', String(T)], ['-']])
    expect(auroraTemplate({ at: AT, plane: 1, color: '#ff00aa', placed: T, createdAt: T + 5, out: true }).tags).toContainEqual(['status', 'out'])
  })

  it('placing sets placed to now; a colour change keeps placed; a pick-up keeps it and marks it out', () => {
    const p = placingFields(AT, 0, '#123456', T + 50)
    expect(p).toMatchObject({ placed: T + 50, createdAt: T + 50 })
    expect(recolourFields(p, '#abcdef', T + 120)).toMatchObject({ color: '#abcdef', placed: T + 50, createdAt: T + 120 })
    expect(pickUpFields(p, T + 200)).toMatchObject({ out: true, placed: T + 50, color: '#123456' })
  })

  it('tidies a colour to lowercase #rrggbb, or refuses it', () => {
    expect(tidyColor('#ABC')).toBe('#aabbcc')
    expect(tidyColor(' #A1B2C3 ')).toBe('#a1b2c3')
    expect(tidyColor('red')).toBeNull()
  })
})

describe('an Aurora entry, read (§8.8.7)', () => {
  it('reads a good entry', () => {
    const a = readAuroraEntry(entry({ plane: 1 }), ctx())!
    expect(a).toMatchObject({ owner: PK, plane: 1, color: '#3a2fd0', placed: T, createdAt: T + 10, out: false })
    expect(a.at).toEqual(AT)
    expect(readAuroraEntry(entry({ out: true }), ctx())!.out).toBe(true)
  })

  it('refuses one signed by anyone but the bag\'s author, a bad id, or a signature that fails', () => {
    expect(readAuroraEntry(sign(auroraTemplate({ at: AT, plane: 0, color: '#3a2fd0', placed: T, createdAt: T + 10 }), generateSecretKey()), ctx())).toBeNull()
    expect(readAuroraEntry({ ...entry(), id: 'f'.repeat(64) }, ctx())).toBeNull()
    expect(readAuroraEntry(entry(), ctx({ verify: () => false }))).toBeNull()
    expect(readAuroraEntry({ ...entry(), kind: 1 }, ctx())).toBeNull()
  })

  it('refuses each tag missing, twice, malformed or unknown', () => {
    expect(readAuroraEntry(edited((t) => t.filter((x) => x[0] !== 'color')), ctx())).toBeNull()
    expect(readAuroraEntry(edited((t) => [...t, ['color', '#000000']]), ctx())).toBeNull()
    expect(readAuroraEntry(edited((t) => t.map((x) => (x[0] === 'color' ? ['color', '#ABCDEF'] : x))), ctx())).toBeNull()
    expect(readAuroraEntry(edited((t) => t.map((x) => (x[0] === 'color' ? ['color', '#3a2fd0', 'x'] : x))), ctx())).toBeNull()
    expect(readAuroraEntry(edited((t) => t.map((x) => (x[0] === 'version' ? ['version', '2'] : x))), ctx())).toBeNull()
    expect(readAuroraEntry(edited((t) => t.map((x) => (x[0] === 'placed' ? ['placed', '01'] : x))), ctx())).toBeNull()
    expect(readAuroraEntry(edited((t) => t.map((x) => (x[0] === 'C' ? ['C', 'zz'] : x))), ctx())).toBeNull()
    expect(readAuroraEntry(edited((t) => [...t, ['status', 'on']]), ctx())).toBeNull()
    expect(readAuroraEntry(edited((t) => [...t, ['status', 'out'], ['status', 'out']]), ctx())).toBeNull()
  })

  it('refuses a coordinate outside the room; the twin plane is the same room', () => {
    expect(readAuroraEntry(entry({ at: { ...AT, x: BASE.x - 1n } }), ctx())).toBeNull()
    expect(readAuroraEntry(entry({ at: { ...AT, y: BASE.y + 4096n } }), ctx())).toBeNull()
    expect(readAuroraEntry(entry({ plane: 1 }), ctx())).not.toBeNull()
  })

  it('refuses a bag dated more than 300 s ahead, and placed > created_at or created_at > the bag\'s', () => {
    expect(readAuroraEntry(entry(), ctx({ bagCreatedAt: T + 100 + 301 }))).toBeNull()
    expect(readAuroraEntry(entry(), ctx({ bagCreatedAt: T + 100 + 300 }))).not.toBeNull()
    expect(readAuroraEntry(entry({ placed: T + 11, createdAt: T + 10 }), ctx())).toBeNull()
    expect(readAuroraEntry(entry({ createdAt: T + 101 }), ctx())).toBeNull()
  })
})

const A = (owner: string, placed: number, o: Partial<Aurora> = {}): Aurora => ({ owner, id: o.id ?? owner.slice(0, 2).repeat(32), at: AT, plane: 0, color: '#3a2fd0', placed, createdAt: placed, out: false, ...o })
const P = (c: string): string => c.repeat(64)

describe('one per owner, the order, mutes (§8.8.7, §8.8.8)', () => {
  it('keeps the earliest placed of an owner\'s entries, then the lower id; picked-up ones stand for nothing', () => {
    expect(oneStanding([A(P('a'), 20), A(P('a'), 10, { id: P('9') })])!.placed).toBe(10)
    expect(oneStanding([A(P('a'), 10, { id: P('9') }), A(P('a'), 10, { id: P('1') })])!.id).toBe(P('1'))
    expect(oneStanding([A(P('a'), 5, { out: true }), A(P('a'), 9)])!.placed).toBe(9)
    expect(oneStanding([A(P('a'), 5, { out: true })])).toBeNull()
  })

  it('first is the smaller placed, a tie going to the lower pubkey', () => {
    expect(firstOrder(A(P('b'), 1), A(P('a'), 2))).toBeLessThan(0)
    expect(firstOrder(A(P('b'), 1), A(P('a'), 1))).toBeGreaterThan(0)
    expect(firstAurora([A(P('c'), 3), A(P('b'), 1), A(P('a'), 1)], NONE)!.owner).toBe(P('a'))
  })

  it('a muted owner or a muted Aurora is passed over; your own is always seen; the toggle sets one aside', () => {
    const s = [A(P('a'), 1), A(P('b'), 2), A(P('c'), 3)]
    expect(firstAurora(s, { owners: new Set([P('a')]), auroras: new Set() })!.owner).toBe(P('b'))
    expect(firstAurora(s, { owners: new Set(), auroras: new Set([P('a'), P('b')]) })!.owner).toBe(P('c'))
    expect(viewerSees(s, P('c'), NONE)!.owner).toBe(P('c'))
    expect(viewerSees(s, P('d'), NONE, new Set([P('a')]))!.owner).toBe(P('b'))
    expect(viewerSees([], P('d'), NONE)).toBeNull()
  })

  it('the mute tag names the owner and the room, read back for that room only', () => {
    const tag = auroraMuteTag(P('a'), P('e'))
    expect(tag).toEqual(['aurora', P('a'), P('e')])
    expect([...auroraMutesIn([tag, ['p', P('b')], ['aurora', P('c'), P('f')]], P('e'))]).toEqual([P('a')])
  })
})

const bag = (pubkey: string, created_at: number, id = P(pubkey[0] === 'f' ? '0' : 'f')) => ({ pubkey, created_at, id })

describe('the bags of a room (§8.8.5, §8.8.8)', () => {
  it('keeps each author\'s newest, then the lower id, and never one older than already seen', () => {
    const seen = new Map<string, number>()
    const first = newestBags([bag(P('a'), 10), bag(P('a'), 20), bag(P('b'), 5, P('2')), bag(P('b'), 5, P('1'))], seen)
    expect(first.map((b) => [b.pubkey, b.created_at, b.id])).toEqual([[P('a'), 20, P('f')], [P('b'), 5, P('1')]])
    expect(newestBags([bag(P('a'), 15)], seen)).toEqual([])
    expect(newestBags([bag(P('a'), 25)], seen)).toHaveLength(1)
  })

  it('opens your own first, then the others oldest first, muted owners left out', () => {
    const bags = [bag(P('c'), 30), bag(P('a'), 10), bag(P('m'), 1), bag(P('b'), 20)]
    expect(checkOrder(bags, P('b'), { owners: new Set([P('m')]), auroras: new Set() }).map((b) => b.pubkey)).toEqual([P('b'), P('a'), P('c')])
  })

  it('checks at most 64 Aurora entries: your own never counted, a bag holding none counts nothing', async () => {
    const me = P('0')
    // 70 other owners each holding one Aurora entry, a bag of shards before them, and yours last in age.
    const others = Array.from({ length: 70 }, (_, i) => ({ pubkey: 'e' + (i + 1).toString(16).padStart(63, '0'), created_at: 100 + i, id: P('f') }))
    const shardsOnly = { pubkey: P('9'), created_at: 1, id: P('f') }
    const mine = { pubkey: me, created_at: 9999, id: P('f') }
    const r = await readRoom([...others, shardsOnly, mine], {
      me, mutes: NONE,
      open: async (b) => (b === shardsOnly ? [{ kind: 33331 }] : [{ kind: AURORA_KIND, owner: b.pubkey }]),
      read: (e) => A((e as { owner: string }).owner, 1),
    })
    expect(ROOM_CHECKS).toBe(64)
    expect(r.checked).toBe(64)
    expect(r.capped).toBe(true)
    expect(r.owners.has(me)).toBe(true)
    expect(r.owners.size).toBe(65)
    expect(r.owners.has(others[63].pubkey)).toBe(true)
    expect(r.owners.has(others[64].pubkey)).toBe(false)
  })

  it('an owner whose every entry is out is kept as none standing, so the pick-up is a change', async () => {
    const r = await readRoom([bag(P('a'), 1)], { me: P('0'), mutes: NONE, open: async () => [{ kind: AURORA_KIND }], read: () => A(P('a'), 1, { out: true }) })
    expect(r.owners.get(P('a'))).toBeNull()
  })
})

describe('one entry per owner on rewrite (§8.8.4)', () => {
  it('keeps only the owner\'s newest Aurora entry and drops anyone else\'s', () => {
    const old = { kind: AURORA_KIND, pubkey: P('a'), created_at: 1, id: P('2') }
    const newer = { kind: AURORA_KIND, pubkey: P('a'), created_at: 2, id: P('3') }
    const foreign = { kind: AURORA_KIND, pubkey: P('b'), created_at: 3, id: P('4') }
    const shard = { kind: 33331, pubkey: P('a'), created_at: 0, id: P('5') }
    expect(oneAuroraEntry([old, shard, newer, foreign], P('a'))).toEqual([shard, newer])
    expect(oneAuroraEntry([shard, foreign], P('a'))).toEqual([shard])
  })
})
