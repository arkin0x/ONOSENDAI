/**
 * shipFuelRecord.test.ts - a Glowcore for a tank of fuel, as the synced inventory
 * keeps it (store/inventorySync.ts applyInventory and decideInventory,
 * lib/ships/fuel.ts): both or neither, whatever stops the page and wherever,
 * and once, whoever else is pressing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { matchFilter, type Filter } from 'nostr-tools/filter'
import { v2 as nip44 } from 'nostr-tools/nip44'
import type { NostrEvent } from '../../lib/events'
import { GLOWCORE, TANK, burnDelta, fuelLeft, refuelDelta } from '../../lib/ships/fuel'
import { builtName } from '../../lib/ships/count'
import { carriedInto, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'

type Sync = typeof import('../inventorySync')
type Store = ReturnType<typeof memStorage>
const sk = generateSecretKey()
const me = getPublicKey(sk)
const conv = nip44.utils.getConversationKey(sk, me)
const KIND = 'ember'

function memStorage() {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
}
let events: NostrEvent[] = []

interface Tab { sync: Sync; inv: Inventory; store: Store }
const tabs: Tab[] = []
type Update = (key: string, fn: (stored: string | null) => string | null) => Promise<string | null>

/** A tab of the device `store`, just loaded, its TERRAIN row `row`. */
async function tab(store: Store = memStorage(), row: Inventory = emptyInventory(), update?: (inner: Update) => Update): Promise<Tab> {
  vi.resetModules()
  const sync: Sync = await import('../inventorySync')
  const plain: Update = async (key, fn) => { await Promise.resolve(); const next = fn(store.getItem(key)); if (next === null) store.removeItem(key); else store.setItem(key, next); return next }
  sync.setInventoryDeps({
    self: () => me, live: () => true, tutorial: () => false, blind: () => false,
    crypto: () => ({ nip44Encrypt: async (p) => nip44.encrypt(p, conv), nip44Decrypt: async (c) => nip44.decrypt(c, conv) }),
    fetch: async (f: Filter) => ({ events: events.filter((e) => matchFilter(f, e)), trouble: false }),
    sign: async (t) => finalizeEvent(t, sk) as unknown as NostrEvent,
    publish: async (ev) => { events = [ev]; return { ok: true as const } },
    storage: store, prefs: memStorage(), lock: (_n, fn) => fn(), cheap: () => true, watch: () => () => {},
    update: update ? update(plain) : plain,
  })
  const t: Tab = { sync, inv: row, store }
  sync.onInventoryMerged((owner) => { if (owner === me) t.inv = sync.syncedInventory(owner, t.inv) })
  t.inv = sync.loadedInventory(me, row) ?? row
  await sync.inventorySettled()
  tabs.push(t)
  return t
}
const mine = (t: Tab, id: number, n = 1): void => { t.inv = t.sync.noteInventory(me, t.inv, carriedInto(t.inv, id, n)) }
const burn = (t: Tab, units: number, quiet = false): Promise<void> => t.sync.applyInventory(me, (r) => burnDelta(r, KIND, units), quiet)
const refuel = (t: Tab) => t.sync.decideInventory(me, (r) => refuelDelta(r, KIND))
const fuel = (t: Tab): number => fuelLeft(t.sync.inventoryRecordFor(me), KIND)
const cores = (t: Tab): number => t.inv.counts[GLOWCORE] ?? 0
const now = (t: Tab): [number, number] => [fuel(t), cores(t)]

beforeEach(() => { events = [] })
afterEach(async () => { for (const t of tabs.splice(0)) { await t.sync.inventorySettled().catch(() => undefined); t.sync.resetInventorySync() } })

describe('a refuel', () => {
  it('spends one Glowcore for one tank more, in the bag and in the store, and a reload changes neither', async () => {
    const t = await tab()
    mine(t, GLOWCORE, 2)
    await burn(t, 600_000)
    expect(now(t)).toEqual([400_000, 2])
    expect(await refuel(t)).not.toBeNull()
    expect(now(t)).toEqual([1_400_000, 1])
    // The page reloaded, TERRAIN's row as it was kept.
    expect(now(await tab(t.store, t.inv))).toEqual([1_400_000, 1])
    expect(now(await tab(t.store, t.inv))).toEqual([1_400_000, 1])
  })

  it('is one store of one record: there is no moment with one half of it kept', async () => {
    const t = await tab()
    mine(t, GLOWCORE, 1)
    await burn(t, 900_000)
    await t.sync.inventorySettled()
    const kept: string[] = []
    const set = t.store.setItem
    t.store.setItem = (k, v) => { kept.push(v); set(k, v) }
    await refuel(t)
    const parsed = kept.map((v) => JSON.parse(v) as { rec: Parameters<typeof fuelLeft>[0] })
    for (const p of parsed) {
      const own = Object.values(p.rec.devices)[0]
      expect([fuelLeft(p.rec, KIND), own.s[GLOWCORE] ?? 0]).toEqual((own.s[GLOWCORE] ?? 0) === 1 ? [1_100_000, 1] : [100_000, 0])
    }
    expect(parsed.length).toBeGreaterThan(0)
  })

  it('stopped before its store lands, neither happened', async () => {
    let dead = false
    const t = await tab(memStorage(), emptyInventory(), (inner) => (k, fn) => (dead ? new Promise(() => {}) : inner(k, fn)))
    mine(t, GLOWCORE, 1)
    await burn(t, 900_000)
    const row = t.inv
    dead = true
    void refuel(t)
    await Promise.resolve()
    // Nothing shown early either.
    expect(now(t)).toEqual([100_000, 1])
    tabs.pop()
    expect(now(await tab(t.store, row))).toEqual([100_000, 1])
  })

  it('stopped after its store and before TERRAIN\'s row, both happened', async () => {
    const t = await tab()
    mine(t, GLOWCORE, 1)
    await burn(t, 900_000)
    const before = t.inv
    await refuel(t)
    expect(now(await tab(t.store, before))).toEqual([1_100_000, 0])
  })

  it('kept in TERRAIN\'s row and lost from the store, both happened', async () => {
    const t = await tab()
    mine(t, GLOWCORE, 1)
    await burn(t, 900_000)
    const old = t.store.getItem(`onosendai:inventory:${me}`)!
    await refuel(t)
    // The row is newer than the record.
    const store = memStorage()
    store.setItem(`onosendai:inventory:${me}`, old)
    expect(now(await tab(store, t.inv))).toEqual([1_100_000, 0])
    // And with the record gone altogether, the row's own entry says both.
    expect(fuel(await tab(memStorage(), t.inv))).toBe(1_100_000)
  })

  it('a store that fails spends nothing and fills nothing, and the next press works', async () => {
    let fail = false
    const t = await tab(memStorage(), emptyInventory(), (inner) => (k, fn) => (fail ? Promise.reject(new Error('full')) : inner(k, fn)))
    mine(t, GLOWCORE, 1)
    await burn(t, 900_000)
    fail = true
    expect(await refuel(t)).toBeNull()
    expect(now(t)).toEqual([100_000, 1])
    fail = false
    expect(await refuel(t)).not.toBeNull()
    expect(now(t)).toEqual([1_100_000, 0])
  })

  it('with no Glowcore, or no room, does nothing', async () => {
    const t = await tab()
    await burn(t, 900_000)
    expect(await refuel(t)).toBeNull()
    expect(now(t)).toEqual([100_000, 0])
    const u = await tab()
    mine(u, GLOWCORE, 2)
    expect(await refuel(u)).not.toBeNull()
    expect(now(u)).toEqual([2 * TANK, 1])
    expect(await refuel(u)).toBeNull()
    await burn(u, TANK - 1)
    expect(await refuel(u)).toBeNull()
    expect(now(u)).toEqual([TANK + 1, 1])
  })

  it('a Glowcore just mined and not stored yet can be used', async () => {
    const t = await tab()
    await burn(t, 900_000)
    mine(t, GLOWCORE, 1)
    expect(await refuel(t)).not.toBeNull()
    expect(now(t)).toEqual([1_100_000, 0])
  })
})

describe('two tabs of one device', () => {
  it('pressed in both at once, one goes in: the other finds no room', async () => {
    const a = await tab()
    mine(a, GLOWCORE, 3)
    await burn(a, 900_000)
    const b = await tab(a.store, a.inv)
    const did = await Promise.all([refuel(a), refuel(b)])
    expect(did.filter(Boolean)).toHaveLength(1)
    await b.sync.applyInventory(me, () => null)
    await a.sync.applyInventory(me, () => null)
    expect(now(a)).toEqual([1_100_000, 2])
    expect(now(b)).toEqual([1_100_000, 2])
  })

  it('pressed in both at once when dry, two Glowcores are two tanks, and never one for two or two for one', async () => {
    const a = await tab()
    mine(a, GLOWCORE, 3)
    await burn(a, TANK)
    const b = await tab(a.store, a.inv)
    const did = await Promise.all([refuel(a), refuel(b), refuel(a), refuel(b)])
    expect(did.filter(Boolean)).toHaveLength(2)
    await b.sync.applyInventory(me, () => null)
    await a.sync.applyInventory(me, () => null)
    expect([now(a), now(b)]).toEqual([[2 * TANK, 1], [2 * TANK, 1]])
  })

  it('the last Glowcore placed as a block in one is not fuel in the other', async () => {
    const a = await tab()
    mine(a, GLOWCORE, 1)
    await burn(a, 900_000)
    const b = await tab(a.store, a.inv)
    a.inv = a.sync.noteInventory(me, a.inv, { ...a.inv, counts: {} })
    await a.sync.inventorySettled()
    expect(cores(b)).toBe(1)
    expect(await refuel(b)).toBeNull()
    expect(fuel(b)).toBe(100_000)
  })

  it('what each flew is burned once', async () => {
    const a = await tab()
    const b = await tab(a.store, a.inv)
    await Promise.all([burn(a, 100_000), burn(b, 50_000), burn(a, 25_000, true)])
    await b.sync.applyInventory(me, () => null)
    expect([fuel(a), fuel(b)]).toEqual([825_000, 825_000])
    // Dry in one is dry in both, and no lower.
    await Promise.all([burn(a, 800_000), burn(b, 800_000)])
    await a.sync.applyInventory(me, () => null)
    expect([fuel(a), fuel(b)]).toEqual([0, 0])
  })
})

describe('another device', () => {
  it('has the same fuel past one tank too, and signing in never adds any', async () => {
    const a = await tab()
    mine(a, GLOWCORE, 1)
    await a.sync.applyInventory(me, () => ({ add: {}, spend: {}, compiler: false, tools: [builtName(KIND, 'one')] }))
    await burn(a, 700_000)
    await a.sync.syncInventory()
    const b = await tab()
    await b.sync.syncInventory()
    expect(now(b)).toEqual([300_000, 1])
    await refuel(b)
    await b.sync.syncInventory()
    const c = await tab()
    await c.sync.syncInventory()
    expect(now(c)).toEqual([1_300_000, 0])
  })
})

describe('what is owed to the relay', () => {
  it('a flight\'s saves owe nothing until it stops, and then all of it goes', async () => {
    const t = await tab()
    await t.sync.syncInventory()
    const clean = t.sync.isDirty(me)
    await burn(t, 1000, true)
    expect(t.sync.isDirty(me)).toBe(clean)
    await t.sync.applyInventory(me, () => null)
    expect(t.sync.isDirty(me)).toBe(true)
  })
})
