/**
 * inventorySyncTwoDevices.test.ts: two devices (or two tabs) signed in as one
 * identity at the same time, each its own copy of store/inventorySync.ts (its
 * own timers, read floor, opened keys and live subscription), sharing one
 * fake relay that keeps the newest addressable event and hands every event
 * it takes to the subscriptions open on it.
 *
 * The owner's test of #972 (2026-11-30): mined on A, waited, opened the bag
 * on B: nothing, while B was open. B showed A's blocks only on waking from
 * sleep, and A never showed B's. Reads came only on load, focus, visibility
 * and the bag (once a minute), and writes at most every ten minutes. Now the
 * record is watched live, and a key held on the device writes within seconds.
 *
 * And the owner's question (2026-11-30): can the totals climb on their own?
 * Repeated rounds, a lost device id, two tabs, and merges that never add.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { matchFilter, type Filter } from 'nostr-tools/filter'
import { v2 as nip44 } from 'nostr-tools/nip44'
import { hexToBytes, type NostrEvent } from '../../lib/events'
import { INVENTORY_KIND, decodeRecord, openRecord, recordContent, totalsOf } from '../../lib/inventoryRecord'
import { carriedInto, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { fitName, madeName, salvageProgress, salvageState } from '../../lib/salvage/salvage'
import { odoDelta, odoOf } from '../../lib/ships/odometer'

type Sync = typeof import('../inventorySync')

function fakeRelay() {
  const events: NostrEvent[] = []
  const subs = new Set<{ filter: Filter; onEvent: (ev: NostrEvent) => void }>()
  return {
    events,
    subs,
    fetch: async (filter: Filter) => ({ events: events.filter((e) => matchFilter(filter, e)), trouble: false }),
    publish: async (ev: NostrEvent) => {
      const i = events.findIndex((e) => e.pubkey === ev.pubkey && e.kind === ev.kind)
      if (i >= 0 && events[i].created_at >= ev.created_at) return { ok: true as const }
      if (i >= 0) events.splice(i, 1)
      events.push(ev)
      // Live: every open subscription it matches, the writer's own too.
      for (const s of [...subs]) if (matchFilter(s.filter, ev)) setTimeout(() => s.onEvent(ev), 50)
      return { ok: true as const }
    },
    watch: (filter: Filter, onEvent: (ev: NostrEvent) => void) => {
      const s = { filter, onEvent }
      subs.add(s)
      // As a relay does: what it holds, then what lands.
      for (const e of events) if (matchFilter(filter, e)) setTimeout(() => onEvent(e), 50)
      return () => { subs.delete(s) }
    },
  }
}

function memStorage() {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
}

const sk = generateSecretKey()
const me = getPublicKey(sk)
const conv = nip44.utils.getConversationKey(sk, me)
let relay = fakeRelay()
const devices: Device[] = []

interface Device { sync: Sync; inv: Inventory; storage: ReturnType<typeof memStorage>; signed: number; reads: number }

/**
 * A device's own copy of the sync, started as inventorySyncLive does, its
 * field loaded as useTerrain's is. `cheap`: a key held here (no prompt);
 * false is a bunker or an extension. Two tabs of one device share `storage`.
 */
async function boot(o: { storage?: ReturnType<typeof memStorage>; inv?: Inventory; cheap?: boolean } = {}): Promise<Device> {
  vi.resetModules()
  const sync = await import('../inventorySync')
  const d: Device = { sync, inv: o.inv ?? emptyInventory(), storage: o.storage ?? memStorage(), signed: 0, reads: 0 }
  sync.setInventoryDeps({
    self: () => me,
    live: () => true,
    tutorial: () => false,
    crypto: () => ({ nip44Encrypt: async (p) => nip44.encrypt(p, conv), nip44Decrypt: async (c) => nip44.decrypt(c, conv) }),
    fetch: (f) => { d.reads++; return relay.fetch(f) },
    sign: async (t) => { d.signed++; return finalizeEvent(t, sk) as unknown as NostrEvent },
    publish: (ev) => relay.publish(ev),
    storage: d.storage,
    lock: (_name, fn) => fn(),
    blind: () => false,
    prefs: memStorage(),
    verify: (ev) => verifyEvent({ ...ev } as Parameters<typeof verifyEvent>[0]),
    cheap: () => o.cheap ?? true,
    watch: (filter, onEvent) => relay.watch(filter, onEvent),
  })
  // useTerrain's listener: a merge puts the totals in the bag.
  sync.onInventoryMerged((owner) => { if (owner === me) d.inv = sync.syncedInventory(owner, d.inv) })
  // The app's start (inventorySyncLive): the live watch, a timer for anything left, and a read.
  sync.watchInventory()
  sync.schedule()
  sync.nudgeInventory('read')
  // TERRAIN's field load (useTerrain makeField): the row read, then a read.
  d.inv = sync.loadedInventory(me, d.inv) ?? d.inv
  await sync.inventorySettled()
  sync.nudgeInventory('read')
  await vi.advanceTimersByTimeAsync(200)
  devices.push(d)
  return d
}

/** A page closed: its timers and its live subscription go with it. */
async function shut(d: Device): Promise<void> {
  await d.sync.inventorySettled()
  d.sync.resetInventorySync()
}

function mine(d: Device, id: number, n = 1): void { d.inv = d.sync.noteInventory(me, d.inv, carriedInto(d.inv, id, n)) }
function place(d: Device, id: number): void {
  const counts = { ...d.inv.counts }
  if (counts[id] > 1) counts[id]--
  else delete counts[id]
  d.inv = d.sync.noteInventory(me, d.inv, { ...d.inv, counts })
}

/** The record on the relay, its totals. */
function relayTotals(): Record<string, number> {
  const ev = relay.events.find((e) => e.kind === INVENTORY_KIND)
  if (!ev) return {}
  const c = recordContent(ev.content)!
  return totalsOf(decodeRecord(openRecord(c.body, hexToBytes(nip44.decrypt(c.wrapped, conv)))))
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_796_070_000_000 })
  relay = fakeRelay()
})

afterEach(async () => {
  for (const d of devices.splice(0)) await shut(d)
  vi.useRealTimers()
})

describe('two devices open at once converge, with no focus, visibility or bag', () => {
  it('the owner\'s test: A mines, B mines, both open and visible: both bags hold A + B within 30 s', async () => {
    const a = await boot()
    const b = await boot()
    mine(a, 3, 4)
    mine(a, 40, 2)
    mine(b, 3, 5)
    mine(b, 7, 1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(a.inv.counts).toEqual({ 3: 9, 7: 1, 40: 2 })
    expect(b.inv.counts).toEqual({ 3: 9, 7: 1, 40: 2 })
    expect(relayTotals()).toEqual({ 3: 9, 7: 1, 40: 2 })
    // More on A a little later: B follows within 30 s again.
    mine(a, 40, 3)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(b.inv.counts).toEqual({ 3: 9, 7: 1, 40: 5 })
  })

  it('B open the whole time sees A\'s write as it lands (no read floor, no focus); its own write handed back reads nothing', async () => {
    const b = await boot()
    const a = await boot()
    mine(a, 3, 4)
    await vi.advanceTimersByTimeAsync(a.sync.LOCAL_QUIET_MS + 3000)
    expect(relay.events.length).toBe(1)
    expect(b.inv.counts).toEqual({ 3: 4 })
    // A's own subscription handed its write back: A read the relay twice around signing and once more 9 s on, never for the echo.
    const readsBefore = a.reads
    await vi.advanceTimersByTimeAsync(5000)
    expect(a.reads).toBe(readsBefore)
  })

  it('a bunker or an extension keeps the ten minutes between writes, and the other device still sees each write live', async () => {
    const b = await boot({ cheap: false })
    const a = await boot({ cheap: false })
    mine(a, 3, 4)
    await vi.advanceTimersByTimeAsync(a.sync.QUIET_MS + 3000)
    expect(a.signed).toBe(1)
    expect(b.inv.counts).toEqual({ 3: 4 })
    mine(a, 3, 1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(a.signed).toBe(1)
    await vi.advanceTimersByTimeAsync(a.sync.WRITE_EVERY_MS)
    expect(a.signed).toBe(2)
    expect(b.inv.counts).toEqual({ 3: 5 })
  })
})

describe('a timer\'s write the throttle turns into a read (review of #972)', () => {
  it('another tab wrote a moment ago: the tab whose timer fired writes its own change on the usual floor, not two minutes on', async () => {
    const shared = memStorage()
    const t1 = await boot({ storage: shared })
    const t2 = await boot({ storage: shared })
    mine(t2, 3, 1)
    await vi.advanceTimersByTimeAsync(1000)
    // The other tab writes now (the device's tabs share the throttle's last try), and is closed before its read-back.
    await t1.sync.syncInventory(true)
    expect(relayTotals()).toEqual({ 3: 1 })
    await shut(t1)
    await vi.advanceTimersByTimeAsync(1000)
    mine(t2, 3, 1)
    // t2's timer fires inside the floor: only a read. Its change goes out on the floor (15 s after t1's try), well within 30 s.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(relayTotals()).toEqual({ 3: 2 })
  })
})

describe('the totals never climb on their own (owner, 2026-11-30)', () => {
  it('50 rounds of reads and writes between two devices with nothing mined: the totals hold, and nothing is signed once they agree', async () => {
    const a = await boot()
    const b = await boot()
    mine(a, 3, 4)
    mine(b, 3, 6)
    place(b, 3)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(a.inv.counts).toEqual({ 3: 9 })
    expect(b.inv.counts).toEqual({ 3: 9 })
    const signed = [a.signed, b.signed]
    for (let i = 0; i < 50; i++) {
      await a.sync.syncInventory(i % 2 === 0)
      await b.sync.syncInventory(i % 3 === 0)
      a.sync.nudgeInventory('read')
      b.sync.nudgeInventory('read')
      await vi.advanceTimersByTimeAsync(20_000)
    }
    expect(a.inv.counts).toEqual({ 3: 9 })
    expect(b.inv.counts).toEqual({ 3: 9 })
    expect(relayTotals()).toEqual({ 3: 9 })
    expect(totalsOf(a.sync.inventoryRecordFor(me))).toEqual({ 3: 9 })
    expect(totalsOf(b.sync.inventoryRecordFor(me))).toEqual({ 3: 9 })
    // Agreed, nothing new: every round read, and none of them asked the signer.
    expect([a.signed, b.signed]).toEqual(signed)
  })

  it('a device whose sync record is wiped five times, its TERRAIN row kept, never adds what it holds again', async () => {
    const a = await boot()
    const b = await boot()
    mine(a, 3, 4)
    mine(b, 5, 2)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(b.inv.counts).toEqual({ 3: 4, 5: 2 })
    const id = b.sync.localFor(me).device
    for (let i = 0; i < 5; i++) {
      // The sync record (kvStore) is cleared; TERRAIN's row, with B's own entry, stays.
      await shut(b)
      devices.splice(devices.indexOf(b), 1)
      const row = b.inv
      expect(row.own?.d).toBe(id)
      const again = await boot({ inv: row })
      await vi.advanceTimersByTimeAsync(30_000)
      expect(again.sync.localFor(me).device).toBe(id)
      expect(again.inv.counts).toEqual({ 3: 4, 5: 2 })
      Object.assign(b, again)
    }
    expect(relayTotals()).toEqual({ 3: 4, 5: 2 })
    expect(a.inv.counts).toEqual({ 3: 4, 5: 2 })
  })

  it('a device with nothing kept at all (sync record and TERRAIN row both gone) starts a new id with nothing, and reads the rest back', async () => {
    const a = await boot()
    const b = await boot()
    mine(b, 5, 2)
    await vi.advanceTimersByTimeAsync(30_000)
    await shut(b)
    devices.splice(devices.indexOf(b), 1)
    const fresh = await boot()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(fresh.inv.counts).toEqual({ 5: 2 })
    expect(relayTotals()).toEqual({ 5: 2 })
    expect(a.inv.counts).toEqual({ 5: 2 })
  })

  it('two tabs of one device (one device id, one store) and another device: 30 rounds, every count once', async () => {
    const shared = memStorage()
    const t1 = await boot({ storage: shared })
    const t2 = await boot({ storage: shared })
    const other = await boot()
    expect(t1.sync.localFor(me).device).toBe(t2.sync.localFor(me).device)
    mine(t1, 3, 10)
    await vi.advanceTimersByTimeAsync(2000)
    mine(t2, 3, 5)
    mine(other, 3, 3)
    for (let i = 0; i < 30; i++) {
      await t1.sync.syncInventory(i % 2 === 0)
      await t2.sync.syncInventory(i % 2 === 1)
      await other.sync.syncInventory(false)
      await vi.advanceTimersByTimeAsync(20_000)
    }
    expect(relayTotals()).toEqual({ 3: 18 })
    for (const d of [t1, t2, other]) expect(totalsOf(d.sync.inventoryRecordFor(me))).toEqual({ 3: 18 })
    expect(other.inv.counts).toEqual({ 3: 18 })
  })

  it('a merge sets the bag to the record\'s totals, never adds them to what the bag shows: the same record read again changes nothing', async () => {
    const a = await boot()
    const b = await boot()
    mine(a, 3, 4)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(b.inv.counts).toEqual({ 3: 4 })
    for (let i = 0; i < 10; i++) {
      await b.sync.syncInventory(false)
      b.inv = b.sync.syncedInventory(me, b.inv)
      expect(b.inv.counts).toEqual({ 3: 4 })
    }
    // B's own blocks beside A's: 4 + 1, once, on both.
    mine(b, 3, 1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(a.inv.counts).toEqual({ 3: 5 })
    expect(b.inv.counts).toEqual({ 3: 5 })
  })
})

describe('Salvage on two devices (lib/salvage/salvage.ts)', () => {
  const now = (): number => Math.floor(Date.now() / 1000)
  const names = (d: Device, more: Record<string, number>): void => { d.inv = d.sync.noteInventory(me, d.inv, { ...d.inv, salvage: { ...d.inv.salvage, ...more } }) }
  const at = (i: number) => ({ x: String(i * 5000), y: '7', z: '9', plane: 0 })
  const salvaged = (d: Device, from: number, n: number): void => {
    d.inv = d.sync.noteInventory(me, d.inv, carriedInto(d.inv, 1, n), Array.from({ length: n }, (_, i) => at(from + i)))
  }

  it('the one Salvage II put on the Compiler here and on the pod there before either synced: both devices settle on the earlier, and none is left over or lost', async () => {
    const a = await boot()
    const b = await boot()
    names(a, { [madeName(1, 'p1')]: now(), [madeName(2, 'p2')]: now(), [fitName(1, 'compiler')]: now() })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(salvageState(b.inv.salvage).unused[2]).toBe(1)
    names(b, { [fitName(2, 'pod')]: now() })
    vi.setSystemTime(Date.now() + 1000)
    names(a, { [fitName(2, 'compiler')]: now() })
    await vi.advanceTimersByTimeAsync(60_000)
    for (const d of [a, b]) expect(salvageState(d.inv.salvage)).toEqual({ tier: { compiler: 1, pod: 2 }, unused: { 1: 0, 2: 0, 3: 0 }, any: true })
  })

  it('blocks salvaged on both, some of the same cells: each one picked up counts, the bag adds them all, and a lost sync record gets its Salvages back from the bag', async () => {
    const a = await boot()
    const b = await boot()
    names(a, { [madeName(1, 'p1')]: now(), [fitName(1, 'compiler')]: now() })
    salvaged(a, 0, 8)
    salvaged(b, 4, 8)
    await vi.advanceTimersByTimeAsync(60_000)
    for (const d of [a, b]) {
      expect(salvageProgress(d.sync.inventoryRecordFor(me)).cells).toBe(16)
      expect(d.inv.counts).toEqual({ 1: 16 })
    }
    // The device's sync record is wiped and the relay is empty; TERRAIN's row stays.
    const row = b.inv
    await shut(a); await shut(b)
    devices.splice(0)
    relay = fakeRelay()
    const again = await boot({ inv: row })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(salvageState(again.inv.salvage).tier.compiler).toBe(1)
    expect(salvageState(again.sync.inventoryRecordFor(me).tools).tier.compiler).toBe(1)
  })

  it('two tabs of one device picking up at once count every cell', async () => {
    const shared = memStorage()
    const one = await boot({ storage: shared })
    const two = await boot({ storage: shared })
    for (let i = 0; i < 6; i++) { salvaged(one, i * 2, 1); salvaged(two, i * 2 + 1, 1); await vi.advanceTimersByTimeAsync(300) }
    await vi.advanceTimersByTimeAsync(30_000)
    expect(salvageProgress(one.sync.inventoryRecordFor(me)).cells).toBe(12)
  })
})

describe('a ship\'s odometer on two devices (lib/ships/odometer.ts, store/shipOdometer.ts)', () => {
  const fly = (d: Device, gibsons: number, quiet = false): Promise<void> => d.sync.applyInventory(me, () => odoDelta('sailfin', gibsons), quiet)
  const odo = (d: Device): number => odoOf(d.sync.inventoryRecordFor(me), 'sailfin')

  it('two devices flying at once, their writes crossing, both end with every gibson either flew, once; a third device reads the same', async () => {
    const a = await boot()
    const b = await boot()
    // A long flight on each, kept quietly every ten seconds, then landed: both write at about the same moment.
    for (let i = 0; i < 3; i++) { await fly(a, 100, true); await fly(b, 160, true) }
    await fly(a, 25)
    await fly(b, 20)
    await vi.advanceTimersByTimeAsync(30_000)
    expect([odo(a), odo(b)]).toEqual([825, 825])
    expect(relayTotals().odo_sailfin).toBe(825)
    // More on A: B follows, and nothing is counted twice however often the record goes round.
    await fly(a, 75)
    await vi.advanceTimersByTimeAsync(30_000)
    expect([odo(a), odo(b)]).toEqual([900, 900])
    await vi.advanceTimersByTimeAsync(120_000)
    expect([odo(a), odo(b), relayTotals().odo_sailfin]).toEqual([900, 900, 900])
    const c = await boot()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(odo(c)).toBe(900)
  })
})
