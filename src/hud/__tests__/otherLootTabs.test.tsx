/**
 * otherLootTabs.test.tsx: OTHER LOOT's tabs (owner, 2026-12-05: "other loot
 * modal needs a tab for each item type to keep them separate. first tab
 * should be ALL which has everything as is currently"). ALL first with
 * exactly the list as it was, then one tab per kind held with its count, none
 * for a kind with nothing; each tab lists its kind alone; Left and Right
 * switch tabs from the keyboard; the tab chosen stays while the modal is open
 * and it opens on ALL. The row itself (hud/ui/ChipTabs.tsx, buttons acting as
 * tabs) is drawn from a list, so the same row serves any list. Mounted, each store brought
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

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import type { HiddenType } from '../../lib/hidden'
import { messageInnerTemplate } from '../../lib/hidden'
import type { HeldItem } from '../../lib/inventory'
import { LOOT_KINDS, inLootTab, lootKindOf, lootTabs } from '../../lib/lootTabs'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { useShards } from '../../store/useShards'
import { escapeTop, topEscape } from '../../hooks/useEscape'
import { itemsShown, mountItemsAndBag, openBagAt, shutBag } from '../../test/bagMount'
import { ChipTabs, sidewaysBy } from '../ui/ChipTabs'
import { MIX_NOW_MS, MIX_OWNER, otherLootMix } from './fixtures/otherLootMix'

/** OTHER LOOT as v2 drew it before its tabs, with otherLootMix (fixtures/otherLootV2.modal.html): its rows, top to bottom. */
const V2_HTML = readFileSync(fileURLToPath(new URL('./fixtures/otherLootV2.modal.html', import.meta.url)), 'utf8')
const V2_ROWS = [...V2_HTML.matchAll(/data-actions-row="([0-9a-f]{64})"/g)].map((m) => m[1])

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
async function key(m: Mounted, k: string): Promise<{ prevented: boolean; stopped: boolean }> {
  let prevented = false
  let stopped = false
  ;(strip(m).props.onKeyDown as (e: unknown) => void)({ key: k, altKey: false, ctrlKey: false, metaKey: false, preventDefault: () => { prevented = true }, stopPropagation: () => { stopped = true } })
  await settled()
  return { prevented, stopped }
}

beforeEach(() => {
  me = getPublicKey(generateSecretKey())
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me } })
  useShards.setState({ discovered: {} })
  shutBag()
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
  it('opens on ALL, listing exactly the rows v2 listed before its tabs, in the same order', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(MIX_NOW_MS)
    try {
      me = MIX_OWNER
      useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me } })
      hold(otherLootMix())
      const m = await mountItemsAndBag({ open: 'loot' })
      expect(chosen(m)).toBe('ALL 11')
      expect(V2_ROWS).toHaveLength(11)
      expect(rowNames(m)).toEqual(V2_ROWS)
      await m.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('every kind gets its tab: chests, doors, DNA and blueprints as well, each listing its own rows', async () => {
    me = MIX_OWNER
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me } })
    const items = otherLootMix()
    hold(items)
    const m = await mountItemsAndBag({ open: 'loot' })
    expect(tabWords(m)).toEqual(['ALL 11', 'CHESTS 1', 'DOORS 1', 'MESSAGES 3', 'SOUNDS 1', 'SHARDS 2', 'SEEDS 1', 'DNA 1', 'BLUEPRINTS 1'])
    const shown = items.filter((it) => !it.archived).sort((a, b) => b.at - a.at)
    const named = (...names: string[]): string[] => shown.filter((it) => names.includes(it.name)).map((it) => it.id)
    for (const [tab, names] of [
      ['CHESTS 1', ['Little chest']], ['DOORS 1', ['Back door']], ['DNA 1', ['Fern DNA']], ['BLUEPRINTS 1', ['Smash crate']],
      ['MESSAGES 3', ['"deliver to the skyway court"', 'Pieces for a course of your own', 'cashuAeyJ0b2tlbiI6W119']],
      ['SHARDS 2', ['basilica-prop-candle-stand', 'Start line']], ['SOUNDS 1', ['Night Drive']], ['SEEDS 1', ['Moss seed']],
    ] as const) {
      await m.press(tab)
      expect(chosen(m)).toBe(tab)
      expect(rowNames(m), tab).toEqual(named(...names))
    }
    await m.unmount()
  })

  it('each tab lists its kind alone; zero-count kinds have no tab', async () => {
    const items = mix()
    hold(items)
    const m = await mountItemsAndBag({ open: 'loot' })
    expect(tabWords(m).some((w) => /CHESTS|DOORS|BLUEPRINTS|DNA/.test(w))).toBe(false)
    const ids = (type: HiddenType): string[] => items.filter((it) => it.type === type).sort((a, b) => b.at - a.at).map((it) => it.id)
    await m.press('SHARDS 3')
    expect(chosen(m)).toBe('SHARDS 3')
    expect(rowNames(m)).toEqual(ids('shard'))
    await m.press('MESSAGES 2')
    expect(rowNames(m)).toEqual(ids('message'))
    await m.press('SOUNDS 1')
    expect(rowNames(m)).toEqual(ids('audio'))
    await m.press('SEEDS 1')
    expect(rowNames(m)).toEqual(ids('seed'))
    await m.press('ALL 7')
    expect(rowNames(m)).toHaveLength(7)
    // The list is the tabs' panel, named by the tab chosen.
    const panel = m.all().find((h) => h.props.id === 'loot-kinds-panel')!
    expect(panel.props.role).toBe('tabpanel')
    expect(panel.props['aria-labelledby']).toBe('loot-kinds-tab-all')
    await m.unmount()
  })

  it('Left and Right switch tabs when the strip has focus, wrapping; Home and End go to the ends; other keys are left alone', async () => {
    hold(mix())
    const m = await mountItemsAndBag({ open: 'loot' })
    await key(m, 'ArrowRight')
    expect(chosen(m)).toBe('MESSAGES 2')
    await key(m, 'ArrowRight')
    expect(chosen(m)).toBe('SOUNDS 1')
    expect(rowNames(m)).toHaveLength(1)
    await key(m, 'ArrowLeft')
    await key(m, 'ArrowLeft')
    expect(chosen(m)).toBe('ALL 7')
    await key(m, 'ArrowLeft')
    expect(chosen(m)).toBe('SEEDS 1')
    await key(m, 'ArrowRight')
    expect(chosen(m)).toBe('ALL 7')
    await key(m, 'End')
    expect(chosen(m)).toBe('SEEDS 1')
    await key(m, 'Home')
    expect(chosen(m)).toBe('ALL 7')
    // Only the chosen tab is in the Tab order.
    expect(tabsOf(m).map((t) => t.props.tabIndex)).toEqual([0, -1, -1, -1, -1])
    // Escape is the modal's: the strip leaves it to go on (not prevented, not stopped), and it closes the modal as before.
    const esc = await key(m, 'Escape')
    expect(esc).toEqual({ prevented: false, stopped: false })
    expect(topEscape()?.layer).toBe('modal')
    expect(escapeTop()).toBe(true)
    await settled()
    expect(itemsShown()).toBeNull()
    expect(tabsOf(m)).toHaveLength(0)
    expect(m.all().some((h) => h.props.role === 'dialog')).toBe(false)
    await m.unmount()
  })

  it('remembers the tab while it stays open, and opens on ALL again', async () => {
    hold(mix())
    const m = await mountItemsAndBag({ open: 'loot' })
    await m.press('SHARDS 3')
    // Something else changing (a new row taken) leaves the tab as it was, with its count up to date.
    const more = taken('shard', 'Trampoline', 95)
    useInventory.setState((s) => ({ items: { ...s.items, [more.id]: more } }))
    await settled()
    expect(chosen(m)).toBe('SHARDS 4')
    expect(rowNames(m)[0]).toBe(more.id)
    shutBag()
    await settled()
    expect(tabsOf(m)).toHaveLength(0)
    openBagAt('loot')
    await settled()
    expect(chosen(m)).toBe('ALL 8')
    await m.unmount()
  })

  it('a tab whose last row goes away falls back to ALL', async () => {
    const items = mix()
    hold(items)
    const m = await mountItemsAndBag({ open: 'loot' })
    await m.press('SEEDS 1')
    const seed = items.find((it) => it.type === 'seed')!
    useInventory.setState((s) => ({ items: { ...s.items, [seed.id]: { ...seed, archived: 100 } } }))
    await settled()
    expect(tabWords(m)).toEqual(['ALL 6', 'MESSAGES 2', 'SOUNDS 1', 'SHARDS 3'])
    expect(chosen(m)).toBe('ALL 6')
    // The fallback is remembered: ARCHIVED, where the seed now is, opens on ALL, and SEEDS does not light by itself.
    await m.press(/^ARCHIVED 1$/)
    expect(tabWords(m)).toEqual(['ALL 1', 'SEEDS 1'])
    expect(chosen(m)).toBe('ALL 1')
    expect(rowNames(m)).toEqual([seed.id])
    await m.press(/^INVENTORY 6$/)
    expect(chosen(m)).toBe('ALL 6')
    await m.unmount()
  })

  it('KEY ITEMS has no kind tabs', async () => {
    hold(mix())
    const m = await mountItemsAndBag({ open: 'keys' })
    expect(tabsOf(m)).toHaveLength(0)
    await m.unmount()
  })
})

describe('ChipTabs: buttons acting as tabs, from a list', () => {
  it('draws one tab per entry with its count, the chosen one selected, and calls back with the id', async () => {
    const picked: string[] = []
    const m = await mount(createElement(ChipTabs<'a' | 'b' | 'c'>, {
      tabs: [{ id: 'a', label: 'ALL', count: 3 }, { id: 'b', label: 'BEES', count: 2 }, { id: 'c', label: 'CATS' }],
      value: 'b',
      onChange: (id) => picked.push(id),
      label: 'Animals',
      idBase: 'zoo',
    }))
    const tabs = m.all().filter((h) => h.props.role === 'tab')
    expect(tabs.map((t) => textOf(t))).toEqual(['ALL 3', 'BEES 2', 'CATS'])
    expect(tabs.map((t) => t.props['aria-selected'])).toEqual([false, true, false])
    expect(tabs.map((t) => t.props['aria-controls'])).toEqual(['zoo-panel', 'zoo-panel', 'zoo-panel'])
    expect(tabs[2].props.id).toBe('zoo-tab-c')
    expect(m.all().find((h) => h.props.role === 'tablist')!.props['aria-label']).toBe('Animals')
    // SHARDS' MINE and FEED look: the house chamfered chip, the chosen one lit. No key hint printed (owner, 2026-12-10:
    // the ← → looked like buttons and did nothing).
    expect(tabs.every((t) => String(t.props.className).split(' ').includes('bagshards__chip'))).toBe(true)
    expect(tabs.map((t) => String(t.props.className).split(' ').includes('is-on'))).toEqual([false, true, false])
    expect(m.all().some((h) => h.type === 'kbd')).toBe(false)
    await m.press('CATS')
    expect(picked).toEqual(['c'])
    await m.unmount()
  })

  it('a mouse wheel over it scrolls it sideways, in pixels, lines or pages; never a sideways swipe, a pinch, or a strip that fits', () => {
    const wide = { scrollWidth: 600, clientWidth: 300 }
    const turn = (deltaY: number, more: Partial<WheelEvent> = {}) => ({ deltaX: 0, deltaY, deltaMode: 0, ctrlKey: false, ...more })
    expect(sidewaysBy(turn(100), wide)).toBe(100)
    expect(sidewaysBy(turn(-40), wide)).toBe(-40)
    expect(sidewaysBy(turn(3, { deltaMode: 1 }), wide)).toBe(48)
    expect(sidewaysBy(turn(1, { deltaMode: 2 }), wide)).toBe(300)
    expect(sidewaysBy(turn(10, { deltaX: 30 }), wide)).toBeNull()
    expect(sidewaysBy(turn(100, { ctrlKey: true }), wide)).toBeNull()
    expect(sidewaysBy(turn(100), { scrollWidth: 300, clientWidth: 300 })).toBeNull()
  })
})
