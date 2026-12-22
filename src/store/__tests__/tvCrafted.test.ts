/**
 * tvCrafted.test.ts - Cyberspace TV draws a chunk's crafted pieces as the game does (store/useTvTerrain.ts): the same
 * shapes from the same 26 neighbours, within the whole view's limit (terrain/craftBudget.ts).
 */

import '../../test/materialsOn'
import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../../lib/relay', () => ({
  CYBERSPACE_RELAY: 'wss://relay.test', queryAnyChecked: vi.fn(async () => ({ events: [], trouble: 'not in tests' })), queryAnyUnverified: vi.fn(async () => ({ events: [], trouble: 'not in tests' })),
  query: vi.fn(async () => []), queryEach: vi.fn(async () => []), relaySet: () => ['wss://relay.test'], subscribe: vi.fn(() => () => {}),
}))

import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { chunkKey, type ChunkBase } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import { LAYER_KIND, encodePlane, layerTags, plaintextJson } from '../../lib/terrain/blockLayer'
import { encryptForRegion } from '../../lib/shardCrypto'
import type { NostrEvent } from '../../lib/events'
import { chunkRegionKeyOf } from '../../lib/tv/terrainReader'
import type { Beat, Shot } from '../../lib/tv/director'
import { setTvTerrainDeps, startTvTerrain, stopTvTerrain, tvTerrainIdle, tvTerrainTick, useTvTerrain, type TvTerrainFrame } from '../useTvTerrain'
import { useLayers } from '../useLayers'
import { handleBlocks, type BlocksRequest } from '../../lib/terrain/blocksJob'
import { buildCraft } from '../../lib/materials/craft/build'
import { chunkField, placeOf } from '../../lib/materials/craft/field'
import { STRUT } from '../../lib/materials/craft/cells'
import { aroundIndex } from '../../lib/terrain/light'
import { clearTable } from '../../lib/terrain/blocks'

/** The worker's own code, a moment later. */
class Stub {
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  postMessage(req: BlocksRequest): void { setTimeout(() => this.onmessage?.({ data: handleBlocks(req).answer } as MessageEvent), 1) }
  terminate(): void { this.onmessage = null }
}
;(globalThis as { Worker?: unknown }).Worker = Stub

const BASE: ChunkBase = { x: 0x468ace02468ace024680n, y: 0x13579bdf13579bdf13560n, z: 0x0abcdef0abcdef0abce0n, plane: 0 }
/** Beside BASE only at an edge: neither chunk's face touches the other's. */
const EDGE: ChunkBase = { ...BASE, x: BASE.x + 32n, y: BASE.y + 32n }
const sk = generateSecretKey(), pk = getPublicKey(sk), builder = generateSecretKey(), builderPk = getPublicKey(builder)
const at = (x: number, y: number, z: number): number => x | (z << 5) | (y << 10)

/** What stands there: the ground cleared, and one block. */
const own = (cell: number, id: number): Uint8Array => { const b = new Uint8Array(32768); b[cell] = id; return b }
async function layer(base: ChunkBase, blocks: Uint8Array): Promise<NostrEvent> {
  const plane = encodePlane(0, true, generate(base, null, 2).blocks, blocks, { revision: 2, surveyed: 1000 })
  const { key, lookupId } = chunkRegionKeyOf(base)
  return finalizeEvent({ kind: LAYER_KIND, created_at: 1000, tags: layerTags({ lookupId, author: pk, encrypted: await encryptForRegion(key, plaintextJson({ planes: [plane], cobuilders: [] })) }), content: '' }, builder) as unknown as NostrEvent
}
afterEach(() => { stopTvTerrain(); setTvTerrainDeps(null) })

it.each([['lit', true], ['not lit, as on the stream', false]])('a piece is the game\'s own, joined to what stands in a chunk that only touches its own at an edge: %s', async (_, lit) => {
  useLayers.setState({ blockShading: lit })
  const here = own(at(31, 31, 10), STRUT), there = own(at(0, 0, 10), 42)
  const events = [await layer(BASE, here), await layer(EDGE, there), finalizeEvent({ kind: 3333, created_at: 990, tags: [['A', 'hop']], content: '' }, sk) as unknown as NostrEvent]
  setTvTerrainDeps({
    query: async (f) => { const d = (f as { '#d'?: string[] })['#d']; return events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!d || e.tags.some((t) => t[0] === 'd' && d.includes(t[1])))) },
    keyStatus: async (_a, keys) => new Map(keys.map((k) => [k, k === builderPk ? 'valid' as const : 'void' as const])),
    ground: async (b, r) => generate(b, null, r).blocks, verify: (e) => verifyEvent(e as Parameters<typeof verifyEvent>[0]), muted: () => new Set(), now: () => 1_800_000_000_000,
  })
  startTvTerrain()
  const p = (dx: number) => ({ x: BASE.x + BigInt(dx), y: BASE.y + 20n, z: BASE.z + 10n })
  const beats = [1, 2].map((k): Beat => ({ id: `${k}`.padStart(64, 'c'), pubkey: pk, at: 1100 + k, action: { type: 'hop', position: p(4 + k), plane: 0 } as unknown as Beat['action'], from: { position: p(3 + k), plane: 0 } }))
  const shot: Shot = { id: beats[0].id, kind: 'trip', pubkey: pk, beats, start: 1101, end: 1102, offsets: [1.2, 2.2], length: 6 }
  tvTerrainTick({ shot: null, tapeTime: null, avatars: {}, terrain: null }, [shot])
  await vi.waitFor(() => expect(shot.beats.every((b) => b.terrain) && tvTerrainIdle()).toBe(true), { timeout: 20_000 })
  const frame: TvTerrainFrame = { shot, tapeTime: 1102, avatars: { [pk]: { position: beats[1].action.position, plane: 0 } }, terrain: { mode: 'orbit', shot: shot.id } }
  const drawn = () => useTvTerrain.getState().drawn.find((d) => d.key === chunkKey(BASE))?.mesh.craft
  await vi.waitFor(() => { tvTerrainTick(frame, []); expect(drawn()).toBeTruthy(); expect(tvTerrainIdle()).toBe(true) }, { timeout: 20_000 })
  const around: Array<Uint8Array | null> = new Array(27).fill(null)
  around[aroundIndex(0, 0, 0)] = here
  const alone = buildCraft(chunkField(around, placeOf(BASE)), clearTable())
  around[aroundIndex(1, 1, 0)] = there
  const game = buildCraft(chunkField(around, placeOf(BASE)), clearTable())
  expect(drawn()).toEqual(game)
  expect(game).not.toEqual(alone)
}, 60_000)
