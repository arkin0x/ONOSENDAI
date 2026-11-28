/**
 * terrainOpenGround.test.ts - open ground (DECK-0009 §3.10a, cyberspace PR
 * #130) through the real store, the read release: ONOSENDAI draws a plot,
 * mines only placed blocks in it, and never writes `ground: 0`. Against a
 * mock relay: nothing here reaches any real relay, and every key is a
 * throwaway.
 *
 * - A plot a stranger developed is drawn empty where nobody built, with
 *   their blocks on it; a first claim of yours there would be a develop, so
 *   your changes are refused (a later release writes it) and nothing goes
 *   out.
 * - In a home whose owner developed after you surveyed: your blocks still
 *   show over open ground, mining gives only blocks someone placed (yours;
 *   the owner's are gone for you, never carried), and your layer still names
 *   your own survey.
 * - Your own plane developed by a later build on this device: drawn as your
 *   plot, your changes there refused, and a publish that would rebuild it as
 *   a survey holds.
 * - Writing the other plane keeps your developed twin as written, ground 0
 *   included.
 * - A new key never starts from a layer of yours that develops a plane: it
 *   holds.
 * - A publish reads its row again first: a develop another tab published
 *   since is never undone.
 * - A plot's card is dated by the develop that decides its base.
 * - A home owner at revision 3 and a visitor at revision 2 who publishes
 *   again from a new key: the new layer keeps revision 2, readers who count
 *   the owner see the same blocks, and with the owner muted the base stays 2.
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
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import {
  NEWER_NEEDED, chunkRegionKey, composeView, confirmTags, flush, planeLocked, prepareChunk, readChunks, resetShare, sceneDraws, setShareDeps, shownRevision, surveyedForYou, useShare, viewOf,
} from '../terrainShare'
import { cardFor } from '../../terrain/surveyCard'
import { META } from '../../lib/terrain/terrainDb'
import { putMany } from '../../lib/idb'
import { builderRecord, forgetBuilderRecords } from '../../lib/terrain/builderKey'
import { CELLS, chunkKey, chunkOf, type ChunkBase } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import { EMPTY } from '../../lib/terrain/blocks'
import { readLayer, type KeyStatus } from '../../lib/terrain/layerReader'
import { LAYER_KIND, builderKeyValid, encodePlane, encodeRuns, inHome, layerTags, parsePlaintext, plaintextJson, type LayerPlaintext, type PlaneObject, type StackLayer } from '../../lib/terrain/blockLayer'
import { encryptForRegion, decryptForRegion } from '../../lib/shardCrypto'
import { spawnTemplate, type NostrEvent } from '../../lib/events'
import type { Filter } from 'nostr-tools/filter'

const T = () => useTerrain.getState()
const me = (): string => useCyberspace.getState().identity.pubkey
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))
const sign = (t: { kind: number; created_at: number; tags: string[][]; content: string }) => useCyberspace.getState().signEvent(t)
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n, plane: 0 as const }

let held: NostrEvent[] = []
let published: NostrEvent[] = []
let isLive = true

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

function hold(ev: NostrEvent): void {
  if (ev.kind === LAYER_KIND) {
    const d = ev.tags.find((t) => t[0] === 'd')![1]
    held = held.filter((e) => !(e.kind === LAYER_KIND && e.pubkey === ev.pubkey && e.tags.some((t) => t[0] === 'd' && t[1] === d)))
  }
  held.push(ev)
}

function standAt(p: { x: bigint; y: bigint; z: bigint; plane: number }): void {
  const at = { x: p.x, y: p.y, z: p.z }
  useCyberspace.setState({ position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: p.plane as 0 | 1, walking: false, spectate: null, exploreIndex: null, transit: null })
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
  isLive = true
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ events: [], signerKind: 'local' })
  setShareDeps({
    live: () => isLive,
    publish: async (ev) => { published.push(ev); hold(ev); return { ok: true } },
    query: async (f) => held.filter((e) => matches(f, e)),
    keyStatus: async (author, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'])),
    ground: async (b, r) => generate(b, null, r).blocks,
    muted: () => new Set(),
    follows: async () => [],
    othersNear: () => false,
    verify: (ev) => verifyEvent(ev as never),
    now: () => Date.now(),
  })
})

afterEach(async () => {
  if (T().active) await T().exit()
  sceneDraws(false)
})

/** Open TERRAIN at `at`, sign your spawn (it names the builder key), and let the relay hold it. */
async function named(at: { x: bigint; y: bigint; z: bigint; plane: number }): Promise<{ key: string; base: ChunkBase }> {
  standAt(at)
  await T().enter()
  const key = builderRecord(me())!.current!
  const spawn = await sign(spawnTemplate(me(), Math.floor(Date.now() / 1000)))
  hold(spawn)
  await confirmTags()
  await settle(100)
  return { key, base: chunkOf(at.x, at.y, at.z, at.plane) }
}

/** A throwaway builder whose spawn names their builder key (held by the relay). */
function stranger(): { pubkey: string; builder: Uint8Array } {
  const sk = generateSecretKey()
  const pubkey = getPublicKey(sk)
  const builder = generateSecretKey()
  const st = spawnTemplate(pubkey, 1_790_000_000)
  hold(finalizeEvent({ ...st, tags: [...st.tags, ['builder', getPublicKey(builder)]] }, sk) as unknown as NostrEvent)
  return { pubkey, builder }
}

/** A developed plane (§3.10a): `ground` 0, its `cells` placed over open ground, written as a diff. */
function developedPlane(plane: 0 | 1, cells: Record<number, number>, surveyed: number): PlaneObject {
  const pal: Array<number | null> = [null]
  const at = new Map<number, number>()
  const idx = new Array<number>(CELLS).fill(0)
  for (const [c, v] of Object.entries(cells)) {
    let i = at.get(v)
    if (i === undefined) { i = pal.length; at.set(v, i); pal.push(v) }
    idx[Number(c)] = i
  }
  return { plane, survey: true, surveyed, ground: 0, form: 'diff', pal, cells: encodeRuns(idx) }
}

/** Hold a layer signed by `builder` for `author` at `base`, with these planes. */
async function holdLayer(author: string, builder: Uint8Array, base: ChunkBase, plain: LayerPlaintext, createdAt: number): Promise<void> {
  const { key, lookupId } = chunkRegionKey(base)
  hold(finalizeEvent({ kind: LAYER_KIND, created_at: createdAt, tags: layerTags({ lookupId, author, encrypted: await encryptForRegion(key, plaintextJson(plain)) }), content: '' }, builder) as unknown as NostrEvent)
}

async function opened(ev: NostrEvent, base: ChunkBase): Promise<LayerPlaintext> {
  const text = await decryptForRegion(chunkRegionKey(base).key, ev.tags.find((t) => t[0] === 'encrypted')![2])
  return parsePlaintext(text!)!
}

/** The cs offset of a chunk's cell, and a few cells of its ground: air near the top, rock under it, its kinds. */
function cellsOf(base: ChunkBase) {
  const s = terrainSession!
  const at = (c: number): [number, number, number] => [Number(base.x - s.world.origin.x) + (c & 31), Number(base.y - s.world.origin.y) + (c >> 10), Number(base.z - s.world.origin.z) + ((c >> 5) & 31)]
  const g = generate(base, null, 3).blocks
  const rocks: number[] = []
  const airs: number[] = []
  for (let c = 0; c < CELLS; c++) (g[c] !== EMPTY ? rocks : airs).push(c)
  return { s, at, g, rocks, airs }
}

/** Your published row at a chunk's address, as a later build of this device would have left it. */
async function putPublished(key: string, plain: LayerPlaintext, builder: string, createdAt: number): Promise<void> {
  const db = terrainSession!.db!
  await putMany(db, META, [{ key: `${me()}|layer|${key.slice(key.indexOf(':') + 1)}`, value: { plaintext: plaintextJson(plain), eventId: 'e'.repeat(64), builder, createdAt } }])
}

const noOpenGroundWritten = (evs: NostrEvent[], base: ChunkBase): Promise<boolean[]> =>
  Promise.all(evs.map(async (ev) => (await opened(ev, base)).planes.every((p) => !(p.survey && p.ground === 0))))

describe('a plot someone else developed', () => {
  it('is drawn empty where nobody built, their blocks on it; your first claim would be a develop, so it is refused and nothing goes out', async () => {
    const { base } = await named(HEAD)
    const { s, at, g, rocks, airs } = cellsOf(base)
    const key = chunkKey(base)
    const rock = rocks[rocks.length - 1], air = airs[airs.length - 1], plotRock = rocks[0]
    const who = stranger()
    await holdLayer(who.pubkey, who.builder, base, { planes: [developedPlane(0, { [air]: 42, [plotRock]: 10 }, 1_790_000_050)], cobuilders: [] }, 1_790_000_100)
    await readChunks([base])
    await settle(300)
    expect(shownRevision(key)).toBe(0)
    expect(surveyedForYou(key)).toBe(true)
    expect(g[rock]).not.toBe(EMPTY)
    expect(s.world.blockCs(...at(rock))).toBe(EMPTY)
    expect(s.world.blockCs(...at(air))).toBe(42)
    expect(s.world.blockCs(...at(plotRock))).toBe(10)
    // Nothing of the ground shows: every block drawn here is one the developer placed.
    let drawn = 0
    for (let c = 0; c < CELLS; c++) if (s.world.blockCs(...at(c)) !== EMPTY) drawn++
    expect(drawn).toBe(2)
    // Rule 2: building here would develop the plane in your layer, which this release never writes.
    const inv = T().inventory
    expect(T().mine({ cell: at(air), normal: [0, 1, 0], distance: 1 })).toBe(false)
    expect(T().message).toBe(NEWER_NEEDED)
    expect(T().inventory).toEqual(inv)
    expect(s.world.blockCs(...at(air))).toBe(42)
    await T().survey(key)
    expect(terrainSession!.surveyedKeys.has(key)).toBe(false)
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(0)
    // The survey card names it a plot.
    const card = (await cardFor(key))!
    expect(card.plot).toBe(true)
    expect(card.at).toBe(1_790_000_050 * 1000)
    expect(card.revision).toBe(0)
    expect(card.card.ground).toBeNull()
    expect(card.card.hardness).toBeNull()
    expect(card.card.total).toBe(2)
  })
})

describe('in a home whose owner developed after you surveyed', () => {
  it('your blocks show over open ground; mining gives only blocks someone placed (yours), and your layer still names your survey', async () => {
    // The stranger is the home owner here: you are in the chunk of their spawn.
    const owner = stranger()
    const c = coordToXyz(hexToCoord(owner.pubkey))
    const spawn = chunkOf(c.x, c.y, c.z, c.plane)
    const { base } = await named({ x: spawn.x + 16n, y: spawn.y + 16n, z: spawn.z + 16n, plane: spawn.plane })
    const key = chunkKey(base)
    const { s, at, g, rocks, airs } = cellsOf(base)
    await T().survey(key)
    await settle(50)
    expect(s.surveyedKeys.has(key)).toBe(true)
    // Mine a rock (carried), and place it in the air on top of another rock.
    const mined = rocks.find((r) => g[r] >= 1 && g[r] <= 6)!
    const kind = g[mined]
    expect(T().mine({ cell: at(mined), normal: [0, 1, 0], distance: 1 })).toBe(true)
    expect(T().inventory.counts[kind]).toBe(1)
    const head = 16 | (16 << 5) | (16 << 10)
    const seat = rocks.find((r) => (r >> 10) < 31 && g[r + 1024] === EMPTY && r !== mined && r + 1024 !== head)!
    const placedAt = seat + 1024
    expect(T().place({ cell: at(seat), normal: [0, 1, 0], distance: 1 })).toBe(true)
    expect(s.world.blockCs(...at(placedAt))).toBe(kind)
    // The owner develops the chunk later, and places Glowcore in a cell that is rock in your ground (never carried as that rock).
    const glow = rocks.find((r) => r !== mined && r !== seat)!
    void airs
    await holdLayer(owner.pubkey, owner.builder, base, { planes: [developedPlane(base.plane as 0 | 1, { [glow]: 42 }, 1_790_000_500)], cobuilders: [] }, 1_790_000_600)
    await readChunks([base])
    await settle(300)
    expect(shownRevision(key)).toBe(0)
    // Every cell nobody changed is empty: the rock under your blocks no longer shows.
    const untouched = rocks.find((r) => r !== mined && r !== seat && r !== glow)!
    expect(s.world.blockCs(...at(untouched))).toBe(EMPTY)
    expect(s.world.blockCs(...at(placedAt))).toBe(kind)
    expect(s.world.blockCs(...at(glow))).toBe(42)
    expect(s.world.blockCs(...at(mined))).toBe(EMPTY)
    // Mining the owner's Glowcore: gone for you, never carried; nothing of the ground comes with it.
    const before = { ...T().inventory.counts }
    expect(T().mine({ cell: at(glow), normal: [0, 1, 0], distance: 1 })).toBe(true)
    expect(T().inventory.counts).toEqual(before)
    // Mining your own placed block gives it back.
    expect(T().mine({ cell: at(placedAt), normal: [0, 1, 0], distance: 1 })).toBe(true)
    expect(T().inventory.counts[kind]).toBe((before[kind] ?? 0) + 1)
    // Nothing else shows to mine: the ground under the plot is never handed out.
    let drawn = 0
    for (let o = 0; o < CELLS; o++) if (s.world.blockCs(...at(o)) !== EMPTY) drawn++
    expect(drawn).toBe(0)
    // The card shows the plot.
    const card = (await cardFor(key))!
    expect(card.plot).toBe(true)
    // Dated by the owner's develop, which decides the base, never by your survey under it.
    expect(card.at).toBe(1_790_000_500 * 1000)
    expect(card.card.minedTotal).toBe(0)
    // Your layer names your own survey, never open ground.
    await flush('test')
    const mine = published.filter((e) => e.kind === LAYER_KIND)
    expect(mine.length).toBeGreaterThan(0)
    const p = await opened(mine.at(-1)!, base)
    expect(p.planes.find((x) => x.plane === base.plane)).toMatchObject({ survey: true, ground: 3 })
    expect(await noOpenGroundWritten(mine, base)).toEqual(mine.map(() => true))
  })
})

describe('your own plane, developed by a later build on this device', () => {
  it('is drawn as your plot; your changes there are refused; a publish that would rebuild it as a survey holds', async () => {
    const { key: builder, base } = await named(HEAD)
    const key = chunkKey(base)
    const { s, at, rocks, airs } = cellsOf(base)
    // You surveyed and mined here: it waits on the device (nothing is flushed yet).
    await T().survey(key)
    const r0 = rocks[rocks.length - 1]
    expect(T().mine({ cell: at(r0), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(100)
    // A later build of this device, same key, then published a develop of this plane (read before write: this release is the earlier build).
    const glow = airs[airs.length - 1]
    const plot: LayerPlaintext = { planes: [developedPlane(0, { [glow]: 42 }, 1_790_000_050)], cobuilders: [] }
    await putPublished(key, plot, builder, Math.floor(Date.now() / 1000) - 10)
    resetShare()
    sceneDraws(true)
    await prepareChunk(key)
    expect(planeLocked(key)).toBe(true)
    // Drawn as your plot: your develop decides your view, so the rock under it is empty and the Glowcore shows.
    const slot = s.world.slotByKey(key)!
    const view = viewOf(key, slot.generated!, slot.own!, slot.revision ?? 2)
    const untouched = rocks.find((r) => r !== r0)!
    expect(view[untouched]).toBe(EMPTY)
    expect(view[glow]).toBe(42)
    expect(shownRevision(key)).toBe(0)
    // Your changes there are refused.
    const r1 = rocks.find((r) => r !== r0 && s.world.blockCs(...at(r)) !== EMPTY)!
    expect(T().mine({ cell: at(r1), normal: [0, 1, 0], distance: 1 })).toBe(false)
    expect(T().message).toBe(NEWER_NEEDED)
    T().say(null)
    // Placing what you carried, on a rock with air above it inside this chunk: refused too.
    const seat = rocks.find((r) => (r >> 10) < 31 && s.world.blockCs(...at(r)) !== EMPTY && s.world.blockCs(...at(r + 1024)) === EMPTY && r + 1024 !== (16 | (16 << 5) | (16 << 10)))!
    expect(T().place({ cell: at(seat), normal: [0, 1, 0], distance: 1 })).toBe(false)
    expect(T().message).toBe(NEWER_NEEDED)
    // What waited from before goes nowhere: the plane is never published again as a survey.
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(0)
    expect(useShare.getState().words).toContain(NEWER_NEEDED)
  })

  it('another tab published a develop here after this one read the row: the publish reads the row again and holds', async () => {
    const { key: builder, base } = await named(HEAD)
    const key = chunkKey(base)
    const { at, rocks, airs } = cellsOf(base)
    await T().survey(key)
    expect(T().mine({ cell: at(rocks[rocks.length - 1]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(100)
    expect(planeLocked(key)).toBe(false)
    // No reset here: this tab still holds the row it read before the other tab's publish.
    await putPublished(key, { planes: [developedPlane(0, { [airs[airs.length - 1]]: 42 }, 1_790_000_050)], cobuilders: [] }, builder, Math.floor(Date.now() / 1000) - 10)
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(0)
    expect(useShare.getState().words).toContain(NEWER_NEEDED)
    expect(planeLocked(key)).toBe(true)
  })

  it('writing the other plane keeps your developed twin as written, ground 0 included', async () => {
    const { key: builder, base } = await named(HEAD)
    const key = chunkKey(base)
    const { at, rocks } = cellsOf(base)
    const twin = developedPlane(1, { 77: 42 }, 1_790_000_050)
    await putPublished(key, { planes: [twin], cobuilders: [] }, builder, Math.floor(Date.now() / 1000) - 10)
    await T().survey(key)
    expect(planeLocked(key)).toBe(false)
    expect(T().mine({ cell: at(rocks[rocks.length - 1]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(50)
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out).toHaveLength(1)
    const p = await opened(out[0], base)
    expect(p.planes.map((x) => x.plane)).toEqual([0, 1])
    expect(p.planes[0]).toMatchObject({ survey: true, ground: 3 })
    expect(p.planes[1]).toEqual(twin)
  })
})

describe('a new key and your other key\'s develop', () => {
  it('a new key never starts from a layer of yours that develops a plane: it holds, and nothing goes out', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    const { at, rocks } = cellsOf(base)
    // Your other device's key developed the twin plane here.
    const other = generateSecretKey()
    setShareDeps({ keyStatus: async (_a, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, 'valid'])) })
    await holdLayer(me(), other, base, { planes: [developedPlane(1, { 5: 42 }, 1_790_000_050)], cobuilders: [] }, 1_790_000_100)
    await T().survey(key)
    expect(T().mine({ cell: at(rocks[rocks.length - 1]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(50)
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND && e.pubkey !== getPublicKey(other))).toHaveLength(0)
    expect(useShare.getState().words).toContain(NEWER_NEEDED)
  })
})

describe('a home owner at revision 3, and a visitor at revision 2 who publishes again from a new key (§5.6 step 2, §7.5)', () => {
  it('the new layer keeps the visitor\'s own claim: readers who count the owner see the same, and with the owner muted the base stays revision 2', async () => {
    const owner = stranger()
    const c = coordToXyz(hexToCoord(owner.pubkey))
    const spawn = chunkOf(c.x, c.y, c.z, c.plane)
    const { key: device, base } = await named({ x: spawn.x + 16n, y: spawn.y + 16n, z: spawn.z + 16n, plane: spawn.plane })
    const key = chunkKey(base)
    const plane = base.plane as 0 | 1
    setShareDeps({ keyStatus: async (_a, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, 'valid'])) })
    const g2 = generate(base, null, 2).blocks, g3 = generate(base, null, 3).blocks
    // Where you are (the chunk's middle): a survey opens it if the ground fills it, a change of this device's own.
    const head = 16 | (16 << 5) | (16 << 10)
    const air = g3.findIndex((v, o) => v === EMPTY && g2[o] === EMPTY && o !== head)
    // The owner surveyed at revision 3 and placed Glowcore.
    const hv = g3.slice(); hv[air] = 42
    await holdLayer(owner.pubkey, owner.builder, base, { planes: [encodePlane(plane, true, hv, g3, { revision: 3, surveyed: 1_790_000_100 })], cobuilders: [] }, 1_790_000_200)
    // You, on your other device (another key), surveyed earlier at revision 2: mined a rock where the revisions differ, if any, and placed Prismite.
    const rock = Math.max(g2.findIndex((v, o) => v !== EMPTY && v !== g3[o] && o !== head), g2.findIndex((v, o) => v !== EMPTY && o !== head))
    const placed = g2.findIndex((v, o) => v === EMPTY && o !== air && o !== head && g3[o] === EMPTY)
    const vv = g2.slice(); vv[rock] = EMPTY; vv[placed] = 8
    const oldKey = generateSecretKey()
    await holdLayer(me(), oldKey, base, { planes: [encodePlane(plane, true, vv, g2, { revision: 2, surveyed: 1_790_000_000 })], cobuilders: [] }, 1_790_000_050)
    await readChunks([base])
    await settle(300)
    // This device surveys: its layer is a new key's, started from the old one.
    await T().survey(key)
    await settle(50)
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND && e.pubkey === device)
    expect(out).toHaveLength(1)
    const mine = (await opened(out[0], base)).planes.find((p) => p.plane === plane)!
    expect(mine).toMatchObject({ survey: true, ground: 2, surveyed: 1_790_000_000 })
    // Each layer as any reader reads it.
    const { key: rk, lookupId } = chunkRegionKey(base)
    const read = async (ev: NostrEvent): Promise<StackLayer> => {
      const r = await readLayer(ev, { verify: (e) => verifyEvent(e as never), key: rk, lookupId, ground: async (_p, rev) => generate(base, null, rev).blocks, keyStatus: async () => 'valid' })
      if (r.status !== 'counted') throw new Error(r.status)
      return r.layer
    }
    const byKey = (pk: string): NostrEvent => held.find((e) => e.kind === LAYER_KIND && e.pubkey === pk)!
    const H = await read(byKey(getPublicKey(owner.builder)))
    const vOld = await read(byKey(getPublicKey(oldKey)))
    const vNew = await read(out[0])
    // The new layer is the old one's cells plus, at most, the cell you are in, opened by the survey.
    const changedOf = (l: StackLayer): Set<number> => new Set(l.planes.find((p) => p.plane === plane)!.changed)
    const extra = [...changedOf(vNew)].filter((o) => !changedOf(vOld).has(o))
    expect(extra.every((o) => o === head)).toBe(true)
    expect([...changedOf(vOld)].every((o) => changedOf(vNew).has(o))).toBe(true)
    const same = (b: Uint8Array): number[] => Array.from(b, (v, o) => (o === head ? -1 : v))
    const draw = (layers: StackLayer[], reader: string, follows: string[], mutes: Set<string>) => composeView({
      ground: g3, revision: 3, groundAt: (r) => (r === 2 ? g2 : g3), own: null, explicit: new Set(), others: layers, plane,
      view: { me: reader, follows: new Set(follows), home: (a) => inHome(a, base) }, myCrew: [], mutes, now: Math.floor(Date.now() / 1000),
    })
    const reader = getPublicKey(generateSecretKey())
    for (const follows of [[], [me()]]) {
      // Readers who count the owner: inside the home only the owner's survey counts, so the base is revision 3 either way, and every cell is the same.
      const before = draw([H, vOld], reader, follows, new Set())
      const after = draw([H, vNew], reader, follows, new Set())
      expect(after.baseRevision).toBe(3)
      expect(before.baseRevision).toBe(3)
      expect(same(after.blocks)).toEqual(same(before.blocks))
      expect(after.blocks[air]).toBe(42)
      expect(after.blocks[placed]).toBe(8)
      expect(after.blocks[rock]).toBe(EMPTY)
      // The owner muted: your claim decides, and it is still revision 2, as before the new key.
      const mutedBefore = draw([H, vOld], reader, follows, new Set([owner.pubkey]))
      const mutedAfter = draw([H, vNew], reader, follows, new Set([owner.pubkey]))
      expect(mutedAfter.baseRevision).toBe(2)
      expect(mutedBefore.baseRevision).toBe(2)
      expect(same(mutedAfter.blocks)).toEqual(same(mutedBefore.blocks))
    }
    expect(await noOpenGroundWritten(out, base)).toEqual([true])
  })
})
