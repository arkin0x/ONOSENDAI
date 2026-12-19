/**
 * usePanelLayout.ts - where each menu panel sits and whether it is folded to
 * its title line (arkinox, 2026-10-10: "tap the top of any menu panel and it
 * collapses so only the top line is shown. Tap again to expand. While
 * collapsed, put a drag handle on the right side of it and let the user
 * reorder them. The order and collapsed state should be written durably so
 * refreshing the page has no flash").
 *
 * The layout is read from localStorage as this module loads, synchronously,
 * so the first render already has it: nothing async, nothing to flash. Every
 * change is written back at once. A panel the saved layout does not know (one
 * added after the layout was saved) goes to its default column at its default
 * place; an id the app no longer has is dropped.
 *
 * The priority states (BUILD or a free view, a cloud job, a ride set)
 * are not written here: Hud.tsx lays the leading panel at the top of the left
 * column while the state holds and reads this order, untouched, when it ends.
 */

import { create } from 'zustand'

export const PANEL_LAYOUT_KEY = 'onosendai:panel-layout'

export type Column = 'left' | 'right'
export const COLUMNS: readonly Column[] = ['left', 'right']

/**
 * The menu as Hud.tsx laid it out before the order could change, top to
 * bottom. AGENTS came after (arkinox, 2026-10-09, ruling 4: a panel beside
 * IDENTITY and LINKS); a saved layout that predates it gets it at its
 * default place (mergeOrder), after GAMES.
 *
 * `viewat` is the View panel (arkinox, 2026-11-02): Position's twin for the
 * place being looked at, holding VIEW A COORDINATE, RECENT and STARRED PLACES.
 * Its id is not `view` because that id is the Settings panel's, titled View
 * until the same day, and a saved order already holds it there. A saved
 * order from before has no `viewat`, so mergeOrder puts it at its default
 * place, right under Scale since 2026-11-24.
 *
 * The left column leads with IDENTITY, then ITEMS right under it (owner,
 * 2026-11-15: "The identity panel should be first (this is the default) and
 * then the items will clearly show up underneath it"), then GAMES, AGENTS,
 * AVATARS, CREATE, the rest after them in their old order (arkinox,
 * 2026-11-11). Only a first visit gets it: a saved order is kept as it was,
 * except the one the tutorial wrote (tutorialWrote, below) and the right
 * column's head and foot of 2026-11-24 (menuOf20261124, below).
 *
 * `tutorial` (feedback 2026-11-11, item 17) was the last panel of all until
 * 2026-11-24, when it went right under MODES (below).
 *
 * `games` (owner, 2026-11-13: "a game panel in the menu UI") sits right
 * under ITEMS. A saved order from before has no `games`, so mergeOrder puts
 * it right after ITEMS wherever the player keeps ITEMS in the left column
 * (after the nearest panel above ITEMS there, when ITEMS was dragged away);
 * every other saved place is kept.
 *
 * The right column leads with MODES, then TUTORIAL, POSITION and SCALE, the
 * rest in their old order after them, and DEREZZ at the very bottom (owner,
 * 2026-11-24: "make the MODES panel the top panel on the righthand side of
 * the menu. Above the Scale & View panel. rename Scale & View to Scale.
 * Move tutorial right under MODES, put POSITION under TUTORIAL, and SCALE
 * under POSITION. DEREZZ should be at the very bottom"). The right column is
 * the foot of the menu on a phone too, where the columns stack, so DEREZZ is
 * the last panel either way. A layout saved before is moved to it once
 * (RIGHT_TOP, RIGHT_LAST, menuOf20261124).
 *
 * `mining` was MINING (hud/MiningPanel.tsx; owner, 2026-11-27), right under
 * CREATE. It moved into the Bag's CODEX (owner, 2026-12-14: "the mining stats
 * panel moves into the codex, off the menu"; its STATS section, 2026-12-16): a saved order that names it
 * loses it on read (mergeOrder drops an id the defaults do not know).
 *
 * `modes` was the MODES settings panel (hud/ModesPanel.tsx, removed with it; owner, 2026-11-24). It is gone (owner, 2026-12-03:
 * "There is only MAIN and VIEW and every mode folds into these"): a saved order that names it loses it on read
 * (mergeOrder drops an id the defaults do not know), and the stored mode list (store/modeOrder.ts
 * `onosendai:modes:<pubkey>`) is left on disk untouched, just unread.
 * `tutorial` is the TUTORIAL panel (feedback 2026-11-11, item 17).
 *
 * `badges` was BADGES (hud/BadgesPanel.tsx; the milestone ladder), right after ITEMS, from 2026-12-19 until it moved
 * into the Bag the same day (owner: "badges should go in the bag modal as a badge icon button next to the codex button.
 * i dont think they should be in the menu"): a saved order that names it loses it on read (mergeOrder drops an id the
 * defaults do not know), as MINING's did.
 */
export const DEFAULT_ORDER = {
  left: ['identity', 'items', 'games', 'agents', 'avatars', 'create', 'hidden', 'discovered', 'targets', 'links'],
  right: ['tutorial', 'position', 'scale', 'viewat', 'proof', 'cloud', 'chain', 'hyperspace', 'view', 'legend', 'controls', 'relays', 'derezz'],
} as const satisfies Record<Column, readonly string[]>

export type PanelId = (typeof DEFAULT_ORDER)[Column][number]
export const PANEL_IDS: readonly PanelId[] = [...DEFAULT_ORDER.left, ...DEFAULT_ORDER.right]

export interface PanelOrder { left: PanelId[]; right: PanelId[] }
export interface PanelLayout {
  order: PanelOrder
  /** The panels folded to their title line; an unfolded panel has no entry. */
  collapsed: Partial<Record<PanelId, boolean>>
}

export function isPanelId(id: unknown): id is PanelId {
  return typeof id === 'string' && (PANEL_IDS as readonly string[]).includes(id)
}

export function defaultOrder(): PanelOrder {
  return { left: [...DEFAULT_ORDER.left], right: [...DEFAULT_ORDER.right] }
}

function same(a: readonly PanelId[], b: readonly PanelId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

/**
 * A saved order against the defaults. Known ids keep their saved column and
 * place (the first mention of an id wins, should it appear twice). An id the
 * saved order lacks goes to its default column, right after the nearest panel
 * above it in the default order that still lives in that column, or to the
 * top when none does. An id the defaults do not know is dropped. Anything
 * that is not two arrays of strings is read as nothing saved.
 */
export function mergeOrder(saved: unknown, defaults: PanelOrder = defaultOrder()): PanelOrder {
  const known = new Set<PanelId>([...defaults.left, ...defaults.right])
  const seen = new Set<PanelId>()
  const column = (list: unknown): PanelId[] => {
    if (!Array.isArray(list)) return []
    const out: PanelId[] = []
    for (const id of list) {
      if (!isPanelId(id) || !known.has(id) || seen.has(id)) continue
      seen.add(id)
      out.push(id)
    }
    return out
  }
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>
  const out: PanelOrder = { left: column(s.left), right: column(s.right) }
  for (const col of COLUMNS) {
    const wanted = defaults[col]
    wanted.forEach((id, i) => {
      if (seen.has(id)) return
      let at = 0
      for (let j = i - 1; j >= 0; j--) {
        const k = out[col].indexOf(wanted[j])
        if (k >= 0) { at = k + 1; break }
      }
      out[col].splice(at, 0, id)
      seen.add(id)
    })
  }
  return out
}

/**
 * `id` moved into `column`, just before `before`; at the end of that column
 * when `before` is null or not in it. The same object comes back when nothing
 * would change, so a caller can tell a no-op without comparing arrays.
 */
export function moveBefore(order: PanelOrder, id: PanelId, before: PanelId | null, column: Column): PanelOrder {
  if (id === before) return order
  const next: PanelOrder = {
    left: order.left.filter((p) => p !== id),
    right: order.right.filter((p) => p !== id),
  }
  const list = next[column]
  const at = before === null ? -1 : list.indexOf(before)
  list.splice(at < 0 ? list.length : at, 0, id)
  return same(order.left, next.left) && same(order.right, next.right) ? order : next
}

/** The column `id` is in, or null when the order does not hold it. */
export function columnOf(order: PanelOrder, id: PanelId): Column | null {
  return order.left.includes(id) ? 'left' : order.right.includes(id) ? 'right' : null
}

/** `id` folded if it was open, open if it was folded. An open panel has no entry. */
export function toggleCollapsed(collapsed: PanelLayout['collapsed'], id: PanelId): PanelLayout['collapsed'] {
  const next = { ...collapsed }
  if (next[id]) delete next[id]
  else next[id] = true
  return next
}

/**
 * The layout's version, written with every save. A layout with none was
 * saved before 2026-11-15, by code whose tutorial could have written ITEMS
 * to the top of the menu (tutorialWrote); one with 2 or more never was. One
 * before 3 was saved before the right column's new head and foot
 * (2026-11-24, menuOf20261124).
 */
export const LAYOUT_VERSION = 3
const FIXED_IN = 2
const RIGHT_COLUMN_IN = 3

/** The head of the right column, top down, and its foot (owner, 2026-11-24; see DEFAULT_ORDER). */
export const RIGHT_TOP: readonly PanelId[] = ['tutorial', 'position', 'scale']
export const RIGHT_LAST: PanelId = 'derezz'

/**
 * A layout saved before 2026-11-24 moved to the owner's new menu once: MODES,
 * TUTORIAL, POSITION and SCALE at the head of the right column, DEREZZ at its
 * foot, wherever they were kept; every other panel keeps its column and its
 * place among the rest. Folds are the player's, and are kept as they were.
 */
export function menuOf20261124(order: PanelOrder): PanelOrder {
  const moved = (id: PanelId): boolean => RIGHT_TOP.includes(id) || id === RIGHT_LAST
  return {
    left: order.left.filter((id) => !moved(id)),
    right: [...RIGHT_TOP, ...order.right.filter((id) => !moved(id)), RIGHT_LAST],
  }
}

/**
 * The left column's default order each day the tutorial's inventory step ran
 * (from 2026-11-11, #674, until 2026-11-15): before #677 moved AVATARS and
 * ITEMS up, after it, and after GAMES came (#726).
 */
const TUTORIAL_ERA_DEFAULTS: readonly (readonly PanelId[])[] = [
  ['identity', 'agents', 'hidden', 'discovered', 'items', 'create', 'avatars', 'targets', 'links'],
  ['identity', 'agents', 'avatars', 'items', 'create', 'hidden', 'discovered', 'targets', 'links'],
  ['identity', 'agents', 'avatars', 'items', 'games', 'create', 'hidden', 'discovered', 'targets', 'links'],
]

/**
 * What a device could have held, untouched, as the tutorial ran: nothing (a
 * day's default), a layout a fold saved under an earlier default (back to
 * the first saved layouts, before AGENTS, 2026-10-10), or one of those days.
 */
const UNTOUCHED_LEFT: readonly (readonly PanelId[])[] = [
  ['identity', 'hidden', 'discovered', 'items', 'create', 'avatars', 'targets', 'links'],
  ...TUTORIAL_ERA_DEFAULTS,
]

/** `left` merged under a left default `defaults` (the right column plays no part in where a left panel goes). */
function mergeLeft(left: readonly PanelId[], defaults: readonly PanelId[]): PanelId[] {
  return mergeOrder({ left, right: [] }, { left: [...defaults], right: [...DEFAULT_ORDER.right] }).left
}

let tutorialShapes: PanelId[][] | null = null

/**
 * Every left column the tutorial could have saved, as a load merges it now:
 * an untouched column, merged under the default of a day the tutorial ran,
 * with ITEMS lifted to the top, then merged under that day's or a later
 * day's default (a reload, and a fold saving it), then under today's.
 */
function tutorialShapesNow(): PanelId[][] {
  if (tutorialShapes) return tutorialShapes
  const out: PanelId[][] = []
  const seen = new Set<string>()
  TUTORIAL_ERA_DEFAULTS.forEach((day, d) => {
    for (const held of UNTOUCHED_LEFT) {
      const inMemory = mergeLeft(held, day)
      const lifted = ['items' as PanelId, ...inMemory.filter((id) => id !== 'items')]
      for (const later of TUTORIAL_ERA_DEFAULTS.slice(d)) {
        const now = mergeOrder({ left: mergeLeft(lifted, later), right: [] }).left
        const key = now.join()
        if (!seen.has(key)) { seen.add(key); out.push(now) }
      }
    }
  })
  return (tutorialShapes = out)
}

/**
 * Whether a left column (already merged) is the one the tutorial wrote from
 * 2026-11-11 to 2026-11-15. Its inventory and build steps moved ITEMS to the
 * top of the menu and saved that as if it were the player's order, so a
 * fresh key on that device showed ITEMS over IDENTITY ever after. What it
 * wrote is exact: ITEMS first and every other left panel in an untouched
 * default order (tutorialShapesNow). A player who dragged anything else in
 * the left column has a different column, and keeps it. The one order this
 * cannot tell apart is a player who dragged ITEMS to the top and touched
 * nothing else in that column; the version mark keeps this from ever
 * applying to a layout saved after the fix.
 */
export function tutorialWrote(left: readonly PanelId[]): boolean {
  return tutorialShapesNow().some((shape) => same(left, shape))
}

/** Whatever was saved, made into a layout: the order merged with the defaults, the folds kept for known panels only. */
export function normalizeLayout(saved: unknown): PanelLayout {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>
  const collapsed: PanelLayout['collapsed'] = {}
  if (s.collapsed && typeof s.collapsed === 'object') {
    for (const [id, folded] of Object.entries(s.collapsed as Record<string, unknown>)) {
      if (isPanelId(id) && folded === true) collapsed[id] = true
    }
  }
  let order = mergeOrder(s.order)
  // The order the tutorial wrote is the default's, not the player's: the left column goes back to the default.
  const fixed = typeof s.v === 'number' && s.v >= FIXED_IN
  if (!fixed && tutorialWrote(order.left)) order.left = defaultOrder().left
  // Saved before the right column's new head and foot: moved to them once.
  if (!(typeof s.v === 'number' && s.v >= RIGHT_COLUMN_IN)) order = menuOf20261124(order)
  return { order, collapsed }
}

/** The saved layout, read now. Storage that is missing, disabled or holding junk reads as the defaults. */
export function loadLayout(): PanelLayout {
  let saved: unknown = null
  try {
    const raw = localStorage.getItem(PANEL_LAYOUT_KEY)
    saved = raw ? JSON.parse(raw) : null
  } catch {
    saved = null
  }
  return normalizeLayout(saved)
}

export function saveLayout(layout: PanelLayout): void {
  try {
    localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify({ v: LAYOUT_VERSION, order: layout.order, collapsed: layout.collapsed }))
  } catch {
    /* private mode, or storage full: the layout lasts this page */
  }
}

interface PanelLayoutState extends PanelLayout {
  /**
   * A panel the first-arrival tutorial puts first in the menu for a while
   * (the Earth route's HYPERSPACE, owner 2026-11-13), above every priority
   * state, or null. Like those states it only rearranges what Hud.tsx draws:
   * it is never written, so the saved order is the player's untouched, and
   * clearing it (or a reload) puts the panel back where they keep it.
   */
  front: PanelId | null
  setFront: (id: PanelId | null) => void
  /** Fold `id` to its title line, or unfold it. */
  toggle: (id: PanelId) => void
  /** Put `id` in `column` before `before` (null: last). A move that changes nothing writes nothing. */
  move: (id: PanelId, before: PanelId | null, column: Column) => void
}

export const usePanelLayout = create<PanelLayoutState>((set, get) => ({
  ...loadLayout(),
  front: null,
  setFront: (id) => { if (get().front !== id) set({ front: id }) },
  toggle: (id) => {
    set({ collapsed: toggleCollapsed(get().collapsed, id) })
    saveLayout(get())
  },
  move: (id, before, column) => {
    const order = moveBefore(get().order, id, before, column)
    if (order === get().order) return
    set({ order })
    saveLayout(get())
  },
}))
