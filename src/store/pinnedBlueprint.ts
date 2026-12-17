/**
 * pinnedBlueprint.ts: the one blueprint pinned from BAG > BLUEPRINTS, held to
 * hand while building (owner, 2026-12-17: "we need to be able to pin a
 * blueprint and then be able to toggle the blueprint on with an unused key";
 * brief onosendai/pinned-blueprint/BRIEF-2026-12-17.md).
 *
 * - One pin at a time: pinning another replaces it (ruled 12-17).
 * - Per identity, on this device only, never synced (ruled 12-17): a personal
 *   list (store/personalLists.ts), followed by startPersonalLists.
 * - ` (Backquote), or the button left of BAG in the bottom row, shows and hides
 *   the pinned card's EXAMINE sheet itself (hud/blueprint/PinnedBlueprint.tsx).
 * - Where the sheet was scrolled is kept while the pin stands, so closing and
 *   opening it lands exactly where it was (owner: "any scroll location should be
 *   preserved"), and so is its view, FINDER or MAKER, on your own blueprint.
 *   Memory only: a reload opens it at its start, as a finder sees it.
 * - A pinned card archived or deleted takes its pin with it.
 */

import { create } from 'zustand'
import type { SheetView } from '../hud/blueprint/ExamineSheet'
import { useBlueprints } from './useBlueprints'
import { personalList } from './personalLists'

export const PINNED_BLUEPRINT_LIST = 'pinned-blueprint'

/** Where the sheet's strip was scrolled, CSS pixels. */
export interface SheetScroll { left: number; top: number }

interface PinnedState {
  /** Whose pin this is. */
  owner: string
  /** The pinned card's rowKey (lib/blueprint/blueprintDb.ts), or '' for none. */
  rowKey: string
  /** Whether its sheet is up. */
  open: boolean
  /** Where its sheet was last scrolled; null for its start. */
  scroll: SheetScroll | null
  /** Which view its sheet was last in, FINDER or MAKER (your own blueprint's switch). */
  view: SheetView
}

export const usePinnedBlueprint = create<PinnedState>(() => ({ owner: '', rowKey: '', open: false, scroll: null, view: 'finder' }))

export const pinnedList = personalList<string>({
  name: PINNED_BLUEPRINT_LIST,
  // New with this build: no device-wide pin before it to adopt.
  legacy: () => undefined,
  clean: (raw) => (typeof raw === 'string' ? raw : ''),
  empty: '',
  // A pin or an unpin made before the stored one was read is the newer choice.
  merge: (_stored, early) => early,
  show: (rowKey, owner) => {
    const was = usePinnedBlueprint.getState()
    const same = was.owner === owner && was.rowKey === rowKey
    usePinnedBlueprint.setState({ owner, rowKey, open: same && was.open, scroll: same ? was.scroll : null, view: same ? was.view : 'finder' })
  },
})

/** Pin `rowKey`, in place of any pin before it. */
export function pinBlueprint(rowKey: string): void {
  if (!rowKey || usePinnedBlueprint.getState().rowKey === rowKey) return
  usePinnedBlueprint.setState({ rowKey, open: false, scroll: null, view: 'finder' })
  pinnedList.save(rowKey)
}

/** No pin. */
export function unpinBlueprint(): void {
  if (!usePinnedBlueprint.getState().rowKey) return
  usePinnedBlueprint.setState({ rowKey: '', open: false, scroll: null, view: 'finder' })
  pinnedList.save('')
}

/** The pinned card, while it is held and not archived; null otherwise. */
export function pinnedCardKey(): string | null {
  const { rowKey } = usePinnedBlueprint.getState()
  if (!rowKey) return null
  const card = useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)
  return card && !card.archived ? rowKey : null
}

/** The pinned sheet up or down; false when nothing is pinned, and nothing changes. */
export function togglePinned(): boolean {
  if (!pinnedCardKey()) return false
  usePinnedBlueprint.setState((s) => ({ open: !s.open }))
  return true
}

/** The pinned sheet down. */
export function closePinned(): void {
  if (usePinnedBlueprint.getState().open) usePinnedBlueprint.setState({ open: false })
}

/** Where the pinned sheet is scrolled now. */
export function keepPinnedScroll(at: SheetScroll): void {
  const was = usePinnedBlueprint.getState().scroll
  if (was && was.left === at.left && was.top === at.top) return
  usePinnedBlueprint.setState({ scroll: { left: at.left, top: at.top } })
}

/** Which view the pinned sheet is in now. */
export function keepPinnedView(view: SheetView): void {
  if (usePinnedBlueprint.getState().view !== view) usePinnedBlueprint.setState({ view })
}

/**
 * A pinned card no longer held, or archived, clears the pin: once both this
 * identity's pin and its cards are what is shown (the cards read, the same
 * identity), never from the empty list a switch shows first.
 */
function clearGone(): void {
  const pin = usePinnedBlueprint.getState()
  if (!pin.rowKey) return
  const bp = useBlueprints.getState()
  if (!bp.loadedFor || bp.loadedFor !== bp.owner || bp.owner !== pin.owner) return
  const card = bp.cards.find((c) => c.rowKey === pin.rowKey)
  if (!card || card.archived) unpinBlueprint()
}
useBlueprints.subscribe((s, prev) => { if (s.cards !== prev.cards || s.loadedFor !== prev.loadedFor) clearGone() })
usePinnedBlueprint.subscribe((s, prev) => { if (s.rowKey !== prev.rowKey || s.owner !== prev.owner) clearGone() })
