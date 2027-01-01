/**
 * markerEntry.test.ts - the Region Marker as a bag entry (DECK-0010 §8.19 as merged, decks/marker-vectors.json at
 * cyberspace master), read by this client's code: every entry case of the spec's vectors with its verdict, across the
 * four sealed tiers; which Marker a viewer sees in the Stack order (your own, then follows, then everyone else, the
 * earliest placed first among equals, mutes and set-aside left out); the 64 checked, follows opened first; the four
 * rooms where a viewer stands; the mute tag's shape; a signed entry's round trip at every tier; signs in a Grid bag.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { verifyEvent } from 'nostr-tools/pure'
import vectors from './fixtures/marker-vectors.json'
import type { NostrEvent } from '../../events'
import type { Position } from '../../space'
import { regionKeyAt } from '../../shardCrypto'
import {
  MARKER_KIND, MARKER_MUTE_TAG, MARKER_TIER_NAMES, checkMarkerTags, cutTitle, descriptionProblem, editFields, inRoomAt, markerFieldsOf,
  markerMuteTag, markerSeen, markerStack, markerTemplate, markerTierName, oneMarkerEntry, oneStandingMarker, pickUpFields, placingFields,
  readMarkerEntry, readMarkerRoom, roomBaseAt, tidyText, titleProblem, type Marker, type MarkerMutes,
} from '../markerEntry'
import { SEALED_TIERS } from '../markerTiers'
import { applyEdit, auroraMuteKey, mutedBy } from '../../muteList'

const big = (p: { x: string; y: string; z: string }): Position => ({ x: BigInt(p.x), y: BigInt(p.y), z: BigInt(p.z) })
const base: Position = big(vectors.room.base)
/** The gibson every entry case is checked at: it lies in one room of each sealed tier (vectors.rooms.at). */
const AT: Position = big(vectors.rooms.at)
const BAG_AUTHOR = '1'.repeat(64)

type VEntry = { kind: number; pubkey: string; created_at: number; content: string; tags: string[][]; id?: string }
type VBag = { pubkey: string; created_at: number; id: string; markers: VEntry[] }
type VView = { viewer: string; follows?: string[]; mutedOwners?: string[]; mutedMarkers?: string[]; setAside?: string[] }

const readAll = async (bags: VBag[], view: VView) => {
  const mutes: MarkerMutes = { owners: new Set(view.mutedOwners ?? []), markers: new Set(view.mutedMarkers ?? []) }
  const follows = new Set(view.follows ?? [])
  const read = await readMarkerRoom(bags, {
    me: view.viewer, mutes, follows,
    open: async (b) => b.markers,
    read: (e, b) => checkMarkerTags(e as VEntry, { bagPubkey: b.pubkey, bagCreatedAt: b.created_at, roomBase: base, nowS: b.created_at }),
  })
  const standing = [...read.owners.values()].filter((m): m is Marker => m !== null)
  const off = new Set(view.setAside ?? [])
  return { read, standing, seen: markerSeen(standing, view.viewer, mutes, off, follows), order: markerStack(standing, view.viewer, mutes, off, follows) }
}

describe('the spec vectors', () => {
  it('match its constants', () => {
    const c = vectors.constants
    expect([c.entry_kind, c.room_height, c.title_max_code_points, c.description_max_code_points, c.max_checked, c.mute_tag]).toEqual([MARKER_KIND, 12, 32, 280, 64, MARKER_MUTE_TAG])
    expect(c.supported_tiers.map(Number)).toEqual([...SEALED_TIERS])
    for (const [t, name] of Object.entries(c.tier_names)) expect(MARKER_TIER_NAMES[Number(t)]).toBe(name)
  })

  it('name the four rooms where a viewer stands, one per sealed tier, and the one query for their bags', () => {
    const at = { ...AT }
    for (const r of vectors.rooms.tiers) {
      const h = Number(r.tier)
      expect(markerTierName(h)).toBe(r.name)
      expect(roomBaseAt(at, h)).toEqual(big(r.base))
      expect(regionKeyAt(at, h, 16).lookupId).toBe(r.lookupId)
    }
    expect(vectors.rooms.query['#d']).toEqual(vectors.rooms.tiers.map((r) => r.lookupId))
    expect(vectors.room.lookup_id).toBe(vectors.rooms.tiers.find((r) => r.tier === '12')!.lookupId)
  })

  for (const v of vectors.entries) {
    it(`entry: ${v.name}`, () => {
      // These vectors are a reader of the four sealed tiers (marker-reference.mjs), which drops a sign as a height it
      // does not support; a sign in a Grid bag is checked against marker-names-vectors.json (nameRecord.test.ts).
      const m = checkMarkerTags(v.entry as VEntry, { bagPubkey: BAG_AUTHOR, bagCreatedAt: v.bag_created_at, roomBase: AT, roomHeight: v.bag_height, nowS: v.bag_created_at, tiers: SEALED_TIERS })
      expect(m !== null, v.note).toBe(v.valid)
      if (m && 'standing' in v) expect(!m.out).toBe(v.standing)
      if (m) expect(m.tier).toBe(Number((v.entry as VEntry).tags.find((t) => t[0] === 'tier')![1]))
    })
  }

  // The order cases: one standing Marker per owner, then which the viewer sees, and the whole Stack order.
  for (const v of vectors.order) {
    it(`order: ${v.name}`, async () => {
      const view = v.viewer as VView
      const { seen, order } = await readAll(v.bags as VBag[], view)
      expect(seen ? { owner: seen.owner, title: seen.title } : null, v.note).toEqual(v.seen)
      expect(!!seen && seen.owner === view.viewer).toBe(v.own)
      expect(order.map((m) => m.owner)).toEqual(v.order)
    })
  }

  // The 64: seventy strangers, bag i written at T + 2000 + i and its Marker placed at T + 1000 - i (marker-vectors.mjs).
  const T = vectors.checked.T
  const C = (vectors.order[0].bags[0].markers[0] as VEntry).tags.find((t) => t[0] === 'C')![1]
  const owner = (n: number): string => n.toString(16).padStart(64, '0')
  const entry = (pk: string, placed: number, title: string, id: string): VEntry => ({ kind: MARKER_KIND, pubkey: pk, created_at: placed, content: '', id, tags: [['version', '1'], ['tier', '12'], ['C', C], ['title', title], ['placed', String(placed)], ['-']] })
  const stalls = (viewer: string): VBag[] => {
    const out: VBag[] = [{ pubkey: owner(0x100), created_at: T, id: owner(1), markers: [] }]
    for (let i = 1; i <= 70; i++) out.push({ pubkey: owner(0x100 + i), created_at: T + 2000 + i, id: owner(0x1000 + i), markers: [entry(owner(0x100 + i), T + 1000 - i, `Stall ${i}`, owner(0x2000 + i))] })
    if (viewer === 'f'.repeat(64)) out.push({ pubkey: viewer, created_at: T + 99999, id: owner(0x3000), markers: [entry(viewer, T + 99999, 'Mine', owner(0x3001))] })
    return out
  }
  for (const c of vectors.checked.cases) {
    it(`checked: ${c.name}`, async () => {
      const x = c as { viewer: string; muted_owners?: string[]; follows?: string[] }
      const { read, seen } = await readAll(stalls(c.viewer), { viewer: x.viewer, mutedOwners: x.muted_owners, follows: x.follows })
      expect(seen?.title, c.note).toBe(c.seen)
      // The spec counts the viewer's own among those checked; this read counts only what the 64 hold.
      expect(read.checked + (c.viewer === 'f'.repeat(64) ? 1 : 0)).toBe(c.checked)
    })
  }

  it('the mute tag is the private item the vectors give', () => {
    expect(markerMuteTag(vectors.mute.owner, vectors.mute.room_lookup_id)).toEqual(vectors.mute.tag)
    expect(JSON.stringify([markerMuteTag(vectors.mute.owner, vectors.mute.room_lookup_id)])).toBe(vectors.mute.private_items_plaintext)
  })
})

describe('tiers in one bag', () => {
  const entryOf = (tier: string, placed: number, id: string, pk = BAG_AUTHOR): VEntry => ({
    kind: MARKER_KIND, pubkey: pk, created_at: placed, content: '', id,
    tags: [['version', '1'], ['tier', tier], ['C', (vectors.entries[0].entry as VEntry).tags.find((t) => t[0] === 'C')![1]], ['title', `T${tier}`], ['placed', String(placed)], ['-']],
  })
  const ctx = (h: number) => ({ bagPubkey: BAG_AUTHOR, bagCreatedAt: 2000, roomBase: AT, roomHeight: h, nowS: 2000 })

  it('keeps a sign of each public tier only in a Grid bag, beside the Grid Marker, each for its own tier', () => {
    for (const t of ['20', '24', '30']) {
      expect(checkMarkerTags(entryOf(t, 1000, 'a'), ctx(12))?.tier).toBe(Number(t))
      for (const h of [5, 8, 16]) expect(checkMarkerTags(entryOf(t, 1000, 'a'), ctx(h))).toBeNull()
    }
    const grid = checkMarkerTags(entryOf('12', 1000, 'b'), ctx(12))!
    const sign = checkMarkerTags(entryOf('20', 900, 'a'), ctx(12))!
    // A sign, however early, never stands in for the Grid Marker; each tier keeps its own.
    expect(oneStandingMarker([sign, grid])).toBe(grid)
    expect(oneStandingMarker([sign, grid], 20)).toBe(sign)
    expect(oneStandingMarker([sign, grid], 24)).toBeNull()
  })

  it('counts only the asked tier toward the 64, and reads only it', async () => {
    const bags: VBag[] = Array.from({ length: 40 }, (_, i) => {
      const pk = (0x500 + i).toString(16).padStart(64, '0')
      return { pubkey: pk, created_at: 1500 + i, id: pk, markers: [entryOf('20', 1000 + i, `s${i}`, pk), entryOf('12', 1000 + i, `g${i}`, pk)] }
    })
    const read = (tier: number) => readMarkerRoom(bags, {
      me: '', mutes: { owners: new Set(), markers: new Set() }, tier, open: async (b) => b.markers,
      read: (e, b) => checkMarkerTags(e as VEntry, { bagPubkey: b.pubkey, bagCreatedAt: 2000, roomBase: AT, roomHeight: 12, nowS: 2000 }),
    })
    const grid = await read(12)
    expect(grid.checked).toBe(40)
    expect([...grid.owners.values()].every((m) => m?.tier === 12)).toBe(true)
    const signs = await read(20)
    expect(signs.checked).toBe(40)
    expect([...signs.owners.values()].every((m) => m?.tier === 20)).toBe(true)
  })

  it('has height-aware room helpers', () => {
    const b = roomBaseAt(AT, 5)
    expect(inRoomAt({ ...b, x: b.x + 31n }, AT, 5)).toBe(true)
    expect(inRoomAt({ ...b, x: b.x + 32n }, AT, 5)).toBe(false)
    expect(inRoomAt({ ...b, x: b.x + 32n }, AT, 8)).toBe(true)
  })
})

describe('the mute list', () => {
  const owner = 'a'.repeat(64), lookup = vectors.mute.room_lookup_id
  it('reads a marker tag as one owner muted in one room, and never your own', () => {
    expect(mutedBy([['marker', owner, lookup]], null).markers).toEqual(new Set([auroraMuteKey(owner, lookup)]))
    expect(mutedBy([['marker', owner, lookup]], owner).markers).toBeUndefined()
    expect(mutedBy([['marker', owner, 'not-a-lookup']], null).markers).toBeUndefined()
  })
  it('adds it to the private half only, once, and removes it from both', () => {
    const add = applyEdit({ publicTags: [], privateTags: [] }, { op: 'add', tag: ['marker', owner, lookup], private: true })
    expect(add).toEqual({ publicTags: [], privateTags: [['marker', owner, lookup]], changed: true })
    expect(applyEdit(add, { op: 'add', tag: ['marker', owner, lookup], private: true }).changed).toBe(false)
    // The same owner in another room is another entry.
    expect(applyEdit(add, { op: 'add', tag: ['marker', owner, 'b'.repeat(64)], private: true }).privateTags).toHaveLength(2)
    expect(applyEdit(add, { op: 'remove', tag: ['marker', owner, lookup] })).toEqual({ publicTags: [], privateTags: [], changed: true })
  })
})

describe('the text', () => {
  it('holds a title to 1 to 32 code points on one line', () => {
    expect(titleProblem('The Quiet Stacks')).toBeNull()
    expect(titleProblem('😀'.repeat(32))).toBeNull()
    expect(titleProblem('😀'.repeat(33))).toBe('title too long')
    expect(titleProblem('   ')).toBe('title empty')
    expect(titleProblem('a\u2028b')).toBe('title has a control character')
    expect(descriptionProblem('line one\nline two')).toBeNull()
    expect(descriptionProblem('a\rb')).toBe('description has a control character')
  })
  it('keeps what was typed, line breaks made \\n', () => {
    expect(tidyText('  Spaced  ', 'a\r\nb\rc')).toEqual({ title: '  Spaced  ', description: 'a\nb\nc' })
    expect(tidyText('', 'x')).toBeNull()
  })
  it('cuts a chip\'s name with "..."', () => {
    expect(cutTitle('SHORT', 24)).toBe('SHORT')
    expect(cutTitle('THE VERY LONG NAME OF A QUIET PLACE', 24)).toBe('THE VERY LONG NAME OF...')
  })
})

describe('a signed entry', () => {
  const sk = generateSecretKey()
  const me = getPublicKey(sk)
  const at = { x: base.x + 100n, y: base.y + 7n, z: base.z + 4000n }
  const sign = (t: ReturnType<typeof markerTemplate>): NostrEvent => finalizeEvent(t, sk) as NostrEvent
  const ctx = (bagAt: number) => ({ bagPubkey: me, bagCreatedAt: bagAt, roomBase: base, nowS: bagAt, verify: (e: NostrEvent) => verifyEvent(e) })

  it('reads back as written: placed, edited, picked up, placed again', () => {
    const placed = sign(markerTemplate(placingFields(at, 0, 'Quiet Stacks', 'Old servers.\nWalk in slowly.', 1_797_600_000)))
    expect(placed.tags.map((t) => t[0])).toEqual(['version', 'tier', 'C', 'title', 'placed', '-'])
    expect(placed.tags).toContainEqual(['tier', '12'])
    const m = readMarkerEntry(placed, ctx(1_797_600_010))!
    expect(m).toMatchObject({ owner: me, at, plane: 0, title: 'Quiet Stacks', description: 'Old servers.\nWalk in slowly.', placed: 1_797_600_000, out: false })

    const f = markerFieldsOf(placed)!
    const edited = sign(markerTemplate(editFields(f, 'Quiet Stacks, renamed', '', 1_797_600_100)))
    expect(readMarkerEntry(edited, ctx(1_797_600_100))).toMatchObject({ title: 'Quiet Stacks, renamed', placed: 1_797_600_000, createdAt: 1_797_600_100 })

    const out = sign(markerTemplate(pickUpFields(markerFieldsOf(edited)!, 1_797_600_200)))
    expect(out.tags).toContainEqual(['status', 'out'])
    const back = readMarkerEntry(out, ctx(1_797_600_200))!
    expect(back.out).toBe(true)
    expect(oneStandingMarker([back])).toBeNull()

    const again = sign(markerTemplate(placingFields(at, 0, 'Quiet Stacks', '', 1_797_600_300)))
    expect(readMarkerEntry(again, ctx(1_797_600_300))).toMatchObject({ placed: 1_797_600_300, out: false })
  })

  it('is refused when changed after signing, signed by another, or in another room', () => {
    const e = sign(markerTemplate(placingFields(at, 0, 'Quiet Stacks', '', 1_797_600_000)))
    expect(readMarkerEntry({ ...e, content: 'changed' }, ctx(1_797_600_000))).toBeNull()
    expect(readMarkerEntry(e, { ...ctx(1_797_600_000), bagPubkey: 'b'.repeat(64) })).toBeNull()
    expect(readMarkerEntry(e, { ...ctx(1_797_600_000), roomBase: { ...base, x: base.x + 4096n } })).toBeNull()
    // A bag dated too far ahead of the reader's clock is not read.
    expect(readMarkerEntry(e, { ...ctx(1_797_600_000), bagCreatedAt: 1_797_700_000 })).toBeNull()
  })

  it('writes and reads back every tier, each in the room of its own height (a sign in the Grid)', () => {
    for (const tier of [5, 8, 12, 16, 20, 24, 30]) {
      const e = sign(markerTemplate(placingFields(at, 0, 'Quiet Stacks', '', 1_797_600_000, tier)))
      expect(e.tags).toContainEqual(['tier', String(tier)])
      const h = tier > 16 ? 12 : tier
      expect(readMarkerEntry(e, { ...ctx(1_797_600_000), roomBase: at, roomHeight: h })).toMatchObject({ tier, placed: 1_797_600_000 })
      const f = markerFieldsOf(e)!
      expect(f.tier).toBe(tier)
      expect(editFields(f, 'New', '', 1_797_600_100).tier).toBe(tier)
      expect(pickUpFields(f, 1_797_600_100).tier).toBe(tier)
    }
  })

  it('is dropped when its tier is missing, reserved, malformed, twice or not its room\'s height (§8.19.7)', () => {
    const t = markerTemplate(placingFields(at, 0, 'Quiet Stacks', '', 1_797_600_000))
    expect(readMarkerEntry(sign(t), ctx(1_797_600_000))).not.toBeNull()
    const retag = (tags: string[][]) => sign({ ...t, tags })
    expect(readMarkerEntry(retag(t.tags.filter((x) => x[0] !== 'tier')), ctx(1_797_600_000))).toBeNull()
    for (const v of ['16', '13', '28', '012', '']) expect(readMarkerEntry(retag(t.tags.map((x) => (x[0] === 'tier' ? ['tier', v] : x))), ctx(1_797_600_000)), v).toBeNull()
    expect(readMarkerEntry(retag([...t.tags, ['tier', '12']]), ctx(1_797_600_000))).toBeNull()
    expect(readMarkerEntry(retag(t.tags.map((x) => (x[0] === 'tier' ? ['tier', '12', 'x'] : x))), ctx(1_797_600_000))).toBeNull()
  })

  it('stays one per owner in a bag being rewritten: the newest written', () => {
    const a = sign(markerTemplate(placingFields(at, 0, 'A', '', 1_797_600_000)))
    const b = sign(markerTemplate(editFields(markerFieldsOf(a)!, 'B', '', 1_797_600_100)))
    const other = { ...a, pubkey: 'c'.repeat(64) }
    const kept = oneMarkerEntry([a, other, b, { kind: 3344, pubkey: me }], me)
    expect(kept).toEqual([other, b, { kind: 3344, pubkey: me }])
  })

  it('stays one per owner and tier: a Grid Marker and a sign of each public tier side by side', () => {
    const g1 = sign(markerTemplate(placingFields(at, 0, 'G', '', 1_797_600_000)))
    const g2 = sign(markerTemplate(editFields(markerFieldsOf(g1)!, 'G2', '', 1_797_600_100)))
    const s1 = sign(markerTemplate(placingFields(at, 0, 'L', '', 1_797_600_000, 20)))
    const s2 = sign(markerTemplate(editFields(markerFieldsOf(s1)!, 'L2', '', 1_797_600_100)))
    const n1 = sign(markerTemplate(placingFields(at, 0, 'N', '', 1_797_600_000, 24)))
    expect(oneMarkerEntry([g1, s1, g2, s2, n1], me)).toEqual([g2, s2, n1])
    // One tier named: only its entries are thinned.
    expect(oneMarkerEntry([g1, s1, g2, s2, n1], me, 20)).toEqual([g1, g2, s2, n1])
  })
})
