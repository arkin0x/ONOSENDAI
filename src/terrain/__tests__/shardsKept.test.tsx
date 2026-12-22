/**
 * shardsKept.test.tsx - the BAG's SHARDS tab stays how it was left (terrain/shardsKept.ts; owner, 2026-12-21: "I want
 * this to stay how I left it in the bag modal - no matter what. Search stays, picked folder stays. Until I reset it."):
 * MINE or FEED, the search and the folder through closing the bag, every other tab and way in, a placement's way back,
 * Escape and a reload, each identity its own; only clearing the search or tapping ALL resets them; a folder gone is ALL.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ShardModel } from 'sno-core/shards'

vi.mock('../../hud/ItemThumb', () => ({ ItemThumb: () => null }))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useTerrain } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useShardFolders } from '../../store/useShardFolders'
import { useCyberspace } from '../../store/useCyberspace'
import { kvGet, movesToKv } from '../../lib/kvStore'
import { BagShards } from '../BagShards'
import { bagClosed, bagView, restoreView, showSource, showTab, useBagOpen, type BagTab } from '../bagOpen'
import { openBagOn } from '../openBag'
import { SHARDS_KEPT_PREFIX, shardsKeptFor, showShardsKept } from '../shardsKept'
import { escapeTop } from '../../hooks/useEscape'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const ALICE = 'a'.repeat(64)
const BOB = 'b'.repeat(64)
const asWho = (pubkey: string): void => useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey } })
const kept = (): { source: string; query: string; folder: string | null } => { const { source, query, folder } = useBagOpen.getState(); return { source, query, folder } }
const LEFT = { source: 'mine', query: 'lan', folder: 'f2' }

const shard = (id: string, name: string, at: number): ShardModel => ({ id, name, vertices: [[0, 0, 0]], faces: [], updatedAt: at } as unknown as ShardModel)
const cls = (h: Host): string => String(h.props.className ?? '')
const names = (m: Mounted): string[] => m.all().filter((h) => cls(h).includes('bagshard__name')).map(textOf)
const chips = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && cls(h).includes('bagshards__chip') && !cls(h).includes('bagshards__source'))
const field = (m: Mounted): Host => m.all().find((h) => h.type === 'input')!

const TREE = {
  folders: { f1: { id: 'f1', name: 'afterglow-kit', parent: null, at: 1 }, f2: { id: 'f2', name: 'christmas-village', parent: null, at: 2 } },
  assign: { lamp: 'f2', pole: 'f2', lane: 'f1' }, collapsed: {}, alias: {},
}

let before: { pubkey: string; npub: string }
beforeEach(() => {
  before = useCyberspace.getState().identity
  for (const p of [ALICE, BOB]) localStorage.removeItem(SHARDS_KEPT_PREFIX + p)
  asWho(ALICE)
  showShardsKept()
  useWorkshop.setState({ shards: [shard('lamp', 'Lantern', 3), shard('pole', 'Pole', 2), shard('lane', 'Lane', 1)] })
  useShardFolders.setState({ storage: 'memory', tree: TREE })
})
afterEach(() => {
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ source: 'mine', query: '', folder: null, returnTo: null })
  useCyberspace.setState({ identity: before })
})

/** A page loaded again: a fresh copy of the bag's state and of what reads its record, over the same storage. */
async function reloaded(pubkey: string): Promise<{ source: string; query: string; folder: string | null }> {
  vi.resetModules()
  const { useCyberspace: cs } = await import('../../store/useCyberspace')
  cs.setState({ identity: { ...cs.getState().identity, pubkey } })
  const bag = await import('../bagOpen')
  expect(bag.useBagOpen.getState()).toMatchObject({ source: 'mine', query: '', folder: null })
  await import('../shardsKept')
  const { source, query, folder } = bag.useBagOpen.getState()
  return { source, query, folder }
}

describe('SHARDS stays how it was left', () => {
  it('through closing the bag, every other tab, every way in and a placement\'s way back', () => {
    useBagOpen.setState({ ...LEFT, source: 'mine' })
    bagClosed()
    expect(kept()).toEqual(LEFT)
    for (const t of ['resources', 'items', 'blueprints', 'make', 'codex', 'shards'] as BagTab[]) { showTab(t); expect(kept()).toEqual(LEFT) }
    openBagOn('shards')
    openBagOn('items', { chip: 'loot' })
    expect(kept()).toEqual(LEFT)
    const view = bagView('shards')
    bagClosed()
    restoreView(view)
    expect(kept()).toEqual(LEFT)
    // FEED and back: the folder is still MINE's.
    showSource('feed')
    expect(kept()).toEqual({ ...LEFT, source: 'feed' })
    bagClosed()
    expect(kept()).toEqual({ ...LEFT, source: 'feed' })
    showSource('mine')
    expect(kept()).toEqual(LEFT)
  })

  it('through a reload, as typed and tapped in the tab itself', async () => {
    let m = await mount(createElement(BagShards))
    await m.press('christmas-village')
    ;(field(m).props.onChange as (e: unknown) => void)({ target: { value: 'lan', closest: () => null } })
    await settled()
    expect(names(m)).toEqual(['Lantern'])
    await m.unmount()
    expect(movesToKv(SHARDS_KEPT_PREFIX + ALICE)).toBe(true)
    expect(JSON.parse(kvGet(SHARDS_KEPT_PREFIX + ALICE)!)).toEqual(LEFT)
    expect(await reloaded(ALICE)).toEqual(LEFT)
    // Shown again: the search typed, the tiles it leaves, and the folder's chip first in the row, where it never scrolls away.
    useBagOpen.setState({ query: '', folder: null })
    localStorage.setItem(SHARDS_KEPT_PREFIX + ALICE, JSON.stringify(LEFT))
    showShardsKept()
    m = await mount(createElement(BagShards))
    try {
      expect(field(m).props.value).toBe('lan')
      expect(names(m)).toEqual(['Lantern'])
      const on = chips(m).filter((c) => c.props['aria-selected'] === true)
      expect(on.map(textOf)).toEqual(['christmas-village'])
      expect(cls(on[0]!)).toContain('folderchips__here')
    } finally { await m.unmount() }
  })

  it('FEED through a reload too', async () => {
    showSource('feed')
    expect(await reloaded(ALICE)).toEqual({ source: 'feed', query: '', folder: null })
  })

  it('Escape never clears the search', async () => {
    useBagOpen.setState({ query: 'lan' })
    const m = await mount(createElement(BagShards))
    try {
      expect(escapeTop()).toBe(false)
      expect(kept().query).toBe('lan')
    } finally { await m.unmount() }
  })

  it('until it is reset: the clear empties the search and keeps the folder, ALL lets the folder go and keeps the search', async () => {
    useBagOpen.setState({ ...LEFT, source: 'mine' })
    const m = await mount(createElement(BagShards))
    try {
      ;(m.all().find((h) => h.props['aria-label'] === 'Clear the search')!.props.onClick as () => void)()
      await settled()
      expect(shardsKeptFor(ALICE)).toEqual({ ...LEFT, query: '' })
      useBagOpen.setState({ query: 'lan' })
      ;(chips(m)[0]!.props.onClick as () => void)()
      await settled()
      expect(shardsKeptFor(ALICE)).toEqual({ ...LEFT, folder: null })
      expect(chips(m).map(textOf)[0]).toBe('ALL')
    } finally { await m.unmount() }
  })

  it('a folder that is gone falls back to ALL, but one only not read yet is kept', async () => {
    useShardFolders.setState({ storage: 'readonly', tree: { ...TREE, folders: { f1: TREE.folders.f1 } } })
    useBagOpen.setState({ ...LEFT, source: 'mine', query: '' })
    const m = await mount(createElement(BagShards))
    try {
      expect(kept().folder).toBe('f2')
      expect(names(m)).toHaveLength(3)
      useShardFolders.setState({ storage: 'memory' })
      await settled()
      expect(kept().folder).toBeNull()
      expect(shardsKeptFor(ALICE).folder).toBeNull()
      expect(names(m)).toHaveLength(3)
    } finally { await m.unmount() }
  })

  it('each identity finds its own, and a switch writes neither', () => {
    useBagOpen.setState({ ...LEFT, source: 'mine' })
    asWho(BOB)
    expect(kept()).toEqual({ source: 'mine', query: '', folder: null })
    expect(kvGet(SHARDS_KEPT_PREFIX + BOB)).toBeNull()
    useBagOpen.setState({ query: 'pole' })
    asWho(ALICE)
    expect(kept()).toEqual(LEFT)
    expect(shardsKeptFor(BOB).query).toBe('pole')
  })

  it('a record that does not read is a plain tab', () => {
    for (const bad of ['{', '7', '{"source":"x","query":4,"folder":{}}']) {
      localStorage.setItem(SHARDS_KEPT_PREFIX + BOB, bad)
      expect(shardsKeptFor(BOB)).toEqual({ source: 'mine', query: '', folder: null })
    }
  })
})
