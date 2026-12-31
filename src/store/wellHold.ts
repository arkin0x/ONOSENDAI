/**
 * wellHold.ts - the gravity wells' hold on the walker (DECK-0010 §8.12.6, §8.12.7): the room's field as the frame
 * reads it, the walker's body under it, its up, and whether the wells hold it now. Module state read every frame,
 * as the fall's is; nothing re-renders for it. It imports no store, so the walk (store/useWalk.ts), fluid WALK
 * (store/walkFluid.ts), the wells' store (store/useGravityWells.ts) and the rig (scene/Scene.tsx) can all read it.
 *
 * Client-only physics (§8.12.10): nothing here is published, signed or checked. The walk records where the walker
 * goes in whole-gibson steps, as every walk is recorded.
 */

import type { AxisDirection, Position } from '../lib/space'
import { WellField, vec3 } from '../lib/gravityWell/wellField'
import { wellBody, type WellBuildsHook } from '../lib/gravityWell/wellWalk'

/** The room's wells as this device applies them: one field, set by the wells' store, read by the walk. */
export const wellField = new WellField()

/**
 * Whether the wells hold the walker now (fluid WALK, gravity on, the field reaching its point): the walk then does
 * what it does with gravity off (walls alone, no falls), and the wells' own step moves it; while it stands on a face
 * (`stand`), its steps climb and settle as they do under the walk's own gravity.
 */
export const wellHold = {
  active: false,
  /** Wells pull the ship you sit in, this frame (store/shipWells.ts): never with that switched off, and never together with `active`, which is the walker's. */
  ship: false,
  /**
   * The way the pull presses the walker into the face it stands on, the ground's own down (walkFluid.ts standOn), or
   * null in the air and on a core. A step across that ground goes up a riser and down one as an ordinary step does
   * (store/walkStep.ts), whichever way the walker's up leans.
   */
  stand: null as Readonly<AxisDirection> | null,
  /** A jump pressed while the wells hold the walker: fluid WALK's (walkFluid.ts wellJumpNow). Null until it is set. */
  jump: null as (() => void) | null,
  /**
   * A fresh JUMP press in the air while the wells hold the walker: the double jump, once until the walker stands again
   * (walkFluid.ts wellDoubleJumpNow; store/walkHold.ts holdStart). True when it jumped. Null until it is set.
   */
  doubleJump: null as (() => boolean) | null,
  /**
   * Whether the wells reach the walker where it is now (fluid WALK's, walkFluid.ts wellsReachNow): the walk's gravity
   * then never turns itself off over the void (useWalk.ts gravityOffOverVoid), since the wells have a core to fall
   * onto. Null until it is set.
   */
  reaches: null as (() => boolean) | null,
  /**
   * Whether a well's field reaches where the walker is, the walk fluid just now or not (walkFluid.ts wellsReachHere):
   * asked on getting out of a ship (store/useShip.ts exitShip). Null until it is set.
   */
  reachesHere: null as (() => boolean) | null,
  /**
   * Whether the wells of the room the point is in have been read, from the relays as from this device
   * (store/useGravityWells.ts). Null until it is set: nothing reads wells, so there is nothing to wait for.
   */
  known: null as ((at: Position) => boolean) | null,
  /**
   * WALK the app opened by itself, and the walker held where it is (store/useWalk.ts Opening):
   *
   * | | A well takes it |
   * |---|---|
   * | 'still': nothing pressed yet | at its full strength, where its own pull is stronger than what is left of the world's: further out the world's would have the walker, down through a floor still loading |
   * | 'waiting': pressed, over nothing, for the wells there | at its full strength: easing in over 2 s it would only fade the world's gravity, which threw the walker down past it and out of its reach |
   * | null | as ever |
   */
  opening: null as 'still' | 'waiting' | null,
  /** The builds on wells' curved surfaces the walker meets (`?wellbuild=1`, store/wellBuilds.ts), or none. */
  builds: null as WellBuildsHook | null,
}

/**
 * The walker under the wells: its point and speed (gibsons, from the middle of its anchor gibson), whether it
 * stands, and its up in cyberspace axes (x, y, z), eased toward -G (§8.12.7). Up is world up whenever no well has
 * turned it, and eases back there when the wells let go.
 */
export const wellWalker = wellBody()

/** The way up the rig draws: the walker's up while it is turned off the world's (`turned`), in cyberspace axes. */
export const wellView = { turned: false, up: vec3(0, 1, 0) }

/** Forget the walker's state: out of WALK, or a test's start. The field is the wells' store's. */
export function resetWellHold(): void {
  wellHold.active = false
  wellHold.ship = false
  wellHold.stand = null
  const b = wellWalker
  b.p.fill(0)
  b.v.fill(0)
  b.up[0] = 0; b.up[1] = 1; b.up[2] = 0
  b.grounded = false
  b.onCore = false
  b.core = -1
  b.contact.fill(0)
  b.sliding = false
  wellView.turned = false
  wellView.up[0] = 0; wellView.up[1] = 1; wellView.up[2] = 0
}
