/**
 * RecentreButton.tsx - back to the default view after a pan (arkinox,
 * 2026-12-03: "id like to keep my pan, be able to move, and maybe have a
 * button to return the view back to the default").
 *
 * A pan now stays while the cursor moves (lib/viewCamera.ts ViewOffset), so
 * this is the way back: the camera glides onto its orbit about the cursor
 * again, its angle and distance kept (ViewFly.ts viewRig.recentre). The 0 key
 * does the same on a desktop (hooks/useKeyboard.ts).
 *
 * Shown only while a pan holds the view off the cursor (useViewPan), 6px
 * under the compass, where the view menu opens (it steps aside
 * while that is open); at the top right corner itself when the compass is
 * hidden (placing a shard). Fixed in place, so nothing moves when it comes
 * and goes.
 *
 * Owner, 2027-01-02: "lock upright and recenter buttons overlapping and different sizes". It wears the face of every
 * chip under the compass (hud/CompassChip.tsx), LOCK UPRIGHT's: one small row on the HUD plate's chamfered line and
 * ground, the crosshair left of RECENTER and, with a mouse, its key (0) printed as LOCK UPRIGHT prints CTRL, as wide
 * and as tall as that chip, its right edge on the compass's. Should the two ever stand together it goes under LOCK
 * UPRIGHT, the column's 6px apart (styles.css .recentre), never on it; today they never do, as a pan is a free VIEW's
 * and LOCK UPRIGHT is only at the controls (hud/RightShipButton.tsx).
 */

import { LocateFixed } from 'lucide-react'
import { useViewPan } from '../lib/viewCamera'
import { viewRig } from '../scene/ViewFly'
import { CompassChipFace } from './CompassChip'

/** Back to the default view: what the button and the 0 key do. */
export function recentreView(): boolean {
  return viewRig.recentre()
}

export function RecentreButton({ high = false }: { high?: boolean }): JSX.Element | null {
  const panned = useViewPan((s) => s.panned)
  if (!panned) return null
  return (
    <button
      type="button"
      className={high ? 'recentre compasschip chamfered recentre--high' : 'recentre compasschip chamfered'}
      title="Recenter: back to the default view on the cursor (0)"
      aria-label="Recenter: back to the default view on the cursor"
      aria-keyshortcuts="0"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); recentreView() }}
      // Enter or Space on the focused button (a press already went on pointerdown).
      onClick={(e) => { if (e.detail === 0) recentreView() }}
    >
      <CompassChipFace icon={LocateFixed} word="RECENTER" keyName="0" />
    </button>
  )
}
