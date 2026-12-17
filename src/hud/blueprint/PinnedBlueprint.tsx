/**
 * PinnedBlueprint.tsx - the pinned blueprint's EXAMINE sheet, shown and hidden
 * with ` (Backquote) or the button left of BAG in the bottom row
 * (terrain/TerrainDock.tsx DockPinned), wherever you are: MAIN, WALK, VIEW
 * (owner, 2026-12-17: "how about ` for blueprint toggle?"; "for now just toggle
 * on and off the blueprint itself so you can see the construction").
 *
 * The sheet is EXAMINE itself (hud/blueprint/ExamineSheet.tsx), its scroll kept
 * across toggles (store/pinnedBlueprint.ts). Esc and its ✕ put it away as any
 * EXAMINE.
 */

import { useEffect } from 'react'
import { closeAndRecapture } from '../../hooks/useMouseLock'
import { modalCount } from '../../hooks/useEscape'
import { closePinned, keepPinnedScroll, keepPinnedView, togglePinned, usePinnedBlueprint } from '../../store/pinnedBlueprint'
import { useTerrain } from '../../store/useTerrain'
import { useBlueprints } from '../../store/useBlueprints'
import { useGame } from '../../store/useGame'
import { useWorkshop } from '../../store/useWorkshop'
import { BlueprintExamine, cardViews } from './BlueprintsModal'

/** The key that shows and hides the pinned blueprint. */
export const PINNED_KEY = 'Backquote'

/**
 * Whether the pinned sheet may come up now: over nothing, or over the bag alone (BAG > BLUEPRINTS is where it is
 * pinned), never over another window (another EXAMINE, a message, an action, a notice, a find). As VIEW's I asks
 * (terrain/Hotbar.tsx ViewHotbar): the modal layer and what is open with aria-modal, the bag's own sheet aside.
 */
export function pinnedMayOpen(): boolean {
  const bag = useTerrain.getState().sheet
  if (modalCount() > (bag ? 1 : 0)) return false
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return true
  return [...document.querySelectorAll('[aria-modal="true"]')].every((el) => !!el.closest?.('.terrain-sheet'))
}

/** What the ` key does: the sheet down, with the mouse taken back as I closing the bag does, or up where it may come up. */
export function pinnedByKey(): boolean {
  if (usePinnedBlueprint.getState().open) { closeAndRecapture(closePinned); return true }
  if (!pinnedMayOpen()) return false
  return togglePinned()
}

/**
 * ` anywhere but in a field (CHAT's box, a search, any input): never with a modifier, never held down to repeat, and
 * not over the workshop's bench or a game, which answer their own keys. It opens over the bag, never over another
 * window (pinnedMayOpen), and always closes its own sheet. Nothing pinned, and it is left alone.
 */
export function usePinnedKey(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return
    const down = (ev: KeyboardEvent): void => {
      if (ev.code !== PINNED_KEY || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return
      const t = ev.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (useWorkshop.getState().open || useGame.getState().session) return
      if (!usePinnedBlueprint.getState().rowKey) return
      // Another window up (not the bag): the key is that window's, and nothing opens over it.
      if (!usePinnedBlueprint.getState().open && !pinnedMayOpen()) return
      ev.preventDefault(); ev.stopImmediatePropagation()
      if (!ev.repeat) pinnedByKey()
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [])
}

/** The pinned sheet while it is up, and the key that brings it. */
export function PinnedBlueprint(): JSX.Element | null {
  usePinnedKey()
  const open = usePinnedBlueprint((s) => s.open)
  const rowKey = usePinnedBlueprint((s) => s.rowKey)
  const card = useBlueprints((s) => (rowKey ? s.cards.find((c) => c.rowKey === rowKey) : undefined))
  const views = card && !card.archived ? cardViews(card) : null
  if (!open || !card || !views) return null
  // Read once as it opens: where it was scrolled, and in which view, when it was last put away.
  const { scroll: at, view } = usePinnedBlueprint.getState()
  return <BlueprintExamine key={rowKey} card={card} views={views} onClose={closePinned} keep={{ at, save: keepPinnedScroll, view, saveView: keepPinnedView }} />
}
