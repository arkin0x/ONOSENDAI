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
import { takeViewTap, viewTap, viewTapOn } from '../lib/viewTap'
import { tapScene } from '../store/usePad'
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
 * Whether a tap or a mouse's click on the scene puts VIEW's cursor now: viewTouchNow's rule, a finger or a mouse alike
 * (owner, 2026-12-18: "in VIEW mode, clicking somewhere with the mouse does not put my cursor there. it should, just
 * like tapping does"). Only the cursor: the touch layout and the finger's grid, ghost and aim stay a finger's.
 */
export function viewClickNow(): boolean {
  return viewTapOn(useCyberspace.getState(), {
    finger: true,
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
 * The cursor to `p`, from a tap or a mouse's click in VIEW (lib/viewTap.ts): the view's own
 * cursor and plane, as a fly's landing writes it (useCyberspace aimView), so
 * the camera follows it the way it follows a pad press. Nothing when VIEW's
 * tap cursor is off by now (viewClickNow), or the cursor is there already.
 */
export function placeViewCursor(p: Position): boolean {
  if (!viewClickNow()) return false
  const s = useCyberspace.getState()
  if (samePosition(p, s.cursor)) return false
  s.aimView(p, s.anchorPlane)
  return true
}

/**
 * A tap on a shard or a seed in VIEW, at the cell `at`: the cursor goes there. For a shard (`shard`) that is the cell
 * the tap hit on its surface (scene/WorldShards.tsx tapPlaced), a finger's tap or a mouse's click alike (viewClickNow),
 * and the same tap offers its card on the OPEN chip; for a seed, and anything else that is no shard, a finger's only
 * (viewTouchNow): the seed's own cell, and a tap on a seed the cursor is already on opens its card, as any tap on it
 * did before. A mouse's click on a seed opens its card at once, as ever. True when the tap moved the cursor.
 */
export function shardTapMovesCursor(at: Position | null, shard = false): boolean {
  if (!at || !(shard ? viewClickNow() : viewTouchNow())) return false
  const s = useCyberspace.getState()
  const step = moveStepOf(s)
  if ((['x', 'y', 'z'] as const).every((a) => alignTo(s.cursor[a], step) === alignTo(at[a], step))) return false
  return placeViewCursor(at)
}

/**
 * A mouse's press on the scene in VIEW (scene/ViewTapLayer.tsx): its left button starts a click (lib/viewTap.ts
 * MouseClickGesture). Any other pointer is not a mouse's: nothing.
 */
export function viewMouseDown(e: Pick<PointerEvent, 'pointerType' | 'clientX' | 'clientY' | 'button'>): void {
  if (e.pointerType === 'mouse') viewTap.mouse.down(e.clientX, e.clientY, e.button)
}

/**
 * A mouse's let-go anywhere (scene/ViewTapLayer.tsx): a click in VIEW (owner, 2026-12-18: "clicking somewhere with the
 * mouse does not put my cursor there. it should, just like tapping does") leaves the cell `aim` finds under it waiting,
 * as a finger's tap does: a shard under it has the click first (its own tap moves the cursor onto the cell it hit and
 * offers its chip), else the page's scene tap places it (viewSceneTap). A drag was the orbit's: nothing. True when a
 * cell waits.
 */
export function viewMouseUp(e: Pick<PointerEvent, 'pointerType' | 'clientX' | 'clientY' | 'button' | 'type'>, aim: (x: number, y: number) => Position | null): boolean {
  if (e.pointerType !== 'mouse') return false
  if (!viewTap.mouse.up(e.clientX, e.clientY, e.button, e.type === 'pointercancel') || !viewClickNow()) return false
  const at = aim(e.clientX, e.clientY)
  if (at) viewTap.pending = at
  return at !== null
}

/**
 * The page's tap on the scene in VIEW, once nothing on it claimed the click (App.tsx onSceneTap): the cell the tap or
 * click left waiting becomes the cursor. A finger's tap folds nothing (VIEW's row stays); a mouse's click that moved the
 * cursor still folds the CHAT where it covers the pad, as a click on the scene always did (store/usePad.ts tapScene).
 * True when the tap was VIEW's, and the page does nothing more with it.
 */
export function viewSceneTap(): boolean {
  if (viewTouchNow()) { const p = takeViewTap(); if (p) placeViewCursor(p); return true }
  if (!viewClickNow()) return false
  const p = takeViewTap()
  if (!p || !placeViewCursor(p)) return false
  tapScene(true)
  return true
}
