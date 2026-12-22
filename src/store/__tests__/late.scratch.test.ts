/**
 * builderKeyStays.test.ts - this device keeps its builder key
 * (lib/terrain/builderKey.ts, store/terrainShare.ts ownKey). Against a mock
 * relay; every key is a throwaway.
 */

import '../../test/quietClock'
import 'fake-indexeddb/auto'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { verifyEvent } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../useTerrain'
import { KEY_AGAIN_MS, chunkRegionKey, confirmTags, flush, resetShare, retireDeviceKey, sceneDraws, setShareDeps, useShare } from '../terrainShare'
import { META, openTerrainDb } from '../../lib/terrain/terrainDb'
import { request } from '../../lib/idb'
import { builderRecord, forgetBuilderRecords, namedKey, owedTags, type BuilderRecord } from '../../lib/terrain/builderKey'
import { generate } from '../../lib/terrain/generate'
import { EMPTY } from '../../lib/terrain/blocks'
import { LAYER_KIND, builderKeyValid, resolveStack, type StackLayer } from '../../lib/terrain/blockLayer'
import { readLayer } from '../../lib/terrain/layerReader'
import type { ChunkBase } from '../../lib/terrain/coords'
import { spawnTemplate, type NostrEvent } from '../../lib/events'

const T = () => useTerrain.getState()
const me = (): string => useCyberspace.getState().identity.pubkey
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))

let held: NostrEvent[] = []
let published: NostrEvent[] = []
/** How many reads of the kept key fail from now on. */
let fails = 0
/** How many were tried. */
let reads = 0

/** The public half of each key this device keeps, the current one first. */
async function kept(): Promise<string[]> {
  const d = await openTerrainDb()
  try {
    // Only this read is let through, and not counted.
    const was = fails, had = reads
    fails = 0
    const got = d.transaction([META], 'readonly').objectStore(META).get(`${me()}|builder`)
    fails = was; reads = had
    const rec = (await request(got) as { value?: BuilderRecord } | undefined)?.value
    return rec ? [rec.current!, ...rec.keys.map((k) => k.pub).filter((p) => p !== rec.current)] : []
  } finally { d.close() }
}

/** The page loaded again, the next `failing` reads of the kept key failing: nothing is left but what the device keeps. */
async function reload(failing = 0): Promise<void> {
  if (T().active) await T().exit()
  await settle(100)
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  resetShare()
  forgetBuilderRecords()
  fails = failing
  reads = 0
  await T().enter()
  await settle(100)
}

function mineOne(): void {
  const s = terrainSession!
  for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
    if (s.world.blockCs(x, y, z) !== EMPTY && T().mine({ cell: [x, y, z], normal: [0, 1, 0], distance: 1 })) return
  }
  throw new Error('nothing to mine')
}
async function surveyed(): Promise<void> {
  const s = terrainSession!, at = useCyberspace.getState().cursor
  await T().survey(s.world.slotAtCs(Number(at.x - s.world.origin.x), Number(at.y - s.world.origin.y), Number(at.z - s.world.origin.z))!.key)
}
beforeEach(async () => {
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  resetShare()
  sceneDraws(true)
  forgetBuilderRecords()
  held = []
  published = []
  useWalk.setState({ gravity: false })
  const c = coordToXyz(hexToCoord(me())), at = { x: c.x, y: c.y, z: c.z }
  useCyberspace.setState({ events: [], signerKind: 'local', position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: c.plane as 0 | 1, walking: false, spectate: null, exploreIndex: null, transit: null })
  setShareDeps({
    live: () => true,
    publish: async (ev) => { published.push(ev); held.push(ev); return { ok: true } },
    query: async (f) => held.filter((e) => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && e.kind !== LAYER_KIND),
    keyStatus: async (author, keys) => new Map(keys.map((k) => [k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'] as const)),
    ground: async (b, r) => generate(b, null, r).blocks,
    muted: () => new Set(), follows: async () => [], othersNear: () => false, verify: (ev) => verifyEvent(ev as never), now: () => Date.now(),
  })
  fails = 0
  const get = IDBObjectStore.prototype.get
  vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, k: IDBValidKey) {
    if (String(k).endsWith('|builder')) { reads++; if (fails > 0) { fails--; throw new Error('a read that fails') } }
    return get.call(this, k as never)
  } as never)
  await T().enter()
  held.push(await useCyberspace.getState().signEvent(spawnTemplate(me(), Math.floor(Date.now() / 1000))))
  await confirmTags()
  await settle(100)
})

afterEach(async () => {
  vi.restoreAllMocks()
  if (T().active) await T().exit()
  sceneDraws(false)
})

describe.skip('this device keeps its builder key', () => {
  it('one read that fails: the same key, and blocks go out under it', async () => {
    const [mine] = await kept()
    await reload(1)
    expect(builderRecord(me())?.current).toBe(mine)
    expect(await kept()).toEqual([mine])
    await surveyed(); mineOne(); await flush('test')
    expect(published.at(-1)!.pubkey).toBe(mine)
  })

  it('reads that go on failing: no key made, none stored, tried again until it is read', async () => {
    const [mine] = await kept()
    await reload(Infinity)
    expect(builderRecord(me())).toBeUndefined()
    await surveyed(); mineOne(); await flush('test')
    expect(published).toHaveLength(0)
    const tried = reads
    await vi.waitFor(() => expect(reads).toBeGreaterThan(tried), { timeout: 10 * KEY_AGAIN_MS })
    expect(builderRecord(me())).toBeUndefined()
    expect(await kept()).toEqual([mine])
    fails = 0
    await vi.waitFor(() => expect(namedKey(me())?.pub).toBe(mine), { timeout: 20 * KEY_AGAIN_MS })
    await flush('test')
    expect(published.at(-1)!.pubkey).toBe(mine)
    expect(await kept()).toEqual([mine])
  }, 30_000)

  it('TERRAIN closed: not tried any more, and tried at once when it opens again', async () => {
    const [mine] = await kept()
    await reload(Infinity)
    await T().exit()
    await settle(3 * KEY_AGAIN_MS)
    const tried = reads
    await settle(4 * KEY_AGAIN_MS)
    expect(reads).toBe(tried)
    fails = 0
    await T().enter()
    await vi.waitFor(() => expect(builderRecord(me())?.current).toBe(mine))
    expect(await kept()).toEqual([mine])
  }, 30_000)

  it('a device with none kept: one is made once that is known, and it stays', async () => {
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    await reload(Infinity)
    expect(builderRecord(me())).toBeUndefined()
    expect(await kept()).toEqual([])
    fails = 0
    await vi.waitFor(() => expect(builderRecord(me())?.current).toBeTruthy(), { timeout: 20 * KEY_AGAIN_MS })
    const made = builderRecord(me())!.current!
    await settle(100)
    expect(await kept()).toEqual([made])
    await reload()
    expect(builderRecord(me())?.current).toBe(made)
  }, 30_000)
})

describe.skip('RETIRE', () => {
  const retired = (): string[] => (builderRecord(me())?.keys ?? []).filter((k) => k.retire).map((k) => k.pub)

  it('while the other plane opens: retired once it has, and still after a reload', async () => {
    const [mine] = await kept()
    useCyberspace.setState({ plane: useCyberspace.getState().plane === 0 ? 1 : 0 })
    const going = syncTerrain()
    for (let i = 0; i < 1000 && terrainSession!.db; i++) await Promise.resolve()
    expect(terrainSession!.db).toBeNull()
    expect(await retireDeviceKey()).toBe(true)
    await going
    await settle(100)
    expect(retired()).toEqual([mine])
    const [fresh] = await kept()
    expect(fresh).not.toBe(mine)
    const owed = [['builder', fresh], ['b', fresh], ['builder-retire', mine], ['R', mine]]
    expect(owedTags(builderRecord(me()))).toEqual(owed)
    await reload()
    expect(owedTags(builderRecord(me()))).toEqual(owed)
  })

  it('waits for a key that cannot be read yet; tapped again while it waits, one key is retired', async () => {
    const [mine] = await kept()
    await reload(Infinity)
    const first = retireDeviceKey(), second = retireDeviceKey()
    await settle(100)
    expect(await kept()).toEqual([mine])
    fails = 0
    expect(await Promise.all([first, second])).toEqual([true, true])
    await settle(100)
    expect(retired()).toEqual([mine])
    expect(builderRecord(me())!.keys).toHaveLength(2)
    expect(await kept()).toHaveLength(2)
  }, 30_000)

  it('a key that stays unreadable: false, the old key kept as it was; asked again once it can be read, it works', async () => {
    const [mine] = await kept()
    await reload(Infinity)
    expect(await retireDeviceKey()).toBe(false)
    expect(builderRecord(me())).toBeUndefined()
    expect(await kept()).toEqual([mine])
    fails = 0
    expect(await retireDeviceKey()).toBe(true)
    expect(retired()).toEqual([mine])
  }, 30_000)

  it('a change that cannot be stored: false, and nothing is retired', async () => {
    const [mine] = await kept()
    const put = IDBObjectStore.prototype.put
    const no = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, v: { key?: string }, k?: IDBValidKey) {
      if (String(v?.key).endsWith('|builder')) throw new Error('a write that fails')
      return put.call(this, v, k as never)
    } as never)
    expect(await retireDeviceKey()).toBe(false)
    no.mockRestore()
    expect(retired()).toEqual([])
    expect(namedKey(me())?.pub).toBe(mine)
    expect(await kept()).toEqual([mine])
  })
})

describe('storage that answers late', () => {
  let open: IDBDatabase
  afterEach(() => { open.close() })
  /** Storage busy for `ms` from now: whatever is asked of this device's own rows after this waits until then. */
  function busy(ms: number): Promise<void> {
    const until = Date.now() + ms
    return new Promise<void>((done, no) => {
      const tx = open.transaction([META], 'readwrite')
      const again = (): void => { if (Date.now() < until) tx.objectStore(META).count().onsuccess = again }
      again()
      tx.oncomplete = () => done()
      tx.onabort = () => no(tx.error)
    })
  }
  /** `then` the moment TERRAIN has loaded, before anything else is asked of storage. */
  function onLoaded(then: () => void): void {
    const stop = useTerrain.subscribe((s) => { if (s.active && !s.loading) { stop(); then() } })
  }
  const loaded = (): Promise<void> => vi.waitFor(() => expect(T().active && !T().loading).toBe(true), { timeout: 10_000 })
  /** A device TERRAIN was never used on, its page open. */
  async function neverUsed(): Promise<void> {
    await T().exit()
    await settle(100)
    setTerrainSession(null)
    useTerrain.setState({ active: false, loading: false })
    resetShare()
    forgetBuilderRecords()
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    held = []
    published = []
    await syncTerrain()
    await settle(100)
    open = await openTerrainDb()
  }
  const signMove = (): Promise<NostrEvent> => useCyberspace.getState().signEvent(spawnTemplate(me(), Math.floor(Date.now() / 1000)))
  const named = (e: NostrEvent): string[] => e.tags.filter((t) => t[0] === 'builder').map((t) => t[1])
  async function buildAtOnce(): Promise<{ base: ChunkBase; chunk: string; cell: number }> {
    void surveyed()
    await vi.waitFor(() => mineOne(), { timeout: 10_000 })
    const slot = terrainSession!.world.slots.find((x) => x.own && x.generated && x.own.some((v, c) => v !== x.generated![c]))!
    return { base: slot.base, chunk: slot.key, cell: slot.own!.findIndex((v, c) => v !== slot.generated![c]) }
  }
  /** What someone else sees in a cell of the chunk at `base`: whose layers count, and its value. */
  async function stranger(base: ChunkBase, cell: number): Promise<{ builders: string[]; value: number }> {
    const { key, lookupId } = chunkRegionKey(base), layers: StackLayer[] = []
    for (const ev of held.filter((e) => e.kind === LAYER_KIND)) {
      const status = builderKeyValid(ev.pubkey, held.filter((e) => e.kind === 3333)) ? 'valid' : 'void'
      const r = await readLayer(ev, { verify: (e) => verifyEvent(e as never), key, lookupId, ground: async (plane, rev) => generate({ ...base, plane }, null, rev).blocks, keyStatus: async () => status })
      if (r.status === 'counted') layers.push(r.layer)
    }
    return { builders: layers.map((l) => l.builder), value: resolveStack(layers, base.plane as 0 | 1, { me: 'f'.repeat(64), follows: new Set(), home: () => false }).values[cell] }
  }
  const sharedByItself = (key: string): Promise<void> => vi.waitFor(() => expect(published.map((e) => e.pubkey)).toEqual([key]), { timeout: 10_000, interval: 100 })

  it('as TERRAIN\'s first key is stored: one move and a block at once, and the block is kept, signed with the one key, and counts for others', async () => {
    await neverUsed()
    let over: Promise<void> | null = null, done = false
    onLoaded(() => { over = busy(3_000).then(() => { done = true }) })
    void T().enter()
    await loaded()
    // The one move made, storage still busy: nothing after it names the key again.
    const move = await signMove()
    held.push(move)
    expect(done).toBe(false)
    const { base, chunk, cell } = await buildAtOnce()
    await over
    // As the pause after building does.
    await flush('idle')
    const [key, ...more] = await kept()
    expect(published.map((e) => e.pubkey)).toEqual([key])
    expect(more).toEqual([])
    expect(named(move)).toEqual([key])
    expect(await stranger(base, cell)).toEqual({ builders: [key], value: EMPTY })
    await reload()
    expect(builderRecord(me())?.current).toBe(key)
    await vi.waitFor(() => expect(terrainSession!.world.slotByKey(chunk)?.own?.[cell]).toBe(EMPTY))
  }, 30_000)

  it('from the start: a move before TERRAIN has loaded names no key; a block built then is kept, and goes out by itself after the next move', async () => {
    await neverUsed()
    const over = busy(3_000)
    void T().enter()
    await vi.waitFor(() => expect(T().active).toBe(true))
    const early = await signMove()
    held.push(early)
    expect(named(early)).toEqual([])
    await over
    await loaded()
    const { base, cell } = await buildAtOnce()
    await flush('test')
    expect(published).toEqual([])
    expect(useShare.getState().words).toBe('Saved on this device. Shared after your next move.')
    const next = await signMove()
    held.push(next)
    const [key] = await kept()
    expect(named(next)).toEqual([key])
    await sharedByItself(key)
    expect(await stranger(base, cell)).toEqual({ builders: [key], value: EMPTY })
  }, 30_000)

  it.skip('another tab made the first key a moment before: a block built here waits for the next move, then goes out by itself', async () => {
    await neverUsed()
    vi.resetModules()
    const there = await import('../../lib/terrain/builderKey')
    await there.loadBuilder(open, me())
    let over: Promise<void> | null = null, making: ReturnType<typeof there.ensureBuilderKey> | null = null
    onLoaded(() => { over = busy(1_500); making = there.ensureBuilderKey(me()) })
    void T().enter()
    await loaded()
    const first = await signMove()
    held.push(first)
    const { base, cell } = await buildAtOnce()
    await over
    const key = (await making!)!.current!
    expect(named(first)).not.toContain(key)
    expect(named(first)).toHaveLength(1)
    await vi.waitFor(() => expect(builderRecord(me())!.current).toBe(key))
    await flush('test')
    // The one move made names the key not used: nothing goes out under either.
    expect(published).toEqual([])
    expect(useShare.getState().words).toBe('Saved on this device. Shared after your next move.')
    const next = await signMove()
    held.push(next)
    expect(named(next)).toEqual([key])
    await sharedByItself(key)
    expect(await stranger(base, cell)).toEqual({ builders: [key], value: EMPTY })
    expect((await kept())[0]).toBe(key)
  }, 30_000)
})

describe.skip('another tab of this device', () => {
  type Tab = typeof import('../../lib/terrain/builderKey')
  let other: IDBDatabase
  /** Another tab: its own copy of what a page holds, over the same storage. */
  async function tab(): Promise<Tab> {
    vi.resetModules()
    const m = await import('../../lib/terrain/builderKey')
    other = await openTerrainDb()
    await m.loadBuilder(other, me())
    return m
  }
  afterEach(() => { other.close() })

  it('makes the first key while TERRAIN is closed here: this one opens it with that key', async () => {
    await T().exit()
    await settle(100)
    setTerrainSession(null)
    useTerrain.setState({ active: false, loading: false })
    resetShare()
    forgetBuilderRecords()
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    await syncTerrain()
    await settle(100)
    const made = (await (await tab()).ensureBuilderKey(me()))!.current!
    await T().enter()
    await vi.waitFor(() => expect(builderRecord(me())?.current).toBe(made))
    expect(await kept()).toEqual([made])
  })

  it('retires the key: what is built here goes out under the new one, and what went out before goes again', async () => {
    const [mine] = await kept()
    await surveyed(); mineOne(); await flush('test')
    expect(published.map((e) => e.pubkey)).toEqual([mine])
    const there = await tab()
    const fresh = (await there.retireStored(me()))!.current!
    const move = await useCyberspace.getState().signEvent({ ...spawnTemplate(me(), Math.floor(Date.now() / 1000)), tags: [['A', 'spawn'], ...there.owedTags(there.builderRecord(me()))] })
    held.push(move)
    there.noteSigned(move); there.noteFound(me(), new Set([move.id]))
    await settle(100)
    await flush('test')
    expect(namedKey(me())?.pub).toBe(fresh)
    await vi.waitFor(() => expect(published.map((e) => e.pubkey)).toEqual([mine, fresh]), { timeout: 5000 })
    mineOne(); await flush('test')
    expect(published.at(-1)!.pubkey).toBe(fresh)
    expect(published).toHaveLength(3)
    expect((await kept()).sort()).toEqual([mine, fresh].sort())
  }, 30_000)
})
