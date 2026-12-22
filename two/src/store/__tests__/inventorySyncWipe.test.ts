/**
 * inventorySyncWipe.test.ts: the synced inventory (store/inventorySync.ts)
 * through TERRAIN's real field (store/useTerrain.ts makeField), for the two
 * cases the owner hit on 2026-12-02:
 *   - a device whose site data is cleared (IndexedDB and the sync record both
 *     gone), signed in again as the same identity, gets its blocks back from
 *     the relay record, and never sends a record over the relay's before it
 *     has read and merged it, even with blocks mined while the read is out or
 *     while the relay does not answer;
 *   - #1039's reset on an identity switch, with sync: the identity before's
 *     blocks never show for the next one, in the bag or in its record, even
 *     when the identity before's read lands after the switch.
 * One fake relay, generated keys; nothing reaches a network.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  publish: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { matchFilter } from 'nostr-tools/filter'
import { v2 as nip44 } from 'nostr-tools/nip44'
import { hexToBytes, type NostrEvent } from '../../lib/events'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../useTerrain'
import { carriedInto, emptyInventory, openTerrainDb, writeInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { INVENTORY_KIND, decodeRecord, openRecord, recordContent, totalsOf } from '../../lib/inventoryRecord'
import { inventoryRecordFor, inventorySettled, resetInventorySync, setInventoryDeps, syncInventory, type InventoryDeps } from '../inventorySync'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Key { sk: Uint8Array; pk: string; conv: Uint8Array }
function newKey(): Key {
  const sk = generateSecretKey()
  const pk = getPublicKey(sk)
  return { sk, pk, conv: nip44.utils.getConversationKey(sk, pk) }
}

/** A relay keeping the newest replaceable event per author, and every event sent to it. */
function fakeRelay() {
  const events: NostrEvent[] = []
  const sent: NostrEvent[] = []
  return {
    events,
    sent,
    fetch: async (filter: Parameters<InventoryDeps['fetch']>[0]) => ({ events: events.filter((e) => matchFilter(filter, e)), trouble: false }),
    publish: async (ev: NostrEvent) => {
      sent.push(ev)
      const i = events.findIndex((e) => e.pubkey === ev.pubkey && e.kind === ev.kind)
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

let keys: Key[] = []
let relay = fakeRelay()

/** A key's record on the relay as an event, opened: its totals. */
function totalsIn(ev: NostrEvent, k: Key): Record<string, number> {
  const c = recordContent(ev.content)!
  return totalsOf(decodeRecord(openRecord(c.body, hexToBytes(nip44.decrypt(c.wrapped, k.conv)))))
}
function relayTotals(k: Key): Record<string, number> {
  const ev = relay.events.find((e) => e.kind === INVENTORY_KIND && e.pubkey === k.pk)
  return ev ? totalsIn(ev, k) : {}
}

/** This device's sync, for the identity on screen, LIVE. `fetch` replaces the relay read. */
function device(storage = memStorage(), fetch?: InventoryDeps['fetch']) {
  resetInventorySync()
  const key = (): Key => keys.find((k) => k.pk === useCyberspace.getState().identity.pubkey)!
  setInventoryDeps({
    self: () => useCyberspace.getState().identity.pubkey,
    live: () => true,
    tutorial: () => false,
    crypto: () => ({ nip44Encrypt: async (p) => nip44.encrypt(p, key().conv), nip44Decrypt: async (c) => nip44.decrypt(c, key().conv) }),
    fetch: fetch ?? relay.fetch,
    sign: async (t) => finalizeEvent(t, key().sk) as unknown as NostrEvent,
    publish: relay.publish,
    storage,
    prefs: memStorage(),
  })
  return storage
}

function as(k: Key): void {
  useCyberspace.setState({ identity: { pubkey: k.pk, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
}

/** A reload of the page: no field, TERRAIN closed. */
function reload(): void {
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false, inventory: emptyInventory() })
  useCyberspace.setState({ walking: false })
}

/** Clear site data: every IndexedDB database gone (TERRAIN's row with it). The sync record goes with a fresh storage. */
function wipeIndexedDb(): void {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
}

async function keep(owner: string, inv: Inventory): Promise<void> {
  const db = await openTerrainDb()
  await writeInventory(db, owner, inv)
  db.close()
}

/** The field on screen loaded (as the page does on load): the row read, the record met. */
async function loadField(): Promise<void> {
  await syncTerrain()
  await terrainSession?.ready
  await inventorySettled()
  await settle()
}

/** A promise and what resolves it. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open = () => {}
  const wait = new Promise<void>((r) => { open = r })
  return { wait, open }
}

beforeEach(async () => {
  if (T().active) await T().exit()
  await syncTerrain()
  reload()
  wipeIndexedDb()
  keys = [newKey(), newKey()]
  relay = fakeRelay()
  useWalk.setState({ gravity: false })
  as(keys[0])
  device()
  await syncTerrain()
  reload()
})

afterEach(() => {
  resetInventorySync()
  setInventoryDeps(null)
})

/** Identity A's blocks on this device, synced to the relay: 10 of kind 3 and 2 of kind 5. */
async function syncedLaptop(A: Key): Promise<void> {
  as(A)
  await keep(A.pk, carriedInto(carriedInto(emptyInventory(), 3, 10), 5, 2))
  device()
  await loadField()
  expect(T().inventory.counts).toEqual({ 3: 10, 5: 2 })
  await syncInventory()
  expect(relayTotals(A)).toEqual({ 3: 10, 5: 2 })
  reload()
}

describe('site data cleared, the same identity signed in again (owner, 2026-12-02)', () => {
  it('the bag comes back from the relay record, and nothing is sent until it is read; blocks mined meanwhile go on top', async () => {
    const A = keys[0]
    await syncedLaptop(A)
    const before = relay.sent.length
    const recordBefore = relay.events.find((e) => e.pubkey === A.pk)!.id

    // Cleared: IndexedDB and the sync record gone. The relay read is held so the field loads first.
    wipeIndexedDb()
    const g = gate()
    let reads = 0
    device(memStorage(), async (f) => { reads++; await g.wait; return relay.fetch(f) })
    as(A)
    await loadField()
    expect(terrainSession!.kept).toBe('ready')
    // Nothing yet: the bag is empty while the relay is out.
    expect(T().inventory.counts).toEqual({})
    // A block mined before the relay answers, and a write asked for: it waits on the read.
    T().carry(7, 1)
    const writing = syncInventory()
    await settle()
    expect(reads).toBeGreaterThan(0)
    expect(relay.sent.length).toBe(before)
    expect(relay.events.find((e) => e.pubkey === A.pk)!.id).toBe(recordBefore)

    g.open()
    await writing
    await inventorySettled()
    await settle()
    // Back: the laptop's blocks and the one mined since.
    expect(T().inventory.counts).toEqual({ 3: 10, 5: 2, 7: 1 })
    expect(relayTotals(A)).toEqual({ 3: 10, 5: 2, 7: 1 })
    // Every record this device sent carries the laptop's blocks: never an empty one over the relay's.
    const mine = relay.sent.slice(before)
    expect(mine.length).toBeGreaterThan(0)
    for (const ev of mine) expect(totalsIn(ev, A)).toMatchObject({ 3: 10, 5: 2 })

    // And kept on the device as shown, so a reload with no relay still has them.
    const db = await openTerrainDb()
    const { readOwner } = await import('../../lib/terrain/terrainDb')
    const row = await readOwner(db, A.pk)
    db.close()
    expect(row.inventory.counts).toEqual({ 3: 10, 5: 2, 7: 1 })
  })

  it('a cleared device with nothing mined sends nothing at all: the read alone restores it', async () => {
    const A = keys[0]
    await syncedLaptop(A)
    const before = relay.sent.length
    wipeIndexedDb()
    device(memStorage())
    as(A)
    await loadField()
    await syncInventory(false)
    await syncInventory()
    await inventorySettled()
    await settle()
    expect(T().inventory.counts).toEqual({ 3: 10, 5: 2 })
    expect(relay.sent.length).toBe(before)
  })

  it('the relay not answering: blocks mined on the cleared device stay here, nothing is sent; once it answers both are kept', async () => {
    const A = keys[0]
    await syncedLaptop(A)
    const before = relay.sent.length
    wipeIndexedDb()
    let answering = false
    const here = device(memStorage(), async (f) => (answering ? relay.fetch(f) : { events: [], trouble: true }))
    as(A)
    await loadField()
    T().carry(7, 2)
    await syncInventory()
    await syncInventory()
    expect(relay.sent.length).toBe(before)
    expect(T().inventory.counts).toEqual({ 7: 2 })
    expect(relayTotals(A)).toEqual({ 3: 10, 5: 2 })

    answering = true
    device(here)
    await syncInventory()
    await inventorySettled()
    await settle()
    expect(relayTotals(A)).toEqual({ 3: 10, 5: 2, 7: 2 })
    expect(T().inventory.counts).toEqual({ 3: 10, 5: 2, 7: 2 })
  })
})

describe('an identity switch (#1039) with sync', () => {
  it('the identity before\'s blocks never show for the next, in the bag or its record, even when its read lands after the switch', async () => {
    const [A, B] = keys
    await syncedLaptop(A)
    // A on screen again, with a read of A's record held at the relay.
    const g = gate()
    let held = true
    const here = device(memStorage(), async (f) => { if (held) { held = false; await g.wait } return relay.fetch(f) })
    as(A)
    await loadField()
    const lateRead = syncInventory(false)
    await settle()

    // Switch to B (nothing on this device, nothing on the relay), then A's read lands.
    as(B)
    await loadField()
    expect(terrainSession!.owner).toBe(B.pk)
    expect(T().inventory.counts).toEqual({})
    g.open()
    await lateRead
    await inventorySettled()
    await settle()
    expect(T().inventory.counts).toEqual({})
    expect(totalsOf(inventoryRecordFor(B.pk))).toEqual({})

    // B mines and syncs: B's record holds B's block alone; A's is as it was.
    T().carry(4, 1)
    await syncInventory()
    await inventorySettled()
    expect(relayTotals(B)).toEqual({ 4: 1 })
    expect(relayTotals(A)).toEqual({ 3: 10, 5: 2 })
    expect(T().inventory.counts).toEqual({ 4: 1 })

    // Back to A: A's own, none of B's.
    device(here)
    as(A)
    await loadField()
    await syncInventory(false)
    await inventorySettled()
    await settle()
    expect(terrainSession!.owner).toBe(A.pk)
    expect(T().inventory.counts).toEqual({ 3: 10, 5: 2 })
  })
})
