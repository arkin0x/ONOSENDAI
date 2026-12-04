/**
 * tourBuilds.ts - /demo builds nothing (owner ruling on #1128, 2026-12-04). While the tour runs, nothing is mined,
 * placed, smashed, blasted, surveyed or deployed: not a scene tap, not Q, E or F, not the hotbar's PLACE, not a
 * deploy's cards. Every one of those is refused where it would change the field or line a deploy up, so nothing
 * waits on the device for EXIT to send: EXIT turns LIVE back on for a player who was LIVE, and LIVE sends whatever
 * waits (store/terrainShare.ts liveChanged).
 *
 * A module of its own with nothing imported, as quarryHooks.ts is, so the terrain, shards and smash code can ask it
 * without loading the tour: useDemo sets it from its own `active`. The placing code (store/hotbarPlace.ts,
 * store/placeSession.ts) hands it how to stand a placement down, which useDemo runs as the tour starts and ends,
 * without importing them.
 */

let touring = false

/** Set by useDemo whenever its `active` changes. */
export function setTouring(on: boolean): void {
  touring = on
}

/** Whether the tour is running, so nothing may be built. */
export function tourBuildsNothing(): boolean {
  return touring
}

const standDowns: Array<() => void> = []

/** Add how to stand a placement under way down (a placing session, a hotbar PLACE's way home). */
export function onTourStandDown(fn: () => void): void {
  standDowns.push(fn)
}

/** Stand every placement under way down: the tour starting or ending (useDemo). One that throws stops none of the others. */
export function tourStandDown(): void {
  for (const fn of standDowns) { try { fn() } catch { /* the rest still run */ } }
}

/** The line a refused build says. */
export const TOUR_BUILDS_NOTHING = 'The tour builds nothing. Build once it ends.'
