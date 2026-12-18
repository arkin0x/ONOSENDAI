/**
 * keyLookPieces.test.ts: a workshop model that places pieces of yours you never
 * published can be a key's look (owner, 2026-12-18: "looks like a shard with a
 * subobject can't be used huh? I added a glow to one of the datashards you
 * modeled"). The key's forge carries those pieces inside the look, in its
 * objects table (DECK-0003 §1.10; DECK-0004 §2.5 "A copy, with live parts"),
 * so the look stays self-contained: nothing it draws is fetched, and nothing of
 * it is published in the clear.
 *
 * - Forged (hud/ItemForgeFields.tsx itemLookPayload): every unpublished piece,
 *   the one the model places and the one that piece places, rides in the
 *   look's table under an address that says nothing; no ref names a workshop
 *   address.
 * - Hidden in a bag and drawn back, from an inline look and from a sealed one:
 *   the glow piece and the piece it places are drawn from the table, and no
 *   placement is fetched.
 *
 * Synthetic models only: a datashard-like solid body and a points-mode glow.
 * Relays are mocked; nothing is sent anywhere.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { toPayload, type Ref, type ShardModel } from 'sno-core/shards'
import { publishMany, query, queryAny } from '../../lib/relay'
import { saveLedger, shardFingerprint } from '../../lib/published'
import { addPart, type Placed } from 'sno-core/parts'
import { drawnGlow, withGlow } from 'sno-core/glow'
import { forgeKey } from '../../lib/chests'
import { heldWear } from '../../lib/inventory'
import { keyItemOf } from '../../lib/hidden'
import { forgetSealedLooks, MAX_LOOK_BYTES } from '../../lib/looks'
import { sealedLookAddresses, sealedLookLimit } from '../../lib/sealedLooks'
import type { ItemLookRef } from '../../lib/itemModel'
import { resolvePartsShared } from '../../lib/parts'
import { lookModel } from '../../hooks/useItemModel'
import { itemLookPayload } from '../../hud/ItemForgeFields'
import { unpublishedPieces } from '../../hud/LookPicker'
import { useBuilder } from '../useBuilder'
import { useCyberspace } from '../useCyberspace'
import { useInventory } from '../useInventory'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'

const S = () => useShards.getState()
const I = () => useInventory.getState()
const me = (): string => useCyberspace.getState().identity.pubkey
const HERE = { x: (1n << 70n) + 0x1d3c5a7f9n, y: (1n << 60n) + 0x2b4n, z: (1n << 72n) + 0x7e5n }

const bytes = (s: string): number => new TextEncoder().encode(s).length
const shard = (id: string, name: string, mode: ShardModel['mode'], vertices: ShardModel['vertices'], faces: ShardModel['faces']): ShardModel =>
  ({ id, name, unit: 0, extent: 64, mode, up: false, spin: 0, updatedAt: 1, vertices, faces })
const ownRef = (id: string): Ref => ['a', `33331:${me()}:${id}`]

/** A spark: three points, placed by the glow (a piece placed by a piece). */
const spark = (): ShardModel => shard('spark-piece', 'Spark', 'points', [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], [])

/** A points-mode glow that places the spark: what the workshop's GLOW on a placed object makes. */
function glow(): ShardModel {
  const g = withGlow(shard('glow-piece', 'Core Glow', 'points', [{ p: [0, 0, 0], c: [1, 0.2, 0.4] }, { p: [0, 2, 0], c: [1, 0.2, 0.4] }], []), { style: 'light', radius: 40, strength: 80 })
  return addPart(g, ownRef('spark-piece'), { at: [0, 1, 0], turn: [0, 0, 0], step: 0 }).shard
}

/** A datashard-like solid body of about `kb` kilobytes, placing the glow. */
function datashard(kb: number): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const base = JSON.stringify(toPayload(shard('ds', 'Body', 'solid', [], []))).length
  let n = 3
  while (base + n * 14 < kb * 1024) n++
  for (let i = 0; i < n; i++) vertices.push({ p: [(i % 60) - 30, Math.floor(i / 60) % 60, Math.floor(i / 3600)], c: [0.1, 0.9, 1] })
  return addPart(shard('ds', 'Glow Datashard', 'solid', vertices, [[0, 1, 2]]), ownRef('glow-piece'), { at: [0, 4, 0], turn: [0, 0, 0], step: 0 }).shard
}

/** Every placement under `placed`, depth first. */
const flat = (placed: Placed[]): Placed[] => placed.flatMap((p) => [p, ...flat(p.children)])

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => {
  useShards.setState({ mine: [], discovered: {}, deleted: {}, pending: null, placedLast: null, deployHeight: 0, deployStatus: 'idle', deployError: null })
  useBuilder.getState().exit()
  useBuilder.setState({ itemDraft: null, messageDraft: null })
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useCyberspace.setState({ live: false, position: HERE, anchor: HERE, cursor: HERE, spectate: null, exploreIndex: null, transit: null })
  forgetSealedLooks()
  saveLedger({})
  for (const f of [publishMany, query, queryAny]) vi.mocked(f).mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here; items stay in memory */ })
})

/** The datashard, the glow and the spark in your workshop, none of them published; the datashard's look as the key's forge writes it. */
function forged(kb: number): { look: string; model: ShardModel } {
  const model = datashard(kb)
  useWorkshop.setState({ shards: [model, glow(), spark()] })
  expect(unpublishedPieces(model, me(), () => false)).not.toBeNull()
  return { look: itemLookPayload(model, me(), sealedLookLimit()), model }
}

/** Everything the mocked relays were handed: every send and every ask. */
const relayCalls = (): string => JSON.stringify([vi.mocked(publishMany).mock.calls, vi.mocked(query).mock.calls, vi.mocked(queryAny).mock.calls])
/** What of the carried pieces must never reach a relay: their names and their workshop addresses. */
const secrets = (): string[] => ['Glow Datashard', 'Core Glow', 'Spark', 'glow-piece', 'spark-piece', `33331:${me()}:glow-piece`, `33331:${me()}:spark-piece`]

/** A key wearing `look`, hidden in a bag here and taken: what the hand and ITEMS draw. */
async function hiddenAndTaken(look: string): Promise<{ row: ReturnType<typeof S>['mine'][number]; wear: ItemLookRef }> {
  S().startDeployKey({ ...forgeKey('Glow Key'), look })
  S().setDeployHeight(4)
  await S().deploy()
  expect(S().deployError).toBeNull()
  S().cancelDeploy()
  const row = S().mine.find((m) => m.type === 'key')!
  S().takeFound([row.eventId])
  return { row, wear: heldWear(I().items[row.eventId]) as ItemLookRef }
}

/** The look drawn as a model is: the body, the glow it places and the spark the glow places, every one from the table and none fetched. */
async function drawsFromTable(shardRead: ShardModel | null): Promise<void> {
  expect(shardRead?.name).toBe('Glow Datashard')
  const fetched: Ref[] = []
  const placed = flat(await resolvePartsShared(shardRead!, async (ref) => { fetched.push(ref); throw new Error('nothing is fetched') }))
  expect(fetched).toEqual([])
  expect(placed.map((p) => p.model?.name)).toEqual(['Core Glow', 'Spark'])
  expect(placed.every((p) => p.carried === true && !p.missing)).toBe(true)
  expect(drawnGlow(placed[0].model!)).toEqual({ style: 'light', radius: 40, strength: 80 })
}

describe('a key\'s look that places your own unpublished pieces', () => {
  it('the forge carries every piece, nested ones too, under addresses that say nothing', () => {
    const { look } = forged(4)
    const payload = JSON.parse(look) as { refs: string[][]; objects: Record<string, { name: string; refs?: string[][] }> }
    const names = Object.values(payload.objects).map((o) => o.name).sort()
    expect(names).toEqual(['Core Glow', 'Spark'])
    // No ref, at either depth, names a workshop address; each names a table entry.
    const refs = [...payload.refs, ...Object.values(payload.objects).flatMap((o) => o.refs ?? [])]
    expect(refs).toHaveLength(2)
    for (const r of refs) {
      expect(r[1]).not.toMatch(/glow-piece|spark-piece/)
      expect(Object.keys(payload.objects)).toContain(r[1])
    }
  })

  it('inline: hidden in a bag and taken, it draws the glow and the piece it places from the look alone', async () => {
    const { look } = forged(4)
    expect(bytes(look)).toBeLessThanOrEqual(MAX_LOOK_BYTES)
    const { row, wear } = await hiddenAndTaken(look)
    expect(row.inner.tags.find((t) => t[0] === 'look')).toEqual(['look', look])
    expect(row.lookObjects).toBeUndefined()
    expect(keyItemOf(row.inner)?.look).toBe(look)
    await drawsFromTable(lookModel(wear))
  })

  it('sealed: too large for a tag, it is sealed with the bag key, and drawn back with the glow and its piece', async () => {
    const { look } = forged(40)
    expect(bytes(look)).toBeGreaterThan(MAX_LOOK_BYTES)
    const { row, wear } = await hiddenAndTaken(look)
    expect(row.lookObjects).toHaveLength(1)
    // Nothing of the body or its pieces is in the clear.
    for (const name of secrets()) expect(JSON.stringify(row.lookObjects)).not.toContain(name)
    expect(sealedLookAddresses([row.inner.tags.find((t) => t[0] === 'look')!], me())).toHaveLength(1)
    expect(wear.keyHex).toBe(row.keyHex)
    lookModel(wear)
    await settle()
    await drawsFromTable(lookModel(wear))
  })

  it('LIVE, inline and sealed: nothing handed to a relay names a carried piece or its workshop address', async () => {
    useCyberspace.setState({ live: true })
    for (const kb of [4, 40]) {
      const { look } = forged(kb)
      await hiddenAndTaken(look)
      useShards.setState({ mine: [] })
    }
    const sent = vi.mocked(publishMany).mock.calls.flatMap((c) => [c[1]].flat() as Array<{ kind: number }>)
    // The two keys' bag writes and the sealed look went out: there was something to read.
    expect(sent.some((e) => e.kind === 33331)).toBe(true)
    const calls = relayCalls()
    for (const secret of secrets()) expect(calls).not.toContain(secret)
  })

  it('a piece edited since it was published is carried, as the workshop has it, never linked', () => {
    const edited = glow()
    // Published under your key, then edited: its fingerprint no longer matches.
    saveLedger({ 'glow-piece': { at: 1, fp: 'stale-fingerprint', pubkey: me() } })
    expect(shardFingerprint(edited)).not.toBe('stale-fingerprint')
    const { look } = forged(4)
    const payload = JSON.parse(look) as { refs: string[][]; objects?: Record<string, { name: string }> }
    expect(Object.values(payload.objects ?? {}).map((o) => o.name).sort()).toEqual(['Core Glow', 'Spark'])
    expect(JSON.stringify(payload.refs)).not.toContain('glow-piece')
  })

  it('a piece published under your key and unedited stays a link to the public object', () => {
    saveLedger({ 'glow-piece': { at: 1, fp: shardFingerprint(glow()), pubkey: me() } })
    const { look } = forged(4)
    const payload = JSON.parse(look) as { refs: string[][]; objects?: Record<string, unknown> }
    expect(payload.refs).toEqual([['a', `33331:${me()}:glow-piece`]])
    // Linked, the glow is fetched as anyone's public object is: nothing of it, nor the spark it places, is carried.
    expect(payload.objects).toBeUndefined()
  })
})
