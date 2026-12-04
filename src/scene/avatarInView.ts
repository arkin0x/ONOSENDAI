/**
 * avatarInView.ts - your avatar in VIEW (owner, 2026-12-03: "I should be able to see my avatar in VIEW mode and not a
 * 'YOU' hud pointer").
 *
 * VIEW is a driven view, as BUILD is: the scene stands on the view's cursor, not on you. Avatar.tsx draws you there at
 * your true head, as BUILD draws you (lib/buildCursor.ts avatarInBuild), in the plane you stand in and out to the
 * field's reach. While it is drawn, the YOU marker (hooks/useTargets.ts) has nothing to point at that you cannot
 * already see; past the reach, or with the view on the other plane, the marker is the way home again.
 */

import { GRID_RADIUS, placeCentre } from '../lib/space'
import { alignedOrigin, type CyberspaceState } from '../store/useCyberspace'

/** How far from the field's centre an avatar is still drawn in BUILD or VIEW, as PresenceAvatars culls. */
export const AVATAR_REACH = GRID_RADIUS * 8

/** A driven VIEW of your own (VIEW, its SCAN visor included): not history, not someone else's eyes. */
export function ownDrivenView(s: Pick<CyberspaceState, 'viewing' | 'focus' | 'spectate'>): boolean {
  return s.viewing() && s.focus?.drive === true && s.spectate === null
}

/** Whether your own avatar is drawn in your own VIEW: your plane on show, and within `reach` render cells of the field's centre. */
export function avatarDrawnInView(
  s: Pick<CyberspaceState, 'viewing' | 'focus' | 'spectate' | 'position' | 'headPlane' | 'anchor' | 'anchorPlane' | 'scaleExp' | 'axes'>,
  reach: number,
): boolean {
  if (!ownDrivenView(s) || s.headPlane !== s.anchorPlane) return false
  const at = placeCentre(s.position, alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, s.axes())
  return Math.hypot(at[0], at[1], at[2]) <= reach
}
