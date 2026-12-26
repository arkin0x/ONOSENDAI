/**
 * lateStorage.test.ts: this device's storage for blocks opens late, or never (store/useTerrain.ts STORAGE THAT OPENS
 * LATE). What is mined and built meanwhile is there once it opens, beside all that was kept, and no block is ever in
 * the bag twice. Each visit is the app loaded afresh; the relay is a stand-in.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INVENTORY_KIND } from '../../lib/inventoryRecord'
import { VOIDSIREN_ID } from '../../lib/voidsiren/item'
import { SAILFIN } from '../../lib/ships/shipDef'
import { shipsHeld } from '../../lib/terrain/terrainDb'
import { generateSecretKey, nip19 } from 'nostr-tools'

/** The app gives up on storage after this long here, not 8 s. */
const LIMIT = vi.hoisted(() => ({ ms: 400 }))
/** What is kept is read this many times more, then never again: the page stops there. Null: always read. */
const STOP = vi.hoisted(() => ({ after: null as number | null }))
/** The page closes the moment this identity's bag is written into storage that opened late: nothing more goes in. */
const CUT = vi.hoisted(() => ({ after: null as string | null }))
/** Storage takes no blocks while on. */
const NOWRITE = vi.hoisted(() => ({ on: false }))
// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
vi.mock('../../lib/hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../lib/hammer/hammerRules')>()), takeRule: () => 'take' }))
vi.mock('../../lib/terrain/terrainDb', async (real) => {
  const m = await real<typeof import('../../lib/terrain/terrainDb')>()
  return {
    ...m, openTerrainDb: (ms: number = LIMIT.ms) => m.openTerrainDb(ms),
    readOwner: async (...a: Parameters<typeof m.readOwner>) => { if (STOP.after !== null && --STOP.after < 0) await new Promise(() => {}); return m.readOwner(...a) },
    writeBag: async (...a: Parameters<typeof m.writeBag>) => { await m.writeBag(...a); if (CUT.after === a[1]) { CUT.after = null; a[0].close() } },
  }
})
vi.mock('../../lib/terrain/chunkStore', async (real) => {
  const m = await real<typeof import('../../lib/terrain/chunkStore')>()
  return { ...m, writeEdits: async (...a: Parameters<typeof m.writeEdits>) => { if (NOWRITE.on) throw new Error('storage takes nothing'); return m.writeEdits(...a) } }
})

vi.setConfig({ testTimeout: 90_000, hookTimeout: 60_000 })

interface Disk { ls: Map<string, string>; idb: IDBFactory }
const h = vi.hoisted(() => {
  type Ev = { id: string; pubkey: string; kind: number; created_at: number; tags: string[][]; content: string; sig: string }
  /** `silent`: the relay does not answer, so nothing shared before is seen. */
  const state = { ls: new Map<string, string>(), silent: false }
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

const PLACE = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const newDisk = (sk = generateSecretKey()): Disk => ({ ls: new Map([['onosendai:nsec', nip19.nsecEncode(sk)]]), idb: new IDBFactory() })
const open: Array<() => Promise<void>> = []

/** Storage for blocks that answers nothing until let go. */
function gate(disk: Disk) {
  let open = false
  const waiting: Array<() => void> = []
  const late = (name: string, v?: number): unknown => {
    const req: Record<string, unknown> = {}
    waiting.push(() => {
      const r = disk.idb.open(name, v)
      const pass = (k: string) => (e: Event) => { Object.assign(req, { result: r.result, error: r.error, transaction: r.transaction }); (req[k] as undefined | ((e: Event) => void))?.(e) }
      Object.assign(r, { onsuccess: pass('onsuccess'), onerror: pass('onerror'), onupgradeneeded: pass('onupgradeneeded') })
    })
    return req
  }
  const idb = new Proxy(disk.idb, { get: (t, k) => (k === 'open' ? (name: string, v?: number) => (!open && /terrain/i.test(name) ? late(name, v) : t.open(name, v)) : typeof Reflect.get(t, k) === 'function' ? (Reflect.get(t, k) as () => void).bind(t) : Reflect.get(t, k)) })
  return { idb, open: () => { open = true; for (const go of waiting.splice(0)) go() } }
}
type Gate = ReturnType<typeof gate>

/** The app loaded on a disk, standing in TERRAIN, those before it closed unless `beside`; `door`: its storage for blocks waits behind it. */
async function boot(disk: Disk, door: Gate | null = null, beside = false) {
  if (!beside) for (const shut of open.splice(0)) await shut()
  vi.resetModules()
  h.state.ls = disk.ls
  ;(globalThis as { indexedDB: unknown }).indexedDB = door ? door.idb : disk.idb
  const { useCyberspace, chainReadyToDraw, chainStand } = await import('../useCyberspace'), terrain = await import('../useTerrain'), sync = await import('../inventorySync')
  const { startInventorySync } = await import('../inventorySyncLive'), { chunkKey, chunkOf } = await import('../../lib/terrain/coords')
  ;(await import('../useWalk')).useWalk.setState({ gravity: false })
  // Before anything can read: a first read through the real relay code would hear an empty answer, which is an answer.
  const share = await import('../terrainShare'), { verifyEvent } = await import('nostr-tools'), { generate } = await import('../../lib/terrain/generate'), { builderKeyValid } = await import('../../lib/terrain/blockLayer'), { spawnTemplate } = await import('../../lib/events')
  share.sceneDraws(true)
  share.setShareDeps({
    live: () => true, publish: async (e) => { h.take(e as never); return { ok: true } }, query: async (f) => { if (h.state.silent) throw new Error('no answer'); return h.ask(f as never) as never },
    keyStatus: async (author, keys) => new Map(keys.map((k) => [k, builderKeyValid(k, h.events.filter((e) => e.pubkey === author && e.kind === 3333) as never) ? 'valid' : 'void'] as const)),
    ground: async (b, r) => generate(b, null, r).blocks, muted: () => new Set(), follows: async () => [], othersNear: () => false, verify: (e) => verifyEvent(e as never), now: () => Date.now(),
  })
  await chainReadyToDraw()
  await vi.waitFor(() => expect(chainStand()).not.toBe('reading'), { timeout: 20_000 })
  const goTo = (east: bigint, plane: 0 | 1 = 0): void => { const here = { ...PLACE, x: PLACE.x + east }; useCyberspace.setState({ position: { ...here }, cursor: { ...here }, anchor: { ...here }, plane, headPlane: plane }) }
  goTo(0n)
  useCyberspace.setState({ walking: false, spectate: null, exploreIndex: null, transit: null, live: true })
  startInventorySync()
  const T = terrain.useTerrain.getState
  await T().enter()
  const me = useCyberspace.getState().identity.pubkey
  h.take(await useCyberspace.getState().signEvent(spawnTemplate(me, Math.floor(Date.now() / 1000))) as never)
  await share.confirmTags()
  await vi.waitFor(() => expect(terrain.terrainSession?.kept).toBe(door ? 'memory' : 'ready'), { timeout: 20_000 })
  const key = chunkKey(chunkOf(PLACE.x, PLACE.y, PLACE.z, 0))
  const survey = async (): Promise<void> => { if (!terrain.terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key) }
  await survey()
  await sync.syncInventory()
  await sync.inventorySettled()
  const settle = (ms = 150): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const send = async (): Promise<void> => { await settle(); await share.flush('test'); await settle() }
  const shut = async (): Promise<void> => {
    await send()
    await T().exit()
    await sync.syncInventory().catch(() => {})
    await sync.inventorySettled()
    await settle()
    sync.resetInventorySync()
    terrain.setTerrainSession(null)
  }
  open.push(shut)
  /** Storage answered, and every change is in it. */
  const stored = (): Promise<void> => vi.waitFor(() => {
    const s = terrain.terrainSession!
    expect([s.kept, s.unread?.size ?? 0, [...s.pending.values()].flat().filter((p) => p.state).length]).toEqual(['ready', 0, 0])
  }, { timeout: 20_000 })
  const go = async (east: bigint, plane: 0 | 1 = 0): Promise<void> => { goTo(east, plane); await terrain.syncTerrain(); await settle() }
  /** Closed without a word: nothing more is written, sent or folded. */
  const gone = (): void => { terrain.setTerrainSession(null); sync.resetInventorySync(); open.length = 0 }
  const quarry = await import('../useQuarry'), { makeDrop } = await import('../../lib/terrain/quarry')
  return { T, terrain, sync, gone, me, quarry, makeDrop, useCyberspace, toast: (await import('../useToast')).useToast.getState, at: (c: Cell): number => terrain.terrainSession!.world.blockCs(...c), go, survey, stored, send, settle, key, held: (id: number): number => T().inventory.counts[id] ?? 0, bag: () => ({ ...T().inventory.counts }) }
}
type App = Awaited<ReturnType<typeof boot>>
/** The field made anew with the quarry's part of the app loaded, so it reads what floats and burns. */
const again = async (app: App): Promise<void> => { await app.go(1n << 60n); await app.go(0n) }
type Cell = [number, number, number]

const place = (app: App, cell: Cell, id: number): void => {
  if (!app.T().inventory.hotbar.includes(id)) app.T().assignSlot(id, 8)
  app.T().selectSlot(app.T().inventory.hotbar.indexOf(id))
  expect(app.T().place(null, { cell, eye: null }), `${id} at ${cell}: ${app.T().message}`).toBe(true)
}
/** Mine a cell as the player does: false when nothing stands there. */
const mine = (app: App, cell: Cell): boolean => app.T().mine({ cell, normal: [0, 1, 0], distance: 1 })
const shows = (app: App, cell: Cell, id: number): Promise<void> => vi.waitFor(() => expect(app.at(cell)).toBe(id), { timeout: 20_000 })
/** A cell of open air near the player, and one of the ground no test has built in. */
const used = new Set<string>()
function cells(app: App): { air: Cell; ground: Cell } {
  let air: Cell | null = null, ground: Cell | null = null
  for (let y = 12; y < 28; y++) for (let z = 12; z < 20; z++) for (let x = 12; x < 20; x++) {
    if (used.has(`${[x, y, z]}`)) continue
    const id = app.at([x, y, z])
    if (id > 0) ground ??= [x, y, z]
    else if (id === 0) air ??= [x, y, z]
  }
  return { air: air!, ground: ground! }
}
const GLOWCORE = 42, HULLPLATE = 64
const layers = (): number => h.events.filter((e) => e.kind === 33339).length
let one: Disk, two: Disk
beforeEach(() => { STOP.after = null; CUT.after = null; NOWRITE.on = false; h.events.length = 0; h.state.silent = false; used.clear(); const sk = generateSecretKey(); one = newDisk(sk); two = newDisk(sk) })
afterEach(async () => { for (const shut of open.splice(0)) await shut() })

/** The first visit: a block mined, and one placed out of five carried. What the next one starts from. */
async function firstVisit() {
  const app = await boot(one)
  const was = cells(app)
  used.add(`${was.ground}`).add(`${was.air}`)
  const next = cells(app)
  used.add(`${next.ground}`).add(`${next.air}`)
  const third = cells(app)
  const id = app.at(was.ground), under = app.at(next.ground)
  expect(mine(app, was.ground)).toBe(true)
  app.T().carry(GLOWCORE, 5)
  place(app, was.air, GLOWCORE)
  await app.settle()
  const cell = [...app.terrain.terrainSession!.pending.values()].flat().find((p) => p.change.id === GLOWCORE)!.change.cell
  return { app, was, next, third, id, under, cell, bag: app.bag() }
}
/** A bag with `n` more of a block in it (less, below zero). */
const plus = (bag: Record<string, number>, ...by: Array<[number, number]>): Record<string, number> => {
  const out = { ...bag }
  for (const [id, n] of by) out[id] = (out[id] ?? 0) + n
  return Object.fromEntries(Object.entries(out).filter(([, n]) => n > 0))
}
const bagOf = (app: App): Record<string, number> => plus(app.bag())

describe('storage opens late', () => {
  it('what was mined and built meanwhile is kept, beside all that was there', async () => {
    const v = await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    const shared = layers()
    expect(mine(app, v.next.ground)).toBe(true)
    place(app, v.next.air, GLOWCORE)
    await app.send()
    expect(layers()).toBe(shared)
    const all = async (): Promise<void> => {
      await shows(app, v.was.ground, 0); await shows(app, v.was.air, GLOWCORE)
      await shows(app, v.next.ground, 0); await shows(app, v.next.air, GLOWCORE)
      expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1], [GLOWCORE, -1]))
    }
    door.open()
    await app.stored()
    await all()
    await app.send()
    // It goes on as any visit does.
    expect(mine(app, v.third.ground)).toBe(true)
    await app.settle()
    expect(mine(app, v.third.ground)).toBe(false)
    app = await boot(one)
    await shows(app, v.third.ground, 0)
    await shows(app, v.was.ground, 0); await shows(app, v.next.ground, 0); await shows(app, v.next.air, GLOWCORE); await shows(app, v.was.air, GLOWCORE)
  })

  it('a block mined on the visit before and again meanwhile is in the bag once', async () => {
    const v = await firstVisit()
    const door = gate(one)
    h.state.silent = true
    let app = await boot(one, door)
    // It stands there again as long as nobody knows what was kept.
    expect(app.at(v.was.ground)).toBe(v.id)
    expect(mine(app, v.was.ground)).toBe(true)
    door.open()
    await app.stored()
    expect(bagOf(app)).toEqual(plus(v.bag))
    app = await boot(one)
    await shows(app, v.was.ground, 0)
    expect(bagOf(app)).toEqual(plus(v.bag))
  })

  it('a block placed where one was placed before comes back to the bag', async () => {
    const v = await firstVisit()
    const door = gate(one)
    h.state.silent = true
    let app = await boot(one, door)
    expect(app.at(v.was.air)).toBe(0)
    place(app, v.was.air, v.id)
    door.open()
    await app.stored()
    await shows(app, v.was.air, GLOWCORE)
    expect(bagOf(app)).toEqual(plus(v.bag))
    app = await boot(one)
    await shows(app, v.was.air, GLOWCORE)
    expect(bagOf(app)).toEqual(plus(v.bag))
  })

  it.each([['far away and back', 1n << 60n, 0], ['far away', 1n << 60n, 0], ['to the other plane', 0n, 1]] as const)('gone %s meanwhile: all of it is kept', async (how, east, plane) => {
    const v = await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    expect(mine(app, v.next.ground)).toBe(true)
    place(app, v.next.air, GLOWCORE)
    await app.go(east, plane)
    expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1], [GLOWCORE, -1]))
    if (how.endsWith('back')) { await app.go(0n); expect(app.at(v.next.ground)).toBe(0); expect(app.at(v.next.air)).toBe(GLOWCORE) }
    door.open()
    await app.stored()
    expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1], [GLOWCORE, -1]))
    app = await boot(one)
    await shows(app, v.was.ground, 0); await shows(app, v.was.air, GLOWCORE)
    await shows(app, v.next.ground, 0); await shows(app, v.next.air, GLOWCORE)
    expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1], [GLOWCORE, -1]))
  })

  it.each([['while someone else is on screen', false], ['once you are back', true]])('another identity meanwhile, and storage answers %s: each has its own', async (_, back) => {
    const v = await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    const you = app.useCyberspace.getState().identity
    expect(mine(app, v.next.ground)).toBe(true)
    place(app, v.next.air, GLOWCORE)
    const as = async (identity: typeof you): Promise<void> => { app.useCyberspace.setState({ identity }); await app.terrain.syncTerrain(); await app.settle() }
    await as({ ...you, pubkey: 'b'.repeat(64) })
    expect(bagOf(app)).toEqual({})
    app.T().carry(HULLPLATE, 2)
    if (!back) { door.open(); await app.stored(); expect(bagOf(app)).toEqual({ [HULLPLATE]: 2 }) }
    await as(you)
    expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1], [GLOWCORE, -1]))
    door.open()
    await app.stored()
    await shows(app, v.next.ground, 0); await shows(app, v.next.air, GLOWCORE); await shows(app, v.was.air, GLOWCORE)
    app = await boot(one)
    await shows(app, v.next.ground, 0); await shows(app, v.next.air, GLOWCORE); await shows(app, v.was.ground, 0)
    expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1], [GLOWCORE, -1]))
  })

  it.each([['still floating', false], ['picked up already', true]])('a blast over a block mined before, its drops %s: that one is not given again', async (_, picked) => {
    const v = await firstVisit()
    const door = gate(one)
    h.state.silent = true
    let app = await boot(one, door)
    const s = app.terrain.terrainSession!, o = s.world.origin
    const taken = app.T().blast([v.was.ground, v.next.ground])
    expect(taken.length).toBe(2)
    const drops = taken.map((t) => app.makeDrop(o.x + BigInt(t.at[0]), o.y + BigInt(t.at[1]), o.z + BigInt(t.at[2]), 0, t.carry, Date.now()))
    if (picked) for (const t of taken) app.T().carry(t.carry, 1)
    else app.quarry.useQuarry.setState({ owner: s.owner, drops })
    app.quarry.takeBackTaken(s, taken, drops, [0, 1])
    door.open()
    await app.stored()
    if (!picked) { expect(app.quarry.useQuarry.getState().drops).toEqual([drops[1]]); app.quarry.useQuarry.setState({ drops: [] }) }
    const bag = picked ? plus(v.bag, [taken[1].carry, 1]) : plus(v.bag)
    expect(bagOf(app)).toEqual(bag)
    app = await boot(one)
    await shows(app, v.was.ground, 0); await shows(app, v.next.ground, 0)
    expect(bagOf(app)).toEqual(bag)
  })

  it.each([['charge', false], ['charge', true], ['plus', false], ['plus', true]] as const)('a %s goes off meanwhile over a block mined before (half its drops picked up: %s): that one is not given again, every other is there once', async (kind, picked) => {
    const v = await firstVisit()
    const door = gate(one)
    h.state.silent = true
    let app = await boot(one, door)
    const { dropBlocks } = await import('../../lib/terrain/quarry')
    // Counted as it goes off, with no storage to wait for; and not again when storage opens.
    const heard: string[] = []
    ;(await import('../miningStats')).onMining((ev) => { if (ev.type === 'detonate' || ev.type === 'blast') heard.push(ev.type) })
    const Q = () => app.quarry.useQuarry.getState(), floats = (): number => Q().drops.reduce((n, d) => n + dropBlocks(d), 0)
    const charges = (): number[] => [app.T().inventory.charges ?? 0, app.T().inventory.chargesPlus ?? 0]
    /** Every block of the blast, by kind: floating or in the bag. */
    const all = (): Record<string, number> => plus(app.bag(), ...Q().drops.map((d): [number, number] => [d.id, dropBlocks(d)]))
    app.T().gainCharges(3); app.T().gainChargesPlus(4)
    const had = charges()
    expect(app.at(v.was.ground)).toBe(v.id)
    const before = app.bag()
    expect(Q().arm(v.was.ground, undefined, kind)).toBe(true)
    await Q().detonate(Q().charges[0].id)
    expect(app.at(v.was.ground)).toBe(0)
    expect(heard).toEqual(['blast', 'detonate'])
    const shown = floats(), made = Q().drops
    expect(shown).toBeGreaterThan(1)
    if (picked) expect(Q().collectDrops(made.filter((_, i) => i % 2 === 0))).toBeGreaterThan(0)
    const got = all(), sum = (b: Record<string, number>): number => Object.values(b).reduce((n, m) => n + m, 0)
    expect(sum(got) - sum(before)).toBe(shown)
    door.open()
    await app.stored()
    // All of it but the one mined on the visit before, whichever way it was held.
    await vi.waitFor(() => expect(sum(all())).toBe(sum(plus(v.bag)) + shown - 1), { timeout: 20_000 })
    await app.settle()
    if (picked) expect(floats()).toBeLessThan(shown - 1)
    expect(charges()).toEqual(had)
    expect(heard).toEqual(['blast', 'detonate'])
    const then = all()
    app = await boot(one)
    await again(app)
    await shows(app, v.was.ground, 0); await shows(app, v.was.air, GLOWCORE)
    await vi.waitFor(() => expect(all()).toEqual(then), { timeout: 20_000 })
    expect([Q().charges.length, charges()]).toEqual([0, had])
  })

  it.each(['charge', 'plus'] as const)('a %s placed with storage open goes off in a field without it, and another tab sets it off first: nothing of it stays here', async (kind) => {
    let app = await boot(one)
    const at = cells(app).ground, id = app.at(at)
    await app.settle()
    const db = await import('../../lib/terrain/terrainDb'), Q = () => app.quarry.useQuarry.getState(), bag = app.bag()
    expect(Q().arm(at, undefined, kind)).toBe(true)
    const own = await db.openTerrainDb()
    await vi.waitFor(async () => expect(await db.readCharges(own, app.me)).toHaveLength(1))
    // Storage opens no more: away and back, the field goes on without it.
    const door = gate(one)
    ;(globalThis as { indexedDB: unknown }).indexedDB = door.idb
    await app.go(1n << 60n)
    await vi.waitFor(() => expect(app.terrain.terrainSession?.kept).toBe('memory'), { timeout: 20_000 })
    await app.go(0n)
    await vi.waitFor(() => expect(app.terrain.terrainSession?.kept).toBe('memory'), { timeout: 20_000 })
    await app.survey()
    await shows(app, at, id)
    expect(await db.takeCharge(own, app.me, Q().charges[0].key)).toBe(true)
    own.close()
    await Q().detonate(Q().charges[0].id)
    expect(app.at(at)).toBe(0)
    expect(Q().collectDrops(Q().drops.filter((_, i) => i % 2 === 0))).toBeGreaterThan(0)
    door.open()
    await app.stored()
    await vi.waitFor(() => expect([Q().drops.length, bagOf(app)]).toEqual([0, plus(bag)]), { timeout: 20_000 })
    await shows(app, at, id)
    app = await boot(one)
    await again(app)
    await shows(app, at, id)
    await app.settle(500)
    expect([Q().drops.length, Q().charges.length, bagOf(app)]).toEqual([0, 0, plus(bag)])
  })

  /** Someone else on screen, or you again, in GO: a switch leaves it. */
  const switching = (app: App) => {
    const you = app.useCyberspace.getState().identity, other = { ...you, pubkey: 'b'.repeat(64) }
    const as = async (identity: typeof you): Promise<void> => {
      app.useCyberspace.setState({ identity })
      await app.go(0n)
      if (!app.T().active) await app.T().enter()
      await app.survey()
      await vi.waitFor(() => expect(app.terrain.terrainSession!.world.slotByKey(app.key)?.blocks).toBeTruthy(), { timeout: 20_000 })
      await app.settle()
    }
    return { you: (): Promise<void> => as(you), other: (): Promise<void> => as(other) }
  }
  const sum = (b: Record<string, number>): number => Object.values(b).reduce((n, m) => n + m, 0)
  /** What the identity on screen has floating, and all its blocks by kind, floating or in the bag. */
  const floating = async (app: App) => {
    const { dropBlocks } = await import('../../lib/terrain/quarry'), Q = app.quarry.useQuarry.getState
    const drops = () => (Q().owner === app.terrain.terrainSession!.owner ? Q().drops : [])
    return { Q, drops, floats: (): number => drops().reduce((n, d) => n + dropBlocks(d), 0), all: (): Record<string, number> => plus(app.bag(), ...drops().map((d): [number, number] => [d.id, dropBlocks(d)])) }
  }
  const goesOff = async (app: App, cell: Cell): Promise<void> => {
    const Q = app.quarry.useQuarry.getState
    expect(Q().arm(cell)).toBe(true)
    await Q().detonate(Q().charges[0].id)
    expect(app.at(cell)).toBe(0)
  }

  it.each([
    ['you are back before storage opens', 'back', false], ['you are back before storage opens, half of yours picked up', 'back', true],
    ['storage opens before you are back', 'away', false], ['storage opens before you are back, half of yours picked up', 'away', true],
    ['the page closes before you are back', 'closed', false], ['the page closes before you are back, half of yours picked up', 'closed', true],
  ] as const)('you and another identity each set off a charge meanwhile, %s: each has its own blocks and drops, once', async (_, when, picked) => {
    const v = await firstVisit()
    const door = gate(one)
    h.state.silent = true
    let app = await boot(one, door)
    let f = await floating(app), to = switching(app)
    await goesOff(app, v.was.ground)
    const shown = f.floats()
    expect(shown).toBeGreaterThan(3)
    if (picked) expect(f.Q().collectDrops(f.drops().filter((_d, i) => i % 2 === 0))).toBeGreaterThan(0)
    const left = f.floats(), mineNow = f.all()
    await to.other()
    expect([f.floats(), sum(f.all())]).toEqual([0, 0])
    await goesOff(app, v.next.ground)
    const theirs = f.all(), theirFloats = f.floats()
    expect(theirFloats).toBeGreaterThan(3)
    if (when === 'back') {
      await to.you()
      expect([f.floats(), f.all()]).toEqual([left, mineNow])
    }
    door.open()
    await app.stored()
    await app.settle(500)
    // All of yours but the one mined on the visit before.
    const yours = sum(plus(v.bag)) + shown - 1
    if (when === 'away') { expect([f.floats(), f.all()]).toEqual([theirFloats, theirs]); await to.you() }
    if (when !== 'closed') {
      await vi.waitFor(() => expect(sum(f.all())).toBe(yours), { timeout: 20_000 })
      expect(f.floats()).toBeGreaterThan(0)
      await to.other()
      await vi.waitFor(() => expect([f.floats(), f.all()]).toEqual([theirFloats, theirs]), { timeout: 20_000 })
      await to.you()
      await vi.waitFor(() => expect(sum(f.all())).toBe(yours), { timeout: 20_000 })
    }
    app = await boot(one)
    f = await floating(app); to = switching(app)
    await again(app)
    await vi.waitFor(() => expect(sum(f.all())).toBe(yours), { timeout: 20_000 })
    expect(f.floats()).toBeGreaterThan(0)
    await shows(app, v.was.ground, 0); await shows(app, v.was.air, GLOWCORE)
    await to.other()
    await vi.waitFor(() => expect([f.floats(), f.all()]).toEqual([theirFloats, theirs]), { timeout: 20_000 })
  })

  it('the same with storage open all along: each has its own blocks and drops, once', async () => {
    let app = await boot(one)
    let f = await floating(app), to = switching(app)
    const at = cells(app).ground
    // Outside the first blast's box, still within reach.
    let near: Cell | null = null
    for (let y = at[1]; y > at[1] - 8 && !near; y--) for (const [dx, dz] of [[9, 0], [-9, 0], [0, 9], [0, -9], [9, 9], [-9, -9]]) {
      const c: Cell = [at[0] + dx, y, at[2] + dz]
      if (!near && app.at(c) > 0 && app.terrain.cellInReach(app.terrain.terrainSession!, c)) near = c
    }
    expect(near).not.toBeNull()
    await goesOff(app, at)
    const [yourFloats, yours] = [f.floats(), f.all()]
    expect(yourFloats).toBeGreaterThan(3)
    await to.other()
    expect([f.floats(), sum(f.all())]).toEqual([0, 0])
    // Elsewhere: your blocks there are someone else's to this identity, and give it nothing.
    await goesOff(app, near!)
    const [theirFloats, theirs] = [f.floats(), f.all()]
    expect(theirFloats).toBeGreaterThan(3)
    const both = async (): Promise<void> => {
      await to.you()
      await vi.waitFor(() => expect([f.floats(), f.all()]).toEqual([yourFloats, yours]), { timeout: 20_000 })
      await to.other()
      await vi.waitFor(() => expect([f.floats(), f.all()]).toEqual([theirFloats, theirs]), { timeout: 20_000 })
    }
    await both()
    app = await boot(one)
    f = await floating(app); to = switching(app)
    await again(app)
    await both()
  })

  it('storage opens with someone else on screen, and the page closes as soon as it has your bag: what floats for you is there too', async () => {
    const v = await firstVisit()
    const door = gate(one)
    h.state.silent = true
    let app = await boot(one, door)
    let f = await floating(app)
    const to = switching(app)
    await goesOff(app, v.was.ground)
    const shown = f.floats()
    expect(shown).toBeGreaterThan(3)
    await to.other()
    CUT.after = app.me
    door.open()
    await vi.waitFor(() => expect(CUT.after).toBeNull(), { timeout: 20_000 })
    await app.settle(500)
    app = await boot(one)
    f = await floating(app)
    await again(app)
    // All of yours but the one mined on the visit before.
    await vi.waitFor(() => expect(sum(f.all())).toBe(sum(plus(v.bag)) + shown - 1), { timeout: 20_000 })
    expect(f.floats()).toBeGreaterThan(0)
  })

  it('storage opens but takes nothing, and you go far meanwhile: the field before tries nothing more by itself, and all is kept once', async () => {
    const v = await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    expect(mine(app, v.next.ground)).toBe(true)
    const before = app.terrain.terrainSession!
    NOWRITE.on = true
    door.open()
    // Tried a few times, each a while after the last.
    await vi.waitFor(() => expect(before.storeFails ?? 0).toBeGreaterThanOrEqual(4), { timeout: 30_000 })
    await app.go(1n << 60n)
    await vi.waitFor(() => expect(app.terrain.terrainSession!.unsaved).toBe(before.unsaved), { timeout: 20_000 })
    expect(app.terrain.terrainSession).not.toBe(before)
    expect(before.storeTimer).toBeUndefined()
    NOWRITE.on = false
    await app.go(0n)
    await app.stored()
    await shows(app, v.next.ground, 0)
    expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1]))
    app = await boot(one)
    await shows(app, v.next.ground, 0)
    expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1]))
  })

  it.each([['with someone else on screen', true], ['left lying', false]])('what a smash of yours gives back %s, storage opening only after the wait for it: it floats, once, and stays', async (_, away) => {
    await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    let f = await floating(app)
    const to = switching(app), o = app.terrain.terrainSession!.world.origin, before = f.all(), me = app.me
    if (away) await to.other()
    const at = { x: o.x + 3n, y: o.y + 900n, z: o.z, plane: 0 }
    app.quarry.floatReturns(me, [app.makeDrop(at.x, at.y, at.z, 0, HULLPLATE, Date.now())], at)
    // Storage is waited for, and then not any more.
    await app.settle((await import('../../lib/terrain/terrainDb')).OPEN_TIMEOUT_MS + 1000)
    expect(f.floats()).toBe(away ? 0 : 1)
    if (away) await to.you()
    expect(f.all()).toEqual(plus(before, [HULLPLATE, 1]))
    door.open()
    await app.stored()
    await app.settle(500)
    app = await boot(one)
    f = await floating(app)
    await again(app)
    await vi.waitFor(() => expect(f.drops().map((d) => d.id)).toEqual([HULLPLATE]), { timeout: 20_000 })
    expect(f.all()).toEqual(plus(before, [HULLPLATE, 1]))
  })

  it('a charge goes off meanwhile over a block mined before, and its drops evaporate before storage opens: the bag is as it was', async () => {
    const v = await firstVisit()
    const door = gate(one)
    h.state.silent = true
    let app = await boot(one, door)
    const f = await floating(app)
    await goesOff(app, v.was.ground)
    // What was near came into the bag at once.
    const had = app.bag(), soon = f.drops().map((d) => d.expires)
    f.Q().prune(Math.max(...soon) + 1)
    expect(f.floats()).toBe(0)
    door.open()
    await app.stored()
    await app.settle(300)
    const bag = bagOf(app)
    expect(sum(bag)).toBeGreaterThanOrEqual(sum(plus(had)) - 1)
    expect(sum(bag)).toBeGreaterThanOrEqual(sum(plus(v.bag)))
    app = await boot(one)
    expect(bagOf(app)).toEqual(bag)
  })

  it('another tab mines the same block first: it is in the bag once, and what else each did stays', async () => {
    const v = await firstVisit()
    const door = gate(one)
    const slow = await boot(one, door)
    const tab = await boot(one, null, true)
    expect(mine(slow, v.next.ground)).toBe(true)
    expect(mine(tab, v.next.ground)).toBe(true)
    place(slow, v.next.air, GLOWCORE)
    expect(mine(tab, v.third.ground)).toBe(true)
    const third = v.third.ground
    await tab.settle()
    door.open()
    await slow.stored()
    await shows(slow, third, 0)
    const app = await boot(one)
    await shows(app, v.next.ground, 0); await shows(app, third, 0); await shows(app, v.next.air, GLOWCORE); await shows(app, v.was.air, GLOWCORE)
    expect(app.held(GLOWCORE)).toBe(v.bag[GLOWCORE] - 1)
    const got = Object.values(bagOf(app)).reduce((a, n) => a + n, 0), had = Object.values(plus(v.bag)).reduce((a, n) => a + n, 0)
    // Two blocks mined in all, one placed.
    expect(got).toBe(had + 1)
  })

  it('your other device sees what was built meanwhile, and its bag is the same', async () => {
    const v = await firstVisit()
    const door = gate(one)
    const app = await boot(one, door)
    expect(mine(app, v.next.ground)).toBe(true)
    place(app, v.next.air, GLOWCORE)
    door.open()
    await app.stored()
    await app.send()
    const bag = bagOf(app)
    const other = await boot(two)
    await shows(other, v.next.air, GLOWCORE); await shows(other, v.was.air, GLOWCORE)
    expect(bagOf(other)).toEqual(bag)
  })

  it('the page closes as soon as the blocks are stored: the bag agrees with them', async () => {
    const v = await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    expect(mine(app, v.next.ground)).toBe(true)
    place(app, v.next.air, GLOWCORE)
    const s = app.terrain.terrainSession!
    STOP.after = 1
    door.open()
    await vi.waitFor(() => expect([...s.pending.values()].flat().filter((p) => p.state).length).toBe(0), { timeout: 20_000 })
    await app.settle(300)
    expect(s.kept).toBe('memory')
    app.gone()
    STOP.after = null
    app = await boot(one)
    await shows(app, v.next.ground, 0); await shows(app, v.next.air, GLOWCORE)
    expect(bagOf(app)).toEqual(plus(v.bag, [v.under, 1], [GLOWCORE, -1]))
  })

  it('thousands of changes made meanwhile, and the page killed while it folds them: all of them stay saved, and the next visit folds them', async () => {
    const door = gate(one)
    let app = await boot(one, door)
    // A big hole dug while storage is shut: one change for each block of it.
    const box: Cell[] = []
    for (let x = 4; x < 18; x++) for (let y = 0; y < 14; y++) for (let z = 4; z < 18; z++) box.push([x, y, z])
    const solid = box.filter((c) => app.at(c) > 0)
    expect(solid.length).toBeGreaterThan(1000)
    expect(app.T().clear(box)).toBeNull()
    const key = app.terrain.terrainSession!.world.slotAtCs(...box[0])!.key
    door.open()
    await app.stored()
    const waiting = (a: App): number => a.terrain.terrainSession!.pending.get(key)?.length ?? 0
    expect(waiting(app)).toBe(solid.length)
    // The page dies part way through folding them into the chunk's layer: storage commits nothing of that fold.
    let deleted = 0
    const real = IDBObjectStore.prototype.delete
    const cut = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, k: IDBValidKey | IDBKeyRange) {
      if (this.name === 'ops' && ++deleted > 100) throw new Error('the page is gone')
      return real.call(this, k)
    })
    await app.T().exit()
    expect(deleted).toBeGreaterThan(100)
    cut.mockRestore()
    app.gone()
    // The next visit: every block of the hole still gone, every change still waiting to be folded.
    app = await boot(one)
    for (const c of solid) expect(app.at(c)).toBe(0)
    expect(waiting(app)).toBe(solid.length)
    // It folds them as it closes, and the visit after shows the same hole with nothing left waiting.
    await app.T().exit()
    expect(waiting(app)).toBe(0)
    app = await boot(one)
    for (const c of solid) expect(app.at(c)).toBe(0)
    expect(waiting(app)).toBe(0)
  })

  it('your build of the visit before, seen from the relay, is gone on with: both what is set and what is mined in it stay', async () => {
    const v = await firstVisit()
    // Sent before the page is closed.
    for (const shut of open.splice(0)) await shut()
    const door = gate(one)
    let app = await boot(one, door)
    await shows(app, v.was.ground, 0); await shows(app, v.was.air, GLOWCORE)
    place(app, v.was.ground, GLOWCORE)
    expect(mine(app, v.was.air)).toBe(true)
    door.open()
    await app.stored()
    await shows(app, v.was.ground, GLOWCORE); await shows(app, v.was.air, 0)
    expect(bagOf(app)).toEqual(plus(v.bag))
    app = await boot(one)
    await shows(app, v.was.ground, GLOWCORE); await shows(app, v.was.air, 0)
    expect(bagOf(app)).toEqual(plus(v.bag))
  })

  for (const [what, over, how] of [['in open air, mined', false, 'mine'], ['where you had mined the ground, mined', true, 'mine'], ['in open air, blasted', false, 'blast']] as const) {
    it(`a block you set on the visit before, ${what}: it comes into the bag as itself, once`, async () => {
      const v = await firstVisit()
      if (over) { place(v.app, v.was.ground, GLOWCORE); await v.app.settle() }
      const had = bagOf(v.app), cell = over ? v.was.ground : v.was.air
      for (const shut of open.splice(0)) await shut()
      const door = gate(one)
      let app = await boot(one, door)
      await shows(app, cell, GLOWCORE)
      if (how === 'mine') expect(mine(app, cell)).toBe(true)
      else for (const t of app.T().blast([cell])) { expect(t.carry).toBe(GLOWCORE); app.T().carry(t.carry, 1) }
      const bag = plus(had, [GLOWCORE, 1])
      expect(bagOf(app)).toEqual(bag)
      door.open()
      await app.stored()
      expect([app.at(cell), bagOf(app)]).toEqual([0, bag])
      app = await boot(one)
      await shows(app, cell, 0)
      expect(bagOf(app)).toEqual(bag)
    })
  }

  it('a block only your other device set, mined before storage opens: it stands again, and the bag is as it was', async () => {
    const v = await firstVisit()
    for (const shut of open.splice(0)) await shut()
    const door = gate(two)
    let app = await boot(two, door)
    await shows(app, v.was.air, GLOWCORE)
    expect(mine(app, v.was.air)).toBe(true)
    door.open()
    await app.stored()
    await shows(app, v.was.air, GLOWCORE)
    // The bag is the one you have on both, as it was.
    await vi.waitFor(() => expect(bagOf(app)).toEqual(plus(v.bag)))
    // On the next visit it is mined as any block of yours is, once.
    app = await boot(two)
    await shows(app, v.was.air, GLOWCORE)
    expect(mine(app, v.was.air)).toBe(true)
    const bag = plus(v.bag, [GLOWCORE, 1])
    await vi.waitFor(() => expect(bagOf(app)).toEqual(bag), { timeout: 20_000 })
    await app.send()
    const first = await boot(one)
    await shows(first, v.was.air, 0)
    expect([mine(first, v.was.air), bagOf(first)]).toEqual([false, bag])
  })

  it('a block of yours that your other device sees too, mined before storage opens: gone on both, in the bag once', async () => {
    const v = await firstVisit()
    const seen = await boot(two)
    await shows(seen, v.was.air, GLOWCORE)
    for (const shut of open.splice(0)) await shut()
    const door = gate(one)
    let app = await boot(one, door)
    await shows(app, v.was.air, GLOWCORE)
    expect(mine(app, v.was.air)).toBe(true)
    door.open()
    await app.stored()
    await app.send()
    const bag = plus(v.bag, [GLOWCORE, 1])
    for (const disk of [two, one]) {
      app = await boot(disk)
      await shows(app, v.was.air, 0)
      await app.send()
      expect([mine(app, v.was.air), bagOf(app)]).toEqual([false, bag])
    }
  })

  it('a block still owed to you from a visit before is given once storage opens, once', async () => {
    const v = await firstVisit()
    for (const shut of open.splice(0)) await shut()
    const disk = await import('../../lib/terrain/terrainDb'), { owedRowKey } = await import('../../lib/terrain/chunkStore'), { putMany } = await import('../../lib/idb')
    ;(globalThis as { indexedDB: unknown }).indexedDB = two.idb
    const db = await disk.openTerrainDb()
    await putMany(db, disk.META, [{ key: owedRowKey(v.app.me, v.app.key), value: [[v.cell, GLOWCORE, 0]] }])
    db.close()
    const door = gate(two)
    let app = await boot(two, door)
    await shows(app, v.was.air, GLOWCORE)
    door.open()
    await app.stored()
    const bag = plus(v.bag, [GLOWCORE, 1])
    await vi.waitFor(() => expect(bagOf(app)).toEqual(bag), { timeout: 20_000 })
    app = await boot(two)
    await app.send()
    expect(bagOf(app)).toEqual(bag)
  })

  it('a prize taken meanwhile is kept with what it was made of, once', async () => {
    const v = await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    place(app, v.next.air, GLOWCORE); place(app, v.third.air, GLOWCORE)
    app.sync.givingPrize('toy', () => app.T().carry(HULLPLATE, 1))
    let kept = false
    const waits = app.sync.prizeKept(app.me, 'toy').then((ok) => { kept = ok })
    const bag = plus(v.bag, [GLOWCORE, -2], [HULLPLATE, 1])
    expect(bagOf(app)).toEqual(bag)
    await app.settle(300)
    // Its waiting row is let go of only once it is kept.
    expect([kept, app.sync.prizeNoted(app.me, 'toy')]).toEqual([false, 'here'])
    door.open()
    await app.stored(); await waits
    expect([kept, app.sync.prizeNoted(app.me, 'toy'), bagOf(app)]).toEqual([true, 'stored', bag])
    app = await boot(one)
    expect([app.sync.prizeNoted(app.me, 'toy'), bagOf(app)]).toEqual(['stored', bag])
  })

  it('the bar keeps its order, with a block mined meanwhile', async () => {
    const v = await firstVisit()
    v.app.T().carry(HULLPLATE, 3)
    v.app.T().assignSlot(HULLPLATE, 6)
    await v.app.settle()
    const bar = [...v.app.T().inventory.hotbar], had = bagOf(v.app)
    expect(bar[6]).toBe(HULLPLATE)
    const door = gate(one)
    let app = await boot(one, door)
    expect(mine(app, v.next.ground)).toBe(true)
    door.open()
    await app.stored()
    await app.settle()
    expect([app.T().inventory.hotbar, bagOf(app)]).toEqual([bar, plus(had, [v.under, 1])])
    app = await boot(one)
    expect([app.T().inventory.hotbar, bagOf(app)]).toEqual([bar, plus(had, [v.under, 1])])
  })

  it('the bag\'s record is gone: all that was kept is there at once, with what was mined meanwhile', async () => {
    const v = await firstVisit()
    v.app.T().carry(HULLPLATE, 3)
    await v.app.settle()
    const had = bagOf(v.app)
    for (const shut of open.splice(0)) await shut()
    const records = [...one.ls.keys()].filter((k) => /invent/i.test(k))
    expect(records.length).toBeGreaterThan(0)
    for (const k of records) one.ls.delete(k)
    for (let i = h.events.length - 1; i >= 0; i--) if (h.events[i].kind === INVENTORY_KIND) h.events.splice(i, 1)
    const door = gate(one)
    let app = await boot(one, door)
    expect(mine(app, v.next.ground)).toBe(true)
    door.open()
    await app.stored()
    await app.settle()
    expect(bagOf(app)).toEqual(plus(had, [v.under, 1]))
    app = await boot(one)
    await app.settle()
    expect(bagOf(app)).toEqual(plus(had, [v.under, 1]))
  })

  it('a Voidsiren built meanwhile is yours, and stays on the bar', async () => {
    await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    app.T().gainVoidsiren('row-a')
    door.open()
    await app.stored()
    expect([app.T().inventory.voidsiren, app.T().inventory.hotbar.includes(VOIDSIREN_ID)]).toEqual(['made', true])
    await app.settle()
    app = await boot(one)
    expect([app.T().inventory.voidsiren, app.T().inventory.hotbar.includes(VOIDSIREN_ID)]).toEqual(['made', true])
  })

  it('two ships built meanwhile are two, and stay', async () => {
    await firstVisit()
    const door = gate(one)
    let app = await boot(one, door)
    for (const toy of ['toy 1', 'toy 2']) app.sync.givingPrize(toy, () => app.T().gainShip(SAILFIN, toy))
    const ships = (): number => shipsHeld(app.T().inventory, SAILFIN.id)
    expect(ships()).toBe(2)
    door.open()
    await app.stored()
    expect(ships()).toBe(2)
    app = await boot(one)
    expect([ships(), app.T().inventory.hotbar.includes(SAILFIN.itemId)]).toEqual([2, true])
  })
})

describe('storage never opens', () => {
  it('nothing refuses, it is said once, and the next visit has everything of the one before', async () => {
    const v = await firstVisit()
    let app = await boot(one, gate(one))
    expect(mine(app, v.next.ground)).toBe(true)
    place(app, v.next.air, GLOWCORE)
    expect(app.toast().toast).toBeNull()
    await vi.waitFor(() => expect(app.toast().toast).toMatchObject({ label: 'BLOCKS NOT SAVED', meta: "What you mine and build isn't saved yet. Keep this tab open.", sticky: true }), { timeout: 8000 })
    expect(mine(app, v.third.ground)).toBe(true)
    // Tapped away, it stays away while you go on, and comes back later, only for something new.
    app.toast().dismiss()
    expect(mine(app, v.next.air)).toBe(true)
    await app.settle(3500)
    expect(app.toast().toast).toBeNull()
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 6 * 60_000)
    await app.settle(3500)
    expect(app.toast().toast).toBeNull()
    place(app, v.next.air, GLOWCORE)
    await vi.waitFor(() => expect(app.toast().toast?.label).toBe('BLOCKS NOT SAVED'), { timeout: 8000 })
    vi.restoreAllMocks()
    app = await boot(one)
    await shows(app, v.was.ground, 0); await shows(app, v.was.air, GLOWCORE)
    expect(app.at(v.next.ground)).toBe(v.under)
    expect(app.at(v.next.air)).toBe(0)
    // The bag and the ground agree: what was mined is in the ground again, and not in the bag.
    expect(bagOf(app)).toEqual(plus(v.bag))
  })

  it('a prize taken in it goes with it, and what it was made of is back', async () => {
    const v = await firstVisit()
    let app = await boot(one, gate(one))
    place(app, v.next.air, GLOWCORE); place(app, v.third.air, GLOWCORE)
    app.sync.givingPrize('toy', () => app.T().carry(HULLPLATE, 1))
    expect(bagOf(app)).toEqual(plus(v.bag, [GLOWCORE, -2], [HULLPLATE, 1]))
    await app.settle(300)
    app = await boot(one)
    expect([app.sync.prizeNoted(app.me, 'toy'), bagOf(app)]).toEqual(['no', plus(v.bag)])
  })

  it('a block picked up in it is in the ground again, and not in the bag', async () => {
    const v = await firstVisit()
    let app = await boot(one, gate(one))
    const s = app.terrain.terrainSession!, o = s.world.origin
    const taken = app.T().blast([v.next.ground])
    const drops = taken.map((t) => app.makeDrop(o.x + BigInt(t.at[0]), o.y + BigInt(t.at[1]), o.z + BigInt(t.at[2]), 0, t.carry, Date.now()))
    app.quarry.useQuarry.setState({ owner: s.owner, drops })
    app.quarry.useQuarry.getState().collectDrops(drops)
    await vi.waitFor(() => expect(bagOf(app)).toEqual(plus(v.bag, [taken[0].carry, 1])), { timeout: 5000 })
    app.gone()
    app = await boot(one)
    await shows(app, v.next.ground, v.under)
    expect(bagOf(app)).toEqual(plus(v.bag))
  })

  it('it is not said over a chain that is not saved, but once that is gone; and it goes when storage opens', async () => {
    const v = await firstVisit()
    const door = gate(one)
    const app = await boot(one, door)
    app.toast().show({ label: 'CHAIN NOT SAVED', meta: 'x', mark: 'block', sticky: true })
    expect(mine(app, v.next.ground)).toBe(true)
    await app.settle(3500)
    expect(app.toast().toast?.label).toBe('CHAIN NOT SAVED')
    app.toast().dismiss()
    await vi.waitFor(() => expect(app.toast().toast?.label).toBe('BLOCKS NOT SAVED'), { timeout: 8000 })
    door.open()
    await app.stored()
    await vi.waitFor(() => expect(app.toast().toast).toBeNull(), { timeout: 8000 })
  })
})
