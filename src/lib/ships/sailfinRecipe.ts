/**
 * sailfinRecipe.ts - what the Sailfin is built of (owner, 2026-12-22; lib/ships/shipDef.ts SAILFIN): 53 blocks, every
 * one a crafted material but the Glowcore at its heart, which is its first tank of fuel. Not secret: its blueprint is the
 * game's own, shown by crafting any of these materials.
 *
 * The layers go from the ground up; each lists its rows from the nose to the tail, and a row reads left to right.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { GLOWCORE } from '../blueprint/recipes'
import { COIL, DARKGLASS, HULLPLATE, LENS, STRUT, THRUSTER } from '../materials/materialRecipes'

const SAILFIN_KEY: Record<string, number> = { H: HULLPLATE, G: DARKGLASS, S: STRUT, C: COIL, T: THRUSTER, L: LENS, O: GLOWCORE }
// Nine wide: the hull, the blade and the engines stand in the middle three columns; the wings lie on the ground layer.
const NONE = '.........', HULL = '....H....', GLASS = '....G....'
const SAILFIN_LAYERS: readonly (readonly string[])[] = [
  // The wings (owner, 2026-12-22: "the sailfin blueprint is missing the left and right wings"): seven Hullplate a side,
  // leaving the hull beside the last of the glass and sweeping back a cell a row to a tip level with the engines.
  ['....L....', HULL, HULL, HULL, HULL, GLASS, GLASS, GLASS, GLASS, '...HHH...', '..HHHHH..', '.HHHHHHH.', 'HH.CHC.HH', 'H..TST..H'],
  [NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, HULL, HULL, HULL, HULL, '...SOS...', NONE],
  [NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, HULL, HULL, HULL, '....S....', NONE],
  [NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, HULL, HULL, HULL, NONE],
  [NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, HULL, HULL],
  [NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, HULL],
]
export const SAILFIN_BUILD: Arrangement = arrangementFrom(SAILFIN_LAYERS.flatMap((rows, y) => rows.flatMap((row, z) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, z] as [number, number, number], id: SAILFIN_KEY[ch] }])))))!
