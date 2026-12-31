/**
 * mossCatch.ts - Mossweave catches you (owner, rulings of 2026-12-25): the
 * rule, as numbers, with nothing of the walk in it (store/mossCaught.ts reads
 * the walk and keeps the answer).
 *
 * Caught on a floor, this part: down stays where it was, so nothing turns.
 *
 * - Standing on Mossweave with GRAVITY on, it has you. With GRAVITY off it
 *   never does (ruling 7), nor in a ship, nor held by a gravity well.
 * - One jump comes back to the surface and you are still caught while in the
 *   air; a second jump in the air lets go at once (ruling 2).
 * - Walking off it, or off an edge into a fall, lets go.
 * - Let go by hand (a tap on CAUGHT, ruling 6), it does not take you again
 *   while you walk on at that height, so the rise of two it held you at can
 *   be climbed. It takes you again once you have come onto it anew: off the
 *   Mossweave and back, into the air and back, or up or down a step.
 * - Caught, a step climbs one block and no more (ruling 4): CAUGHT_STEP_UP.
 */

/** How high a step climbs while caught, in blocks: one, where the walk's own stair is two (store/walkStep.ts STEP_UP_MAX). */
export const CAUGHT_STEP_UP = 1n

/** What the rule keeps between frames. */
export interface CatchState {
  /** Mossweave has you. */
  caught: boolean
  /** Let go by hand and still walking where it was: not taken again until you come onto it anew. */
  released: boolean
  /** In the air since the last frame on the ground. */
  air: boolean
}

/** What a frame says about the walker. */
export interface CatchFrame {
  /** On foot at your own head with GRAVITY on: not in a ship, not held by a well, not riding. */
  able: boolean
  /** In the air: a jump or a fall. */
  air: boolean
  /** That time in the air began as a jump off the ground (not a step off an edge). */
  jumped: boolean
  /** The second jump in the air has been made. */
  doubled: boolean
  /** The block under the feet is Mossweave (asked only on the ground). */
  moss: boolean
  /** The feet stand higher or lower than on the last frame on the ground: a step was climbed or settled down. */
  stepped?: boolean
  /** That step was a drop too deep to stay caught on a wall or a ceiling (lib/materials/mossWalls.ts LET_GO_DROP): it lets go, whatever it lands on. */
  dropped?: boolean
}

export function freshCatch(): CatchState {
  return { caught: false, released: false, air: false }
}

/** One frame of the rule, written into `s`. True when `caught` changed. */
export function catchFrame(s: CatchState, f: CatchFrame): boolean {
  const was = s.caught
  if (!f.able) {
    s.caught = false
    s.released = false
    s.air = false
  } else if (f.air) {
    // The tendril: one jump off it and you are still caught; a fall, or the second jump, lets go.
    if (!f.jumped || f.doubled) s.caught = false
    s.released = false
    s.air = true
  } else {
    s.air = false
    if (!f.moss || f.dropped) {
      s.caught = false
      s.released = false
    } else {
      // A step up or down is coming onto it anew.
      if (f.stepped) s.released = false
      if (!s.released) s.caught = true
    }
  }
  return s.caught !== was
}

/** Let go by hand. True when it had you. */
export function letGo(s: CatchState): boolean {
  if (!s.caught) return false
  s.caught = false
  // In the air (a jump's tendril) there is nothing to stand off: the landing takes you again.
  s.released = !s.air
  return true
}
