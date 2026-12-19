/**
 * placingLayout.ts - whether the one placing layout applies (hud/DeployBar.tsx deploybar--placing), read by the cards
 * and by the hotbar under them (terrain/TerrainDock.tsx useViewBag), so both answer alike.
 */

import { useSyncExternalStore } from 'react'

/** A phone on its side, short: the old placing dock at the left, clear of the crosshair at the centre (styles.css). */
const SHORT_SIDEWAYS = '(max-height: 522px) and (orientation: landscape)'

function sidewaysNow(): boolean {
  try { return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(SHORT_SIDEWAYS).matches } catch { return false }
}

function onSideways(change: () => void): () => void {
  let mq: MediaQueryList | null = null
  try { mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(SHORT_SIDEWAYS) : null } catch { mq = null }
  mq?.addEventListener?.('change', change)
  return () => mq?.removeEventListener?.('change', change)
}

/**
 * Whether the one placing layout applies (owner, 2026-12-09: GO and VIEW alike, the menu row gone, BAG and GO/VIEW over
 * the cards, the hotbar under them; hud/DeployBar.tsx deploybar--placing): every screen, a desktop with a mouse as a
 * touch screen (owner, 2026-12-18, of the menu row: "it was supposed to be gone"; "look at how it was and restore
 * it"), except a short one on its side, where the centred cards would cover the crosshair (review of the layout PR)
 * and the old left dock stays.
 */
export function usePlacingLayout(): boolean {
  const sideways = useSyncExternalStore(onSideways, sidewaysNow, () => false)
  return !sideways
}
