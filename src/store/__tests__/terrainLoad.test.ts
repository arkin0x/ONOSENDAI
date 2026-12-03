/**
 * terrainLoad.test.ts - how much work a field round heavily changed chunks
 * costs to load (store/useTerrain.ts, store/terrainShare.ts), against a mock
 * relay with a delay: nothing here reaches any real relay, and every key is
 * a throwaway.
 *
 * The fixture: you stand in a chunk you surveyed and changed a great deal
 * (thousands of cells folded into your layer, and a log waiting); round you,
 * chunks that three other builders each changed by thousands of cells, at
 * ground revisions 2 and 3. What is drawn at the end is pinned (every chunk
 * against the blocks worked out from the layers by hand), and the work it
 * took is counted: grounds generated, chunks set, meshes and lights asked
 * for (a frame loop that takes every chunk marked, as scene/TerrainLayer.tsx
 * does).
 */

import 'fake-indexeddb/auto'
import { appendFileSync } from 'node:fs'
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

/** Every layer opened (decrypted), counted: a layer read again unchanged need not be opened again. */
const opened = { n: 0 }
vi.mock('../../lib/shardCrypto', async (orig) => {
  const real = await orig<typeof import('../../lib/shardCrypto')>()
  return { ...real, decryptForRegion: (...a: Parameters<typeof real.decryptForRegion>) => { opened.n++; return real.decryptForRegion(...a) } }
})

/** Every ground the field's blocks client makes, counted (the worker's most costly job). */
const made = { n: 0 }
vi.mock('../../lib/terrain/makeBlocksClient', async (orig) => {
  const real = await orig<typeof import('../../lib/terrain/makeBlocksClient')>()
  return {
    ...real,
    makeBlocksClient: () => {
      const c = real.makeBlocksClient()
      return { ...c, generateChunk: (...a: Parameters<typeof c.generateChunk>) => { made.n++; return c.generateChunk(...a) } }
    },
  }
})

import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../useTerrain'
import { chunkRegionKey, chunksAround, readChunks, resetShare, sceneDraws, setShareDeps } from '../terrainShare'
import { chunkKey, chunkOf, type ChunkBase } from '../../lib/terrain/coords'
import { generate, type GroundRevision } from '../../lib/terrain/generate'
import { EMPTY } from '../../lib/terrain/blocks'
import { builderKeyValid, LAYER_KIND, layerTags, nextPlaintext, plaintextJson } from '../../lib/terrain/blockLayer'
import { encryptForRegion } from '../../lib/shardCrypto'
import { encodeLayer } from '../../lib/terrain/layer'
import { foldChunk, openTerrainDb, opKey, writeOps, writeSurveyed } from '../../lib/terrain/terrainDb'
import { forgetBuilderRecords } from '../../lib/terrain/builderKey'
import { spawnTemplate, type NostrEvent } from '../../lib/events'
import type { KeyStatus } from '../../lib/terrain/layerReader'
import type { Filter } from 'nostr-tools/filter'
import { TerrainWorld } from '../../lib/terrain/world'
import { generateChunk } from '../../lib/terrain/blocksClient'

const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))
const me = (): string => useCyberspace.getState().identity.pubkey

/** The mock relay: answers after RELAY_MS, as a relay a continent away does. */
const RELAY_MS = 60
/** The relay's delay now (raised to time the read again: a delay this long leaves no room for a busy machine's jitter). */
let relayMs = RELAY_MS
const SLOW_MS = 400
/** A builder key's status takes longer: the author's movement actions are paged through (lib/terrain/builderStatus.ts). */
const STATUS_MS = 250
let held: NostrEvent[] = []
let asked = 0
/** Relay asks in flight now and at most, for layers and for builder keys, and each author's key lookups. */
const flight = { query: 0, queryPeak: 0, status: 0, statusPeak: 0 }
const statusAsks = new Map<string, number>()

function matches(f: Filter, e: NostrEvent): boolean {
  if (f.ids && !f.ids.includes(e.id)) return false
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  for (const [k, v] of Object.entries(f)) {
    if (!/^#[a-zA-Z]$/.test(k)) continue
    if (!e.tags.some((t) => t[0] === k[1] && (v as string[]).includes(t[1]))) return false
  }
  return true
}

/** Where you stand: a chunk away from anyone's home. */
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n, plane: 0 as const }
const HERE = chunkOf(HEAD.x, HEAD.y, HEAD.z, 0)
const near = (dx: number, dy: number, dz: number): ChunkBase => ({ x: HERE.x + 32n * BigInt(dx), y: HERE.y + 32n * BigInt(dy), z: HERE.z + 32n * BigInt(dz), plane: 0 })

let seed = 7
/** Cells each builder changed in a chunk (TERRAIN_LOAD_CHANGES sizes it for a measurement). */
const CHANGES = Number(process.env.TERRAIN_LOAD_CHANGES) || 3000
const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }

/** A builder's many changes: boxes dug out and built, as a player builds. */
function heavy(ground: Uint8Array, n: number): Uint8Array {
  const v = ground.slice()
  let left = n
  while (left > 0) {
    const x0 = Math.floor(rnd() * 28), z0 = Math.floor(rnd() * 28), y0 = Math.floor(rnd() * 28)
    const w = 1 + Math.floor(rnd() * 4), h = 1 + Math.floor(rnd() * 4), d = 1 + Math.floor(rnd() * 4)
    const id = rnd() < 0.5 ? EMPTY : 1 + Math.floor(rnd() * 20)
    for (let y = y0; y < y0 + h; y++) for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) { v[x + 32 * z + 1024 * y] = id; left-- }
  }
  return v
}

interface Builder { pubkey: string; builder: Uint8Array }
function stranger(): Builder {
  const sk = generateSecretKey()
  const pubkey = getPublicKey(sk)
  const builder = generateSecretKey()
  const st = spawnTemplate(pubkey, 1_790_000_000)
  held.push(finalizeEvent({ ...st, tags: [...st.tags, ['builder', getPublicKey(builder)]] }, sk) as unknown as NostrEvent)
  return { pubkey, builder }
}

async function layerAt(who: Builder, base: ChunkBase, revision: GroundRevision, createdAt: number, values: Uint8Array): Promise<void> {
  const ground = generate(base, null, revision).blocks
  const plain = nextPlaintext(null, 0, values, ground, { revision, surveyed: createdAt })!
  const { key, lookupId } = chunkRegionKey(base)
  held.push(finalizeEvent({ kind: LAYER_KIND, created_at: createdAt, tags: layerTags({ lookupId, author: who.pubkey, encrypted: await encryptForRegion(key, plaintextJson(plain)) }), content: '' }, who.builder) as unknown as NostrEvent)
}

/** What the scene's frame loop asks the blocks worker for: every chunk marked, taken each frame (scene/TerrainLayer.tsx). */
function frames(world: () => TerrainWorld | null): { meshes: number; lights: number; stop: () => void } {
  const out = { meshes: 0, lights: 0, stop: () => clearInterval(t) }
  const t = setInterval(() => {
    const w = world()
    if (!w) return
    for (const s of w.slots) {
      if (s.dirty && s.blocks) { s.dirty = false; out.meshes++ }
      if (s.lightDirty && s.blocks) { s.lightDirty = false; out.lights++ }
    }
  }, 16)
  return out
}

beforeEach(async () => {
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false })
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  resetShare()
  forgetBuilderRecords()
  held = []
  asked = 0
  made.n = 0
  opened.n = 0
  relayMs = RELAY_MS
  Object.assign(flight, { query: 0, queryPeak: 0, status: 0, statusPeak: 0 })
  statusAsks.clear()
  useWalk.setState({ gravity: false })
  await useCyberspace.getState().useNsec(nip19.nsecEncode(generateSecretKey()))
  useCyberspace.setState({ events: [], signerKind: 'local' })
  setShareDeps({
    live: () => false,
    publish: async () => ({ ok: true }),
    query: async (f) => {
      asked++
      if (f.kinds?.includes(LAYER_KIND)) flight.queryPeak = Math.max(flight.queryPeak, ++flight.query)
      await settle(relayMs)
      if (f.kinds?.includes(LAYER_KIND)) flight.query--
      return held.filter((e) => matches(f, e))
    },
    keyStatus: async (author, keys) => {
      asked++
      statusAsks.set(author, (statusAsks.get(author) ?? 0) + 1)
      flight.statusPeak = Math.max(flight.statusPeak, ++flight.status)
      await settle(STATUS_MS)
      flight.status--
      return new Map<string, KeyStatus>(keys.map((k) => [k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'])) },
    // As the live deps do (store/terrainShareLive.ts): the field's blocks client.
    ground: (b, r) => generateChunk(b, r).then((g) => g.blocks),
    muted: () => new Set(),
    follows: async () => [],
    othersNear: () => false,
    verify: (ev) => verifyEvent(ev as never),
    now: () => Date.now(),
  })
})

afterEach(() => {
  resetShare()
})

describe('loading a field round heavily changed chunks', () => {
  it('draws every chunk as its layers say, and counts the work it took', { timeout: 120_000 }, async () => {
    // Round you: chunks three builders each changed by thousands of cells (three of eight), some at revision 2 and some at 3.
    const pool = Array.from({ length: 8 }, stranger)
    const theirs: Array<{ base: ChunkBase; values: Uint8Array[]; revision: GroundRevision }> = []
    const spots: Array<[number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, 0, 1], [-1, 0, -1], [0, -1, 0], [1, -1, 0], [0, 1, 0], [2, 0, 0]]
    for (let i = 0; i < spots.length; i++) {
      const base = near(...spots[i])
      const revision: GroundRevision = i % 2 ? 3 : 2
      const ground = generate(base, null, revision).blocks
      const values: Uint8Array[] = []
      for (let b = 0; b < 3; b++) {
        const v = heavy(ground, CHANGES)
        values.push(v)
        await layerAt(pool[(i + 3 * b) % pool.length], base, revision, 1_790_000_100 + 10 * b + i, v)
      }
      theirs.push({ base, values, revision })
    }
    // Your own chunk: surveyed at revision 2, thousands of cells folded into your layer, and a log of 150 waiting.
    const hereKey = chunkKey(HERE)
    const hereGround = generate(HERE, null, 2).blocks
    const mine = heavy(hereGround, 2 * CHANGES)
    const logged: Array<[number, number]> = []
    for (let i = 0; i < 150; i++) logged.push([Math.floor(rnd() * 32768), 1 + (i % 20)])
    const db = await openTerrainDb()
    await writeSurveyed(db, me(), hereKey, Date.now(), { revision: 2, surveyed: 1_790_000_000 })
    await foldChunk(db, me(), hereKey, encodeLayer(hereGround, mine, 0, 2), [], Date.now())
    await writeOps(db, logged.map(([cell, id], i) => ({ rowKey: opKey(me(), i + 1), owner: me(), chunk: hereKey, seq: i + 1, cell, id, t: Date.now() })))
    db.close()

    const loop = frames(() => terrainSession?.world ?? null)
    const t0 = performance.now()
    const setCalls = new Map<string, number>()
    let lastSet = 0
    useCyberspace.setState({ position: { x: HEAD.x, y: HEAD.y, z: HEAD.z }, cursor: { x: HEAD.x, y: HEAD.y, z: HEAD.z }, anchor: { x: HEAD.x, y: HEAD.y, z: HEAD.z }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
    const set = TerrainWorld.prototype.setBlocks
    const spy = vi.spyOn(TerrainWorld.prototype, 'setBlocks').mockImplementation(function (this: TerrainWorld, k, g, b) { setCalls.set(k, (setCalls.get(k) ?? 0) + 1); lastSet = performance.now(); set.call(this, k, g, b) })
    sceneDraws(true)
    await syncTerrain()
    const s = terrainSession!
    // Until every chunk is drawn and nothing more comes.
    const want = [hereKey, ...theirs.map((t) => chunkKey(t.base))]
    for (let i = 0; i < 400; i++) {
      await settle(50)
      if (want.every((k) => s.world.slotByKey(k)?.blocks) && performance.now() - lastSet > 1500) break
    }
    const drawnAt = lastSet - t0

    // What is drawn: your chunk as your layer and log say, each other chunk as the Stack says (the earliest builder's
    // survey decides the base; per cell the newest change wins among equal strangers).
    const own = mine.slice()
    for (const [cell, id] of logged) own[cell] = id
    expect(s.world.slotByKey(hereKey)!.blocks).toEqual(own)
    for (const t of theirs) {
      const ground = generate(t.base, null, t.revision).blocks
      const want2 = ground.slice()
      for (let c = 0; c < 32768; c++) {
        // Newest first: the last builder's layer is the newest.
        for (let b = t.values.length - 1; b >= 0; b--) if (t.values[b][c] !== ground[c]) { want2[c] = t.values[b][c]; break }
      }
      expect(s.world.slotByKey(chunkKey(t.base))!.blocks).toEqual(want2)
    }

    // The read every 12 seconds (and on every chunk crossed): the same layers, read again. The timed reads stop first
    // (no scene draws), and any read still out ends, so this one is timed alone.
    sceneDraws(false)
    await settle(600)
    const m0 = made.n, o0 = opened.n, a0 = asked, sets0 = [...setCalls.values()].reduce((a, b) => a + b, 0), meshes0 = loop.meshes, lights0 = loop.lights
    relayMs = SLOW_MS
    const t1 = performance.now()
    await readChunks(chunksAround(HEAD, 0))
    const reread = performance.now() - t1
    relayMs = RELAY_MS
    const rereadSets = [...setCalls.values()].reduce((a, b) => a + b, 0) - sets0
    for (const t of theirs) expect(s.world.slotByKey(chunkKey(t.base))!.blocks).toBeTruthy()

    loop.stop()
    spy.mockRestore()
    const line = `[terrain load ${CHANGES}] drawn by ${drawnAt.toFixed(0)} ms; grounds made ${m0}; chunks set ${sets0}; meshes ${meshes0}; lights ${lights0}; relay asks ${a0}; read again in ${reread.toFixed(0)} ms, layers opened ${opened.n - o0}, grounds made ${made.n - m0}, chunks set ${rereadSets}, relay asks ${asked - a0}`
    if (process.env.TERRAIN_LOAD_OUT) appendFileSync(process.env.TERRAIN_LOAD_OUT, `${line}\n`)

    // The work it took. Each chunk's ground made once, though the field and the shared layers' reader both need it
    // (it was made twice: 21 for these 11 chunks); each chunk set once.
    expect(m0).toBe(want.length)
    expect(sets0).toBe(want.length)
    // Every builder's key asked after once, several at a time, never one after another chunk by chunk; the layers'
    // batches asked together.
    expect([...statusAsks.values()].every((n) => n === 1)).toBe(true)
    expect(statusAsks.size).toBe(pool.length)
    expect(flight.statusPeak).toBeGreaterThan(1)
    expect(flight.queryPeak).toBeGreaterThan(1)
    // Read again with nothing new: no layer opened, no ground made, nothing set, so nothing meshed or lit again.
    expect(opened.n - o0).toBe(0)
    expect(made.n - m0).toBe(0)
    expect(rereadSets).toBe(0)
    // And so it takes two waits for the relay (the ring's 125 chunks are five batches, three at a time). Asked one batch
    // after another, as before, it could never take less than five: the bound leaves 800 ms for a busy machine.
    expect(reread).toBeGreaterThanOrEqual(2 * SLOW_MS - 20)
    expect(reread).toBeLessThan(4 * SLOW_MS)
  })
})
