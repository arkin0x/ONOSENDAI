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
  const state = { ls: new Map<string, string>(), only: null as Ev[] | null, ahead: 0, silent: false, unchecked: false, opens: true, slow: 0, hide: [] as Array<() => void> }
  const page = globalThis as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  page.window ??= globalThis
  page.addEventListener ??= (what: string, f: () => void) => { if (what === 'pagehide') state.hide.push(f) }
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

// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
vi.mock('../../lib/hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../lib/hammer/hammerRules')>()), takeRule: () => 'take' }))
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
// A chunk far east of where these tests stand has thin ground (a 4 by 4 column of it), so a test can dig one out to its
// last block in a few hundred changes (CLEAN SWEEP).
vi.mock('../../lib/terrain/generate', async (orig) => {
  const real = await orig<typeof import('../../lib/terrain/generate')>()
  return {
    ...real,
    generate: (...a: Parameters<typeof real.generate>) => {
      const g = real.generate(...a)
      if (a[0].x - 0x1234567890abcdef12350n < 0x8000n) return g
      const blocks = g.blocks.slice()
      for (let c = 0; c < blocks.length; c++) { const x = c & 31, z = (c >> 5) & 31; if (x < 12 || x > 15 || z < 12 || z > 15) blocks[c] = 0 }
      return { ...g, blocks }
    },
  }
})
vi.mock('../../lib/materials/released', async (orig) => ({ ...(await orig<object>()), MATERIALS_RELEASED: true, materialsOn: () => true, materialsSwitched: () => false }))

// Storage that opens is waited for however busy this machine is: a slow one has tests of its own.
vi.mock('../../lib/terrain/terrainDb', async (orig) => {
  const real = await orig<typeof import('../../lib/terrain/terrainDb')>()
  return { ...real, openTerrainDb: (ms?: number) => real.openTerrainDb(h.state.opens ? 60_000 : ms),
    carryDrops: async (...a: Parameters<typeof real.carryDrops>) => { if (h.state.slow > 0) await new Promise((r) => setTimeout(r, h.state.slow)); const done = await real.carryDrops(...a); if (h.state.slow < 0) await new Promise((r) => setTimeout(r, -h.state.slow)); return done } }
})

const PLACE = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const newDisk = (sk = generateSecretKey()): Disk => ({ ls: new Map([['onosendai:nsec', nip19.nsecEncode(sk)]]), idb: new IDBFactory() })
let shut: (() => Promise<void>) | null = null

/** What a page's storage refuses: nothing, any change of a block, or every write. */
type Full = false | 'changes' | 'all'
/** What is the last thing a page stores: nothing so far, the next change of a block, the next drop let go, or the next charge armed. */
type Last = boolean | 'drop' | 'charge'
/** A disk as one page has it: its database can refuse this page's writes, and no other page's. `last`: it stores nothing after that, as when it is closed just then. */
function pageOf(idb: IDBFactory): { idb: IDBFactory; full: Full; last: Last } {
  const page = { idb, full: false as Full, last: false as Last }, open = new Set<IDBTransaction>()
  const quota = (): never => { throw new DOMException('storage is full', 'QuotaExceededError') }
  const opened = (db: IDBDatabase): void => {
    const real = db.transaction.bind(db)
    db.transaction = ((names: string[], mode?: IDBTransactionMode) => {
      if (page.full === 'all' && mode === 'readwrite') quota()
      const tx = real(names, mode), store = tx.objectStore.bind(tx)
      if (mode === 'readwrite') { open.add(tx); for (const over of ['complete', 'abort']) tx.addEventListener(over, () => { open.delete(tx) }) }
      tx.objectStore = (name: string) => {
        const st = store(name)
        const end = (): void => { page.last = false; tx.addEventListener('complete', () => { page.full = 'all'; for (const t of open) { try { t.abort() } catch { /* over already */ } } }) }
        if (name === 'ops' && page.full) st.put = quota
        else if (name === 'ops' && page.last === true) end()
        else if (name === 'meta' && mode === 'readwrite' && typeof page.last === 'string') {
          const what = page.last, del = st.delete.bind(st), put = st.put.bind(st)
          st.delete = (k) => { if (what === 'drop' && page.last === what && String(k).includes('|drop|')) end(); return del(k) }
          st.put = (v: { key?: string }) => { if (what === 'charge' && page.last === what && String(v.key).endsWith('|charges')) end(); return put(v) }
        }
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
/** Run on each boot's fresh modules before the app loads (a listener that must hear everything from the start). */
let onBoot: (() => Promise<void>) | null = null

async function boot(disk: Disk, ahead = 0, only: typeof h.events | null = null, silent = false, east = 0n, stored = true) {
  await shut?.()
  shut = null
  vi.resetModules()
  await onBoot?.()
  h.state.ls = disk.ls
  h.state.only = only
  h.state.silent = silent
  h.state.ahead = ahead
  h.state.opens = stored
  h.state.hide = []
  h.state.slow = 0
  // Not `stored`: the terrain database never answers when it is opened, so this visit keeps nothing.
  const never = (t: IDBFactory, k: string | symbol): unknown => (k === 'open' ? (name: string, v?: number) => (/terrain/i.test(name) ? {} : t.open(name, v)) : typeof Reflect.get(t, k) === 'function' ? (Reflect.get(t, k) as () => void).bind(t) : Reflect.get(t, k))
  const page = pageOf(disk.idb)
  ;(globalThis as { indexedDB: unknown }).indexedDB = stored ? page.idb : new Proxy(disk.idb, { get: never })
  const { useCyberspace, chainReadyToDraw, chainStand } = await import('../useCyberspace'), terrain = await import('../useTerrain'), sync = await import('../inventorySync')
  const { startInventorySync } = await import('../inventorySyncLive'), { chunkKey, chunkOf } = await import('../../lib/terrain/coords')
  ;(await import('../useWalk')).useWalk.setState({ gravity: false })
  // Loaded before the field opens, as with the scene: it reads the drops kept here once the field is ready.
  await import('../useQuarry')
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

/** Device one carries 5 of a block and builds with 2: one where air was, one where ground was. */
async function build(id: number) {
  const app = await boot(one)
  const at = cells(app)
  expect(at.air && at.ground).toBeTruthy()
  used.add(`${at.air}`).add(`${at.ground}`)
  mine(app, at.ground)
  app.T().carry(id, 5 - app.held(id))
  place(app, at.air, id); place(app, at.ground, id)
  expect(app.held(id)).toBe(3)
  return { app, ...at }
}

describe.each([['Gridstone', GRIDSTONE], ['a Glowcore', GLOWCORE], ['a Genesis shard', GENESIS], ['Hullplate', HULLPLATE]])('%s', (_, id) => {
  it('one device alone: placed, mined, reloaded, and with no answer from the relay', async () => {
    const { air, ground } = await build(id)
    let app = await boot(one)
    await shows(app, air, id)
    expect(mine(app, air)).toBe(true)
    expect(app.held(id)).toBe(4)
    app = await boot(one, 0, [])
    expect([app.held(id), app.w.blockCs(...air), app.w.blockCs(...ground)]).toEqual([4, 0, id])
    expect(mine(app, ground)).toBe(true)
    place(app, air, id)
    expect(app.held(id)).toBe(4)
    app = await boot(one)
    expect([app.held(id), app.w.blockCs(...air), app.w.blockCs(...ground)]).toEqual([4, id, 0])
  }, 120_000)

  it('built on one, mined on the other: given once, and gone on both, reloaded too', async () => {
    const { air, ground } = await build(id)
    let app = await boot(two, 60)
    await shows(app, air, id)
    expect(app.held(id)).toBe(3)
    expect(mine(app, air)).toBe(true)
    expect(mine(app, ground)).toBe(true)
    expect(app.held(id)).toBe(5)
    for (const [disk, t] of [[one, 120], [two, 180], [one, 240]] as const) {
      app = await boot(disk, t)
      await shows(app, air, 0); await shows(app, ground, 0)
      await vi.waitFor(() => expect(app.held(id)).toBe(5), { timeout: 20_000 })
      expect([mine(app, air), mine(app, ground)]).toEqual([false, false])
      // Another edit there writes the chunk again: what was taken does not come back with it.
      const spare = cells(app).ground
      expect(mine(app, spare)).toBe(true)
      app.T().carry(id, 5 - app.held(id))
      await app.send()
      expect([app.w.blockCs(...air), app.w.blockCs(...ground)]).toEqual([0, 0])
    }
  }, 180_000)

  it('mined where it was built, the other had built there too: gone on both, given once', async () => {
    const { air, ground } = await build(id)
    let app = await boot(two, 60)
    await shows(app, air, id)
    expect(mine(app, cells(app).ground)).toBe(true)
    app.T().carry(id, 3 - app.held(id))
    app = await boot(one, 120)
    await shows(app, air, id)
    expect([mine(app, air), mine(app, ground)]).toEqual([true, true])
    expect(app.held(id)).toBe(5)
    for (const [disk, t] of [[two, 180], [one, 240], [two, 300]] as const) {
      app = await boot(disk, t)
      await shows(app, air, 0); await shows(app, ground, 0)
      expect(app.held(id)).toBe(5)
      expect([mine(app, air), mine(app, ground)]).toEqual([false, false])
    }
  }, 180_000)
})

it('the device that lets go keeps a note of what, when and for which layer', async () => {
  const { air, ground } = await build(GLOWCORE)
  let app = await boot(two, 60)
  await shows(app, air, GLOWCORE)
  mine(app, air); mine(app, ground)
  app = await boot(one, 120)
  await shows(app, air, 0); await shows(app, ground, 0)
  await app.send()
  const { terrainSession } = await import('../useTerrain'), { META } = await import('../../lib/terrain/terrainDb')
  const got = await new Promise<{ value: unknown[][] } | undefined>((done, fail) => {
    const q = terrainSession!.db!.transaction([META], 'readonly').objectStore(META).get(`${app.me}|letgo|${app.key}`)
    q.onsuccess = () => done(q.result as never)
    q.onerror = () => fail(q.error)
  })
  const at = [air, ground].map((c) => app.w.locate(...c).cell).sort((a, b) => a - b)
  expect(got?.value.map((v) => v[0] as number).sort((a, b) => a - b)).toEqual(at)
  for (const [, block, when, layer] of got!.value) {
    expect(block).toBe(GLOWCORE)
    expect(when).toBeGreaterThan(Date.now() / 1000)
    expect(layer).toHaveLength(16)
  }
}, 120_000)

it('built under a key this device has since replaced, mined on a later visit: given once, gone, and gone for a stranger too', async () => {
  const { META } = await import('../../lib/terrain/terrainDb')
  /** This device's key as its storage has it; `forget`: taken out, so that the next visit makes another. */
  const keptKey = async (forget = false): Promise<string | null> => {
    const { terrainSession } = await import('../useTerrain')
    return new Promise((done, fail) => {
      const tx = terrainSession!.db!.transaction([META], 'readwrite'), store = tx.objectStore(META), row = `${app.me}|builder`
      const got = store.get(row)
      got.onsuccess = () => { if (forget) store.delete(row) }
      tx.oncomplete = () => done((got.result as { value?: { current: string | null } } | undefined)?.value?.current ?? null)
      tx.onerror = tx.onabort = () => fail(tx.error)
    })
  }
  const stranger = newDisk()
  let app = (await build(GLOWCORE)).app
  const [air, ground] = [...used].slice(-2).map((c) => c.split(',').map(Number) as Cell)
  await app.send()
  app = await boot(stranger, 20)
  await shows(app, air, GLOWCORE); await shows(app, ground, GLOWCORE)
  app = await boot(one, 40)
  await shows(app, air, GLOWCORE)
  const before = await keptKey(true)
  app = await boot(one, 60)
  await app.send()
  const after = await keptKey()
  expect(before && after && after !== before).toBeTruthy()
  // A later visit like any other.
  app = await boot(one, 80)
  await app.hear()
  await shows(app, air, GLOWCORE)
  expect(app.held(GLOWCORE)).toBe(3)
  expect(mine(app, air)).toBe(true)
  expect(app.held(GLOWCORE)).toBe(4)
  await app.send(); await app.hear()
  expect([app.w.blockCs(...air), app.w.blockCs(...ground), app.held(GLOWCORE), mine(app, air)]).toEqual([0, GLOWCORE, 4, false])
  app = await boot(stranger, 100)
  await app.hear()
  await shows(app, ground, GLOWCORE); await shows(app, air, 0)
  app = await boot(one, 120)
  await app.hear()
  expect([app.w.blockCs(...air), app.held(GLOWCORE), mine(app, air)]).toEqual([0, 4, false])
}, 180_000)

it('mined in the visit it was heard in, after this device shared there: gone at once and given once, on either device', async () => {
  const { air, ground } = await build(GLOWCORE)
  /** Mined, shared and heard again: gone for good within the visit. */
  const once = async (app: App, cell: Cell, bag: number): Promise<void> => {
    expect(mine(app, cell)).toBe(true)
    for (let i = 0; i < 2; i++) {
      await app.send(); await app.hear()
      expect([app.w.blockCs(...cell), app.held(GLOWCORE), mine(app, cell)]).toEqual([0, bag, false])
    }
  }
  let app = await boot(two, 60)
  await shows(app, air, GLOWCORE)
  // Something of its own there first, so its layer carries what the other built.
  expect(mine(app, cells(app).ground)).toBe(true)
  app.T().carry(GLOWCORE, 3 - app.held(GLOWCORE))
  await app.send(); await app.hear()
  await once(app, air, 4)
  app = await boot(one, 120)
  await shows(app, air, 0); await shows(app, ground, GLOWCORE)
  await app.send(); await app.hear()
  await once(app, ground, 5)
  app = await boot(two, 180)
  await shows(app, air, 0); await shows(app, ground, 0)
  expect([app.held(GLOWCORE), mine(app, air), mine(app, ground)]).toEqual([5, false, false])
}, 180_000)

it('built after the other device had already built there, and built again in the same cell', async () => {
  const { air, ground } = await build(GLOWCORE)
  let app = await boot(two, 60)
  await shows(app, air, GLOWCORE)
  mine(app, ground)
  expect(app.held(GLOWCORE)).toBe(4)
  app = await boot(one, 120)
  await shows(app, ground, 0)
  // Heard on this one, and that heard on the other, before the same cell is built in again.
  await app.send()
  app = await boot(two, 140)
  await app.settle()
  app = await boot(one, 160)
  await shows(app, ground, 0)
  place(app, ground, GLOWCORE)
  const more: Cell = [air[0], air[1] + 1, air[2]]
  if (app.w.blockCs(...more) > 0) mine(app, more)
  place(app, more, GLOWCORE)
  expect(app.held(GLOWCORE)).toBe(2)
  app = await boot(two, 180)
  await shows(app, ground, GLOWCORE); await shows(app, more, GLOWCORE)
  expect([mine(app, ground), mine(app, more), mine(app, air)]).toEqual([true, true, true])
  expect(app.held(GLOWCORE)).toBe(5)
}, 180_000)

it('built again in a cell this device had emptied: given though it is mined before this device has let go of it', async () => {
  const { air, ground } = await build(GLOWCORE)
  let app = await boot(two, 60)
  await shows(app, air, GLOWCORE)
  mine(app, ground)
  app = await boot(one, 120)
  await shows(app, ground, 0)
  await app.send()
  app = await boot(two, 140)
  await app.settle()
  app = await boot(one, 160)
  await shows(app, ground, 0)
  place(app, ground, GLOWCORE)
  expect(app.held(GLOWCORE)).toBe(3)
  await shut!(); shut = null
  // A slow device: the letting go waits, as it would for its database.
  const real = globalThis.setTimeout
  let late = 0
  const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms?: number, ...rest: unknown[]) => {
    const wait = ms === 0 && String(f).includes('letGo')
    if (wait) late++
    return (real as (...a: unknown[]) => unknown)(f, wait ? 3000 : ms, ...rest)
  }) as never)
  try {
    app = await boot(two, 180)
    await shows(app, ground, GLOWCORE)
    expect(late).toBeGreaterThan(0)
    expect(mine(app, ground)).toBe(true)
    expect(app.held(GLOWCORE)).toBe(4)
    await new Promise((done) => real(done, 3500))
    expect([app.held(GLOWCORE), app.w.blockCs(...ground)]).toEqual([4, 0])
  } finally { spy.mockRestore() }
  app = await boot(one, 240)
  await shows(app, ground, 0)
  expect(app.held(GLOWCORE)).toBe(4)
}, 180_000)

describe('a block nobody mined stays, though the other device writes there without knowing of it', () => {
  /** Device two dug a hole; device one heard of it and put a Genesis shard in. `spare`: another cell of ground. */
  async function inTheHole() {
    let app = await boot(two)
    const ground = cells(app).ground
    used.add(`${ground}`)
    expect(mine(app, ground)).toBe(true)
    app = await boot(one, 60)
    await app.hear()
    await shows(app, ground, 0)
    app.T().carry(GENESIS, 1)
    place(app, ground, GENESIS)
    expect(app.held(GENESIS)).toBe(0)
    await shut!(); shut = null
    return ground
  }
  /** Both devices opened again in turn: the shard stands on both, and mined it is given, once. */
  async function stands(ground: Cell): Promise<void> {
    for (const [disk, t] of [[one, 1000], [two, 1100], [one, 1200]] as const) {
      const app = await boot(disk, t)
      await app.hear(); await app.send(); await app.hear()
      expect([app.w.blockCs(...ground), app.held(GENESIS)]).toEqual([GENESIS, 0])
    }
    const app = await boot(two, 1300)
    await app.hear()
    expect(mine(app, ground)).toBe(true)
    expect(app.held(GENESIS)).toBe(1)
  }

  it('it changed another cell before the relay had answered', async () => {
    const ground = await inTheHole()
    const app = await boot(two, 200, null, true)
    const layers = (): string => h.events.filter((e) => e.kind === 33339).map((e) => e.id).join()
    const was = layers()
    expect(mine(app, cells(app).ground)).toBe(true)
    await app.send()
    expect(layers()).toBe(was)
    await app.hear(); await app.send()
    expect(layers()).not.toBe(was)
    await stands(ground)
  }, 180_000)

  it('its Crew changed while it was far away', async () => {
    const ground = await inTheHole()
    let app = await boot(two, 200, null, false, 4000n)
    expect(await app.share.addCrew('ab'.repeat(32))).toBe(true)
    await app.send(); await app.send()
    await stands(ground)
    // The Crew goes out with the chunk the next time it is there.
    app = await boot(two, 1400)
    await app.hear(); await app.send()
    expect(app.share.inCrew('ab'.repeat(32))).toBe(true)
  }, 180_000)

  it('both dug one cell, and one built in it, before either heard', async () => {
    let app = await boot(one)
    const ground = cells(app).ground
    used.add(`${ground}`)
    await shut!(); shut = null
    app = await boot(two, 30)
    await app.hear()
    app = await boot(one, 60)
    expect(mine(app, ground)).toBe(true)
    app.T().carry(GENESIS, 1); place(app, ground, GENESIS)
    app = await boot(two, 90, null, true)
    expect(mine(app, ground)).toBe(true)
    await app.settle()
    await app.hear(); await app.send()
    expect(app.w.blockCs(...ground)).toBe(GENESIS)
    await stands(ground)
  }, 180_000)
})

it('both built in one cell before either heard: one stands, the other comes into the bag', async () => {
  let app = await boot(one)
  const { air } = cells(app)
  used.add(`${air}`)
  await shut!(); shut = null
  app = await boot(two, 10)
  await app.hear()
  app = await boot(one, 30)
  app.T().carry(GENESIS, 1); place(app, air, GENESIS)
  app = await boot(two, 60, null, true)
  app.T().carry(GLOWCORE, 1 - app.held(GLOWCORE)); place(app, air, GLOWCORE)
  await app.settle()
  expect([app.held(GENESIS), app.held(GLOWCORE)]).toEqual([0, 0])
  await app.hear(); await app.send()
  for (const [disk, t] of [[one, 200], [two, 300], [one, 400]] as const) {
    app = await boot(disk, t)
    await app.hear(); await app.send()
    expect([app.w.blockCs(...air), app.held(GENESIS), app.held(GLOWCORE)]).toEqual([GLOWCORE, 1, 0])
  }
  expect(mine(app, air)).toBe(true)
  expect([app.held(GENESIS), app.held(GLOWCORE)]).toEqual([1, 1])
}, 180_000)

it('a clock that runs behind: what it mined is gone on the other too', async () => {
  const { air } = await build(GLOWCORE)
  let app = await boot(two, -300)
  await shows(app, air, GLOWCORE)
  mine(app, air)
  await app.send()
  expect(app.w.blockCs(...air)).toBe(0)
  app = await boot(one, 60)
  await shows(app, air, 0)
  expect(app.held(GLOWCORE)).toBe(4)
}, 120_000)

it('only what this account signed is yours: a layer that merely names it gives nothing, nor does another player\'s block', async () => {
  const { air, ground } = await build(GLOWCORE)
  // The same layer under a key this account never named, newer; and a stranger's.
  // Closed first, so it shares nothing more.
  await shut!(); shut = null
  const real = h.events.find((e) => e.kind === 33339)!
  const { finalizeEvent } = await import('nostr-tools')
  h.events.splice(0, h.events.length, ...h.events.filter((e) => e.kind !== 33339))
  const forged = finalizeEvent({ kind: 33339, created_at: real.created_at + 5, tags: real.tags, content: '' }, generateSecretKey())
  h.take(JSON.parse(JSON.stringify(forged)))
  let app = await boot(two, 60)
  await app.settle()
  for (const c of [air, ground]) { mine(app, c); expect(app.held(GLOWCORE)).toBe(3) }
  expect(h.events.some((e) => e.kind === 33339 && e.pubkey === real.pubkey)).toBe(false)
  h.events.push(real)
  app = await boot(newDisk(), 120)
  await shows(app, air, GLOWCORE)
  mine(app, air)
  expect(app.held(GLOWCORE)).toBe(0)
}, 120_000)

/** The relay as it stands, for a device that hears nothing newer. */
const now = (): typeof h.events => h.events.slice()

it('mined on both before either has heard the other: one too many at most, never another once they have', async () => {
  const { air } = await build(GLOWCORE)
  // Both devices have written there.
  let app = await boot(two, 60)
  await shows(app, air, GLOWCORE)
  mine(app, cells(app).ground)
  await app.send()
  const before = now()
  const held: number[] = []
  app = await boot(one, 120, before)
  await shows(app, air, GLOWCORE)
  mine(app, air)
  held.push(app.held(GLOWCORE))
  app = await boot(two, 180, before)
  mine(app, air)
  held.push(app.held(GLOWCORE))
  for (const [disk, t] of [[one, 240], [two, 300], [one, 360], [two, 420]] as const) {
    app = await boot(disk, t)
    await app.settle(); await app.send()
    mine(app, air)
    held.push(app.held(GLOWCORE))
  }
  expect(held).toEqual([4, 5, 5, 5, 5, 5])
}, 240_000)

it('written again and again by a device that has not heard: the block comes back to be seen, never to be had', async () => {
  const { air } = await build(GLOWCORE)
  await shut!(); shut = null
  const before = now()
  let app = await boot(two, 60)
  await shows(app, air, GLOWCORE)
  mine(app, air)
  const held = [app.held(GLOWCORE)]
  for (let i = 1; i <= 3; i++) {
    app = await boot(one, 200 * i, before)
    mine(app, cells(app).ground)
    app = await boot(two, 200 * i + 100)
    await app.settle()
    mine(app, air)
    held.push(app.held(GLOWCORE))
  }
  expect(held).toEqual([4, 4, 4, 4])
}, 240_000)

/** Device two had built in the chunk before device one did, then saw what one built, so it keeps a copy of it. */
async function seenOnTwo() {
  let app = await boot(two)
  expect(mine(app, cells(app).ground)).toBe(true)
  const { air, ground } = await build(GLOWCORE)
  app = await boot(two, 60)
  await app.hear()
  await shows(app, air, GLOWCORE)
  return { air, ground }
}

describe('mined before the relay has answered', () => {
  /** It opens again with the relay silent, and takes one of them. */
  async function early() {
    const { air, ground } = await seenOnTwo()
    const app = await boot(two, 120, null, true)
    await shows(app, air, GLOWCORE)
    expect(mine(app, air)).toBe(true)
    await app.settle()
    expect(app.held(GLOWCORE)).toBe(3)
    return { app, air, ground }
  }

  it('it is given when the answer is in, once', async () => {
    let { app, air } = await early()
    await app.hear()
    await vi.waitFor(() => expect(app.held(GLOWCORE)).toBe(4), { timeout: 20_000 })
    await app.hear()
    app = await boot(two, 180)
    await app.hear()
    expect(app.held(GLOWCORE)).toBe(4)
    app = await boot(one, 240)
    await shows(app, air, 0)
    await app.hear()
    expect(app.held(GLOWCORE)).toBe(4)
  }, 120_000)

  it('a missile strike: the one that comes loose is given when the answer is in, once, the destroyed one never', async () => {
    const { air, ground } = await seenOnTwo()
    let app = await boot(two, 120, null, true)
    await shows(app, air, GLOWCORE); await shows(app, ground, GLOWCORE)
    const had = app.held(GLOWCORE)
    const hit = app.T().strike([{ at: air, loose: true }, { at: ground, loose: false }])
    expect(hit.map((d) => d.id)).toEqual([GLOWCORE, GLOWCORE])
    // No drop yet for the loose one: whether it is yours is not known.
    expect(hit.filter((d) => d.loose).map((d) => d.carry)).toEqual([0])
    await app.settle()
    expect(app.held(GLOWCORE)).toBe(had)
    await app.hear()
    await vi.waitFor(() => expect(app.held(GLOWCORE)).toBe(had + 1), { timeout: 20_000 })
    await app.send(); await app.hear()
    expect([app.w.blockCs(...air), app.w.blockCs(...ground), app.held(GLOWCORE)]).toEqual([0, 0, had + 1])
    for (const [disk, t] of [[one, 180], [two, 240]] as const) {
      app = await boot(disk, t)
      await shows(app, air, 0); await shows(app, ground, 0)
      await app.hear()
      expect([app.held(GLOWCORE), mine(app, air), mine(app, ground)]).toEqual([had + 1, false, false])
    }
  }, 180_000)

  it('mined in one tab, then in another: gone in both at once, and given once', async () => {
    const { air } = await seenOnTwo()
    // Something this device shared there earlier.
    let app = await boot(two, 80)
    await app.hear()
    mine(app, cells(app).ground)
    const a = await boot(two, 120, null, true), closeA = shut!
    shut = null
    const b = await boot(two, 121, null, true)
    await shows(a, air, GLOWCORE); await shows(b, air, GLOWCORE)
    const had = a.held(GLOWCORE)
    expect(mine(a, air)).toBe(true)
    for (const x of [b, a]) { await vi.waitFor(() => expect(x.w.blockCs(...air)).toBe(0), { timeout: 5_000 }); await x.settle(); expect(mine(x, air)).toBe(false) }
    for (let i = 0; i < 2; i++) { await a.hear(); await a.send(); await b.hear(); await b.send() }
    await closeA()
    for (const [disk, t] of [[one, 180], [two, 240]] as const) {
      app = await boot(disk, t)
      await app.hear()
      expect([app.w.blockCs(...air), app.held(GLOWCORE)]).toEqual([0, had + 1])
    }
  }, 180_000)

  it('it is still owed after a reload, whatever the other device did meanwhile', async () => {
    let { app, air } = await early()
    app = await boot(one, 180)
    await app.hear()
    await shows(app, air, GLOWCORE)
    expect(mine(app, cells(app).ground)).toBe(true)
    app = await boot(two, 200, null, true)
    await app.settle()
    expect([app.held(GLOWCORE), app.w.blockCs(...air)]).toEqual([3, 0])
    app = await boot(two, 240)
    await app.hear()
    await vi.waitFor(() => expect(app.held(GLOWCORE)).toBe(4), { timeout: 20_000 })
    app = await boot(two, 300)
    await app.hear()
    expect(app.held(GLOWCORE)).toBe(4)
  }, 120_000)

  it('no answer, and an answer before the key is checked, settle nothing; an answer with nothing new does', async () => {
    const { app } = await early()
    // Asked again, and again no answer.
    await app.share.readNear(true); await app.settle(); await app.send()
    expect([app.held(GLOWCORE), app.share.chunkRead(app.key)]).toEqual([3, false])
    // It answers, but not on whose key it is.
    h.state.unchecked = true
    await app.hear()
    expect([app.held(GLOWCORE), app.share.chunkRead(app.key)]).toEqual([3, true])
    // The key is asked after again half a minute later.
    h.state.unchecked = false
    h.state.ahead += 60
    await app.hear()
    await vi.waitFor(() => expect(app.held(GLOWCORE)).toBe(4), { timeout: 20_000 })
  }, 120_000)

  it('one the other device had mined meanwhile is not', async () => {
    const { air } = await seenOnTwo()
    let app = await boot(one, 120)
    expect(mine(app, air)).toBe(true)
    expect(app.held(GLOWCORE)).toBe(4)
    app = await boot(two, 180, null, true)
    await shows(app, air, GLOWCORE)
    expect(mine(app, air)).toBe(true)
    await app.settle()
    expect(app.held(GLOWCORE)).toBe(4)
    await app.hear()
    await app.send()
    await app.hear()
    expect(app.held(GLOWCORE)).toBe(4)
  }, 120_000)
})

it.each([['Glowcore', GLOWCORE], ['Hullplate', HULLPLATE]])('a visit whose storage does not open: %s', async (_, id) => {
  let { app, air } = await build(id)
  await app.send()
  app = await boot(one, 60, null, false, 0n, false)
  mine(app, air)
  await app.settle()
  // Your own block, seen from the relay: in the bag at once, for this visit, which keeps nothing.
  expect(app.held(id)).toBe(4)
  app = await boot(one, 200)
  await app.hear(); await app.send(); await app.hear()
  // As before that visit: the block stands, and is not in the bag as well.
  expect([app.w.blockCs(...air), app.held(id)]).toEqual([id, 3])
  expect(mine(app, air)).toBe(true)
  await app.settle(); await app.send()
  expect(app.held(id)).toBe(4)
  // Given once and gone, on your other device and on this one again.
  for (const [disk, t] of [[two, 260], [one, 320]] as const) {
    app = await boot(disk, t)
    await app.hear()
    await shows(app, air, 0)
    expect([app.held(id), mine(app, air)]).toEqual([4, false])
  }
}, 170_000)

it('a visit whose storage does not open: all of the bag placed there is seen by nobody, and none of it is left over', async () => {
  let { app, air, ground } = await build(GLOWCORE)
  await app.send()
  const layers = (): string => h.events.filter((e) => e.kind === 33339).map((e) => e.id).join()
  const was = layers()
  expect(was).not.toBe('')
  app = await boot(one, 60, null, false, 0n, false)
  await shows(app, air, GLOWCORE)
  expect(mine(app, air)).toBe(true)
  expect(app.held(GLOWCORE)).toBe(4)
  const placed: Cell[] = []
  for (let i = 0; i < 4; i++) { const cell = cells(app).air; used.add(`${cell}`); place(app, cell, GLOWCORE); placed.push(cell) }
  expect(app.held(GLOWCORE)).toBe(0)
  await app.send(); await app.hear(); await app.send()
  expect(layers()).toBe(was)
  // Five in all, on either device: two standing where they were built, three in the bag.
  for (const [disk, t] of [[two, 120], [one, 180], [two, 240]] as const) {
    app = await boot(disk, t)
    await app.hear(); await app.send(); await app.hear()
    await shows(app, air, GLOWCORE); await shows(app, ground, GLOWCORE)
    expect([app.held(GLOWCORE), placed.map((c) => app.w.blockCs(...c))]).toEqual([3, [0, 0, 0, 0]])
  }
}, 170_000)

it.each([['the relay has answered', false], ['before it has', true]])('two tabs of the other device mine one block, %s', async (_, silent) => {
  const { air } = await seenOnTwo()
  const a = await boot(two, 120, null, silent), closeA = shut!
  shut = null
  const b = await boot(two, 121, null, silent)
  await shows(a, air, GLOWCORE); await shows(b, air, GLOWCORE)
  expect([mine(a, air), mine(b, air)]).toEqual([true, true])
  await a.settle(); await b.settle()
  await a.hear(); await b.hear(); await a.send(); await b.send()
  await closeA(); await shut!(); shut = null
  const app = await boot(two, 300)
  await app.hear()
  expect([app.w.blockCs(...air), app.held(GLOWCORE)]).toEqual([0, 4])
}, 170_000)

it('given on one device, while the other was away and built something else in that cell', async () => {
  const { air } = await build(GLOWCORE)
  await shut!(); shut = null
  const before = now()
  let app = await boot(two, 60)
  await shows(app, air, GLOWCORE)
  mine(app, air)
  expect(app.held(GLOWCORE)).toBe(4)
  await shut!(); shut = null
  // Device one, no relay for a day: it takes its own block out and puts another there.
  app = await boot(one, 3600, before, true)
  await shows(app, air, GLOWCORE)
  mine(app, air)
  const had = app.held(GRIDSTONE)
  app.T().carry(GRIDSTONE, 5)
  place(app, air, GRIDSTONE)
  // Back on the relay: what it built stays, and is its own still.
  app = await boot(one, 86_400)
  await app.hear()
  expect(app.w.blockCs(...air)).toBe(GRIDSTONE)
  await app.send()
  app = await boot(two, 86_500)
  await shows(app, air, GRIDSTONE)
  await app.hear()
  expect(mine(app, air)).toBe(true)
  expect(app.held(GRIDSTONE)).toBe(had + 5)
  app = await boot(one, 86_600)
  await shows(app, air, 0)
  expect(app.held(GRIDSTONE)).toBe(had + 5)
  expect(app.held(GLOWCORE)).toBeLessThanOrEqual(5)
}, 180_000)

it('two tabs take the same blocks, one of them more than one at once and refused: the others stand, and are given once', async () => {
  let app = await boot(one)
  app.T().carry(GLOWCORE, 5 - app.held(GLOWCORE))
  const at: Cell[] = []
  for (let i = 0; i < 3; i++) { const { air } = cells(app); used.add(`${air}`); at.push(air); place(app, air, GLOWCORE) }
  const a = await boot(two, 60), closeA = shut!
  shut = null
  const b = await boot(two, 61)
  await a.hear(); await b.hear()
  for (const c of at) { await shows(a, c, GLOWCORE); await shows(b, c, GLOWCORE) }
  expect(mine(a, at[0])).toBe(true)
  // A smash there, all or nothing, in the same moment.
  expect(b.T().clear(at)).toBe(null)
  for (const x of [a, b]) { await shows(x, at[0], 0); await shows(x, at[1], GLOWCORE); await shows(x, at[2], GLOWCORE) }
  for (let i = 0; i < 2; i++) { await b.hear(); await b.send(); await a.hear(); await a.send() }
  for (const x of [a, b]) expect(at.map((c) => x.w.blockCs(...c))).toEqual([0, GLOWCORE, GLOWCORE])
  await closeA()
  app = await boot(one, 180)
  await app.hear()
  await shows(app, at[0], 0)
  expect(at.map((c) => mine(app, c))).toEqual([false, true, true])
  expect(app.held(GLOWCORE)).toBe(5)
}, 180_000)

describe('storage takes nothing for a while', () => {
  const HOW = [['works', false], ['takes no change of a block', 'changes'], ['takes nothing', 'all']] as const
  /** Storage works again: what waited is stored, settled with the other device and shared. */
  async function back(app: App): Promise<void> {
    app.page.full = false
    await vi.waitFor(async () => {
      await app.hear(); await app.send()
      expect(app.T().waiting).toBe(0)
      expect(app.share.useShare.getState().words).toBe('Shared with everyone here.')
    }, { timeout: 40_000, interval: 500 })
    await app.hear(); await app.send()
  }

  it.each(HOW)('both built in one cell before either heard, storage %s: the later one stands, the other comes to the bag once', async (_, full) => {
    let app = await boot(one)
    const { air } = cells(app)
    used.add(`${air}`)
    app.T().carry(GENESIS, 1)
    const before = now()
    place(app, air, GENESIS)
    app = await boot(two, 60, before)
    app.T().carry(GLOWCORE, 1 - app.held(GLOWCORE))
    app.page.full = full
    place(app, air, GLOWCORE)
    // Now it hears of the other.
    h.state.only = null
    for (let i = 0; i < 3; i++) { await app.hear(); await app.send() }
    await back(app)
    expect([app.w.blockCs(...air), app.held(GENESIS), app.held(GLOWCORE)]).toEqual([GLOWCORE, 1, 0])
    for (const [disk, t] of [[one, 300], [two, 400], [one, 500]] as const) {
      app = await boot(disk, t)
      await app.hear(); await app.send(); await app.hear()
      expect([app.w.blockCs(...air), app.held(GENESIS), app.held(GLOWCORE)]).toEqual([GLOWCORE, 1, 0])
    }
  }, 180_000)

  it.each(HOW)('both dug one cell and one built in it, storage %s: what was built stands, and is given once', async (_, full) => {
    let app = await boot(one)
    const { ground } = cells(app)
    used.add(`${ground}`)
    const before = now()
    expect(mine(app, ground)).toBe(true)
    app.T().carry(GENESIS, 1)
    place(app, ground, GENESIS)
    app = await boot(two, 60, before)
    app.page.full = full
    expect(mine(app, ground)).toBe(true)
    h.state.only = null
    for (let i = 0; i < 3; i++) { await app.hear(); await app.send() }
    await back(app)
    for (const [disk, t] of [[one, 300], [two, 400], [one, 500]] as const) {
      app = await boot(disk, t)
      await app.hear(); await app.send(); await app.hear()
      expect([app.w.blockCs(...ground), app.held(GENESIS)]).toEqual([GENESIS, 0])
    }
    expect(mine(app, ground)).toBe(true)
    expect(app.held(GENESIS)).toBe(1)
  }, 180_000)

  it.each([['shared there before', true], ['never shared there', false]])('shared while storage took nothing, over what the other device had just shared: both show the same afterwards, %s', async (_, earlier) => {
    let app = await boot(two)
    const at = cells(app).ground
    used.add(`${at}`)
    if (earlier) mine(app, cells(app).ground)
    app = await boot(one, 20)
    await app.hear()
    const before = now()
    mine(app, at)
    app.T().carry(GENESIS, 1)
    place(app, at, GENESIS)
    app = await boot(two, 60, before)
    await app.hear()
    app.page.full = 'all'
    expect(mine(app, at)).toBe(true)
    await app.send()
    expect(app.share.useShare.getState().words).toBe('Shared with everyone here.')
    // The hole is stored after all; what went out was not noted.
    app.page.full = false
    await vi.waitFor(() => expect(app.unstored()).toBe(0), { timeout: 40_000, interval: 200 })
    const seen: number[] = []
    for (const [disk, t] of [[two, 200], [one, 300], [two, 400], [one, 500]] as const) {
      app = await boot(disk, t)
      await app.hear(); await app.send(); await app.hear()
      seen.push(app.w.blockCs(...at))
    }
    expect(seen).toEqual([0, 0, 0, 0])
  }, 180_000)

  it('a charge in one tab, stored only after another tab had mined the block: its drop goes, one block in all', async () => {
    const { air } = await seenOnTwo()
    const a = await boot(two, 120), closeA = shut!
    shut = null
    const b = await boot(two, 121)
    await a.hear(); await b.hear()
    await shows(a, air, GLOWCORE); await shows(b, air, GLOWCORE)
    const had = a.held(GLOWCORE)
    a.page.full = 'changes'
    const taken = a.T().blast([air]), o = a.w.origin
    expect(taken.map((d) => d.carry)).toEqual([GLOWCORE])
    const drops = taken.map((d) => a.makeDrop(o.x + BigInt(d.at[0]), o.y + BigInt(d.at[1]), o.z + BigInt(d.at[2]), 0, d.carry, Date.now()))
    a.T().carry(GLOWCORE)
    a.quarry.takeBackTaken(a.session, taken, drops, [0])
    await a.settle()
    expect(mine(b, air)).toBe(true)
    await b.settle()
    a.page.full = false
    await vi.waitFor(() => expect(a.unstored()).toBe(0), { timeout: 40_000, interval: 200 })
    for (let i = 0; i < 2; i++) { await b.hear(); await b.send(); await a.hear(); await a.send() }
    await closeA()
    for (const [disk, t] of [[one, 200], [two, 300]] as const) {
      const app = await boot(disk, t)
      await app.hear()
      expect([app.w.blockCs(...air), app.held(GLOWCORE)]).toEqual([0, had + 1])
    }
  }, 180_000)

  it('built in one tab, mined in another and not stored yet, as the block your other device built there comes in: one of each in all', async () => {
    let app = await boot(two)
    mine(app, cells(app).ground)
    app = await boot(one, 20)
    await app.hear()
    const before = now(), { air } = cells(app)
    used.add(`${air}`)
    app.T().carry(GLOWCORE, 1)
    place(app, air, GLOWCORE)
    const a = await boot(two, 120, before), closeA = shut!
    shut = null
    const b = await boot(two, 121, before)
    await a.hear(); await b.hear()
    b.T().carry(GENESIS, 1)
    place(b, air, GENESIS)
    await shows(a, air, GENESIS)
    a.page.full = 'changes'
    expect(mine(a, air)).toBe(true)
    await a.settle()
    h.state.only = null
    for (let i = 0; i < 2; i++) { await b.hear(); await b.send(); await a.hear(); await a.send() }
    a.page.full = false
    await vi.waitFor(() => expect(a.unstored()).toBe(0), { timeout: 40_000, interval: 200 })
    for (let i = 0; i < 2; i++) { await a.hear(); await a.send(); await b.hear(); await b.send() }
    await closeA()
    for (const [disk, t] of [[one, 200], [two, 300], [one, 400]] as const) {
      app = await boot(disk, t)
      await app.hear(); await app.send(); await app.hear()
      const at = app.w.blockCs(...air)
      expect([app.held(GLOWCORE) + +(at === GLOWCORE), app.held(GENESIS) + +(at === GENESIS)]).toEqual([1, 1])
    }
  }, 180_000)

  it.each([['no change of a block', 'changes', false], ['no change of a block, the relay silent', 'changes', true], ['nothing', 'all', false]] as const)('%s: a block mined meanwhile is given once, and gone once it is stored', async (_, full, silent) => {
    const { air } = await seenOnTwo()
    let app = await boot(two, 120, null, silent)
    await shows(app, air, GLOWCORE)
    if (!silent) await app.hear()
    const had = app.held(GLOWCORE)
    app.page.full = full
    expect(mine(app, air)).toBe(true)
    for (let i = 0; i < 3; i++) {
      await app.hear(); await app.send()
      expect([app.w.blockCs(...air), mine(app, air)]).toEqual([0, false])
    }
    // Your other device is told only once it is stored.
    expect(app.T().waiting).toBeGreaterThan(0)
    app.page.full = false
    await vi.waitFor(() => expect(app.held(GLOWCORE)).toBe(had + 1), { timeout: 30_000, interval: 200 })
    await vi.waitFor(async () => { await app.hear(); await app.send(); expect(app.share.useShare.getState().words).toBe('Shared with everyone here.') }, { timeout: 30_000, interval: 500 })
    expect([app.w.blockCs(...air), app.held(GLOWCORE)]).toEqual([0, had + 1])
    for (const [disk, t] of [[one, 300], [two, 400]] as const) {
      app = await boot(disk, t)
      await app.hear()
      await shows(app, air, 0)
      expect([mine(app, air), app.held(GLOWCORE)]).toEqual([false, had + 1])
    }
  }, 180_000)
})

it('a charge and missiles over a border between chunks, blocks of both devices: each given once', async () => {
  const border = (app: App): Cell[] => {
    const at: Cell[] = []
    for (let x = 17; x < 33 && !at.length; x++) for (let y = 14; y < 24 && !at.length; y++) {
      const a: Cell = [x, y, 16], b: Cell = [x + 1, y, 16]
      if (app.w.locate(...a).slot?.key !== app.w.locate(...b).slot?.key && app.w.locate(...b).slot) at.push(a, b, [x, y + 1, 16], [x + 1, y + 1, 16])
    }
    return at
  }
  let app = await boot(one, 0, null, false, 10n)
  const at = border(app)
  expect(at).toHaveLength(4)
  for (const c of at) { const k = app.w.locate(...c).slot!.key; if (!app.w.slotByKey(k)?.surveyed) await app.T().survey(k) }
  for (const c of at) if (app.w.blockCs(...c) > 0) mine(app, c)
  app.T().carry(GLOWCORE, 8 - app.held(GLOWCORE))
  // Device one's, one in each chunk; then device two's beside them.
  place(app, at[0], GLOWCORE); place(app, at[1], GLOWCORE)
  app = await boot(two, 60, null, false, 10n)
  await shows(app, at[0], GLOWCORE); await shows(app, at[1], GLOWCORE)
  place(app, at[2], GLOWCORE); place(app, at[3], GLOWCORE)
  expect(app.held(GLOWCORE)).toBe(4)
  const drops = app.T().blast([at[0], at[1]])
  expect(drops.map((d) => d.carry)).toEqual([GLOWCORE, GLOWCORE])
  for (const d of drops) app.T().carry(d.carry)
  app = await boot(one, 120, null, false, 10n)
  await shows(app, at[0], 0); await shows(app, at[1], 0)
  await shows(app, at[2], GLOWCORE); await shows(app, at[3], GLOWCORE)
  expect(app.T().blast([at[0], at[1]])).toEqual([])
  // A missile: one comes loose, one is destroyed. Heard in both chunks first (before that: 'a missile strike' above).
  await app.hear()
  const hit = app.T().strike([{ at: at[2], loose: true }, { at: at[3], loose: false }])
  expect(hit).toHaveLength(2)
  expect(hit.filter((d) => d.loose).map((d) => d.carry)).toEqual([GLOWCORE])
  app.T().carry(GLOWCORE)
  expect(app.held(GLOWCORE)).toBe(7)
  app = await boot(two, 180, null, false, 10n)
  await shows(app, at[2], 0); await shows(app, at[3], 0)
  expect(app.T().blast(at)).toEqual([])
  expect(app.held(GLOWCORE)).toBe(7)
}, 180_000)

it('a build of one device smashed on the other: the blocks are used up and the prize given once, nothing to the bag', async () => {
  const { MATERIAL_RECIPES } = await import('../../lib/materials/materialRecipes')
  const { recipe } = MATERIAL_RECIPES.find((m) => m.cardId === 'game:hullplate')!, [w, tall, d] = recipe.size
  let app = await boot(one)
  const cellsOf: Cell[] = []
  for (let y = 19; y < 21 + tall; y++) for (let z = 15; z < 17 + d; z++) for (let x = 15; x < 17 + w; x++) if (app.w.blockCs(x, y, z) > 0) mine(app, [x, y, z])
  const need: Record<number, number> = {}
  for (const id of recipe.cells) if (id) need[id] = (need[id] ?? 0) + 1
  for (const [id, n] of Object.entries(need)) app.T().carry(Number(id), n + 2 - app.held(Number(id)))
  let i = 0
  for (let y = 0; y < tall; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) { const id = recipe.cells[i++]; if (id) { const c: Cell = [16 + x, 20 + y, 16 + z]; cellsOf.push(c); place(app, c, id) } }
  const bag = (): number[] => Object.keys(need).map((id) => app.held(Number(id)))
  const left = bag()
  app = await boot(two, 60)
  for (const c of cellsOf) await vi.waitFor(() => expect(app.w.blockCs(...c)).toBeGreaterThan(0), { timeout: 20_000 })
  const { useBlueprints } = await import('../useBlueprints'), { strike, takeToy } = await import('../../lib/blueprint/smashRun')
  await useBlueprints.getState().load(app.me)
  await strike(cellsOf[0], true)
  expect(useBlueprints.getState().toys).toHaveLength(1)
  expect(await takeToy(useBlueprints.getState().toys[0].rowKey)).toBe(true)
  expect(bag()).toEqual(left)
  expect(app.held(HULLPLATE)).toBe(8)
  app = await boot(one, 120)
  for (const c of cellsOf) await shows(app, c, 0)
  expect(cellsOf.map((c) => mine(app, c)).some(Boolean)).toBe(false)
  expect([bag(), app.held(HULLPLATE)]).toEqual([left, 8])
}, 180_000)

it.each([['on one device alone', false], ['with another device that builds there too', true]] as const)('mined, and the page closed the moment that is stored: the block is in the bag, %s', async (_, both) => {
  let app = await boot(two)
  const cell = cells(app).air
  used.add(`${cell}`)
  app.T().carry(GLOWCORE, 1)
  place(app, cell, GLOWCORE)
  if (both) {
    app = await boot(one, 20); await app.hear()
    expect(mine(app, cells(app).ground)).toBe(true)
  }
  app = await boot(two, 60); await app.hear()
  await shows(app, cell, GLOWCORE)
  // The synced count is kept elsewhere, after the bag: it never gets that far.
  const ls = new Map(two.ls)
  app.page.last = true
  expect(mine(app, cell)).toBe(true)
  await vi.waitFor(() => expect(app.page.full).toBe('all'), { timeout: 20_000 })
  await app.settle()
  ;(await import('../useTerrain')).setTerrainSession(null)
  ;(await import('../inventorySync')).resetInventorySync()
  shut = null
  two.ls = ls
  for (const [disk, t] of [[two, 120], ...(both ? [[one, 180], [two, 240]] as const : [])] as const) {
    app = await boot(disk, t); await app.hear()
    await vi.waitFor(() => expect([app.w.blockCs(...cell), app.held(GLOWCORE)]).toEqual([0, 1]), { timeout: 20_000 })
    expect(mine(app, cell)).toBe(false)
  }
}, 180_000)

it('two blocks mined at once, and the page closed when the first is stored: that one is in the bag, the other stands', async () => {
  let app = await boot(two)
  const one = cells(app).air
  used.add(`${one}`)
  const other = cells(app).air
  used.add(`${other}`)
  app.T().carry(GLOWCORE, 2)
  place(app, one, GLOWCORE); place(app, other, GLOWCORE)
  app = await boot(two, 60); await app.hear()
  await shows(app, one, GLOWCORE); await shows(app, other, GLOWCORE)
  // As above: the synced count never gets that far.
  const ls = new Map(two.ls)
  app.page.last = true
  expect([mine(app, one), mine(app, other)]).toEqual([true, true])
  await closedNow(app)
  two.ls = ls
  app = await boot(two, 120); await app.hear()
  await vi.waitFor(() => expect([app.w.blockCs(...one), app.w.blockCs(...other), app.held(GLOWCORE)]).toEqual([0, GLOWCORE, 1]), { timeout: 20_000 })
  expect(mine(app, other)).toBe(true)
  await app.settle()
  app = await boot(two, 180); await app.hear()
  expect([app.w.blockCs(...one), app.w.blockCs(...other), app.held(GLOWCORE)]).toEqual([0, 0, 2])
}, 180_000)

it('a block mined while storage takes nothing, then placed, and the page closed when both are stored: it stands, and the bag is empty', async () => {
  let app = await boot(two)
  const one = cells(app).air
  used.add(`${one}`)
  const other = cells(app).air
  used.add(`${other}`)
  app.T().carry(GLOWCORE, 1)
  place(app, one, GLOWCORE)
  app = await boot(two, 60); await app.hear()
  await shows(app, one, GLOWCORE)
  const ls = new Map(two.ls)
  app.page.full = 'all'
  expect(mine(app, one)).toBe(true)
  await app.settle()
  place(app, other, GLOWCORE)
  expect(app.held(GLOWCORE)).toBe(0)
  app.page.last = true
  app.page.full = false
  await closedNow(app)
  two.ls = ls
  app = await boot(two, 120); await app.hear()
  await vi.waitFor(() => expect([app.w.blockCs(...one), app.w.blockCs(...other), app.held(GLOWCORE)]).toEqual([0, GLOWCORE, 0]), { timeout: 20_000 })
}, 180_000)

it('a block placed, and the page closed the moment it is stored: it stands, and the bag is empty', async () => {
  let app = await boot(two)
  const { air } = cells(app)
  used.add(`${air}`)
  app.T().carry(GLOWCORE, 1); await app.settle()
  const ls = new Map(two.ls)
  app.page.last = true
  place(app, air, GLOWCORE)
  await closedNow(app)
  two.ls = ls
  app = await boot(two, 60); await app.hear()
  await vi.waitFor(() => expect([app.w.blockCs(...air), app.held(GLOWCORE)]).toEqual([GLOWCORE, 0]), { timeout: 20_000 })
}, 180_000)

it('drops picked up and a block mined at once, the page closed the moment the drops are stored: the block stands, the bag has the drops', async () => {
  let app = await boot(two)
  const { air } = cells(app)
  used.add(`${air}`)
  app.T().carry(GLOWCORE, 1); place(app, air, GLOWCORE); await app.settle()
  const { useQuarry } = await import('../useQuarry'), { makeDrop } = await import('../../lib/terrain/quarry'), o = app.w.origin, now = Date.now()
  const drop = (x: bigint, id: number): ReturnType<typeof makeDrop> => makeDrop(o.x + x, o.y + 25n, o.z + 15n, 0, id, now)
  useQuarry.getState().addLoose((await import('../useTerrain')).terrainSession!.owner, [drop(15n, HULLPLATE), drop(16n, GLOWCORE)])
  await app.settle()
  const ls = new Map(two.ls)
  app.page.last = 'drop'
  expect(useQuarry.getState().collectDrops(useQuarry.getState().drops)).toBe(2)
  expect(mine(app, air)).toBe(true)
  await closedNow(app)
  two.ls = ls
  app = await boot(two, 60); await app.hear()
  await vi.waitFor(() => expect([app.w.blockCs(...air), app.held(GLOWCORE), app.held(HULLPLATE)]).toEqual([GLOWCORE, 1, 1]), { timeout: 20_000 })
}, 180_000)

it('a block mined right after drops are picked up, and all of it stored: the bag has both', async () => {
  let app = await boot(two)
  const { air } = cells(app)
  used.add(`${air}`)
  app.T().carry(GLOWCORE, 1); place(app, air, GLOWCORE); await app.settle()
  const { useQuarry } = await import('../useQuarry'), { makeDrop } = await import('../../lib/terrain/quarry'), o = app.w.origin
  useQuarry.getState().addLoose((await import('../useTerrain')).terrainSession!.owner, [makeDrop(o.x + 15n, o.y + 25n, o.z + 15n, 0, HULLPLATE, Date.now())])
  await app.settle()
  const ls = new Map(two.ls)
  app.page.last = true
  useQuarry.getState().collectDrops(useQuarry.getState().drops)
  expect(mine(app, air)).toBe(true)
  await closedNow(app)
  two.ls = ls
  app = await boot(two, 60); await app.hear()
  await vi.waitFor(() => expect([app.w.blockCs(...air), app.held(GLOWCORE), app.held(HULLPLATE)]).toEqual([0, 1, 1]), { timeout: 20_000 })
}, 180_000)

it.each(['Quarry Charge', 'Quarry Charge+'])('a %s armed, and the page closed the moment it is stored: it is kept, and not in the bag', async (what) => {
  const plus = what === 'Quarry Charge+', count = (a: Awaited<ReturnType<typeof boot>>): number => (plus ? a.T().inventory.chargesPlus : a.T().inventory.charges) ?? 0
  let app = await boot(two)
  const { air } = cells(app), { QUARRY_ID, QUARRY_PLUS_ID, openTerrainDb, readCharges } = await import('../../lib/terrain/terrainDb'), id = plus ? QUARRY_PLUS_ID : QUARRY_ID
  if (plus) app.T().gainChargesPlus(1); else app.T().gainCharges(1)
  await app.settle()
  if (!app.T().inventory.hotbar.includes(id)) app.T().assignSlot(id, 7)
  app.T().selectSlot(app.T().inventory.hotbar.indexOf(id)); await app.settle()
  const ls = new Map(two.ls), me = (await import('../useTerrain')).terrainSession!.owner
  app.page.last = 'charge'
  expect(app.T().place(null, { cell: air, eye: null })).toBe(true)
  await closedNow(app)
  two.ls = ls
  ;(globalThis as { indexedDB: unknown }).indexedDB = two.idb
  const db = await openTerrainDb(), kept = await readCharges(db, me) as unknown[]
  db.close()
  app = await boot(two, 0)
  expect([kept.length, count(app)]).toEqual([1, 0])
  expect((kept as Array<{ kind?: string }>)[0].kind).toBe(plus ? 'plus' : undefined)
}, 180_000)

it.each([['mined', true], ['placed', false]] as const)('a block %s while storage takes nothing, and the page closed: all as it was', async (_, mined) => {
  let app = await boot(two)
  const { air } = cells(app)
  used.add(`${air}`)
  app.T().carry(GLOWCORE, 1)
  if (mined) place(app, air, GLOWCORE)
  app = await boot(two, 60); await app.hear()
  if (mined) await shows(app, air, GLOWCORE)
  app.page.full = 'all'
  if (mined) expect(mine(app, air)).toBe(true)
  else place(app, air, GLOWCORE)
  expect(app.held(GLOWCORE)).toBe(mined ? 1 : 0)
  await app.settle()
  await closedNow(app)
  app = await boot(two, 120); await app.hear()
  await vi.waitFor(() => expect([app.w.blockCs(...air), app.held(GLOWCORE)]).toEqual(mined ? [GLOWCORE, 0] : [0, 1]), { timeout: 20_000 })
}, 180_000)

it('a block mined and one of its kind placed before either is stored: the stored bag has neither', async () => {
  const { bagFor } = await import('../useTerrain'), { emptyInventory } = await import('../../lib/terrain/terrainDb')
  const change = (n: number): object => ({ state: 'waiting', bag: [GLOWCORE, n] })
  const s = { pending: new Map([['here', [change(1), change(-1)]]]) } as unknown as Parameters<typeof bagFor>[0]
  expect(bagFor(s, emptyInventory()).counts).toEqual({})
  const placedOnly = { pending: new Map([['here', [change(-1), change(-1)]]]) } as unknown as Parameters<typeof bagFor>[0]
  expect(bagFor(placedOnly, emptyInventory()).counts).toEqual({ [GLOWCORE]: 2 })
}, 180_000)

it('a drop picked up in one tab while storage takes nothing from it, then in another: one block in all', async () => {
  let app = await boot(two)
  const { makeDrop } = await import('../../lib/terrain/quarry'), o = app.w.origin
  ;(await import('../useQuarry')).useQuarry.getState().addLoose((await import('../useTerrain')).terrainSession!.owner, [makeDrop(o.x + 15n, o.y + 25n, o.z + 15n, 0, GLOWCORE, Date.now())])
  await app.settle()
  const a = await boot(two, 60), qa = (await import('../useQuarry')).useQuarry.getState, closeA = shut!
  await vi.waitFor(() => expect(qa().drops).toHaveLength(1), { timeout: 20_000 })
  shut = null
  app = await boot(two, 61)
  const qb = (await import('../useQuarry')).useQuarry.getState
  await vi.waitFor(() => expect(qb().drops).toHaveLength(1), { timeout: 20_000 })
  a.page.full = 'all'
  qa().collectDrops(qa().drops)
  await a.settle()
  qb().collectDrops(qb().drops)
  await vi.waitFor(() => expect(app.held(GLOWCORE)).toBe(1), { timeout: 20_000 })
  a.page.full = false
  await new Promise((r) => setTimeout(r, 6000))
  await closeA(); await shut!(); shut = null
  app = await boot(two, 120); await app.hear()
  expect([app.held(GLOWCORE), (await import('../useQuarry')).useQuarry.getState().drops.length]).toEqual([1, 0])
}, 180_000)

it.each([true, false])('a drop picked up while storage takes nothing, and the page closed (storage back first: %s): it is in the bag or still floats', async (back) => {
  let app = await boot(two)
  app.quarry.useQuarry.getState().addLoose(app.session.owner, [app.makeDrop(app.w.origin.x + 15n, app.w.origin.y + 25n, app.w.origin.z + 15n, 0, GLOWCORE, Date.now())])
  await app.settle()
  const had = app.held(GLOWCORE)
  app.page.full = 'all'
  expect(app.quarry.useQuarry.getState().collectDrops(app.quarry.useQuarry.getState().drops)).toBe(1)
  await app.settle()
  expect(app.held(GLOWCORE)).toBe(had + 1)
  if (back) { app.page.full = false; await new Promise((r) => setTimeout(r, 4500)); app.page.full = 'all' }
  await closedNow(app)
  app = await boot(two, 60); await app.hear()
  await vi.waitFor(() => expect([app.held(GLOWCORE), app.quarry.useQuarry.getState().drops.length]).toEqual(back ? [had + 1, 0] : [had, 1]), { timeout: 20_000 })
}, 180_000)

/** How many of a kind the stored bag has. */
const storedBag = (id: number): Promise<number> => new Promise((done, no) => {
  const q = two.idb.open('onosendai:terrain')
  q.onerror = () => no(q.error)
  q.onsuccess = () => { const all = q.result.transaction(['meta'], 'readonly').objectStore('meta').getAll(); all.onsuccess = () => { q.result.close(); done((all.result as Array<{ key: string; value: { counts: Record<string, number> } }>).find((r) => r.key.endsWith('|inventory'))!.value.counts[id] ?? 0) } }
})
/** To the other plane and back again: the field is made anew each time. */
async function toPlane(plane: 0 | 1): Promise<void> {
  const { useCyberspace } = await import('../useCyberspace'), t = await import('../useTerrain')
  useCyberspace.setState({ plane, headPlane: plane } as never)
  await t.syncTerrain()
  await vi.waitFor(() => expect([t.terrainSession?.plane, t.terrainSession?.kept]).toEqual([plane, 'ready']), { timeout: 20_000 })
  await new Promise((r) => setTimeout(r, 400))
}
it.each([['mined', true], ['mined', false], ['placed', true], ['placed', false], ['picked up', true], ['picked up', false]] as const)('a block %s while storage takes nothing, then plane after plane (storage back first: %s): the bag stays the same', async (what, back) => {
  let app = await boot(two)
  const { air } = cells(app)
  used.add(`${air}`)
  app.T().carry(GLOWCORE, 3 - app.held(GLOWCORE))
  if (what === 'mined') place(app, air, GLOWCORE)
  if (what === 'picked up') app.quarry.useQuarry.getState().addLoose(app.session.owner, [app.makeDrop(app.w.origin.x + 15n, app.w.origin.y + 25n, app.w.origin.z + 15n, 0, GLOWCORE, Date.now())])
  app = await boot(two, 60); await app.hear()
  if (what === 'mined') await shows(app, air, GLOWCORE)
  const floats = (): number => app.quarry.useQuarry.getState().drops.length
  if (what === 'picked up') await vi.waitFor(() => expect(floats()).toBe(1), { timeout: 20_000 })
  const had = app.held(GLOWCORE)
  app.page.full = 'all'
  if (what === 'mined') expect(mine(app, air)).toBe(true)
  else if (what === 'placed') place(app, air, GLOWCORE)
  else expect(app.quarry.useQuarry.getState().collectDrops(app.quarry.useQuarry.getState().drops)).toBe(1)
  await app.settle()
  const now = had + (what === 'placed' ? -1 : 1)
  expect(app.held(GLOWCORE)).toBe(now)
  if (back) app.page.full = false
  await toPlane(1)
  app.page.full = false
  // Stored as the field closed, or never: from then on it is one or the other, everywhere.
  const held = [app.held(GLOWCORE)]
  for (const plane of [0, 1, 0, 1, 0] as const) { await toPlane(plane); held.push(app.held(GLOWCORE)) }
  expect(held).toEqual(held.map(() => (back ? now : had)))
  const { terrainSession } = await import('../useTerrain')
  const stands = (): Promise<void> => vi.waitFor(() => expect(what === 'picked up' ? floats() : terrainSession!.world.blockCs(...air)).toBe(what === 'picked up' ? (back ? 0 : 1) : (what === 'mined') === back ? 0 : GLOWCORE), { timeout: 20_000 })
  await stands()
  app = await boot(two, 120); await app.hear()
  expect(app.held(GLOWCORE)).toBe(back ? now : had)
  if (what === 'picked up') await stands()
  else await vi.waitFor(() => expect(app.w.blockCs(...air)).toBe((what === 'mined') === back ? 0 : GLOWCORE), { timeout: 20_000 })
}, 180_000)

it('a drop picked up as the field opens, storage taking nothing any more: the bag stored just then is whole', async () => {
  const app = await boot(two)
  app.T().carry(GLOWCORE, 3 - app.held(GLOWCORE))
  app.quarry.useQuarry.getState().addLoose(app.session.owner, [app.makeDrop(app.w.origin.x + 15n, app.w.origin.y + 25n, app.w.origin.z + 15n, 0, GLOWCORE, Date.now())])
  await app.settle()
  await toPlane(1)
  const { quarryHooks } = await import('../quarryHooks'), drops = app.quarry.useQuarry.getState, had = app.held(GLOWCORE)
  // Something the stored bag does not know yet, so it is written as the field opens.
  await (await import('../inventorySync')).applyInventory(app.me, () => ({ add: { [HULLPLATE]: 1 }, spend: {}, compiler: false }), true)
  let took = -1
  quarryHooks.fieldReady.push(() => { if (took >= 0) return; app.page.full = 'all'; took = drops().collectDrops(drops().drops) })
  await toPlane(0)
  expect([took, app.held(GLOWCORE)]).toEqual([1, had + 1])
  expect(await storedBag(GLOWCORE)).toBe(had)
  // Saved again with storage back, the drop's own row still there: without it still.
  app.page.full = false
  app.T().carry(HULLPLATE, 1)
  await app.settle()
  expect(await storedBag(GLOWCORE)).toBe(had)
  app.page.full = 'all'
  await closedNow(app)
}, 180_000)

it('a drop picked up while storage takes nothing, of a kind overspent across your devices: it counts once', async () => {
  let app = await boot(two)
  app.quarry.useQuarry.getState().addLoose(app.session.owner, [app.makeDrop(app.w.origin.x + 15n, app.w.origin.y + 25n, app.w.origin.z + 15n, 0, GLOWCORE, Date.now())])
  const sync = await import('../inventorySync'), more = app.held(GLOWCORE) + 1
  await sync.applyInventory(app.me, () => ({ add: {}, spend: { [GLOWCORE]: more }, compiler: false }))
  await app.settle()
  expect(app.held(GLOWCORE)).toBe(0)
  app.page.full = 'all'
  expect(app.quarry.useQuarry.getState().collectDrops(app.quarry.useQuarry.getState().drops)).toBe(1)
  await app.settle()
  app.page.full = false
  app.T().carry(HULLPLATE, 1)
  await app.settle()
  app.page.full = 'all'
  await closedNow(app)
  app = await boot(two, 60); await app.hear()
  const q = app.quarry.useQuarry.getState
  await vi.waitFor(() => expect(q().drops).toHaveLength(1), { timeout: 20_000 })
  expect(q().collectDrops(q().drops)).toBe(1)
  await app.settle()
  // One short before, none short now, and none too many.
  expect(app.held(GLOWCORE)).toBe(0)
  app.T().carry(GLOWCORE, 1)
  expect(app.held(GLOWCORE)).toBe(1)
}, 180_000)

/** The page is gone once its last change is stored: nothing of it is written after. */
async function closedNow(app: App): Promise<void> {
  await vi.waitFor(() => expect(app.page.full).toBe('all'), { timeout: 20_000 })
  await app.settle()
  ;(await import('../useTerrain')).setTerrainSession(null)
  ;(await import('../inventorySync')).resetInventorySync()
  shut = null
}

/** What a box of ground holds, floats and carries, all kinds together: the same however it was dug, and whatever was stored of it. */
const whole = (app: App, box: readonly Cell[]): number => box.filter((c) => app.w.blockCs(...c) > 0).length
  + app.quarry.useQuarry.getState().drops.reduce((n, d) => n + (d.n ?? 1), 0) + Object.values(app.T().inventory.counts).reduce((n, c) => n + c, 0)
const CENTRE: Cell = [14, 8, 14]
/** A page with ground of its own round CENTRE, seen to be stored, and how a blast or missiles take it there. */
async function dug(how: 'a blast' | 'a big blast' | 'missiles', at = 60) {
  const app = await boot(two, at)
  await app.hear()
  const { blastCells, boxOf } = await import('../../lib/terrain/quarry'), size = boxOf({ kind: how === 'a big blast' ? 'plus' : 'charge' } as never)
  const box = (blastCells(CENTRE, size) as Cell[]).filter((c) => c.every((v) => v >= 0 && v < 32) && app.w.blockCs(...c) > 0)
  expect(box.length).toBeGreaterThan(9)
  const { strikeCells } = await import('../useSwarm')
  const q = app.quarry.useQuarry.getState
  return {
    app, box, q, had: whole(app, box),
    go: () => {
      if (how === 'missiles') strikeCells(app.session, box.map((c) => ({ at: c, loose: true })))
      else app.quarry.blastAt(app.session, CENTRE, size, { ...PLACE } as never)
      expect(box.filter((c) => app.w.blockCs(...c) > 0)).toEqual([])
    },
  }
}
/** Opened again: what stands, floats and is carried. */
async function after(box: readonly Cell[], at = 120) {
  const app = await boot(two, at)
  await app.hear()
  await app.settle()
  return { app, whole: whole(app, box), stands: box.filter((c) => app.w.blockCs(...c) > 0).length, floats: app.quarry.useQuarry.getState().drops.length }
}

describe.each(['missiles', 'a blast'] as const)('ground dug by %s', (how) => {
  it.each(['the page is closed', 'the plane changes'])('storage takes no change of a block, then %s: the ground is whole and nothing floats', async (then) => {
    const { app, box, had, go } = await dug(how)
    app.page.full = 'changes'
    go()
    await app.settle()
    if (then === 'the page is closed') { app.page.full = 'all'; await closedNow(app) }
    else {
      await toPlane(1)
      app.page.full = false
      await toPlane(0)
      expect(app.quarry.useQuarry.getState().drops).toEqual([])
    }
    const now = await after(box)
    expect([now.whole, now.stands, now.floats]).toEqual([had, box.length, 0])
  }, 180_000)

  it.each(['the page is hidden', 'a moment passes'])('picked up while storage takes nothing, storage back, %s and it is closed as the holes are stored: all of it is there', async (then) => {
    const { app, box, q, had, go } = await dug(how)
    app.page.full = 'all'
    go()
    q().collectDrops(q().drops)
    await app.settle()
    expect(whole(app, box)).toBe(had)
    app.page.full = false
    app.page.last = true
    if (then === 'the page is hidden') for (const f of h.state.hide) f()
    await closedNow(app)
    const now = await after(box)
    expect([now.whole, now.stands]).toEqual([had, 0])
  }, 180_000)

  it('picked up while storage takes no change of a block, and the page closed: nothing is there twice', async () => {
    const { app, box, q, had, go } = await dug(how)
    app.page.full = 'changes'
    go()
    q().collectDrops(q().drops)
    await app.settle()
    await new Promise((r) => setTimeout(r, 3000))
    app.page.full = 'all'
    await closedNow(app)
    const now = await after(box)
    expect([now.whole, now.stands]).toEqual([had, box.length])
  }, 180_000)

  it('picked up while storage takes nothing for a while: in the bag once it does, and gone from the ground', async () => {
    const { app, box, q, had, go } = await dug(how)
    app.page.full = 'all'
    go()
    q().collectDrops(q().drops)
    await app.settle()
    app.page.full = false
    await vi.waitFor(() => expect([app.unstored(), app.session.open?.size ?? 0]).toEqual([0, 0]), { timeout: 40_000, interval: 200 })
    expect([whole(app, box), q().drops.length]).toEqual([had, 0])
    app.page.full = 'all'
    await closedNow(app)
    const now = await after(box)
    expect([now.whole, now.stands, now.floats]).toEqual([had, 0, 0])
  }, 180_000)
})

// Not to be relied on for the order of things once a save is done: the fake database tells every listener of its end first
// and then whoever waits for the promise, a browser the promise's followers between two listeners (chunkStore.ts PutRows).
// Two tabs in a real browser show that.
it.each([['both at once', 'all'], ['the ground alone', 'changes']] as const)('a big blast picked up while storage takes nothing from its tab, another tab digging there meanwhile (%s): all of it once', async (_, full) => {
  const { app: a, box, q, had, go } = await dug('a big blast'), closeA = shut!
  shut = null
  const b = await boot(two, 61)
  await b.hear()
  a.page.full = full
  go()
  // More blocks than drops: some hold several.
  expect(q().drops.some((d) => (d.n ?? 1) > 1)).toBe(true)
  q().collectDrops(q().drops)
  await a.settle()
  let dugByB = 0
  for (let i = 0; i < box.length; i += 5) if (mine(b, box[i])) dugByB++
  expect(dugByB).toBeGreaterThan(100)
  await b.settle()
  a.page.full = false
  await vi.waitFor(() => expect([a.unstored(), a.session.open?.size ?? 0]).toEqual([0, 0]), { timeout: 60_000, interval: 200 })
  await closeA(); await shut!(); shut = null
  const now = await after(box)
  expect([now.whole, now.stands, now.floats]).toEqual([had, 0, 0])
}, 180_000)

it.each(['missiles', 'a blast', 'a big blast'] as const)('ground dug by %s where another tab was first, and picked up before that is known: all of it once', async (how) => {
  const { app: a, box, q, had, go } = await dug(how), closeA = shut!
  shut = null
  const b = await boot(two, 61)
  await b.hear()
  h.state.slow = 1000
  for (let i = 0; i < 5; i++) expect(mine(b, box[i])).toBe(true)
  go()
  expect(q().collectDrops(q().drops)).toBe(box.length)
  await new Promise((r) => setTimeout(r, 1500))
  h.state.slow = 0
  await vi.waitFor(() => expect([a.unstored(), b.unstored(), a.session.open?.size ?? 0]).toEqual([0, 0, 0]), { timeout: 40_000, interval: 200 })
  // With its own pickup recorded, this tab shows what the device has: the other tab's five are among them, once its
  // bag has caught up with the device's (it does so after its changes are stored, not with them).
  await vi.waitFor(() => expect(whole(a, box)).toBe(had), { timeout: 10_000, interval: 200 })
  await closeA(); await shut!(); shut = null
  const now = await after(box)
  expect([now.whole, now.stands, now.floats]).toEqual([had, 0, 0])
}, 180_000)

it('a smash gives blocks back where a big blast is not stored yet and another tab was first at some of it: all of it once', async () => {
  const { app: a, box, q, had, go } = await dug('a big blast'), closeA = shut!
  shut = null
  const b = await boot(two, 61)
  await b.hear()
  let dugByB = 0
  for (let i = 0; i < box.length; i += 7) if (mine(b, box[i])) dugByB++
  expect(dugByB).toBeGreaterThan(20)
  go()
  const far = q().drops.filter((d) => Number(BigInt(d.y) - a.w.origin.y) < 6)
  expect(far.length).toBeGreaterThan(20)
  const o = a.w.origin
  a.quarry.floatReturns(a.session.owner, far.map((d) => a.makeDrop(BigInt(d.x), BigInt(d.y), BigInt(d.z), 0, d.id, Date.now())), { x: o.x + 14n, y: o.y + 3n, z: o.z + 14n, plane: 0 })
  await a.settle(); await b.settle()
  await vi.waitFor(() => expect([a.unstored(), b.unstored(), a.session.open?.size ?? 0]).toEqual([0, 0, 0]), { timeout: 40_000, interval: 200 })
  await closeA(); await shut!(); shut = null
  const now = await after(box)
  expect([now.whole, now.stands]).toEqual([had + far.length, 0])
}, 180_000)

it.each([['at once', 0, 0, false], ['at once', 0, 0, true], ['before its pickup is stored', 200, 1000, false], ['before its pickup is stored', 200, 1000, true], ['as its pickup is being stored', 200, -1000, true], ['once its pickup is stored', 1500, 0, true]] as const)('what a smash gave back is picked up, and taken back again %s (after %i ms, storage %i ms slow, some in the bag: %s): none of it is left', async (_, ms, slow, rich) => {
  let app = await boot(two)
  if (rich) app.T().carry(GLOWCORE, 50)
  await app.settle()
  const had = app.held(GLOWCORE), o = app.w.origin, q = app.quarry.useQuarry.getState
  const drops = [0n, 1n, 2n].map((i) => app.makeDrop(o.x + 14n + i, o.y + 25n, o.z + 14n, 0, GLOWCORE, Date.now()))
  h.state.slow = slow
  app.quarry.floatReturns(app.session.owner, drops, { x: o.x + 14n, y: o.y + 25n, z: o.z + 14n, plane: 0 })
  q().collectDrops(q().drops.filter((d) => drops.includes(d)))
  await new Promise((r) => setTimeout(r, ms))
  app.quarry.takeBack(app.session, drops)
  await new Promise((r) => setTimeout(r, 1500))
  expect([app.held(GLOWCORE), q().drops.length]).toEqual([had, 0])
  app = await boot(two, 60); await app.hear()
  expect([app.held(GLOWCORE), app.quarry.useQuarry.getState().drops.length]).toEqual([had, 0])
}, 180_000)

describe('CLEAN SWEEP on two devices', () => {
  /** The sweeps heard on the device booted last, from its first moment. */
  let sweeps: string[] = []
  beforeEach(() => { onBoot = async () => { sweeps = []; (await import('../miningStats')).onMining((ev) => { if (ev.type === 'sweep') sweeps.push(ev.chunk) }) } })
  afterEach(() => { onBoot = null })
  /** The cells of a chunk that still show their ground block, as cs offsets. */
  const groundShown = (app: App): Cell[] => {
    const slot = app.w.slotByKey(app.key)!
    const [ox, oy, oz] = slot.off, out: Cell[] = []
    for (let c = 0; c < slot.generated!.length; c++) if (slot.blocks![c] !== 0 && slot.blocks![c] === slot.generated![c]) out.push([32 * ox + (c & 31), 32 * oy + (c >> 10), 32 * oz + ((c >> 5) & 31)])
    return out
  }

  it('dug on both, the last block taken on the other: counted there, and never again here', async () => {
    // Where the ground is thin (the generate mock above).
    const east = 0x10000n
    let app = await boot(one, 0, null, false, east)
    expect(groundShown(app).length).toBeLessThan(600)
    const first = groundShown(app)[0]
    expect(mine(app, first)).toBe(true)
    app = await boot(two, 60, null, false, east)
    await app.hear()
    await shows(app, first, 0)
    // The rest, to the last block, smashed on the second device: its sweep.
    expect(app.T().clear(groundShown(app))).toBeNull()
    expect(sweeps).toEqual([app.key])
    app = await boot(one, 120, null, false, east)
    await app.hear()
    // Nothing of the ground stands here either, the second device's holes drawn over this one's own.
    await vi.waitFor(() => expect(groundShown(app)).toHaveLength(0), { timeout: 20_000 })
    await app.hear()
    expect(sweeps).toEqual([])
  }, 180_000)
})
