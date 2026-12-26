/**
 * terrainOpenGround.test.ts - open ground (DECK-0009 §3.10a, cyberspace PR
 * #130) through the real store: ONOSENDAI draws a plot, mines only placed
 * blocks in it (release 1, #985), and writes `ground: 0` where a claim of
 * yours there is a develop (release 2). Against a mock relay: nothing here
 * reaches any real relay, and every key is a throwaway.
 *
 * - A plot a stranger developed is drawn empty where nobody built, with
 *   their blocks on it; DEVELOP is not offered there, and building there
 *   develops it in your own layer (rule 2), signed.
 * - In a home whose owner developed after you surveyed: your blocks still
 *   show over open ground, mining gives only blocks someone placed (yours;
 *   the owner's are gone for you, never carried), and your layer still names
 *   your own survey.
 * - Your own plane developed first by another tab of this device: your
 *   blocks move onto the develop, and the next version names it (a claim
 *   never changes).
 * - Writing the other plane keeps your developed twin as written, ground 0
 *   included.
 * - A new key starts from your other key's develop and carries it.
 * - A publish reads its row again first: a develop another tab published
 *   since is never undone.
 * - A plot's card is dated by the develop that decides its base.
 * - A home owner at revision 3 and a visitor at revision 2 who publishes
 *   again from a new key: the new layer keeps revision 2, readers who count
 *   the owner see the same blocks, and with the owner muted the base stays 2.
 * - MINING's time in TERRAIN counts in the chunk you stand in only once it is
 *   surveyed or developed (store/miningStatsLive.ts terrainTimeOwner).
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

// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
vi.mock('../../lib/hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../lib/hammer/hammerRules')>()), takeRule: () => 'take' }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { DEVELOPED_WORDS, DEVELOP_TAKEN, SURVEY_WAITS, surveyWaits, cardChunkHere, developOffered, hereSurveyedBy, setTerrainSession, surveyTarget, terrainSession, terrainShareHost, useTerrain } from '../useTerrain'
import { miningRecordFor } from '../miningStats'
import { terrainTimeOwner } from '../miningStatsLive'
import { INVENTORY_PREFIX, resetInventorySync } from '../inventorySync'
import { resetKvForTests } from '../../lib/kvStore'
import {
  CLAIM_MOVING, HOLD_OTHER_KEYS, NEWER_NEEDED, drawCachedChunks, shownFromCopy, chunkRead, chunkRegionKey, composeView, confirmTags, flush, planeLocked, prepareChunk, readChunks, resetShare, sceneDraws, setShareDeps, shownRevision, surveyedForYou, useShare,
} from '../terrainShare'
import { cardFor } from '../../terrain/surveyCardState'
import { META, SURVEYED, developKey, readOwner } from '../../lib/terrain/terrainDb'
import { putMany, request } from '../../lib/idb'
import { LayerCache, type LayerCacheLike } from '../../lib/terrain/layerCache'
import { builderRecord, forgetBuilderRecords } from '../../lib/terrain/builderKey'
import { CELLS, chunkKey, chunkOf, type ChunkBase } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import { GROUND_WRITE_REVISION } from '../../lib/terrain/groundRevision'
import { EMPTY } from '../../lib/terrain/blocks'
import { readLayer, type KeyStatus } from '../../lib/terrain/layerReader'
import { LAYER_KIND, builderKeyValid, changesOf, encodePlane, encodeRuns, inHome, layerTags, parsePlaintext, plaintextJson, type LayerPlaintext, type PlaneObject, type StackLayer } from '../../lib/terrain/blockLayer'
import { encryptForRegion, decryptForRegion } from '../../lib/shardCrypto'
import { spawnTemplate, type NostrEvent } from '../../lib/events'
import type { Filter } from 'nostr-tools/filter'
import V from '../../lib/__tests__/fixtures/deck0009-blocks-vectors.json'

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
  // The synced inventory (store/inventorySync.ts) is the last test's: each test is a new load on a new device.
  resetKvForTests()
  resetInventorySync()
  localStorage.removeItem(INVENTORY_PREFIX + me())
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
  it('is drawn empty where nobody built, their blocks on it; building there develops it in your own layer (rule 2), and it goes out signed', async () => {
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
    // Someone else's claim decides here, so DEVELOP is not offered (rule 1).
    expect(developOffered(key)).toBe(false)
    // Rule 2: mining their block is your first claim, a develop over open ground. Their block is gone for you, never carried.
    const inv = T().inventory
    expect(T().mine({ cell: at(air), normal: [0, 1, 0], distance: 1 })).toBe(true)
    expect(T().inventory).toEqual(inv)
    expect(s.world.blockCs(...at(air))).toBe(EMPTY)
    expect(s.revisions.get(key)!.revision).toBe(0)
    expect(s.world.slotByKey(key)!.revision).toBe(0)
    expect(s.world.slotByKey(key)!.generated!.every((v) => v === EMPTY)).toBe(true)
    // Still nothing of the ground: only their other block.
    drawn = 0
    for (let c = 0; c < CELLS; c++) if (s.world.blockCs(...at(c)) !== EMPTY) drawn++
    expect(drawn).toBe(1)
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out).toHaveLength(1)
    const p = await opened(out[0], base)
    expect(p.planes).toHaveLength(1)
    expect(p.planes[0]).toMatchObject({ plane: 0, survey: true, ground: 0, form: 'diff', surveyed: s.revisions.get(key)!.surveyed })
    // The mined cell is an explicit empty over their block, so it stays mined for whoever ranks you first.
    expect(p.planes[0].pal).toEqual([null, 0])
    // The survey card names it a plot, dated by your develop, which decides your view (your own rank, 2).
    const card = (await cardFor(key))!
    expect(card.plot).toBe(true)
    expect(card.at).toBe(s.revisions.get(key)!.surveyed * 1000)
    expect(card.revision).toBe(0)
    expect(card.card.ground).toBeNull()
    expect(card.card.hardness).toBeNull()
    expect(card.card.total).toBe(1)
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
    expect(p.planes.find((x) => x.plane === base.plane)).toMatchObject({ survey: true, ground: GROUND_WRITE_REVISION })
    expect(await noOpenGroundWritten(mine, base)).toEqual(mine.map(() => true))
  })
})

describe('your own plane, developed by a later build on this device', () => {
  it('your blocks move onto that develop (a claim never changes), and the next version is a develop of its date, never a survey over it', async () => {
    const { key: builder, base } = await named(HEAD)
    const key = chunkKey(base)
    const { s, at, rocks, airs } = cellsOf(base)
    // You surveyed and mined here: it waits on the device (nothing is flushed yet).
    await T().survey(key)
    const r0 = rocks[rocks.length - 1]
    expect(T().mine({ cell: at(r0), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(100)
    // Another tab of this device, same key, published a develop of this plane first.
    const glow = airs[airs.length - 1]
    const plot: LayerPlaintext = { planes: [developedPlane(0, { [glow]: 42 }, 1_790_000_050)], cobuilders: [] }
    await putPublished(key, plot, builder, Math.floor(Date.now() / 1000) - 10)
    resetShare()
    sceneDraws(true)
    await prepareChunk(key)
    // This build writes open ground: nothing is locked.
    expect(planeLocked(key)).toBe(false)
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out).toHaveLength(1)
    const p = await opened(out[0], base)
    expect(p.planes[0]).toMatchObject({ plane: 0, survey: true, ground: 0, surveyed: 1_790_000_050 })
    // Your blocks are on open ground now: the develop's Glowcore, and nothing of the rock.
    const slot = s.world.slotByKey(key)!
    expect(slot.revision).toBe(0)
    expect(s.revisions.get(key)).toEqual({ revision: 0, surveyed: 1_790_000_050 })
    expect(shownRevision(key)).toBe(0)
    const untouched = rocks.find((r) => r !== r0)!
    expect(s.world.blockCs(...at(untouched))).toBe(EMPTY)
  })

  it('another tab published a develop here after this one read the row: the publish reads the row again and keeps the develop', async () => {
    const { key: builder, base } = await named(HEAD)
    const key = chunkKey(base)
    const { at, rocks, airs } = cellsOf(base)
    await T().survey(key)
    expect(T().mine({ cell: at(rocks[rocks.length - 1]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(100)
    // No reset here: this tab still holds the row it read before the other tab's publish.
    await putPublished(key, { planes: [developedPlane(0, { [airs[airs.length - 1]]: 42 }, 1_790_000_050)], cobuilders: [] }, builder, Math.floor(Date.now() / 1000) - 10)
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out).toHaveLength(1)
    expect((await opened(out[0], base)).planes[0]).toMatchObject({ survey: true, ground: 0, surveyed: 1_790_000_050 })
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
    expect(p.planes[0]).toMatchObject({ survey: true, ground: GROUND_WRITE_REVISION })
    expect(p.planes[1]).toEqual(twin)
  })
})

describe('a new key and your other key\'s develop', () => {
  it('a new key starts from your other key\'s develop: the twin\'s develop is carried into the new layer, as it was claimed', async () => {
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
    const out = published.filter((e) => e.kind === LAYER_KIND && e.pubkey !== getPublicKey(other))
    expect(out.length).toBeGreaterThan(0)
    const p = await opened(out[0], base)
    expect(p.planes.map((x) => x.plane)).toEqual([0, 1])
    expect(p.planes[0]).toMatchObject({ survey: true, ground: GROUND_WRITE_REVISION })
    expect(p.planes[1]).toMatchObject({ plane: 1, survey: true, ground: 0, surveyed: 1_790_000_050, form: 'diff' })
    expect(useShare.getState().words).not.toContain(NEWER_NEEDED)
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

// ---------------------------------------------------------------------------------------------------------------
// Release 2: DEVELOP, the write.

/** A surveyed plane with nothing changed (a stranger's survey), at `revision`, dated `surveyed`. */
const surveyOnly = (base: ChunkBase, revision: 2 | 3, surveyed: number): PlaneObject => {
  const g = generate(base, null, revision).blocks
  return encodePlane(base.plane as 0 | 1, true, g, g, { revision, surveyed })
}

/** What this device keeps for a chunk: its surveyed row, and its develop row. */
async function keptRows(key: string): Promise<{ surveyed: unknown; develop: unknown }> {
  const db = terrainSession!.db!
  const tx = db.transaction([SURVEYED, META], 'readonly')
  const [surveyed, develop] = await Promise.all([
    request(tx.objectStore(SURVEYED).get(`${me()}|${key}`)),
    request(tx.objectStore(META).get(developKey(me(), key))),
  ])
  return { surveyed, develop }
}

describe('DEVELOP: the write (§3.10a)', () => {
  // The owner, 2026-12-06: DEVELOP missing on a SURVEY hold until a reload. DEVELOP waits on a relay read of the
  // chunk this session (chunkRead), so a canonical relay that does not answer (lib/relay.ts queryAnyChecked throws
  // through store/terrainShareLive.ts query) holds it off; the first read it answers offers it again. The relay side,
  // that one missed connect no longer leaves the canonical relay unasked for minutes, is lib/__tests__/relayHang.test.ts.
  it('stays off while the canonical relay does not answer the read, and is offered on the first read it answers', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    let down = true
    setShareDeps({ query: async (f) => { if (down) throw new Error('canonical relay: unreachable'); return held.filter((e) => matches(f, e)) } })
    resetShare()
    sceneDraws(true)
    await expect(readChunks([base])).rejects.toThrow(/unreachable/)
    expect(chunkRead(key)).toBe(false)
    expect(developOffered(key)).toBe(false)
    down = false
    await readChunks([base])
    expect(developOffered(key)).toBe(true)
  })

  it('is offered on a chunk nobody claimed once its layers are read; it makes an open plot, kept where earlier builds do not look, published as the DECK\'s develop-only plane', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    const s = terrainSession!
    // Held until the chunk's layers (and your other keys') are read (rule 1).
    resetShare()
    sceneDraws(true)
    expect(developOffered(key)).toBe(false)
    await readChunks([base])
    expect(developOffered(key)).toBe(true)
    const t0 = Math.floor(Date.now() / 1000)
    await T().develop(key)
    await settle(50)
    expect(T().message).toBe(DEVELOPED_WORDS)
    const at = s.revisions.get(key)!
    expect(at.revision).toBe(0)
    expect(at.surveyed).toBeGreaterThanOrEqual(t0)
    const slot = s.world.slotByKey(key)!
    expect(slot.revision).toBe(0)
    expect(slot.ground).toBeNull()
    expect(slot.generated!.every((v) => v === EMPTY)).toBe(true)
    // Drawn empty: no rock, no ore.
    const { at: cell } = cellsOf(base)
    let drawn = 0
    for (let c = 0; c < CELLS; c++) if (s.world.blockCs(...cell(c)) !== EMPTY) drawn++
    expect(drawn).toBe(0)
    expect(shownRevision(key)).toBe(0)
    // Kept as a develop row in the meta store; never a surveyed row, which earlier builds read as revision 2.
    const rows = await keptRows(key)
    expect(rows.surveyed).toBeUndefined()
    expect(rows.develop).toMatchObject({ value: { surveyed: at.surveyed } })
    expect((await readOwner(s.db!, me())).revisions.get(key)).toEqual({ revision: 0, surveyed: at.surveyed })
    // Published once, signed with the develop's grant: the DECK's develop-only plane, byte for byte, at its own date.
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out).toHaveLength(1)
    const text = await decryptForRegion(chunkRegionKey(base).key, out[0].tags.find((t) => t[0] === 'encrypted')![2])
    expect(text).toBe(V.develop.develop_only_plaintext.replace('1800000000', String(at.surveyed)).replace(/}$/, ',"cobuilders":[]}'))
    // A claim never changes: no DEVELOP now, and SURVEY leaves it as it is.
    expect(developOffered(key)).toBe(false)
    await T().survey(key)
    expect(s.revisions.get(key)!.revision).toBe(0)
  })

  it('building on your plot: a placed block goes out in a develop of the same date; mining there gives back only placed blocks', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    await T().develop(key)
    await flush('test')
    const s = terrainSession!
    const date = s.revisions.get(key)!.surveyed
    const { at } = cellsOf(base)
    T().carry(5, 2)
    // In open air (the plot is empty), a few blocks from where you are.
    const c = 16 | (16 << 5) | (12 << 10)
    expect(T().place(null, { cell: at(c), eye: null })).toBe(true)
    expect(s.world.blockCs(...at(c))).toBe(5)
    await settle(50)
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out).toHaveLength(2)
    const p = await opened(out[1], base)
    expect(p.planes[0]).toMatchObject({ plane: 0, survey: true, ground: 0, surveyed: date, form: 'diff' })
    const d = changesOfPlane(p.planes[0])
    expect(d).toEqual([[c, 5]])
    // Mining it gives it back; nothing else here gives anything.
    const before = T().inventory.counts[5] ?? 0
    expect(T().mine({ cell: at(c), normal: [0, 1, 0], distance: 1 })).toBe(true)
    expect(T().inventory.counts[5]).toBe(before + 1)
  })

  it('claims never change: a surveyed chunk is never developed, and a developed one is never surveyed', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    const next = chunkKey({ ...base, y: base.y + 32n })
    await readChunks([base, { ...base, y: base.y + 32n }])
    const s = terrainSession!
    await T().survey(key)
    expect(s.revisions.get(key)!.revision).toBe(GROUND_WRITE_REVISION)
    expect(developOffered(key)).toBe(false)
    await T().develop(key)
    expect(s.revisions.get(key)!.revision).toBe(GROUND_WRITE_REVISION)
    expect(s.world.slotByKey(key)!.revision).toBe(GROUND_WRITE_REVISION)
    await T().develop(next)
    expect(s.revisions.get(next)!.revision).toBe(0)
    await T().survey(next)
    expect(s.revisions.get(next)!.revision).toBe(0)
    expect(s.world.slotByKey(next)!.revision).toBe(0)
  })

  it('outside any home, your develop decides your view (your own rank, 2): a stranger who surveys after you puts no rock under your plot', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    await T().develop(key)
    const who = stranger()
    await holdLayer(who.pubkey, who.builder, base, { planes: [surveyOnly(base, 3, 1_999_000_000)], cobuilders: [] }, 1_999_000_100)
    await readChunks([base])
    await settle(200)
    expect(shownRevision(key)).toBe(0)
    const { s, at, rocks } = cellsOf(base)
    expect(s.world.blockCs(...at(rocks[rocks.length - 1]))).toBe(EMPTY)
  })
})

describe('where DEVELOP is offered (§3.10a rule 1)', () => {
  it('not where a stranger\'s survey counts, outside any home; your first claim there takes their revision', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    const who = stranger()
    await holdLayer(who.pubkey, who.builder, base, { planes: [surveyOnly(base, 2, 1_790_000_000)], cobuilders: [] }, 1_790_000_100)
    await readChunks([base])
    await settle(200)
    expect(developOffered(key)).toBe(false)
    await T().develop(key)
    expect(T().message).toBe(DEVELOP_TAKEN)
    expect(terrainSession!.surveyedKeys.has(key)).toBe(false)
  })

  it('in your own home, a stranger\'s survey cannot stop you: it waits for your SURVEY or DEVELOP (never claimed by a placed block), and a survey there takes the newest revision, not theirs', async () => {
    const c = coordToXyz(hexToCoord(me()))
    const spawn = chunkOf(c.x, c.y, c.z, c.plane)
    const { base } = await named({ x: spawn.x + 16n, y: spawn.y + 16n, z: spawn.z + 16n, plane: spawn.plane })
    expect(inHome(me(), base)).toBe(true)
    const key = chunkKey(base)
    const who = stranger()
    await holdLayer(who.pubkey, who.builder, base, { planes: [surveyOnly(base, 2, 1_790_000_000)], cobuilders: [] }, 1_790_000_100)
    await readChunks([base])
    await settle(200)
    expect(surveyedForYou(key)).toBe(true)
    expect(developOffered(key)).toBe(true)
    // SURVEY's target, not a card; and nothing is claimed for you by a block mined or placed there (release 1's follow-up 5).
    expect(surveyTarget()).toBe(key)
    expect(cardChunkHere()).toBeNull()
    // The tour agrees: unsurveyed for you, so it asks you to survey.
    expect(hereSurveyedBy()).toBeNull()
    const { at, rocks } = cellsOf(base)
    const shown = rocks.find((r) => terrainSession!.world.blockCs(...at(r)) !== EMPTY)!
    expect(T().mine({ cell: at(shown), normal: [0, 1, 0], distance: 1 })).toBe(false)
    expect(T().message).toBe('Survey this chunk first.')
    expect(terrainSession!.surveyedKeys.has(key)).toBe(false)
    // A survey there takes the newest revision, never the stranger's 2 (release 1's follow-up 8).
    await T().survey(key)
    expect(terrainSession!.revisions.get(key)!.revision).toBe(GROUND_WRITE_REVISION)
  })

  it('not in someone else\'s home where they built, and not where your other key claims the plane, even at a ground this build does not know', async () => {
    const owner = stranger()
    const c = coordToXyz(hexToCoord(owner.pubkey))
    const spawn = chunkOf(c.x, c.y, c.z, c.plane)
    const { base } = await named({ x: spawn.x + 16n, y: spawn.y + 16n, z: spawn.z + 16n, plane: spawn.plane })
    const key = chunkKey(base)
    // The home owner's layer here claims nothing (survey false), and still DEVELOP would count for nobody.
    const g = generate(base, null, 3).blocks
    await holdLayer(owner.pubkey, owner.builder, base, { planes: [encodePlane(base.plane as 0 | 1, false, g, g, { revision: 3, surveyed: 0 })], cobuilders: [] }, 1_790_000_100)
    await readChunks([base])
    await settle(200)
    expect(developOffered(key)).toBe(false)
    // Elsewhere, your other key's layer claims the plane at ground 7 (a later build's): set aside, and it still claims.
    const away = { ...HEAD, x: HEAD.x + 4096n }
    const farBase = chunkOf(away.x, away.y, away.z, away.plane)
    const other = generateSecretKey()
    setShareDeps({ keyStatus: async (_a, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, 'valid'])) })
    await holdLayer(me(), other, farBase, { planes: [{ ...developedPlane(0, {}, 1_790_000_050), ground: 7 }], cobuilders: [] }, 1_790_000_100)
    await T().exit()
    standAt(away)
    await T().enter()
    await readChunks([farBase])
    await settle(200)
    expect(developOffered(chunkKey(farBase))).toBe(false)
  })
})

describe('kept on this device (§3.10a, "Shipping it")', () => {
  it('a surveyed row naming a revision this build does not know is "do not draw, do not write": not yours to draw, never surveyed or developed', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await putMany(terrainSession!.db!, SURVEYED, [{ rowKey: `${me()}|${key}`, owner: me(), chunk: key, t: Date.now(), revision: 0, surveyed: 1_790_000_000 }])
    expect((await readOwner(terrainSession!.db!, me())).unknown).toEqual([key])
    await T().exit()
    setTerrainSession(null)
    await T().enter()
    await settle(200)
    const s = terrainSession!
    expect(s.unknown.has(key)).toBe(true)
    expect(s.world.slotByKey(key)?.own ?? null).toBeNull()
    const { at, rocks } = cellsOf(base)
    expect(s.world.blockCs(...at(rocks[rocks.length - 1]))).toBe(EMPTY)
    await T().survey(key)
    expect(T().message).toBe(NEWER_NEEDED)
    expect(developOffered(key)).toBe(false)
  })

  it('a develop an earlier build rewrote as a survey of the same date is published again as the develop, the survey\'s cells explicit', async () => {
    const { key: builder, base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    await T().develop(key)
    await flush('test')
    const date = terrainSession!.revisions.get(key)!.surveyed
    // An earlier build in another tab, same key: it surveyed the plane at revision 3 over your develop, keeping its date, and mined cell 9.
    const g = generate(base, null, 3).blocks
    const values = g.slice(); values[9] = EMPTY
    const rewrite: LayerPlaintext = { planes: [encodePlane(base.plane as 0 | 1, true, values, g, { revision: 3, surveyed: date })], cobuilders: [] }
    await putPublished(key, rewrite, builder, Math.floor(Date.now() / 1000) + 5)
    published = []
    await T().exit()
    setTerrainSession(null)
    resetShare()
    sceneDraws(true)
    await T().enter()
    await settle(300)
    expect(terrainSession!.revisions.get(key)).toEqual({ revision: 0, surveyed: date })
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out).toHaveLength(1)
    const p = await opened(out[0], base)
    expect(p.planes[0]).toMatchObject({ survey: true, ground: 0, surveyed: date, form: 'diff' })
    // The cell that survey changed is written explicitly (empty over open ground), so it stays a change.
    expect(changesOfPlane(p.planes[0])).toEqual([[9, 0]])
  })
})

/** A plane's changed cells over open ground, as [cell, value]. */
function changesOfPlane(pl: PlaneObject): Array<[number, number]> {
  const d = changesOf({ planes: [pl], cobuilders: [] }, () => null, 2_000_000_000).get(pl.plane)!
  return [...d.cells].sort((a, b) => a[0] - b[0])
}

describe('a chunk drawn only because the camera looks there (terrain/lookCentre.ts)', () => {
  it('never has the changes kept in it published from there; once the chunks round you reach it, they are', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    const { at, rocks } = cellsOf(base)
    // You surveyed and mined here: it waits on the device (nothing is flushed yet).
    await T().survey(key)
    expect(T().mine({ cell: at(rocks[rocks.length - 1]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(100)
    // A reload; the chunk is then drawn for the look centre alone.
    resetShare()
    sceneDraws(true)
    await prepareChunk(key, false)
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(0)
    // Drawn as one round you: its kept change waits again and goes out.
    await prepareChunk(key)
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(1)
  })
})

describe('the bag\'s line while a chunk holds (release 1\'s follow-up 6)', () => {
  it('stays on why it holds, even as another chunk goes out: never "Sharing your blocks." between two retries', async () => {
    // Standing on chunk A's floor, so chunk B under it is in reach too.
    const { key: builder, base } = await named({ ...HEAD, y: HEAD.y - 16n })
    const a = chunkKey(base)
    const bBase = { ...base, y: base.y - 32n }
    const b = chunkKey(bBase)
    const { at, rocks } = cellsOf(base)
    await T().survey(a)
    expect(T().mine({ cell: at(rocks[0]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(100)
    // A later build of this device published chunk A's plane at a ground this build does not know: A holds.
    await putPublished(a, { planes: [{ ...developedPlane(0, {}, 1_790_000_050), ground: 7 }], cobuilders: [] }, builder, Math.floor(Date.now() / 1000) - 10)
    resetShare()
    sceneDraws(true)
    await prepareChunk(a)
    expect(planeLocked(a)).toBe(true)
    // Chunk B, under it, is yours to share.
    await T().survey(b)
    const bAt = (c: number): [number, number, number] => { const p = at(c); return [p[0], p[1] - 32, p[2]] }
    const top = 16 | (16 << 5) | (31 << 10)
    if (terrainSession!.world.blockCs(...bAt(top)) !== EMPTY) expect(T().mine({ cell: bAt(top), normal: [0, 1, 0], distance: 1 })).toBe(true)
    else { T().carry(5, 1); expect(T().place(null, { cell: bAt(top), eye: null })).toBe(true) }
    await settle(50)
    await flush('test')
    const outs = published.filter((e) => e.kind === LAYER_KIND)
    expect(outs).toHaveLength(1)
    expect(useShare.getState().words).toContain(NEWER_NEEDED)
  })
})

describe('review of #986', () => {
  it('the bright flash waits for the offer asked again: `taken` runs once a develop goes ahead, never for one turned down', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    const no = vi.fn()
    const who = stranger()
    const other = chunkKey({ ...base, y: base.y + 32n })
    await holdLayer(who.pubkey, who.builder, { ...base, y: base.y + 32n }, { planes: [surveyOnly({ ...base, y: base.y + 32n }, 3, 1_790_000_000)], cobuilders: [] }, 1_790_000_100)
    await readChunks([{ ...base, y: base.y + 32n }])
    await T().develop(other, no)
    expect(no).not.toHaveBeenCalled()
    const yes = vi.fn()
    await T().develop(key, yes)
    expect(yes).toHaveBeenCalledTimes(1)
    expect(T().message).toBe('Developed.')
    expect(DEVELOPED_WORDS).toBe('Developed.')
  })

  it('a develop is its own count: no MINING survey, no tour "surveyed"', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    const tally = T().tally.surveyed
    const before = Object.values(miningRecordFor(me()).devices).reduce((n, d) => n + (d.c.surveys ?? 0), 0)
    await T().develop(key)
    expect(T().tally.surveyed).toBe(tally)
    const devs = Object.values(miningRecordFor(me()).devices)
    expect(devs.reduce((n, d) => n + (d.c.surveys ?? 0), 0)).toBe(before)
    expect(devs.reduce((n, d) => n + (d.c.develops ?? 0), 0)).toBeGreaterThanOrEqual(1)
  })

  it('the reverse case: this tab developed, the other tab (same key) surveyed first; your blocks move onto the survey and the develop row goes', async () => {
    const { key: builder, base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    await T().develop(key)
    const s = terrainSession!
    T().carry(5, 1)
    const c = 16 | (16 << 5) | (12 << 10)
    const { at } = cellsOf(base)
    expect(T().place(null, { cell: at(c), eye: null })).toBe(true)
    await settle(100)
    expect((await keptRows(key)).develop).toBeDefined()
    // The other tab, same key, published a survey at revision 3 dated before this develop.
    await putPublished(key, { planes: [surveyOnly(base, 3, 1_790_000_000)], cobuilders: [] }, builder, Math.floor(Date.now() / 1000) - 5)
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out.length).toBeGreaterThan(0)
    const p = await opened(out.at(-1)!, base)
    expect(p.planes[0]).toMatchObject({ survey: true, ground: 3, surveyed: 1_790_000_000 })
    expect(s.revisions.get(key)).toEqual({ revision: 3, surveyed: 1_790_000_000 })
    expect(s.world.slotByKey(key)!.revision).toBe(3)
    // The develop row is gone with the move: no develop read back, no develop's grant.
    const rows = await keptRows(key)
    expect(rows.develop).toBeUndefined()
    expect(rows.surveyed).toMatchObject({ revision: 3, surveyed: 1_790_000_000 })
    // Your placed block is kept as yours over the survey's ground.
    expect(s.world.blockCs(...at(c))).toBe(5)
  })

  it('rule 3 across keys: a conflict known from the layers read (another device of yours claimed first) is settled with no query: this key publishes again naming that claim', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    setShareDeps({ keyStatus: async (_a, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, 'valid'])) })
    await T().survey(key)
    const { at, rocks } = cellsOf(base)
    expect(T().mine({ cell: at(rocks[rocks.length - 1]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(50)
    await flush('test')
    expect((await opened(published.filter((e) => e.kind === LAYER_KIND).at(-1)!, base)).planes[0]).toMatchObject({ ground: GROUND_WRITE_REVISION })
    // Before either saw the other, your other device's key surveyed this plane at revision 2, earlier.
    const other = generateSecretKey()
    await holdLayer(me(), other, base, { planes: [surveyOnly(base, 2, 1_790_000_000)], cobuilders: [] }, 1_790_000_100)
    await readChunks([base])
    await settle(100)
    expect(T().mine({ cell: at(rocks[rocks.length - 2]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(50)
    // No query for your other keys' layers on this publish: the conflict was known from the read.
    const asked: Filter[] = []
    setShareDeps({ query: async (f) => { asked.push(f); return held.filter((e) => matches(f, e)) } })
    await flush('test')
    expect(asked.filter((f) => f['#p'])).toHaveLength(0)
    const mine = published.filter((e) => e.kind === LAYER_KIND && e.pubkey !== getPublicKey(other))
    const p = await opened(mine.at(-1)!, base)
    expect(p.planes[0]).toMatchObject({ survey: true, ground: 2, surveyed: 1_790_000_000 })
    expect(terrainSession!.world.slotByKey(key)!.revision).toBe(2)
    // The two cells you mined stay mined: explicit where the other ground has rock.
    expect(terrainSession!.world.blockCs(...at(rocks[rocks.length - 1]))).toBe(EMPTY)
    expect(terrainSession!.world.blockCs(...at(rocks[rocks.length - 2]))).toBe(EMPTY)
  })

  it('a layer of your other key that cannot be read yet counts as a claim: DEVELOP is not offered', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    const other = generateSecretKey()
    setShareDeps({ keyStatus: async (_a, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, k === getPublicKey(other) ? 'unknown' : 'valid'])) })
    await holdLayer(me(), other, base, { planes: [surveyOnly({ ...base, plane: 1 }, 3, 1_790_000_000)], cobuilders: [] }, 1_790_000_100)
    await readChunks([base])
    await settle(100)
    expect(chunkRead(key)).toBe(true)
    expect(developOffered(key)).toBe(false)
  })

  it('a rebase or adopt asked for another identity touches nothing', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await T().survey(key)
    const s = terrainSession!
    const slot = s.world.slotByKey(key)!
    const own = slot.own!.slice()
    await terrainShareHost.rebase('f'.repeat(64), key, 0, 1, new Set())
    await terrainShareHost.adopt('f'.repeat(64), key, new Map([[5, 9]]))
    expect(slot.revision).toBe(GROUND_WRITE_REVISION)
    expect(Array.from(slot.own!)).toEqual(Array.from(own))
    expect(s.revisions.get(key)!.revision).toBe(GROUND_WRITE_REVISION)
  })
})

describe('the same-key publish waits only where open ground is involved (re-review of #986)', () => {
  it('a survey publish (a revision, the newest: GROUND_WRITE_REVISION) goes out though another key of yours cannot be checked yet, and asks nothing about it', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await T().survey(key)
    const { at, rocks } = cellsOf(base)
    expect(T().mine({ cell: at(rocks[rocks.length - 1]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(50)
    await flush('test')
    const first = published.filter((e) => e.kind === LAYER_KIND).length
    expect(first).toBe(1)
    // An older key of yours, whose status cannot be told, has a layer here.
    const old = generateSecretKey()
    const valid = getPublicKey(old)
    setShareDeps({ keyStatus: async (author, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, k === valid ? 'unknown' : builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'])) })
    await holdLayer(me(), old, base, { planes: [surveyOnly({ ...base, plane: 1 }, 3, 1_790_000_000)], cobuilders: [] }, 1_790_000_100)
    await readChunks([base])
    expect(T().mine({ cell: at(rocks[rocks.length - 2]), normal: [0, 1, 0], distance: 1 })).toBe(true)
    await settle(50)
    await flush('test')
    const out = published.filter((e) => e.kind === LAYER_KIND)
    expect(out).toHaveLength(2)
    expect((await opened(out[1], base)).planes[0]).toMatchObject({ survey: true, ground: GROUND_WRITE_REVISION })
    expect(useShare.getState().words).not.toContain(HOLD_OTHER_KEYS)
  })

  it('a develop waits for another key of yours that cannot be checked yet', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    await T().develop(key)
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(1)
    const old = generateSecretKey()
    const valid = getPublicKey(old)
    setShareDeps({ keyStatus: async (author, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, k === valid ? 'unknown' : builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'])) })
    await holdLayer(me(), old, base, { planes: [surveyOnly({ ...base, plane: 1 }, 3, 1_790_000_000)], cobuilders: [] }, 1_790_000_100)
    T().carry(5, 1)
    const { at } = cellsOf(base)
    expect(T().place(null, { cell: at(16 | (16 << 5) | (12 << 10)), eye: null })).toBe(true)
    await settle(50)
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(1)
    expect(useShare.getState().words).toContain(HOLD_OTHER_KEYS)
    expect(CLAIM_MOVING).toBe('Moving your blocks to your first claim.')
  })

  it('your other key is asked with where it was first used here, so a key named far back in a long history does not hold a develop', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    await T().develop(key)
    await flush('test')
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(1)
    // Your other device's key, named; its naming lies past the pages a lookup reads from the newest, so only a hint finds it.
    const other = generateSecretKey()
    const otherPub = getPublicKey(other)
    hold(await sign({ kind: 3333, created_at: Math.floor(Date.now() / 1000), tags: [['A', 'hop'], ['builder', otherPub]], content: '' }))
    const asked: Array<ReadonlyMap<string, number> | undefined> = []
    setShareDeps({
      keyStatus: async (author, keys, hints) => {
        const h = typeof hints === 'function' ? await hints(keys) : hints
        if (keys.includes(otherPub)) asked.push(h)
        return new Map<string, KeyStatus>(keys.flatMap((k): Array<[string, KeyStatus]> => {
          if (k === otherPub && !h?.has(k)) return []
          return [[k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void']]
        }))
      },
    })
    await holdLayer(me(), other, base, { planes: [surveyOnly({ ...base, plane: 1 }, 3, 1_790_000_000)], cobuilders: [] }, 1_790_000_100)
    T().carry(5, 1)
    const { at } = cellsOf(base)
    expect(T().place(null, { cell: at(16 | (16 << 5) | (12 << 10)), eye: null })).toBe(true)
    await settle(50)
    await flush('test')
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every((h) => h?.get(otherPub) === 1_790_000_000)).toBe(true)
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(2)
    expect(useShare.getState().words).not.toContain(HOLD_OTHER_KEYS)
  })
})

describe('a chunk drawn from the device\'s copy alone (review of #1086)', () => {
  afterEach(() => { setShareDeps({ cache: new LayerCache() }) })

  it('SURVEY waits for the relay: a first survey never takes its base from a kept layer whose key may be retired since; once the relay has answered it takes the relay\'s', async () => {
    const who = stranger()
    const base = chunkOf(HEAD.x, HEAD.y, HEAD.z, HEAD.plane)
    const key = chunkKey(base)
    const { key: rkey, lookupId } = chunkRegionKey(base)
    const nowS = Math.floor(Date.now() / 1000)
    // A stranger's survey at revision 2, kept on this device with a 'valid' verdict; the relay no longer holds it (the key retired since).
    const kept = finalizeEvent({ kind: LAYER_KIND, created_at: nowS - 500, tags: layerTags({ lookupId, author: who.pubkey, encrypted: await encryptForRegion(rkey, plaintextJson({ planes: [surveyOnly(base, 2, 1_790_000_000)], cobuilders: [] })) }), content: '' }, who.builder) as unknown as NostrEvent
    const copy: LayerCacheLike = {
      load: async (_o, ids) => ({
        chunks: new Map(ids.includes(lookupId) ? [[lookupId, { events: [kept], readAt: nowS - 100, fullAt: nowS - 100, visited: Date.now() }]] : []),
        verdicts: new Map([[`${who.pubkey}|${getPublicKey(who.builder)}`, { status: 'valid' as const, at: Date.now() }]]),
      }),
      save: async () => ({ missing: [] }),
    }
    // The relay's layer reads wait until let go: the copy is all there is meanwhile.
    const waiting: Array<() => void> = []
    let gate = true
    const relay = (f: Filter): Promise<NostrEvent[]> => (gate && f.kinds?.includes(LAYER_KIND) ? new Promise((r) => waiting.push(() => r(held.filter((e) => matches(f, e))))) : Promise.resolve(held.filter((e) => matches(f, e))))
    // The relay's lookup finds the key retired (void).
    const retired = getPublicKey(who.builder)
    setShareDeps({ cache: copy, query: relay, keyStatus: async (_a, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, k === retired ? 'void' : 'valid'])) })
    standAt(HEAD)
    await T().enter()
    await drawCachedChunks([base])
    await settle(200)
    expect(shownFromCopy(key)).toBe(true)
    expect(chunkRead(key)).toBe(false)
    // Shown, never claimed from: SURVEY is offered but waits, and a survey asked now takes nothing.
    expect(surveyTarget()).toBe(key)
    expect(surveyWaits(key)).toBe(true)
    await T().survey(key)
    expect(T().message).toBe(SURVEY_WAITS)
    expect(terrainSession!.surveyedKeys.has(key)).toBe(false)
    expect(terrainSession!.revisions.has(key)).toBe(false)
    expect(published.filter((e) => e.kind === LAYER_KIND)).toHaveLength(0)
    // The relay answers and the key is found retired: the copy's layer goes, and SURVEY takes the newest revision, never the kept 2.
    gate = false
    for (const go of waiting.splice(0)) go()
    await readChunks([base])
    await settle(200)
    expect(shownFromCopy(key)).toBe(false)
    expect(surveyWaits(key)).toBe(false)
    await T().survey(key)
    expect(terrainSession!.revisions.get(key)!.revision).toBe(GROUND_WRITE_REVISION)
  })
})

describe('MINING\'s time in TERRAIN (owner, 2026-12-06: only in a surveyed or developed chunk)', () => {
  it('does not count in an unsurveyed chunk, and counts once it is surveyed', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    expect(T().active).toBe(true)
    expect(terrainSession!.surveyedKeys.has(key)).toBe(false)
    expect(terrainTimeOwner()).toBe('')
    await readChunks([base])
    await T().survey(key)
    expect(terrainSession!.surveyedKeys.has(key)).toBe(true)
    expect(terrainTimeOwner()).toBe(me())
    // Out of TERRAIN it counts for nobody, surveyed or not.
    await T().exit()
    expect(terrainTimeOwner()).toBe('')
  })

  it('counts in a developed chunk', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    expect(terrainTimeOwner()).toBe('')
    await T().develop(key)
    expect(terrainSession!.revisions.get(key)!.revision).toBe(0)
    expect(terrainTimeOwner()).toBe(me())
  })

  it('walking from your surveyed chunk into an unsurveyed one stops it, and walking back starts it again', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    await T().survey(key)
    expect(terrainTimeOwner()).toBe(me())
    // The walk moves the cursor (TERRAIN is WALK); one chunk over (32 gibsons), never surveyed.
    const walkTo = (x: bigint): void => { useCyberspace.setState({ cursor: { x, y: HEAD.y, z: HEAD.z }, position: { x, y: HEAD.y, z: HEAD.z } }) }
    walkTo(HEAD.x + 32n)
    expect(T().active).toBe(true)
    // Loaded round you and in cyberspace, but unsurveyed: no blocks of its own, not claimed, nobody's survey shown.
    const next = chunkKey(chunkOf(HEAD.x + 32n, HEAD.y, HEAD.z, HEAD.plane))
    const slot = terrainSession!.world.slotByKey(next)
    expect(slot).toBeTruthy()
    expect(slot!.inSpace).toBe(true)
    expect(slot!.own).toBeFalsy()
    expect(terrainSession!.surveyedKeys.has(next)).toBe(false)
    expect(surveyedForYou(next)).toBe(false)
    expect(hereSurveyedBy()).toBeNull()
    expect(terrainTimeOwner()).toBe('')
    walkTo(HEAD.x)
    expect(terrainTimeOwner()).toBe(me())
  })

  it('never counts from a field that is not the one on screen (another plane, another identity)', async () => {
    const { base } = await named(HEAD)
    const key = chunkKey(base)
    await readChunks([base])
    await T().survey(key)
    expect(terrainTimeOwner()).toBe(me())
    const s = terrainSession!
    s.plane = s.plane === 0 ? 1 : 0
    expect(terrainTimeOwner()).toBe('')
    s.plane = HEAD.plane
    s.owner = 'b'.repeat(64)
    expect(terrainTimeOwner()).toBe('')
    s.owner = me()
    expect(terrainTimeOwner()).toBe(me())
  })
})
