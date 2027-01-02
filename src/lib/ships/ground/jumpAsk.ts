/**
 * jumpAsk.ts - JUMP pressed, as the ride hears it (scene/trackRide.ts; owner, 2027-01-01: "JUMP stops working after a
 * while"). JUMP in a ground vehicle's seat is the walk's own press (store/useWalk.ts press 'up' under gravity), but the
 * bike used to leap only when the walker's own jump began: a walker still in the air from the last jump, refused a
 * jump (not standing, a move waiting for walls), or left behind the bike meant the press did nothing, and it stayed
 * dead until the walker caught up. Every press is counted here first, whatever the walker does with it, and the ride
 * takes the bike off the deck for each one it has not seen.
 */

/** Presses of JUMP so far (under gravity, at your own head). */
export const jumpAsk = { n: 0 }

/** JUMP pressed. */
export function askJump(): void {
  jumpAsk.n++
}
