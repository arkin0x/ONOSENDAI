/**
 * markers.test.ts - the Region Marker in play (store/useMarkers.ts, store/markerSync.ts): a room's bags read into the
 * Marker you see (your own first, then the earliest placed; muted owners and Markers left out, one set aside for the
 * visit too), placing and picking up within 16 gibsons as signed entries written into your bag, your entries carried to
 * your other devices, and the sign on crossing in, once per crossing. Every socket is answered here: nothing is sent.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import type { EventTemplate, NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { markerTemplate, placingFields, MARKER_KIND } from '../../lib/marker/markerEntry'
import { setMarkerOnForTest } from '../../lib/marker/markerFlag'
import { auroraMuteKey } from '../../lib/muteList'
import {
  NONE_LEFT, TOO_FAR, beginMarkerPlacing, markersFree, ownMarkerStandingAt, pickUpMarker, placeMarker, resetMarkersForTest,
  setMarkerDeps, takeMarkerRoom, toggleMarker, useMarkers,
} from '../useMarkers'
import { ownMarkerIn, resetOwnMarkersForTest } from '../markerOwn'
import { markersAdopt, markersLocal, MARKER_RULES } from '../markerSync'
import type { RoomBags } from '../useAuroras'

const LOOKUP = 'f'.repeat(63) + '1'
const KEY = new Uint8Array(32).fill(7)
const base: Position = { x: 12288n, y: 8192n, z: 28672n }
const at = (dx: bigint): Position => ({ x: base.x + dx, y: base.y + 10n, z: base.z + 10n })
const T = 1_797_600_000

interface Who { sk: Uint8Array; pk: string }
const who = (): Who => { const sk = generateSecretKey(); return { sk, pk: getPublicKey(sk) } }
const signed = (w: Who, title: string, placed: number, dx = 5n): NostrEvent => finalizeEvent(markerTemplate(placingFields(at(dx), 0, title, '', placed)), w.sk) as NostrEvent

let n = 0
const bagOf = (w: Who, createdAt: number, entries: unknown[]): { bag: NostrEvent; entries: unknown[] } => ({
  bag: { id: (++n).toString(16).padStart(64, '0'), pubkey: w.pk, created_at: createdAt, kind: 33330, tags: [['d', LOOKUP]], content: '', sig: '0'.repeat(128) },
  entries,
})
const roomOf = (bags: Array<{ bag: NostrEvent; entries: unknown[] }>): RoomBags => ({
  lookupId: LOOKUP, key: KEY, base, bags: bags.map((b) => b.bag),
  open: async (bag) => bags.find((b) => b.bag === bag)?.entries ?? [],
  alive: () => true, answered: true,
})
const wait = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

let me: Who
let clock = T * 1000
let muted: { pubkeys: Set<string>; markers?: Set<string> } = { pubkeys: new Set() }
let written: NostrEvent[] = []

beforeEach(() => {
  resetMarkersForTest()
  me = who()
  resetOwnMarkersForTest([me.pk])
  clock = (T + 1000) * 1000
  muted = { pubkeys: new Set() }
  written = []
  setMarkerDeps({
    now: () => clock,
    me: () => me.pk,
    head: () => at(0n),
    sign: async (t: EventTemplate) => finalizeEvent(t, me.sk) as NostrEvent,
    write: async (entry) => { written.push(entry); return { published: true } },
    regionKey: async () => ({ key: KEY, lookupId: LOOKUP }),
    room: () => ({ lookupId: LOOKUP, key: KEY, base }),
    readAgain: () => {},
    readBags: async () => [],
    openBag: async () => [],
    verify: (e) => verifyEvent(e),
    mutes: () => muted,
    inGame: () => false,
  })
})
afterEach(() => { resetMarkersForTest(); setMarkerDeps(null); setMarkerOnForTest(null) })

describe('which Marker you see', () => {
  it('a stranger sees the earliest placed; its owner sees their own', async () => {
    const a = who(), b = who()
    const bags = [bagOf(a, T + 10, [signed(a, 'Alpha Hall', T)]), bagOf(b, T + 20, [signed(b, 'Bravo Yard', T + 5)])]
    takeMarkerRoom(roomOf(bags))
    await wait()
    expect(useMarkers.getState().seen?.title).toBe('Alpha Hall')
    expect(useMarkers.getState().standing.map((m) => m.title).sort()).toEqual(['Alpha Hall', 'Bravo Yard'])

    // Your own, placed last, is the one you see.
    const mine = bagOf(me, T + 30, [signed(me, 'Mine', T + 25)])
    takeMarkerRoom(roomOf([...bags, mine]))
    await wait()
    expect(useMarkers.getState().seen?.title).toBe('Mine')
  })

  it('leaves out a muted owner, a muted Marker, and one set aside for this visit', async () => {
    const a = who(), b = who(), c = who()
    const bags = [bagOf(a, T + 10, [signed(a, 'Alpha Hall', T)]), bagOf(b, T + 20, [signed(b, 'Bravo Yard', T + 5)]), bagOf(c, T + 30, [signed(c, 'Charlie', T + 9)])]
    muted = { pubkeys: new Set([a.pk]) }
    takeMarkerRoom(roomOf(bags))
    await wait()
    expect(useMarkers.getState().seen?.title).toBe('Bravo Yard')
    expect(useMarkers.getState().standing.some((m) => m.owner === a.pk)).toBe(false)

    muted = { pubkeys: new Set(), markers: new Set([auroraMuteKey(b.pk, LOOKUP)]) }
    takeMarkerRoom(roomOf(bags))
    await wait()
    // A was met before and is only now unmuted: met anew. B's Marker here is muted.
    expect(useMarkers.getState().seen?.title).toBe('Alpha Hall')
    expect(useMarkers.getState().standing.some((m) => m.owner === b.pk)).toBe(false)

    toggleMarker(a.pk)
    expect(useMarkers.getState().seen?.title).toBe('Charlie')
    toggleMarker(a.pk)
    expect(useMarkers.getState().seen?.title).toBe('Alpha Hall')
  })

  it('drops an entry whose text breaks the rules, and one signed by someone else', async () => {
    const a = who(), b = who()
    const bad = finalizeEvent({ ...markerTemplate(placingFields(at(5n), 0, 'x', '', T)), tags: [['version', '1'], ['C', signed(a, 'x', T).tags[1][1]], ['title', 'a'.repeat(33)], ['placed', String(T)], ['-']] }, a.sk) as NostrEvent
    const forged = signed(b, 'Forged', T - 100)
    takeMarkerRoom(roomOf([bagOf(a, T + 10, [bad, forged])]))
    await wait()
    expect(useMarkers.getState().seen).toBeNull()
  })
})

describe('yours', () => {
  it('places within 16 gibsons, with a name, as one signed entry written into your bag, and picks it up', async () => {
    takeMarkerRoom(roomOf([]))
    await wait()
    expect(beginMarkerPlacing(at(17n), 0, at(0n), 1)).toBe(TOO_FAR)
    expect(beginMarkerPlacing(at(5n), 0, at(0n), 0)).toBe(NONE_LEFT)
    expect(beginMarkerPlacing(at(5n), 0, at(0n), 1)).toBeNull()
    expect(useMarkers.getState().placing).toEqual({ at: at(5n), plane: 0 })
    expect(placeMarker('', '', 1)).not.toBeNull()
    expect(placeMarker('Quiet Stacks', 'Old servers.\r\nWalk in slowly.', 1)).toBeNull()
    await wait(); await wait()
    expect(written).toHaveLength(1)
    const e = written[0]
    expect(e.kind).toBe(MARKER_KIND)
    expect(e.tags.map((t) => t[0])).toEqual(['version', 'C', 'title', 'placed', '-'])
    expect(e.content).toBe('Old servers.\nWalk in slowly.')
    expect(ownMarkerIn(me.pk, LOOKUP)?.published).toBe(true)
    // Off, nothing stands for PLACE to aim at; on, yours is there to pick up.
    expect(ownMarkerStandingAt(at(5n), 0)).toBeNull()
    setMarkerOnForTest(true)
    expect(ownMarkerStandingAt(at(5n), 0)).toBe(LOOKUP)
    expect(markersFree(1, me.pk)).toBe(0)

    clock += 1000
    expect(await pickUpMarker(LOOKUP)).toBe(true)
    expect(written[1].tags).toContainEqual(['status', 'out'])
    expect(written[1].tags.find((t) => t[0] === 'placed')).toEqual(e.tags.find((t) => t[0] === 'placed'))
    expect(markersFree(1, me.pk)).toBe(1)
  })

  it('goes to your other devices in your own record, the newer entry winning', () => {
    const older = signed(me, 'Old', T)
    const newer = signed(me, 'New', T + 50)
    markersAdopt(me.pk, { mk: { [LOOKUP]: { e: older, k: '07'.repeat(32) } } })
    expect(ownMarkerIn(me.pk, LOOKUP)?.entry.id).toBe(older.id)
    markersAdopt(me.pk, { mk: { [LOOKUP]: { e: newer, k: '07'.repeat(32) } } })
    const local = markersLocal(me.pk).mk[LOOKUP] as { e: NostrEvent; k: string }
    expect([local.e.id, local.k]).toEqual([newer.id, '07'.repeat(32)])
    // An older copy from the relay changes nothing; someone else's entry is never taken.
    markersAdopt(me.pk, { mk: { [LOOKUP]: { e: older, k: '07'.repeat(32) } } })
    expect(ownMarkerIn(me.pk, LOOKUP)?.entry.id).toBe(newer.id)
    const stranger = who()
    markersAdopt(me.pk, { mk: { ['a'.repeat(64)]: { e: signed(stranger, 'Theirs', T + 90), k: '07'.repeat(32) } } })
    expect(ownMarkerIn(me.pk, 'a'.repeat(64))).toBeNull()
    expect(MARKER_RULES.mk.merge({ e: older, k: '' }, { e: newer, k: '' }).e.id).toBe(newer.id)
  })
})

describe('the sign on crossing in', () => {
  it('glows once per crossing into a named room, never on a re-read', async () => {
    const a = who()
    const named = roomOf([bagOf(a, T + 10, [signed(a, 'Alpha Hall', T)])])
    const crossed = (): number => useMarkers.getState().crossed
    takeMarkerRoom(named)
    await wait()
    expect(crossed()).toBe(1)
    takeMarkerRoom(named)
    await wait()
    takeMarkerRoom(named)
    await wait()
    expect(crossed()).toBe(1)
    // Out of the room and back in.
    takeMarkerRoom(null)
    takeMarkerRoom(named)
    await wait()
    expect(crossed()).toBe(2)
  })
})
