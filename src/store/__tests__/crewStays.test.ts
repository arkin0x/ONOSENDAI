/**
 * crewStays.test.ts - your Crew is still there after a reload
 * (store/terrainShare.ts). Against a mock relay; every key is a throwaway.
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

/** When the terrain database opens: at once, once let go, or not at all. */
const door = vi.hoisted(() => ({ wait: null as Promise<void> | null, refuses: false }))
vi.mock('../../lib/terrain/terrainDb', async (real) => {
  const m = await real<typeof import('../../lib/terrain/terrainDb')>()
  return { ...m, openTerrainDb: async (ms?: number) => { await door.wait; if (door.refuses) throw new Error('no storage'); return m.openTerrainDb(ms) } }
})

import { generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../useTerrain'
import { addCrew, chunkRegionKey, confirmTags, flush, readNear, removeCrew, resetShare, retireDeviceKey, sceneDraws, setShareDeps, useShare } from '../terrainShare'
import { META, openTerrainDb } from '../../lib/terrain/terrainDb'
import { putMany, request } from '../../lib/idb'
import { forgetBuilderRecords } from '../../lib/terrain/builderKey'
import { chunkOf, type ChunkBase } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import { EMPTY } from '../../lib/terrain/blocks'
import { LAYER_KIND, builderKeyValid, parsePlaintext } from '../../lib/terrain/blockLayer'
import { decryptForRegion } from '../../lib/shardCrypto'
import { spawnTemplate, type NostrEvent } from '../../lib/events'

const T = () => useTerrain.getState()
const me = (): string => useCyberspace.getState().identity.pubkey
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))
const someone = (): string => getPublicKey(generateSecretKey())
const shown = (): string[] => useShare.getState().crew

let held: NostrEvent[] = []
let published: NostrEvent[] = []
let base: ChunkBase

/** What this device keeps of the Crew. */
async function row(): Promise<{ list: string[]; republish: boolean; v?: number } | undefined> {
  const was = { ...door }
  Object.assign(door, { wait: null, refuses: false })
  const d = await openTerrainDb()
  Object.assign(door, was)
  try { return (await request(d.transaction([META], 'readonly').objectStore(META).get(`${me()}|crew`)) as { value?: { list: string[]; republish: boolean; v?: number } } | undefined)?.value } finally { d.close() }
}
const kept = async (): Promise<string[] | undefined> => (await row())?.list

/** The page loaded again: nothing is left but what the device keeps. Something asks for the blocks round you before storage has opened, as the scene does. */
async function reload(storage: 'opens' | 'slow' | 'refuses' = 'opens'): Promise<{ open: () => Promise<void> }> {
  if (T().active) await T().exit()
  await settle(100)
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  resetShare()
  forgetBuilderRecords()
  let let_ = (): void => undefined
  door.refuses = storage === 'refuses'
  door.wait = new Promise<void>((r) => { let_ = r })
  const entered = T().enter()
  for (let i = 0; i < 100 && !terrainSession; i++) await settle(5)
  void readNear(true)
  await settle()
  const open = async (): Promise<void> => { let_(); door.wait = null; await entered; await settle(150) }
  if (storage !== 'slow') await open()
  return { open }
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
/** Whom the layer names that went out last. */
async function named(): Promise<string[]> {
  const ev = published.at(-1)!
  return parsePlaintext((await decryptForRegion(chunkRegionKey(base).key, ev.tags.find((t) => t[0] === 'encrypted')![2]))!)!.cobuilders as string[]
}

beforeEach(async () => {
  Object.assign(door, { wait: null, refuses: false })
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
  base = chunkOf(at.x, at.y, at.z, c.plane)
  setShareDeps({
    live: () => true,
    publish: async (ev) => { published.push(ev); held.push(ev); return { ok: true } },
    query: async (f) => held.filter((e) => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && e.kind !== LAYER_KIND),
    keyStatus: async (author, keys) => new Map(keys.map((k) => [k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'] as const)),
    ground: async (b, r) => generate(b, null, r).blocks,
    muted: () => new Set(), follows: async () => [], othersNear: () => false, verify: (ev) => verifyEvent(ev as never), now: () => Date.now(),
  })
  await T().enter()
  held.push(await useCyberspace.getState().signEvent(spawnTemplate(me(), Math.floor(Date.now() / 1000))))
  await confirmTags()
  await settle(100)
})

afterEach(async () => {
  vi.restoreAllMocks()
  Object.assign(door, { wait: null, refuses: false })
  if (T().active) await T().exit()
  sceneDraws(false)
})

describe('your Crew after a reload', () => {
  it('is still there, visit after visit', async () => {
    const a = someone(), b = someone()
    expect(await addCrew(a)).toBe(true)
    for (let i = 0; i < 3; i++) { await reload(); expect(shown()).toEqual([a]) }
    expect(await addCrew(b)).toBe(true)
    await reload()
    expect(shown()).toEqual([a, b])
    expect(await kept()).toEqual([a, b])
  })

  it('is there in the other plane too', async () => {
    const a = someone()
    await addCrew(a)
    await reload()
    useCyberspace.setState({ plane: useCyberspace.getState().plane === 0 ? 1 : 0 })
    const going = syncTerrain()
    void readNear(true)
    await going
    await settle(100)
    expect(shown()).toEqual([a])
  })

  it('an empty Crew stays empty, and nothing goes out for it', async () => {
    const a = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test')
    expect(await named()).toEqual([a])
    // The list empty, a layer that still names someone, and no page open (one that is would send it again without them).
    await T().exit()
    await settle(100)
    setTerrainSession(null)
    resetShare()
    const d = await openTerrainDb()
    await putMany(d, META, [{ key: `${me()}|crew`, value: { list: [], republish: false } }])
    d.close()
    const before = published.length
    await reload()
    await flush('test'); await settle(100)
    expect(shown()).toEqual([])
    expect(await kept()).toEqual([])
    expect(published.length).toBe(before)
  })
})

describe('before storage has opened', () => {
  it('someone added comes beside those kept', async () => {
    const a = someone(), b = someone()
    await addCrew(a)
    const { open } = await reload('slow')
    const adding = addCrew(b)
    await settle()
    expect(await kept()).toEqual([a])
    await open()
    expect(await adding).toBe(true)
    expect(shown()).toEqual([a, b])
    await settle()
    expect(await kept()).toEqual([a, b])
  })

  it('someone taken off goes, and the rest stay', async () => {
    const a = someone(), b = someone()
    await addCrew(a); await addCrew(b)
    const { open } = await reload('slow')
    const taking = removeCrew(a)
    await settle()
    await open()
    expect(await taking).toBe(true)
    expect(shown()).toEqual([b])
    await settle()
    expect(await kept()).toEqual([b])
  })

  it('blocks shared go out with the Crew, and leave it as kept', async () => {
    const a = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test')
    const { open } = await reload('slow')
    const sharing = flush('test')
    await settle()
    expect(await kept()).toEqual([a])
    await open()
    await sharing
    const before = published.length
    mineOne(); await flush('test')
    expect(published.length).toBeGreaterThan(before)
    expect(await named()).toEqual([a])
    expect(await kept()).toEqual([a])
  })

  it('this device\'s key retired while the other plane opens: the Crew stays as kept', async () => {
    const a = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test')
    let open = (): void => undefined
    door.wait = new Promise<void>((r) => { open = r })
    useCyberspace.setState({ plane: useCyberspace.getState().plane === 0 ? 1 : 0 })
    const going = syncTerrain()
    await settle()
    void readNear(true)
    expect(terrainSession!.db).toBeNull()
    const retiring = retireDeviceKey()
    await settle()
    expect(await kept()).toEqual([a])
    door.wait = null
    open()
    await going
    expect(await retiring).toBe(true)
    await settle(200)
    expect(shown()).toEqual([a])
    // Owed until the new key is named on the relay: kept beside the list.
    expect(await row()).toMatchObject({ list: [a], republish: true })
  })
})

describe('when it cannot be read', () => {
  it('storage that never opens: who you add is there for the visit, and the Crew kept is untouched', async () => {
    const a = someone(), b = someone()
    await addCrew(a)
    await reload('refuses')
    expect(terrainSession!.kept).toBe('memory')
    expect(await addCrew(b)).toBe(true)
    expect(shown()).toEqual([b])
    await flush('test'); await settle(100)
    expect(await kept()).toEqual([a])
    await reload()
    expect(shown()).toEqual([a])
  })

  it('a read that fails: nothing written over it, no layer without it, and the next read has everyone', async () => {
    const a = someone(), b = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test')
    let fails = true
    const get = IDBObjectStore.prototype.get
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, k: IDBValidKey) {
      if (fails && String(k).endsWith('|crew')) throw new Error('a read that fails')
      return get.call(this, k as never)
    } as never)
    await reload()
    const before = published.length
    mineOne()
    expect(await addCrew(b)).toBe(true)
    await flush('test'); await settle(100)
    expect(published.length).toBe(before)
    fails = false
    expect(await kept()).toEqual([a])
    await flush('test'); await settle(200)
    expect(shown()).toEqual([a, b])
    expect(await kept()).toEqual([a, b])
    expect(await named()).toEqual([a, b])
  })
})

describe('changed in another tab of this device', () => {
  type Tab = typeof import('../../lib/terrain/builderKey')
  /** The Crew's row as another tab leaves it, and its RETIRE, on the relay. */
  async function there(change: (list: string[]) => string[], retires: boolean): Promise<void> {
    const d = await openTerrainDb()
    try {
      const was = (await row())!
      await putMany(d, META, [{ key: `${me()}|crew`, value: { list: change(was.list), republish: false, v: was.v! + 1 } }])
      if (!retires) return
      vi.resetModules()
      const m: Tab = await import('../../lib/terrain/builderKey')
      await m.loadBuilder(d, me())
      await m.retireStored(me())
      const move = await useCyberspace.getState().signEvent({ ...spawnTemplate(me(), Math.floor(Date.now() / 1000)), tags: [['A', 'spawn'], ...m.owedTags(m.builderRecord(me()))] })
      held.push(move)
      m.noteSigned(move); m.noteFound(me(), new Set([move.id]))
      await settle(100)
    } finally { d.close() }
  }

  it('taken off there, then RETIRE there: they stay off, in what is kept and on what goes out again from here', async () => {
    const a = someone(), b = someone()
    await addCrew(a); await addCrew(b)
    await surveyed(); mineOne(); await flush('test'); await settle(100)
    expect(await named()).toEqual([a, b])
    const before = published.length
    await there((list) => list.filter((p) => p !== a), true)
    await flush('test'); await settle(200)
    expect(published.length).toBe(before + 1)
    expect(await named()).toEqual([b])
    expect(await row()).toMatchObject({ list: [b], republish: false })
    expect(shown()).toEqual([b])
  })

  it('added there, then RETIRE there: they are on it here too', async () => {
    const a = someone(), b = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test'); await settle(100)
    await there((list) => [...list, b], true)
    await flush('test'); await settle(200)
    expect(await named()).toEqual([a, b])
    expect(await row()).toMatchObject({ list: [a, b], republish: false })
    expect(shown()).toEqual([a, b])
  })

  it('without RETIRE: what is built here goes out with the Crew as kept', async () => {
    const a = someone(), b = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test'); await settle(100)
    await there(() => [b], false)
    mineOne(); await flush('test')
    expect(await named()).toEqual([b])
    expect(await kept()).toEqual([b])
  })

  it('taken off there while a block is on its way from here: that chunk goes out again without them', async () => {
    const a = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test'); await settle(100)
    let changed = false
    setShareDeps({ publish: async (ev) => {
      if (!changed) { changed = true; await there(() => [], false) }
      published.push(ev); held.push(ev)
      return { ok: true }
    } })
    mineOne(); await flush('test')
    expect(await named()).toEqual([a])
    expect(await row()).toMatchObject({ list: [], republish: true })
    const before = published.length
    await flush('test'); await settle(100)
    expect(published.length).toBe(before + 1)
    expect(await named()).toEqual([])
    expect(await row()).toMatchObject({ list: [], republish: false })
    expect(shown()).toEqual([])
  })

  it('saves that fail here, then someone taken off there: they stay off, and what was changed here is saved after all', async () => {
    const a = someone(), b = someone(), c = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test'); await settle(100)
    const put = IDBObjectStore.prototype.put
    let failed = 0
    const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, v: { key?: string }, k?: IDBValidKey) {
      if (String(v?.key).endsWith('|crew')) { failed++; throw new Error('a write that fails') }
      return put.call(this, v, k as never)
    } as never)
    await addCrew(b); await settle()
    await addCrew(c); await settle()
    await removeCrew(c); await settle(200)
    full.mockRestore()
    expect(failed).toBeGreaterThanOrEqual(3)
    expect(shown()).toEqual([a, b])
    expect(await kept()).toEqual([a])
    await there((list) => list.filter((p) => p !== a), false)
    mineOne(); await flush('test'); await settle(200)
    expect(await named()).toEqual([b])
    expect(await kept()).toEqual([b])
    expect(shown()).toEqual([b])
  })

  it('a save that failed is tried again before the next sharing', async () => {
    const a = someone()
    await surveyed(); mineOne(); await flush('test'); await settle(100)
    const put = IDBObjectStore.prototype.put
    const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, v: { key?: string }, k?: IDBValidKey) {
      if (String(v?.key).endsWith('|crew')) throw new Error('a write that fails')
      return put.call(this, v, k as never)
    } as never)
    await addCrew(a); await settle(200)
    full.mockRestore()
    expect(await kept()).toBeUndefined()
    await flush('test'); await settle(100)
    expect(await kept()).toEqual([a])
    await reload()
    expect(shown()).toEqual([a])
  })

  /** Writes of the Crew that fail until the storage is back. */
  function crewWritesFail(): () => void {
    const put = IDBObjectStore.prototype.put
    const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, v: { key?: string }, k?: IDBValidKey) {
      if (String(v?.key).endsWith('|crew')) throw new Error('a write that fails')
      return put.call(this, v, k as never)
    } as never)
    return () => full.mockRestore()
  }
  /** Over to the other plane and back, or to another identity and back. */
  async function awayAndBack(where: 'plane' | 'identity'): Promise<void> {
    const { plane, identity } = useCyberspace.getState()
    const away = where === 'plane' ? { plane: (plane === 0 ? 1 : 0) as 0 | 1 } : { identity: { ...identity, pubkey: someone() } }
    for (const to of [away, { plane, identity }]) {
      useCyberspace.setState(to); await syncTerrain(); await settle(150); void readNear(true); await settle(150)
    }
  }

  it.each([
    ['taken off', 'plane', 'before'], ['taken off', 'plane', 'after'], ['added', 'plane', 'before'], ['added', 'plane', 'after'],
    ['taken off', 'identity', 'after'], ['added', 'identity', 'after'],
  ] as const)('%s while a save fails, then the other %s and back, storage back %s that: the change stays, and the layers sent before go out with it', async (change, where, back) => {
    const a = someone(), c = someone(), off = change === 'taken off'
    await addCrew(a)
    if (off) await addCrew(c)
    await surveyed(); mineOne(); await flush('test'); await settle(150)
    expect(await named()).toEqual(off ? [a, c] : [a])
    const want = off ? [a] : [a, c]
    // Nothing goes out before the way there: the relay takes none of it.
    const taken = published.length
    setShareDeps({ publish: async () => ({ ok: false }) })
    const works = crewWritesFail()
    await (off ? removeCrew(c) : addCrew(c)); await settle(100)
    expect(shown()).toEqual(want)
    if (back === 'before') works()
    await awayAndBack(where)
    works()
    expect(shown()).toEqual(want)
    expect(published.length).toBe(taken)
    setShareDeps({ publish: async (ev) => { published.push(ev); held.push(ev); return { ok: true } } })
    await flush('test'); await settle(200)
    expect(published.length).toBe(taken + 1)
    expect(await named()).toEqual(want)
    expect(await row()).toMatchObject({ list: want, republish: false })
  })

  it('added and taken off again while saves fail: stored once when they work, and not at every sharing', async () => {
    const a = someone(), c = someone()
    await addCrew(a)
    await surveyed(); mineOne(); await flush('test'); await settle(150)
    const v = (await row())!.v!, works = crewWritesFail()
    await addCrew(c); await settle(100)
    await removeCrew(c); await settle(100)
    works()
    for (let i = 0; i < 3; i++) { await flush('test'); await settle(150) }
    const now = (await row())!
    expect(now).toMatchObject({ list: [a], republish: false })
    for (let i = 0; i < 3; i++) { await flush('test'); await settle(100) }
    expect((await row())!.v).toBe(now.v)
    expect(now.v!).toBeGreaterThan(v)
    // Nothing of it is left to undo what another tab does later.
    await there((list) => [...list, c], false)
    await flush('test'); await settle(100)
    expect(shown()).toEqual([a, c])
  })

  it('a change stored while the way to the other plane is under way is not done a second time', async () => {
    const a = someone(), c = someone()
    await addCrew(a); await addCrew(c); await settle(100)
    const { plane } = useCyberspace.getState(), was = (await row())!.v!
    expect(await removeCrew(c)).toBe(true)
    // Its save is still under way.
    useCyberspace.setState({ plane: plane === 0 ? 1 : 0 }); await syncTerrain(); await settle(150); void readNear(true); await settle(150)
    useCyberspace.setState({ plane }); await syncTerrain(); await settle(150); void readNear(true); await settle(150)
    expect(await row()).toMatchObject({ list: [a], v: was + 1 })
    await there((list) => [...list, c], false)
    await flush('test'); await settle(100)
    expect(shown()).toEqual([a, c])
  })

  it('changed in both: each change is kept', async () => {
    const a = someone(), b = someone(), c = someone()
    await addCrew(a); await addCrew(b)
    await settle(100)
    await there((list) => list.filter((p) => p !== a), false)
    await addCrew(c)
    await settle(100)
    expect(await kept()).toEqual([b, c])
    expect(shown()).toEqual([b, c])
  })
})

describe('no list, or an older build\'s, in the middle of a visit: nobody is taken off by it', () => {
  /** The Crew's row put as given, or taken away, by something other than this page. */
  async function put(value: unknown): Promise<void> {
    const d = await openTerrainDb()
    try {
      const store = d.transaction([META], 'readwrite').objectStore(META)
      if (value === undefined) await request(store.delete(`${me()}|crew`))
      else await request(store.put({ key: `${me()}|crew`, value }))
    } finally { d.close() }
  }
  /** Two on the Crew, a block out with both, and one more built after `then`: whom it names, and what is kept. */
  async function after(then: () => Promise<unknown>): Promise<void> {
    const a = someone(), b = someone()
    await addCrew(a); await addCrew(b)
    await surveyed(); mineOne(); await flush('test'); await settle(100)
    await then()
    const before = published.length
    mineOne(); await flush('test'); await settle(100)
    expect(published.length).toBe(before + 1)
    expect(await named()).toEqual([a, b])
    expect(shown()).toEqual([a, b])
    vi.restoreAllMocks()
    await flush('test'); await settle(100)
    expect(await kept()).toEqual([a, b])
    expect(published.length).toBe(before + 1)
    await reload()
    expect(shown()).toEqual([a, b])
  }

  it('a read that fails', () => after(async () => {
    const get = IDBObjectStore.prototype.get
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, k: IDBValidKey) {
      if (String(k).endsWith('|crew')) throw new Error('a read that fails')
      return get.call(this, k as never)
    } as never)
  }), 30_000)

  it('the row is missing', () => after(() => put(undefined)), 30_000)

  it('the row is missing, and the other plane opens', () => after(async () => {
    const plane = useCyberspace.getState().plane
    await put(undefined)
    for (const p of [plane === 0 ? 1 : 0, plane] as const) { useCyberspace.setState({ plane: p }); await syncTerrain(); await settle(100) }
  }), 30_000)

  it('an older build wrote an empty list', () => after(() => put({ list: [], republish: false })), 30_000)

  it('someone added with the row missing comes beside those held', async () => {
    const a = someone(), b = someone()
    await addCrew(a)
    await settle(100)
    await put(undefined)
    await addCrew(b)
    await settle(100)
    expect(await kept()).toEqual([a, b])
    expect(shown()).toEqual([a, b])
  })

  it('emptied in another tab for real: believed', async () => {
    const a = someone()
    await addCrew(a)
    await settle(100)
    await put({ list: [], republish: false, v: (await row())!.v! + 1 })
    await flush('test'); await settle(100)
    expect(shown()).toEqual([])
    expect(await kept()).toEqual([])
  })
})
