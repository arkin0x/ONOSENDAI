/**
 * useViewTouch.ts - VIEW on a touch screen (owner, 2026-12-03: the touch
 * cursor in VIEW): a tap puts the cursor where you tap (lib/viewTap.ts), so
 * the always-open 3 by 3 cursor pad folds behind NUDGE and the two CAMERA
 * spheres go (hud/TouchControls.tsx, hud/ViewFlyButtons.tsx). A mouse keeps
 * VIEW as it was.
 *
 * `viewTouchNow` reads the stores as they stand (for the scene and the page's
 * tap); `useViewTouch` re-renders when the answer changes (for the HUD).
 */

import { samePosition, useCyberspace } from '../store/useCyberspace'
import { alignTo, type Position } from '../lib/space'
import { moveStepOf } from '../lib/buildCursor'
import { useBuilder } from '../store/useBuilder'
import { useScan } from '../store/useScan'
import { useRegion } from '../store/useRegion'
import { tvIsOn } from '../store/tvOn'
import { takeEarthTap, takeViewTap, viewTapOn } from '../lib/viewTap'
import { viewHyperspace } from '../store/useHyperspace'
import { fingerInput, useFingerInput } from './useFingerInput'

/** Whether VIEW's touch cursor is on now (lib/viewTap.ts viewTapOn), from the stores as they stand. */
export function viewTouchNow(): boolean {
  return viewTapOn(useCyberspace.getState(), {
    finger: fingerInput(),
    building: useBuilder.getState().active,
    scanning: useScan.getState().active,
    region: useRegion.getState().active,
    tv: tvIsOn(),
  })
}

/**
 * VIEW with a finger, for the HUD: the pad behind NUDGE, no CAMERA spheres.
 * Region picking keeps VIEW's touch layout (the pad grows the region, so it is
 * NUDGE's then too); only the tap stands down for it (viewTouchNow).
 */
export function useViewTouch(): boolean {
  const finger = useFingerInput()
  const viewing = useCyberspace((s) => s.viewing() && !s.walking)
  // A placing session past the tour (store/placeSession.ts, the Builder quiet under the cards) keeps VIEW's pad, as
  // TouchControls' buildMode has it: only BUILD itself is not VIEW.
  const building = useBuilder((s) => s.active && !s.quiet)
  // SCAN is VIEW's visor (PROPOSAL-v2.md 2.2): VIEW's touch cursor and row stay while it is on.
  return finger && viewing && !building
}

/**
 * VIEW's layout, for the HUD, with a finger or a mouse (owner, 2026-12-03: "The VIEW mode menu button and everything
 * else is still a totally different layout and totally inconsistent with what I view to be the correct layout in
 * MAIN"): the bottom row on MAIN's slots (MENU, CHAT and the star left, HOP HERE, RECALL, the lit VIEW right), NUDGE
 * opening the pad's arrows and step, SCAN across from it. Only the tap that puts the cursor stays a finger's
 * (viewTouchNow); a mouse keeps its keys and its fly buttons.
 */
export function useViewDock(): boolean {
  const viewing = useCyberspace((s) => s.viewing() && !s.walking)
  // Placing in VIEW (PLACE, DEPLOY, PLACE IT, MOVE, EDIT, AGAIN: the quiet session) keeps VIEW's row (review of #1109).
  const building = useBuilder((s) => s.active && !s.quiet)
  return viewing && !building
}

/** useViewDock's answer from the stores as they stand (the page's tap, App.tsx; Z and G, hooks/useKeyboard.ts). */
export function viewDockNow(): boolean {
  const s = useCyberspace.getState()
  const b = useBuilder.getState()
  return s.viewing() && !s.walking && !(b.active && !b.quiet)
}

/**
 * The cursor to `p`, from a tap in VIEW (lib/viewTap.ts): the view's own
 * cursor and plane, as a fly's landing writes it (useCyberspace aimView), so
 * the camera follows it the way it follows a pad press. Nothing when VIEW's
 * touch cursor is off by now, or the cursor is there already.
 */
export function placeViewCursor(p: Position): boolean {
  if (!viewTouchNow()) return false
  const s = useCyberspace.getState()
  if (samePosition(p, s.cursor)) return false
  s.aimView(p, s.anchorPlane)
  return true
}

/**
 * A tap in VIEW with a finger that nothing in the scene claimed (App.tsx onSceneTap): the cursor to the cell it
 * pointed at (viewTap.pending); a tap on the globe, the place on Earth it pointed at instead, never the plane (owner,
 * 2026-12-13: "this should basically be turned off when Earth's WGS84 is part of the hit ray"), should the globe's
 * own click not have taken it (scene/ViewTapLayer.tsx liftTap).
 */
export function placeViewTap(): void {
  const p = takeViewTap()
  if (p) { placeViewCursor(p); return }
  const earth = takeEarthTap()
  if (earth && viewTouchNow()) viewHyperspace(earth.position, 0, earth.label, undefined, null)
}

/**
 * A tap on a shard or a seed in VIEW with a finger, at the cell `at`: the cursor goes there. For a shard that is the
 * cell the tap hit on its surface (scene/WorldShards.tsx tapPlaced), and the same tap offers its card on the OPEN chip;
 * for a seed it is the seed's own cell, and a tap on a seed the cursor is already on opens its card, as any tap on it
 * did before. True when the tap moved the cursor.
 */
export function shardTapMovesCursor(at: Position | null): boolean {
  if (!at || !viewTouchNow()) return false
  const s = useCyberspace.getState()
  const step = moveStepOf(s)
  if ((['x', 'y', 'z'] as const).every((a) => alignTo(s.cursor[a], step) === alignTo(at[a], step))) return false
  return placeViewCursor(at)
}
