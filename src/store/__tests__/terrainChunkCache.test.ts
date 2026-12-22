/**
 * terrainChunkCache.test.ts - other builders' TERRAIN layers kept on the
 * device (lib/terrain/layerCache.ts, store/terrainShare.ts drawCached and
 * keepCopy), against a mock relay that honours `since`: nothing here reaches
 * any real relay, and every key is a throwaway.
 *
 * - A chunk you come back to draws from the device at once: nothing waits for the relay,
 *   no builder key looked up.
 * - The next read asks only for what changed since the last (`since`, with
 *   the overlap), applies new and replaced layers and keeps them; a full read
 *   an hour on lets go of a layer the relay no longer holds.
 * - A builder key found retired takes its kept layers off the screen and out
 *   of the store, in every chunk.
 * - A forged event is never written, and a forged row is never drawn.
 * - Bounded: the chunks visited longest ago go first; a full disk makes room.
 * - Per identity: one identity's rows are never read or evicted for another.
 * - No IndexedDB, or a failing one: the relay alone, as before.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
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

import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { LOOK_FOLLOW_MS, lookMoved, setTerrainSession, syncTerrain, terrainSession, terrainShareHost, useTerrain } from '../useTerrain'
import { BASE_RING, MOUSE_RING, setFieldRing } from '../../terrain/fieldRing'
import { chunkMode, fullOffsets, noteAhead, resetAhead } from '../../terrain/ahead'
import { LOOK_REST_MS, noteLook, resetLook } from '../../terrain/lookCentre'
import { FULL_EVERY_S, READ_RING, SINCE_OVERLAP_S, authorClaims, cacheSettled, chunkRead, chunkRegionKey, chunksAround, confirmTags, drawCachedChunks, lookBases, readChunks, readNear, resetShare, sceneDraws, setShareDeps, surveyedForYou } from '../terrainShare'
import { builderRecord, deviceKeys, forgetBuilderRecords } from '../../lib/terrain/builderKey'
import { hexToBytes } from '../../lib/events'
import { chunkKey, chunkOf, type ChunkBase } from '../../lib/terrain/coords'
import { generate, type GroundRevision } from '../../lib/terrain/generate'
import { EMPTY } from '../../lib/terrain/blocks'
import type { KeyStatus } from '../../lib/terrain/layerReader'
import { LAYER_KIND, builderKeyValid, layerTags, nextPlaintext, plaintextJson } from '../../lib/terrain/blockLayer'
import { encryptForRegion } from '../../lib/shardCrypto'
import { spawnTemplate, type NostrEvent } from '../../lib/events'
import { LayerCache, openLayerCacheDb, type CacheWrite } from '../../lib/terrain/layerCache'
import type { Filter } from 'nostr-tools/filter'

const T = () => useTerrain.getState()
const me = (): string => useCyberspace.getState().identity.pubkey
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))
const sign = (t: { kind: number; created_at: number; tags: string[][]; content: string }) => useCyberspace.getState().signEvent(t)
const nowS = (): number => Math.floor(Date.now() / 1000)

/** The mock canonical relay: addressable layers replace by (pubkey, d), and `since` is honoured. */
let held: NostrEvent[] = []
let asked: Filter[] = []
let keyAsks = 0
/** Added to the clock the reader sees (ms). */
let ahead = 0

function matches(f: Filter, e: NostrEvent): boolean {
  if (f.ids && !f.ids.includes(e.id)) return false
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  if (f.since !== undefined && e.created_at < f.since) return false
  for (const [k, v] of Object.entries(f)) {
    if (!/^#[a-zA-Z]$/.test(k)) continue
    if (!e.tags.some((t) => t[0] === k[1] && (v as string[]).includes(t[1]))) return false
  }
  return true
}

function hold(ev: NostrEvent): void {
  if (ev.kind === LAYER_KIND) {
    const d = ev.tags.find((t) => t[0] === 'd')![1]
    held = held.filter((e) => !(e.kind === LAYER_KIND && e.pubkey === ev.pubkey && e.tags.some((t) => t[0] === 'd' && t[1] === d)))
  }
  held.push(ev)
}

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n, plane: 0 as const }

function standAt(p: { x: bigint; y: bigint; z: bigint; plane: number }): void {
  const at = { x: p.x, y: p.y, z: p.z }
  useCyberspace.setState({ position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: p.plane as 0 | 1, walking: false, spectate: null, exploreIndex: null, transit: null })
}

/** The relay, the key lookups and the clock as the tests set them; `cache` the device's copy (a new LayerCache is a reload). */
function deps(cache: LayerCache | null, over: Parameters<typeof setShareDeps>[0] = {}): void {
  setShareDeps({
    live: () => false,
    publish: async () => ({ ok: true }),
    query: async (f) => { asked.push(f); return held.filter((e) => matches(f, e)) },
    keyStatus: async (author, keys) => { keyAsks++; return new Map<string, KeyStatus>(keys.map((k) => [k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'])) },
    ground: async (b, r) => generate(b, null, r).blocks,
    muted: () => new Set(),
    follows: async () => [],
    othersNear: () => false,
    verify: (ev) => verifyEvent(ev as never),
    now: () => Date.now() + ahead,
    cache,
    ...over,
  })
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
  asked = []
  keyAsks = 0
  ahead = 0
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ events: [], signerKind: 'local' })
  deps(new LayerCache())
})

afterEach(async () => {
  if (T().active) await T().exit()
  sceneDraws(false)
})

/** A throwaway builder whose spawn names their builder key (held by the relay). */
function stranger(): { pubkey: string; builder: Uint8Array; sk: Uint8Array } {
  const sk = generateSecretKey()
  const pubkey = getPublicKey(sk)
  const builder = generateSecretKey()
  const st = spawnTemplate(pubkey, nowS() - 3 * 86400)
  hold(finalizeEvent({ ...st, tags: [...st.tags, ['builder', getPublicKey(builder)]] }, sk) as unknown as NostrEvent)
  return { pubkey, builder, sk }
}

/** A layer by `who` in `base` setting these cells, made at `createdAt`; held by the relay unless `keep` is false. */
async function layerBy(who: { pubkey: string; builder: Uint8Array }, base: ChunkBase, cells: Record<number, number>, createdAt: number, keep = true): Promise<NostrEvent> {
  const g = generate(base, null, 2).blocks
  const values = g.slice()
  for (const [c, v] of Object.entries(cells)) values[Number(c)] = v
  const plain = nextPlaintext(null, base.plane as 0 | 1, values, g, { revision: 2, surveyed: createdAt }, [])!
  const { key, lookupId } = chunkRegionKey(base)
  const ev = finalizeEvent({ kind: LAYER_KIND, created_at: createdAt, tags: layerTags({ lookupId, author: who.pubkey, encrypted: await encryptForRegion(key, plaintextJson(plain)) }), content: '' }, who.builder) as unknown as NostrEvent
  if (keep) hold(ev)
  return ev
}

/** Open TERRAIN at HEAD (its builder key named); the chunk, cell helpers, an air cell and the field. */
async function atHead() {
  standAt(HEAD)
  await T().enter()
  const spawn = await sign(spawnTemplate(me(), nowS()))
  hold(spawn)
  await confirmTags()
  await settle(100)
  expect(builderRecord(me())?.current).toBeTruthy()
  const base = chunkOf(HEAD.x, HEAD.y, HEAD.z, 0)
  const g = generate(base).blocks
  const s = terrainSession!
  const at = (c: number): [number, number, number] => [Number(base.x - s.world.origin.x) + (c & 31), Number(base.y - s.world.origin.y) + (c >> 10), Number(base.z - s.world.origin.z) + ((c >> 5) & 31)]
  const airs: number[] = []
  for (let c = 32767; c >= 0 && airs.length < 4; c--) if (g[c] === EMPTY) airs.push(c)
  return { base, at, airs, s }
}

/** A reload: the share's memory forgotten (statuses, decodes, the session), the database kept, a new cache over it. */
function reload(over: Parameters<typeof setShareDeps>[0] = {}): LayerCache {
  resetShare()
  const cache = new LayerCache()
  deps(cache, over)
  asked = []
  keyAsks = 0
  // The scene draws blocks again, as after a reload: it reads round you with these deps.
  sceneDraws(true)
  return cache
}

const never = <T,>(): Promise<T> => new Promise<T>(() => { /* never answers */ })

describe('a chunk you come back to draws from the device at once', () => {
  it('drawn without waiting for the relay and with no builder key looked up; the relay read after asks only since the last read', async () => {
    const { base, at, airs, s } = await atHead()
    const who = stranger()
    await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60)
    await readChunks([base])
    await cacheSettled()
    await settle(200)
    expect(s.world.blockCs(...at(airs[0]))).toBe(8)
    const readAt = nowS()

    // Back after a reload, with a relay and key lookups that never answer: drawn from the device alone (the relay is
    // asked, as ever, but nothing waits for it).
    reload({ query: async (f) => { asked.push(f); return never() }, keyStatus: async () => { keyAsks++; return never() } })
    // The field drawn as it would be without anyone else's blocks, before the copy is read.
    terrainShareHost.redisplay(chunkKey(base))
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(EMPTY)
    await drawCachedChunks([base])
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(8)
    expect(keyAsks).toBe(0)

    // The relay read that follows asks only for what is newer than the last read, with the overlap.
    reload()
    await readChunks([base])
    const layerAsks = asked.filter((f) => f.kinds?.includes(LAYER_KIND))
    expect(layerAsks).toHaveLength(1)
    expect(layerAsks[0].since).toBeGreaterThanOrEqual(readAt - SINCE_OVERLAP_S - 2)
    expect(layerAsks[0].since).toBeLessThanOrEqual(readAt - SINCE_OVERLAP_S + 2)
  })
})

describe('the chunks round where a third-person camera looks load from the device, never the relay (owner, 2026-12-03)', () => {
  afterEach(() => resetLook())

  it('asks the relay for none of them: kept builds drawn from the device, the rest as you built them over generated ground', async () => {
    const { base, airs, s } = await atHead()
    const off = (dx: number): ChunkBase => ({ ...base, x: base.x + 32n * BigInt(dx) })
    const cell = (b: ChunkBase, c: number): [number, number, number] => [Number(b.x - s.world.origin.x) + (c & 31), Number(b.y - s.world.origin.y) + (c >> 10), Number(b.z - s.world.origin.z) + ((c >> 5) & 31)]
    // Five chunks off: someone's build, read once before (so the device kept it). Six off: someone's build the device
    // never kept. Four off: a chunk you surveyed, with nobody else's build kept.
    const kept = off(5), unkept = off(6), yours = off(4)
    const who = stranger()
    await layerBy(who, kept, { [airs[0]]: 8 }, nowS() - 60)
    await readChunks([kept])
    await cacheSettled()
    await layerBy(who, unkept, { [airs[1]]: 42 }, nowS() - 30)
    s.surveyedKeys.add(chunkKey(yours))

    // A reload: the page forgets what it read; the relay read round you goes on as ever.
    reload()
    await settle(300)
    const before = asked.length
    // TERRAIN opened in first-person WALK; a third-person view of it now (WALK never has a look centre).
    useCyberspace.setState({ walking: false })
    // The camera's target rests five chunks off: the look centre.
    const look = { x: HEAD.x + 5n * 32n, y: HEAD.y, z: HEAD.z }
    const head = { x: HEAD.x, y: HEAD.y, z: HEAD.z }
    noteLook(look, head, 0, 0)
    expect(noteLook(look, head, 0, LOOK_REST_MS)).toBe(true)
    lookMoved()
    await settle(LOOK_FOLLOW_MS + 600)
    const S = terrainSession!

    // Not one ask of the relay for a chunk round the look centre.
    const round = new Set(lookBases(look, head, 0).map((b) => chunkRegionKey(b).lookupId))
    expect(round.has(chunkRegionKey(kept).lookupId)).toBe(true)
    const lookAsks = asked.slice(before).filter((f) => ((f as Record<string, string[]>)['#d'] ?? []).some((id) => round.has(id)))
    expect(lookAsks).toHaveLength(0)
    expect(asked.slice(before).filter((f) => f.kinds?.includes(LAYER_KIND))).toHaveLength(0)

    // The build the device kept is drawn.
    expect(S.world.slotByKey(chunkKey(kept))?.blocks).toBeTruthy()
    expect(S.world.blockCs(...cell(kept, airs[0]))).toBe(8)
    // The one it never kept is not: nothing is known of it until the chunks round you reach it.
    expect(S.world.slotByKey(chunkKey(unkept))?.blocks ?? null).toBeNull()
    // Yours: drawn over its generated ground.
    const slot = S.world.slotByKey(chunkKey(yours))
    expect(slot?.blocks).toBeTruthy()
    expect([...slot!.generated!]).toEqual([...generate(yours, null, (slot!.revision ?? 2) as GroundRevision).blocks])
  })
})

describe('the wider ring round you (terrain/fieldRing.ts, owner 2026-12-09: "id like to make chunks visible at a greater distance")', () => {
  afterEach(() => setFieldRing(BASE_RING))

  it('loads the chunks past the relay ring from the device alone: kept builds drawn, yours over generated ground, the relay asked only as far as ever', async () => {
    setFieldRing(MOUSE_RING)
    const { base, airs, s } = await atHead()
    const off = (dx: number): ChunkBase => ({ ...base, x: base.x + 32n * BigInt(dx) })
    const cell = (b: ChunkBase, c: number): [number, number, number] => [Number(b.x - s.world.origin.x) + (c & 31), Number(b.y - s.world.origin.y) + (c >> 10), Number(b.z - s.world.origin.z) + ((c >> 5) & 31)]
    // Three chunks off: someone's build, read once before (so the device kept it). Three off the other way along z:
    // someone's build the device never kept. Three the other way along x: a chunk you surveyed.
    const kept = off(3), unkept: ChunkBase = { ...base, z: base.z + 96n }, yours = off(-3)
    const who = stranger()
    await layerBy(who, kept, { [airs[0]]: 8 }, nowS() - 60)
    await readChunks([kept])
    await cacheSettled()
    await layerBy(who, unkept, { [airs[1]]: 42 }, nowS() - 30)
    s.surveyedKeys.add(chunkKey(yours))

    // A reload: the page forgets what it read; the read round you goes on.
    reload()
    // Arriving: what the device kept is drawn out to the whole ring at once (a relay read left from before may still
    // be under way; nothing here waits for it).
    void readNear(true)
    await settle(300)
    await syncTerrain()
    await settle(300)
    const S = terrainSession!

    // Whatever the relay is asked, it is never for a chunk past READ_RING.
    const head = { x: HEAD.x, y: HEAD.y, z: HEAD.z }
    const inner = new Set(chunksAround(head, 0, READ_RING).map((b) => chunkRegionKey(b).lookupId))
    const outer = new Set(chunksAround(head, 0, MOUSE_RING).map((b) => chunkRegionKey(b).lookupId).filter((id) => !inner.has(id)))
    const ids = asked.filter((f) => f.kinds?.includes(LAYER_KIND)).flatMap((f) => (f as Record<string, string[]>)['#d'] ?? [])
    expect(ids.some((id) => outer.has(id))).toBe(false)

    // The build the device kept is drawn; the one it never kept is not yet; yours is, over its generated ground.
    expect(S.world.blockCs(...cell(kept, airs[0]))).toBe(8)
    expect(S.world.slotByKey(chunkKey(unkept))?.blocks ?? null).toBeNull()
    const slot = S.world.slotByKey(chunkKey(yours))
    expect(slot?.blocks).toBeTruthy()
    expect([...slot!.generated!]).toEqual([...generate(yours, null, (slot!.revision ?? 2) as GroundRevision).blocks])
  })
})

describe('while the field leans ahead (terrain/ahead.ts)', () => {
  afterEach(() => { resetAhead(); useCyberspace.setState({ walking: false }) })

  it('what the device kept ahead is drawn on arriving, its key worked out in turn, once a chunk however often you step', async () => {
    const { base, airs, s } = await atHead()
    const who = stranger()
    const lean = (): void => {
      const at = [HEAD.x - s.world.origin.x, HEAD.y - s.world.origin.y, HEAD.z - s.world.origin.z].map((v) => Number(v) / 32) as [number, number, number]
      noteAhead(true, [1, 0, 0], at, true, BASE_RING, performance.now())
    }
    lean()
    expect(chunkMode.old).toBe(false)
    const here = [0, 1, 2].map((i) => Math.floor([HEAD.x - s.world.origin.x, HEAD.y - s.world.origin.y, HEAD.z - s.world.origin.z].map(Number)[i] / 32))
    const dx = Math.max(...fullOffsets().filter((o) => o[1] === here[1] && o[2] === here[2]).map((o) => o[0] - here[0]))
    expect(dx).toBeGreaterThan(READ_RING)
    const kept: ChunkBase = { ...base, x: base.x + 32n * BigInt(dx) }
    await layerBy(who, kept, { [airs[0]]: 8 }, nowS() - 60)
    await readChunks([kept])
    await cacheSettled()
    let loads = 0
    const cache = reload(), load = cache.load.bind(cache)
    cache.load = (...a) => { loads++; return load(...a) }
    lean()
    // It leans only while you walk or fly.
    useCyberspace.setState({ walking: true })
    void readNear(true)
    for (let i = 0; i < 20; i++) { void readNear(); await settle(15) }
    await syncTerrain()
    await settle(300)
    const S = terrainSession!
    expect(S.world.blockCs(Number(kept.x - S.world.origin.x) + (airs[0] & 31), Number(kept.y - S.world.origin.y) + (airs[0] >> 10), Number(kept.z - S.world.origin.z) + ((airs[0] >> 5) & 31))).toBe(8)
    expect(loads).toBeGreaterThan(0)
    expect(loads).toBeLessThanOrEqual(3)
    const id = chunkRegionKey(kept).lookupId
    expect(asked.filter((f) => f.kinds?.includes(LAYER_KIND)).flatMap((f) => (f as Record<string, string[]>)['#d'] ?? [])).not.toContain(id)
  })
})

describe('what changed since the last read', () => {
  it('new and replaced layers are drawn and kept; an hour on, a full read lets go of a layer the relay no longer holds', async () => {
    const { base, at, airs } = await atHead()
    const a = stranger(), b = stranger()
    await layerBy(a, base, { [airs[0]]: 8 }, nowS() - 120)
    await readChunks([base])
    await cacheSettled()

    // A replaced (a's newer version moves the block) and a new one (b), both since the last read.
    reload()
    await layerBy(a, base, { [airs[1]]: 8 }, nowS() - 5)
    await layerBy(b, base, { [airs[2]]: 42 }, nowS() - 5)
    await readChunks([base])
    await cacheSettled()
    await settle(200)
    const S = terrainSession!
    expect(asked.filter((f) => f.kinds?.includes(LAYER_KIND)).every((f) => typeof f.since === 'number')).toBe(true)
    expect(S.world.blockCs(...at(airs[0]))).toBe(EMPTY)
    expect(S.world.blockCs(...at(airs[1]))).toBe(8)
    expect(S.world.blockCs(...at(airs[2]))).toBe(42)
    const kept = await new LayerCache().load(me(), [chunkRegionKey(base).lookupId])
    const evs = kept.chunks.get(chunkRegionKey(base).lookupId)!.events
    expect(evs).toHaveLength(2)
    expect(new Set(evs.map((e) => e.pubkey))).toEqual(new Set([getPublicKey(a.builder), getPublicKey(b.builder)]))

    // The relay lets go of b's layer (a deletion it honoured). A read for what changed cannot see that; a full read an hour on does.
    held = held.filter((e) => e.pubkey !== getPublicKey(b.builder))
    reload()
    ahead = (FULL_EVERY_S + 60) * 1000
    await readChunks([base])
    await cacheSettled()
    await settle(200)
    expect(asked.filter((f) => f.kinds?.includes(LAYER_KIND)).some((f) => f.since === undefined)).toBe(true)
    expect(terrainSession!.world.blockCs(...at(airs[2]))).toBe(EMPTY)
    expect(terrainSession!.world.blockCs(...at(airs[1]))).toBe(8)
    const after = await new LayerCache().load(me(), [chunkRegionKey(base).lookupId])
    expect(after.chunks.get(chunkRegionKey(base).lookupId)!.events.map((e) => e.pubkey)).toEqual([getPublicKey(a.builder)])
  })
})

describe('a builder key found retired', () => {
  it('its kept layers are drawn at once, then taken off the screen and out of the store in every chunk once the relay says so', async () => {
    const { base, at, airs } = await atHead()
    const other: ChunkBase = { ...base, x: base.x + 32n }
    const who = stranger()
    await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60)
    await layerBy(who, other, { [airs[0]]: 8 }, nowS() - 60)
    await readChunks([base, other])
    await cacheSettled()
    const idA = chunkRegionKey(base).lookupId, idB = chunkRegionKey(other).lookupId
    const before = await new LayerCache().load(me(), [idA, idB])
    expect(before.chunks.get(idB)!.events).toHaveLength(1)
    expect(before.verdicts.get(`${who.pubkey}|${getPublicKey(who.builder)}`)?.status).toBe('valid')

    // Retired since (signed by the author, with its R tag); the device does not know yet.
    hold(finalizeEvent({ kind: 3333, created_at: nowS(), tags: [['A', 'hop'], ['builder-retire', getPublicKey(who.builder)], ['R', getPublicKey(who.builder)]], content: '' }, who.sk) as unknown as NostrEvent)
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => { release = r })
    reload({ keyStatus: async (author, keys) => { keyAsks++; await gate; return new Map<string, KeyStatus>(keys.map((k) => [k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'])) } })
    await drawCachedChunks([base])
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(8)
    // The relay's answer comes: off the screen, and out of the store, the other chunk's row too (it was not read).
    const reading = readChunks([base])
    await settle(50)
    release()
    await reading
    await cacheSettled()
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(EMPTY)
    const after = await new LayerCache().load(me(), [idA, idB])
    expect(after.chunks.get(idA)!.events).toHaveLength(0)
    expect(after.chunks.get(idB)!.events).toHaveLength(0)

    // Back again: nothing of that key is drawn from the device.
    reload({ query: async () => never(), keyStatus: async () => never() })
    await drawCachedChunks([base])
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(EMPTY)
  })
})

describe('forged events', () => {
  it('a forged layer from the relay is never written; a forged row on the device is never drawn', async () => {
    const { base, at, airs } = await atHead()
    const who = stranger()
    const real = await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60, false)
    // The same layer with its plaintext swapped for another chunk's cells under the same id and signature.
    const other = await layerBy(who, base, { [airs[1]]: 42 }, nowS() - 60, false)
    // As it would come off a socket: fresh JSON, so no "verified" mark carried over from signing (nostr-tools verifiedSymbol).
    const forged = JSON.parse(JSON.stringify({ ...real, tags: other.tags })) as NostrEvent
    held.push(forged)
    await readChunks([base])
    await cacheSettled()
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[1]))).toBe(EMPTY)
    const id = chunkRegionKey(base).lookupId
    const kept = await new LayerCache().load(me(), [id])
    expect(kept.chunks.get(id)?.events ?? []).toHaveLength(0)

    // Planted on the device under a valid verdict (as another script could): checked again when it comes out, never drawn.
    const plant = new LayerCache()
    const w: CacheWrite = { chunks: [{ lookupId: id, events: [forged], readAt: nowS(), fullAt: nowS(), visited: Date.now() }], verdicts: [{ author: who.pubkey, builder: getPublicKey(who.builder), status: 'valid', at: Date.now() }], voids: [] }
    await plant.save(me(), w)
    expect((await new LayerCache().load(me(), [id])).chunks.get(id)!.events).toHaveLength(1)
    reload({ query: async () => never(), keyStatus: async () => never() })
    await drawCachedChunks([base])
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[1]))).toBe(EMPTY)
  })
})

describe('a draw from the device only draws', () => {
  it('until the relay has read the chunk it is not read, not surveyed for you, and claims nothing; then it is', async () => {
    const { base, at, airs } = await atHead()
    const key = chunkKey(base)
    const who = stranger()
    await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60)
    await readChunks([base])
    await cacheSettled()
    await settle(200)
    expect(surveyedForYou(key)).toBe(true)
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => { release = r })
    reload({ query: async (f) => { asked.push(f); await gate; return held.filter((e) => matches(f, e)) } })
    await drawCachedChunks([base])
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(8)
    expect(chunkRead(key)).toBe(false)
    expect(surveyedForYou(key)).toBe(false)
    expect(authorClaims(key)).toEqual([])
    const reading = readChunks([base])
    release()
    await reading
    await settle(200)
    expect(chunkRead(key)).toBe(true)
    expect(surveyedForYou(key)).toBe(true)
  })
})

describe('the device copy failing in other ways', () => {
  it('a read of the device that never answers leaves the relay read to draw, soon', async () => {
    const { base, at, airs } = await atHead()
    const who = stranger()
    await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60)
    resetShare()
    deps(null, { cache: { load: () => never(), save: async () => ({ missing: [] }) } })
    sceneDraws(true)
    const t0 = Date.now()
    await readChunks([base])
    await settle(200)
    expect(Date.now() - t0).toBeLessThan(5000)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(8)
  })

  it('kept rows that fail their check are not drawn, and the chunk is read in full again (no since)', async () => {
    const { base, at, airs } = await atHead()
    const who = stranger()
    await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60)
    await readChunks([base])
    await cacheSettled()
    // The load-time check alone throws them out (candidates would let these real events through).
    reload({ verifyMany: async () => [], query: async (f) => { asked.push(f); return never() }, keyStatus: async () => never() })
    terrainShareHost.redisplay(chunkKey(base))
    await drawCachedChunks([base])
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(EMPTY)
    reload({ verifyMany: async () => [] })
    await readChunks([base])
    expect(asked.filter((f) => f.kinds?.includes(LAYER_KIND)).every((f) => f.since === undefined)).toBe(true)
  })

  it('a write that fails is written whole on a later read', async () => {
    const { base } = await atHead()
    const who = stranger()
    await layerBy(who, base, { [16]: 8 }, nowS() - 60)
    const inner = new LayerCache()
    let fail = true
    deps(null, { cache: { load: (o, ids) => inner.load(o, ids), save: async (o, w) => { if (fail) { fail = false; throw new Error('write failed') } return inner.save(o, w) } } })
    await readChunks([base])
    await cacheSettled()
    const id = chunkRegionKey(base).lookupId
    expect((await new LayerCache().load(me(), [id])).chunks.has(id)).toBe(false)
    await readChunks([base])
    await cacheSettled()
    expect((await new LayerCache().load(me(), [id])).chunks.get(id)!.events).toHaveLength(1)
  })
})

describe('no IndexedDB, or one that fails', () => {
  it('a cache that cannot open, and one whose reads and writes throw, leave the relay read as it was', async () => {
    const { base, at, airs } = await atHead()
    const who = stranger()
    await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60)
    deps(new LayerCache(() => Promise.reject(new Error('no IndexedDB'))))
    await readChunks([base])
    await cacheSettled()
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(8)

    resetShare()
    sceneDraws(true)
    const broken = { load: async () => { throw new Error('read failed') }, save: async () => { throw new Error('QuotaExceededError') } }
    deps(null, { cache: broken })
    await drawCachedChunks([base])
    await readChunks([base])
    await cacheSettled()
    await settle(200)
    expect(terrainSession!.world.blockCs(...at(airs[0]))).toBe(8)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The store on its own.

/** A layer event for a lookup id, by a fresh builder key for `author` (signed; the store does not check). */
function eventFor(lookupId: string, author: string, size = 0): NostrEvent {
  return finalizeEvent({ kind: LAYER_KIND, created_at: nowS(), tags: [['d', lookupId], ['p', author], ['encrypted', 'aes-256-gcm', 'x'.repeat(16 + size)], ['version', '1']], content: '' }, generateSecretKey()) as unknown as NostrEvent
}
const lid = (n: number): string => n.toString(16).padStart(64, '0')
const chunk = (id: string, ev: NostrEvent[], visited: number) => ({ lookupId: id, events: ev, readAt: 1, fullAt: 1, visited })

describe('the store: bounded, per identity, and a full disk', () => {
  const A = 'a'.repeat(64), B = 'b'.repeat(64), AUTH = 'c'.repeat(64)

  it('past the chunk bound the chunks visited longest ago go (never those being written), and a verdict with its last layer', async () => {
    const c = new LayerCache(openLayerCacheDb, { maxBytes: 1e9, maxChunks: 3 })
    const evs = [1, 2, 3, 4].map((n) => eventFor(lid(n), AUTH))
    for (const n of [1, 2, 3]) await c.save(A, { chunks: [chunk(lid(n), [evs[n - 1]], n)], verdicts: [{ author: AUTH, builder: evs[n - 1].pubkey, status: 'valid', at: n }], voids: [] })
    expect((await c.load(A, [lid(1), lid(2), lid(3)])).chunks.size).toBe(3)
    // Chunk 1 visited again: now 2 is the oldest.
    await c.save(A, { chunks: [{ lookupId: lid(1), readAt: 1, fullAt: 1, visited: 10 }], verdicts: [], voids: [] })
    await c.save(A, { chunks: [chunk(lid(4), [evs[3]], 11)], verdicts: [], voids: [] })
    const got = await new LayerCache().load(A, [lid(1), lid(2), lid(3), lid(4)])
    expect([...got.chunks.keys()].sort()).toEqual([lid(1), lid(4)])
    expect(got.verdicts.has(`${AUTH}|${evs[0].pubkey}`)).toBe(true)
    // The evicted chunks' verdicts went with their last layers (asked through a chunk that names those keys: none left).
    const all = await new LayerCache().load(A, [lid(2), lid(3)])
    expect(all.chunks.size).toBe(0)
  })

  it('past the byte bound the oldest go too', async () => {
    const c = new LayerCache(openLayerCacheDb, { maxBytes: 6000, maxChunks: 1000 })
    for (const n of [1, 2, 3, 4]) await c.save(A, { chunks: [chunk(lid(n), [eventFor(lid(n), AUTH, 2000)], n)], verdicts: [], voids: [] })
    const got = await new LayerCache().load(A, [lid(1), lid(2), lid(3), lid(4)])
    expect([...got.chunks.keys()].sort()).toEqual([lid(3), lid(4)])
  })

  it('one identity\'s rows are never read nor evicted for another; a switch deletes nothing', async () => {
    const small = new LayerCache(openLayerCacheDb, { maxBytes: 1e9, maxChunks: 1 })
    await small.save(B, { chunks: [chunk(lid(1), [eventFor(lid(1), AUTH)], 1), chunk(lid(2), [eventFor(lid(2), AUTH)], 2)], verdicts: [], voids: [] })
    await small.save(A, { chunks: [chunk(lid(1), [eventFor(lid(1), AUTH)], 1)], verdicts: [], voids: [] })
    await small.save(A, { chunks: [chunk(lid(3), [eventFor(lid(3), AUTH)], 3)], verdicts: [], voids: [] })
    const a = await new LayerCache().load(A, [lid(1), lid(2), lid(3)])
    const b = await new LayerCache().load(B, [lid(1), lid(2), lid(3)])
    expect([...a.chunks.keys()]).toEqual([lid(3)])
    expect([...b.chunks.keys()].sort()).toEqual([lid(1), lid(2)])
    // A void for A's key never touches B's row of the same key.
    const big = new LayerCache()
    const shared = eventFor(lid(5), AUTH)
    await big.save(B, { chunks: [chunk(lid(5), [shared], 5)], verdicts: [], voids: [] })
    await big.save(A, { chunks: [chunk(lid(5), [shared], 5)], verdicts: [], voids: [] })
    await big.save(A, { chunks: [], verdicts: [], voids: [{ author: AUTH, builder: shared.pubkey }] })
    expect((await new LayerCache().load(A, [lid(5)])).chunks.get(lid(5))!.events).toHaveLength(0)
    expect((await new LayerCache().load(B, [lid(5)])).chunks.get(lid(5))!.events).toHaveLength(1)
  })

  it('a chunk let go, written again with its times alone, is not made up as read and empty: it is reported missing', async () => {
    const c = new LayerCache()
    const r = await c.save(A, { chunks: [{ lookupId: lid(9), readAt: 5, fullAt: 5, visited: 5 }], verdicts: [], voids: [] })
    expect(r.missing).toEqual([lid(9)])
    expect((await new LayerCache().load(A, [lid(9)])).chunks.size).toBe(0)
  })

  it('a full disk makes room (the oldest quarter) and the write after goes in; a database that cannot open is a miss', async () => {
    const c = new LayerCache(openLayerCacheDb, { maxBytes: 1e9, maxChunks: 1000 })
    for (const n of [1, 2, 3, 4]) await c.save(A, { chunks: [chunk(lid(n), [eventFor(lid(n), AUTH)], n)], verdicts: [], voids: [] })
    const db = await openLayerCacheDb()
    const proto = Object.getPrototypeOf(db.transaction('layers', 'readonly').objectStore('layers')) as { put: (...a: unknown[]) => unknown }
    db.close()
    const put = proto.put
    let once = true
    proto.put = function (this: unknown, ...a: unknown[]) {
      if (once) { once = false; throw new DOMException('full', 'QuotaExceededError') }
      return put.apply(this, a)
    }
    try {
      await expect(c.save(A, { chunks: [chunk(lid(5), [eventFor(lid(5), AUTH)], 5)], verdicts: [], voids: [] })).rejects.toThrow()
    } finally { proto.put = put }
    await c.save(A, { chunks: [chunk(lid(5), [eventFor(lid(5), AUTH)], 5)], verdicts: [], voids: [] })
    const got = await new LayerCache().load(A, [lid(1), lid(2), lid(3), lid(4), lid(5)])
    expect([...got.chunks.keys()].sort()).toEqual([lid(2), lid(3), lid(4), lid(5)])

    const none = new LayerCache(() => Promise.reject(new Error('no IndexedDB')))
    await expect(none.save(A, { chunks: [chunk(lid(1), [], 1)], verdicts: [], voids: [] })).resolves.toEqual({ missing: [] })
    expect((await none.load(A, [lid(1)])).chunks.size).toBe(0)
  })
})

describe('review of #1086: what is written', () => {
  /** A LayerCache that also keeps every write asked of it. */
  function recording(): { cache: LayerCache; writes: CacheWrite[] } {
    const cache = new LayerCache()
    const writes: CacheWrite[] = []
    const save = cache.save.bind(cache)
    cache.save = (owner, w) => { writes.push(w); return save(owner, w) }
    return { cache, writes }
  }

  it('a verdict is dated when the relay decided it, never when it is written: old knowledge never pushes the 30 days on', async () => {
    const { base, airs } = await atHead()
    const who = stranger()
    await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60)
    const { cache, writes } = recording()
    // Each lookup answers, and the clock moves on 9 minutes before the write (a slow page, a long read).
    let askedAt = 0
    const plain = (author: string, keys: string[]) => new Map<string, KeyStatus>(keys.map((k) => [k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void']))
    deps(cache, { keyStatus: async (author, keys) => { const r = plain(author, keys); if (author === who.pubkey) { askedAt = Date.now() + ahead; ahead += 9 * 60_000 } return r } })
    await readChunks([base])
    await cacheSettled()
    const v = writes.flatMap((w) => w.verdicts).find((x) => x.author === who.pubkey)!
    expect(v.status).toBe('valid')
    expect(askedAt).toBeGreaterThan(0)
    // Dated by the lookup (it started before it was asked), never 9 minutes on, when written.
    expect(v.at).toBeLessThanOrEqual(askedAt)
  })

  it('this device\'s own keys\' layers are never written to the copy (their blocks are drawn from the device)', async () => {
    const { base, airs } = await atHead()
    const mine = deviceKeys(me())[0]
    expect(mine).toBeTruthy()
    await layerBy({ pubkey: me(), builder: hexToBytes(mine.sec) }, base, { [airs[1]]: 8 }, nowS() - 30)
    const who = stranger()
    await layerBy(who, base, { [airs[0]]: 8 }, nowS() - 60)
    const { cache, writes } = recording()
    deps(cache)
    await readChunks([base])
    await cacheSettled()
    const written = writes.flatMap((w) => w.chunks.flatMap((c) => c.events ?? []))
    expect(written.some((e) => e.pubkey === getPublicKey(who.builder))).toBe(true)
    expect(written.some((e) => e.pubkey === mine.pub)).toBe(false)
  })

  it('verdict rows are bounded per identity, the oldest decided going first (a void key\'s outlives its pulled layers otherwise)', async () => {
    const A = 'a'.repeat(64), B = 'b'.repeat(64), AUTH = 'c'.repeat(64)
    const c = new LayerCache(openLayerCacheDb, { maxBytes: 1e9, maxChunks: 1000, maxVerdicts: 4 })
    await c.save(B, { chunks: [], verdicts: [{ author: AUTH, builder: 'f'.repeat(64), status: 'void', at: 0 }], voids: [] })
    for (let n = 1; n <= 7; n++) await c.save(A, { chunks: [], verdicts: [{ author: AUTH, builder: String(n).repeat(64), status: 'void', at: n }], voids: [{ author: AUTH, builder: String(n).repeat(64) }] })
    const db = await openLayerCacheDb()
    const rows = await new Promise<Array<{ owner: string; at: number }>>((res, rej) => { const r = db.transaction('verdicts').objectStore('verdicts').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
    db.close()
    // Past 4, down to 90% of it (3), the oldest first: at the 5th, 1 and 2 go; at the 7th, 3 and 4. B's untouched.
    expect(rows.filter((r) => r.owner === A).map((r) => r.at).sort()).toEqual([5, 6, 7])
    expect(rows.filter((r) => r.owner === B)).toHaveLength(1)
  })
})
