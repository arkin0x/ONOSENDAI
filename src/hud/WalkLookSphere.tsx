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
 *
 * In TERRAIN the ball's picture stands under what you hold (owner, 2026-12-27: "I like the position, but I don't like
 * them being covered"): the Compiler, the Hammer or whatever is in hand is drawn over it, in the same place. The button
 * stays where it is, over everything as before, and takes the drag as ever; it only draws nothing of its own there, and
 * a copy of the ball with no touch of its own (LookBallPicture) is drawn under the hand's layers (styles.css
 * .walklook--picture).
 */

import { useCyberspace } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { usePad } from '../store/usePad'
import { sphereRadPerPx, walkLookSphereBy } from '../lib/walkLook'
import { rideLookBy, rideLookLet } from '../lib/ships/rideLook'
import { useShip } from '../store/useShip'
import { OrbitSphere } from './ui/OrbitSphere'
import { backToLatest, useMainHistory } from '../store/mainHistory'
import { useFollowView } from '../store/followView'
import { useRideFrom, useRideScreen } from '../store/rideScreen'
import { useFingerInput } from '../hooks/useFingerInput'
import { useTerrain } from '../store/useTerrain'

/** A turn of the ball: in MAIN's history it first comes back to the latest (store/mainHistory.ts), then turns as ever. */
function lookTurn(dx: number, dy: number, ballPx: number): void {
  backToLatest()
  walkLookSphereBy(dx, dy, ballPx)
}

/** A turn of the ball in a ground vehicle's seat: the view round the bike, never the bike (lib/ships/rideLook.ts). */
function rideTurn(dx: number, dy: number, ballPx: number): void {
  const k = sphereRadPerPx(ballPx)
  rideLookBy(dx * k, -dy * k)
}

/** The ball as it is drawn, touching nothing: under the hand's layers in TERRAIN, in the button's own place. */
export function LookBallPicture({ riding = false }: { riding?: boolean }): JSX.Element {
  return (
    <span className={`orbsquare walklook walklook--picture${riding ? ' is-riding' : ''}`} aria-hidden>
      <span className="benchorb benchorb--inside">
        <span className="benchorb__sub">LOOK</span>
      </span>
    </span>
  )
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
  // In TERRAIN the hand's layers are drawn over the ball's picture (LookBallPicture): after the button, so it stays the one found first.
  const under = useTerrain((s) => s.active)
  // On a ground vehicle (owner, 2026-12-31: "The look sphere does not work and I think it should when I'm on the bike").
  const riding = useShip((s) => !!s.seated?.ground)
  // A hovercraft's seat has its own LOOK, a plate of its controls' cluster (hud/HoverPads.tsx HoverLook).
  const hoverSeat = useShip((s) => !!s.seated?.ground?.hover)
  // A racer's seat has its own LOOK, a plate of its pads' cluster (hud/RacerPads.tsx RacerLook).
  const racer = useShip((s) => !!s.seated?.racerPads)
  const tag = under ? ' is-under' : ''
  if (hoverSeat && walking) return null
  if (resting && (on || (rideBehind && finger)) && padOpen) {
    const ball = <OrbitSphere className={`walklook is-riding${tag}`} square onTurn={() => {}} label="LOOK" title="" ariaLabel="Look around" />
    return under ? <>{ball}<LookBallPicture riding /></> : ball
  }
  // Riding, on a touch screen, LOOK is always there, in the saddle as behind (owner, 2026-12-31).
  if (!walking || (racer && !mainBack) || !(on || ((behind || riding) && finger)) || !padOpen) return null
  const ball = (
    <OrbitSphere
      className={`walklook${tag}`}
      square
      onTurn={riding ? rideTurn : mainBack ? lookTurn : walkLookSphereBy}
      onEnd={riding ? rideLookLet : undefined}
      label="LOOK"
      title="Drag to look around; keep dragging past the ball."
      ariaLabel="Look around. Drag to turn your view."
    />
  )
  return under ? <>{ball}<LookBallPicture /></> : ball
}
