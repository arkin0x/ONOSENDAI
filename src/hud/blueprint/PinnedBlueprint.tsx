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
import { closePinned, keepPinnedScroll, togglePinned, usePinnedBlueprint } from '../../store/pinnedBlueprint'
import { useBlueprints } from '../../store/useBlueprints'
import { useGame } from '../../store/useGame'
import { useWorkshop } from '../../store/useWorkshop'
import { BlueprintExamine, cardViews } from './BlueprintsModal'

/** The key that shows and hides the pinned blueprint. */
export const PINNED_KEY = 'Backquote'

/** What the ` key does: the sheet up, or down with the mouse taken back as I closing the bag does. */
export function pinnedByKey(): boolean {
  if (usePinnedBlueprint.getState().open) { closeAndRecapture(closePinned); return true }
  return togglePinned()
}

/**
 * ` anywhere but in a field (CHAT's box, a search, any input): never with a modifier, never held down to repeat, and
 * not over the workshop's bench or a game, which answer their own keys. Nothing pinned, and it is left alone.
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
  // Read once as it opens: where it was scrolled when it was last put away.
  const at = usePinnedBlueprint.getState().scroll
  return <BlueprintExamine key={rowKey} card={card} views={views} onClose={closePinned} keep={{ at, save: keepPinnedScroll }} />
}
