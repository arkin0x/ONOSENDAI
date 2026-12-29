/**
 * ammoCan.ts - the Ammo Can (Brawler slice 3, coordinator's call 2026-12-29, the owner may change it;
 * onosendai/ships/SHIP-CAPABILITIES.md "the ammo can recipe and the rounds per can"): a crafted item that holds
 * AMMO_CAN_ROUNDS gatling rounds (`gatling_round`).
 *
 * | What | Value | Whose call |
 * |---|---|---|
 * | the recipe | six blocks of cheap, common materials, standing one block deep: four Hullplate the case, a Coil the belt feed out of its side, a Strut the handle on top | coordinator, 2026-12-29 |
 * | rounds a can | 500 | coordinator, 2026-12-29 |
 * | its blueprint | the game's own, due once you own a ship whose WEAPON has FIRE (made, or a preview's grant) | coordinator, 2026-12-29 |
 * | using one | none to press: in a seat with FIRE, a can opens by itself the moment the rounds run out (useTerrain.ts spendRounds) | builder, 2026-12-29: the simpler of the brief's two |
 *
 * OBJECTS LIVE IN BAGS: a can is an item in the bag, a count like the missiles, never an object of its own. SYNC FROM
 * DAY ONE: the count is synced as `ammo_can` (lib/inventoryRecord.ts AMMO_CAN), the rounds a can opens into as
 * `gatling_round`, the spend and the gain in one change.
 *
 * Its model is ammoCanModel.ts; the sound of a can opening is a PLACEHOLDER (sound/ammoCanSound.ts canLoaded).
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { COIL, HULLPLATE, STRUT } from '../materials/materialRecipes'

/** Rounds in one can. */
export const AMMO_CAN_ROUNDS = 500
/** Its blueprint's card id in BLUEPRINTS: one per identity. */
export const AMMO_CAN_CARD_ID = 'game:ammo-can'
/** What it is called. */
export const AMMO_CAN_NAME = 'Ammo Can'
/** How many one compile makes. */
export const AMMO_CAN_COUNT = 1

const KEY: Record<string, number> = { H: HULLPLATE, C: COIL, S: STRUT }
/** Its layers from the ground up, each one row (one block deep) read left to right. */
const LAYERS: readonly string[] = [
  'HH.',
  'HHC',
  '.S.',
]
/** The recipe: the case, the feed out of its right side, the handle over the middle. Mirrored it is no recipe. */
export const AMMO_CAN_RECIPE: Arrangement = arrangementFrom(LAYERS.flatMap((row, y) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, 0] as [number, number, number], id: KEY[ch] }]))))!
/** Its key and lookup (PBKDF2-SHA256, 500,000 rounds; checked by test against the real derivation). */
export const AMMO_CAN_KEY_HEX = '4751078d86073517f478bc92e2d03c34eeb129458ec496715ef7ed60a8d6d697'
export const AMMO_CAN_LOOKUP = '39f4030cf03d3c6c27ef2cad30c78c2701e57638f06e2245a7d1269d9f61e0a0'

/** What it does, on its card and in the bag. */
export const AMMO_CAN_WHAT = `${AMMO_CAN_ROUNDS} gatling rounds in a sealed can. In a ship with FIRE, a can opens by itself when the rounds run out.`
