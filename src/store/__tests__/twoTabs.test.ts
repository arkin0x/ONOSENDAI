/**
 * twoTabs.test.ts: one device with the app open in two tabs, in the same chunk (lib/terrain/chunkStore.ts). Each tab is
 * the app loaded for itself; they share one storage, one localStorage and one relay. What either builds
 * stays, whichever writes first, with the note between the tabs or without it, and with storage slow.
 */

import 'fake-indexeddb/auto'
import { IDBFactory, IDBObjectStore as Store, IDBTransaction as Step } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateSecretKey, nip19 } from 'nostr-tools'

interface Disk { ls: Map<string, string>; idb: IDBFactory }
const h = vi.hoisted(() => {
  const state = { ls: new Map<string, string>() }
  const page = globalThis as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  page.window ??= globalThis
  const heard = new Map<string, Array<() => void>>()
  page.addEventListener = (name: string, fn: () => void) => { heard.set(name, [...(heard.get(name) ?? []), fn]) }
  page.removeEventListener ??= () => {}
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return state.ls.size },
    key: (i: number) => [...state.ls.keys()][i] ?? null,
    getItem: (k: string) => state.ls.get(k) ?? null,
    setItem: (k: string, v: string) => { state.ls.set(k, String(v)) },
    removeItem: (k: string) => { state.ls.delete(k) },
    clear: () => { state.ls.clear() },
  }
  type Ev = { id: string; pubkey: string; kind: number; created_at: number; tags: string[][]; content: string; sig: string }
  type F = { ids?: string[]; kinds?: number[]; authors?: string[]; [tag: `#${string}`]: string[] | undefined }
  const events: Ev[] = []
  /** Everything ever sent, replaced or not. */
  const sent: Ev[] = []
  const address = (e: Ev): string => (e.kind >= 30000 && e.kind < 40000 ? `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')?.[1] ?? ''}` : e.kind >= 10000 && e.kind < 20000 ? `${e.kind}:${e.pubkey}` : e.id)
  const fits = (f: F, e: Ev): boolean => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey))
    && Object.entries(f).every(([k, v]) => !k.startsWith('#') || !v || e.tags.some((t) => t[0] === k.slice(1) && (v as string[]).includes(t[1])))
  return {
    state, events, sent,
    /** The relay asked for a blueprint: does not answer at all (`waiting` such questions), or is not there. */
    relay: { hangs: false, away: false, waiting: 0 },
    fire: (name: string): void => { for (const fn of heard.get(name) ?? []) fn() },
    ask: (f: F): Ev[] => events.filter((e) => fits(f, e)),
    take: (e: Ev): void => {
      sent.push(e)
      const i = events.findIndex((x) => address(x) === address(e))
      if (i >= 0) { if (events[i].created_at > e.created_at) return; events.splice(i, 1) }
      events.push(e)
    },
  }
})

// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
vi.mock('../../lib/hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../lib/hammer/hammerRules')>()), takeRule: () => 'take' }))
vi.mock('../../lib/relay', async (orig) => {
  const real = await orig<typeof import('../../lib/relay')>()
  const url = real.CYBERSPACE_RELAY
  const lookup = (f: { kinds?: number[] }): boolean => f.kinds?.includes(33343) === true
  return {
    ...real, ...(await import('../../test/offlineRelay')).offlineRelay,
    relaySet: () => [url], readRelaySet: () => [url],
    publish: async (e: never) => { h.take(e); return { ok: true } },
    publishMany: async (_: string[], e: never) => { h.take(e); return { ok: true, accepted: [url] } },
    query: async (f: never) => (!lookup(f) ? h.ask(f) : h.relay.hangs ? new Promise(() => { h.relay.waiting++ }) : h.relay.away ? [] : h.ask(f)), queryAny: async (_: string[], f: never) => h.ask(f),
    queryChecked: async (f: never) => (lookup(f) && h.relay.away ? { events: [], trouble: 'unreachable', whole: false } : { events: h.ask(f), trouble: null, whole: true }),
    queryEach: async (f: never) => [{ url, outcome: 'answered', events: h.ask(f) }],
  }
})

const PLACE = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const newDisk = (sk = generateSecretKey()): Disk => ({ ls: new Map([['onosendai:nsec', nip19.nsecEncode(sk)]]), idb: new IDBFactory() })
const Channel = globalThis.BroadcastChannel
type Cell = [number, number, number]
const open: Array<() => Promise<void>> = []

/** One more tab on this disk, standing in TERRAIN, the ones before it still open. `stored` false: the browser gives it no storage for blocks. */
async function tab(disk: Disk, stored = true) {
  vi.resetModules()
  h.state.ls = disk.ls
  const none = (t: IDBFactory, k: string | symbol): unknown => (k === 'open' ? (name: string, v?: number) => { if (/terrain/i.test(name)) throw new DOMException('no', 'SecurityError'); return t.open(name, v) } : typeof Reflect.get(t, k) === 'function' ? (Reflect.get(t, k) as () => void).bind(t) : Reflect.get(t, k))
  // Every database this page opens, so a write after it closed is seen (closedWrote).
  const dbs: IDBDatabase[] = []
  const factory = stored ? disk.idb : new Proxy(disk.idb, { get: none })
  const seen = (t: IDBFactory, k: string | symbol): unknown => (k === 'open' ? (name: string, v?: number) => { const r = t.open(name, v); r.addEventListener('success', () => { dbs.push(r.result) }); return r } : typeof Reflect.get(t, k) === 'function' ? (Reflect.get(t, k) as () => void).bind(t) : Reflect.get(t, k))
  ;(globalThis as { indexedDB: unknown }).indexedDB = new Proxy(factory, { get: seen })
  const { useCyberspace, chainReadyToDraw, chainStand } = await import('../useCyberspace'), terrain = await import('../useTerrain'), sync = await import('../inventorySync')
  const { startInventorySync } = await import('../inventorySyncLive'), { chunkKey, chunkOf } = await import('../../lib/terrain/coords')
  ;(await import('../useWalk')).useWalk.setState({ gravity: false })
  // Loaded with the scene, before any field, as in the app: it reads what floats as each field is ready.
  await import('../useQuarry')
  await chainReadyToDraw()
  await vi.waitFor(() => expect(chainStand()).not.toBe('reading'), { timeout: 20_000 })
  useCyberspace.setState({ position: { ...PLACE }, cursor: { ...PLACE }, anchor: { ...PLACE }, plane: 0, headPlane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: true })
  startInventorySync()
  const T = terrain.useTerrain.getState
  // Blocks go to the relay and come from it (store/terrainShare.ts); no worker and no network here.
  const share = await import('../terrainShare'), { verifyEvent } = await import('nostr-tools'), { generate } = await import('../../lib/terrain/generate'), { builderKeyValid } = await import('../../lib/terrain/blockLayer'), { spawnTemplate } = await import('../../lib/events')
  share.sceneDraws(true)
  share.setShareDeps({
    live: () => true, publish: async (e) => { h.take(e as never); return { ok: true } }, query: async (f) => h.ask(f as never) as never,
    keyStatus: async (author, keys) => new Map(keys.map((k) => [k, builderKeyValid(k, h.events.filter((e) => e.pubkey === author && e.kind === 3333) as never) ? 'valid' : 'void'] as const)),
    ground: async (b, r) => generate(b, null, r).blocks, muted: () => new Set(), follows: async () => [], othersNear: () => false, verify: (e) => verifyEvent(e as never), now: () => Date.now(),
  })
  await T().enter()
  // This device's own builder key is named by the next move signed on it.
  const me = useCyberspace.getState().identity.pubkey
  h.take(await useCyberspace.getState().signEvent(spawnTemplate(me, Math.floor(Date.now() / 1000))) as never)
  await share.confirmTags()
  await vi.waitFor(() => expect(terrain.terrainSession?.kept).toBe(stored ? 'ready' : 'memory'), { timeout: 20_000 })
  const key = chunkKey(chunkOf(PLACE.x, PLACE.y, PLACE.z, 0)), s = terrain.terrainSession!
  if (!s.world.slotByKey(key)?.surveyed) await T().survey(key)
  await sync.syncInventory()
  await sync.inventorySettled()
  const close = async (): Promise<void> => {
    await share.flush('test')
    await T().exit()
    // With no storage they wait for it, as long as the page is open.
    if (stored) await vi.waitFor(() => expect(terrain.terrainSession?.pending.size ?? 0).toBe(0), { timeout: 20_000 })
    await sync.syncInventory().catch(() => {})
    await sync.inventorySettled()
    await new Promise((r) => setTimeout(r, 60))
    sync.resetInventorySync()
    // Gone, as a closed page is: what it still had in mind (a pickup to try again) finds no field of its own, and does
    // nothing. Without storage its changes are this page's alone, and go with it.
    terrain.setTerrainSession(null)
    for (const db of dbs) { const real = db.transaction.bind(db); db.transaction = ((n: string[], m?: IDBTransactionMode) => { if (m === 'readwrite') closedWrote.n++; return real(n, m) }) as never }
  }
  open.push(close)
  const w = s.world, quarry = await import('../useQuarry'), smash = await import('../../lib/blueprint/smashRun'), { makeDrop } = await import('../../lib/terrain/quarry')
  return {
    T, w, quarry, smash, makeDrop, session: s, key, terrain, sync, close,
    held: (id: number): number => T().inventory.counts[id] ?? 0,
    at: (c: Cell): number => w.blockCs(...c),
    send: () => share.flush('test'),
    settle: () => vi.waitFor(() => expect([...(terrain.terrainSession?.pending.values() ?? [])].flat().some((p) => p.state)).toBe(false), { timeout: 20_000 }),
    mine: (c: Cell): boolean => T().mine({ cell: c, normal: [0, 1, 0], distance: 1 }),
    place: (c: Cell, id: number): boolean => {
      if (!T().inventory.hotbar.includes(id)) T().assignSlot(id, 8)
      T().selectSlot(T().inventory.hotbar.indexOf(id))
      return T().place(null, { cell: c, eye: null })
    },
  }
}
type Tab = Awaited<ReturnType<typeof tab>>

/** Writes by pages already closed, since the test began: a closed page writes nothing. */
const closedWrote = { n: 0 }

/** Both tabs closed, and the app opened again on the same disk. */
async function reload(disk: Disk): Promise<Tab> {
  for (const close of open.splice(0)) await close()
  return tab(disk)
}

/** Storage that answers nothing until let go: what is asked meanwhile waits in line, as behind another tab's long write. */
async function slowStorage(disk: Disk): Promise<() => Promise<void>> {
  const db = await new Promise<IDBDatabase>((ok, no) => { const q = disk.idb.open('onosendai:terrain'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error) })
  const tx = db.transaction(['ops', 'layers', 'meta'], 'readwrite')
  const done = new Promise<void>((r) => { tx.oncomplete = () => { db.close(); r() } })
  let held = true
  const spin = (): void => { const q = tx.objectStore('meta').get('none'); q.onsuccess = () => { if (held) spin() } }
  spin()
  return async () => { held = false; await done }
}

/** Four open cells in the chunk stood in, and one of ground. */
const A: Cell = [18, 20, 18], B: Cell = [19, 20, 18], C: Cell = [20, 20, 18], D: Cell = [21, 20, 18]
const emptied = async (t: Tab): Promise<void> => { for (const c of [A, B, C, D]) if (t.at(c)) t.mine(c); await t.settle() }

/** Every timer started here. A page that is closed takes its timers with it; the pages of a test end with the test, or they would work on beside every later one. */
const timers = new Set<ReturnType<typeof setTimeout>>()
for (const name of ['setTimeout', 'setInterval'] as const) {
  const start = globalThis[name] as unknown as (...a: unknown[]) => ReturnType<typeof setTimeout>
  globalThis[name] = ((...a: unknown[]) => { const t = start(...a); timers.add(t); return t }) as never
}
const endPages = (): void => { for (const t of timers) clearTimeout(t); timers.clear() }

beforeEach(() => { h.events.length = 0; h.sent.length = 0; closedWrote.n = 0 })
afterEach(async () => { vi.restoreAllMocks(); for (const close of open.splice(0)) await close(); endPages(); globalThis.BroadcastChannel = Channel })

describe.each([['one kind', 42], ['another kind', 197], ['a third kind', 64]])('%s of block', (_, id) => {
  describe.each([['the note comes', true], ['no note comes', false]])('%s', (__, notes) => {
    /** Two tabs, the first with `n` of it in the bag, and both on the same chunk. */
    async function two(n: number, before?: (t: Tab) => void): Promise<{ disk: Disk; one: Tab; two: Tab }> {
      if (!notes) (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel = undefined
      const disk = newDisk()
      const first = await tab(disk)
      await emptied(first)
      first.T().carry(id, n)
      before?.(first)
      await first.settle()
      const one = await reload(disk)
      return { disk, one, two: await tab(disk) }
    }
    /** After a reload: what stands in these cells, and how many are in the bag. */
    const after = async (disk: Disk, cells: Cell[]): Promise<[number[], number]> => {
      const t = await reload(disk)
      return [cells.map((c) => t.at(c)), t.held(id)]
    }

    it('blocks from both tabs stay, in either order', async () => {
      const { disk, one, two: other } = await two(3)
      expect(one.place(A, id)).toBe(true)
      await one.settle()
      expect(other.place(B, id)).toBe(true)
      await other.settle()
      expect(one.place(C, id)).toBe(true)
      expect(await after(disk, [A, B, C])).toEqual([[id, id, id], 0])
    }, 120_000)

    it('blocks from both tabs stay, in the same moment', async () => {
      const { disk, one, two: other } = await two(2)
      const go = await slowStorage(disk)
      expect(one.place(A, id)).toBe(true)
      expect(other.place(B, id)).toBe(true)
      await go()
      expect(await after(disk, [A, B])).toEqual([[id, id], 0])
    }, 120_000)

    it('both tabs mine one block', async () => {
      const { disk, one, two: other } = await two(1, (t) => { t.place(A, id) })
      const go = await slowStorage(disk)
      expect([one.mine(A), other.mine(A)]).toEqual([true, true])
      await go(); await one.settle(); await other.settle()
      expect(await after(disk, [A])).toEqual([[0], 1])
    }, 120_000)

    it('both tabs mine one block and build with it', async () => {
      const { disk, one, two: other } = await two(1, (t) => { t.place(A, id) })
      const go = await slowStorage(disk)
      expect([one.mine(A), other.mine(A), one.place(B, id), other.place(C, id)]).toEqual([true, true, true, true])
      await go(); await one.settle(); await other.settle()
      const [stand, bag] = await after(disk, [A, B, C])
      expect(stand.filter((v) => v === id).length + bag).toBe(1)
      expect(stand[0]).toBe(0)
    }, 120_000)

    it('both tabs build in one cell', async () => {
      const { disk, one, two: other } = await two(2)
      const go = await slowStorage(disk)
      expect([one.place(A, id), other.place(A, id)]).toEqual([true, true])
      await go(); await one.settle(); await other.settle()
      expect(await after(disk, [A])).toEqual([[id], 1])
    }, 120_000)

    it('a blast in one, mining in the other', async () => {
      const { disk, one, two: other } = await two(2, (t) => { t.place(A, id); t.place(B, id) })
      const go = await slowStorage(disk)
      expect(one.mine(A)).toBe(true)
      const taken = other.T().blast([A, B])
      expect(taken.map((t) => t.carry)).toEqual([id, id])
      const first = other.terrain.alreadyTaken(taken)
      await go()
      expect([...(await first)!]).toEqual([0])
      expect(await after(disk, [A, B])).toEqual([[0, 0], 1])
    }, 120_000)

    it.each([['still floating', false], ['picked up already', true]])('the drops of that blast, %s', async (_what, picked) => {
      const { disk, one, two: other } = await two(2, (t) => { t.place(A, id); t.place(B, id) })
      const go = await slowStorage(disk)
      expect(one.mine(A)).toBe(true)
      const taken = other.T().blast([A, B]), o = other.w.origin
      const drops = taken.map((t) => other.makeDrop(o.x + BigInt(t.at[0]), o.y + BigInt(t.at[1]), o.z + BigInt(t.at[2]), 0, t.carry, Date.now()))
      const Q = other.quarry.useQuarry
      if (picked) other.T().carry(id, 2)
      else Q.setState({ owner: other.session.owner, drops })
      other.quarry.takeBackTaken(other.session, taken, drops, [0, 1])
      await go()
      await other.terrain.alreadyTaken(taken)
      await one.settle(); await other.settle()
      if (!picked) expect(Q.getState().drops).toEqual([drops[1]])
      Q.setState({ drops: [] })
      expect(await after(disk, [A, B])).toEqual([[0, 0], picked ? 2 : 1])
    }, 120_000)

    it('both tabs strike one group', async () => {
      const { disk, one, two: other } = await two(2, (t) => { t.place(A, id); t.place(B, id) })
      const go = await slowStorage(disk)
      const cells: Cell[] = [A, B], again: Cell[] = [A, B]
      expect([one.T().clear(cells), other.T().clear(again)]).toEqual([null, null])
      const said = [one.terrain.alreadyTaken(cells)!, other.terrain.alreadyTaken(again)!]
      await go()
      expect((await Promise.all(said)).map((no) => no.size)).toEqual([0, 2])
      expect(await after(disk, [A, B])).toEqual([[0, 0], 0])
    }, 120_000)

    it('a group in one, mining in the other', async () => {
      const { disk, one, two: other } = await two(2, (t) => { t.place(A, id); t.place(B, id) })
      const go = await slowStorage(disk)
      expect(one.mine(A)).toBe(true)
      const cells: Cell[] = [A, B]
      expect(other.T().clear(cells)).toBe(null)
      const said = other.terrain.alreadyTaken(cells)!
      await go()
      expect((await said).size).toBe(2)
      expect(await after(disk, [A, B])).toEqual([[0, id], 1])
    }, 120_000)
  })
})

/**
 * The page opened again: none of `solid` stands, and `all` blocks are kept, each once: in the bag, or floating where a
 * pickup was not done before the page closed. Those picked up there, and the page opened once more: all in the bag. No
 * page closed meanwhile wrote anything.
 */
async function keptOnce(disk: Disk, solid: readonly Cell[], all: number): Promise<void> {
  const { dropBlocks } = await import('../../lib/terrain/quarry')
  const count = (t: Tab): number => Object.values(t.T().inventory.counts).reduce((a, b) => a + b, 0)
  const floats = (t: Tab): number => t.quarry.useQuarry.getState().drops.reduce((n, d) => n + dropBlocks(d), 0)
  const again = await reload(disk)
  expect(solid.filter((c) => again.at(c))).toEqual([])
  await vi.waitFor(() => expect(count(again) + floats(again)).toBe(all), { timeout: 20_000 })
  const Q = again.quarry.useQuarry
  if (floats(again)) Q.getState().collectDrops([...Q.getState().drops])
  await vi.waitFor(() => expect([floats(again), Q.getState().landing.length, count(again)]).toEqual([0, 0, all]), { timeout: 20_000 })
  const last = await reload(disk)
  await new Promise((r) => setTimeout(r, 1000))
  expect([count(last), floats(last)]).toEqual([all, 0])
  expect(closedWrote.n).toBe(0)
}

// Not to be relied on for the order of things once a save is done: the fake database tells every listener of its end first
// and then whoever waits for the promise, a browser the promise's followers between two listeners (chunkStore.ts PutRows).
// Two tabs in a real browser show that.
it.each([['still floating', false, false], ['picked up at once', true, false], ['still floating, stored only later', false, true], ['picked up at once, stored only later', true, true]])('a Quarry Charge+ in one tab over blocks the other mines, its drops %s: each block is carried once', async (_what, picked, later) => {
  const disk = newDisk()
  await tab(disk)
  const one = await reload(disk), other = await tab(disk)
  const { blastCells, dropBlocks } = await import('../../lib/terrain/quarry')
  const centre: Cell = [14, 6, 14], box = { side: 15 } as const, Q = other.quarry.useQuarry
  const cells = blastCells(centre, box), solid = cells.filter((c) => other.at(c)), mined = solid.slice(0, 5)
  const count = (t: Tab): number => Object.values(t.T().inventory.counts).reduce((a, b) => a + b, 0)
  const floats = (): number => Q.getState().drops.reduce((n, d) => n + dropBlocks(d), 0)
  const had = count(other), go = await slowStorage(disk)
  for (const c of mined) expect(one.mine(c)).toBe(true)
  // This tab's storage takes no change of a block at first: refused only when it does.
  const db = other.session.db!, real = db.transaction.bind(db)
  if (later) db.transaction = ((n: string[], m?: IDBTransactionMode) => { if (m === 'readwrite' && n.includes('ops')) throw new DOMException('full', 'QuotaExceededError'); return real(n, m) }) as never
  other.quarry.blastAt(other.session, centre, box, PLACE)
  expect(floats()).toBe(solid.length)
  // Several blocks to a drop, so some hold a block of the other tab's beside this one's.
  expect(Q.getState().drops.length).toBeLessThan(solid.length / 2)
  if (picked) Q.getState().collectDrops([...Q.getState().drops])
  await go()
  await one.settle()
  if (later) { await new Promise((r) => setTimeout(r, 400)); db.transaction = real as never }
  await other.settle()
  if (!picked) await vi.waitFor(() => expect(floats()).toBe(solid.length - 5), { timeout: 20_000 })
  Q.getState().collectDrops([...Q.getState().drops])
  await new Promise((r) => setTimeout(r, 1500))
  expect(floats()).toBe(0)
  await keptOnce(disk, solid, had + solid.length)
}, 120_000)

it.each([['beside it', 'beside'], ['once it left TERRAIN', 'left'], ['the tab that mined closed', 'theirs'], ['once it was closed', 'closed']] as const)('a Quarry Charge+ over blocks another tab mines, picked up at once and stored only later, another page opened before the pickup is done, %s: each block is kept once', async (_what, how) => {
  const disk = newDisk()
  await tab(disk)
  const one = await reload(disk), other = await tab(disk)
  const { blastCells, dropBlocks } = await import('../../lib/terrain/quarry')
  const centre: Cell = [14, 6, 14], box = { side: 15 } as const, Q = other.quarry.useQuarry
  const cells = blastCells(centre, box), solid = cells.filter((c) => other.at(c)), mined = solid.slice(0, 5)
  const count = (t: Tab): number => Object.values(t.T().inventory.counts).reduce((a, b) => a + b, 0)
  const floats = (t: Tab): number => t.quarry.useQuarry.getState().drops.reduce((n, d) => n + dropBlocks(d), 0)
  // A pickup that finds its rows not stored yet tries again only after a long while: long enough for another page to open first.
  const start = globalThis.setTimeout
  globalThis.setTimeout = ((f: () => void, ms?: number, ...a: unknown[]) => start(f, ms === 2000 ? 10_000 : ms, ...a)) as never
  try {
    const had = count(other), go = await slowStorage(disk)
    for (const c of mined) expect(one.mine(c)).toBe(true)
    const db = other.session.db!, real = db.transaction.bind(db)
    db.transaction = ((n: string[], m?: IDBTransactionMode) => { if (m === 'readwrite' && n.includes('ops')) throw new DOMException('full', 'QuotaExceededError'); return real(n, m) }) as never
    other.quarry.blastAt(other.session, centre, box, PLACE)
    expect(floats(other)).toBe(solid.length)
    Q.getState().collectDrops([...Q.getState().drops])
    await go()
    await one.settle()
    await new Promise((r) => setTimeout(r, 400))
    db.transaction = real as never
    await other.settle()
    const closes = (t: Tab): Promise<void> => { open.splice(open.indexOf(t.close), 1); return t.close() }
    if (how === 'left') await other.T().exit()
    if (how === 'theirs') await closes(one)
    if (how === 'closed') { await closes(other); await closes(one) }
    // Opened now: what is not in the bag yet floats there, once.
    const third = await tab(disk)
    await vi.waitFor(() => expect(count(third) + floats(third)).toBe(had + solid.length), { timeout: 20_000 })
    // The pickup is done in its own page, if that is still open.
    if (how !== 'closed') {
      await vi.waitFor(() => expect([Q.getState().landing.length, floats(other), other.session.open?.size ?? 0]).toEqual([0, 0, 0]), { timeout: 30_000 })
      await new Promise((r) => setTimeout(r, 1500))
    }
    await keptOnce(disk, solid, had + solid.length)
  } finally { globalThis.setTimeout = start }
}, 180_000)

it('the other tab shows what this one built, and what it took', async () => {
  const disk = newDisk()
  const one = await tab(disk)
  await emptied(one)
  one.T().carry(197, 1)
  const other = await tab(disk)
  one.place(A, 197)
  await vi.waitFor(() => expect(other.at(A)).toBe(197), { timeout: 20_000 })
  expect(other.mine(A)).toBe(true)
  await vi.waitFor(() => expect(one.at(A)).toBe(0), { timeout: 20_000 })
}, 120_000)

it('what goes to the relay last holds what both tabs built', async () => {
  const disk = newDisk()
  const one = await tab(disk)
  await emptied(one)
  one.T().carry(197, 1); one.T().carry(42, 1)
  await one.send()
  const other = await tab(disk)
  one.place(A, 197); other.place(B, 42)
  await Promise.all([one.send(), other.send()])
  for (const close of open.splice(0)) await close()
  // A device of the same player that has nothing but the relay.
  const fresh = await tab({ ls: new Map([...disk.ls].filter(([k]) => k === 'onosendai:nsec')), idb: new IDBFactory() })
  await vi.waitFor(() => expect([fresh.at(A), fresh.at(B)]).toEqual([197, 42]), { timeout: 40_000 })
}, 180_000)

it('more changes than one log holds, from both tabs in turn', async () => {
  const disk = newDisk()
  const one = await tab(disk)
  await emptied(one)
  one.T().carry(1, 1)
  const other = await tab(disk)
  one.T().carry(197, 1)
  one.place(A, 197)
  for (let i = 0; i < 230; i++) {
    const t = i % 40 < 20 ? one : other
    if (i % 20 === 0) { await one.settle(); await other.settle() }
    if (t.at(D)) t.mine(D); else t.place(D, 1)
  }
  await one.settle(); await other.settle()
  const t = await reload(disk)
  expect(t.at(A)).toBe(197)
  expect(t.held(197)).toBe(0)
}, 180_000)

/** Open room for a build of its own, touching no ground. */
const O: Cell = [16, 18, 20]
function roomFor(t: Tab): void {
  const room: Cell[] = []
  for (let x = -2; x <= 4; x++) for (let y = -2; y <= 4; y++) for (let z = -2; z <= 4; z++) room.push([O[0] + x, O[1] + y, O[2] + z])
  expect(t.T().clear(room)).toBeNull()
}

/** Each page hears `ms` late that its own blocks are stored, as on a busy device. They are stored at once. */
function hearLate(ms: number): void {
  const tell = Step.prototype.dispatchEvent
  vi.spyOn(Step.prototype, 'dispatchEvent').mockImplementation(function (this: IDBTransaction, e: Event) {
    if (e.type !== 'complete' || this.mode !== 'readwrite' || !this.objectStoreNames.contains('ops')) return tell.call(this, e)
    setTimeout(() => tell.call(this, e), ms)
    return true
  })
}

it.each([['at once', 0], ['each hears late that its blocks are stored', 900]] as const)('both tabs strike one build: %s', async (_, late) => {
  const disk = newDisk(), one = await tab(disk)
  const { QUARRY_CHARGE_RECIPE: R } = await import('../../lib/blueprint/recipes'), { cellIndex } = await import('../../lib/blueprint/format')
  const cells: Cell[] = []
  roomFor(one)
  for (let x = 0; x < R.size[0]; x++) for (let y = 0; y < R.size[1]; y++) for (let z = 0; z < R.size[2]; z++) {
    const id = R.cells[cellIndex(R.size, x, y, z)], c: Cell = [O[0] + x, O[1] + y, O[2] + z]
    if (!id) continue
    one.T().carry(id, 1)
    expect(one.place(c, id), `${one.T().message}`).toBe(true)
    cells.push(c)
  }
  await one.settle()
  const other = await tab(disk)
  for (const c of cells) expect(other.at(c)).toBe(one.at(c))
  const { openBlueprintDb, readToys } = await import('../../lib/blueprint/blueprintDb')
  const kept = async (): Promise<number> => { const d = await openBlueprintDb(); try { return (await readToys(d, one.session.owner)).length } finally { d.close() } }
  const go = await slowStorage(disk)
  const struck = [one.smash.strike(cells[0], false), other.smash.strike(cells[0], false)]
  await go()
  if (late) hearLate(late)
  // The prize is stored once its page has heard that its blocks are: however long that takes.
  await vi.waitFor(async () => expect(await kept()).toBe(1), { timeout: 20_000 })
  await Promise.all(struck)
  // One is told.
  expect([one, other].map((t) => t.T().message === t.smash.OTHER_TAB_LINE).sort(), JSON.stringify([one, other].map((t) => t.T().message))).toEqual([false, true])
  await new Promise((r) => setTimeout(r, 200))
  expect(await kept()).toBe(1)
  const t = await reload(disk)
  expect(cells.map((c) => t.at(c))).toEqual(cells.map(() => 0))
}, 120_000)

describe('a page gone in the middle of a smash that wins a prize', () => {
  type Boot = Awaited<ReturnType<typeof tab>>
  /** The app opened again: what waits to be taken, what floats, what stands, and it all still so after one more start. */
  async function prizes(t: Boot): Promise<number> {
    const { useBlueprints } = await import('../useBlueprints')
    await useBlueprints.getState().load(t.session.owner)
    t.smash.startSmashes()
    const { readSmashes } = await import('../../lib/terrain/terrainDb')
    await vi.waitFor(async () => expect(await readSmashes(t.session.db!, t.session.owner)).toEqual([]), { timeout: 20_000 })
    await new Promise((r) => setTimeout(r, 100))
    return useBlueprints.getState().toys.length
  }
  const O2: Cell = [O[0] + 1, O[1] + 1, O[2] + 1]
  async function built(t: Boot, recipe: 'quarry' | 'flare'): Promise<Cell[]> {
    const { QUARRY_CHARGE_RECIPE } = await import('../../lib/blueprint/recipes'), { cellIndex } = await import('../../lib/blueprint/format'), { flareRecipeOf } = await import('../../lib/flare/flareRecipe')
    const R = recipe === 'quarry' ? QUARRY_CHARGE_RECIPE : flareRecipeOf(1)!, cells: Cell[] = []
    roomFor(t)
    for (let x = 0; x < R.size[0]; x++) for (let y = 0; y < R.size[1]; y++) for (let z = 0; z < R.size[2]; z++) {
      const id = R.cells[cellIndex(R.size, x, y, z)], c: Cell = [O2[0] - 1 + x, O2[1] - 1 + y, O2[2] - 1 + z]
      if (!id) continue
      t.T().carry(id, 1)
      expect(t.place(c, id), `${t.T().message}`).toBe(true)
      cells.push(c)
    }
    await t.settle()
    return cells
  }
  const put = Store.prototype.put, del = Store.prototype.delete
  /** Storage gone for one kind of write, as for a page that does not get that far. */
  const never = (what: 'put' | 'delete', which: (store: string, key: string) => boolean): void => {
    vi.spyOn(Store.prototype, what).mockImplementation(function (this: IDBObjectStore, ...a: unknown[]) {
      const key = what === 'delete' ? String(a[0]) : String((a[0] as { key?: string; rowKey?: string }).key ?? (a[0] as { rowKey?: string }).rowKey)
      if (which(this.name, key)) throw new DOMException('gone', 'UnknownError')
      return ((what === 'put' ? put : del) as (...x: unknown[]) => unknown).apply(this, a)
    } as never)
  }
  const points = [
    ['before its blocks go', () => never('put', (s) => s === 'ops'), true],
    ['before the prize is stored', () => never('put', (s) => s === 'toys'), false],
    ['before the note is cleared', () => never('delete', (_, k) => k.includes('|smash|')), false],
    ['after all of it', () => {}, false],
  ] as const
  for (const recipe of ['quarry', 'flare'] as const) it.each(points)(`${recipe}: %s`, async (_, at, stands) => {
    const disk = newDisk(), t = await tab(disk)
    t.T().gainCompiler()
    for (const tier of [1, 2, 3] as const) { t.T().gainSalvage(tier, `s${tier}`); t.T().fitSalvage('compiler') }
    const cells = await built(t, recipe), ids = cells.map((c) => t.at(c))
    at()
    await t.smash.strike(cells[0], false)
    await new Promise((r) => setTimeout(r, 300))
    open.splice(0)
    ;(t.session as { db: unknown }).db = null
    vi.restoreAllMocks()
    const again = await tab(disk)
    expect(cells.map((c) => again.at(c))).toEqual(stands ? ids : ids.map(() => 0))
    expect(await prizes(again)).toBe(stands ? 0 : 1)
    if (stands) return
    // None of its blocks wait to come back beside it.
    const { openTerrainDb } = await import('../../lib/terrain/terrainDb'), db = await openTerrainDb()
    const kept = await new Promise<IDBValidKey[]>((r) => { const q = db.transaction('meta').objectStore('meta').getAllKeys(); q.onsuccess = () => r(q.result) })
    db.close()
    expect(kept.filter((k) => /\|(returns|drops?)\|/.test(String(k)))).toEqual([])
    // Taken, it is given once, however often the app opens after it.
    const { useBlueprints } = await import('../useBlueprints')
    expect(await again.smash.takeToy(useBlueprints.getState().toys[0].rowKey)).toBe(true)
    await new Promise((r) => setTimeout(r, 1500))
    expect(await prizes(await reload(disk))).toBe(0)
  }, 120_000)

  /** A build whose blueprint only the relay has, struck by a page gone before the relay answered. */
  async function relayOnly(): Promise<{ disk: Disk; owner: string; cells: Cell[] }> {
    const disk = newDisk(), t = await tab(disk)
    const { makeBlueprint } = await import('../../lib/blueprint/make'), { cellIndex } = await import('../../lib/blueprint/format'), { finalizeEvent } = await import('nostr-tools')
    const size: [number, number, number] = [3, 1, 2], ids = new Uint16Array(6), shape: Array<[Cell, number]> = [[[0, 0, 0], 1], [[1, 0, 0], 2], [[2, 0, 0], 1], [[2, 0, 1], 1]]
    for (const [c, id] of shape) ids[cellIndex(size, ...c)] = id
    const made = await makeBlueprint({ arrangement: { size, cells: ids }, shown: () => true, title: 'Rail', prize: { type: 'sno', payload: { v: 2, name: 'Rail piece' } }, reveal: 'hidden', lock: 'standard' } as never, async (x) => finalizeEvent(x as never, generateSecretKey()) as never)
    if ('refused' in made) throw new Error(made.refused)
    h.take(made.record as never)
    roomFor(t)
    const cells = shape.map(([c, id]): Cell => { const at: Cell = [O2[0] + c[0], O2[1] + c[1], O2[2] + c[2]]; t.T().carry(id, 1); expect(t.place(at, id), `${t.T().message}`).toBe(true); return at })
    await t.settle()
    h.relay.hangs = true
    h.relay.waiting = 0
    void t.smash.strike(cells[0], false)
    // Its question is out, and never answered.
    await vi.waitFor(() => expect(h.relay.waiting).toBeGreaterThan(0), { timeout: 20_000 })
    await vi.waitFor(async () => expect(await notes(t.session.owner)).toBe(1), { timeout: 10_000 })
    open.splice(0)
    ;(t.session as { db: unknown }).db = null
    h.relay.hangs = false
    return { disk, owner: t.session.owner, cells }
  }
  const notes = async (owner: string): Promise<number> => { const { openTerrainDb, readSmashes } = await import('../../lib/terrain/terrainDb'), db = await openTerrainDb(); try { return (await readSmashes(db, owner)).length } finally { db.close() } }
  async function opened(disk: Disk, live = true): Promise<[number, number]> {
    const t = await tab(disk), { useBlueprints } = await import('../useBlueprints'), { useCyberspace } = await import('../useCyberspace')
    useCyberspace.setState({ live })
    await useBlueprints.getState().load(t.session.owner)
    t.smash.startSmashes()
    await new Promise((r) => setTimeout(r, 4000))
    return [await notes(t.session.owner), useBlueprints.getState().toys.length]
  }
  afterEach(() => { h.relay.hangs = h.relay.away = false })
  it.each(['away', 'not asked'] as const)('its blueprint only on the relay, which is %s when the app opens: the prize waits for it', async (how) => {
    const { disk } = await relayOnly()
    h.relay.away = how === 'away'
    expect(await opened(disk, how !== 'not asked')).toEqual([1, 0])
    h.relay.away = false
    expect(await opened(disk)).toEqual([0, 1])
    expect(await opened(disk)).toEqual([0, 1])
  }, 120_000)
  it('its blueprint only on the relay, which never has it: over after a week', async () => {
    const { disk, owner } = await relayOnly()
    h.relay.away = true
    expect(await opened(disk)).toEqual([1, 0])
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 8 * 86_400_000)
    expect(await opened(disk)).toEqual([0, 0])
    expect(await notes(owner)).toBe(0)
  }, 120_000)
  it('another identity on screen while it is worked out: it waits for its own', async () => {
    const { disk, owner } = await relayOnly()
    const t = await tab(disk), { useBlueprints } = await import('../useBlueprints')
    await useBlueprints.getState().load(owner)
    h.relay.away = true
    t.smash.startSmashes()
    useBlueprints.setState({ loadedFor: 'cd'.repeat(32) })
    h.relay.away = false
    await new Promise((r) => setTimeout(r, 4000))
    expect(await notes(owner)).toBe(1)
    expect(await opened(disk)).toEqual([0, 1])
  }, 120_000)

  it('two tabs open together after it', async () => {
    const disk = newDisk(), t = await tab(disk), cells = await built(t, 'quarry')
    never('put', (s) => s === 'toys')
    await t.smash.strike(cells[0], false)
    open.splice(0)
    ;(t.session as { db: unknown }).db = null
    vi.restoreAllMocks()
    const one = await tab(disk), b1 = (await import('../useBlueprints')).useBlueprints
    const two = await tab(disk), b2 = (await import('../useBlueprints')).useBlueprints
    await Promise.all([b1.getState().load(one.session.owner), b2.getState().load(two.session.owner)])
    one.smash.startSmashes(); two.smash.startSmashes()
    await vi.waitFor(() => expect(b1.getState().toys.length + b2.getState().toys.length).toBeGreaterThan(0), { timeout: 20_000 })
    await new Promise((r) => setTimeout(r, 500))
    const keys = new Set([...b1.getState().toys, ...b2.getState().toys].map((x) => x.rowKey))
    expect(keys.size).toBe(1)
    const [key] = keys
    const took = await Promise.all([one.smash.takeToy(key), two.smash.takeToy(key)])
    expect(took.filter(Boolean).length).toBeLessThanOrEqual(1)
    await new Promise((r) => setTimeout(r, 1500))
    const bags = [one, two].map((x) => x.T().inventory.charges ?? 0)
    expect(Math.max(...bags)).toBeLessThanOrEqual(7)
    const last = await reload(disk)
    expect([await prizes(last), last.T().inventory.charges]).toEqual([0, 7])
  }, 120_000)
})

it('both tabs strike one build that makes nothing', async () => {
  const disk = newDisk(), one = await tab(disk)
  roomFor(one)
  one.T().carry(64, 2)
  for (const c of [O, [O[0] + 1, O[1], O[2]]] as Cell[]) expect(one.place(c, 64), `${one.T().message}`).toBe(true)
  await one.settle()
  const other = await tab(disk)
  const go = await slowStorage(disk)
  const struck = [one.smash.strike(O, false), other.smash.strike(O, false)]
  await go()
  await Promise.all(struck)
  expect([one, other].map((t) => t.T().message === t.smash.OTHER_TAB_LINE).sort(), JSON.stringify([one, other].map((t) => t.T().message))).toEqual([false, true])
}, 120_000)

describe('what the other tab did to the bag, shown here', () => {
  // A kind only the other tab changed is shown as stored once this tab's own next change is stored, not only after a reload.
  it.each([['spent', false], ['took in', true]])('the other tab %s a kind this one never touches', async (_, gain) => {
    const disk = newDisk(), first = await tab(disk)
    await emptied(first)
    first.T().carry(42, 3)
    first.T().carry(197, 3)
    if (gain) expect(first.place(A, 197)).toBe(true)
    await first.settle()
    const one = await reload(disk), other = await tab(disk), had = one.held(197)
    expect(gain ? other.mine(A) : other.place(A, 197)).toBe(true)
    await other.settle()
    await other.sync.inventorySettled()
    expect(one.place(B, 42)).toBe(true)
    await one.settle()
    await one.sync.inventorySettled()
    await new Promise((r) => setTimeout(r, 50))
    const want = had + (gain ? 1 : -1)
    expect([one.held(197), one.held(42)]).toEqual([want, 2])
    const last = await reload(disk)
    expect([last.held(197), last.held(42)]).toEqual([want, 2])
  }, 120_000)
})

describe('one tab, whatever its storage does', () => {
  /** Writes that fail as on a full disk: the next `n` of these stores. Returns what ends it. */
  function full(stores: readonly string[], n = Infinity): () => void {
    let left = n
    const put = Store.prototype.put
    const spy = vi.spyOn(Store.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...a: Parameters<IDBObjectStore['put']>) {
      if (stores.includes(this.name) && left-- > 0) throw new DOMException('full', 'QuotaExceededError')
      return put.apply(this as never, a as never)
    } as never)
    return () => spy.mockRestore()
  }
  afterEach(() => { vi.restoreAllMocks() })
  /** Placed, mined back, placed again, mined by a charge and smashed: all of it on what is on screen. */
  function plays(t: Tab): Array<readonly number[]> {
    const cells: Cell[] = [A, B]
    expect(t.place(A, 64)).toBe(true)
    expect([t.at(A), t.held(64)]).toEqual([64, 2])
    expect(t.mine(A)).toBe(true)
    expect([t.at(A), t.held(64)]).toEqual([0, 3])
    expect([t.place(A, 64), t.place(B, 64), t.place(C, 64)]).toEqual([true, true, true])
    expect(t.T().blast([C]).map((x) => x.carry)).toEqual([64])
    expect(t.T().clear(cells)).toBe(null)
    expect([t.at(A), t.at(B), t.at(C), t.held(64)]).toEqual([0, 0, 0, 0])
    return cells
  }

  it('it takes nothing', async () => {
    const disk = newDisk(), t = await tab(disk)
    await emptied(t)
    t.T().carry(64, 3); await t.settle()
    const end = full(['ops', 'layers', 'meta', 'surveyed'])
    const cells = plays(t)
    expect((await t.terrain.alreadyTaken(cells))!.size).toBe(0)
    expect([t.at(A), t.at(B), t.at(C), t.held(64)]).toEqual([0, 0, 0, 0])
    t.T().carry(64, 2)
    expect(t.place(D, 64)).toBe(true)
    end()
    expect(t.place(A, 64)).toBe(true)
    await t.settle()
    const again = await reload(disk)
    expect([[A, B, C, D].map((c) => again.at(c)), again.held(64)]).toEqual([[64, 0, 0, 64], 0])
  }, 120_000)

  it.each([1, 2, 3, 4, 5])('write %i of them fails, the others do not', async (n) => {
    const disk = newDisk(), t = await tab(disk)
    await emptied(t)
    t.T().carry(64, 3); await t.settle()
    let i = 0
    const put = Store.prototype.put
    vi.spyOn(Store.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...a: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'ops' && ++i === n) throw new DOMException('full', 'QuotaExceededError')
      return put.apply(this as never, a as never)
    } as never)
    const cells = plays(t)
    expect((await t.terrain.alreadyTaken(cells))!.size).toBe(0)
    await t.settle()
    expect([t.at(A), t.at(B), t.at(C), t.held(64)]).toEqual([0, 0, 0, 0])
    const again = await reload(disk)
    expect([[A, B, C].map((c) => again.at(c)), again.held(64)]).toEqual([[0, 0, 0], 0])
  }, 120_000)

  /** The page gone with nothing closed, and the app opened again. */
  const gone = (disk: Disk): Promise<Tab> => { open.splice(0); return tab(disk) }
  it.each([['once', 1, 0], ['once, and more follows', 1, 2], ['for a while', 40, 0], ['for a while, and more follows', 40, 2]] as const)('it fails %s, then the page is gone', async (_, n, more) => {
    const disk = newDisk(), t = await tab(disk)
    await emptied(t)
    t.T().carry(64, 3); await t.settle()
    const end = full(['ops'], n)
    expect(t.place(A, 64)).toBe(true)
    await new Promise((r) => setTimeout(r, 100))
    for (const c of [B, C].slice(0, more)) expect(t.place(c, 64)).toBe(true)
    setTimeout(end, 1200)
    await t.settle()
    await new Promise((r) => setTimeout(r, 1500))
    const again = await gone(disk)
    expect([[A, B, C].map((c) => again.at(c)), again.held(64)]).toEqual([[64, more ? 64 : 0, more ? 64 : 0], 2 - more])
  }, 120_000)

  it('it fails for long, works again, and the page goes', async () => {
    const disk = newDisk(), t = await tab(disk)
    await emptied(t)
    t.T().carry(64, 3); await t.settle()
    const end = full(['ops'])
    expect(t.place(A, 64)).toBe(true)
    await new Promise((r) => setTimeout(r, 4500))
    end()
    h.fire('pagehide')
    await new Promise((r) => setTimeout(r, 200))
    const again = await gone(disk)
    expect([again.at(A), again.held(64)]).toEqual([64, 2])
  }, 120_000)

  it('it fails once, and a group is struck right after', async () => {
    const disk = newDisk(), t = await tab(disk)
    await emptied(t)
    t.T().carry(64, 3); expect([t.place(A, 64), t.place(B, 64)]).toEqual([true, true]); await t.settle()
    full(['ops'], 1)
    expect(t.place(D, 64)).toBe(true)
    await new Promise((r) => setTimeout(r, 60))
    const cells: Cell[] = [A, B]
    expect(t.T().clear(cells)).toBe(null)
    expect((await t.terrain.alreadyTaken(cells))!.size).toBe(0)
    // Known to be this tab's by then: it is stored.
    const again = await gone(disk)
    expect([A, B, D].map((c) => again.at(c))).toEqual([0, 0, 64])
  }, 120_000)

  it('it is slow', async () => {
    const disk = newDisk(), t = await tab(disk)
    await emptied(t)
    t.T().carry(64, 3); await t.settle()
    const go = await slowStorage(disk)
    const cells = plays(t)
    await new Promise((r) => setTimeout(r, 300))
    expect([t.at(A), t.at(B), t.at(C), t.held(64)]).toEqual([0, 0, 0, 0])
    await go()
    expect((await t.terrain.alreadyTaken(cells))!.size).toBe(0)
    await t.settle()
    const again = await reload(disk)
    expect([[A, B, C].map((c) => again.at(c)), again.held(64)]).toEqual([[0, 0, 0], 0])
  }, 120_000)

  it('there is none', async () => {
    const t = await tab(newDisk(), false)
    for (const c of [A, B, C, D]) if (t.at(c)) t.mine(c)
    t.T().carry(64, 3 - t.held(64))
    expect((await t.terrain.alreadyTaken(plays(t))!).size).toBe(0)
    expect([t.at(A), t.at(B), t.at(C), t.held(64)]).toEqual([0, 0, 0, 0])
  }, 120_000)
})
