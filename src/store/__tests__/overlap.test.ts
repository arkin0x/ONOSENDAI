/**
 * otherDevice.test.ts: blocks placed on one device of yours and mined on another come back to your bag, once, and are
 * gone from both (store/terrainShare.ts shownFromYourOtherDevice, letGo). Each device is the app loaded afresh with a
 * storage of its own, one fake relay between them.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateSecretKey, nip19 } from 'nostr-tools'

interface Disk { ls: Map<string, string>; idb: IDBFactory }
const h = vi.hoisted(() => {
  type Ev = { id: string; pubkey: string; kind: number; created_at: number; tags: string[][]; content: string; sig: string }
  /** `only`: the block layers this device hears of, all when null. `ahead`: its clock, seconds. `silent`: the relay does not answer. `unchecked`: it does, but not on whose key signed what. */
  const state = { ls: new Map<string, string>(), only: null as Ev[] | null, ahead: 0, silent: false, unchecked: false, opens: true }
  const page = globalThis as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  page.window ??= globalThis
  page.addEventListener ??= () => {}
  page.removeEventListener ??= () => {}
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return state.ls.size },
    key: (i: number) => [...state.ls.keys()][i] ?? null,
    getItem: (k: string) => state.ls.get(k) ?? null,
    setItem: (k: string, v: string) => { state.ls.set(k, String(v)) },
    removeItem: (k: string) => { state.ls.delete(k) },
    clear: () => { state.ls.clear() },
  }
  type F = { ids?: string[]; kinds?: number[]; authors?: string[]; [tag: `#${string}`]: string[] | undefined }
  const events: Ev[] = []
  const address = (e: Ev): string => (e.kind >= 30000 && e.kind < 40000 ? `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')?.[1] ?? ''}` : e.kind >= 10000 && e.kind < 20000 ? `${e.kind}:${e.pubkey}` : e.id)
  const fits = (f: F, e: Ev): boolean => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey))
    && Object.entries(f).every(([k, v]) => !k.startsWith('#') || !v || e.tags.some((t) => t[0] === k.slice(1) && (v as string[]).includes(t[1])))
  return {
    state, events,
    ask: (f: F): Ev[] => events.filter((e) => fits(f, e)),
    layers: (f: F): Ev[] => (state.only ?? events).filter((e) => fits(f, e)),
    take: (e: Ev): void => {
      const i = events.findIndex((x) => address(x) === address(e))
      if (i >= 0) { if (events[i].created_at > e.created_at) return; events.splice(i, 1) }
      events.push(e)
    },
  }
})

vi.mock('../../lib/relay', async (orig) => {
  const real = await orig<typeof import('../../lib/relay')>()
  const url = real.CYBERSPACE_RELAY
  return {
    ...real, ...(await import('../../test/offlineRelay')).offlineRelay,
    relaySet: () => [url], readRelaySet: () => [url],
    publish: async (e: never) => { h.take(e); return { ok: true } },
    publishMany: async (_: string[], e: never) => { h.take(e); return { ok: true, accepted: [url] } },
    query: async (f: never) => h.ask(f), queryAny: async (_: string[], f: never) => h.ask(f),
    queryChecked: async (f: never) => ({ events: h.ask(f), trouble: null, whole: true }),
    queryEach: async (f: never) => [{ url, outcome: 'answered', events: h.ask(f) }],
  }
})
vi.mock('../../lib/materials/released', async (orig) => ({ ...(await orig<object>()), MATERIALS_RELEASED: true, materialsOn: () => true, materialsSwitched: () => false }))

// Storage that opens is waited for however busy this machine is: a slow one has tests of its own.
vi.mock('../../lib/terrain/terrainDb', async (orig) => {
  const real = await orig<typeof import('../../lib/terrain/terrainDb')>()
  return { ...real, openTerrainDb: (ms?: number) => real.openTerrainDb(h.state.opens ? 60_000 : ms) }
})

const PLACE = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const newDisk = (sk = generateSecretKey()): Disk => ({ ls: new Map([['onosendai:nsec', nip19.nsecEncode(sk)]]), idb: new IDBFactory() })
let shut: (() => Promise<void>) | null = null

/** What a page's storage refuses: nothing, any change of a block, or every write. */
type Full = false | 'changes' | 'all'
/** A disk as one page has it: its database can refuse this page's writes, and no other page's. `last`: the next change of a block stored is the last thing it stores, as when it is closed just then. */
function pageOf(idb: IDBFactory): { idb: IDBFactory; full: Full; last: boolean } {
  const page = { idb, full: false as Full, last: false }, open = new Set<IDBTransaction>()
  const quota = (): never => { throw new DOMException('storage is full', 'QuotaExceededError') }
  const opened = (db: IDBDatabase): void => {
    const real = db.transaction.bind(db)
    db.transaction = ((names: string[], mode?: IDBTransactionMode) => {
      if (page.full === 'all' && mode === 'readwrite') quota()
      const tx = real(names, mode), store = tx.objectStore.bind(tx)
      if (mode === 'readwrite') { open.add(tx); for (const over of ['complete', 'abort']) tx.addEventListener(over, () => { open.delete(tx) }) }
      tx.objectStore = (name: string) => {
        const st = store(name)
        const hold = (globalThis as { closeAt?: string }).closeAt
        const end = (): void => { (globalThis as { closeAt?: string }).closeAt = ''; tx.addEventListener('complete', () => { page.full = 'all'; for (const t of open) { try { t.abort() } catch { /* over already */ } } }) }
        if (hold === 'drop' && name === 'meta' && mode === 'readwrite') { const del = st.delete.bind(st); st.delete = (k) => { if (String(k).includes('|drop|')) end(); return del(k) } }
        if (hold === 'charge' && name === 'meta' && mode === 'readwrite') { const put = st.put.bind(st); st.put = (v: { key?: string }) => { if (/charge/.test(String(v.key))) end(); return put(v) } }
        if (name === 'ops' && page.full) st.put = quota
        else if (name === 'ops' && page.last) tx.addEventListener('complete', () => { page.full = 'all'; for (const t of open) { try { t.abort() } catch { /* over already */ } } })
        return st
      }
      return tx
    }) as typeof db.transaction
  }
  page.idb = new Proxy(idb, { get: (t, k) => {
    if (k !== 'open') { const v: unknown = Reflect.get(t, k); return typeof v === 'function' ? (v as () => void).bind(t) : v }
    return (name: string, v?: number) => { const q = t.open(name, v); if (/terrain/i.test(name)) q.addEventListener('success', () => opened(q.result)); return q }
  } })
  return page
}

/** The app loaded on a disk, standing in TERRAIN, its clock `ahead` seconds on; `only`: the block layers it hears of; `silent`: the relay does not answer it; `stored` false: its storage does not open. */
async function boot(disk: Disk, ahead = 0, only: typeof h.events | null = null, silent = false, east = 0n, stored = true) {
  await shut?.()
  shut = null
  vi.resetModules()
  h.state.ls = disk.ls
  h.state.only = only
  h.state.silent = silent
  h.state.ahead = ahead
  h.state.opens = stored
  // Not `stored`: the terrain database never answers when it is opened, so this visit keeps nothing.
  const never = (t: IDBFactory, k: string | symbol): unknown => (k === 'open' ? (name: string, v?: number) => (/terrain/i.test(name) ? {} : t.open(name, v)) : typeof Reflect.get(t, k) === 'function' ? (Reflect.get(t, k) as () => void).bind(t) : Reflect.get(t, k))
  const page = pageOf(disk.idb)
  ;(globalThis as { indexedDB: unknown }).indexedDB = stored ? page.idb : new Proxy(disk.idb, { get: never })
  const { useCyberspace, chainReadyToDraw, chainStand } = await import('../useCyberspace'), terrain = await import('../useTerrain'), sync = await import('../inventorySync')
  const { startInventorySync } = await import('../inventorySyncLive'), { chunkKey, chunkOf } = await import('../../lib/terrain/coords')
  ;(await import('../useWalk')).useWalk.setState({ gravity: false })
  // Before anything can read: a first read through the real relay code would hear an empty answer, which is an answer.
  const share = await import('../terrainShare'), { verifyEvent } = await import('nostr-tools'), { generate } = await import('../../lib/terrain/generate'), { builderKeyValid } = await import('../../lib/terrain/blockLayer'), { spawnTemplate } = await import('../../lib/events')
  share.sceneDraws(true)
  share.setShareDeps({
    live: () => true, publish: async (e) => { h.take(e as never); return { ok: true } }, query: async (f) => { if (h.state.silent) throw new Error('no answer'); return h.layers(f as never) as never },
    keyStatus: async (author, keys) => new Map(keys.map((k) => [k, h.state.unchecked ? 'unknown' : builderKeyValid(k, h.events.filter((e) => e.pubkey === author && e.kind === 3333) as never) ? 'valid' : 'void'] as const)),
    ground: async (b, r) => generate(b, null, r).blocks, muted: () => new Set(), follows: async () => [], othersNear: () => false, verify: (e) => verifyEvent(e as never), now: () => Date.now() + 1000 * h.state.ahead,
  })
  await chainReadyToDraw()
  await vi.waitFor(() => expect(chainStand()).not.toBe('reading'), { timeout: 20_000 })
  const here = { ...PLACE, x: PLACE.x + east }
  useCyberspace.setState({ position: { ...here }, cursor: { ...here }, anchor: { ...here }, plane: 0, headPlane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: true })
  startInventorySync()
  const T = terrain.useTerrain.getState
  await T().enter()
  const me = useCyberspace.getState().identity.pubkey
  h.take(await useCyberspace.getState().signEvent(spawnTemplate(me, Math.floor(Date.now() / 1000))) as never)
  await share.confirmTags()
  await vi.waitFor(() => expect(terrain.terrainSession?.kept).toBe(stored ? 'ready' : 'memory'), { timeout: 20_000 })
  const key = chunkKey(chunkOf(here.x, here.y, here.z, 0)), s = terrain.terrainSession!
  if (!stored) for (let i = 0; i < 4; i++) { await share.readNear(true); await new Promise((r) => setTimeout(r, 200)) }
  else if (!s.world.slotByKey(key)?.surveyed) await T().survey(key)
  // The ground is there to be built in, however busy this machine is.
  await vi.waitFor(() => expect(s.world.slotByKey(key)?.blocks).toBeTruthy(), { timeout: 20_000 })
  await sync.syncInventory()
  await sync.inventorySettled()
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 150))
  const send = async (): Promise<void> => { await settle(); await share.flush('test'); await settle() }
  shut = async () => {
    await send()
    await T().exit()
    await sync.syncInventory().catch(() => {})
    await sync.inventorySettled()
    await settle()
    sync.resetInventorySync()
    // Closed for good: it reads and settles nothing any more.
    terrain.setTerrainSession(null)
  }
  const hear = async (): Promise<void> => { h.state.silent = false; for (let i = 0; i < 3; i++) { await share.readNear(true); await settle() } }
  const unstored = (): number => [...s.pending.values()].flat().filter((p) => p.state).length
  const quarry = await import('../useQuarry'), { makeDrop } = await import('../../lib/terrain/quarry')
  return { T, page, unstored, quarry, makeDrop, session: s, w: s.world, hear, me, send, settle, share, key, held: (id: number): number => T().inventory.counts[id] ?? 0 }
}
type App = Awaited<ReturnType<typeof boot>>
type Cell = [number, number, number]

const place = (app: App, cell: Cell, id: number): void => {
  if (!app.T().inventory.hotbar.includes(id)) app.T().assignSlot(id, 8)
  app.T().selectSlot(app.T().inventory.hotbar.indexOf(id))
  expect(app.T().place(null, { cell, eye: null }), `${id} at ${cell}: ${app.T().message}`).toBe(true)
}
/** Mine a cell as the player does: false when nothing stands there. */
const mine = (app: App, cell: Cell): boolean => app.T().mine({ cell, normal: [0, 1, 0], distance: 1 })
const shows = (app: App, cell: Cell, id: number): Promise<void> => vi.waitFor(() => expect(app.w.blockCs(...cell)).toBe(id), { timeout: 20_000 })
/** A cell of open air near the player, and one of the ground no test has built in. */
const used = new Set<string>()
function cells(app: App): { air: Cell; ground: Cell } {
  let air: Cell | null = null, ground: Cell | null = null
  for (let y = 12; y < 28; y++) for (let z = 12; z < 20; z++) for (let x = 12; x < 20; x++) {
    if (used.has(`${[x, y, z]}`)) continue
    const id = app.w.blockCs(x, y, z)
    if (id > 0) ground ??= [x, y, z]
    else if (id === 0) air ??= [x, y, z]
  }
  return { air: air!, ground: ground! }
}
const GRIDSTONE = 1, GLOWCORE = 42, GENESIS = 197, HULLPLATE = 64
let one: Disk, two: Disk
beforeEach(() => { h.events.length = 0; h.state.unchecked = false; used.clear(); const sk = generateSecretKey(); one = newDisk(sk); two = newDisk(sk) })
afterEach(async () => { await shut?.(); shut = null })


const HOLD = globalThis as { closeAt?: string }
async function gone(app: App, ls: Map<string, string>, disk: Disk): Promise<void> {
  await vi.waitFor(() => expect(app.page.full).toBe('all'), { timeout: 20_000 })
  await app.settle()
  ;(await import('../useTerrain')).setTerrainSession(null)
  ;(await import('../inventorySync')).resetInventorySync()
  shut = null
  disk.ls = ls
}
const out = async (l: string): Promise<void> => { const { appendFileSync, mkdirSync } = await import('node:fs'); mkdirSync('shots', { recursive: true }); appendFileSync('shots/overlap.txt', `${process.env.CODE}: ${l}\n`) }
beforeEach(() => { HOLD.closeAt = '' })

it('OVERLAP place', async () => {
  let app = await boot(two)
  const one = cells(app).air; used.add(`${one}`)
  app.T().carry(GLOWCORE, 1); await app.settle()
  const ls = new Map(two.ls)
  app.page.last = true
  place(app, one, GLOWCORE)
  await gone(app, ls, two)
  app = await boot(two, 60)
  await app.settle()
  await out(`place: stands ${app.w.blockCs(...one) === GLOWCORE}, bag ${app.held(GLOWCORE)}, right is one in all`)
}, 180_000)

it.each([['at once', 0], ['the pickup alone', -1]] as const)('OVERLAP drop, %s', async (how, gap) => {
  let app = await boot(two)
  const one = cells(app).air; used.add(`${one}`)
  app.T().carry(GLOWCORE, 1); place(app, one, GLOWCORE); await app.settle()
  const { useQuarry } = await import('../useQuarry'), { makeDrop } = await import('../../lib/terrain/quarry'), o = app.w.origin
  const me = (await import('../useTerrain')).terrainSession!.owner
  useQuarry.getState().addLoose(me, [makeDrop(o.x + 15n, o.y + 25n, o.z + 15n, 0, HULLPLATE, Date.now()), makeDrop(o.x + 16n, o.y + 25n, o.z + 15n, 0, GLOWCORE, Date.now())])
  await app.settle()
  const ls = new Map(two.ls), before = [app.held(GLOWCORE), app.held(HULLPLATE)]
  HOLD.closeAt = 'drop'
  const n = useQuarry.getState().collectDrops(useQuarry.getState().drops)
  if (gap === 0) expect(mine(app, one)).toBe(true)
  await gone(app, ls, two)
  app = await boot(two, 60)
  await app.settle()
  await out(`drop, ${how}: before ${before}, picked up ${n}, stands ${app.w.blockCs(...one) === GLOWCORE}, bag ${app.held(GLOWCORE)} Glowcore ${app.held(HULLPLATE)} Hullplate, right is two Glowcore in all, one Hullplate`)
}, 180_000)

it('OVERLAP charge', async () => {
  let app = await boot(two)
  const { QUARRY_ID } = await import('../../lib/terrain/terrainDb')
  const one = cells(app).air; used.add(`${one}`)
  app.T().gainCharges(1); await app.settle()
  if (!app.T().inventory.hotbar.includes(QUARRY_ID)) app.T().assignSlot(QUARRY_ID, 7)
  app.T().selectSlot(app.T().inventory.hotbar.indexOf(QUARRY_ID)); await app.settle()
  const ls = new Map(two.ls), had = app.T().inventory.charges
  HOLD.closeAt = 'charge'
  const ok = app.T().place(null, { cell: one, eye: null })
  await gone(app, ls, two)
  app = await boot(two, 60)
  const { useQuarry } = await import('../useQuarry')
  await app.settle()
  await out(`charge: had ${had}, armed ${ok}, after: bag ${app.T().inventory.charges ?? 0}, burning ${useQuarry.getState().charges.length}, right is one in all`)
}, 180_000)
void [describe, shows, GRIDSTONE, GENESIS]
