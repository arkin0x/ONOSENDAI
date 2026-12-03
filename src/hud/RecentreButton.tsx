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
 * Shown only while a pan holds the view off the cursor (useViewPan), under
 * the compass and its plane chip, where the view menu opens (it steps aside
 * while that is open); at the top right corner itself when the compass is
 * hidden (placing a shard). Fixed in place, so nothing moves when it comes
 * and goes. A white crosshair in the house chamfer (hud/ui/chamfer.css).
 */

import { LocateFixed } from 'lucide-react'
import { useViewPan } from '../lib/viewCamera'
import { viewRig } from '../scene/ViewFly'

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
      className={high ? 'recentre chamfered recentre--high' : 'recentre chamfered'}
      title="Centre the view on the cursor again (0)"
      aria-label="Centre the view on the cursor again"
      aria-keyshortcuts="0"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); recentreView() }}
      // Enter or Space on the focused button (a press already went on pointerdown).
      onClick={(e) => { if (e.detail === 0) recentreView() }}
    >
      <LocateFixed size={20} strokeWidth={1.75} aria-hidden="true" />
    </button>
  )
}
