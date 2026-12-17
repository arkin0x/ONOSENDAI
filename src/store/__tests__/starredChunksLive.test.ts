/**
 * starredChunksLive.test.ts: a device that loads reads your starred record
 * from the relay by itself, so the places (and chunks) another device saved
 * show without opening SAVED (owner's test of #1292, 2026-12-16: "starring
 * doesn't sync, refreshing doesnt help": only SAVED's opening read it). The
 * app's wiring (startStarredChunks) with the relay faked; nothing reaches a
 * network.
 */

import { afterAll, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { matchFilter, type Filter } from 'nostr-tools/filter'
import { v2 as nip44 } from 'nostr-tools/nip44'

const mem = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, String(v)) },
  removeItem: (k: string) => { mem.delete(k) },
  clear: () => { mem.clear() },
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size },
}

/** The relay: what another device saved, and the live subscriptions open on it. */
const stored: Array<import('../../lib/events').NostrEvent> = []
const live: Array<{ filter: Filter; on: (ev: import('../../lib/events').NostrEvent) => void }> = []
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig<typeof import('../../lib/relay')>()),
  queryChecked: async (f: Filter) => ({ events: stored.filter((e) => matchFilter(f, e)), trouble: false, whole: true }),
  subscribe: (filter: Filter, on: (ev: import('../../lib/events').NostrEvent) => void) => {
    const s = { filter, on }
    live.push(s)
    return () => { live.splice(live.indexOf(s), 1) }
  },
  publishMany: async () => ({ ok: true }),
  relaySet: () => ['wss://test.invalid'],
}))

const { bytesToHex } = await import('../../lib/events')
const { emptyRecord, newRecordKey, placeId, planRecord, recordTemplate, sealRecord } = await import('../../lib/starredChunksRecord')
const { useCyberspace } = await import('../useCyberspace')
const { useStarred } = await import('../useStarred')
const { useStarredChunks } = await import('../starredChunks')
const { startStarredChunks } = await import('../starredChunksLive')

const sk = generateSecretKey()
const me = getPublicKey(sk)
const self = nip44.utils.getConversationKey(sk, me)

afterAll(() => { vi.restoreAllMocks() })

describe('loading on a second device', () => {
  it('reads the record from the relay at once: the places saved elsewhere show without opening SAVED', async () => {
    // The first device's record on the relay: one starred place.
    const rk = newRecordKey()
    const rec = { ...emptyRecord(), p: { [placeId(0, '1, 2, 3')]: { i: '1, 2, 3', l: 'test place', p: 0 as const, a: 1_795_800_000_000, t: 1_795_800_000 } } }
    stored.push(finalizeEvent(recordTemplate(sealRecord(planRecord(rec), rk, nip44.encrypt(bytesToHex(rk), self)), 1_795_800_001), sk) as never)
    // This device: signed in as the same identity, LIVE, its signer able to open the record.
    useCyberspace.setState({
      identity: { pubkey: me, npub: '' },
      live: true,
      selfCrypto: () => ({ nip44Encrypt: async (p: string) => nip44.encrypt(p, self), nip44Decrypt: async (c: string) => nip44.decrypt(c, self) }) as never,
      signEvent: (async (t: Parameters<typeof finalizeEvent>[0]) => finalizeEvent(t, sk)) as never,
    })
    startStarredChunks()
    await vi.waitFor(() => { expect(useStarredChunks.getState().status).toBe('synced') }, { timeout: 3000 })
    expect(useStarred.getState().places.map((p) => p.input)).toEqual(['1, 2, 3'])
    expect(useStarred.getState().places[0].label).toBe('test place')
    // LIVE: the record is watched, and another device's next write shows by itself (owner's retest, 2026-12-16).
    expect(live).toHaveLength(1)
    const next = { ...rec, p: { ...rec.p, [placeId(0, '4, 5, 6')]: { i: '4, 5, 6', l: 'second', p: 0 as const, a: 1_795_800_100_000, t: 1_795_800_100 } } }
    const ev = finalizeEvent(recordTemplate(sealRecord(planRecord(next), rk, nip44.encrypt(bytesToHex(rk), self)), 1_795_800_101), sk) as never
    stored.splice(0, stored.length, ev)
    for (const s of live) if (matchFilter(s.filter, ev)) s.on(ev)
    await vi.waitFor(() => { expect(useStarred.getState().places.map((p) => p.input)).toEqual(['4, 5, 6', '1, 2, 3']) }, { timeout: 3000 })
  })
})
