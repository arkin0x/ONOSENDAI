/**
 * markerEntry.test.ts - the Region Marker as a bag entry (DECK-0010 §8.19, cyberspace draft #159 at 76fa65a), read by
 * this client's code: every entry case of the spec's vectors (decks/marker-vectors.json) with its verdict, which Marker
 * a viewer sees (your own first, then the earliest placed, ties to the lower owner key, mutes and set-aside left out),
 * the 64 checked, the mute tag's shape, a signed entry's round trip, and its tier: only "12", every other dropped.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { verifyEvent } from 'nostr-tools/pure'
import vectors from './fixtures/marker-vectors.json'
import type { NostrEvent } from '../../events'
import type { Position } from '../../space'
import {
  MARKER_KIND, MARKER_MUTE_TAG, MARKER_TIER, checkMarkerTags, cutTitle, descriptionProblem, editFields, markerFieldsOf, markerMuteTag,
  markerSeen, markerTemplate, oneMarkerEntry, oneStandingMarker, pickUpFields, placingFields, readMarkerEntry, readMarkerRoom,
  tidyText, titleProblem, type Marker, type MarkerMutes,
} from '../markerEntry'
import { applyEdit, auroraMuteKey, mutedBy } from '../../muteList'

const base: Position = { x: BigInt(vectors.room.base.x), y: BigInt(vectors.room.base.y), z: BigInt(vectors.room.base.z) }
const BAG_AUTHOR = '1'.repeat(64)

type VEntry = { kind: number; pubkey: string; created_at: number; content: string; tags: string[][]; id?: string }
type VBag = { pubkey: string; created_at: number; id: string; markers: VEntry[] }

describe('the spec vectors', () => {
  it('match its constants', () => {
    const c = vectors.constants
    expect([c.entry_kind, c.room_height, c.title_max_code_points, c.description_max_code_points, c.max_checked, c.mute_tag]).toEqual([MARKER_KIND, 12, 32, 280, 64, MARKER_MUTE_TAG])
    expect(c.supported_tiers).toEqual([MARKER_TIER])
  })

  for (const v of vectors.entries) {
    it(`entry: ${v.name}`, () => {
      const m = checkMarkerTags(v.entry as VEntry, { bagPubkey: BAG_AUTHOR, bagCreatedAt: v.bag_created_at, roomBase: base, nowS: v.bag_created_at })
      expect(m !== null, v.note).toBe(v.valid)
      if (m && 'standing' in v) expect(!m.out).toBe(v.standing)
    })
  }

  // The order cases: one standing Marker per owner, then which the viewer sees.
  for (const v of vectors.order) {
    it(`order: ${v.name}`, async () => {
      const view = v.viewer as { viewer: string; mutedOwners?: string[]; mutedMarkers?: string[]; setAside?: string[] }
      const mutes: MarkerMutes = { owners: new Set(view.mutedOwners ?? []), markers: new Set(view.mutedMarkers ?? []) }
      const bags = v.bags as VBag[]
      const read = await readMarkerRoom(bags, {
        me: view.viewer, mutes,
        open: async (b) => b.markers,
        read: (e, b) => checkMarkerTags(e as VEntry, { bagPubkey: b.pubkey, bagCreatedAt: b.created_at, roomBase: base, nowS: b.created_at }),
      })
      const standing = [...read.owners.values()].filter((m): m is Marker => m !== null)
      const seen = markerSeen(standing, view.viewer, mutes, new Set(view.setAside ?? []))
      expect(seen ? { owner: seen.owner, title: seen.title } : null, v.note).toEqual(v.seen)
    })
  }

  // The 64: seventy strangers, bag i written at T + 2000 + i and its Marker placed at T + 1000 - i.
  const T = vectors.checked.T
  const C = (vectors.entries[0].entry as VEntry).tags.find((t) => t[0] === 'C')![1]
  const owner = (n: number): string => n.toString(16).padStart(64, '0')
  const entry = (pk: string, placed: number, title: string, id: string): VEntry => ({ kind: MARKER_KIND, pubkey: pk, created_at: placed, content: '', id, tags: [['version', '1'], ['tier', '12'], ['C', C], ['title', title], ['placed', String(placed)], ['-']] })
  const stalls = (viewer: string): VBag[] => {
    const out: VBag[] = [{ pubkey: owner(0x100), created_at: T, id: owner(1), markers: [] }]
    for (let i = 1; i <= 70; i++) out.push({ pubkey: owner(0x100 + i), created_at: T + 2000 + i, id: owner(0x1000 + i), markers: [entry(owner(0x100 + i), T + 1000 - i, `Stall ${i}`, owner(0x2000 + i))] })
    if (viewer === 'f'.repeat(64)) out.push({ pubkey: viewer, created_at: T + 5000, id: owner(0x3000), markers: [entry(viewer, T + 4000, 'Mine', owner(0x3001))] })
    return out
  }
  for (const c of vectors.checked.cases) {
    it(`checked: ${c.name}`, async () => {
      const mutes: MarkerMutes = { owners: new Set((c as { muted_owners?: string[] }).muted_owners ?? []), markers: new Set() }
      const read = await readMarkerRoom(stalls(c.viewer), {
        me: c.viewer, mutes, open: async (b) => b.markers,
        read: (e, b) => checkMarkerTags(e as VEntry, { bagPubkey: b.pubkey, bagCreatedAt: b.created_at, roomBase: base, nowS: b.created_at }),
      })
      const standing = [...read.owners.values()].filter((m): m is Marker => m !== null)
      expect(markerSeen(standing, c.viewer, mutes)?.title, c.note).toBe(c.seen)
      // The spec counts the viewer's own among those checked; this read counts only what the 64 hold.
      expect(read.checked + (c.viewer === 'f'.repeat(64) ? 1 : 0)).toBe(c.checked)
    })
  }

  it('the mute tag is the private item the vectors give', () => {
    expect(markerMuteTag(vectors.mute.owner, vectors.mute.room_lookup_id)).toEqual(vectors.mute.tag)
    expect(JSON.stringify([markerMuteTag(vectors.mute.owner, vectors.mute.room_lookup_id)])).toBe(vectors.mute.private_items_plaintext)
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

  it('is dropped without tier 12: missing, reserved, malformed or twice (§8.19.7)', () => {
    const t = markerTemplate(placingFields(at, 0, 'Quiet Stacks', '', 1_797_600_000))
    expect(readMarkerEntry(sign(t), ctx(1_797_600_000))).not.toBeNull()
    const retag = (tags: string[][]) => sign({ ...t, tags })
    expect(readMarkerEntry(retag(t.tags.filter((x) => x[0] !== 'tier')), ctx(1_797_600_000))).toBeNull()
    for (const v of ['16', '13', '012', '']) expect(readMarkerEntry(retag(t.tags.map((x) => (x[0] === 'tier' ? ['tier', v] : x))), ctx(1_797_600_000)), v).toBeNull()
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
})
