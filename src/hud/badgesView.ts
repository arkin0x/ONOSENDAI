/**
 * badgesView.ts - which of the Bag's two badge lists is shown (hud/BadgesPanel.tsx): BADGES, the ladder's rungs, or
 * FEATS (hud/FeatsPanel.tsx), chosen by the two headings side by side at the top (owner's coordinator, 2026-12-22:
 * FEATS under 23 rows is too far on a phone). One list at a time, each keeping its own scroll position for as long as
 * the page is open. Opens on BADGES.
 */

import { create } from 'zustand'

export type BadgesView = 'badges' | 'feats'

interface BadgesViewState {
  view: BadgesView
  /** Where each list was last scrolled to, px. */
  scroll: Record<BadgesView, number>
}

export const useBadgesView = create<BadgesViewState>(() => ({ view: 'badges', scroll: { badges: 0, feats: 0 } }))

/** Show `view`, remembering where the list on screen was scrolled to (`at`, px). */
export function showBadgesView(view: BadgesView, at?: number): void {
  const s = useBadgesView.getState()
  const scroll = at === undefined ? s.scroll : { ...s.scroll, [s.view]: Math.max(0, at) }
  if (s.view === view && scroll === s.scroll) return
  useBadgesView.setState({ view, scroll })
}

/** Keep where the list on screen is scrolled to (the Bag closing, or another tab shown). */
export function keepBadgesScroll(at: number): void {
  const s = useBadgesView.getState()
  if (s.scroll[s.view] === at) return
  useBadgesView.setState({ scroll: { ...s.scroll, [s.view]: Math.max(0, at) } })
}
