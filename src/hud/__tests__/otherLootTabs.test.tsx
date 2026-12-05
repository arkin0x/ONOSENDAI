/**
 * otherLootTabs.test.tsx: OTHER LOOT's tabs (owner, 2026-12-05: "other loot
 * modal needs a tab for each item type to keep them separate. first tab
 * should be ALL which has everything as is currently"). ALL first with
 * exactly the list as it was, then one tab per kind held with its count, none
 * for a kind with nothing; each tab lists its kind alone; Left and Right
 * switch tabs from the keyboard; the tab chosen stays while the modal is open
 * and it opens on ALL. The tab strip itself (hud/ui/TabStrip.tsx) is drawn
 * from a list, so the same strip serves any list. Mounted, each store brought
 * up to date first.
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { createElement } from 'react'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import type { HiddenType } from '../../lib/hidden'
import { messageInnerTemplate } from '../../lib/hidden'
import { splitPanels, type HeldItem } from '../../lib/inventory'
import { LOOT_KINDS, inLootTab, lootKindOf, lootTabs } from '../../lib/lootTabs'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { useShards } from '../../store/useShards'
import { InventoryPanel, useItemsModal } from '../InventoryPanel'
import { TabStrip } from '../ui/TabStrip'

const at = { x: 1n, y: 2n, z: 3n }
const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
let me = ''

/** A row taken out of a chest: its kind, its name, held at `held` (unix seconds). */
function taken(type: HiddenType, name: string, held: number, extra: Partial<HeldItem> = {}): HeldItem {
  const ev = finalizeEvent(messageInnerTemplate(`${name} text`, at, 0, held), generateSecretKey()) as NostrEvent
  return { rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type, name, event: ev, author: ev.pubkey, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Wind Chest' }, at: held, ...(type === 'message' ? { text: `${name} text` } : {}), ...extra }
}

/** The mix on the owner's screen: messages, shards, a sound, a seed, newest first by `held`. */
function mix(): HeldItem[] {
  return [
    taken('message', 'deliver to the skyway court', 90),
    taken('shard', 'basilica-prop-candle-stand', 80),
    taken('shard', 'Start line', 70),
    taken('message', 'Pieces for a course of your own', 60),
    taken('shard', 'Platform 4', 50),
    taken('audio', 'Night Drive', 40),
    taken('seed', 'Moss seed', 30),
  ]
}

function hold(items: HeldItem[]): void {
  useInventory.setState({ owner: me, items: Object.fromEntries(items.map((it) => [it.id, it])), storage: 'memory' })
}

const tabsOf = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && h.props.role === 'tab' && String(h.props.id ?? '').startsWith('loot-kinds-tab-'))
const tabWords = (m: Mounted): string[] => tabsOf(m).map((t) => textOf(t))
const chosen = (m: Mounted): string => textOf(tabsOf(m).find((t) => t.props['aria-selected'] === true)!)
const rowNames = (m: Mounted): string[] => m.all().filter((h) => h.type === 'li' && h.props['data-actions-row'] !== undefined).map((h) => String(h.props['data-actions-row']))
const strip = (m: Mounted): Host => m.all().find((h) => h.props.role === 'tablist' && h.props['aria-label'] === 'Kinds of loot')!
async function key(m: Mounted, k: string): Promise<{ prevented: boolean }> {
  let prevented = false
  ;(strip(m).props.onKeyDown as (e: unknown) => void)({ key: k, altKey: false, ctrlKey: false, metaKey: false, preventDefault: () => { prevented = true }, stopPropagation: () => {} })
  await settled()
  return { prevented }
}

beforeEach(() => {
  me = getPublicKey(generateSecretKey())
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me } })
  useShards.setState({ discovered: {} })
  useItemsModal.setState({ open: null, focus: null })
})

describe('lootTabs: the tabs from the rows', () => {
  it('ALL first with every row, then each kind held, in DISCOVERED NEARBY order, with its count; none for a kind with nothing', () => {
    expect(lootTabs(mix())).toEqual([
      { id: 'all', label: 'ALL', count: 7 },
      { id: 'messages', label: 'MESSAGES', count: 2 },
      { id: 'sounds', label: 'SOUNDS', count: 1 },
      { id: 'shards', label: 'SHARDS', count: 3 },
      { id: 'seeds', label: 'SEEDS', count: 1 },
    ])
  })

  it('ALL is there with nothing held', () => {
    expect(lootTabs([])).toEqual([{ id: 'all', label: 'ALL', count: 0 }])
  })

  it('every kind of OTHER LOOT has a tab of its own; a door is under DOORS, a coin under MESSAGES, DNA under DNA', () => {
    expect(LOOT_KINDS.map((k) => k.label)).toEqual(['CHESTS', 'DOORS', 'MESSAGES', 'SOUNDS', 'SHARDS', 'SEEDS', 'DNA', 'BLUEPRINTS'])
    const kinds: HiddenType[] = ['shard', 'message', 'chest', 'audio', 'seed', 'dna', 'blueprint']
    expect(kinds.map((type) => lootKindOf({ type }))).toEqual(['shards', 'messages', 'chests', 'sounds', 'seeds', 'dna', 'blueprints'])
    expect(lootKindOf({ type: 'chest', event: { tags: [['door', '3']] } })).toBe('doors')
    expect(lootKindOf({ type: 'message', text: 'cashuAeyJ0b2tlbiI6W119' } as { type: string })).toBe('messages')
    // A key item is never OTHER LOOT: no kind tab, only ALL.
    expect(lootKindOf({ type: 'key' })).toBeNull()
  })

  it('ALL is the list itself; a kind keeps the list order and only its rows', () => {
    const list = mix()
    expect(inLootTab(list, 'all')).toBe(list)
    expect(inLootTab(list, 'shards').map((it) => it.name)).toEqual(['basilica-prop-candle-stand', 'Start line', 'Platform 4'])
    expect(inLootTab(list, 'messages').map((it) => it.name)).toEqual(['deliver to the skyway court', 'Pieces for a course of your own'])
    expect(inLootTab(list, 'chests')).toEqual([])
  })
})

describe('OTHER LOOT', () => {
  it('opens on ALL, listing exactly what OTHER LOOT listed before, in its order', async () => {
    const items = mix()
    hold(items)
    useItemsModal.setState({ open: 'loot', focus: null })
    const m = await mount(createElement(InventoryPanel))
    expect(tabWords(m)).toEqual(['ALL7', 'MESSAGES2', 'SOUNDS1', 'SHARDS3', 'SEEDS1'])
    expect(chosen(m)).toBe('ALL7')
    // Today's list: every taken row, newest first (splitPanels), as the modal had it.
    expect(rowNames(m)).toEqual(splitPanels([], items).loot.taken.map((it) => it.id))
    expect(rowNames(m)).toHaveLength(7)
    await m.unmount()
  })

  it('each tab lists its kind alone; zero-count kinds have no tab', async () => {
    const items = mix()
    hold(items)
    useItemsModal.setState({ open: 'loot', focus: null })
    const m = await mount(createElement(InventoryPanel))
    expect(tabWords(m).some((w) => /CHESTS|DOORS|BLUEPRINTS|DNA/.test(w))).toBe(false)
    const ids = (type: HiddenType): string[] => items.filter((it) => it.type === type).sort((a, b) => b.at - a.at).map((it) => it.id)
    await m.press('SHARDS3')
    expect(chosen(m)).toBe('SHARDS3')
    expect(rowNames(m)).toEqual(ids('shard'))
    await m.press('MESSAGES2')
    expect(rowNames(m)).toEqual(ids('message'))
    await m.press('SOUNDS1')
    expect(rowNames(m)).toEqual(ids('audio'))
    await m.press('SEEDS1')
    expect(rowNames(m)).toEqual(ids('seed'))
    await m.press('ALL7')
    expect(rowNames(m)).toHaveLength(7)
    // The list is the tabs' panel, named by the tab chosen.
    const panel = m.all().find((h) => h.props.id === 'loot-kinds-panel')!
    expect(panel.props.role).toBe('tabpanel')
    expect(panel.props['aria-labelledby']).toBe('loot-kinds-tab-all')
    await m.unmount()
  })

  it('Left and Right switch tabs when the strip has focus, wrapping; Home and End go to the ends; other keys are left alone', async () => {
    hold(mix())
    useItemsModal.setState({ open: 'loot', focus: null })
    const m = await mount(createElement(InventoryPanel))
    await key(m, 'ArrowRight')
    expect(chosen(m)).toBe('MESSAGES2')
    await key(m, 'ArrowRight')
    expect(chosen(m)).toBe('SOUNDS1')
    expect(rowNames(m)).toHaveLength(1)
    await key(m, 'ArrowLeft')
    await key(m, 'ArrowLeft')
    expect(chosen(m)).toBe('ALL7')
    await key(m, 'ArrowLeft')
    expect(chosen(m)).toBe('SEEDS1')
    await key(m, 'ArrowRight')
    expect(chosen(m)).toBe('ALL7')
    await key(m, 'End')
    expect(chosen(m)).toBe('SEEDS1')
    await key(m, 'Home')
    expect(chosen(m)).toBe('ALL7')
    // Escape is the modal's (it closes as before), never taken by the strip.
    expect((await key(m, 'Escape')).prevented).toBe(false)
    expect(chosen(m)).toBe('ALL7')
    // Only the chosen tab is in the Tab order.
    expect(tabsOf(m).map((t) => t.props.tabIndex)).toEqual([0, -1, -1, -1, -1])
    await m.unmount()
  })

  it('remembers the tab while it stays open, and opens on ALL again', async () => {
    hold(mix())
    useItemsModal.setState({ open: 'loot', focus: null })
    const m = await mount(createElement(InventoryPanel))
    await m.press('SHARDS3')
    // Something else changing (a new row taken) leaves the tab as it was, with its count up to date.
    const more = taken('shard', 'Trampoline', 95)
    useInventory.setState((s) => ({ items: { ...s.items, [more.id]: more } }))
    await settled()
    expect(chosen(m)).toBe('SHARDS4')
    expect(rowNames(m)[0]).toBe(more.id)
    useItemsModal.setState({ open: null, focus: null })
    await settled()
    expect(tabsOf(m)).toHaveLength(0)
    useItemsModal.setState({ open: 'loot', focus: null })
    await settled()
    expect(chosen(m)).toBe('ALL8')
    await m.unmount()
  })

  it('a tab whose last row goes away falls back to ALL', async () => {
    const items = mix()
    hold(items)
    useItemsModal.setState({ open: 'loot', focus: null })
    const m = await mount(createElement(InventoryPanel))
    await m.press('SEEDS1')
    const seed = items.find((it) => it.type === 'seed')!
    useInventory.setState((s) => ({ items: { ...s.items, [seed.id]: { ...seed, archived: 100 } } }))
    await settled()
    expect(tabWords(m)).toEqual(['ALL6', 'MESSAGES2', 'SOUNDS1', 'SHARDS3'])
    expect(chosen(m)).toBe('ALL6')
    await m.unmount()
  })

  it('KEY ITEMS has no kind tabs', async () => {
    hold(mix())
    useItemsModal.setState({ open: 'keys', focus: null })
    const m = await mount(createElement(InventoryPanel))
    expect(tabsOf(m)).toHaveLength(0)
    await m.unmount()
  })
})

describe('TabStrip: tabs from a list', () => {
  it('draws one tab per entry with its count, the chosen one selected, and calls back with the id', async () => {
    const picked: string[] = []
    const m = await mount(createElement(TabStrip<'a' | 'b' | 'c'>, {
      tabs: [{ id: 'a', label: 'ALL', count: 3 }, { id: 'b', label: 'BEES', count: 2 }, { id: 'c', label: 'CATS' }],
      value: 'b',
      onChange: (id) => picked.push(id),
      label: 'Animals',
      idBase: 'zoo',
    }))
    const tabs = m.all().filter((h) => h.props.role === 'tab')
    expect(tabs.map((t) => textOf(t))).toEqual(['ALL3', 'BEES2', 'CATS'])
    expect(tabs.map((t) => t.props['aria-selected'])).toEqual([false, true, false])
    expect(tabs.map((t) => t.props['aria-controls'])).toEqual(['zoo-panel', 'zoo-panel', 'zoo-panel'])
    expect(tabs[2].props.id).toBe('zoo-tab-c')
    expect(m.all().find((h) => h.props.role === 'tablist')!.props['aria-label']).toBe('Animals')
    // The keys, printed for a mouse (CSS shows them only with one).
    expect(m.all().some((h) => h.type === 'kbd' && textOf(h) === '←')).toBe(true)
    await m.press('CATS')
    expect(picked).toEqual(['c'])
    await m.unmount()
  })
})
