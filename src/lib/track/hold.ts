/**
 * hold.ts - what the test course's ride (lib/track/ride.ts) tells the walk and the seat while you ride it, as two plain
 * numbers, so neither has to know the course (store/walkFluid.ts holds the walk still; store/useShip.ts reads the
 * speed). LOCAL ONLY: while you ride a course this device draws, your published place stays where you sat down.
 */
export const trackHold = {
  /** On a course: the walk asks for nothing and the bike's speed is the course's. */
  on: false,
  /** How fast along the course, gibsons a second. */
  speed: 0,
}
