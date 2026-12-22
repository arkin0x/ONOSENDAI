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
/** A disk as one page has it: its database can refuse this page's writes, and no other page's. */
function pageOf(idb: IDBFactory): { idb: IDBFactory; full: Full } {
  const page = { idb, full: false as Full }
  const quota = (): never => { throw new DOMException('storage is full', 'QuotaExceededError') }
  const opened = (db: IDBDatabase): void => {
    const real = db.transaction.bind(db)
    db.transaction = ((names: string[], mode?: IDBTransactionMode) => {
      if (page.full === 'all' && mode === 'readwrite') quota()
      const tx = real(names, mode), store = tx.objectStore.bind(tx)
      tx.objectStore = (name: string) => { const st = store(name); if (name === 'ops' && page.full) st.put = quota; return st }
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
  }
  const hear = async (): Promise<void> => { h.state.silent = false; for (let i = 0; i < 3; i++) { await share.readNear(true); await settle() } }
  const unstored = (): number => [...s.pending.values()].flat().filter((p) => p.state).length
  return { T, page, unstored, w: s.world, hear, me, send, settle, share, key, held: (id: number): number => T().inventory.counts[id] ?? 0 }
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
afterEach(async () => { await shut?.().catch(() => {}); shut = null }, 120_000)

const LANE = 6
type Start = 'air' | 'theirs' | 'mine' | 'ground'
type Theirs = 'none' | 'builds' | 'takes' | 'swaps'
type When = 'before' | 'during' | 'unstored' | 'stored' | 'shared'
type TabB = 'none' | 'before' | 'same' | 'after'
interface Order { n: number; start: Start; theirs: Theirs; when: When; full: Full; tab: TabB; been: boolean; newer: boolean; owed?: boolean; closed?: boolean; group?: 'smash' | 'charge' | 'strike' }
const ORDERS: Order[] = []
for (const start of ['air', 'theirs', 'mine', 'ground'] as const) for (const theirs of (start === 'air' ? ['none', 'builds'] : ['none', 'takes', 'swaps']) as Theirs[])
  for (const when of (theirs === 'none' ? ['before'] : ['before', 'during', 'unstored', 'stored', 'shared']) as When[]) for (const full of [false, 'changes', 'all'] as const)
    for (const tab of ['none', 'before', 'same', 'after'] as const) for (const been of [true, false]) for (const newer of theirs === 'none' ? [false] : [false, true]) {
      if (tab !== 'none' && (!been || (newer && when !== 'shared'))) continue
      ORDERS.push({ n: ORDERS.length, start, theirs, when, full, tab, been, newer })
    }
// Not heard at all in this visit when the change is made: what is taken is owed.
for (const start of ['theirs', 'mine'] as const) for (const theirs of ['none', 'takes', 'swaps'] as const) for (const when of ['during', 'unstored', 'stored'] as const)
  for (const full of [false, 'changes', 'all'] as const) for (const tab of ['none', 'before', 'same', 'after'] as const)
    ORDERS.push({ n: ORDERS.length, start, theirs, when, full, tab, been: true, newer: false, owed: true })
// The page closed while the change is not stored.
for (const start of ['air', 'theirs', 'mine', 'ground'] as const) for (const theirs of (start === 'air' ? ['none', 'builds'] : ['none', 'takes', 'swaps']) as Theirs[])
  for (const when of (theirs === 'none' ? ['before'] : ['before', 'unstored', 'stored']) as When[]) for (const full of ['changes', 'all'] as const) for (const tab of ['none', 'same'] as const)
    ORDERS.push({ n: ORDERS.length, start, theirs, when, full, tab, been: true, newer: false, closed: true })
// Several blocks at once, the cell and one of this device's own beside it.
const GROUPS = ORDERS.length
for (const group of ['smash', 'charge', 'strike'] as const) for (const start of ['theirs', 'mine'] as const) for (const theirs of ['none', 'takes', 'swaps'] as const)
  for (const when of (theirs === 'none' ? ['before'] : ['before', 'during', 'unstored', 'stored', 'shared']) as When[]) for (const full of [false, 'changes', 'all'] as const)
    for (const tab of (start === 'mine' ? ['none'] : ['none', 'before', 'same', 'after']) as TabB[]) ORDERS.push({ n: ORDERS.length, start, theirs, when, full, tab, been: true, newer: false, group })
for (const group of ['smash', 'charge', 'strike'] as const) for (const theirs of ['none', 'takes', 'swaps'] as const) for (const when of ['during', 'unstored', 'stored'] as const)
  for (const full of [false, 'changes', 'all'] as const) for (const tab of ['none', 'same'] as const) ORDERS.push({ n: ORDERS.length, start: 'theirs', theirs, when, full, tab, been: true, newer: false, owed: true, group })
const SIDE = 65
const [PART, PARTS] = (process.env.PART ?? '0/1').split('/').map(Number)
const MINE = ORDERS.filter((o) => (process.env.SET === 'groups' ? o.n >= GROUPS : process.env.SET === 'single' ? o.n < GROUPS : true) && o.n % PARTS === PART && Math.floor(o.n / PARTS) % 8 === LANE && (!process.env.ONLY || process.env.ONLY.split('.').includes(String(o.n))))
const KINDS = { gen: GENESIS, glow: GLOWCORE, hull: HULLPLATE } as const

it.each(MINE.length ? MINE : [null])('order %j', async (o) => {
  if (!o) return
  const { appendFileSync, mkdirSync } = await import('node:fs')
  mkdirSync('shots', { recursive: true })
  const log: string[] = []
  let result = ''
  try {
    let app = await boot(one)
    const c = cells(app), cell = o.start === 'ground' ? c.ground : c.air
    used.add(`${cell}`)
    app.T().carry(GENESIS, 2)
    if (o.theirs === 'builds' || o.theirs === 'swaps') app.T().carry(HULLPLATE, 1)
    if (o.start === 'theirs' || o.start === 'mine') app.T().carry(GLOWCORE, 1)
    const init = { gen: 2, glow: o.start === 'theirs' || o.start === 'mine' ? 1 : 0, hull: o.theirs === 'builds' || o.theirs === 'swaps' ? 1 : 0 }
    if (o.start === 'theirs') place(app, cell, GLOWCORE)
    app = await boot(two, 10); await app.hear()
    if (o.been) mine(app, cells(app).ground)
    if (o.start === 'mine') { place(app, cell, GLOWCORE) }
    let side: Cell | null = null
    if (o.group) { side = cells(app).air; used.add(`${side}`); app.T().carry(SIDE, 1); place(app, side, SIDE) }
    app = await boot(one, 20); await app.hear()
    app = await boot(two, 30); await app.hear()
    await shut!(); shut = null
    const before = h.events.slice()
    if (o.theirs !== 'none') {
      app = await boot(one, o.newer ? 200 : 60); await app.hear()
      if (o.theirs !== 'builds') expect(mine(app, cell)).toBe(true)
      if (o.theirs !== 'takes') place(app, cell, HULLPLATE)
      await app.settle()
      await shut!(); shut = null
    }
    const only = o.when === 'before' ? null : before
    let closeB: (() => Promise<void>) | null = null, b: App | null = null
    if (o.tab !== 'none') { b = await boot(two, 119, only, o.owed); if (!o.owed) await b.hear(); closeB = shut!; shut = null }
    const a = await boot(two, 120, only, o.owed); if (!o.owed) await a.hear()
    if (o.when === 'stored') { h.state.silent = true; await new Promise((r) => setTimeout(r, 2200)) }
    const quarry = await import('../useQuarry'), terrain = await import('../useTerrain'), { makeDrop } = await import('../../lib/terrain/quarry')
    const see = (): string => `${a.w.blockCs(...cell)}${b ? `/${b.w.blockCs(...cell)}` : ''} bag ${a.held(GENESIS)},${a.held(GLOWCORE)},${a.held(HULLPLATE)}`
    let smashed = false
    const act = (x: App): string => {
      const at = x.w.blockCs(...cell)
      if (o.group && side && x === a) {
        const both: Cell[] = [cell, side]
        if (o.group === 'smash') { const no = x.T().clear(both); return `smash ${at} ${no ?? 'done'}` }
        const taken = o.group === 'charge' ? x.T().blast(both) : x.T().strike(both.map((c, i) => ({ at: c, loose: i === 0 })))
        const got = taken.filter((d) => d.carry > 0 && !('loose' in d && d.loose === false)), org = x.w.origin
        const made = got.map((d) => makeDrop(org.x + BigInt(d.at[0]), org.y + BigInt(d.at[1]), org.z + BigInt(d.at[2]), 0, d.carry, Date.now()))
        for (const d of got) x.T().carry(d.carry)
        quarry.takeBackTaken(terrain.terrainSession!, taken, made, got.map((d) => (taken as unknown[]).indexOf(d)))
        return `${o.group} ${at} drops ${got.map((d) => d.carry)}`
      }
      if (at > 0) return `mine ${at} ${mine(x, cell)}`
      if (!x.held(GENESIS)) return 'nothing to place'
      place(x, cell, GENESIS)
      return 'place'
    }
    log.push(`start ${see()}`)
    if (o.tab === 'before') { log.push(`b ${act(b!)}`); await b!.settle(); await a.settle() }
    a.page.full = o.full
    // The word on its way while the change is made and written.
    let coming: Promise<void> | null = null
    if (o.when === 'during') { h.state.only = null; coming = a.hear() }
    log.push(`a ${act(a)}`)
    if (o.tab === 'same') log.push(`b ${act(b!)}`)
    if (o.tab === 'same' || !coming) await a.settle()
    if (o.tab === 'after') { log.push(`b ${act(b!)}`); await b!.settle() }
    await coming
    await a.settle()
    log.push(`acted ${see()}`)
    const word = async (): Promise<void> => { h.state.only = null; h.state.silent = false; for (let i = 0; i < 2; i++) { await a.hear(); await a.send(); if (b) { await b.hear(); await b.send() } } }
    const unstored = (): number => [...(terrain.terrainSession?.pending.values() ?? [])].flat().filter((p) => p.state).length
    if (o.closed) {
      if (o.when === 'unstored') await word()
      log.push(`closing ${see()}`)
      // Gone as a page goes: nothing more is written, whatever its storage would take by then.
      a.page.full = 'all'
    } else if (o.when === 'unstored' || o.when === 'before' || o.when === 'during') { await word(); log.push(`heard ${see()}`); a.page.full = false }
    else if (o.when === 'stored') { await a.send(); a.page.full = false; await new Promise((r) => setTimeout(r, o.full ? 4000 : 300)); log.push(`stored ${see()}`); h.state.silent = false; await word() }
    else { await a.send(); a.page.full = false; await new Promise((r) => setTimeout(r, o.full ? 4000 : 0)); for (let i = 0; i < 2; i++) { await a.send(); if (b) await b.send() } log.push(`shared ${see()} ${a.share.useShare.getState().words}`); await word() }
    if (!o.closed) await vi.waitFor(async () => { await a.hear(); await a.send(); expect(a.share.useShare.getState().words).toBe('Shared with everyone here.'); expect(unstored()).toBe(0) }, { timeout: 45_000, interval: 300 }).catch(() => { log.push(`NOT SETTLED ${a.share.useShare.getState().words} ${unstored()}`) })
    if (b) { await b.hear(); await b.send() }
    if (!o.closed) { await a.hear(); await a.send() }
    log.push(`settled ${see()}`)
    await shut!(); shut = null
    if (closeB) await closeB()
    const ends: string[] = []
    let total = { gen: 0, glow: 0, hull: 0 }, sides = 0
    for (const [disk, t] of [[one, 300], [two, 400], [one, 500], [two, 600]] as const) {
      app = await boot(disk, t)
      await app.hear(); await app.send(); await app.hear()
      const at = app.w.blockCs(...cell)
      total = { gen: app.held(GENESIS) + +(at === GENESIS), glow: app.held(GLOWCORE) + +(at === GLOWCORE), hull: app.held(HULLPLATE) + +(at === HULLPLATE) }
      if (side) sides = app.held(SIDE) + +(app.w.blockCs(...side) === SIDE)
      const spot = app.w.locate(...cell)
      ends.push(`${at}${spot.slot?.own ? `(own ${spot.slot.own[spot.cell]}, ground ${spot.slot.generated?.[spot.cell]})` : ''}:${app.held(GENESIS)},${app.held(GLOWCORE)},${app.held(HULLPLATE)}`)
    }
    log.push(`ends ${ends.join(' ')}`)
    const bad: string[] = []
    if (o.group) {
      log.push(`side ${sides}`)
      smashed = o.group === 'smash' && sides === 0
      if (sides !== (o.group === 'charge' ? 1 : o.group === 'strike' ? 0 : sides)) bad.push(`SIDE ${sides}`)
      // What a smash took is used up: of the kind that stood in the cell.
      const took = /^a smash (\d+)/.exec(log.find((l) => l.startsWith('a smash')) ?? '')?.[1]
      if (smashed) { if (took === '42') init.glow--; else if (took === '64') init.hull-- }
    }
    for (const k of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
      const off = total[k] - init[k]
      // Accepted: both devices mined one block before either had heard. And both shared a block in one cell before either had heard: the later stands.
      const late = o.when !== 'before', bothMined = k === 'glow' && off === 1 && late && (o.theirs === 'takes' || o.theirs === 'swaps') && log.some((l) => /^[ab] (mine 42 true|smash 42|charge 42|strike 42)/.test(l))
      const bothShared = off === -1 && o.when === 'shared' && k !== 'glow' && o.theirs !== 'none'
      if (off) bad.push(bothMined ? 'accepted double' : bothShared ? 'both shared, one gone' : o.closed && o.full === 'all' && Math.abs(off) === 1 ? `closed unstored ${k} ${off}` : off < 0 ? `LOST ${k} ${-off}` : `DOUBLE ${k} ${off}`)
    }
    if (ends[2].split('(')[0] !== ends[3].split('(')[0]) bad.push('APART')
    result = bad.length ? bad.join(', ') : 'ok'
  } catch (e) { result = `ERROR ${String((e as Error)?.message ?? e).split('\n')[0]} ${String((e as Error)?.stack).split('\n').find((l) => /orders\d/.test(l)) ?? ''}` }
  appendFileSync(`shots/orders${LANE}.txt`, `${o.n} ${o.start} other:${o.theirs} word:${o.when}${o.newer ? '(newer)' : ''} storage:${o.full || 'works'} tab:${o.tab} been:${o.been}${o.owed ? ' owed' : ''}${o.closed ? ' closed' : ''}${o.group ? ` ${o.group}` : ''} => ${result} | ${log.join(' | ')}\n`)
}, 300_000)
if (Number(LANE) === 0) console.log('OUT closed', ORDERS.filter((o) => o.closed || (o.when === 'shared' && (o.start === 'air' || o.start === 'ground') && o.tab === 'none')).map((o) => o.n).join('.'))
console.log('OUT orders', ORDERS.length)
