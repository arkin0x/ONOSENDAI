/**
 * salvageReturns.test.ts: what Salvage brings back, where a smash can go wrong (review of #1413): a refused smash
 * changes nothing at all, an identity switched away from or a page closed while the answer is worked out loses
 * nothing, a big smash floats few blocks that stand for many, and of two tabs one picks a drop up. TERRAIN's real
 * smash and pickup; IndexedDB is fake-indexeddb, the relay is mocked, and a tab is the app's modules loaded afresh.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
/** Chunks others surveyed for you. */
const host = vi.hoisted(() => ({
  shown: new Set<string>(),
  /** Asked before the terrain database opens: throws, or answers late. Null: it opens. */
  open: null as ((ms?: number) => Promise<void>) | null,
  /** The field's first read fails. */
  noRead: false,
  /** Relays answer once this does, and a build's key is made once it does: the smash has its answer no sooner. */
  asked: null as Promise<void> | null,
  /** Called the moment a smash's answer is written down (its note gone), before anything else of its page runs. */
  settled: null as (() => void) | null,
  /** Called the moment a write of blocks has landed, before anything asked for after it. */
  landed: null as (() => void) | null,
  /** Returns float in storage only once this does. */
  floats: null as Promise<void> | null,
}))
// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
vi.mock('../../hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../hammer/hammerRules')>()), takeRule: () => 'take' }))
vi.mock('../../blueprint/keyClient', async (orig) => {
  const real = await orig<typeof import('../../blueprint/keyClient')>()
  return { ...real, keyOf: async (...a: Parameters<typeof real.keyOf>) => { await host.asked; return real.keyOf(...a) } }
})
vi.mock('../../relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => { await host.asked; return [] }),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../../store/terrainShare', async (orig) => {
  const real = await orig<typeof import('../../../store/terrainShare')>()
  return { ...real, surveyedForYou: (k: string) => host.shown.has(k) || real.surveyedForYou(k) }
})

vi.mock('../../terrain/chunkStore', async (orig) => {
  const real = await orig<typeof import('../../terrain/chunkStore')>()
  return { ...real, writeEdits: async (...a: Parameters<typeof real.writeEdits>) => { const kept = await real.writeEdits(...a); host.landed?.(); return kept } }
})
vi.mock('../../terrain/terrainDb', async (orig) => {
  const real = await orig<typeof import('../../terrain/terrainDb')>()
  return {
    ...real,
    openTerrainDb: async (ms?: number) => { await host.open?.(ms); return real.openTerrainDb(ms) },
    landDrops: async (...a: Parameters<typeof real.landDrops>) => { await host.floats; return real.landDrops(...a) },
    settleSmash: async (...a: Parameters<typeof real.settleSmash>) => { await real.settleSmash(...a); host.settled?.() },
    readOwner: async (...a: Parameters<typeof real.readOwner>) => { if (host.noRead) throw new Error('not read'); return real.readOwner(...a) },
  }
})

import { chunkKey, chunkOf } from '../../terrain/coords'
import { holdReturns, keepReturns, openTerrainDb, putSmash, readSmashes, SURVEYED, type SmashNote } from '../../terrain/terrainDb'
import { BLAST_SIDE, DROP_LIFE_MS, type Drop } from '../../terrain/quarry'
import { COMPILER_RECIPE } from '../../blueprint/recipes'
import { cellIndex } from '../../blueprint/format'
import { MATERIAL_RECIPES } from '../../materials/materialRecipes'
import { putBlocks } from '../../../store/__tests__/fixtures/putBlocks'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
/** The most a Quarry Charge leaves floating. */
const MOST = BLAST_SIDE ** 3
const settle = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms))
const blocksOf = (ds: readonly Drop[]): number => ds.reduce((n, d) => n + ((d as { n?: number }).n ?? 1), 0)

/** The app in a tab of its own: every module afresh, over the same storage. */
async function openTab(me: string, at = HEAD) {
  vi.resetModules()
  const { useCyberspace } = await import('../../../store/useCyberspace')
  const { useWalk } = await import('../../../store/useWalk')
  const terrain = await import('../../../store/useTerrain')
  const { blastAt, useQuarry } = await import('../../../store/useQuarry')
  const { useBlueprints } = await import('../../../store/useBlueprints')
  const { strike } = await import('../../blueprint/smashRun')
  const { foldStored } = await import('../../terrain/chunkStore')
  const T = () => terrain.useTerrain.getState()
  const as = (pubkey: string): void => {
    useCyberspace.setState({ identity: { pubkey, npub: '' }, position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false } as never)
    useBlueprints.setState({ owner: pubkey, loadedFor: pubkey, cards: [], toys: [] })
  }
  useWalk.setState({ gravity: false })
  as(me)
  await T().enter()
  await vi.waitFor(() => expect(terrain.fieldLoaded(terrain.terrainSession!)).toBe(true), { timeout: 5000 })
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrain.terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  return {
    T, as, strike, useBlueprints, terrain,
    field: () => terrain.terrainSession!,
    Q: () => useQuarry.getState(),
    drops: () => useQuarry.getState().drops,
    held: () => Object.values(T().inventory.counts).reduce((n, c) => n + c, 0),
    /** Move without leaving the field: `dx` gibsons along x from where the tab opened. */
    stand: (dx: number) => { const p = { ...at, x: at.x + BigInt(dx) }; useCyberspace.setState({ position: p, cursor: p }) },
    /** A Quarry Charge (or one of `side`) going off round `c`, placed from where the tab opened. */
    blast: (c: [number, number, number], side = BLAST_SIDE) => blastAt(terrain.terrainSession!, c, { side }, { ...at }),
    /** Salvage up to `tier` on the Compiler. */
    fit: (tier: number) => { T().gainCompiler(); for (let t = 1; t <= tier; t++) { T().gainSalvage(t as 1 | 2 | 3, `prize-${t}`); T().fitSalvage('compiler') } },
    /** Open air in a box, then these blocks of yours in it. */
    build: (lo: readonly number[], size: readonly number[], id: (x: number, y: number, z: number) => number) => {
      const s = terrain.terrainSession!
      const room: Array<[number, number, number]> = []
      for (let x = -1; x <= size[0]; x++) for (let y = -1; y <= size[1]; y++) for (let z = -1; z <= size[2]; z++) room.push([lo[0] + x, lo[1] + y, lo[2] + z])
      const put: Array<[number, number, number, number]> = []
      for (const c of room) {
        const p = [c[0] - lo[0], c[1] - lo[1], c[2] - lo[2]]
        const inside = p.every((v, a) => v >= 0 && v < size[a])
        put.push([c[0], c[1], c[2], inside ? id(p[0], p[1], p[2]) : 0])
      }
      putBlocks(s.db ? s : { ...s, db: kept }, foldStored, put)
      return [lo[0], lo[1], lo[2]] as [number, number, number]
    },
  }
}
type Tab = Awaited<ReturnType<typeof openTab>>
/** Three blocks in a row: a construction that compiles nothing. */
const small = (t: Tab, at: readonly number[] = [18, 14, 18]) => t.build(at, [4, 1, 1], () => 1)

/** The storage itself, for the blocks a field without it builds on: kept all the same, as every block on screen is or will be. */
let kept: IDBDatabase | null = null
let run = 0
let A = '', B = ''
let open: Tab[] = []
const tab = async (me = A, at = HEAD): Promise<Tab> => { const t = await openTab(me, at); open.push(t); return t }

// The app is loaded once before the first test, in time of its own: a test's limit is for what it tests. Each tab still
// loads a fresh copy.
beforeAll(async () => {
  await import('../../../store/useWalk')
  await import('../../../store/useQuarry')
  await import('../../../store/useBlueprints')
  await import('../../blueprint/smashRun')
}, 60_000)
beforeEach(async () => {
  kept = await (await vi.importActual<typeof import('../../terrain/terrainDb')>('../../terrain/terrainDb')).openTerrainDb()
  run++
  A = run.toString(16).padStart(64, 'e')
  B = run.toString(16).padStart(64, 'b')
  host.shown.clear()
  host.open = null; host.noRead = false; host.asked = null; host.settled = null; host.landed = null; host.floats = null
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  for (const t of open) if (t.T().active) await t.T().exit()
  open = []
  kept?.close()
})

/** Smashes of A's still marked as waiting for their answer. */
async function waiting(): Promise<number> { const db = await openTerrainDb(); try { return (await readSmashes(db, A)).length } finally { db.close() } }

describe('a refused smash changes nothing', () => {
  /** The chunk beside yours along x, someone else's: a row of blocks from yours into it. */
  function rowAcross(t: Tab, claimed = true): { hit: [number, number, number]; key: string } {
    const s = t.field()
    t.build([28, 16, 16], [4, 1, 1], () => 1)
    const slot = s.world.slotAtCs(32, 16, 16)!
    const ground = new Uint8Array(32 ** 3)
    for (const x of [0, 1, 2]) ground[x | (16 << 5) | (16 << 10)] = 1
    s.world.setBlocks(slot.key, ground, ground.slice())
    if (claimed) host.shown.add(slot.key)
    return { hit: [30, 16, 16], key: slot.key }
  }
  async function row(owner: string, key: string): Promise<unknown> {
    const db = await openTerrainDb()
    const out = await new Promise<unknown[]>((resolve) => { const r = db.transaction(SURVEYED, 'readonly').objectStore(SURVEYED).getAll(); r.onsuccess = () => resolve(r.result) })
    db.close()
    return (out as Array<{ owner: string; chunk: string }>).find((r) => r.owner === owner && r.chunk === key)
  }

  it('out of reach: the far chunk is not claimed, saved or shared', async () => {
    const t = await tab()
    t.fit(1)
    const { hit, key } = rowAcross(t)
    t.stand(-8)
    await t.strike(hit, false)
    expect(t.T().message).toMatch(/Too far/)
    expect(t.field().world.slotByKey(key)!.own).toBeFalsy()
    expect(t.field().surveyedKeys.has(key)).toBe(false)
    await settle()
    expect(await row(A, key)).toBeUndefined()
    expect(t.field().world.blockCs(...hit)).toBe(1)
    expect(t.drops()).toEqual([])
  }, 20_000)

  it('locked, claimed by a newer app: its saved claim stands as it was', async () => {
    const t = await tab()
    t.fit(1)
    const { hit, key } = rowAcross(t)
    const kept = { rowKey: `${A}|${key}`, owner: A, chunk: key, t: 5, revision: 99, surveyed: 5 }
    const db = await openTerrainDb()
    await new Promise<void>((resolve) => { const tx = db.transaction(SURVEYED, 'readwrite'); tx.objectStore(SURVEYED).put(kept); tx.oncomplete = () => resolve() })
    db.close()
    t.field().unknown.add(key)
    await t.strike(hit, false)
    expect(t.field().world.blockCs(...hit)).toBe(1)
    await settle()
    expect(await row(A, key)).toEqual(kept)
    expect(t.field().world.slotByKey(key)!.own).toBeFalsy()
  }, 20_000)

  it('one chunk nobody surveyed: the others are not claimed either', async () => {
    const t = await tab()
    const { hit, key } = rowAcross(t)
    const far = t.field().world.slotAtCs(32, 48, 16)!
    expect(t.T().clear([hit, [32, 16, 16], [32, 48, 16]])).toBe('Survey this chunk first.')
    expect(far.own).toBeFalsy()
    expect(t.field().world.slotByKey(key)!.own).toBeFalsy()
  }, 20_000)

  it('one that goes ahead claims the chunk it crosses into, as before, and brings its share back', async () => {
    const t = await tab()
    t.fit(3)
    const { hit, key } = rowAcross(t)
    await t.strike(hit, false)
    expect(t.field().world.slotByKey(key)!.own).toBeTruthy()
    expect(blocksOf(t.drops())).toBeGreaterThanOrEqual(5)
  }, 20_000)
})

describe('the answer to a construction still on its way', () => {
  it('another identity on screen by then: the returns are kept for the one that struck', async () => {
    const t = await tab()
    t.fit(3)
    const done = t.strike(small(t), false)
    t.as(B)
    await t.terrain.syncTerrain()
    expect(t.field().owner).toBe(B)
    await done
    await settle()
    expect(t.drops()).toEqual([])
    t.as(A)
    await t.terrain.syncTerrain()
    await vi.waitFor(() => expect(blocksOf(t.drops())).toBe(3), { timeout: 3000 })
  }, 20_000)

  /** Smashes of A's whose returns are written down and not floating yet. */
  async function heldReturns(): Promise<number> {
    const db = await openTerrainDb()
    const keys = await new Promise<IDBValidKey[]>((resolve) => { const r = db.transaction('meta', 'readonly').objectStore('meta').getAllKeys(IDBKeyRange.bound(`${A}|returns|`, `${A}|returns|\uffff`)); r.onsuccess = () => resolve(r.result) })
    db.close()
    return keys.length
  }
  /** The page gone: nothing it still does reaches storage. */
  const gone = (t: Tab): void => t.field().db!.close()
  /** Half a minute later: past how long returns wait for a page that may still be open. */
  const later = (): void => { const now = Date.now; vi.spyOn(Date, 'now').mockImplementation(() => now() + 30_000) }

  it('the page closed once it was answered, before they floated: they float there as it opens again, once', async () => {
    const t = await tab()
    t.fit(3)
    const closed = new Promise<void>((resolve) => { host.settled = () => { host.settled = null; gone(t); resolve() } })
    void t.strike(small(t), false)
    await closed
    expect(await waiting()).toBe(0)
    later()
    const again = await tab()
    await vi.waitFor(() => expect(blocksOf(again.drops())).toBe(3), { timeout: 5000 })
    const third = await tab()
    await vi.waitFor(() => expect(blocksOf(third.drops())).toBe(3), { timeout: 5000 })
  }, 20_000)

  it('the page closed before its answer: they wait for the page opened next to answer it, then float there, once', async () => {
    const t = await tab()
    t.fit(3)
    host.asked = new Promise(() => { /* never, on this page */ })
    void t.strike(small(t), false)
    await vi.waitFor(async () => expect(await waiting()).toBe(1), { timeout: 5000 })
    // Its returns were asked for in the same breath as its blocks: stored right after them.
    await vi.waitFor(async () => expect(await heldReturns()).toBe(1), { timeout: 5000 })
    gone(t)
    host.asked = null
    later()
    // The next look at what still waits comes 20 s on (useQuarry.ts RETURNS_WAIT_MS): here at once when it is let.
    const looks: Array<() => void> = []
    const timer = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms?: number, ...a: unknown[]) => { if (ms !== undefined && ms > 19_000 && ms <= 20_050) { looks.push(f); return 0 } return timer(f, ms, ...a) }) as never)
    const again = await tab()
    await vi.waitFor(() => expect(looks).toHaveLength(1), { timeout: 5000 })
    // Not answered yet: a prize may still take their place.
    expect(again.drops()).toEqual([])
    const { startSmashes } = await import('../../blueprint/smashRun')
    startSmashes()
    await vi.waitFor(async () => expect(await waiting()).toBe(0), { timeout: 5000 })
    looks[0]()
    await vi.waitFor(() => expect(blocksOf(again.drops())).toBe(3), { timeout: 5000 })
    const third = await tab()
    await vi.waitFor(() => expect(blocksOf(third.drops())).toBe(3), { timeout: 5000 })
  }, 20_000)

  it('a smash that compiled leaves nothing, not even for a page opened later', async () => {
    const t = await tab()
    t.fit(3)
    const at = t.build([18, 14, 18], COMPILER_RECIPE.size, (x, y, z) => COMPILER_RECIPE.cells[cellIndex(COMPILER_RECIPE.size, x, y, z)])
    const s = t.field()
    const first = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => [at[0] + x, at[1] + y, at[2]] as [number, number, number])).find((c) => s.world.blockCs(...c) !== 0)!
    await t.strike(first, false)
    expect(t.useBlueprints.getState().toys).toHaveLength(1)
    await settle()
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 30_000)
    const later = await tab()
    await settle()
    expect(later.drops()).toEqual([])
  }, 20_000)
})

describe('a big smash', () => {
  const N = 14, SHARE = 0.75
  const big = (t: Tab) => t.build([4, 4, 4], [N, N, N], (x, y, z) => [1, 9, 3][(x + y + z) % 3])

  it('floats no more than a Quarry Charge would, for every block it brings back; the next joins it; the bag gets them all', async () => {
    const t = await tab()
    t.fit(3)
    // Out of reach of what floats there: none of it flies to you.
    t.stand(-26)
    let all = 0
    let first = 0
    for (let i = 0; i < 3; i++) {
      await t.strike(big(t), false)
      all += N ** 3 * SHARE
      expect(t.drops().length).toBeLessThanOrEqual(MOST)
      expect(blocksOf(t.drops())).toBe(all)
      if (!first) first = Math.max(...t.drops().map((d) => d.expires))
    }
    // Joined, a stack has its ten minutes again.
    expect(Math.min(...t.drops().map((d) => d.expires))).toBeGreaterThan(first)
    expect(Math.max(...t.drops().map((d) => d.expires))).toBeLessThanOrEqual(Date.now() + DROP_LIFE_MS)
    await settle()
    // Kept as they float: another page finds the same. It opens out of reach too: which blocks come back is by chance,
    // so one opened where they float now and then stands in one, and picks it up.
    const other = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await vi.waitFor(() => expect(blocksOf(other.drops())).toBe(all), { timeout: 3000 })
    expect(other.drops()).toHaveLength(t.drops().length)
    const n = t.held()
    t.Q().collectDrops(t.drops())
    await settle()
    expect(t.held() - n).toBe(all)
    expect(t.drops()).toEqual([])
  }, 60_000)

  it('the next joins drops kept before, its storage opening late: each block floats once, and stays', async () => {
    const t = await tab()
    t.fit(3)
    t.stand(-26)
    await t.strike(big(t), false)
    const first = N ** 3 * SHARE
    await settle(300)
    // A field of its own whose storage is slow to open: what floated before floats on there.
    host.open = async () => { throw new Error('did not open in time') }
    const was = t.field()
    t.stand(2 ** 60)
    await t.terrain.syncTerrain()
    await settle()
    t.stand(0)
    await t.terrain.syncTerrain()
    await vi.waitFor(() => expect(t.field()).not.toBe(was), { timeout: 5000 })
    t.stand(-26)
    await vi.waitFor(() => expect(t.field().kept).toBe('memory'), { timeout: 5000 })
    const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
    if (!t.field().world.slotByKey(key)?.surveyed) await t.T().survey(key)
    await vi.waitFor(() => expect(t.field().world.slotByKey(key)?.blocks).toBeTruthy(), { timeout: 5000 })
    expect(blocksOf(t.drops())).toBe(first)
    await t.strike(big(t), false)
    expect(t.drops().length).toBeLessThanOrEqual(MOST)
    await settle()
    expect(blocksOf(t.drops())).toBe(2 * first)
    host.open = null
    // Storage answers now, as it does a page when it opens for something else (useTerrain.ts storageAnswers): the
    // field asks again at once, not after a wait that grew the longer storage stayed shut.
    t.terrain.storageAnswers()
    await vi.waitFor(() => expect(t.field().kept).toBe('ready'), { timeout: 20_000 })
    await settle(500)
    expect(blocksOf(t.drops())).toBe(2 * first)
    const other = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await vi.waitFor(() => expect(blocksOf(other.drops())).toBe(2 * first), { timeout: 5000 })
    const had = other.held()
    other.Q().collectDrops([...other.drops()])
    await vi.waitFor(() => expect(other.held() - had).toBe(2 * first), { timeout: 5000 })
    await settle(300)
    const after = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await settle(300)
    expect([blocksOf(after.drops()), after.held() - had]).toEqual([0, 2 * first])
    // The smash made while storage was shut went in late, as changes still to fold into the chunk's layer: thousands
    // of them, folded when the page closes. Closed here, in this case's own time, and folded whole.
    const s0 = t.field()
    expect(s0.pending.get(key)?.length).toBeGreaterThan(1000)
    await t.T().exit()
    expect(s0.pending.get(key)?.length ?? 0).toBe(0)
  }, 90_000)

  it('a small smash floats each block by itself', async () => {
    const t = await tab()
    t.fit(3)
    await t.strike(t.build([18, 14, 18], [4, 4, 4], () => 1), false)
    expect(blocksOf(t.drops())).toBe(48)
    expect(t.drops()).toHaveLength(48)
  }, 60_000)
})

describe('crafted materials in a smash that makes nothing', () => {
  const MADE = [...new Set(MATERIAL_RECIPES.map((m) => m.id))]
  const tally = (ds: readonly Drop[]): Record<number, number> => ds.reduce<Record<number, number>>((n, d) => ({ ...n, [d.id]: (n[d.id] ?? 0) + (d.n ?? 1) }), {})

  it.each([[1, 16], [2, 32], [3, 48]])('Salvage %i: %i of 64 come back as themselves, no kind more than was put in, and none counts as salvaged ground', async (tier, n) => {
    expect(MADE).toHaveLength(8)
    const t = await tab()
    t.fit(tier)
    t.stand(-26)
    const had = { ...t.T().inventory.counts }
    const put: Record<number, number> = {}
    const at = t.build([4, 4, 4], [4, 4, 4], (x, y, z) => { const id = MADE[(x + 4 * y + 16 * z) % MADE.length]; put[id] = (put[id] ?? 0) + 1; return id })
    await t.strike(at, false)
    expect(t.useBlueprints.getState().toys).toEqual([])
    const back = tally(t.drops())
    expect(Object.values(back).reduce((a, b) => a + b, 0)).toBe(n)
    for (const [id, k] of Object.entries(back)) expect(k, `material ${id}`).toBeLessThanOrEqual(put[Number(id)] ?? 0)
    await settle()
    t.Q().collectDrops([...t.drops()])
    await settle(200)
    const bag = (x: Tab): Record<number, number> => Object.fromEntries(MADE.map((id) => [id, (x.T().inventory.counts[id] ?? 0) - (had[id] ?? 0)]).filter(([, k]) => k))
    expect(bag(t)).toEqual(back)
    const { inventoryRecordFor } = await import('../../../store/inventorySync'), { salvageProgress } = await import('../salvage')
    expect(salvageProgress(inventoryRecordFor(A))).toEqual({ cells: 0, rooms: 0 })
    const later = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await settle(200)
    expect([later.drops(), bag(later)]).toEqual([[], back])
  }, 60_000)

  it('a material\'s recipe with one block wrong: the share of its own blocks, and no material; built right, nothing comes back', async () => {
    const t = await tab()
    t.fit(3)
    t.stand(-26)
    const { recipe, id: made } = MATERIAL_RECIPES[0]
    const [w, hh, d] = recipe.size
    const struck = async (wrong: boolean): Promise<Record<number, number>> => {
      const put: Record<number, number> = {}
      let first: [number, number, number] | null = null
      const lo = [6, 6, 6]
      t.build(lo, [w, hh, d], (x, y, z) => {
        let b = recipe.cells[cellIndex(recipe.size, x, y, z)]
        if (b && !first) { first = [lo[0] + x, lo[1] + y, lo[2] + z]; if (wrong) b = MADE[6] }
        if (b) put[b] = (put[b] ?? 0) + 1
        return b
      })
      await t.strike(first!, false)
      return put
    }
    const put = await struck(true)
    expect(t.useBlueprints.getState().toys).toEqual([])
    const back = tally(t.drops()), all = Object.values(put).reduce((a, b) => a + b, 0), got = Object.values(back).reduce((a, b) => a + b, 0)
    expect([Math.floor(all * 0.75), Math.ceil(all * 0.75)]).toContain(got)
    for (const [id, k] of Object.entries(back)) expect(k).toBeLessThanOrEqual(put[Number(id)] ?? 0)
    if (!put[made]) expect(back[made]).toBeUndefined()
    await settle()
    t.Q().collectDrops([...t.drops()])
    await settle(200)
    await struck(false)
    expect(t.useBlueprints.getState().toys).toHaveLength(1)
    expect(t.drops()).toEqual([])
  }, 60_000)
})

describe('storage too busy to answer at once', () => {
  /** Nothing else is written until the returned `free` is called: a transaction of its own kept going, as a long queue of saves is. */
  async function busy(): Promise<() => Promise<void>> {
    const db = await openTerrainDb()
    let on = true
    const over = new Promise<void>((resolve) => {
      const tx = db.transaction('meta', 'readwrite')
      const again = (): void => { tx.objectStore('meta').get('none').onsuccess = () => { if (on) again() } }
      again()
      tx.oncomplete = () => { db.close(); resolve() }
    })
    return () => { on = false; return over }
  }
  async function floating(): Promise<Tab> {
    const t = await tab()
    t.fit(3)
    t.stand(-26)
    await t.strike(t.build([4, 4, 4], [4, 4, 4], () => 1), false)
    expect(blocksOf(t.drops())).toBe(48)
    await settle()
    return t
  }

  it('what was picked up is seen where it was until it is in the bag, and none more sets off', async () => {
    const t = await floating()
    const { tickHoming, flights } = await import('../../../store/quarryHoming')
    const had = t.held()
    const free = await busy()
    const [first, rest] = [t.drops().slice(0, 40), t.drops().slice(40)]
    t.Q().collectDrops(first)
    expect(t.Q().landing).toEqual([])
    await vi.waitFor(() => expect(t.Q().landing).toEqual(first), 3000)
    expect(t.held()).toBe(had)
    // Among the rest, near enough to fly to you.
    const at = rest[0], o = t.field().world.origin
    const near = { x: Number(BigInt(at.x) - o.x) + 1, y: Number(BigInt(at.y) - o.y) + 1, z: Number(BigInt(at.z) - o.z) + 1 }
    tickHoming(Date.now(), false, near)
    expect(flights.size).toBe(0)
    await free()
    await vi.waitFor(() => expect(t.held()).toBe(had + 40), 5000)
    await vi.waitFor(() => expect(t.Q().landing).toEqual([]), 5000)
    expect(t.drops()).toEqual(rest)
    tickHoming(Date.now(), false, near)
    expect(flights.size).toBeGreaterThan(0)
  }, 60_000)

  it('left before then: they float there when it opens again, and none is in the bag', async () => {
    const t = await floating()
    const had = t.held()
    const free = await busy()
    t.Q().collectDrops([...t.drops()])
    await vi.waitFor(() => expect(blocksOf(t.Q().landing)).toBe(48), 3000)
    t.terrain.setTerrainSession(null)
    await free()
    const later = await tab()
    await vi.waitFor(() => expect(blocksOf(later.drops())).toBe(48), 5000)
    expect(later.held()).toBe(had)
  }, 60_000)

  it('an ordinary pickup never shows them again', async () => {
    const t = await floating()
    const { LAND_SHOW_MS, useQuarry } = await import('../../../store/useQuarry')
    let shown = 0
    const stop = useQuarry.subscribe((q) => { shown = Math.max(shown, q.landing.length) })
    const had = t.held()
    const at = performance.now()
    t.Q().collectDrops([...t.drops()])
    await vi.waitFor(() => expect(t.held()).toBe(had + 48), { timeout: 5000, interval: 5 })
    const took = performance.now() - at
    await settle(400)
    stop()
    // A test machine too busy for that is a busy storage too.
    if (took < LAND_SHOW_MS / 2) expect(shown).toBe(0)
    expect(t.Q().landing).toEqual([])
  }, 60_000)
})

describe('two tabs', () => {
  it('both reach for the same drops: each block is carried once, and what one took is gone for the other', async () => {
    const one = await tab()
    one.fit(3)
    await one.strike(one.build([18, 14, 18], [4, 4, 4], () => 1), false)
    await settle()
    const two = await tab()
    await vi.waitFor(() => expect(blocksOf(two.drops())).toBe(48), { timeout: 3000 })
    const before = one.held()
    one.Q().collectDrops(one.drops().slice(0, 30))
    two.Q().collectDrops([...two.drops()])
    await settle(200)
    one.Q().collectDrops([...one.drops()])
    await settle(200)
    const after = await tab()
    expect(after.drops()).toEqual([])
    expect(after.held() - before).toBe(48)
  }, 60_000)

  it('both reach for the same salvaged ground: each block counts once toward the next recipe, also after a reload', async () => {
    const { salvagedCells } = await import('../../terrain/quarry')
    const one = await tab()
    one.fit(3)
    one.stand(-26)
    // Natural ground, well inside.
    const w = one.field().world
    let at: [number, number, number] | null = null
    for (let y = 2; y < 24 && !at; y++) for (let z = 6; z < 26 && !at; z++) for (let x = 6; x < 26 && !at; x++) {
      let all = true
      for (let d = -1; d <= 1 && all; d++) all = w.naturalCs(x + d, y, z) && w.naturalCs(x, y + d, z) && w.naturalCs(x, y, z + d)
      if (all) at = [x, y, z]
    }
    expect(at).not.toBeNull()
    await one.strike(at!, false)
    const n = one.drops().flatMap(salvagedCells).length
    expect(n).toBeGreaterThan(3)
    await settle()
    const two = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await vi.waitFor(() => expect(two.drops().flatMap(salvagedCells)).toHaveLength(n), { timeout: 3000 })
    one.Q().collectDrops(one.drops().slice(0, Math.ceil(one.drops().length / 2)))
    two.Q().collectDrops([...two.drops()])
    await settle(200)
    one.Q().collectDrops([...one.drops()])
    await settle(300)
    const progress = async () => (await import('../salvage')).salvageProgress((await import('../../../store/inventorySync')).inventoryRecordFor(A)).cells
    expect(await progress()).toBe(n)
    const after = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await settle()
    expect(after.drops()).toEqual([])
    expect(await progress()).toBe(n)
  }, 60_000)

  it('a Quarry Charge on natural ground, its blocks picked up in both: each counts once toward the next recipe, also after a reload', async () => {
    const { salvagedCells } = await import('../../terrain/quarry')
    const one = await tab()
    one.T().gainCompiler()
    one.stand(-26)
    const w = one.field().world
    let at: [number, number, number] | null = null
    for (let y = 2; y < 24 && !at; y++) for (let z = 6; z < 26 && !at; z++) for (let x = 6; x < 26 && !at; x++) {
      let all = true
      for (let d = -1; d <= 1 && all; d++) all = w.naturalCs(x + d, y, z) && w.naturalCs(x, y + d, z) && w.naturalCs(x, y, z + d)
      if (all) at = [x, y, z]
    }
    expect(at).not.toBeNull()
    expect(one.blast(at!)).toBe(true)
    const n = blocksOf(one.drops())
    expect(one.drops().flatMap(salvagedCells)).toHaveLength(n)
    expect(n).toBeGreaterThan(3)
    await settle()
    const two = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await vi.waitFor(() => expect(two.drops().flatMap(salvagedCells)).toHaveLength(n), { timeout: 3000 })
    one.Q().collectDrops(one.drops().slice(0, Math.ceil(one.drops().length / 2)))
    two.Q().collectDrops([...two.drops()])
    await settle(200)
    one.Q().collectDrops([...one.drops()])
    await settle(300)
    const progress = async () => (await import('../salvage')).salvageProgress((await import('../../../store/inventorySync')).inventoryRecordFor(A)).cells
    expect(await progress()).toBe(n)
    const after = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await settle()
    expect(after.drops()).toEqual([])
    expect(await progress()).toBe(n)
  }, 60_000)

  it('a Quarry Charge on blocks you placed: still nothing counted after a reload', async () => {
    const { salvagedCells } = await import('../../terrain/quarry')
    const one = await tab()
    one.T().gainCompiler()
    one.stand(-26)
    // A kind the ground here never has: one the same as the ground under it is the refill the owner let count.
    const g = one.field().world.slotAtCs(4, 4, 4)!.generated!
    const id = [6, 10, 2, 3, 4, 5].find((k) => !g.includes(k))
    expect(id).toBeDefined()
    one.build([4, 4, 4], [BLAST_SIDE, BLAST_SIDE, BLAST_SIDE], () => id!)
    const h = BLAST_SIDE >> 1
    expect(one.blast([4 + h, 4 + h, 4 + h])).toBe(true)
    expect(blocksOf(one.drops())).toBe(BLAST_SIDE ** 3)
    expect(one.drops().flatMap(salvagedCells)).toEqual([])
    one.Q().collectDrops([...one.drops()])
    await settle(300)
    const after = await tab(A, { ...HEAD, x: HEAD.x - 26n })
    await settle()
    const { salvageProgress } = await import('../salvage'), { inventoryRecordFor } = await import('../../../store/inventorySync')
    expect(salvageProgress(inventoryRecordFor(A))).toEqual({ cells: 0, rooms: 0 })
    expect(after.drops()).toEqual([])
  }, 60_000)

  it('one joins blocks to a drop the other is holding: the pickup carries what is there', async () => {
    const one = await tab()
    one.fit(3)
    one.stand(-26)
    const big = () => one.build([4, 4, 4], [12, 12, 12], () => 1)
    await one.strike(big(), false)
    await settle()
    const two = await tab()
    await vi.waitFor(() => expect(blocksOf(two.drops())).toBe(1296), { timeout: 3000 })
    await one.strike(big(), false)
    await settle()
    two.Q().collectDrops([...two.drops()])
    one.Q().collectDrops([...one.drops()])
    await settle(300)
    const after = await tab()
    await settle()
    expect(after.held() + blocksOf(after.drops())).toBe(2592)
  }, 60_000)
})

describe('storage that comes late, or goes', () => {
  const shut = async (): Promise<void> => { throw new Error('did not open in time') }
  /** A tab whose field has no storage, out of reach of what will float. */
  async function without(how: 'late' | 'unread'): Promise<Tab> {
    if (how === 'late') host.open = shut; else host.noRead = true
    const t = await tab()
    expect(t.field().kept).toBe('memory')
    t.fit(3)
    t.stand(-26)
    return t
  }
  const smash = async (t: Tab, blocks = 48): Promise<void> => {
    await t.strike(t.build([4, 4, 4], [4, 4, 4], () => 1), false)
    expect(blocksOf(t.drops())).toBe(blocks)
  }
  /** Picked up whole, then the page opened again, and once more long after: `n` blocks in all, none twice. */
  async function once(t: Tab, had: number, n: number): Promise<void> {
    t.Q().collectDrops([...t.drops()])
    await vi.waitFor(() => expect(t.held()).toBe(had + n), { timeout: 5000 })
    await settle(200)
    expect(t.drops()).toEqual([])
    host.open = null; host.noRead = false
    const again = await tab()
    await settle(200)
    expect([blocksOf(again.drops()), again.held()]).toEqual([0, had + n])
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 30_000)
    const later = await tab()
    await settle(200)
    expect([blocksOf(later.drops()), later.held()]).toEqual([0, had + n])
  }

  it('opened too late for the field, there by the smash: picked up once, reloaded too', async () => {
    const t = await without('late')
    const had = t.held()
    host.open = null
    await smash(t)
    await settle()
    await once(t, had, 48)
  }, 60_000)

  it('its first read failed, there by the smash: picked up once, reloaded too', async () => {
    const t = await without('unread')
    const had = t.held()
    host.noRead = false
    await smash(t)
    await settle()
    await once(t, had, 48)
  }, 60_000)

  it('there only between the smash and the pickup: picked up once, reloaded too', async () => {
    const t = await without('late')
    const had = t.held()
    await smash(t)
    await settle()
    host.open = null
    await once(t, had, 48)
  }, 60_000)

  it('still opening at the pickup: the pickup waits for what is being written, and is one', async () => {
    const t = await without('late')
    const had = t.held()
    let free = (): void => {}
    const opens = new Promise<void>((r) => { free = r })
    host.open = () => opens
    await smash(t)
    t.Q().collectDrops([...t.drops()])
    await settle(200)
    expect(t.held()).toBe(had)
    free()
    await vi.waitFor(() => expect(t.held()).toBe(had + 48), { timeout: 5000 })
    await once(t, had, 48)
  }, 60_000)

  it('gone at the pickup: they float on, and are picked up once when it is there', async () => {
    // The field itself never has it, or it would keep what it has open.
    const t = await without('unread')
    const had = t.held()
    host.open = null
    await smash(t)
    await settle()
    host.open = shut
    t.Q().collectDrops([...t.drops()])
    await settle(200)
    expect([t.held(), blocksOf(t.drops())]).toEqual([had, 48])
    // Near enough to fly to you: not again and again while storage is gone, but once they have rested.
    const { tickHoming, flights } = await import('../../../store/quarryHoming')
    const at = t.drops()[0], o = t.field().world.origin
    const near = { x: Number(BigInt(at.x) - o.x) + 1, y: Number(BigInt(at.y) - o.y) + 1, z: Number(BigInt(at.z) - o.z) + 1 }
    tickHoming(Date.now(), false, near)
    expect(flights.size).toBe(0)
    t.Q().collectDrops([...t.drops()])
    expect(blocksOf(t.drops())).toBe(48)
    await settle(5_100)
    // Refused again: twice as long.
    t.Q().collectDrops([...t.drops()])
    expect(t.drops()).toEqual([])
    await vi.waitFor(() => expect(blocksOf(t.drops())).toBe(48), { timeout: 3000 })
    await settle(5_100)
    tickHoming(Date.now(), false, near)
    expect(flights.size).toBe(0)
    await settle(5_000)
    tickHoming(Date.now(), false, near)
    expect(flights.size).toBeGreaterThan(0)
    host.open = null
    await once(t, had, 48)
  }, 60_000)

  it('the field made again without it: what floated from before is picked up once', async () => {
    const t = await tab()
    t.fit(3)
    t.stand(-26)
    const had = t.held()
    await smash(t)
    await settle()
    host.open = shut
    t.terrain.setTerrainSession(null)
    await t.terrain.syncTerrain()
    await vi.waitFor(() => expect(t.field().kept).toBe('memory'), { timeout: 5000 })
    host.open = null
    expect(blocksOf(t.drops())).toBe(48)
    await once(t, had, 48)
  }, 60_000)

  it('there at the smash, gone at the answer: nothing is given twice, and nothing lost', async () => {
    const t = await without('late')
    const had = t.held()
    host.open = null
    const done = t.strike(t.build([4, 4, 4], [4, 4, 4], () => 1), false)
    await settle()
    host.open = shut
    await done
    t.Q().collectDrops([...t.drops()])
    await settle(200)
    const got = t.held() - had
    host.open = null
    // What came back is written with the blocks it came from, never before them: both are there once storage takes them.
    await vi.waitFor(() => expect(t.field().kept).toBe('ready'), { timeout: 20_000 })
    await settle(200)
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 30_000)
    const later = await tab()
    await vi.waitFor(() => expect(later.held() - had + blocksOf(later.drops())).toBe(48), { timeout: 3000 })
    expect(got + blocksOf(later.drops())).toBe(48)
  }, 60_000)
})

describe('an answer that takes longer than returns wait', () => {
  /**
   * The Compiler's recipe struck, its answer held until `free`: its key is made again for this smash and waits. (A prize
   * is stored, and the returns let go of, the moment the answer comes: an answer that comes at once leaves nothing to wait for.)
   */
  async function asking(): Promise<{ t: Tab; done: Promise<void>; free: () => void }> {
    const t = await tab()
    t.fit(3)
    t.stand(-26)
    let free = (): void => {}
    host.asked = new Promise<void>((r) => { free = r })
    ;(await import('../../blueprint/smash')).resetRecipeCache()
    const at = t.build([4, 4, 4], COMPILER_RECIPE.size, (x, y, z) => COMPILER_RECIPE.cells[cellIndex(COMPILER_RECIPE.size, x, y, z)])
    const s = t.field()
    const first = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => [at[0] + x, at[1] + y, at[2]] as [number, number, number])).find((c) => s.world.blockCs(...c) !== 0)!
    const done = t.strike(first, false)
    await settle()
    return { t, done, free }
  }
  const away = { ...HEAD, x: HEAD.x - 26n }

  it('another tab opened meanwhile takes none for left while this page waits', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { t, done, free } = await asking()
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 30_000)
    vi.advanceTimersByTime(6_000)
    await settle()
    const other = await tab(A, away)
    await settle(200)
    expect(other.drops()).toEqual([])
    free()
    await done
    expect(t.useBlueprints.getState().toys).toHaveLength(1)
    await settle()
    const later = await tab(A, away)
    await settle(200)
    expect(later.drops()).toEqual([])
  }, 60_000)

  it('it compiled, and storage is gone just then: forgotten once it is back, with no line of questions meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    host.noRead = true
    const { t, done, free } = await asking()
    expect(t.field().kept).toBe('memory')
    host.noRead = false
    let opened = 0
    let give = (): void => {}
    const hangs = new Promise<void>((r) => { give = r })
    // The field asks for its own meanwhile, with a longer wait: not counted.
    host.open = async (ms) => { if (ms === undefined) opened++; await hangs; throw new Error('did not open in time') }
    for (let i = 0; i < 12; i++) { vi.advanceTimersByTime(5_000); await settle(5) }
    free()
    await done
    expect(t.useBlueprints.getState().toys).toHaveLength(1)
    give()
    await settle(200)
    // One renewal, and the answer's own.
    expect(opened).toBe(2)
    host.open = null
    // Asked again a quarter of the wait later.
    await settle(5_300)
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 30_000)
    const later = await tab(A, away)
    await settle(200)
    expect(later.drops()).toEqual([])
  }, 60_000)

  it('this page asleep for long, and then it compiled: another tab never had them', async () => {
    const { t, done, free } = await asking()
    const now = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 30_000)
    const other = await tab(A, away)
    await settle(200)
    expect(other.drops()).toEqual([])
    const had = other.held()
    free()
    await done
    expect(t.useBlueprints.getState().toys).toHaveLength(1)
    await settle()
    other.Q().collectDrops([...other.drops()])
    await settle(200)
    expect([other.held(), other.drops()]).toEqual([had, []])
  }, 60_000)
})

describe('the page opened again right after a smash', () => {
  /** Web Locks, as every tab of one browser shares them. */
  const names = new Map<string, object>()
  /** How long the browser takes to give a name (ms). */
  let slow = 0
  /** What each tab has asked of storage and not had yet. */
  const asked = new Map<Tab, Set<IDBTransaction>>()
  beforeEach(() => {
    names.clear(); asked.clear(); slow = 0
    const request = async (name: string, _: unknown, got: (lock: object | null) => unknown): Promise<unknown> => {
      if (slow) await settle(slow)
      if (names.has(name)) return got(null)
      const mine = {}
      names.set(name, mine)
      try { return await got(mine) } finally { if (names.get(name) === mine) names.delete(name) }
    }
    vi.stubGlobal('navigator', { locks: { request } })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  async function page(): Promise<Tab> {
    const t = await tab(), db = t.field().db!, open = new Set<IDBTransaction>(), real = db.transaction.bind(db)
    asked.set(t, open)
    db.transaction = ((...a: Parameters<typeof real>) => {
      const tx = real(...a)
      open.add(tx)
      for (const end of ['complete', 'abort']) tx.addEventListener(end, () => open.delete(tx))
      return tx
    }) as typeof db.transaction
    return t
  }
  /** The page gone, the only one open: what storage had not finished for it is undone, and every name it held is free. */
  function gone(t: Tab): void {
    for (const tx of [...asked.get(t)!]) { try { tx.abort() } catch { /* ended just now */ } }
    t.field().db!.close()
    names.clear()
  }
  /** The app opened: its blueprints read, and what a page before it left looked at. */
  async function opened(): Promise<Tab> {
    const t = await page()
    await t.useBlueprints.getState().load(A)
    ;(await import('../../blueprint/smashRun')).startSmashes()
    return t
  }
  const rows = async (): Promise<string[]> => {
    const db = await openTerrainDb()
    const keys = await new Promise<IDBValidKey[]>((resolve) => { const r = db.transaction('meta', 'readonly').objectStore('meta').getAllKeys(); r.onsuccess = () => resolve(r.result) })
    db.close()
    return keys.map(String).filter((k) => k.startsWith(A) && /\|(returns|drop|smash)\|/.test(k)).map((k) => k.split('|')[1]).sort()
  }
  /** Three float on this page within a moment, far short of RETURNS_WAIT_MS, and three on one opened after it. */
  async function three(t: Tab): Promise<void> {
    await vi.waitFor(() => expect(blocksOf(t.drops())).toBe(3), { timeout: 5000 })
    await settle()
    expect(await rows()).toEqual(['drop', 'drop', 'drop'])
    expect(blocksOf((await opened()).drops())).toBe(3)
  }
  const never = (): Promise<void> => new Promise(() => {})
  /** Struck by a page that never has its answer, gone as soon as `when`. */
  async function left(build: (t: Tab) => [number, number, number], when: 'its blocks are written' | 'a moment later'): Promise<void> {
    const t = await page()
    t.fit(3)
    host.asked = never()
    ;(await import('../../blueprint/smash')).resetRecipeCache()
    const at = build(t)
    await settle()
    const written = new Promise<void>((resolve) => { host.landed = () => { host.landed = null; if (when === 'its blocks are written') gone(t); resolve() } })
    void t.strike(at, false)
    await written
    if (when === 'a moment later') { await settle(200); gone(t) }
    host.asked = null
  }
  const compiler = (t: Tab): [number, number, number] => {
    const at = t.build([18, 14, 18], COMPILER_RECIPE.size, (x, y, z) => COMPILER_RECIPE.cells[cellIndex(COMPILER_RECIPE.size, x, y, z)]), s = t.field()
    return [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => [at[0] + x, at[1] + y, at[2]] as [number, number, number])).find((c) => s.world.blockCs(...c) !== 0)!
  }

  it.each(['its blocks are written', 'a moment later'] as const)('closed before its answer, as soon as %s: they are there at once', async (when) => {
    await left(small, when)
    expect(await rows()).toEqual(['returns', 'smash'])
    const t = await opened()
    expect(t.field().world.blockCs(18, 14, 18)).toBe(0)
    await three(t)
  }, 30_000)

  it('closed before its answer, the names given only after the blocks are written: they are there at once', async () => {
    slow = 60
    await left(small, 'a moment later')
    expect(await rows()).toEqual(['returns', 'smash'])
    await three(await opened())
  }, 30_000)

  it('closed once answered, before they floated: they are there at once', async () => {
    const t = await page()
    t.fit(3)
    const closed = new Promise<void>((resolve) => { host.settled = () => { host.settled = null; gone(t); resolve() } })
    void t.strike(small(t), false)
    await closed
    await three(await opened())
  }, 30_000)

  it.each(['its blocks are written', 'a moment later'] as const)('closed as soon as %s, and it made something: the prize, and no blocks beside it', async (when) => {
    await left(compiler, when)
    expect(await rows()).toEqual(['returns', 'smash'])
    for (let i = 0; i < 2; i++) {
      const t = await opened()
      await vi.waitFor(() => expect(t.useBlueprints.getState().toys).toHaveLength(1), { timeout: 5000 })
      await settle(300)
      expect(t.drops()).toEqual([])
      expect(await rows()).toEqual([])
    }
  }, 30_000)

  it('another tab opened while this one waits takes none, however long it waits; answered, they are carried once', async () => {
    const t = await page()
    t.fit(3)
    let free = (): void => {}
    host.asked = new Promise<void>((r) => { free = r })
    const done = t.strike(small(t), false)
    await settle(200)
    const other = await opened()
    await settle(300)
    expect([other.drops(), await rows()]).toEqual([[], ['returns', 'smash']])
    let land = (): void => {}
    host.floats = new Promise<void>((r) => { land = r })
    free()
    await vi.waitFor(async () => expect(await waiting()).toBe(0), { timeout: 5000 })
    // Answered, and not floated yet: this page's to do.
    const third = await opened()
    await settle(200)
    expect([third.drops(), await rows()]).toEqual([[], ['returns']])
    land()
    await done
    await settle()
    expect(blocksOf(t.drops())).toBe(3)
    const last = await opened(), had = [t.held(), last.held()]
    expect(blocksOf(last.drops())).toBe(3)
    t.Q().collectDrops([...t.drops()]); last.Q().collectDrops([...last.drops()])
    await settle(300)
    expect(t.held() - had[0] + last.held() - had[1]).toBe(3)
    expect(await rows()).toEqual([])
  }, 30_000)

  it.each([['the mined block', 1], ['the smash too', 2]] as const)('a block mined and a build smashed at once, closed as soon as %s is stored: nothing of either is lost, and nothing is there twice', async (_, writes) => {
    const t = await page()
    t.fit(3)
    host.asked = never()
    ;(await import('../../blueprint/smash')).resetRecipeCache()
    const single = t.build([12, 16, 16], [1, 1, 1], () => 7), at = small(t), count = `onosendai:inventory:${A}`
    await settle()
    // The count kept beside the bag lands after it: here it never does.
    const had = t.T().inventory.counts[7] ?? 0, before = localStorage.getItem(count)
    let left: number = writes
    const closed = new Promise<void>((resolve) => { host.landed = () => { if (--left) return; host.landed = null; gone(t); resolve() } })
    expect(t.T().mine({ cell: single, normal: [0, 1, 0], distance: 1 })).toBe(true)
    void t.strike(at, false)
    await closed
    await settle(200)
    host.asked = null
    if (before === null) localStorage.removeItem(count)
    else localStorage.setItem(count, before)
    const next = await opened(), stands = (c: readonly number[]): number => next.field().world.blockCs(c[0], c[1], c[2])
    expect([(next.T().inventory.counts[7] ?? 0) - had, stands(single)]).toEqual([1, 0])
    expect([0, 1, 2].map((i) => stands([at[0] + i, at[1], at[2]]))).toEqual(writes === 1 ? [1, 1, 1] : [0, 0, 0])
    if (writes === 2) await three(next)
    else {
      await settle(300)
      expect([next.drops(), await rows()]).toEqual([[], []])
    }
  }, 30_000)

  it('two tabs opened together after it: carried once', async () => {
    await left(small, 'a moment later')
    const one = await page(), oneRun = await import('../../blueprint/smashRun'), two = await page(), twoRun = await import('../../blueprint/smashRun')
    await Promise.all([one, two].map((t) => t.useBlueprints.getState().load(A)))
    const had = [one.held(), two.held()]
    oneRun.startSmashes(); twoRun.startSmashes()
    await vi.waitFor(async () => expect(await rows()).toEqual(['drop', 'drop', 'drop']), { timeout: 5000 })
    await settle()
    expect(blocksOf(one.drops()) + blocksOf(two.drops())).toBeGreaterThanOrEqual(3)
    one.Q().collectDrops([...one.drops()]); two.Q().collectDrops([...two.drops()])
    await settle(300)
    expect(one.held() - had[0] + two.held() - had[1]).toBe(3)
    expect(await rows()).toEqual([])
  }, 30_000)

  describe('storage takes nothing for a while', () => {
    /** Every write refused, as on a full disk, until the returned call. */
    function full(): () => void {
      const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
      return () => spy.mockRestore()
    }

    it('closed meanwhile: the build stands as it was, and nothing floats', async () => {
      const t = await page()
      t.fit(3)
      const at = small(t)
      await settle(200)
      host.asked = never()
      const free = full()
      void t.strike(at, false)
      await settle(600)
      gone(t); free(); host.asked = null
      const next = await opened()
      await settle(300)
      expect([0, 1, 2].map((i) => next.field().world.blockCs(at[0] + i, at[1], at[2]))).toEqual([1, 1, 1])
      expect([next.drops(), await rows()]).toEqual([[], []])
    }, 30_000)

    it('and then it does, closed after that: they are there at once', async () => {
      const t = await page()
      t.fit(3)
      const at = small(t)
      await settle(200)
      host.asked = never()
      const free = full()
      void t.strike(at, false)
      await settle(600)
      expect(await rows()).toEqual([])
      free()
      await vi.waitFor(async () => expect(await rows()).toEqual(['returns', 'smash']), { timeout: 5000 })
      gone(t); host.asked = null
      await three(await opened())
    }, 30_000)

    it('until they float: carried from here, and no others on a page opened later', async () => {
      const t = await page()
      t.fit(3)
      const at = small(t), had = t.held()
      await settle(200)
      const free = full()
      await t.strike(at, false)
      await settle(200)
      expect(blocksOf(t.drops())).toBe(3)
      free()
      await vi.waitFor(() => expect([...t.field().pending.values()].flat().some((p) => p.state)).toBe(false), { timeout: 18_000 })
      t.Q().collectDrops([...t.drops()])
      await settle(300)
      expect([t.held() - had, await rows()]).toEqual([3, []])
      gone(t)
      const next = await opened()
      await settle(300)
      expect(next.drops()).toEqual([])
    }, 40_000)
  })

  describe('what an older tab writes', () => {
    /** Its rows: the note, and the returns in a step of their own, with no word on whether it holds their name. */
    async function older(at: number): Promise<{ note: SmashNote; answered: () => Promise<void>; again: (at: number) => Promise<void> }> {
      const t = await page()
      const o = t.field().world.origin, spot = { x: (o.x + 18n).toString(), y: (o.y + 14n).toString(), z: (o.z + 18n).toString() }
      const { makeDrop } = await import('../../terrain/quarry'), { settleSmash } = await import('../../terrain/terrainDb')
      const drops = [0n, 1n, 2n].map((i) => makeDrop(o.x + 18n + i, o.y + 14n, o.z + 18n, 0, 1, Date.now()))
      const note: SmashNote = { id: `old-${run}`, owner: A, size: [3, 1, 1], cells: new Uint16Array([1, 1, 1]), lo: spot, at: { ...spot, plane: 0 }, made: Math.floor(Date.now() / 1000), live: false, returns: `old-${run}` }
      gone(t)
      const db = await openTerrainDb()
      await new Promise<void>((resolve) => { const tx = db.transaction('meta', 'readwrite'); putSmash(tx.objectStore('meta'), note); tx.oncomplete = () => resolve() })
      await holdReturns(db, A, note.returns!, drops, at)
      return { note, answered: () => settleSmash(db, note, false), again: (when) => keepReturns(db, A, note.returns!, when) }
    }

    it('still open: its blocks are left to it, answered or not', async () => {
      const old = await older(Date.now())
      names.set(`onosendai:smash:${old.note.id}`, {})
      const t = await opened()
      await settle(300)
      expect([t.drops(), await rows()]).toEqual([[], ['returns', 'smash']])
      await old.answered()
      await old.again(Date.now())
      const next = await opened()
      await settle(300)
      expect([next.drops(), await rows()]).toEqual([[], ['returns']])
    }, 30_000)

    it('closed: they float once they have waited as long as it counts on', async () => {
      await older(Date.now() - 17_000)
      const t = await opened()
      await vi.waitFor(async () => expect(await rows()).toEqual(['returns']), { timeout: 2000 })
      expect(t.drops()).toEqual([])
      await three(t)
    }, 30_000)
  })
})
