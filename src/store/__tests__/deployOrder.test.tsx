/**
 * deployOrder.test.tsx: a deploy counts as an edit in the lists of your
 * shards (arkinox, 2026-10-23: "When I deployed a shard, I wanted it to move
 * to the top of the list, just like editing moves it to the top of the list.
 * Within its folder, of course."). A deploy that goes through moves what it
 * placed to the top of its folder in every list; a canceled or failed one,
 * or an aim into a chest that is not hidden yet, moves nothing; an edit
 * after it still moves the edited one above it. Relays are mocked; nothing
 * is published.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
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

import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { objectFromEvent, type FeedObject } from 'sno-core/feed'
import { forgeKey } from '../../lib/chests'
import { OBJECT_KIND } from '../../lib/hidden'
import { EMPTY_TREE, buildTree, newestFirst } from '../../lib/shardFolders'
import { modelEditedAt, modelRef } from '../../hud/ShardFolders'
import { donePlacing } from '../../hud/stash'
import { BagShards } from '../../terrain/BagShards'
import { bagClosed, noteShardOrder, useBagOpen } from '../../terrain/bagOpen'
import { placeFromBag } from '../../terrain/bagPlace'
import { useTerrain } from '../useTerrain'
import { placeSpawn } from '../fixtures/placeSpawn'
import { moveDirection } from '../../lib/moves'
import '../../terrain/openBag'
import { useCyberspace } from '../useCyberspace'
import { useBuilder } from '../useBuilder'
import { useShardFolders } from '../useShardFolders'
import { useShards } from '../useShards'
import { newestId, useWorkshop } from '../useWorkshop'

const S = () => useShards.getState()
const F = () => useShardFolders.getState()

function model(id: string, updatedAt: number): ShardModel {
  return {
    ...newShard(id),
    id,
    name: id,
    updatedAt,
    vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [1, 0, 0], c: [0, 1, 0] }, { p: [0, 1, 0], c: [0, 0, 1] }],
    faces: [[0, 1, 2]],
  }
}

/** The order within each part of a list: the shards in no folder, and the folder's own. */
function drawn(): { top: string[]; kit: string[] } {
  const list = newestFirst(useWorkshop.getState().shards, modelRef, modelEditedAt, F().tree.used)
  const built = buildTree(F().tree, list, modelRef)
  return { top: built.items.map((s) => s.id), kit: built.folders[0]?.items.map((s) => s.id) ?? [] }
}

/** The bag's SHARDS › MINE as it renders: the tiles' names in drawing order. */
function placeRows(): string[] {
  // A server render reads each store's initial state (as hud/__tests__/shardFoldersList does).
  Object.assign(useWorkshop.getInitialState(), useWorkshop.getState())
  Object.assign(useShardFolders.getInitialState(), useShardFolders.getState())
  Object.assign(useBagOpen.getInitialState(), useBagOpen.getState(), { tab: 'shards', source: 'mine' })
  const html = renderToStaticMarkup(<BagShards />)
  return [...html.matchAll(/class="bagshard(?: [^"]*)?"[^>]*>.*?aria-label="([^":]+):/g)].map((m) => m[1])
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

/** An object as the feed reads it, signed by `sk` or by this identity. */
async function object(d: string, sk?: Uint8Array): Promise<FeedObject> {
  const template = { kind: OBJECT_KIND, created_at: 1_700_000_000, tags: [['d', d]], content: JSON.stringify(toPayload(model(d, 0))) }
  const ev = sk ? finalizeEvent(template, sk) : await useCyberspace.getState().signEvent(template)
  return objectFromEvent(ev as Parameters<typeof objectFromEvent>[0])!
}

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here; folders stay in memory */ })
  useShards.setState({ mine: [], discovered: {}, deleted: {}, pending: null, deployHeight: 0, deployStatus: 'idle', deployError: null })
  useCyberspace.setState({ live: false })
  // Newest edited first: A, then B and C in the folder, then D.
  useWorkshop.setState({ shards: [model('D', 500), model('C', 1000), model('B', 2000), model('A', 3000)], currentId: 'A' })
  await F().load()
  useShardFolders.setState({ tree: EMPTY_TREE })
  const kit = F().createFolder('kit', null)!
  F().assignToFolder(['B', 'C'], kit)
})

describe('a deploy that goes through', () => {
  it('moves the shard to the top of its folder, and leaves the rest as they were', async () => {
    expect(drawn()).toEqual({ top: ['A', 'D'], kit: ['B', 'C'] })
    S().startDeployShard('C')
    await S().deploy()
    expect(S().deployStatus).toBe('done')
    expect(drawn()).toEqual({ top: ['A', 'D'], kit: ['C', 'B'] })
    // The shard's own event and edit time are not touched.
    expect(useWorkshop.getState().shards.find((s) => s.id === 'C')!.updatedAt).toBe(1000)
  })

  it('moves an unfiled shard to the top of the list', async () => {
    S().startDeployShard('D', 'workshop')
    await S().deploy()
    expect(drawn()).toEqual({ top: ['D', 'A'], kit: ['B', 'C'] })
    // And the workshop opens it, the first in the list's order (useWorkshop newestId).
    expect(newestId(useWorkshop.getState().shards)).toBe('D')
    useWorkshop.setState({ currentId: null })
    useWorkshop.getState().openWorkshop()
    expect(useWorkshop.getState().currentId).toBe('D')
    useWorkshop.getState().closeWorkshop()
  })

  it("shows in a list as drawn (the bag's SHARDS › MINE)", async () => {
    // The bag draws MINE flat, newest first (its folders are chips that filter it, terrain/BagShards.tsx).
    expect(placeRows()).toEqual(['A', 'B', 'C', 'D'])
    S().startDeployShard('C')
    await S().deploy()
    expect(placeRows()).toEqual(['C', 'A', 'B', 'D'])
  })

  it('back from a pick by DONE, MINE keeps the order it was picked from (owner, 2026-12-02)', async () => {
    // BUILD on and off the avatar, where a placement lines a copy up again (useBuilder).
    await placeSpawn()
    useBuilder.getState().enter('build')
    const cs = useCyberspace.getState()
    cs.moveCursor(moveDirection(cs.axes(), 'up'))
    cs.moveCursor(moveDirection(useCyberspace.getState().axes(), 'up'))
    // The bag on SHARDS › MINE as drawn, then PLACE on C.
    useBagOpen.setState({ tab: 'shards', source: 'mine' })
    useTerrain.setState({ sheet: true })
    expect(placeRows()).toEqual(['A', 'B', 'C', 'D'])
    // As BagShards notes it once drawn (a server render runs no effects).
    noteShardOrder(['A', 'B', 'C', 'D'])
    expect(placeFromBag('shards', () => { S().startDeployShard('C'); return null })).toBeNull()
    await S().deploy()
    donePlacing()
    await tick()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().order).toEqual(['A', 'B', 'C', 'D'])
    expect(placeRows()).toEqual(['A', 'B', 'C', 'D'])
    // A fresh opening sorts afresh: C, just placed, first.
    useTerrain.setState({ sheet: false })
    bagClosed()
    expect(placeRows()).toEqual(['C', 'A', 'B', 'D'])
    useBuilder.getState().exit()
  })

  it('moves every shard a chest hid', async () => {
    const lock = forgeKey('Wind Key')
    S().startDeployChest({ name: 'Box', lock: { pubkey: lock.itemPubkey, label: 'Wind Key' }, requires: '', contents: [{ kind: 'shard', shardId: 'C' }, { kind: 'shard', shardId: 'D' }] })
    await S().deploy()
    expect(S().deployError).toBeNull()
    expect(drawn()).toEqual({ top: ['D', 'A'], kit: ['C', 'B'] })
  })

  it('moves your own object placed from the feed, and never someone else\'s', async () => {
    S().startDeployObject(await object('C'))
    await S().deploy()
    expect(S().deployStatus).toBe('done')
    expect(drawn().kit).toEqual(['C', 'B'])
    S().startDeployObject(await object('D', generateSecretKey()))
    await S().deploy()
    expect(S().deployStatus).toBe('done')
    expect(drawn().top).toEqual(['A', 'D'])
  })
})

describe('a deploy that does not go through', () => {
  it('canceled, moves nothing', () => {
    S().startDeployShard('C')
    S().cancelDeploy()
    expect(F().tree.used ?? {}).toEqual({})
    expect(drawn()).toEqual({ top: ['A', 'D'], kit: ['B', 'C'] })
  })

  it('failed, moves nothing', async () => {
    const realSign = useCyberspace.getState().signEvent
    useCyberspace.setState({ signEvent: async () => { throw new Error('signer said no') } })
    try {
      S().startDeployShard('C')
      await S().deploy()
    } finally {
      useCyberspace.setState({ signEvent: realSign })
    }
    expect(S().deployStatus).toBe('error')
    expect(F().tree.used ?? {}).toEqual({})
    expect(drawn()).toEqual({ top: ['A', 'D'], kit: ['B', 'C'] })
  })

  it('aimed into a chest not hidden yet, moves nothing', async () => {
    S().startDeployIntoChest({ name: 'Box', lock: null, requires: '', contents: [{ kind: 'shard', shardId: 'C' }] }, 0)
    await S().deploy()
    expect(S().deployStatus).toBe('done')
    expect(S().pending).toBeNull()
    expect(F().tree.used ?? {}).toEqual({})
  })
})

describe('moving a placed shard (EDIT)', () => {
  it('reorders nothing: it moves a deployment, not a model', async () => {
    S().startDeployShard('C')
    await S().deploy()
    const placed = S().mine[S().mine.length - 1].eventId
    await tick()
    S().startDeployShard('B')
    await S().deploy()
    expect(drawn().kit).toEqual(['B', 'C'])
    const before = { ...F().tree.used }
    await tick()
    S().startEditShard(placed)
    expect(S().pending).toMatchObject({ type: 'shard', edit: { eventId: placed } })
    await S().deploy()
    expect(S().deployError).toBeNull()
    expect(S().deployStatus).toBe('done')
    expect(F().tree.used).toEqual(before)
    expect(drawn().kit).toEqual(['B', 'C'])
  })
})

describe('an edit after a deploy', () => {
  it('still moves the edited shard above the deployed one', async () => {
    S().startDeployShard('C')
    await S().deploy()
    expect(drawn().kit).toEqual(['C', 'B'])
    await tick()
    useWorkshop.getState().rename('B', 'B')
    expect(drawn().kit).toEqual(['B', 'C'])
  })
})

/** Every .tsx under src, tests left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === '__tests__' ? [] : sources(p)
    return p.endsWith('.tsx') ? [p] : []
  })
}

describe('every list of your shards', () => {
  it('is sorted through the one helper, so the lists cannot drift apart', () => {
    const lists = sources(join(__dirname, '..', '..')).filter((p) => /<ShardFolders\b/.test(readFileSync(p, 'utf8')) && !p.endsWith('ShardFolders.tsx'))
    expect(lists.map((p) => p.split(/[\\/]/).pop()).sort()).toEqual(['ChestCompose.tsx', 'LookPicker.tsx', 'MenuSheet.tsx', 'StampLibrary.tsx'])
    for (const p of lists) {
      const text = readFileSync(p, 'utf8')
      // The items it hands the folders are the helper's.
      const items = text.match(/<ShardFolders items=\{(\w+)\}/)?.[1]
      expect([p, new RegExp(`const ${items}\\b[^=]*= useNewestFirst\\(`).test(text)]).toEqual([p, true])
      expect([p, /updatedAt \?\? 0\) -/.test(text)]).toEqual([p, false])
    }
  })
})
