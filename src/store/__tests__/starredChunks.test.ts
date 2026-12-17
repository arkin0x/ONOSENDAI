/**
 * starredChunks.test.ts: your saved chunks, kept per identity and synced
 * privately (owner, 2026-11-28). Devices share one generated test key and one
 * fake relay that keeps the newest of each addressable event; each has its own
 * storage. Nothing here reaches a network.
 *
 * - star, unstar and UNDO; renaming; a fresh card kept without a signature;
 * - the list per identity on this device: switching never deletes;
 * - the sealed record: only `d` public, the merge with tombstones across devices;
 * - the signer's cost: one signature a burst of changes, for every signer;
 * - live from another device: adds and removals both ways, own echo skipped,
 *   a burst read once, never across identities;
 * - nothing written in LOCAL, during the tutorial, or with sync off;
 * - the guide: waypoint and HUD target each on or off, one chunk at a time,
 *   ending when you arrive.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { matchFilter } from 'nostr-tools/filter'
import { v2 as nip44 } from 'nostr-tools/nip44'
import { hexToBytes, type NostrEvent } from '../../lib/events'
import {
  MAX_STARRED_PLACES, STARRED_D, STARRED_KIND, decodeRecord, encodeRecord, openRecord, placeId, planRecord, recordContent, recordTemplate, sameRecord, sealRecord,
  type ChunkSnapshot,
} from '../../lib/starredChunksRecord'
import { MAX_STARRED } from '../../lib/starred'
import type { StarredPlace } from '../../lib/starred'
import { chunkKey } from '../../lib/terrain/coords'
import {
  OPEN_RETRY_MS, OWED_MAX, OWED_WINDOW_MS, QUIET_MS, READ_RETRY_MS, RETRY_MS, SEEN_READ_MS, UNDO_MS, endGuide, expireUndo, guideTo, identityChanged, isDirty, localFor, migratePlaces, nudgeStarred, refreshSnapshot,
  renameChunk, renamePlace, resetStarredChunks, restorePlace, setHudTarget, setStarredDeps, setWaypoint, starChunk, starPlace, starPlaceWhy, starredWrites, readStarred, syncStarred, undoRemove,
  refusedBySigner, unstarChunk, unstarPlace, useStarredChunks, watchStarred, type StarredDeps,
} from '../starredChunks'
import { crossed } from '../starredChunksLive'
import { useToast } from '../useToast'

function fakeRelay() {
  const events: NostrEvent[] = []
  return {
    events,
    trouble: false,
    fetch: async function (filter: Parameters<StarredDeps['fetch']>[0]) { return { events: events.filter((e) => matchFilter(filter, e)), trouble: this.trouble } },
    publish: async (ev: NostrEvent) => {
      const d = ev.tags.find((t) => t[0] === 'd')?.[1]
      const i = events.findIndex((e) => e.pubkey === ev.pubkey && e.kind === ev.kind && e.tags.find((t) => t[0] === 'd')?.[1] === d)
      if (i >= 0 && events[i].created_at >= ev.created_at) return { ok: true as const }
      if (i >= 0) events.splice(i, 1)
      events.push(ev)
      return { ok: true as const }
    },
  }
}

function memStorage() {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
}

interface Device {
  storage: ReturnType<typeof memStorage>
  prefs: ReturnType<typeof memStorage>
  live: boolean
  tutorial: boolean
  signed: number
  encrypts: number
  decrypts: number
}

const sk = generateSecretKey()
const me = getPublicKey(sk)
const selfKey = nip44.utils.getConversationKey(sk, me)
const sk2 = generateSecretKey()
const other = getPublicKey(sk2)
let relay = fakeRelay()
let self = me

function device(): Device {
  return { storage: memStorage(), prefs: memStorage(), live: true, tutorial: false, signed: 0, encrypts: 0, decrypts: 0 }
}

/** Run as device `d`: a new load of the app on it. */
function as(d: Device, over: Partial<StarredDeps> = {}): void {
  resetStarredChunks()
  setStarredDeps({
    self: () => self,
    live: () => d.live,
    tutorial: () => d.tutorial,
    crypto: () => ({
      nip44Encrypt: async (p) => { d.encrypts++; return nip44.encrypt(p, self === me ? selfKey : nip44.utils.getConversationKey(sk2, other)) },
      nip44Decrypt: async (c) => { d.decrypts++; return nip44.decrypt(c, self === me ? selfKey : nip44.utils.getConversationKey(sk2, other)) },
    }),
    fetch: (f) => relay.fetch(f),
    sign: async (t) => { d.signed++; return finalizeEvent(t, self === me ? sk : sk2) as unknown as NostrEvent },
    publish: (ev) => relay.publish(ev),
    storage: d.storage,
    prefs: d.prefs,
    now: () => Date.now(),
    verify: (ev) => verifyEvent({ ...ev } as Parameters<typeof verifyEvent>[0]),
    ...over,
  })
}

/** The record on the relay, opened. */
function onRelay() {
  const ev = relay.events.find((e) => e.pubkey === me && e.kind === STARRED_KIND)
  if (!ev) return null
  const c = recordContent(ev.content)!
  const key = hexToBytes(nip44.decrypt(c.wrapped, selfKey))
  return { ev, rec: decodeRecord(openRecord(c.body, key)) }
}

const K = (i: number, plane = 0): string => chunkKey({ x: 0x1234567890abcdef12340n + BigInt(i) * 32n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane })
const snap = (glow = 2): ChunkSnapshot => ({ g: 'volcanic', k: 14, m: 11, r: [[42, glow, 0, 1], [7, 40, 0, 0], [1, 9000, 0, 1]], d: '0'.repeat(64), v: 0 })

beforeEach(() => {
  relay = fakeRelay()
  self = me
})

afterEach(() => {
  vi.useRealTimers()
  resetStarredChunks()
  setStarredDeps(null)
})

describe('starring', () => {
  it('star, unstar and UNDO: the entry comes back as it was, newer than its tombstone', () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    const d = device()
    as(d, { live: () => false })
    expect(starChunk(K(1), snap())).toBe(true)
    expect(useStarredChunks.getState().keys.has(K(1))).toBe(true)
    expect(renameChunk(K(1), '  Glowcore   cave ')).toBe(true)
    const removed = unstarChunk(K(1))
    expect(removed?.n).toBe('Glowcore cave')
    expect(useStarredChunks.getState().keys.has(K(1))).toBe(false)
    expect(localFor(me).rec.x[K(1)]).toBeGreaterThan(0)
    expect(useStarredChunks.getState().removed?.entry.c).toBe(K(1))
    vi.advanceTimersByTime(1000)
    expect(undoRemove()).toBe(true)
    const back = localFor(me).rec.e[K(1)]
    expect(back.n).toBe('Glowcore cave')
    expect(back.s?.r[0]).toEqual([42, 2, 0, 1])
    expect(back.t).toBeGreaterThan(removed!.t)
    expect(localFor(me).rec.x[K(1)]).toBeUndefined()
  })

  it('starring again right after a removal drops its UNDO', () => {
    as(device(), { live: () => false })
    starChunk(K(1), snap())
    unstarChunk(K(1))
    expect(useStarredChunks.getState().removed).not.toBeNull()
    starChunk(K(1), snap())
    expect(useStarredChunks.getState().removed).toBeNull()
    expect(localFor(me).rec.x[K(1)]).toBeUndefined()
  })

  it('a star that would not fit one event is refused at the star, and the list stays saveable', () => {
    as(device(), { live: () => false })
    // The worst a card can be: every row full of random counts, a random core. Each refusal leaves the list as it was.
    let seed = 3
    const rnd = (n: number): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n }
    const worst = (): ChunkSnapshot => ({ g: 'volcanic', k: 14, m: 11, r: Array.from({ length: 16 }, (_, i) => [i + 1, rnd(1e9), rnd(1e9), 1] as [number, number, number, 1]), d: Array.from({ length: 64 }, () => '0123456789abcdef'[rnd(16)]).join(''), v: 0 })
    let refused = 0
    for (let i = 0; i < 150; i++) if (!starChunk(K(1000 + i * 7919), worst())) refused++
    expect(refused).toBeGreaterThan(0)
    expect(() => planRecord(localFor(me).rec)).not.toThrow()
  })

  it('UNDO goes when its time is up, and the removal holds', () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    as(device(), { live: () => false })
    starChunk(K(1), snap())
    unstarChunk(K(1))
    expireUndo(Date.now() + UNDO_MS - 1)
    expect(useStarredChunks.getState().removed).not.toBeNull()
    expireUndo(Date.now() + UNDO_MS)
    expect(useStarredChunks.getState().removed).toBeNull()
    expect(undoRemove()).toBe(false)
    expect(useStarredChunks.getState().keys.has(K(1))).toBe(false)
  })

  it('a fresh card is kept only when it says something new, and never makes a write by itself', () => {
    as(device(), { live: () => false })
    starChunk(K(1), snap(2))
    const real = localFor(me).real
    expect(refreshSnapshot(K(1), snap(2))).toBe(false)
    expect(refreshSnapshot(K(1), snap(1))).toBe(true)
    expect(localFor(me).rec.e[K(1)].s?.r[0][1]).toBe(1)
    expect(localFor(me).real).toBe(real)
    // Not saved: not kept.
    expect(refreshSnapshot(K(2), snap())).toBe(false)
  })

  it('keeps each identity\'s list on this device: switching never deletes', async () => {
    const d = device()
    as(d, { live: () => false })
    starChunk(K(1), snap())
    self = other
    identityChanged()
    expect(useStarredChunks.getState().entries).toEqual([])
    starChunk(K(2), snap())
    self = me
    identityChanged()
    expect(useStarredChunks.getState().entries.map((e) => e.c)).toEqual([K(1)])
    await starredWrites()
    // Kept per npub under its own name.
    expect([...d.storage.m.keys()].sort()).toEqual([`onosendai:starred-chunks:${me}`, `onosendai:starred-chunks:${other}`].sort())
    // A new load of the app on the device reads them back.
    as(d, { live: () => false })
    expect(useStarredChunks.getState().entries.map((e) => e.c)).toEqual([K(1)])
  })
})

describe('the sync', () => {
  it('writes one sealed event with only the d tag public; another device merges, tombstones keep a removal removed', async () => {
    const a = device()
    as(a)
    starChunk(K(1), snap())
    starChunk(K(2), snap())
    await syncStarred()
    const first = onRelay()!
    expect(first.ev.tags).toEqual([['d', STARRED_D]])
    expect(JSON.stringify(first.ev).includes(K(1).split(':')[1])).toBe(false)
    expect(Object.keys(first.rec.e).sort()).toEqual([K(1), K(2)].sort())
    expect(a.encrypts).toBe(1)

    const b = device()
    as(b)
    await syncStarred(false)
    expect(useStarredChunks.getState().entries.map((e) => e.c).sort()).toEqual([K(1), K(2)].sort())
    unstarChunk(K(1))
    starChunk(K(3), snap())
    await syncStarred()
    expect(b.signed).toBe(1)
    expect(b.encrypts).toBe(0)

    // Back on the first device, which still holds K(1): the tombstone wins.
    as(a)
    await syncStarred(false)
    expect(useStarredChunks.getState().entries.map((e) => e.c).sort()).toEqual([K(2), K(3)].sort())
    expect(onRelay()!.rec.x[K(1)]).toBeGreaterThan(0)
  })

  it('a burst of stars and renames is one signature; fresh cards and reads alone never sign', async () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    const d = device()
    as(d)
    for (let i = 1; i <= 5; i++) { starChunk(K(i), snap()); await vi.advanceTimersByTimeAsync(1000) }
    renameChunk(K(1), 'cave')
    expect(d.signed).toBe(0)
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.signed).toBe(1)
    expect(d.encrypts).toBe(1)
    expect(Object.keys(onRelay()!.rec.e)).toHaveLength(5)
    // Mining in a saved chunk and looking at the list: nothing to sign.
    for (let t = 0; t < 60; t++) { refreshSnapshot(K(1), snap(t % 3)); nudgeStarred('panel'); await vi.advanceTimersByTimeAsync(1000) }
    expect(d.signed).toBe(1)
  })

  it('every signer writes QUIET_MS after the last change; hiding the page writes at once', async () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    const d = device()
    as(d)
    starChunk(K(1), snap())
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.signed).toBe(1)
    starChunk(K(2), snap())
    nudgeStarred('hide')
    await vi.advanceTimersByTimeAsync(100)
    expect(d.signed).toBe(2)
    expect(isDirty(me)).toBe(false)
  })

  it('never writes in LOCAL, during the tutorial, or with sync off; the stars wait on the device', async () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    for (const which of ['local', 'tutorial', 'off'] as const) {
      relay = fakeRelay()
      const d = device()
      if (which === 'local') d.live = false
      if (which === 'tutorial') d.tutorial = true
      as(d)
      if (which === 'off') useStarredChunks.getState().setEnabled(false)
      starChunk(K(1), snap())
      renameChunk(K(1), 'cave')
      nudgeStarred('hide')
      await vi.advanceTimersByTimeAsync(2 * RETRY_MS)
      await syncStarred()
      expect(d.signed).toBe(0)
      expect(relay.events).toHaveLength(0)
      expect(useStarredChunks.getState().keys.has(K(1))).toBe(true)
      expect(isDirty(me)).toBe(true)
      if (which === 'off') expect(d.prefs.m.get('onosendai:starred-sync')).toBe('0')
    }
  })
})

describe('the guide', () => {
  it('the waypoint and the HUD target are each on or off; one chunk at a time; both off ends it', () => {
    as(device(), { live: () => false })
    starChunk(K(1), snap())
    starChunk(K(2), snap())
    setWaypoint(K(1), true)
    expect(useStarredChunks.getState().guide).toEqual({ key: K(1), waypoint: true, hud: false })
    setHudTarget(K(1), true)
    expect(useStarredChunks.getState().guide).toEqual({ key: K(1), waypoint: true, hud: true })
    setWaypoint(K(1), false)
    expect(useStarredChunks.getState().guide).toEqual({ key: K(1), waypoint: false, hud: true })
    // Another chunk replaces it.
    setWaypoint(K(2), true)
    expect(useStarredChunks.getState().guide).toEqual({ key: K(2), waypoint: true, hud: false })
    setWaypoint(K(2), false)
    expect(useStarredChunks.getState().guide).toBeNull()
    guideTo(K(1))
    expect(useStarredChunks.getState().guide).toEqual({ key: K(1), waypoint: true, hud: true })
    endGuide()
    expect(useStarredChunks.getState().guide).toBeNull()
  })

  it('a guided chunk removed on another device ends the guide when its list is read', async () => {
    const a = device()
    as(a)
    starChunk(K(1), snap())
    await syncStarred()
    const b = device()
    as(b)
    await syncStarred(false)
    unstarChunk(K(1))
    await syncStarred()
    as(a)
    useStarredChunks.setState({ guide: { key: K(1), waypoint: true, hud: true } })
    await syncStarred(false)
    expect(useStarredChunks.getState().keys.has(K(1))).toBe(false)
    expect(useStarredChunks.getState().guide).toBeNull()
  })

  it('arriving in the chunk ends the guide with a toast; another chunk does not; removing the chunk ends it too', () => {
    as(device(), { live: () => false })
    starChunk(K(1), snap())
    renameChunk(K(1), 'Glowcore cave')
    guideTo(K(1))
    useToast.setState({ toast: null })
    crossed(K(5), K(6))
    expect(useStarredChunks.getState().guide?.key).toBe(K(1))
    expect(useToast.getState().toast).toBeNull()
    crossed(K(6), K(1))
    expect(useStarredChunks.getState().guide).toBeNull()
    expect(useToast.getState().toast).toMatchObject({ label: 'You\'re in your starred chunk', meta: 'Glowcore cave', mark: 'star' })
    setHudTarget(K(1), true)
    unstarChunk(K(1))
    expect(useStarredChunks.getState().guide).toBeNull()
  })
})

/**
 * Starred places sync in the same record (owner, 2026-12-12: "wednesday: we
 * should sync saved chunks and coordinates"): two devices signed in as the
 * same identity, each with its own storage, one relay.
 */
describe('starred places', () => {
  const P = (i: number, plane: 0 | 1 = 0): StarredPlace => ({ input: `${1000 + i}, 2, 3`, label: `${1000 + i}, 2, 3`, plane, at: Date.now() })
  const shown = (): string[] => useStarredChunks.getState().places.map((p) => p.input)
  const T0 = 1_795_800_000_000
  /** The next write window on whichever device is on screen. */
  const later = (): void => { vi.setSystemTime(Date.now() + RETRY_MS + 1000) }

  it('a place starred on one device shows on the other; removed on one it stays removed, never back from the other\'s older copy; a rename survives', async () => {
    vi.useFakeTimers({ now: T0 })
    const a = device()
    const b = device()
    as(a)
    expect(starPlace(P(1))).toBe(true)
    expect(starPlace({ ...P(2), scaleExp: 40 })).toBe(true)
    expect(shown()).toEqual(['1002, 2, 3', '1001, 2, 3'])
    await syncStarred()
    expect(Object.keys(onRelay()!.rec.p!).sort()).toEqual([placeId(0, '1001, 2, 3'), placeId(0, '1002, 2, 3')])

    // B reads them, and names one.
    as(b)
    await syncStarred(false)
    expect(shown()).toEqual(['1002, 2, 3', '1001, 2, 3'])
    expect(useStarredChunks.getState().places[0].scaleExp).toBe(40)
    expect(renamePlace(P(2), 'Rooftop')).toBe(true)
    await syncStarred()
    expect(b.signed).toBe(1)

    // A, which still holds both unnamed, removes one in its next window: it reads B's rename first.
    as(a)
    later()
    expect(unstarPlace(P(1))).toBe(true)
    await syncStarred()
    expect(a.signed).toBe(2)
    expect(shown()).toEqual(['1002, 2, 3'])
    expect(useStarredChunks.getState().places[0].nickname).toBe('Rooftop')

    // B still holds 1001 from before: the removal wins, and B's next write does not bring it back.
    as(b)
    expect(localFor(me).rec.p![placeId(0, '1001, 2, 3')]).toBeDefined()
    await syncStarred(false)
    expect(shown()).toEqual(['1002, 2, 3'])
    later()
    starPlace(P(3))
    await syncStarred()
    const r = onRelay()!.rec
    expect(Object.keys(r.p!).sort()).toEqual([placeId(0, '1002, 2, 3'), placeId(0, '1003, 2, 3')])
    expect(r.px![placeId(0, '1001, 2, 3')]).toBeGreaterThan(0)
    expect(r.p![placeId(0, '1002, 2, 3')].n).toBe('Rooftop')
    // And A agrees.
    as(a)
    await syncStarred(false)
    expect(shown()).toEqual(['1003, 2, 3', '1002, 2, 3'])
  })

  it('UNDO brings a removed place back as it was, newer than its tombstone; places work and wait in LOCAL like a chunk', () => {
    vi.useFakeTimers({ now: T0 })
    as(device(), { live: () => false })
    starPlace({ ...P(1), scaleExp: 9 })
    renamePlace(P(1), 'Mill')
    const was = useStarredChunks.getState().places[0]
    vi.advanceTimersByTime(1000)
    unstarPlace(P(1))
    expect(shown()).toEqual([])
    const gone = localFor(me).rec.px![placeId(0, '1001, 2, 3')]
    expect(restorePlace(was)).toBe(true)
    expect(useStarredChunks.getState().places[0]).toEqual(was)
    expect(localFor(me).rec.p![placeId(0, '1001, 2, 3')].t).toBeGreaterThan(gone)
    expect(restorePlace(was)).toBe(false)
    expect(isDirty(me)).toBe(true)
    // The other plane is another place.
    starPlace(P(1, 1))
    expect(useStarredChunks.getState().places).toHaveLength(2)
  })

  it('a build from before that writes the record with its chunks alone never deletes this device\'s places, and the next write puts them back', async () => {
    vi.useFakeTimers({ now: T0 })
    const a = device()
    as(a)
    starChunk(K(1), snap())
    starPlace(P(1))
    await syncStarred()
    // The older build reads the chunks, stars one more, and writes back chunks alone (it knows nothing of `p`).
    const { ev, rec } = onRelay()!
    const c = recordContent(ev.content)!
    const key = hexToBytes(nip44.decrypt(c.wrapped, selfKey))
    const oldText = encodeRecord({ e: { ...rec.e }, x: rec.x })
    const old = finalizeEvent(recordTemplate(sealRecord(oldText, key, c.wrapped), ev.created_at + 5), sk) as unknown as NostrEvent
    await relay.publish(old)
    expect(onRelay()!.rec.p).toEqual({})
    as(a)
    vi.setSystemTime(Date.now() + 10_000)
    await syncStarred(false)
    expect(shown()).toEqual(['1001, 2, 3'])
    later()
    starChunk(K(2), snap())
    await syncStarred()
    expect(Object.keys(onRelay()!.rec.p!)).toEqual([placeId(0, '1001, 2, 3')])
  })

  it('the places kept on this device before are folded in once, at the time each was starred, and written; a removal made since on another device holds', async () => {
    vi.useFakeTimers({ now: T0 })
    const a = device()
    as(a)
    starPlace(P(7))
    unstarPlace(P(7))
    await syncStarred()
    // Another device, with its old list: one place it starred long ago (removed on A since), one new to the record.
    const b = device()
    as(b)
    const before: StarredPlace[] = [{ input: '1007, 2, 3', label: 'old', plane: 0, at: T0 - 86_400_000 }, { input: '9, 9, 9', label: 'home', plane: 1, at: T0 - 3_600_000, nickname: 'Home' }]
    expect(migratePlaces(me, before)).toBe(true)
    // Before it has heard of A's removal it lists both, newest first, each as it was kept.
    expect(shown()).toEqual(['9, 9, 9', '1007, 2, 3'])
    expect(useStarredChunks.getState().places).toEqual([before[1], before[0]])
    expect(localFor(me).rec.p![placeId(1, '9, 9, 9')].t).toBe(Math.floor((T0 - 3_600_000) / 1000))
    expect(isDirty(me)).toBe(true)
    // Once per identity on this device.
    expect(migratePlaces(me, before)).toBe(false)
    await syncStarred()
    expect(shown()).toEqual(['9, 9, 9'])
    expect(Object.keys(onRelay()!.rec.p!)).toEqual([placeId(1, '9, 9, 9')])
    expect(onRelay()!.rec.px![placeId(0, '1007, 2, 3')]).toBeGreaterThan(0)
    // Nobody signed in: nothing kept.
    expect(migratePlaces('', before)).toBe(false)
  })

  it('keeps at most MAX_STARRED places, the list\'s own cap: starring past it takes the oldest off with a tombstone', () => {
    vi.useFakeTimers({ now: T0 })
    as(device(), { live: () => false })
    expect(MAX_STARRED_PLACES).toBe(MAX_STARRED)
    expect(MAX_STARRED).toBe(150)
    for (let i = 0; i < MAX_STARRED; i++) expect(starPlace(P(i))).toBe(true)
    expect(useStarredChunks.getState().places).toHaveLength(MAX_STARRED)
    expect(starPlace(P(MAX_STARRED))).toBe(true)
    const r = localFor(me).rec
    expect(Object.keys(r.p!)).toHaveLength(MAX_STARRED)
    expect(r.p![placeId(0, '1000, 2, 3')]).toBeUndefined()
    expect(r.px![placeId(0, '1000, 2, 3')]).toBeGreaterThan(0)
    expect(shown()[0]).toBe(`${1000 + MAX_STARRED}, 2, 3`)
    expect(shown()[MAX_STARRED - 1]).toBe('1001, 2, 3')
  })

  it('a place that would not fit one event beside the saved chunks is refused at the star, nothing changed, and the record stays whole', () => {
    vi.useFakeTimers({ now: T0 })
    as(device(), { live: () => false })
    let seed = 9
    const rnd = (n: number): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n }
    const worst = (): ChunkSnapshot => ({ g: 'volcanic', k: 14, m: 11, r: Array.from({ length: 16 }, (_, i) => [i + 1, rnd(1e9), rnd(1e9), 1] as [number, number, number, 1]), d: Array.from({ length: 64 }, () => '0123456789abcdef'[rnd(16)]).join(''), v: 0 })
    // Chunks with the fullest cards until one is refused: the record is all but full.
    for (let i = 0; i < 150; i++) if (!starChunk(K(1000 + i * 7919), worst())) break
    const text = (n: number): string => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[rnd(36)]).join('')
    const digits = (): string => Array.from({ length: 26 }, () => String(rnd(10))).join('')
    let refused = 0
    for (let i = 0; i < 40 && !refused; i++) {
      const before = localFor(me)
      const shownBefore = useStarredChunks.getState().places
      const why = starPlaceWhy({ input: `${digits()}, ${digits()}, ${digits()}`, label: text(110), plane: 0, at: Date.now() })
      if (why === 'full') {
        refused++
        expect(sameRecord(localFor(me).rec, before.rec)).toBe(true)
        expect(localFor(me).real).toBe(before.real)
        expect(useStarredChunks.getState().places).toBe(shownBefore)
      } else expect(why).toBe('ok')
    }
    expect(refused).toBe(1)
    expect(() => planRecord(localFor(me).rec)).not.toThrow()
  })

  it('a place the old list holds is not folded in over a removal on this device as new as its star (an entry would win the tie)', () => {
    vi.useFakeTimers({ now: T0 })
    as(device(), { live: () => false })
    starPlace(P(1))
    unstarPlace(P(1))
    const gone = localFor(me).rec.px![placeId(0, '1001, 2, 3')]
    expect(migratePlaces(me, [{ ...P(1), at: gone * 1000 + 500 }])).toBe(true)
    expect(shown()).toEqual([])
    expect(localFor(me).pm).toEqual({ [placeId(0, '1001, 2, 3')]: gone * 1000 + 500 })
  })
})

describe('after the review of 908660d8', () => {
  it('a failed write\'s error stays in Settings through a read, until a write succeeds', async () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    const d = device()
    let refuse = true
    as(d, { publish: async (ev) => refuse ? { ok: false as const, reason: 'blocked' } : relay.publish(ev) })
    starChunk(K(1), snap())
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    const failed = useStarredChunks.getState()
    expect(failed.status).toBe('error')
    expect(failed.note).toMatch(/not saved to the relay \(blocked\)/)
    // A read a minute later (the list on screen): the error and its note stay.
    await vi.advanceTimersByTimeAsync(60_000)
    await syncStarred(false)
    expect(useStarredChunks.getState()).toMatchObject({ status: 'error', note: failed.note })
    // The relay takes it: the retry writes and the error goes.
    refuse = false
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(useStarredChunks.getState()).toMatchObject({ status: 'synced', note: null })
    expect(onRelay()!.rec.e[K(1)]).toBeTruthy()
  })

  it('coming back to the tab (visibilitychange and focus together) reads the relay once', async () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    const d = device()
    let reads = 0
    as(d, { fetch: (f) => { reads++; return relay.fetch(f) } })
    nudgeStarred('panel')
    nudgeStarred('panel')
    await vi.advanceTimersByTimeAsync(100)
    expect(reads).toBe(1)
    expect(useStarredChunks.getState().status).toBe('synced')
  })

  it('a load read the relay did not answer is tried once more READ_RETRY_MS later, with nothing waiting to be written', async () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    const d = device()
    let reads = 0
    as(d, { fetch: (f) => { reads++; return relay.fetch(f) } })
    relay.trouble = true
    await readStarred(true)
    expect(reads).toBe(1)
    expect(useStarredChunks.getState().status).toBe('error')
    relay.trouble = false
    await vi.advanceTimersByTimeAsync(READ_RETRY_MS + 100)
    expect(reads).toBe(2)
    expect(useStarredChunks.getState().status).toBe('synced')
    // Once: no more reads after.
    await vi.advanceTimersByTimeAsync(RETRY_MS * 5)
    expect(reads).toBe(2)
  })

  it('with a remote signer (an extension or a bunker) every change, a removal too, is written QUIET_MS after the last one: no ten-minute floor', async () => {
    vi.useFakeTimers({ now: 1_795_800_000_000 })
    const d = device()
    as(d)
    starChunk(K(1), snap())
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.signed).toBe(1)
    starChunk(K(2), snap())
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.signed).toBe(2)
    unstarChunk(K(1))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.signed).toBe(3)
    expect(Object.keys(onRelay()!.rec.e)).toEqual([K(2)])
    // A change within QUIET_MS of the last moves the write on: two changes, one signature.
    starChunk(K(3), snap())
    await vi.advanceTimersByTimeAsync(QUIET_MS - 1_000)
    starPlace({ input: '9, 9, 9', label: '9, 9, 9', plane: 0, at: Date.now() })
    await vi.advanceTimersByTimeAsync(1_100)
    expect(d.signed).toBe(3)
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect(d.signed).toBe(4)
    expect(Object.keys(onRelay()!.rec.p ?? {})).toEqual([placeId(0, '9, 9, 9')])
    expect(isDirty(me)).toBe(false)
  })
})

/**
 * Live both ways (owner's retest of #1292, 2026-12-16: two machines, an
 * extension and a bunker, saw one place come across and nothing after). The
 * device on screen watches its record; "another device" writes straight to
 * the relay with the same key and hands the event to the subscription.
 */
describe('live from another device', () => {
  const T0 = 1_795_800_000_000
  const P = (i: number): StarredPlace => ({ input: `${1000 + i}, 2, 3`, label: `${1000 + i}, 2, 3`, plane: 0, at: Date.now() })
  const shown = (): string[] => useStarredChunks.getState().places.map((p) => p.input)

  /** The subscriptions opened, each with its filter and whether it was closed. */
  function watcher() {
    const subs: Array<{ filter: Parameters<StarredDeps['watch']>[0]; on: (ev: NostrEvent) => void; closed: boolean }> = []
    return {
      subs,
      watch: (filter: Parameters<StarredDeps['watch']>[0], on: (ev: NostrEvent) => void) => {
        const s = { filter, on, closed: false }
        subs.push(s)
        return () => { s.closed = true }
      },
      open: () => subs.filter((s) => !s.closed),
      /** The relay hands `ev` to every open subscription whose filter it matches. */
      push: (ev: NostrEvent) => { for (const s of subs) if (!s.closed && matchFilter(s.filter, ev)) s.on(ev) },
    }
  }

  /** Another device signed in as `me` changes the record on the relay (same record key) and the relay hands it on. */
  function elsewhere(w: ReturnType<typeof watcher>, fn: (rec: ReturnType<typeof decodeRecord>, now: number) => ReturnType<typeof decodeRecord>): NostrEvent {
    const cur = onRelay()!
    const c = recordContent(cur.ev.content)!
    const key = hexToBytes(nip44.decrypt(c.wrapped, selfKey))
    const now = Math.floor(Date.now() / 1000)
    const ev = finalizeEvent(recordTemplate(sealRecord(planRecord(fn(cur.rec, now)), key, c.wrapped), Math.max(now, cur.ev.created_at + 1)), sk) as unknown as NostrEvent
    void relay.publish(ev)
    w.push(ev)
    return ev
  }

  /** Device A starred places 1 and 2 and wrote them; this device (B) loads, reads them and watches. */
  async function loaded(w: ReturnType<typeof watcher>, b: Device, over: Partial<StarredDeps> = {}) {
    const a = device()
    as(a)
    starPlace(P(1))
    starPlace(P(2))
    await syncStarred()
    as(b, { watch: w.watch, ...over })
    watchStarred()
    await readStarred(true)
    expect(shown()).toEqual(['1002, 2, 3', '1001, 2, 3'])
  }

  it('a place starred on another device shows within seconds, with no focus, reload or fetch, and no signer call', async () => {
    vi.useFakeTimers({ now: T0 })
    const w = watcher()
    const b = device()
    let fetches = 0
    await loaded(w, b, { fetch: (f) => { fetches++; return relay.fetch(f) } })
    expect(w.open()).toHaveLength(1)
    expect(w.open()[0].filter).toMatchObject({ kinds: [STARRED_KIND], authors: [me], '#d': [STARRED_D] })
    const before = { fetches, decrypts: b.decrypts, signed: b.signed }
    vi.setSystemTime(Date.now() + 5000)
    elsewhere(w, (rec, now) => ({ ...rec, p: { ...rec.p, [placeId(0, '1003, 2, 3')]: { i: '1003, 2, 3', l: 'third', p: 0, a: Date.now() + 1, t: now } } }))
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + 50)
    expect(shown()).toEqual(['1003, 2, 3', '1002, 2, 3', '1001, 2, 3'])
    // Read from the event handed over: no fetch; the record key was opened at load, so no decrypt; never a signature.
    expect({ fetches, decrypts: b.decrypts, signed: b.signed }).toEqual(before)
  })

  it('a place removed on another device goes here; one removed here goes there (the other device\'s list, read live)', async () => {
    vi.useFakeTimers({ now: T0 })
    const w = watcher()
    const b = device()
    await loaded(w, b)
    vi.setSystemTime(Date.now() + 5000)
    elsewhere(w, (rec, now) => {
      const id = placeId(0, '1001, 2, 3')
      const p = { ...rec.p }
      const t = p[id].t
      delete p[id]
      return { ...rec, p, px: { ...rec.px, [id]: Math.max(now, t + 1) } }
    })
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + 50)
    expect(shown()).toEqual(['1002, 2, 3'])
    // And back: B removes 1002, writes QUIET_MS later; the relay's record (what A reads live) no longer has it.
    vi.setSystemTime(Date.now() + 2000)
    expect(unstarPlace(P(2))).toBe(true)
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(b.signed).toBe(1)
    expect(Object.keys(onRelay()!.rec.p ?? {})).toEqual([])
    expect(Object.keys(onRelay()!.rec.px ?? {}).sort()).toEqual([placeId(0, '1001, 2, 3'), placeId(0, '1002, 2, 3')].sort())
  })

  it('this device\'s own write handed back is never read again (nor opened)', async () => {
    vi.useFakeTimers({ now: T0 })
    const w = watcher()
    const b = device()
    let locks = 0
    await loaded(w, b, { lock: (_n, fn) => { locks++; return fn() } })
    vi.setSystemTime(Date.now() + 5000)
    starPlace(P(3))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(b.signed).toBe(1)
    await vi.advanceTimersByTimeAsync(10_000)
    const was = { locks, decrypts: b.decrypts, status: useStarredChunks.getState().status }
    const own = onRelay()!.ev
    w.push(own)
    // The same sealed text signed again (a race's retry that was never sent, then was) counts as our own too.
    w.push(finalizeEvent({ kind: own.kind, tags: own.tags, content: own.content, created_at: own.created_at + 1 }, sk) as unknown as NostrEvent)
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + 50)
    expect({ locks, decrypts: b.decrypts, status: useStarredChunks.getState().status }).toEqual(was)
  })

  it('a burst of writes from another device is one read, of the newest', async () => {
    vi.useFakeTimers({ now: T0 })
    const w = watcher()
    const b = device()
    let locks = 0
    await loaded(w, b, { lock: (_n, fn) => { locks++; return fn() } })
    const was = locks
    const sent: NostrEvent[] = []
    for (let i = 3; i <= 6; i++) {
      vi.setSystemTime(Date.now() + 1000)
      sent.push(elsewhere(w, (rec, now) => ({ ...rec, p: { ...rec.p, [placeId(0, `${1000 + i}, 2, 3`)]: { i: `${1000 + i}, 2, 3`, l: `p${i}`, p: 0, a: Date.now() + i, t: now } } })))
      await vi.advanceTimersByTimeAsync(100)
    }
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + 50)
    expect(locks - was).toBe(1)
    // An older copy arriving late (another relay of the set) reads nothing.
    w.push(sent[1])
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + 50)
    expect(locks - was).toBe(1)
    expect(shown()).toEqual(['1006, 2, 3', '1005, 2, 3', '1004, 2, 3', '1003, 2, 3', '1002, 2, 3', '1001, 2, 3'])
  })

  it('switching identity closes the subscription and opens one for the new identity; the old one\'s record is never merged in', async () => {
    vi.useFakeTimers({ now: T0 })
    const w = watcher()
    const b = device()
    await loaded(w, b)
    const first = w.open()[0]
    // Heard just before the switch, read just after it: dropped.
    vi.setSystemTime(Date.now() + 5000)
    const late = elsewhere(w, (rec, now) => ({ ...rec, p: { ...rec.p, [placeId(0, '1009, 2, 3')]: { i: '1009, 2, 3', l: 'late', p: 0, a: Date.now() + 9, t: now } } }))
    self = other
    identityChanged()
    expect(first.closed).toBe(true)
    expect(w.open()).toHaveLength(1)
    expect(w.open()[0].filter).toMatchObject({ authors: [other] })
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + 50)
    // The old subscription, if a relay still sent on it: ignored too.
    first.on(late)
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + 50)
    expect(shown()).toEqual([])
    expect(Object.keys(localFor(other).rec.p ?? {})).toEqual([])
    // Back to the first identity: its own list, as it was kept.
    self = me
    identityChanged()
    expect(w.open()[0].filter).toMatchObject({ authors: [me] })
    expect(shown()).toEqual(['1002, 2, 3', '1001, 2, 3'])
  })

  it('no subscription in LOCAL or with sync off', async () => {
    vi.useFakeTimers({ now: T0 })
    const w = watcher()
    const d = device()
    d.live = false
    as(d, { watch: w.watch })
    watchStarred()
    expect(w.open()).toHaveLength(0)
    d.live = true
    watchStarred()
    expect(w.open()).toHaveLength(1)
    useStarredChunks.getState().setEnabled(false)
    expect(w.open()).toHaveLength(0)
  })

  it('a relay that silently drops this device\'s writes, while another keeps writing without its star: at most OWED_MAX rewrites in OWED_WINDOW_MS', async () => {
    vi.useFakeTimers({ now: T0 })
    const w = watcher()
    const b = device()
    // OK, and dropped.
    await loaded(w, b, { publish: async () => ({ ok: true as const }) })
    vi.setSystemTime(Date.now() + 5000)
    starPlace(P(3))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(b.signed).toBe(1)
    // Every 20 s the other device writes a record that lacks it.
    for (let i = 0; i < 14; i++) {
      await vi.advanceTimersByTimeAsync(20_000)
      elsewhere(w, (rec, now) => ({ ...rec, p: { ...rec.p, [placeId(0, `${2000 + i}, 2, 3`)]: { i: `${2000 + i}, 2, 3`, l: `o${i}`, p: 0, a: Date.now(), t: now } } }))
    }
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + QUIET_MS + 1000)
    expect(Date.now() - T0).toBeLessThan(OWED_WINDOW_MS + 30_000)
    expect(b.signed).toBe(1 + OWED_MAX)
    // Your next change still writes.
    starPlace(P(4))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(b.signed).toBe(2 + OWED_MAX)
  })

  it('a record heard while the signer\'s retry is not yet due (a bunker decrypt that failed on load) is read when it is due, with no focus or reload', async () => {
    vi.useFakeTimers({ now: T0 })
    const w = watcher()
    const a = device()
    as(a)
    starPlace(P(1))
    await syncStarred()
    // B: its bunker times out the load's decrypt, then answers.
    const b = device()
    let fail = true
    let reads = 0
    as(b, {
      watch: w.watch,
      fetch: (f) => { reads++; return relay.fetch(f) },
      crypto: () => ({
        nip44Encrypt: async (p) => nip44.encrypt(p, selfKey),
        nip44Decrypt: async (c) => { b.decrypts++; if (fail) { fail = false; throw new Error('bunker timed out') } return nip44.decrypt(c, selfKey) },
      }),
    })
    watchStarred()
    await readStarred(true)
    expect(b.decrypts).toBe(1)
    expect(useStarredChunks.getState().status).toBe('error')
    // The subscription replays the record 5 s later: within the 30 s, so not opened then; kept, not dropped.
    await vi.advanceTimersByTimeAsync(5000)
    w.push(onRelay()!.ev)
    await vi.advanceTimersByTimeAsync(SEEN_READ_MS + 50)
    expect(b.decrypts).toBe(1)
    expect(shown()).toEqual([])
    // When the retry is due, it is read: the signer asked once more, the place shown. No fetch did it.
    await vi.advanceTimersByTimeAsync(OPEN_RETRY_MS[0])
    expect(b.decrypts).toBe(2)
    expect(shown()).toEqual(['1001, 2, 3'])
    expect(useStarredChunks.getState().status).toBe('synced')
    expect(reads).toBe(1)
  })

  it('a write that failed waits RETRY_MS before the next try, however soon the next change comes', async () => {
    vi.useFakeTimers({ now: T0 })
    const d = device()
    let refuse = true
    as(d, { publish: async (ev) => refuse ? { ok: false as const, reason: 'blocked' } : relay.publish(ev) })
    starPlace(P(1))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.signed).toBe(1)
    refuse = false
    starPlace(P(2))
    nudgeStarred('hide')
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.signed).toBe(1)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(d.signed).toBe(2)
    expect(Object.keys(onRelay()!.rec.p ?? {})).toHaveLength(2)
  })
})

describe('after the review of 7544dfe4', () => {
  const T0 = 1_795_800_000_000
  const P = (i: number): StarredPlace => ({ input: `${1000 + i}, 2, 3`, label: `${1000 + i}, 2, 3`, plane: 0, at: Date.now() })
  const shown = (): string[] => useStarredChunks.getState().places.map((p) => p.input)

  it('a timed-out decrypt is asked again on the next read after 30 s, then 2 min; the error shows meanwhile; a star asks again', async () => {
    vi.useFakeTimers({ now: T0 })
    as(device())
    starPlace(P(1))
    await syncStarred()
    // This device: its bunker refuses (or times out) the first two decrypts, then answers.
    const d = device()
    let refuse = 2
    as(d, {
      crypto: () => ({
        nip44Encrypt: async (p) => nip44.encrypt(p, selfKey),
        nip44Decrypt: async (c) => { d.decrypts++; if (refuse > 0) { refuse--; throw new Error('bunker timed out') } return nip44.decrypt(c, selfKey) },
      }),
    })
    await syncStarred(false)
    expect(d.decrypts).toBe(1)
    expect(useStarredChunks.getState().status).toBe('error')
    // Within the wait: not asked; the error stays.
    await vi.advanceTimersByTimeAsync(OPEN_RETRY_MS[0] - 1000)
    await syncStarred(false)
    expect(d.decrypts).toBe(1)
    expect(useStarredChunks.getState().status).toBe('error')
    // Past it: asked again (refused again), and the next wait is longer.
    await vi.advanceTimersByTimeAsync(2000)
    await syncStarred(false)
    expect(d.decrypts).toBe(2)
    await vi.advanceTimersByTimeAsync(OPEN_RETRY_MS[0] + 1000)
    await syncStarred(false)
    expect(d.decrypts).toBe(2)
    // A star here meanwhile waits on the device, never lost; once the signer answers, it is read and written.
    expect(starPlace(P(2))).toBe(true)
    await vi.advanceTimersByTimeAsync(OPEN_RETRY_MS[1])
    await syncStarred(false)
    expect(d.decrypts).toBe(3)
    expect(shown().sort()).toEqual(['1001, 2, 3', '1002, 2, 3'])
    await vi.advanceTimersByTimeAsync(RETRY_MS + QUIET_MS)
    expect(Object.keys(onRelay()!.rec.p ?? {}).sort()).toEqual([placeId(0, '1001, 2, 3'), placeId(0, '1002, 2, 3')].sort())
    expect(useStarredChunks.getState().status).toBe('synced')
  })

  /** This device, its signer failing every decrypt with `why` until `answer` is set. */
  async function failingSigner(why: string) {
    as(device())
    starPlace(P(1))
    await syncStarred()
    const d = device()
    const ctl = { answer: false }
    as(d, {
      crypto: () => ({
        nip44Encrypt: async (p) => nip44.encrypt(p, selfKey),
        nip44Decrypt: async (c) => { d.decrypts++; if (!ctl.answer) throw new Error(why); return nip44.decrypt(c, selfKey) },
      }),
    })
    return { d, ctl }
  }

  it('a refused decrypt (the signer said no) is not asked again by itself, only when you star, remove or rename', async () => {
    vi.useFakeTimers({ now: T0 })
    const { d, ctl } = await failingSigner('user rejected the request')
    await syncStarred(false)
    expect(d.decrypts).toBe(1)
    // An hour of reads (focus, LIVE, the subscription): never asked; the error stays.
    for (let i = 0; i < 60; i++) { await vi.advanceTimersByTimeAsync(60_000); await syncStarred(false) }
    expect(d.decrypts).toBe(1)
    expect(useStarredChunks.getState().status).toBe('error')
    // You star: asked once, at the write.
    ctl.answer = true
    expect(starPlace(P(2))).toBe(true)
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.decrypts).toBe(2)
    expect(Object.keys(onRelay()!.rec.p ?? {})).toHaveLength(2)
    expect(useStarredChunks.getState().status).toBe('synced')
  })

  it('a decrypt that times out is asked again by itself at most three times a load, then waits for you', async () => {
    vi.useFakeTimers({ now: T0 })
    const { d } = await failingSigner('bunker timed out')
    // Two hours of a read every minute: the first ask and three more, no others.
    for (let i = 0; i < 120; i++) { await syncStarred(false); await vi.advanceTimersByTimeAsync(60_000) }
    expect(d.decrypts).toBe(1 + OPEN_RETRY_MS.length)
    expect(useStarredChunks.getState().status).toBe('error')
    // You rename or star: asked again.
    starPlace(P(2))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.decrypts).toBe(2 + OPEN_RETRY_MS.length)
  })

  it('tells the person\'s refusal from a request lost on the way, by what the signer layer says', () => {
    // The person said no: a bunker's bare answer (nostr-tools rejects with the string), an extension's error.
    expect(refusedBySigner('rejected')).toBe(true)
    expect(refusedBySigner('Rejected by user')).toBe(true)
    expect(refusedBySigner(new Error('user rejected the request'))).toBe(true)
    expect(refusedBySigner(new Error('Permission denied'))).toBe(true)
    expect(refusedBySigner('User declined')).toBe(true)
    // Lost on the way: timeouts, and the bunker's relays as lib/signers.ts explainUndelivered words them.
    expect(refusedBySigner(new Error('bunker timed out'))).toBe(false)
    expect(refusedBySigner(Object.assign(new Error('the signer did not answer in time'), { name: 'SignerTimeout' }))).toBe(false)
    expect(refusedBySigner(Object.assign(new Error('Your signer could not open this and did not say which account it holds. Try again.'), { name: 'SignerUnconfirmed' }))).toBe(false)
    expect(refusedBySigner(new Error('publish timed out'))).toBe(false)
    expect(refusedBySigner(new AggregateError([new Error('blocked: not allowed')], 'No signer relay took the request: relay.nsec.app refused it (blocked: not allowed).'))).toBe(false)
    expect(refusedBySigner(new Error('No signer relay took the request: relay.nsec.app refused it (restricted: denied).'))).toBe(false)
    expect(refusedBySigner(new Error('No signer relay took the request: relay.nsec.app had no open connection (SendingOnClosedConnection).'))).toBe(false)
    expect(refusedBySigner(new Error('All promises were rejected'))).toBe(false)
    expect(refusedBySigner(new Error('something else'))).toBe(false)
  })

  it('a bunker relay that refused the request is retried as a timeout, never taken as your no', async () => {
    vi.useFakeTimers({ now: T0 })
    const { d } = await failingSigner('No signer relay took the request: relay.nsec.app refused it (blocked: rate-limited).')
    await syncStarred(false)
    expect(d.decrypts).toBe(1)
    await vi.advanceTimersByTimeAsync(OPEN_RETRY_MS[0] + 1000)
    await syncStarred(false)
    expect(d.decrypts).toBe(2)
  })

  it('a sync that threw holds its identity\'s next write back RETRY_MS, as a failed one does', async () => {
    vi.useFakeTimers({ now: T0 })
    const d = device()
    let boom = true
    as(d, { fetch: async (f) => { if (boom) { boom = false; throw new Error('socket blew up') } return relay.fetch(f) } })
    starPlace(P(1))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(useStarredChunks.getState().status).toBe('error')
    starPlace(P(2))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(d.signed).toBe(0)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(d.signed).toBe(1)
    expect(Object.keys(onRelay()!.rec.p ?? {})).toHaveLength(2)
  })

  it('a failed write of one identity never holds back the next identity\'s first write', async () => {
    vi.useFakeTimers({ now: T0 })
    const d = device()
    let release: () => void = () => {}
    as(d, { publish: (ev) => ev.pubkey === me ? new Promise((r) => { release = () => r({ ok: false as const, reason: 'blocked' }) }) : relay.publish(ev) })
    starPlace(P(1))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    // Switched while the first identity's write is still out; it fails after the switch.
    self = other
    identityChanged()
    release()
    await vi.advanceTimersByTimeAsync(10)
    starPlace(P(2))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 100)
    expect(relay.events.some((e) => e.pubkey === other && e.kind === STARRED_KIND)).toBe(true)
  })
})
