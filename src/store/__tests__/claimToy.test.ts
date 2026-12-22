/** claimToy.test.ts - a prize waiting on this device is given once, however many tabs show it (lib/claimRow.ts). */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))

const me = 'c'.repeat(64)
const toy = (n: number) => ({ rowKey: `${me}/${n}`, owner: me, prize: { type: 'tool' as const, tool: 'missile' as const, count: 50 }, name: 'Missiles', maker: 'game', lookup: 'l', at: { x: '0', y: '0', z: '0', plane: 0 }, made: 1 })
/** What this device keeps of the inventory, in every tab. */
const kept = new Map<string, string>()
/** The same page loaded again: another tab, on the same device. */
async function tab() {
  vi.resetModules()
  const sync = await import('../inventorySync')
  sync.setInventoryDeps({ storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v) }, removeItem: (k) => { kept.delete(k) } }, self: () => me, blind: () => false })
  const { useBlueprints } = await import('../useBlueprints')
  await useBlueprints.getState().load(me)
  return Object.assign(useBlueprints, { sync })
}
const shown = (t: Awaited<ReturnType<typeof tab>>): string[] => t.getState().toys.map((x) => x.rowKey)
/** Until it holds: each try may load the app again, so it is given time. */
const soon = (f: () => Promise<void>): Promise<void> => vi.waitFor(f, { timeout: 30_000 })
vi.setConfig({ testTimeout: 60_000 })
/** Every connection opened since. */
let opened: IDBDatabase[] = []
beforeEach(() => {
  vi.resetModules()
  kept.clear()
  // A device of its own for each test.
  globalThis.indexedDB = new IDBFactory()
  const realOpen = indexedDB.open.bind(indexedDB)
  opened = []
  vi.spyOn(indexedDB, 'open').mockImplementation((...a: Parameters<IDBFactory['open']>) => { const r = realOpen(...a); r.addEventListener('success', () => { opened.push(r.result) }); return r })
})
afterEach(() => { vi.restoreAllMocks() })

it('two tabs that both show it: one takes it, and once it is given it is gone from both and after a reload', async () => {
  const a = await tab()
  a.getState().addToys([toy(1)])
  await soon(async () => { expect(shown(await tab())).toEqual([toy(1).rowKey]) })
  const b = await tab()
  const took = await Promise.all([a.getState().claimToy(toy(1).rowKey), b.getState().claimToy(toy(1).rowKey)])
  expect(took.filter(Boolean)).toHaveLength(1)
  expect([shown(a), shown(b), shown(await tab())]).toEqual([[], [], []])
  a.getState().toyGiven(toy(1).rowKey)
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_000)
  await soon(async () => { expect(shown(await tab())).toEqual([]) })
})

it('one taken the moment it appears is given, a second tap takes nothing, and one given back waits again', async () => {
  const a = await tab()
  a.getState().addToys([toy(2)])
  expect(await Promise.all([a.getState().claimToy(toy(2).rowKey), a.getState().claimToy(toy(2).rowKey)])).toEqual([true, false])
  a.getState().returnToy(toy(2))
  await soon(async () => { expect(shown(await tab())).toContain(toy(2).rowKey) })
  expect(await a.getState().claimToy(toy(2).rowKey)).toBe(true)
  a.getState().toyGiven(toy(2).rowKey)
})

it('a phone that closed the storage in the background between the smash and TAKE: taken all the same, once, and the next one stored', async () => {
  const a = await tab()
  a.getState().addToys([toy(3)])
  await soon(async () => { expect(shown(await tab())).toContain(toy(3).rowKey) })
  for (const d of opened) d.close()
  expect(await a.getState().claimToy(toy(3).rowKey)).toBe(true)
  expect(shown(await tab())).toEqual([])
  a.getState().toyGiven(toy(3).rowKey)
  for (const d of opened) d.close()
  a.getState().addToys([toy(4)])
  await soon(async () => { expect(shown(await tab())).toEqual([toy(4).rowKey]) })
  expect(await a.getState().claimToy(toy(4).rowKey)).toBe(true)
  a.getState().toyGiven(toy(4).rowKey)
})

it('storage that refuses for good never keeps a prize from its owner', async () => {
  const a = await tab()
  a.getState().addToys([toy(5)])
  await soon(async () => { expect(shown(await tab())).toContain(toy(5).rowKey) })
  for (const d of opened) d.close()
  vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('refused') })
  expect(await a.getState().claimToy(toy(5).rowKey)).toBe(true)
  expect([shown(a), await a.getState().claimToy(toy(5).rowKey)]).toEqual([[], false])
  vi.restoreAllMocks()
  const b = await tab()
  expect(await b.getState().claimToy(toy(5).rowKey)).toBe(true)
  b.getState().toyGiven(toy(5).rowKey)
})

it('a page that died after taking it and before giving it: shown again after a minute, by one tab, and given once', async () => {
  const a = await tab()
  a.getState().addToys([toy(6)])
  expect(await a.getState().claimToy(toy(6).rowKey)).toBe(true)
  // The page is gone here. Another opened at once cannot know that yet.
  expect(shown(await tab())).toEqual([])
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
  const b = await tab(), c = await tab()
  expect([shown(b), shown(c)]).toEqual([[toy(6).rowKey], []])
  expect(await b.getState().claimToy(toy(6).rowKey)).toBe(true)
  b.getState().toyGiven(toy(6).rowKey)
  vi.spyOn(Date, 'now').mockReturnValue(now + 200_000)
  await soon(async () => { expect(shown(await tab())).toEqual([]) })
})

it('a page that died after giving it and before its row went: never given again', async () => {
  const { emptyInventory } = await import('../../lib/terrain/terrainDb')
  const a = await tab(), key = toy(7).rowKey
  a.getState().addToys([toy(7)])
  expect(await a.getState().claimToy(key)).toBe(true)
  a.sync.givingPrize(key, () => { a.sync.noteInventory(me, emptyInventory(), { ...emptyInventory(), missiles: 50 }) })
  await a.sync.prizeKept(me, key)
  expect(a.sync.prizeNoted(me, key)).toBe('stored')
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
  const b = await tab()
  expect([shown(b), b.sync.localFor(me).rec.devices[b.sync.localFor(me).device].a.missile]).toEqual([[], 50])
  // Its row went too: nothing is left to look at again.
  const { openBlueprintDb, readToys } = await import('../../lib/blueprint/blueprintDb')
  await soon(async () => { expect((await readToys(await openBlueprintDb(), me)).filter((t) => t.rowKey === key)).toEqual([]) })
})

it('the page that is slow to store it never offers it again itself, and one it brought back stays its own', async () => {
  const a = await tab(), key = toy(8).rowKey
  a.getState().addToys([toy(8)])
  expect(await a.getState().claimToy(key)).toBe(true)
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
  await a.getState().load(me)
  expect(shown(a)).toEqual([])
  // Another page, once that one is gone.
  const b = await tab()
  expect(shown(b)).toEqual([key])
  vi.spyOn(Date, 'now').mockReturnValue(now + 200_000)
  await b.getState().load(me)
  expect([shown(b), await b.getState().claimToy(key)]).toEqual([[key], true])
  b.getState().toyGiven(key)
})

it('one given while storage refused, its row never marked, is known to be given once storage is back', async () => {
  const { emptyInventory } = await import('../../lib/terrain/terrainDb')
  const a = await tab(), key = toy(9).rowKey
  a.getState().addToys([toy(9)])
  await soon(async () => { expect(shown(await tab())).toContain(key) })
  for (const d of opened) d.close()
  vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('refused') })
  expect(await a.getState().claimToy(key)).toBe(true)
  a.sync.givingPrize(key, () => { a.sync.noteInventory(me, emptyInventory(), { ...emptyInventory(), missiles: 50 }) })
  await a.sync.prizeKept(me, key)
  vi.restoreAllMocks()
  expect(shown(await tab())).toEqual([])
})

/** Give it as takeToy does, and wait until it is stored. */
async function give(t: Awaited<ReturnType<typeof tab>>, n: number): Promise<void> {
  const { emptyInventory } = await import('../../lib/terrain/terrainDb')
  t.sync.givingPrize(toy(n).rowKey, () => { t.sync.noteInventory(me, emptyInventory(), { ...emptyInventory(), missiles: 50 }) })
  await t.sync.prizeKept(me, toy(n).rowKey)
}
const missiles = (t: Awaited<ReturnType<typeof tab>>): number => { const l = t.sync.localFor(me); return l.rec.devices[l.device]?.a.missile ?? 0 }

it('two tabs that both show it, and the first could not mark it: the second finds it given and gives nothing', async () => {
  const a = await tab(), key = toy(10).rowKey
  a.getState().addToys([toy(10)])
  await soon(async () => { expect(shown(await tab())).toContain(key) })
  const b = await tab()
  for (const d of opened) d.close()
  const refuse = vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('refused') })
  expect(await a.getState().claimToy(key)).toBe(true)
  await give(a, 10)
  refuse.mockImplementation((...x: Parameters<IDBFactory['open']>) => IDBFactory.prototype.open.apply(indexedDB, x))
  expect([await b.getState().claimToy(key), shown(b), missiles(b)]).toEqual([false, [], 50])
  // Even one given in both at the same moment is counted once.
  await give(b, 10)
  expect([missiles(b), missiles(await tab())]).toEqual([50, 50])
})

/** A device whose next `n` prize writes hang until `fail()` and then fail: both tries of one store (the kept connection, then a fresh one). */
async function hungWrites(n: number) {
  let left = n
  let fail!: () => void
  const held = new Promise<void>((r) => { fail = r })
  vi.doMock('../../lib/blueprint/blueprintDb', async (orig) => {
    const mod = await orig<typeof import('../../lib/blueprint/blueprintDb')>()
    const writeToys: typeof mod.writeToys = async (d, rows) => { if (left > 0) { left--; await held; throw new Error('storage gave up') } return mod.writeToys(d, rows) }
    return { ...mod, writeToys }
  })
  return { fail, left: () => left }
}
afterEach(() => { vi.doUnmock('../../lib/blueprint/blueprintDb') })

it('a prize is offered once: one whose first write hung, and failed after it was taken and given, is not stored again', async () => {
  const hung = await hungWrites(2)
  const a = await tab()
  // Won: kept at once (the write hangs), shown when the effect ends, taken and given.
  a.getState().keepToys([toy(7)])
  a.getState().addToys([toy(7)])
  expect(await a.getState().claimToy(toy(7).rowKey)).toBe(true)
  a.getState().toyGiven(toy(7).rowKey)
  // Only now does the device give up on that first write.
  hung.fail()
  await vi.waitFor(() => expect(hung.left()).toBe(0))
  await new Promise((r) => setTimeout(r, 300))
  expect(shown(await tab())).toEqual([])
  expect(await (await tab()).getState().claimToy(toy(7).rowKey)).toBe(false)
})

it('one whose first write failed while it still waits is stored by the second, shown or not: never lost for it', async () => {
  const hung = await hungWrites(4)
  const a = await tab()
  a.getState().keepToys([toy(8)])
  a.getState().addToys([toy(8)])
  // Kept for an identity that is no longer the one on screen: not shown here, and still to be on the device.
  a.getState().keepToys([toy(9)])
  a.getState().addToys([toy(9)], false)
  expect(shown(a)).toEqual([toy(8).rowKey])
  hung.fail()
  await soon(async () => { expect(shown(await tab()).sort()).toEqual([toy(8).rowKey, toy(9).rowKey]) })
})

it('one shown, then hidden by a change of identity before its first write failed, still waits for its owner', async () => {
  const hung = await hungWrites(2)
  const a = await tab()
  a.getState().keepToys([toy(10)])
  a.getState().addToys([toy(10)])
  await a.getState().load('d'.repeat(64))
  expect(shown(a)).toEqual([])
  hung.fail()
  await soon(async () => { expect(shown(await tab())).toEqual([toy(10).rowKey]) })
})

it('one taken, given back after its first write failed, waits again and is given once', async () => {
  const hung = await hungWrites(2)
  const a = await tab()
  a.getState().keepToys([toy(11)])
  a.getState().addToys([toy(11)])
  expect(await a.getState().claimToy(toy(11).rowKey)).toBe(true)
  hung.fail()
  await vi.waitFor(() => expect(hung.left()).toBe(0))
  a.getState().returnToy(toy(11))
  await soon(async () => { expect(shown(await tab())).toEqual([toy(11).rowKey]) })
  expect(await a.getState().claimToy(toy(11).rowKey)).toBe(true)
  a.getState().toyGiven(toy(11).rowKey)
  await soon(async () => { expect(shown(await tab())).toEqual([]) })
})
