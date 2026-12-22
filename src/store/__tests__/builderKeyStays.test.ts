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
import { KEY_AGAIN_MS, confirmTags, flush, resetShare, retireDeviceKey, sceneDraws, setShareDeps } from '../terrainShare'
import { META, openTerrainDb } from '../../lib/terrain/terrainDb'
import { request } from '../../lib/idb'
import { builderRecord, forgetBuilderRecords, namedKey, owedTags, type BuilderRecord } from '../../lib/terrain/builderKey'
import { generate } from '../../lib/terrain/generate'
import { EMPTY } from '../../lib/terrain/blocks'
import { LAYER_KIND, builderKeyValid } from '../../lib/terrain/blockLayer'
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
  const was = fails, had = reads
  fails = 0
  const d = await openTerrainDb()
  try {
    const rec = (await request(d.transaction([META], 'readonly').objectStore(META).get(`${me()}|builder`)) as { value?: BuilderRecord } | undefined)?.value
    return rec ? [rec.current!, ...rec.keys.map((k) => k.pub).filter((p) => p !== rec.current)] : []
  } finally { d.close(); fails = was; reads = had }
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

describe('this device keeps its builder key', () => {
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

describe('RETIRE', () => {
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
