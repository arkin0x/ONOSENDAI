/**
 * menuKept.test.tsx - the workshop's MENU stays how it was left (workshop/menuKept.ts; owner, 2026-12-25: "the bag >
 * shards search/folders do a great job of staying how you left them. we need this in the workshop menu!"): the search
 * and the folders opened or folded under it, through closing MENU, leaving the workshop and a reload, each identity
 * its own; only clearing the search resets it, never Escape. Kept the way the BAG's SHARDS tab is (lib/keptAsLeft.ts).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

// Thumbnails draw through a shared WebGL stage; nothing here to draw on, and nothing to see.
vi.mock('../../hud/ShardThumb', () => ({ ShardThumb: () => null }))
// MENU's one switch needs a real page under it; it is not what is looked at here.
vi.mock('../../hud/ui/Switch', () => ({ Field: ({ children }: { children?: unknown }) => children ?? null, Switch: () => null }))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useWorkshop } from '../../store/useWorkshop'
import { useShardFolders } from '../../store/useShardFolders'
import { useCyberspace } from '../../store/useCyberspace'
import { kvGet, movesToKv } from '../../lib/kvStore'
import { escapeTop } from '../../hooks/useEscape'
import { MenuBody } from '../sheets/MenuSheet'
import { MENU_KEPT_PREFIX, menuKeptFor, showMenuKept, useMenuKept } from '../menuKept'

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
const PLAIN = { query: '', folds: { key: '', open: {} } }

const shard = (id: string, name: string, at: number) => ({ id, name, vertices: [], faces: [], mode: 'solid', unit: 0, extent: 8, updatedAt: at })
const TREE = {
  folders: { f1: { id: 'f1', name: 'afterglow-kit', parent: null, at: 1 }, f2: { id: 'f2', name: 'christmas-village', parent: null, at: 2 } },
  assign: { lamp: 'f2', pole: 'f2', lane: 'f1' }, collapsed: {}, alias: {},
}

const cls = (h: Host): string => String(h.props.className ?? '')
const names = (m: Mounted): string[] => m.all().filter((h) => cls(h) === 'workshop__pick-name').map(textOf)
const field = (m: Mounted): Host => m.all().find((h) => h.type === 'input' && h.props['aria-label'] === 'Search your shards and folders')!
const type = async (m: Mounted, text: string): Promise<void> => { (field(m).props.onChange as (e: unknown) => void)({ target: { value: text, closest: () => null } }); await settled() }
const toggles = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && cls(h) === 'sfold__toggle')
const menu = (): Promise<Mounted> => mount(createElement(MenuBody, { currentId: 'lamp', onOpen: () => {}, onImport: () => {}, importing: false, paste: { open: false, text: '' }, setPaste: () => {} }))

let before: { pubkey: string; npub: string }
beforeEach(() => {
  before = useCyberspace.getState().identity
  for (const p of [ALICE, BOB]) localStorage.removeItem(MENU_KEPT_PREFIX + p)
  asWho(ALICE)
  showMenuKept()
  useWorkshop.setState({ shards: [shard('lamp', 'Lantern', 3), shard('pole', 'Pole', 2), shard('lane', 'Lane', 1)] as never, currentId: 'lamp' })
  useShardFolders.setState({ storage: 'memory', tree: TREE })
})
afterEach(() => {
  useMenuKept.setState(PLAIN)
  useCyberspace.setState({ identity: before })
})

/** A page loaded again: a fresh copy of MENU's state and of what reads its record, over the same storage. */
async function reloaded(pubkey: string): Promise<{ query: string; folds: { key: string; open: Record<string, boolean> } }> {
  vi.resetModules()
  const { useCyberspace: cs } = await import('../../store/useCyberspace')
  cs.setState({ identity: { ...cs.getState().identity, pubkey } })
  const { useMenuKept: fresh } = await import('../menuKept')
  const { query, folds } = fresh.getState()
  return { query, folds }
}

describe('the workshop\'s MENU stays how it was left', () => {
  it('the search is still there when MENU is opened again', async () => {
    let m = await menu()
    expect(names(m)).toHaveLength(3)
    await type(m, 'lan')
    expect(names(m).sort()).toEqual(['Lane', 'Lantern'])
    await m.unmount()
    m = await menu()
    try {
      expect(field(m).props.value).toBe('lan')
      expect(names(m).sort()).toEqual(['Lane', 'Lantern'])
    } finally { await m.unmount() }
  })

  it('a folder folded under the search is still folded when MENU is opened again', async () => {
    let m = await menu()
    await type(m, 'lan')
    const open = toggles(m).filter((t) => t.props['aria-expanded'] === true)
    expect(open).toHaveLength(2)
    ;(open[0]!.props.onClick as () => void)()
    await settled()
    const shown = names(m)
    expect(shown).toHaveLength(1)
    await m.unmount()
    m = await menu()
    try {
      expect(names(m)).toEqual(shown)
      expect(toggles(m).filter((t) => t.props['aria-expanded'] === true)).toHaveLength(1)
    } finally { await m.unmount() }
  })

  it('through a reload, as typed in MENU itself', async () => {
    const m = await menu()
    await type(m, 'lan')
    await m.unmount()
    expect(movesToKv(MENU_KEPT_PREFIX + ALICE)).toBe(true)
    expect(JSON.parse(kvGet(MENU_KEPT_PREFIX + ALICE)!)).toEqual({ query: 'lan', folds: { key: '', open: {} } })
    expect(await reloaded(ALICE)).toEqual({ query: 'lan', folds: { key: '', open: {} } })
  })

  it('the folds under a search through a reload too', async () => {
    useMenuKept.setState({ query: 'lan', folds: { key: 'lan', open: { f1: false } } })
    expect(await reloaded(ALICE)).toEqual({ query: 'lan', folds: { key: 'lan', open: { f1: false } } })
  })

  it('Escape never clears the search; the clear does', async () => {
    const m = await menu()
    try {
      await type(m, 'lan')
      expect(escapeTop()).toBe(false)
      expect(useMenuKept.getState().query).toBe('lan')
      ;(m.all().find((h) => h.props['aria-label'] === 'Clear the search')!.props.onClick as () => void)()
      await settled()
      expect(menuKeptFor(ALICE).query).toBe('')
      expect(names(m)).toHaveLength(3)
    } finally { await m.unmount() }
  })

  it('each identity finds its own, and a switch writes neither', () => {
    useMenuKept.setState({ query: 'lan' })
    asWho(BOB)
    expect(useMenuKept.getState().query).toBe('')
    expect(kvGet(MENU_KEPT_PREFIX + BOB)).toBeNull()
    useMenuKept.setState({ query: 'pole' })
    asWho(ALICE)
    expect(useMenuKept.getState().query).toBe('lan')
    expect(menuKeptFor(BOB).query).toBe('pole')
  })

  it('a record that does not read is a plain MENU', () => {
    for (const bad of ['{', '7', '{"query":4,"folds":{"key":3,"open":[1]}}', '{"query":"x","folds":{"key":"x","open":{"f1":"yes"}}}']) {
      localStorage.setItem(MENU_KEPT_PREFIX + BOB, bad)
      expect(menuKeptFor(BOB).folds).toEqual({ key: '', open: {} })
    }
    localStorage.setItem(MENU_KEPT_PREFIX + BOB, '{')
    expect(menuKeptFor(BOB)).toEqual(PLAIN)
  })
})
