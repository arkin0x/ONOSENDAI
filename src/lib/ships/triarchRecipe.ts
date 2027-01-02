/**
 * triarchRecipe.ts - what TRIARCH is built of (lib/ships/shipDef.ts TRIARCH): 349 blocks, 9 wide, 8 high and 23 long,
 * mirrored, every one a crafted material but the two Singularity cores in its flank bays (the design's recipe, hand
 * checked: onosendai/ships/cruiser-design-2027-01-02/round-3/RECIPES.md). 193 Hullplate, 86 Chromeblade, 54 Coil, 5
 * Strut, 4 Thrusters (one for each exhaust), 3 Lenses (the chain gun's mouth and the two PRISM emitters), 2 Darkglass.
 *
 * A long Hullplate fuselage with a small Darkglass canopy near the nose; Struts carry the chain gun housing under the
 * chin; Chromeblade pylons reach out to three Hullplate pods at 120 degrees; Coil makes the engines and the radiators.
 * The layers go from the ground up; each lists its rows from the nose to the tail, and a row reads left to right.
 *
 * NOT A BLUEPRINT YET: a blueprint's box is at most 16 a side (lib/blueprint/format.ts MAX_SIDE, the format's own
 * limit) and this is 23 long, so it cannot be an Arrangement, has no key and no lookup, and nothing compiles into
 * TRIARCH. That is the owner's to rule (a longer box in the format, or a shorter recipe); until then this is the
 * design's block list, checked by test (its counts, its mirror, its parts' places), and the ship is held only through
 * the preview switch (triarch/flag.ts).
 */

import { CHROMEBLADE, COIL, DARKGLASS, HULLPLATE, LENS, STRUT, THRUSTER } from '../materials/materialRecipes'

/** The Singularity core (lib/terrain/blocks.ts id 196). */
const CORE = 196
const TRIARCH_KEY: Record<string, number> = { H: HULLPLATE, B: CHROMEBLADE, G: DARKGLASS, S: STRUT, C: COIL, T: THRUSTER, L: LENS, O: CORE }
const E = '.........'
const TRIARCH_LAYERS: readonly (readonly string[])[] = [
  // y0 the two lower pods, and the keel radiator between them (45 blocks)
  [E, E, E, E, E, E, E, E, E, E, E, E, E, '.H.....H.', 'HH.....HH', 'HH.....HH', 'HH.....HH', 'HH..C..HH', 'HHH.C.HHH', 'HH..C..HH', 'HH..C..HH', 'CC..C..CC', 'CT.....TC'],
  // y1 the chain gun housing on its Struts (a Lens at its mouth), the belly, the lower pylons reaching out to the pods (93 blocks)
  [E, E, E, '....L....', '....S....', '....S....', E, '....H....', '...HHH...', '...HHH...', '...HHH...', '...HHH...', '...HHH...', '.HBBHBBH.', 'HHBBHBBHH', 'HBBHHHBBH', 'HBBBCBBBH', 'HBBBCBBBH', 'HHBBCBBHH', 'HBB.C.BBH', 'HBB.C.BBH', 'CC.....CC', 'CC.....CC'],
  // y2 the long hull: the nose, the PRISM emitters (a Lens each side), the two Singularity cores in their flank bays, the tail engine (76 blocks)
  ['....H....', '...HHH...', '...HHH...', '...HSH...', '...HSH...', '..LHSHL..', '..HHHHH..', '..HHHHH..', '..HH.HH..', '..HH.HH..', '...H.H...', '...O.O...', '...B.B...', '..BB.BB..', '..BB.BB..', '..BB.BB..', '..BB.BB..', '..BB.BB..', '..BBCBB..', '...HHH...', '...HHH...', '...HTH...', E],
  // y3 the deck: the Darkglass canopy near the nose, the spine, the Coil radiators (79 blocks)
  [E, '....G....', '...HGH...', '...HHH...', '...HHH...', '...HHH...', '..HHHHH..', '..HHHHH..', '..HHHHH..', '..HHHHH..', '...HHH...', '...HHH...', '...HBH...', '...HBH...', '...HBH...', '...HBH...', '...CBC...', '..CCBCC..', '..CCBCC..', '..CCHCC..', '..CHHHC..', '..CHCHC..', E],
  // y4 the top pylon climbing off the spine (14 blocks)
  [E, E, E, E, E, E, E, E, E, E, E, E, '....B....', '....B....', '....B....', '....B....', '....B....', '....B....', '....B....', '..C.B.C..', '..C...C..', '..C...C..', E],
  // y5 the top pylon (8 blocks)
  [E, E, E, E, E, E, E, E, E, E, E, E, E, E, '....B....', '....B....', '....B....', '....B....', '....B....', '....B....', '....B....', '....H....', E],
  // y6 the top pod (21 blocks)
  [E, E, E, E, E, E, E, E, E, E, E, E, E, '....H....', '....H....', '....H....', '...HHH...', '...HHH...', '...H.H...', '...HBH...', '...HBH...', '...CCC...', '....T....'],
  // y7 the top pod's crown (13 blocks)
  [E, E, E, E, E, E, E, E, E, E, E, E, E, E, '....H....', '....H....', '....H....', '....H....', '...HHH...', '...HHH...', '....H....', '....H....', '....C....'],
]
/** Its box: wide, high, long. */
export const TRIARCH_SIZE: readonly [number, number, number] = [9, TRIARCH_LAYERS.length, 23]
/** Every block of it: its place (column, layer, row from the nose) and its kind. */
export const TRIARCH_BLOCKS: ReadonlyArray<{ at: readonly [number, number, number]; id: number }> = TRIARCH_LAYERS.flatMap((rows, y) => rows.flatMap((row, z) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, z] as const, id: TRIARCH_KEY[ch] }]))))
