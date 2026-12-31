/**
 * selfRecordSync.test.ts - a private record of your own on every device (store/selfRecordSync.ts, lib/selfRecord.ts),
 * as the player record carries the wild wells you WATCH and the sprites you have seen. Two simulated devices share one
 * generated test key and one fake relay that keeps the newest of each addressable event; each has its own state and
 * bookkeeping. Nothing here reaches a network.
 *
 * - the first sync publishes what was kept only on this device (nothing found before is lost);
 * - two devices that both changed things offline come to the same record;
 * - UNWATCH sticks, against a stale device and against a write that lands during a signer prompt;
 * - a device whose relay did not answer writes nothing and loses nothing;
 * - LOCAL, the tutorial and a signer without NIP-44 keep everything on the device;
 * - the signer's cost: a run of watches is one signature, a load is one decrypt, a record key one encrypt; a sprite
 *   seen waits its time even when the tab comes back; a signer that said no is not asked again until a new change;
 * - a record past MAX_SHARDS leaves out its soft sections, never the watches; a new watch signs only its own shard;
 * - only the `d` tag is public.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { matchFilter } from 'nostr-tools/filter'
import { v2 as nip44 } from 'nostr-tools/nip44'
import { hexToBytes, type NostrEvent } from '../../lib/events'
import { mergeWildWatch, readWildWatch, withWildWatch, withoutDraftWatches, withoutWildWatch, NO_WILD_WATCH, type WildMark, type WildWatchRecord } from '../../lib/wildWells/watch'
import { decodeShard, mergeSelf, openShard, shardContent, standing, type SelfRecord } from '../../lib/selfRecord'
import { FLOOR_REMOTE_MS, QUIET_MS, SOFT_MS, createSelfSync, setSelfDeps, type SelfDeps, type SelfSync } from '../selfRecordSync'
import { PLAYER_RULES, tombstones, watches } from '../playerSync'

const RULES = { ww: PLAYER_RULES.ww, ss: PLAYER_RULES.ss }
const PREFIX = 'onosendai/player/'
const W1 = '12:4,5,6:0'
const W2 = '14:-7,8,9:1'
const S1 = `${'ab'.repeat(32)}:3`
const S2 = `${'cd'.repeat(32)}:4`

function fakeRelay() {
  const events: NostrEvent[] = []
  return {
    events,
    trouble: false,
    /** Run once, during the next signature: another device's write landing while a prompt is up. */
    duringSign: null as null | (() => Promise<void>),
    fetch: async function (filter: Parameters<SelfDeps['fetch']>[0]) { return { events: events.filter((e) => matchFilter(filter, e)), trouble: this.trouble } },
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

const sk = generateSecretKey()
const me = getPublicKey(sk)
const selfKey = nip44.utils.getConversationKey(sk, me)
let relay = fakeRelay()
let clock = 1_800_000_000_000

interface Device {
  wells: WildWatchRecord
  seen: Record<string, number>
  book: Map<string, string>
  live: boolean
  tutorial: boolean
  nip44: boolean
  asks: boolean
  signed: number
  decrypts: number
  encrypts: number
  fetches: number
  gone: boolean
  /** The signer says no to every signature. */
  refuse: boolean
  sync: SelfSync
}

function device(): Device {
  const d = { wells: NO_WILD_WATCH, seen: {}, book: new Map(), live: true, tutorial: false, nip44: true, asks: true, signed: 0, decrypts: 0, encrypts: 0, fetches: 0, gone: false, refuse: false } as unknown as Device
  d.sync = createSelfSync({
    name: 'test',
    prefix: PREFIX,
    rules: RULES,
    local: (): SelfRecord => {
      const r: SelfRecord = {}
      const ww = watches(d.wells.watched, d.wells.off)
      if (Object.keys(ww).length) r.ww = ww
      if (Object.keys(d.seen).length) r.ss = { ...d.seen }
      return r
    },
    adopt: (_me, remote) => {
      d.wells = mergeWildWatch(d.wells, { v: 1, watched: standing<WildMark>(remote.ww), off: tombstones(remote.ww) })
      for (const [id, t] of Object.entries((remote.ss ?? {}) as Record<string, number>)) d.seen[id] = Math.min(d.seen[id] ?? t, t)
    },
  })
  return d
}

/** Act as device `d` from here. */
function as(d: Device): Device {
  setSelfDeps({
    self: () => (d.gone ? '' : me),
    live: () => d.live,
    tutorial: () => d.tutorial,
    asks: () => d.asks,
    crypto: () => (d.nip44 ? {
      nip44Encrypt: async (text: string) => { d.encrypts++; return nip44.encrypt(text, selfKey) },
      nip44Decrypt: async (payload: string) => { d.decrypts++; return nip44.decrypt(payload, selfKey) },
    } : {}),
    // A sync reading the relay over and over is cut short here (the device signs out, which ends any loop), so a test of it fails fast.
    fetch: (f) => { d.fetches++; if (d.fetches > 12) d.gone = true; return relay.fetch(f) },
    publish: (ev) => relay.publish(ev),
    sign: async (t) => {
      d.signed++
      if (d.refuse) throw new Error('rejected')
      const hook = relay.duringSign
      if (hook) { relay.duringSign = null; await hook() }
      return finalizeEvent(t, sk) as NostrEvent
    },
    now: () => clock,
    get: (k) => d.book.get(k) ?? null,
    set: (k, v) => { d.book.set(k, v) },
    verify: (ev) => verifyEvent({ ...ev } as Parameters<typeof verifyEvent>[0]),
    lock: (_n, fn) => fn(),
  })
  return d
}

const watch = (d: Device, id: string): void => { clock += 1000; d.wells = withWildWatch(d.wells, id, { at: clock, block: 900_000 }) }
const unwatch = (d: Device, id: string): void => { clock += 1000; d.wells = withoutWildWatch(d.wells, id, clock) }
const later = (ms = FLOOR_REMOTE_MS + 1): void => { clock += ms }

/** The relay's record, opened. */
function onRelay(): SelfRecord {
  let rec: SelfRecord = {}
  for (const ev of relay.events) {
    const c = shardContent(ev.content)!
    const key = hexToBytes(nip44.decrypt(c.wrapped, selfKey))
    rec = mergeSelf(RULES, rec, decodeShard(RULES, openShard(c.body, key)).rec)
  }
  return rec
}

beforeEach(() => { relay = fakeRelay(); clock = 1_800_000_000_000 })
afterEach(() => { vi.useRealTimers(); setSelfDeps(null) })

describe('the player record across devices', () => {
  it('the first sync publishes what was kept only on this device, sealed: only the d tag is public', async () => {
    const a = device()
    watch(a, W1)
    a.seen[S1] = 1_700_000_000
    await as(a).sync.sync()
    expect(relay.events).toHaveLength(1)
    const ev = relay.events[0]
    expect(ev.kind).toBe(30078)
    expect(ev.tags).toEqual([['d', `${PREFIX}0`]])
    expect(ev.content).not.toContain(W1)
    expect(ev.content).not.toContain('ab'.repeat(8))
    expect(Object.keys(standing(onRelay().ww))).toEqual([W1])
    expect(onRelay().ss).toEqual({ [S1]: 1_700_000_000 })
    expect(a.signed).toBe(1)
  })

  it('two devices that both changed things offline come to the same record, nothing lost', async () => {
    const a = device()
    const b = device()
    watch(a, W1)
    watch(b, W2)
    b.seen[S1] = 100
    a.seen[S1] = 200
    a.seen[S2] = 300
    await as(a).sync.sync()
    later()
    await as(b).sync.sync()
    later()
    await as(a).sync.sync()
    for (const d of [a, b]) {
      expect(Object.keys(d.wells.watched).sort()).toEqual([W1, W2].sort())
      expect(d.seen).toEqual({ [S1]: 100, [S2]: 300 })
    }
    expect(Object.keys(standing(onRelay().ww)).sort()).toEqual([W1, W2].sort())
  })

  it('UNWATCH sticks: a device still holding the old mark does not bring it back', async () => {
    const a = device()
    const b = device()
    watch(a, W1)
    await as(a).sync.sync()
    later()
    await as(b).sync.sync()
    expect(b.wells.watched[W1]).toBeDefined()
    // A unwatches; B, offline, still has the mark and also watches another.
    unwatch(a, W1)
    watch(b, W2)
    later()
    await as(a).sync.sync()
    later()
    await as(b).sync.sync()
    later()
    await as(a).sync.sync()
    for (const d of [a, b]) {
      expect(d.wells.watched[W1]).toBeUndefined()
      expect(d.wells.watched[W2]).toBeDefined()
    }
    expect(standing(onRelay().ww)[W1]).toBeUndefined()
    // Watched again afterwards, it stands everywhere.
    watch(b, W1)
    later()
    await as(b).sync.sync()
    later()
    await as(a).sync.sync()
    expect(a.wells.watched[W1]).toBeDefined()
  })

  it('a draft-era watch (from before 2.66.0, no name) taken off on one device is gone on both; a V1 watch beside it stays, its name kept', async () => {
    const a = device()
    const b = device()
    // As a device from before 2.66.0 left it: a mark with no name.
    const oldAt = clock - 86_400_000
    a.wells = readWildWatch(JSON.stringify({ v: 1, watched: { [W1]: { at: oldAt, block: 930_000 } } }))
    watch(a, W2)
    await as(a).sync.sync()
    later()
    await as(b).sync.sync()
    expect(b.wells.watched[W1]).toEqual({ at: oldAt, block: 930_000 })
    expect(b.wells.watched[W2]?.name).toBe('v1')
    // The CODEX on A shows it as moved and takes it off; B, offline, still holds the old mark.
    a.wells = withoutDraftWatches(a.wells, [W1], clock)
    later()
    await as(a).sync.sync()
    later()
    await as(b).sync.sync()
    later()
    await as(a).sync.sync()
    for (const d of [a, b]) {
      expect(d.wells.watched[W1]).toBeUndefined()
      expect(d.wells.watched[W2]?.name).toBe('v1')
    }
    expect(standing(onRelay().ww)[W1]).toBeUndefined()
    expect(standing<WildMark>(onRelay().ww)[W2]?.name).toBe('v1')
  })

  it('UNWATCH sticks when it lands while the other device waits on its signer: that write is dropped and made again', async () => {
    const a = device()
    const b = device()
    watch(a, W1)
    await as(a).sync.sync()
    later()
    await as(b).sync.sync()
    unwatch(a, W1)
    watch(b, W2)
    later()
    // B reads, then while its prompt is up A's unwatch lands.
    relay.duringSign = async () => { const was = as(a); await was.sync.sync(); as(b) }
    as(b)
    const out = await b.sync.sync()
    expect(out.wrote).toBe(true)
    expect(standing(onRelay().ww)[W1]).toBeUndefined()
    expect(standing(onRelay().ww)[W2]).toBeDefined()
    expect(b.wells.watched[W1]).toBeUndefined()
  })

  it('a relay that does not answer: nothing written, nothing lost, written once it answers', async () => {
    const a = device()
    watch(a, W1)
    relay.trouble = true
    await as(a).sync.sync()
    expect(relay.events).toHaveLength(0)
    expect(a.signed).toBe(0)
    expect(a.wells.watched[W1]).toBeDefined()
    expect(a.sync.use.getState().status).toBe('error')
    relay.trouble = false
    await as(a).sync.sync()
    expect(Object.keys(standing(onRelay().ww))).toEqual([W1])
  })

  it('LOCAL, the tutorial and a signer without NIP-44 keep it on the device: nothing read, nothing signed', async () => {
    for (const set of [(d: Device) => { d.live = false }, (d: Device) => { d.tutorial = true }, (d: Device) => { d.nip44 = false }]) {
      relay = fakeRelay()
      const d = device()
      set(d)
      watch(d, W1)
      await as(d).sync.sync()
      expect(relay.events).toHaveLength(0)
      expect(d.signed).toBe(0)
      expect(d.decrypts).toBe(0)
      expect(d.wells.watched[W1]).toBeDefined()
    }
  })

  it('the signer is asked once for a run of watches, and a load opens the record once', async () => {
    vi.useFakeTimers({ now: clock })
    const a = device()
    as(a)
    await a.sync.sync()
    for (const id of [W1, W2]) { watch(a, id); a.sync.changed() }
    unwatch(a, W2)
    a.sync.changed()
    await vi.advanceTimersByTimeAsync(QUIET_MS + 1)
    clock += QUIET_MS + 1
    await vi.advanceTimersByTimeAsync(FLOOR_REMOTE_MS + 1)
    expect(a.signed).toBe(1)
    // The key it made is kept: nothing to open. Another device reads again and again on one load: one decrypt.
    for (let i = 0; i < 4; i++) { clock += 60_000; await a.sync.sync(false) }
    expect(a.decrypts).toBe(0)
    const b = as(device())
    for (let i = 0; i < 4; i++) { clock += 60_000; await b.sync.sync(false) }
    expect(b.decrypts).toBe(1)
    expect(b.signed).toBe(0)
    as(a)
    expect(Object.keys(standing(onRelay().ww))).toEqual([W1])
  })

  it('a sprite seen alone is soft: it waits, then rides along with the next watch', async () => {
    vi.useFakeTimers({ now: clock })
    const a = device()
    as(a)
    watch(a, W1)
    await a.sync.sync()
    expect(a.signed).toBe(1)
    later()
    a.seen[S1] = 500
    a.sync.changed()
    expect(a.sync.waiting(me)).toBe('soft')
    await vi.advanceTimersByTimeAsync(QUIET_MS * 4)
    expect(a.signed).toBe(1)
    watch(a, W2)
    a.sync.changed()
    expect(a.sync.waiting(me)).toBe('hard')
    await vi.advanceTimersByTimeAsync(QUIET_MS + 1)
    expect(a.signed).toBe(2)
    expect(onRelay().ss).toEqual({ [S1]: 500 })
    expect(SOFT_MS).toBeGreaterThan(QUIET_MS)
  })

  it('a sprite seen alone is not written on a read (tab back, timer) before its time; after it, it is', async () => {
    const a = device()
    as(a)
    watch(a, W1)
    await a.sync.sync()
    a.seen[S1] = 500
    for (let i = 0; i < 4; i++) { later(); await a.sync.sync(true) }
    expect(a.signed).toBe(1)
    later(SOFT_MS)
    await a.sync.sync(true)
    expect(a.signed).toBe(2)
    expect(onRelay().ss).toEqual({ [S1]: 500 })
  })

  it('a signer that said no is not asked again until something changes, then it is', async () => {
    const a = device()
    as(a)
    watch(a, W1)
    a.refuse = true
    await a.sync.sync()
    expect(a.signed).toBe(1)
    for (let i = 0; i < 4; i++) { later(); await a.sync.sync(true) }
    expect(a.signed).toBe(1)
    expect(a.sync.use.getState().status).toBe('error')
    a.seen[S1] = 9
    later()
    await a.sync.sync(true)
    expect(a.signed).toBe(1)
    a.refuse = false
    watch(a, W2)
    later()
    await a.sync.sync(true)
    expect(a.signed).toBe(2)
    expect(Object.keys(standing(onRelay().ww)).sort()).toEqual([W1, W2].sort())
  })

  it('many shards: a new watch signs only its own; the record key is encrypted once', async () => {
    const a = device()
    as(a)
    a.asks = false
    for (let i = 0; i < 6000; i++) a.seen[`${hex(i)}:1`] = 1_700_000_000 + i
    await a.sync.sync()
    const k = relay.events.length
    expect(k).toBeGreaterThan(1)
    expect(a.signed).toBe(k)
    watch(a, W1)
    later()
    await a.sync.sync()
    expect(a.signed).toBe(k + 1)
    expect(a.encrypts).toBe(1)
    expect(Object.keys(onRelay().ss ?? {})).toHaveLength(6000)
  })

  it('a record too large for every shard leaves out the soft sections and still saves the watches', async () => {
    vi.useFakeTimers({ now: clock })
    const a = device()
    as(a)
    a.asks = false
    for (let i = 0; i < 16 * 900; i++) a.seen[`${hex(i)}:1`] = 1_700_000_000 + i
    watch(a, W1)
    await a.sync.sync()
    expect(Object.keys(standing(onRelay().ww))).toEqual([W1])
    expect(onRelay().ss).toBeUndefined()
    expect(a.seen[`${hex(5)}:1`]).toBeDefined()
    expect(a.sync.use.getState().status).toBe('synced')
    // Left as it is: no tight loop of reads once the soft sections' time comes round, and nothing more signed.
    const signed = a.signed
    a.fetches = 0
    a.sync.changed()
    for (let m = 0; m < 45; m++) { clock += 60_000; await vi.advanceTimersByTimeAsync(60_000) }
    // Its time comes round at 20 and 40 minutes (and the read back after a write): a read or two each, no more.
    expect(a.fetches).toBeGreaterThan(0)
    expect(a.fetches).toBeLessThanOrEqual(6)
    expect(a.signed).toBe(signed)
  }, 120_000)

  it('a write waits out the floor after the last try, and new shards go out before the ones the relay had', async () => {
    const a = device()
    as(a)
    watch(a, W1)
    await a.sync.sync()
    watch(a, W2)
    later(60_000)
    await a.sync.sync()
    expect(a.signed).toBe(1)
    later()
    await a.sync.sync()
    expect(a.signed).toBe(2)
    // Grows past one shard: the new indices are published first.
    a.asks = false
    const order: string[] = []
    const pub = relay.publish
    relay.publish = async (ev) => { order.push(ev.tags[0][1]); return pub(ev) }
    for (let i = 0; i < 6000; i++) a.seen[`${hex(i)}:1`] = 1_700_000_000 + i
    watch(a, `16:1,2,3:0`)
    later()
    await a.sync.sync()
    expect(order.length).toBeGreaterThan(1)
    expect(order[order.length - 1]).toBe(`${PREFIX}0`)
  })

  it('a tombstone at the same time as a mark takes it off', () => {
    const w = PLAYER_RULES.ww
    const m = { m: { at: 100, block: 1 } }
    const x = { x: 100 }
    expect(standing(mergeSelf({ ww: w }, { ww: { [W1]: m } }, { ww: { [W1]: x } }).ww)[W1]).toBeUndefined()
  })
})

/** A sprite id's 64 hex characters, from `i`, that do not squeeze down. */
function hex(i: number): string {
  const mix = (h: number): number => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0 }
  return Array.from({ length: 8 }, (_, j) => mix(Math.imul(i + 1, 0x9e3779b1) + j * 0x7f4a7c15).toString(16).padStart(8, '0')).join('')
}
