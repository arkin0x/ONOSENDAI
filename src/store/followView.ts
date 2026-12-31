/**
 * followView.ts - VIEW behind you (owner, 2026-12-21: "VIEW should open behind you always"; ships/THIRD-PERSON.md).
 *
 * VIEW has two faces (owner, 2026-12-21: "when you're in GO mode, you can tap VIEW and it will zoom out behind you, but
 * you'll keep your jump/down/movement/throttle controls. If you drag on the screen in VIEW mode, it'll change the VIEW
 * button to RECALL and hide the movement controls and show you the nudge/scan buttons; pressing RECALL it will return you
 * to the 3rd person mode and restore the VIEW button"):
 *
 * - **Behind you** (`on`): what VIEW opened from GO is. GO goes on underneath, whole: the walk, its controls, its walls,
 *   its fall, what it publishes and when. Only the picture is another: the camera stands behind you
 *   (scene/followCam.ts) and the tools rest (they are first person's). The pad's mode is still 'terrain'
 *   (store/padMode.ts currentPadMode), because that is what moves you.
 * - **Free**: VIEW as it always was (useCyberspace viewHere), once the camera leaves you (store/viewToggle.ts
 *   openFreeView). GO ends there as VIEW has always ended it, so whatever you were moving has stopped first.
 *
 * | The mode button says | A press |
 * |---|---|
 * | GO, first person | VIEW, behind you |
 * | VIEW, behind you | GO |
 * | RECALL, free | VIEW, behind you |
 *
 * Moving is GO's own, sideways too: the stick, W A S D, JUMP and DOWN step you the way you look, which is the way the
 * camera behind you looks. Turning: the captured mouse turns you, as in GO. A finger's drag on the scene is the way out,
 * so on a phone it is LOOK that turns and tilts, as it does in GO, and it is always there (hud/WalkLookSphere.tsx).
 *
 * Nothing here moves you, and nothing is published by going in, out or between them.
 *
 * Not in /demo, whose steps teach VIEW as a look at a place and still open it so. The tutorial opens a free VIEW on the place
 * a step is about, and teaches RECALL and VIEW as the way back (tutorial/mainView.ts).
 */

import { create } from 'zustand'
import { clearFollowLook } from '../lib/followLook'
import { FOLLOW_STICK, FOLLOW_ZOOM_MAX, FOLLOW_ZOOM_MIN } from '../lib/followSettings'
import { shipDrive } from '../lib/ships/drive'
import { customModesApply } from './modeOrder'
import { useCyberspace } from './useCyberspace'
import { useDemo } from './useDemo'
import { useTerrain } from './useTerrain'
import { useWalk } from './useWalk'
import { wellHold, wellWalker } from './wellHold'
import { setStickSteers, stickAgain, stickSteer } from './walkHold'

interface FollowView {
  /** VIEW is open behind you. Kept while you look back along your chain from GO, and there again when you are back. */
  on: boolean
  /** The camera is out of your avatar, so the whole of it is drawn (scene/followCam.ts writes it). */
  outside: boolean
  /** The camera drawn is not at your eye: behind you, or still on its way back (scene/Scene.tsx writes it, every frame). */
  away: boolean
}

export const useFollowView = create<FollowView>(() => ({ on: false, outside: false, away: false }))

/** The wheel's and the pinch's share of the distance (FOLLOW_DISTANCE), kept from one VIEW to the next. */
export const followZoom = { value: 1 }

/** RECALL asked: the next frame of the walk takes the camera from where it is to behind you, not through your eyes (scene/Scene.tsx). */
export const followRecall = { asked: false }

let crossings = 0
/**
 * Between GO and a free VIEW (store/viewToggle.ts openFreeView, RECALL, the way back to GO): for a moment you are in
 * neither, and what sits you down (store/useShip.ts) must not take that for leaving. All of it is one call.
 */
export function crossing<T>(f: () => T): T {
  crossings++
  try { return f() } finally { crossings--; if (crossings === 0) for (const l of [...crossed]) l() }
}
export function crossingNow(): boolean {
  return crossings > 0
}
const crossed = new Set<() => void>()
/** Hear each crossing's end. */
export function onCrossed(l: () => void): void {
  crossed.add(l)
}

/** GO, at your own head: the only place VIEW opens behind you from. */
function inGo(): boolean {
  const cs = useCyberspace.getState()
  return useTerrain.getState().active && cs.walking && cs.atHead()
}

/** Whether the camera is behind you now, and you still at the controls. */
export function following(): boolean {
  return useFollowView.getState().on && inGo()
}

/**
 * Whether GO's tools rest: PLACE, SMASH, SURVEY, LAUNCH, a mine, by key, click, tap or button. They aim through the
 * camera at the cross, so they rest for as long as it is anywhere but at your eye: behind you in VIEW, and on its way
 * back into you after, when the picture is still the one from behind.
 */
export function toolsRest(): boolean {
  return following() || (useFollowView.getState().away && useTerrain.getState().active)
}

/**
 * Whether a seat's WEAPON rests now: as the tools do, but never while VIEW is behind a ship you sit in (owner, 2026-12-28:
 * "i cant use the weapons in 3rd person"): FIRE and LAUNCH aim from the ship's nose there (scene/TerrainLayer.tsx).
 */
export function weaponsRest(): boolean {
  return toolsRest() && !(following() && shipDrive.seated)
}

/**
 * How a seat with a WEAPON aims (scene/TerrainLayer.tsx), from whether you are seated (`flying`), whether the tools
 * otherwise rest (`resting`: toolsRest, or looking back along the chain), whether VIEW is behind you (`behind`:
 * following) and whether the camera is out there now (`out`: followCam applied). 'ship': from the ship as drawn behind
 * it; 'camera': through the camera, which is at your eye; null: not at all.
 *
 * VIEW behind a ship whose camera has slid back into the cockpit for want of room (scene/followCam.ts squeezed) is still
 * VIEW behind you: the seat aims through the camera at its eye, so FIRE and LAUNCH held go on firing with no break and
 * no reset (owner, 2026-12-29, round 11: "chain gun or swarm pod will stop firing until the camera has enough room
 * again. i think it should keep going").
 */
export function seatAimOf(flying: boolean, resting: boolean, behind: boolean, out: boolean): 'ship' | 'camera' | null {
  if (!flying) return null
  if (behind) return out ? 'ship' : 'camera'
  return resting ? null : 'camera'
}

/**
 * Whether you are being carried or are in the air: on a moving object or landing the steps of one, in a jump or a fall,
 * off a gravity well's ground.
 * Letting go of you now would end it (a ride goes back to where it was boarded), so a gesture waits (viewToggle letGo).
 * Never in a ship: it lands nowhere, and letting go of it parks it where it is (store/useShip.ts).
 */
export function aloft(): boolean {
  if (shipDrive.seated) return false
  const w = useWalk.getState()
  return w.riding || w.rideHops !== 0 || w.falling || (wellHold.active && !wellWalker.grounded)
}

/** Whether VIEW pressed now opens behind you. */
export function followOffered(): boolean {
  return inGo() && customModesApply() && !useDemo.getState().active
}

/** VIEW behind you. `recalled`: from a free VIEW, whose camera comes back from where it is. Returns whether it is. */
export function openFollow(recalled = false): boolean {
  if (!followOffered()) return false
  followRecall.asked = recalled
  if (!useFollowView.getState().on) useFollowView.setState({ on: true })
  return true
}

/** Back to first person, still in GO. */
export function closeFollow(): void {
  if (useFollowView.getState().on) useFollowView.setState({ on: false })
}

/** The wheel or a pinch by `share` (over 1 is out). False when that is past the farthest VIEW stays with you. */
export function zoomFollow(share: number): boolean {
  if (!(share > 0)) return true
  const to = followZoom.value * share
  if (to > FOLLOW_ZOOM_MAX) return false
  followZoom.value = Math.max(FOLLOW_ZOOM_MIN, to)
  return true
}

/** Whether the stick's sideways push turns you now, not steps you (lib/followSettings.ts FOLLOW_STICK). */
function stickTurns(): boolean {
  return FOLLOW_STICK.turns && following()
}

/** How hard the stick steers now, -1 (left) to 1 (right): 0 but behind you with FOLLOW_STICK turning you (store/walkHold.ts stickHold). */
export function steerNow(): number {
  return stickTurns() ? stickSteer() : 0
}
setStickSteers(stickTurns)
// The stick held through a press of the mode button goes on as what it now is.
useFollowView.subscribe((s, was) => { if (s.on !== was.on) { clearFollowLook(); stickAgain() } })

// GO ended (any way at all), or the tour began: there is nobody to follow.
useTerrain.subscribe((t) => { if (!t.active) closeFollow() })
useDemo.subscribe((d) => { if (d.active) closeFollow() })
