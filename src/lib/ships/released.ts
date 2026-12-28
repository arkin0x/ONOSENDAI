/**
 * released.ts - whether a kind of ship is out yet, one word each, as the materials have theirs
 * (lib/materials/released.ts).
 *
 * CLOSED IS CLOSED. Until a kind's word is true its recipe is any unknown build: the smash names nothing, warns of
 * nothing and yields nothing for it, no blueprint of it is given, listed or counted, and nothing on the page says it
 * exists. Only its record's guard stays (lib/blueprint/neverSent.ts): a hidden recipe's record never leaves the device,
 * released or not.
 *
 * And nobody owns one. A ship made of a closed kind (in the synced record, from a device where it was open) is kept
 * aside and is on no bar, in no bag and in no seat until the word is turned on (lib/terrain/terrainDb.ts shipsOpened);
 * a prize of one waits where it is (lib/blueprint/smashRun.ts). Built where only the grant opens the kind, it is the
 * grant's own ship again: nothing of it is recorded (store/useTerrain.ts gainShip).
 *
 * A preview build or localhost opened with `?ship=1` (shipGrant.ts) holds every kind to try, and there each kind's
 * recipe and blueprint work as they will once it is out. Never on the production host. The Brawler has a switch of its
 * own, `?brawler=1`, so a `?ship=1` preview is the same as it was.
 */

import { shipGrantedKind } from './shipGrant'

/** The Sailfin, the starter ship: out. */
export const SAILFIN_RELEASED: boolean = true
/** The Skiff, the one that is found: off until it has its hiding place. */
export const SKIFF_RELEASED: boolean = false
/** The Brawler, the third ship: off until how you get one is decided (onosendai/ships/SHIP-CAPABILITIES.md). */
export const BRAWLER_RELEASED: boolean = false

const RELEASED: Readonly<Record<string, boolean>> = { sailfin: SAILFIN_RELEASED, skiff: SKIFF_RELEASED, brawler: BRAWLER_RELEASED }
let forTest: Record<string, boolean> = {}

/** Whether this kind is out for everyone. */
export const shipReleased = (id: string): boolean => (Object.hasOwn(forTest, id) ? forTest[id] : Object.hasOwn(RELEASED, id) && RELEASED[id])

/** Whether this kind's recipe and blueprint work on this page: it is out, or this device holds its grant. */
export const shipOpen = (id: string): boolean => shipReleased(id) || shipGrantedKind(id)

/** For tests: a kind's word as given; with no id, every word as written again. */
export function setShipReleasedForTest(id?: string, on = true): void {
  if (id === undefined) forTest = {}; else forTest = { ...forTest, [id]: on }
}
