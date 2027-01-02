/**
 * hold.ts - what the test course's ride (lib/track/ride.ts) tells the walk and the seat while you ride it, as two plain
 * numbers, so neither has to know the course (store/walkFluid.ts holds the walk still; store/useShip.ts reads the
 * speed). The course is drawn on this device only; while you ride it, the walker is set down where the bike is
 * (scene/trackRide.ts followWalker), so your published place follows you as a walk's does.
 */
export const trackHold = {
  /** On a course: the walk asks for nothing and the bike's speed is the course's. */
  on: false,
  /** How fast along the course, gibsons a second. */
  speed: 0,
  /**
   * JUMP pressed on a course while gravity wells hold the walker (store/useWalk.ts press): the course's jump, taken by
   * scene/trackRide.ts next frame, along the surface's own up. The wells' own jump and double jump are for their cores,
   * and the walk's jump (a fall that rises) never starts while they hold it, so without this a wild well reaching the
   * course took JUMP away (owner, 2027-01-02: "a wild well approached the track I was on with the Hornet; I could no
   * longer jump").
   */
  jump: false,
}
