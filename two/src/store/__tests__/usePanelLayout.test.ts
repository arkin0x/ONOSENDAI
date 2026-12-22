/**
 * usePanelLayout.test.ts: the menu's saved layout (arkinox, 2026-10-10: fold
 * a panel to its title line, drag folded panels into a new order, and keep
 * both across a refresh with no flash).
 *
 * The pure parts first: the reorder arithmetic, merging a saved layout with
 * the defaults, the fold toggle. Then the store over a fake localStorage: a
 * page load is a fresh copy of the module over the same storage, so what
 * survives a refresh is checked by loading the module again.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_ORDER, LAYOUT_VERSION, PANEL_IDS, PANEL_LAYOUT_KEY, RIGHT_TOP, columnOf, menuOf20261124, tutorialWrote, defaultOrder, isPanelId, mergeOrder, moveBefore, normalizeLayout, toggleCollapsed,
  type PanelId, type PanelOrder,
} from '../usePanelLayout'
import { CONTROL, foldsAt, type ElementLike } from '../../hud/PanelSlot'

const mem = new Map<string, string>()
const working = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, String(v)) },
  removeItem: (k: string) => { mem.delete(k) },
  clear: () => { mem.clear() },
}
const broken = {
  getItem: () => { throw new Error('SecurityError: storage is disabled') },
  setItem: () => { throw new Error('QuotaExceededError') },
  removeItem: () => { throw new Error('SecurityError') },
  clear: () => { throw new Error('SecurityError') },
}
const g = globalThis as { localStorage?: unknown }

type Mod = typeof import('../usePanelLayout')
async function load(): Promise<Mod['usePanelLayout']> {
  vi.resetModules()
  return (await import('../usePanelLayout')).usePanelLayout
}

/** A saved layout as the store writes it. */
function saved(order: PanelOrder, collapsed: Partial<Record<PanelId, boolean>> = {}): void {
  mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ order, collapsed }))
}


/**
 * A left column as a load merges it. MINING came after CREATE from 2026-11-27 until it moved into the Bag's CODEX
 * (2026-12-14), and BADGES after ITEMS on 2026-12-19 until it moved into the Bag the same day: nothing is added for either now.
 */
const plusMining = (left: readonly PanelId[]): PanelId[] => [...left]

describe('the default order', () => {
  it('leads with IDENTITY, then ITEMS right under it (owner, 2026-11-15), every panel once, in one column', () => {
    // GAMES right under ITEMS (owner, 2026-11-13), then the rest of 2026-11-11's lead: AGENTS, AVATARS, CREATE.
    expect(DEFAULT_ORDER.left).toEqual(['identity', 'items', 'games', 'agents', 'avatars', 'create', 'hidden', 'discovered', 'targets', 'links'])
    // The right column (owner, 2026-11-24): TUTORIAL, POSITION, SCALE (MODES gone 2026-12-03) on top, the rest in their old
    // order, DEREZZ last of all: the foot of the right column, which a phone stacks under the left.
    expect(DEFAULT_ORDER.right).toEqual(['tutorial', 'position', 'scale', 'viewat', 'proof', 'cloud', 'chain', 'hyperspace', 'view', 'legend', 'controls', 'relays', 'derezz'])
    expect(new Set(PANEL_IDS).size).toBe(PANEL_IDS.length)
    expect(PANEL_IDS).toHaveLength(23)
  })

  it('a fresh key (nothing saved) opens on IDENTITY first and ITEMS second', () => {
    expect(normalizeLayout(null).order.left.slice(0, 2)).toEqual(['identity', 'items'])
    expect(mergeOrder(undefined).left.slice(0, 2)).toEqual(['identity', 'items'])
  })

  it('comes as a fresh copy each time', () => {
    const a = defaultOrder()
    a.left.push('relays')
    expect(defaultOrder().left).not.toContain('relays')
  })
})

describe('moveBefore', () => {
  const order = (): PanelOrder => ({ left: ['identity', 'hidden', 'discovered'], right: ['scale', 'position', 'proof'] })

  it('moves a panel up its own column', () => {
    expect(moveBefore(order(), 'discovered', 'identity', 'left').left).toEqual(['discovered', 'identity', 'hidden'])
  })

  it('moves a panel down its own column, before a later one', () => {
    expect(moveBefore(order(), 'identity', 'discovered', 'left').left).toEqual(['hidden', 'identity', 'discovered'])
  })

  it('appends when before is null', () => {
    expect(moveBefore(order(), 'identity', null, 'left').left).toEqual(['hidden', 'discovered', 'identity'])
  })

  it('moves a panel to the other column, before the panel named or at its end', () => {
    const across = moveBefore(order(), 'hidden', 'position', 'right')
    expect(across).toEqual({ left: ['identity', 'discovered'], right: ['scale', 'hidden', 'position', 'proof'] })
    const last = moveBefore(order(), 'hidden', null, 'right')
    expect(last).toEqual({ left: ['identity', 'discovered'], right: ['scale', 'position', 'proof', 'hidden'] })
  })

  it('appends when the panel named is not in that column', () => {
    expect(moveBefore(order(), 'identity', 'position', 'left').left).toEqual(['hidden', 'discovered', 'identity'])
  })

  it('hands back the same object when nothing would change', () => {
    const o = order()
    expect(moveBefore(o, 'hidden', 'hidden', 'left')).toBe(o)
    expect(moveBefore(o, 'hidden', 'discovered', 'left')).toBe(o)
    expect(moveBefore(o, 'identity', 'hidden', 'left')).toBe(o)
    expect(moveBefore(o, 'discovered', null, 'left')).toBe(o)
    expect(moveBefore(o, 'proof', null, 'right')).toBe(o)
  })

  it('leaves the order it was given alone', () => {
    const o = order()
    moveBefore(o, 'discovered', 'identity', 'left')
    expect(o).toEqual(order())
  })

  it('columnOf says where a panel is', () => {
    expect(columnOf(order(), 'hidden')).toBe('left')
    expect(columnOf(order(), 'proof')).toBe('right')
    expect(columnOf(order(), 'relays')).toBeNull()
  })
})

describe('mergeOrder: a saved order against the defaults', () => {
  it('keeps a complete saved order as it is', () => {
    const o: PanelOrder = { left: ['links', 'identity', 'agents', 'hidden', 'discovered', 'items', 'games', 'create', 'avatars', 'targets', 'scale'], right: ['position', 'viewat', 'proof', 'cloud', 'chain', 'hyperspace', 'view', 'legend', 'controls', 'derezz', 'relays', 'tutorial'] }
    expect(mergeOrder(o)).toEqual(o)
  })

  it('drops MINING from a saved order, every other place kept: it moved into the Bag\'s CODEX (owner, 2026-12-14)', () => {
    const left = ['links', 'identity', 'agents', 'hidden', 'discovered', 'items', 'games', 'create', 'mining', 'avatars', 'targets', 'scale']
    const right = ['position', 'viewat', 'proof', 'cloud', 'chain', 'hyperspace', 'view', 'legend', 'controls', 'derezz', 'relays', 'tutorial']
    expect(mergeOrder({ left, right })).toEqual({ left: left.filter((id) => id !== 'mining') as PanelId[], right })
    expect(isPanelId('mining')).toBe(false)
  })

  it('drops BADGES from a saved order, every other place kept: it moved into the Bag (owner, 2026-12-19)', () => {
    const left = ['identity', 'items', 'badges', 'games', 'agents', 'avatars', 'create', 'hidden', 'discovered', 'targets', 'links']
    const right = [...DEFAULT_ORDER.right]
    expect(mergeOrder({ left, right })).toEqual({ left: left.filter((id) => id !== 'badges') as PanelId[], right })
    expect(isPanelId('badges')).toBe(false)
    // Folded too: the fold is forgotten with it.
    expect(normalizeLayout({ v: LAYOUT_VERSION, order: { left, right }, collapsed: { badges: true, legend: true } }).collapsed).toEqual({ legend: true })
  })

  it('puts a panel the saved order lacks at its default place', () => {
    const o = defaultOrder()
    o.right = o.right.filter((id) => id !== 'view')
    expect(mergeOrder(o).right).toEqual(DEFAULT_ORDER.right)
    o.left = o.left.filter((id) => id !== 'identity')
    expect(mergeOrder(o).left).toEqual(DEFAULT_ORDER.left)
  })

  it('puts a missing panel after the nearest default neighbor above it that is still in its column', () => {
    // view is missing; its default neighbor hyperspace moved to the left, so it goes after chain.
    const o = defaultOrder()
    o.right = o.right.filter((id) => id !== 'view' && id !== 'hyperspace')
    o.left.push('hyperspace')
    expect(mergeOrder(o).right).toEqual(['tutorial', 'position', 'scale', 'viewat', 'proof', 'cloud', 'chain', 'view', 'legend', 'controls', 'relays', 'derezz'])
  })

  it('puts a missing panel at the top of its column when nothing above it in the defaults is there', () => {
    const o = defaultOrder()
    o.right = o.right.filter((id) => id !== 'tutorial')
    o.right.reverse()
    expect(mergeOrder(o).right[0]).toBe('tutorial')
  })

  it('keeps two missing panels in their default order', () => {
    const o = defaultOrder()
    o.right = o.right.filter((id) => id !== 'view' && id !== 'legend')
    expect(mergeOrder(o).right).toEqual(DEFAULT_ORDER.right)
  })

  it('drops an id the app no longer has', () => {
    const o = defaultOrder() as unknown as { left: string[]; right: string[] }
    o.left.splice(2, 0, 'secrets')
    o.right.push('')
    expect(mergeOrder(o)).toEqual(defaultOrder())
  })

  it('keeps the first mention of an id that appears twice', () => {
    const o = defaultOrder()
    o.right.push('identity')
    expect(mergeOrder(o)).toEqual(defaultOrder())
    const o2 = defaultOrder()
    o2.left.unshift('relays')
    expect(mergeOrder(o2).left[0]).toBe('relays')
    expect(mergeOrder(o2).right).not.toContain('relays')
  })

  it('reads anything that is not two arrays as nothing saved', () => {
    expect(mergeOrder(null)).toEqual(defaultOrder())
    expect(mergeOrder(undefined)).toEqual(defaultOrder())
    expect(mergeOrder('left')).toEqual(defaultOrder())
    expect(mergeOrder({ left: 'identity', right: 7 })).toEqual(defaultOrder())
    expect(mergeOrder({ left: [{ id: 'identity' }], right: [null] })).toEqual(defaultOrder())
  })

  it('an empty saved order is the defaults', () => {
    expect(mergeOrder({ left: [], right: [] })).toEqual(defaultOrder())
  })
})

/**
 * The View panel came on 2026-11-03 under the id `viewat`, because `view`
 * was already saved for the panel now titled Settings. Every saved layout
 * before it is one of these.
 */
describe('a layout saved before the View panel (viewat)', () => {
  /** The defaults as they were the day before: no viewat. */
  const before = (): { left: string[]; right: string[] } => ({
    left: ['identity', 'agents', 'hidden', 'discovered', 'items', 'create', 'avatars', 'targets', 'links'],
    right: ['scale', 'position', 'proof', 'cloud', 'chain', 'hyperspace', 'view', 'legend', 'controls', 'derezz', 'relays', 'tutorial'],
  })

  it('loads with the View panel under SCALE in the new right column, and Settings (view) where it was', () => {
    const { order } = normalizeLayout({ order: before() })
    expect(order.right).toEqual(DEFAULT_ORDER.right)
    // GAMES came later still (a layout saved before GAMES: below).
    expect(order.left.filter((id) => id !== 'games')).toEqual(before().left)
  })

  it('with Position dragged to the left column, Position goes back to the head of the right column', () => {
    const o = before()
    o.right = o.right.filter((id) => id !== 'position')
    o.left.push('position')
    const { order } = normalizeLayout({ order: o })
    expect(order.left).not.toContain('position')
    expect(order.right.slice(0, RIGHT_TOP.length + 1)).toEqual([...RIGHT_TOP, 'viewat'])
  })

  it('keeps a fold saved on Settings (view) on Settings, and the View panel opens', async () => {
    mem.clear()
    g.localStorage = working
    mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ order: before(), collapsed: { view: true, position: true } }))
    const S = await load()
    expect(S.getState().order.right.slice(1, 4)).toEqual(['position', 'scale', 'viewat'])
    expect(S.getState().order.right.indexOf('view')).toBe(S.getState().order.right.indexOf('hyperspace') + 1)
    expect(S.getState().collapsed).toEqual({ view: true, position: true })
    expect(S.getState().collapsed.viewat).toBeUndefined()
  })
})

describe('toggleCollapsed', () => {
  it('folds an open panel and unfolds a folded one, keeping no entry for the open ones', () => {
    const folded = toggleCollapsed({}, 'hidden')
    expect(folded).toEqual({ hidden: true })
    expect(toggleCollapsed(folded, 'hidden')).toEqual({})
    expect(toggleCollapsed(folded, 'relays')).toEqual({ hidden: true, relays: true })
  })

  it('leaves the record it was given alone', () => {
    const c = { hidden: true }
    toggleCollapsed(c, 'hidden')
    expect(c).toEqual({ hidden: true })
  })
})

describe('normalizeLayout', () => {
  it('keeps folds for known panels only, and only true ones', () => {
    const l = normalizeLayout({ order: defaultOrder(), collapsed: { hidden: true, secrets: true, relays: false, view: 'yes' } })
    expect(l.collapsed).toEqual({ hidden: true })
  })

  it('reads junk as the defaults, open', () => {
    expect(normalizeLayout(null)).toEqual({ order: defaultOrder(), collapsed: {} })
    expect(normalizeLayout(42)).toEqual({ order: defaultOrder(), collapsed: {} })
    expect(normalizeLayout({ collapsed: [] })).toEqual({ order: defaultOrder(), collapsed: {} })
  })
})

describe('foldsAt: a tap on the title line', () => {
  /** A fake element: what it matches, and its parent. */
  const el = (matches: string[], parentElement: ElementLike | null = null): ElementLike => ({
    parentElement,
    matches: (sel: string) => sel === CONTROL && matches.includes('control'),
  })

  it('folds from the line, from the title and from a plain tag in it', () => {
    const head = el([])
    const h2 = el([], head)
    const tag = el([], head)
    const tagText = el([], tag)
    expect(foldsAt(head, head)).toBe(true)
    expect(foldsAt(h2, head)).toBe(true)
    expect(foldsAt(tag, head)).toBe(true)
    expect(foldsAt(tagText, head)).toBe(true)
  })

  it('does not fold from a control in the line, nor from inside one', () => {
    const head = el([])
    const button = el(['control'], head)
    const icon = el([], button)
    expect(foldsAt(button, head)).toBe(false)
    expect(foldsAt(icon, head)).toBe(false)
  })

  it('folds from the title although the title is a button to the keyboard (the first run in a browser missed this)', () => {
    const head = el([])
    const title = el(['control'], head)
    const titleText = el([], title)
    expect(foldsAt(title, head, title)).toBe(true)
    expect(foldsAt(titleText, head, title)).toBe(true)
    // Another control with the same role is still a control.
    const other = el(['control'], head)
    expect(foldsAt(other, head, title)).toBe(false)
  })

  it('does not fold from the body of the panel, or with no line to fold', () => {
    const section = el([])
    const head = el([], section)
    const body = el([], section)
    expect(foldsAt(body, head)).toBe(false)
    expect(foldsAt(section, head)).toBe(false)
    expect(foldsAt(head, null)).toBe(false)
    expect(foldsAt(null, head)).toBe(false)
  })

  it('names the controls a header can hold', () => {
    for (const c of ['button', 'a', 'input', 'label', 'select', 'textarea', '[role=switch]', '[role=button]', '[data-no-collapse]']) {
      expect(CONTROL.split(', ')).toContain(c)
    }
  })
})

describe('the store over localStorage', () => {
  beforeEach(() => { mem.clear(); g.localStorage = working })
  afterEach(() => { g.localStorage = working })

  it('starts as the defaults, open, with nothing saved', async () => {
    const S = await load()
    expect(S.getState().order).toEqual(defaultOrder())
    expect(S.getState().collapsed).toEqual({})
  })

  it('has the saved layout the moment the module loads', async () => {
    const order = moveBefore(defaultOrder(), 'relays', 'identity', 'left')
    saved(order, { hidden: true })
    const S = await load()
    expect(S.getState().order).toEqual(order)
    expect(S.getState().collapsed).toEqual({ hidden: true })
  })

  it('writes a fold at once, and the next load has it', async () => {
    const S = await load()
    S.getState().toggle('avatars')
    expect(JSON.parse(mem.get(PANEL_LAYOUT_KEY)!)).toEqual({ v: LAYOUT_VERSION, order: defaultOrder(), collapsed: { avatars: true } })
    expect((await load()).getState().collapsed).toEqual({ avatars: true })
    S.getState().toggle('avatars')
    expect(JSON.parse(mem.get(PANEL_LAYOUT_KEY)!).collapsed).toEqual({})
  })

  it('writes a move at once, and the next load has it', async () => {
    const S = await load()
    S.getState().move('legend', 'identity', 'left')
    const want = moveBefore(defaultOrder(), 'legend', 'identity', 'left')
    expect(S.getState().order).toEqual(want)
    expect(JSON.parse(mem.get(PANEL_LAYOUT_KEY)!).order).toEqual(want)
    expect((await load()).getState().order).toEqual(want)
  })

  it('a move that changes nothing writes nothing', async () => {
    const S = await load()
    const before = S.getState()
    S.getState().move('hidden', 'discovered', 'left')
    expect(S.getState()).toBe(before)
    expect(mem.has(PANEL_LAYOUT_KEY)).toBe(false)
  })

  it('a saved layout from before a panel existed gets the panel in its default place; one naming a panel that is gone drops it', async () => {
    const order = defaultOrder() as unknown as { left: string[]; right: string[] }
    order.right = order.right.filter((id) => id !== 'derezz')
    order.left.push('secrets')
    mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ order, collapsed: { secrets: true, items: true } }))
    const S = await load()
    expect(S.getState().order).toEqual(defaultOrder())
    expect(S.getState().collapsed).toEqual({ items: true })
  })

  it('junk in storage reads as the defaults', async () => {
    mem.set(PANEL_LAYOUT_KEY, '{not json')
    expect((await load()).getState().order).toEqual(defaultOrder())
    mem.set(PANEL_LAYOUT_KEY, '"a string"')
    expect((await load()).getState().order).toEqual(defaultOrder())
  })

  it('storage that throws is the defaults, and a fold still works for the page', async () => {
    g.localStorage = broken
    const S = await load()
    expect(S.getState().order).toEqual(defaultOrder())
    expect(() => S.getState().toggle('hidden')).not.toThrow()
    expect(S.getState().collapsed).toEqual({ hidden: true })
    expect(() => S.getState().move('hidden', null, 'right')).not.toThrow()
    expect(S.getState().order.right).toContain('hidden')
  })

  it('no storage at all is the defaults', async () => {
    delete g.localStorage
    const S = await load()
    expect(S.getState().order).toEqual(defaultOrder())
    expect(() => S.getState().toggle('hidden')).not.toThrow()
  })
})

describe('a layout saved before the TUTORIAL panel (item 17)', () => {
  it('gets TUTORIAL at the head of the right column (MODES, above it once, is gone)', () => {
    const o = defaultOrder()
    o.right = o.right.filter((id) => id !== 'tutorial')
    expect(mergeOrder(o).right.slice(0, 2)).toEqual(['tutorial', 'position'])
    expect(mergeOrder(o).left).not.toContain('tutorial')
  })
})

/**
 * The right column's new head and foot (owner, 2026-11-24: "make the MODES
 * panel the top panel on the righthand side of the menu ... DEREZZ should be
 * at the very bottom"). A layout saved before is moved to it once.
 */
describe('a layout saved before 2026-11-24 (the right column\'s new head and foot)', () => {
  /** The right column's default the day before. */
  const oldRight: PanelId[] = ['scale', 'position', 'viewat', 'proof', 'cloud', 'chain', 'hyperspace', 'view', 'legend', 'modes' as PanelId, 'controls', 'derezz', 'relays', 'tutorial']

  beforeEach(() => { mem.clear(); g.localStorage = working })

  it('the old default right column, saved by a fold, loads as the new one, the fold kept', async () => {
    mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ v: 2, order: { left: defaultOrder().left, right: oldRight }, collapsed: { legend: true } }))
    const S = await load()
    expect(S.getState().order).toEqual(defaultOrder())
    expect(S.getState().collapsed).toEqual({ legend: true })
  })

  it('TUTORIAL, POSITION and SCALE head the right column (MODES gone, 2026-12-03) and DEREZZ is last, wherever they were kept; every other place is kept', () => {
    const left: PanelId[] = ['derezz', 'identity', 'items', 'games', 'agents', 'avatars', 'create', 'hidden', 'discovered', 'targets', 'links', 'scale']
    const right: PanelId[] = ['relays', 'legend', 'tutorial', 'viewat', 'proof', 'position', 'cloud', 'chain', 'modes' as PanelId, 'hyperspace', 'view', 'controls']
    const { order } = normalizeLayout({ v: 2, order: { left, right } })
    expect(order.left).toEqual(['identity', 'items', 'games', 'agents', 'avatars', 'create', 'hidden', 'discovered', 'targets', 'links'])
    expect(order.right).toEqual(['tutorial', 'position', 'scale', 'relays', 'legend', 'viewat', 'proof', 'cloud', 'chain', 'hyperspace', 'view', 'controls', 'derezz'])
    expect(menuOf20261124(order)).toEqual(order)
  })

  it('once: a layout saved since is the player\'s, TUTORIAL dragged down or not', async () => {
    const S = await load()
    S.getState().move('tutorial', null, 'right')
    expect(JSON.parse(mem.get(PANEL_LAYOUT_KEY)!).v).toBe(LAYOUT_VERSION)
    expect((await load()).getState().order.right.at(-1)).toBe('tutorial')
  })
})

describe('a layout saved before the GAMES panel (owner, 2026-11-13)', () => {
  const before = (): PanelOrder => {
    const o = defaultOrder()
    o.left = o.left.filter((id) => id !== 'games')
    return o
  }

  it('gets GAMES right under ITEMS, every other saved place kept', () => {
    const merged = mergeOrder(before())
    expect(merged).toEqual(defaultOrder())
    expect(merged.left.slice(1, 3)).toEqual(['items', 'games'])
  })

  it('follows ITEMS wherever it was dragged in the left column', () => {
    const o = before()
    o.left = ['links', 'items', 'identity', 'agents', 'avatars', 'create', 'hidden', 'discovered', 'targets']
    expect(mergeOrder(o).left).toEqual(['links', 'items', 'games', 'identity', 'agents', 'avatars', 'create', 'hidden', 'discovered', 'targets'])
    expect(mergeOrder(o).right).toEqual(o.right)
  })

  it('with ITEMS dragged to the right column, stays in the left under the nearest panel above ITEMS there', () => {
    const o = before()
    o.left = o.left.filter((id) => id !== 'items')
    o.right.push('items')
    const merged = mergeOrder(o)
    expect(merged.left.slice(0, 4)).toEqual(['identity', 'games', 'agents', 'avatars'])
    expect(merged.right).toEqual(o.right)
  })
})

/**
 * From 2026-11-11 to 2026-11-15 the tutorial's inventory and build steps
 * moved ITEMS to the top of the menu and saved it as the player's order, so
 * a fresh key on that device opened on ITEMS over IDENTITY (owner,
 * 2026-11-15). That exact order, from a layout saved before the fix, goes back
 * to the default; anything a player changed is kept.
 */
describe('the order the tutorial wrote (2026-11-11 to 2026-11-15)', () => {
  /** The left column's default each day the tutorial ran, and what its ITEMS-to-the-top move saved from it. */
  const days: PanelId[][] = [
    ['identity', 'agents', 'hidden', 'discovered', 'items', 'create', 'avatars', 'targets', 'links'],
    ['identity', 'agents', 'avatars', 'items', 'create', 'hidden', 'discovered', 'targets', 'links'],
    ['identity', 'agents', 'avatars', 'items', 'games', 'create', 'hidden', 'discovered', 'targets', 'links'],
  ]
  const wrote = (day: PanelId[]): PanelId[] => ['items', ...day.filter((id) => id !== 'items')]
  const right = (): PanelId[] => [...DEFAULT_ORDER.right]

  beforeEach(() => { mem.clear(); g.localStorage = working })

  it('is told by its exact shape: ITEMS first, the rest that day\'s default', () => {
    for (const day of days) expect(tutorialWrote(mergeOrder({ left: wrote(day), right: right() }).left), day.join()).toBe(true)
    // The defaults themselves, and the new one, are not it.
    for (const day of days) expect(tutorialWrote(mergeOrder({ left: day, right: right() }).left)).toBe(false)
    expect(tutorialWrote(defaultOrder().left)).toBe(false)
  })

  it('is told on a device that saved an older order before the tutorial ran under a later default', () => {
    // Saved before #677 (a fold), the tutorial run after GAMES came: GAMES went in after ITEMS, then ITEMS was lifted.
    expect(tutorialWrote(mergeOrder({ left: ['items', 'identity', 'agents', 'hidden', 'discovered', 'games', 'create', 'avatars', 'targets', 'links'], right: right() }).left)).toBe(true)
    // Saved before AGENTS (2026-10-10), the tutorial run on 2026-11-12: AGENTS went in after IDENTITY, then ITEMS was lifted.
    expect(tutorialWrote(mergeOrder({ left: ['items', 'identity', 'agents', 'hidden', 'discovered', 'create', 'avatars', 'targets', 'links'], right: right() }).left)).toBe(true)
    // The first run's order, a reload under GAMES (GAMES after ITEMS) and a fold saving it.
    expect(tutorialWrote(mergeOrder({ left: ['items', 'games', 'identity', 'agents', 'hidden', 'discovered', 'create', 'avatars', 'targets', 'links'], right: right() }).left)).toBe(true)
  })

  it('goes back to the default on load (IDENTITY first, ITEMS second), folds and the right column kept', async () => {
    for (const day of days) {
      const customRight = moveBefore({ left: [], right: right() }, 'relays', 'scale', 'right').right
      mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ order: { left: wrote(day), right: customRight }, collapsed: { avatars: true } }))
      const S = await load()
      expect(S.getState().order.left, day.join()).toEqual(defaultOrder().left)
      expect(S.getState().order.left.slice(0, 2)).toEqual(['identity', 'items'])
      // The right column moved to its new head and foot once (2026-11-24), the player's other places kept.
      expect(S.getState().order.right).toEqual(menuOf20261124({ left: [], right: customRight }).right)
      expect(S.getState().collapsed).toEqual({ avatars: true })
    }
  })

  it('keeps a custom saved order: any other change in the left column, ITEMS first or not', async () => {
    const custom: PanelId[][] = [
      // ITEMS first, but the player also dragged LINKS up.
      ['items', 'links', 'identity', 'agents', 'avatars', 'games', 'create', 'hidden', 'discovered', 'targets'],
      // ITEMS first, a left panel dragged to the right column.
      ['items', 'identity', 'agents', 'avatars', 'games', 'create', 'hidden', 'discovered', 'targets'],
      // IDENTITY moved down, ITEMS left alone.
      ['agents', 'avatars', 'identity', 'items', 'games', 'create', 'hidden', 'discovered', 'targets', 'links'],
    ]
    for (const left of custom) {
      const r = left.includes('links') ? right() : [...right(), 'links' as PanelId]
      mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ order: { left, right: r }, collapsed: {} }))
      const S = await load()
      expect(S.getState().order, left.join()).toEqual({ left: plusMining(left), right: menuOf20261124({ left: [], right: r }).right })
    }
  })

  it('a saved order from the old default (a fold saved it, nothing moved) is kept as it was', async () => {
    mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ order: { left: days[2], right: right() }, collapsed: { hidden: true } }))
    expect((await load()).getState().order.left).toEqual(plusMining(days[2]))
  })

  it('a layout saved by any later version is the player\'s too', async () => {
    mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ v: LAYOUT_VERSION + 1, order: { left: wrote(days[2]), right: right() }, collapsed: {} }))
    expect((await load()).getState().order.left).toEqual(plusMining(wrote(days[2])))
  })

  it('a layout saved since the fix is the player\'s, ITEMS first or not', async () => {
    mem.set(PANEL_LAYOUT_KEY, JSON.stringify({ v: LAYOUT_VERSION, order: { left: wrote(days[2]), right: right() }, collapsed: {} }))
    expect((await load()).getState().order.left).toEqual(plusMining(wrote(days[2])))
    // A player who drags ITEMS to the top now keeps it across a reload.
    mem.clear()
    const S = await load()
    S.getState().move('items', 'identity', 'left')
    expect(JSON.parse(mem.get(PANEL_LAYOUT_KEY)!).v).toBe(LAYOUT_VERSION)
    expect((await load()).getState().order.left[0]).toBe('items')
  })
})

describe('MODES is gone (owner, 2026-12-03: "There is only MAIN and VIEW")', () => {
  it('no MODES panel by default, and a saved order naming it loses it on read', () => {
    expect((DEFAULT_ORDER.right as readonly string[]).includes('modes')).toBe(false)
    expect((PANEL_IDS as readonly string[]).includes('modes')).toBe(false)
    const right = ['modes', ...DEFAULT_ORDER.right]
    expect(mergeOrder({ left: [...DEFAULT_ORDER.left], right }).right).toEqual([...DEFAULT_ORDER.right])
  })
})
