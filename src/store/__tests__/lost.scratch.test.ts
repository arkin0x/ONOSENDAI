/**
 * builderKeyStays.test.ts - this device keeps its builder key
 * (lib/terrain/builderKey.ts, store/terrainShare.ts ownKey). Against a mock
 * relay; every key is a throwaway.
 */

import '../../test/quietClock'
import 'fake-indexeddb/auto'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, it, vi } from 'vitest'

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
import { setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { chunkRegionKey, confirmTags, flush, resetShare, sceneDraws, setShareDeps, useShare } from '../terrainShare'
import { META, openTerrainDb } from '../../lib/terrain/terrainDb'
import { request } from '../../lib/idb'
import { builderRecord, forgetBuilderRecords, namedKey, type BuilderRecord } from '../../lib/terrain/builderKey'
import { generate } from '../../lib/terrain/generate'
import { EMPTY } from '../../lib/terrain/blocks'
import { LAYER_KIND, builderKeyValid, resolveStack, type StackLayer } from '../../lib/terrain/blockLayer'
import { readLayer } from '../../lib/terrain/layerReader'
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
    publish: async (ev) => { published.push(ev); held = held.filter((e) => !(e.kind === LAYER_KIND && e.pubkey === ev.pubkey && e.tags.find((t) => t[0] === 'd')![1] === ev.tags.find((t) => t[0] === 'd')![1])); held.push(ev); return { ok: true } },
    query: async (f) => held.filter((e) => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey))),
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



it('scratch: a key already replaced, a block it placed taken away again', async () => {
  const out = (k: string, v: unknown): void => console.log('OUT', k, JSON.stringify(v))
  await surveyed()
  const at = useCyberspace.getState().cursor, s0 = terrainSession!
  const slot = s0.world.slotAtCs(Number(at.x - s0.world.origin.x), Number(at.y - s0.world.origin.y), Number(at.z - s0.world.origin.z))!, base = slot.base, key = slot.key
  const find = (): [number, number, number] => {
    const s = terrainSession!
    for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (s.world.locate(x, y, z).slot?.key === key && s.world.blockCs(x, y, z) === EMPTY && T().inventory.counts[42]) { if (T().place(null, { cell: [x, y, z], eye: null })) return [x, y, z] }
    throw new Error('no air')
  }
  const ID = 42
  T().carry(ID, 1); T().assignSlot(ID, 8); T().selectSlot(T().inventory.hotbar.indexOf(ID))
  const cell = find(), c = terrainSession!.world.locate(...cell).cell
  const have = (): number => T().inventory.counts[ID] ?? 0
  await flush('t')
  const [old] = await kept()
  out('placed under the old key', { bag: have(), sent: published.length })
  await reload(1); await settle(500)
  const fresh = builderRecord(me())!.current!
  // The next visit, every read answered: how a player who had it before opens it today.
  await reload(0); await settle(1500)
  out('next visit', { same: builderRecord(me())!.current === fresh })
  out('replaced', { changed: fresh !== old, shows: terrainSession!.world.blockCs(...cell) })
  out('mined', { ok: T().mine({ cell, normal: [0, 1, 0], distance: 1 }), bag: have(), shows: terrainSession!.world.blockCs(...cell) })
  held.push(await useCyberspace.getState().signEvent(spawnTemplate(me(), Math.floor(Date.now() / 1000) + 1)))
  await confirmTags(); await settle(300); await flush('t'); await settle(500)
  const seen = async (): Promise<unknown> => {
    const { key: rk, lookupId } = chunkRegionKey(base), layers: StackLayer[] = []
    for (const ev of held.filter((e) => e.kind === LAYER_KIND)) {
      const r = await readLayer(ev, { verify: (e) => verifyEvent(e as never), key: rk, lookupId, ground: async (plane, rev) => generate({ ...base, plane }, null, rev).blocks, keyStatus: async () => (builderKeyValid(ev.pubkey, held.filter((e) => e.kind === 3333)) ? 'valid' : 'void') })
      if (r.status === 'counted') layers.push(r.layer)
    }
    return { layers: layers.map((l) => (l.builder === old ? 'old' : 'new')), value: resolveStack(layers, base.plane as 0 | 1, { me: 'f'.repeat(64), follows: new Set(), home: () => false }).values[c] }
  }
  out('shared under the new key', { shows: terrainSession!.world.blockCs(...cell), stranger: await seen(), words: useShare.getState().words })
  out('mined again', { ok: terrainSession!.world.blockCs(...cell) > 0 && T().mine({ cell, normal: [0, 1, 0], distance: 1 }), bag: have() })
  await flush('t'); await settle(500)
  out('shared again', { shows: terrainSession!.world.blockCs(...cell), stranger: await seen(), bag: have() })
}, 60_000)
