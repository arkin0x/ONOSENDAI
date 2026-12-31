/**
 * hornetRecipe.ts - what the Cyber Hornet is built of (lib/ships/shipDef.ts HORNET): the owner's pick of 2026-12-31
 * ("the blueprint looks great": proposal 1, onosendai/cyber-hornet-2026-12-29/blueprint/), with its heart a Well Core 2
 * (owner, 2026-12-31: "my rule from 12-22 was only for the starter ships. bigger ships will definitely require more
 * resources. lets do Well Core 2"; lib/gravityWell/wellCore.ts).
 *
 * 48 blocks, 3 wide, 4 high and 11 long, mirrored left to right, plus ONE COLOR SLOT: the hub of the rear hoop. A rare
 * block set there makes the bike that block's color for good (lib/ships/hornet/palette.ts HORNET_COLOURS); the hub left
 * empty makes it Hornet yellow. So 49 blocks at most.
 *
 * Two Darkglass hoops, 3 by 3 and 1 wide, each with an open hub, on the center line at the nose and the tail; between
 * them a Chromeblade frame, three wide only at the tank; the Well Core under the tank, sealed by Chromeblade left, right
 * and above and by Coil ahead, behind and below (the turbine); on the top layer a Lens headlight over the front hoop, two
 * Darkglass of visor, and at the tail a Chromeblade fan each side of the Thruster. The layers go from the ground up;
 * each lists its rows from the nose to the tail, and a row reads left to right. One way round, as every ship's.
 *
 * As with the flares, nothing in the matcher takes "any block": there is one exact recipe per colorway (nine: the empty
 * hub and the eight rare blocks), each its own Hornet (shipDef.ts HORNET_KINDS), and one guide for the blueprint's
 * picture with the unknown block (255) in the slot, never matched against.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { WELL_CORE_2 } from '../gravityWell/wellCore'
import { CHROMEBLADE, COIL, DARKGLASS, LENS, THRUSTER } from '../materials/materialRecipes'
import { HORNET_COLOURS } from './hornet/palette'

/** The guide's slot: the unknown block, never placed, standing for "a rare block of your choice, or none" (flareRecipe.ts ANY_BLOCK). */
export const HORNET_ANY_RARE = 255
/** No block in the slot: Hornet yellow. */
export const HORNET_NO_BLOCK = 0

const HORNET_KEY: Record<string, number> = { B: CHROMEBLADE, G: DARKGLASS, C: COIL, L: LENS, T: THRUSTER, O: WELL_CORE_2 }
const E = '...', HOOP = '.G.', SPINE = '.B.'
const HORNET_LAYERS: readonly (readonly string[])[] = [
  // y0 the ground: both hoops touch down; the keel, with the turbine's lower Coil under the core
  [HOOP, HOOP, HOOP, E, SPINE, '.C.', SPINE, E, HOOP, HOOP, HOOP],
  // y1 the widest: the open front hub, the frame, a Coil ahead of and behind the core in its Chromeblade shell, the
  // swingarm, and the color slot (R) in the rear hub
  [HOOP, E, HOOP, SPINE, 'BCB', 'BOB', 'BCB', SPINE, HOOP, '.R.', HOOP],
  // y2 the hoop tops, the head, the tank over the core, the tail spine
  [HOOP, HOOP, HOOP, SPINE, 'BBB', 'BBB', SPINE, SPINE, HOOP, HOOP, HOOP],
  // y3 the Lens headlight, two Darkglass of visor, the tank's crest, a fan each side of the Thruster
  [E, E, '.L.', HOOP, HOOP, SPINE, E, E, E, 'B.B', 'BTB'],
]

/** The color slot's cell: the rear hoop's hub. */
export const HORNET_SLOT_AT: readonly [number, number, number] = [1, 1, 9]
/** The Well Core's cell: under the tank. */
export const HORNET_CORE_AT: readonly [number, number, number] = [1, 1, 5]

/** The build with `slot` in the rear hub (0 leaves it empty). */
function cells(slot: number): Array<{ at: [number, number, number]; id: number }> {
  return HORNET_LAYERS.flatMap((rows, y) => rows.flatMap((row, z) => [...row].flatMap((ch, x) => {
    const id = ch === 'R' ? slot : ch === '.' ? 0 : HORNET_KEY[ch]
    return id ? [{ at: [x, y, z] as [number, number, number], id }] : []
  })))
}

/** The guide shown on the blueprint: the unknown block in the slot. Never matched against. */
export const HORNET_BUILD: Arrangement = arrangementFrom(cells(HORNET_ANY_RARE))!

/** The blocks that set a color, from the Hornet's own table: Glowcore 42, Gibsonite 43, Relic 192, Voidpearl 193, Auroric 194, Chronite 195, Singularity core 196, Genesis 197. */
export const HORNET_SLOT_BLOCKS: readonly number[] = Object.keys(HORNET_COLOURS).map(Number).sort((a, b) => a - b)

/** The exact recipe of the Hornet of `block` (HORNET_NO_BLOCK for the yellow one). */
export function hornetRecipeOf(block: number): Arrangement {
  return arrangementFrom(cells(block))!
}

/** Every Hornet recipe, by slot block: nine, the yellow one first. */
export const HORNET_RECIPES: ReadonlyMap<number, Arrangement> = new Map([HORNET_NO_BLOCK, ...HORNET_SLOT_BLOCKS].map((b) => [b, hornetRecipeOf(b)]))

/** The blocks the recipe needs besides the one of your choice: 48. */
export const HORNET_NEEDS: Readonly<Record<number, number>> = { [CHROMEBLADE]: 24, [DARKGLASS]: 18, [COIL]: 3, [LENS]: 1, [THRUSTER]: 1, [WELL_CORE_2]: 1 }
