/**
 * WalkLookSphere.tsx - the workshop's orbit ball, in WALK, to look around with.
 *
 * arkinox, 2026-10-23: "on the bottom left corner it may make sense to bring
 * back the sphere we have in the workshop and use it to look". It stands
 * in the bottom right column over JUMP and DOWN, where the pad stands
 * outside WALK (owner, 2026-11-14: "Movement should be on the left, and
 * look/jump should be on the right"; styles.css .orbsquare.walklook). A drag on it
 * turns your head the way a drag on the scene does (lib/walkLook.ts), but
 * further: a drag across the ball turns WALK_LOOK_SPHERE_DEG_PER_BALL on
 * every screen, so it is a real control and not only a sign that you can
 * look (arkinox, 2026-11-02). It
 * keeps turning past the ball until the finger lifts, and the whole square
 * around the ball takes the press (hud/ui/OrbitSphere.tsx). A drag on the
 * scene still looks too. A tap does nothing.
 *
 * Only in WALK, and only while the View panel's "Look sphere in WALK" is on
 * (or a finger is in VIEW behind you)
 * (the default; store/useLayers.ts). It folds away with the pad: a tap on the
 * scene that folds the controls folds LOOK too, and CONTROLS brings both back
 * (owner, 2026-11-26: "look should disappear when the controls are
 * collapsed"). It used to stay up alone, dropped into the gap JUMP and DOWN
 * left (store/usePad.ts).
 */

import { useCyberspace } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { usePad } from '../store/usePad'
import { walkLookSphereBy } from '../lib/walkLook'
import { OrbitSphere } from './ui/OrbitSphere'
import { backToLatest, useMainHistory } from '../store/mainHistory'
import { useFollowView } from '../store/followView'
import { useRideFrom, useRideScreen } from '../store/rideScreen'
import { useFingerInput } from '../hooks/useFingerInput'

/** A turn of the ball: in MAIN's history it first comes back to the latest (store/mainHistory.ts), then turns as ever. */
function lookTurn(dx: number, dy: number, ballPx: number): void {
  backToLatest()
  walkLookSphereBy(dx, dy, ballPx)
}

export function WalkLookSphere(): JSX.Element | null {
  // MAIN looking back along your chain keeps LOOK where it stood (store/mainHistory.ts).
  const mainBack = useMainHistory()
  const walking = useCyberspace((s) => s.walking) || mainBack
  const on = useLayers((s) => s.walkLookSphere)
  const padOpen = usePad((s) => s.open)
  // Behind you in VIEW a finger's drag on the scene is the way out (store/followView.ts), so LOOK is always there to turn with.
  const behind = useFollowView((s) => s.on)
  const finger = useFingerInput()
  // Mid-ride it stands at rest in its place, as the rest of GO's controls (hud/RideDock.tsx).
  const resting = useRideScreen() === 'home'
  const rideBehind = useRideFrom((s) => s.from !== 'go')
  if (resting && (on || (rideBehind && finger)) && padOpen) return <OrbitSphere className="walklook is-riding" square onTurn={() => {}} label="LOOK" title="" ariaLabel="Look around" />
  if (!walking || !(on || (behind && finger)) || !padOpen) return null
  return (
    <OrbitSphere
      className="walklook"
      square
      onTurn={mainBack ? lookTurn : walkLookSphereBy}
      label="LOOK"
      title="Drag to look around; keep dragging past the ball."
      ariaLabel="Look around. Drag to turn your view."
    />
  )
}
