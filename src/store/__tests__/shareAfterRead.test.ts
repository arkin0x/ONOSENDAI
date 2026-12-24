/**
 * shareAfterRead.test.ts - a chunk of yours is shared only with every block this device keeps of it
 * (store/terrainShare.ts publishChunk). Against a mock relay; every key is a throwaway.
 */

import '../../test/quietClock'
import 'fake-indexeddb/auto'
import { IDBFactory, IDBIndex, IDBObjectStore } from 'fake-indexeddb'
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

import { verifyEvent } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../useTerrain'
import { chunkRegionKey, confirmTags, flush, resetShare, sceneDraws, setShareDeps } from '../terrainShare'
import { forgetBuilderRecords } from '../../lib/terrain/builderKey'
import { chunkOf, type ChunkBase } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import type { GroundRevision } from '../../lib/terrain/groundRevision'
import { EMPTY } from '../../lib/terrain/blocks'
import { LAYER_KIND, builderKeyValid, changesOf, parsePlaintext } from '../../lib/terrain/blockLayer'
import { decryptForRegion } from '../../lib/shardCrypto'
import { spawnTemplate, type NostrEvent } from '../../lib/events'

const T = () => useTerrain.getState()
const me = (): string => useCyberspace.getState().identity.pubkey
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))

let held: NostrEvent[] = []
let published: NostrEvent[] = []
let base: ChunkBase

/** The page loaded again: nothing is left but what the device keeps. */
async function reload(): Promise<void> {
  if (T().active) await T().exit()
  await settle(100)
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  resetShare()
  forgetBuilderRecords()
  await T().enter()
  await settle(150)
}
/** To the other plane and back, the page still open: the field here is a new one. */
async function awayAndBack(): Promise<void> {
  const here = useCyberspace.getState().plane
  for (const plane of [here === 0 ? 1 : 0, here] as const) { useCyberspace.setState({ plane }); await syncTerrain(); await settle() }
}

type Cell = [number, number, number]
/** Mine the first block there is, `not` this one: where it stood. */
function mineOne(not: Cell | null = null): Cell {
  const s = terrainSession!
  for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
    if (String([x, y, z]) !== String(not) && s.world.blockCs(x, y, z) !== EMPTY && T().mine({ cell: [x, y, z], normal: [0, 1, 0], distance: 1 })) return [x, y, z]
  }
  throw new Error('nothing to mine')
}
async function surveyed(): Promise<void> {
  const s = terrainSession!, at = useCyberspace.getState().cursor
  await T().survey(s.world.slotAtCs(Number(at.x - s.world.origin.x), Number(at.y - s.world.origin.y), Number(at.z - s.world.origin.z))!.key)
}
/** The cells the layer says you changed that went out last. */
async function shared(): Promise<number[]> {
  const ev = published.filter((e) => e.kind === LAYER_KIND).at(-1)!
  const p = parsePlaintext((await decryptForRegion(chunkRegionKey(base).key, ev.tags.find((t) => t[0] === 'encrypted')![2]))!)!
  const r = p.planes[0].ground as GroundRevision, ground = generate(base, null, r).blocks
  return [...changesOf(p, () => ground).get(base.plane as 0 | 1)!.cells.keys()]
}
const layers = (): number => published.filter((e) => e.kind === LAYER_KIND).length
/** One block mined here and shared, as any player does. `went`: what went out, with the cell you stand in where the survey put it in rock (useTerrain.ts clearWalker). */
async function oneShared(): Promise<{ cell: Cell; went: number[] }> {
  await surveyed()
  const cell = mineOne()
  await flush('test'); await settle()
  expect(layers()).toBe(1)
  const went = await shared()
  expect([1, 2]).toContain(went.length)
  return { cell, went }
}
/** Storage whose reads of rows whose key holds `what` fail, until let go. */
function failing(what: string, how: 'get' | 'getAll' = 'get'): () => void {
  let on = true
  const owner = how === 'get' ? IDBObjectStore.prototype : IDBIndex.prototype, real = (owner as never)[how] as (k: unknown) => unknown
  vi.spyOn(owner as IDBObjectStore, how).mockImplementation(function (this: unknown, k: unknown) {
    if (on && String(k).includes(what)) throw new Error('a read that fails')
    return real.call(this, k)
  } as never)
  return () => { on = false }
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

describe('a chunk shared before', () => {
  it('storage does not open after a trip to the other plane: nothing goes out in its place', async () => {
    const { cell, went } = await oneShared()
    door.refuses = true
    await awayAndBack()
    expect(terrainSession!.kept).toBe('memory')
    await surveyed(); mineOne(cell)
    await flush('test'); await settle(100)
    expect(layers()).toBe(1)
    // Opened again, it goes on from the blocks kept.
    door.refuses = false
    await reload()
    mineOne()
    await flush('test'); await settle(100)
    expect(layers()).toBe(2)
    const now = await shared()
    expect(now).toEqual(expect.arrayContaining(went))
    expect(now.length).toBeGreaterThan(went.length)
  })

  it('its blocks could not be read: it waits, then goes out with all of them', async () => {
    const { cell, went } = await oneShared()
    const mend = failing(base.x.toString(16), 'getAll')
    await reload()
    mineOne(cell)
    await flush('test'); await settle(100)
    expect(layers()).toBe(1)
    mend()
    await flush('test'); await settle(100)
    expect(layers()).toBe(2)
    const now = await shared()
    expect(now).toEqual(expect.arrayContaining(went))
    expect(now.length).toBeGreaterThan(went.length)
  })

  it('what went out before could not be read: it waits, then goes out with all of them', async () => {
    const { went } = await oneShared()
    await reload()
    const mend = failing('|layer|')
    mineOne()
    await flush('test'); await settle(100)
    expect(layers()).toBe(1)
    mend()
    await flush('test'); await settle(100)
    expect(layers()).toBe(2)
    const now = await shared()
    expect(now).toEqual(expect.arrayContaining(went))
    expect(now.length).toBeGreaterThan(went.length)
  })
})
