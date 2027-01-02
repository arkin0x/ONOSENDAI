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
 * recipe and blueprint work as they will once it is out. Never on the production host.
 */

import { shipGranted } from './shipGrant'
import { HORNET_COLOURS, hornetKindId } from './hornet/palette'

/** The Sailfin, the starter ship: out. */
export const SAILFIN_RELEASED: boolean = true
/** The Skiff, the one that is found: off until it has its hiding place. */
export const SKIFF_RELEASED: boolean = false
/** The Brawler, the third ship: out, its blueprint the game's own like the Sailfin's (owner, 2026-12-28). */
export const BRAWLER_RELEASED: boolean = true

/** The Cyber Hornet (owner, 2026-12-29): out, with its eight colorways (owner: "ship the hornet when it's ready"). */
export const HORNET_RELEASED: boolean = true

// Each of the Hornet's colorways (shipDef.ts HORNET_PAINTED) is out when the Hornet is.
const RELEASED: Readonly<Record<string, boolean>> = {
  sailfin: SAILFIN_RELEASED, skiff: SKIFF_RELEASED, brawler: BRAWLER_RELEASED, hornet: HORNET_RELEASED,
  // UNDERTOW: a preview only (undertow/flag.ts), never out until the owner rules it.
  undertow: false,
  // APSIS and NOCTURNE: previews with UNDERTOW (the same `?undertow=1`), never out until the owner rules them.
  apsis: false,
  nocturne: false,
  ...Object.fromEntries(Object.keys(HORNET_COLOURS).map((b) => [hornetKindId(Number(b)), HORNET_RELEASED])),
}
let forTest: Record<string, boolean> = {}

/** Whether this kind is out for everyone. */
export const shipReleased = (id: string): boolean => (Object.hasOwn(forTest, id) ? forTest[id] : Object.hasOwn(RELEASED, id) && RELEASED[id])

/** Whether this kind's recipe and blueprint work on this page: it is out, or this device holds the grant. */
export const shipOpen = (id: string): boolean => shipReleased(id) || shipGranted()

/** For tests: a kind's word as given; with no id, every word as written again. */
export function setShipReleasedForTest(id?: string, on = true): void {
  if (id === undefined) forTest = {}; else forTest = { ...forTest, [id]: on }
}
