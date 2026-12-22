/**
 * still.ts - whether the player is truly still: nothing touched and nothing moving for STILL_MS. Work that may hold up a
 * frame (scene/ships/ShipsAhead.tsx) is done only then, and is over as soon as it is not so.
 */

import { shipFlight } from '../../lib/ships/flight'
import { walkFall } from '../../lib/walkEye'
import { fluidFeetFalling, fluidMotion } from '../../store/walkFluid'
import { useWalk } from '../../store/useWalk'
import { heldNow } from '../../store/walkHold'
import { walkInputOpen } from '../../store/walkInput'
import { wellHold } from '../../store/wellHold'

/** Nothing touched and nothing moving for this long, ms. */
export const STILL_MS = 2000

/** Slower than this is standing: a glide that is nearly over, gibsons a second. */
const CREEP = 0.02

/** You are walking, falling, flying or pulled along, or the world is under a menu, a dialog, the workshop or TV. */
export function busyNow(): boolean {
  if (typeof document !== 'undefined' && document.hidden) return true
  if (!walkInputOpen(true)) return true
  const h = heldNow()
  if (h.fwd !== 0 || h.strafe !== 0 || h.vert !== 0) return true
  if (useWalk.getState().falling || walkFall.active || fluidFeetFalling() || wellHold.active) return true
  if (shipFlight.seated && (shipFlight.speed > CREEP || shipFlight.asked > 0 || shipFlight.burn > 0)) return true
  const v = fluidMotion().velocity
  return Math.hypot(v.x, v.y, v.z) > CREEP
}

export interface Stillness {
  /** Something was touched just now. */
  touch(): void
  /** A finger or a button went down, or came up: held, it is touching all along. */
  down(id: number): void
  up(id: number): void
  /** Still, and for STILL_MS. Asked often: what moves is only seen when it is asked. */
  still(): boolean
}

export function makeStillness(now: () => number = () => performance.now(), busy: () => boolean = busyNow): Stillness {
  let since = now()
  const held = new Set<number>()
  const touch = (): void => { since = now() }
  return {
    touch,
    down: (id) => { held.add(id); touch() },
    up: (id) => { held.delete(id); touch() },
    still: () => {
      if (held.size > 0 || busy()) { touch(); return false }
      return now() - since >= STILL_MS
    },
  }
}
