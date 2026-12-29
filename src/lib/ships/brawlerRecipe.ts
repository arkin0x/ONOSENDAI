/**
 * brawlerRecipe.ts - what the Brawler is built of (lib/ships/shipDef.ts BRAWLER): 164 blocks, 11 wide, 5 high and 12
 * long, every one a crafted material but the Singularity core at its heart (every ship but the starter Sailfin runs on
 * one, owner's ruling 2026-12-22). The owner, 2026-12-29: "much closer to what I was expecting. ship it." Not secret: its
 * blueprint is the game's own, shown by crafting any of these materials, as the Sailfin's is.
 *
 * A keel under the centre hull and under two pontoons that ride out on Struts either side of it; a Chromeblade prow, a
 * Darkglass canopy stepping up over the deck, the core sealed in Hullplate amidships; Coil engine ducts down each
 * pontoon and the hull, a stepped rear with Chromeblade fins and three Thrusters, one for each exhaust; a launcher on
 * each pontoon (a Lens ahead of a Coil) and a Chromeblade spine fin. The layers go from the ground up; each lists its
 * rows from the nose to the tail, and a row reads left to right.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { CHROMEBLADE, COIL, DARKGLASS, HULLPLATE, LENS, STRUT, THRUSTER } from '../materials/materialRecipes'

/** The Singularity core (lib/terrain/blocks.ts id 196; shipDef.ts SINGULARITY_CORE, here so this file needs nothing of it). */
const CORE = 196
const BRAWLER_KEY: Record<string, number> = { H: HULLPLATE, B: CHROMEBLADE, G: DARKGLASS, S: STRUT, C: COIL, T: THRUSTER, L: LENS, O: CORE }
const E = '...........'
const BRAWLER_LAYERS: readonly (readonly string[])[] = [
  // y0 the keel under the centre hull and both pontoons
  [E, E, '.....H.....', '.....H.....', '.H...H...H.', '.H...H...H.', '.H...H...H.', '.H...H...H.', '.H...H...H.', '.H...H...H.', E, E],
  // y1 the widest: the Chromeblade prow, the hull, the pontoons on Struts, the core, the Coil engine ducts, three Thrusters
  ['.....B.....', '....BHB....', '....HHH....', '.B..HHH..B.', 'HHH.HHH.HHH', 'HCHSHHHSHCH', 'HCHSHOHSHCH', 'HCHSHHHSHCH', 'HCH.HCH.HCH', 'HCH.HCH.HCH', 'HCH.SCS.HCH', '.T...T...T.'],
  // y2 the deck: the Darkglass canopy, the pontoon shoulders, the Chromeblade rear fins
  [E, E, '.....G.....', '....HGH....', '.B..HGH..B.', 'HHH.HHH.HHH', 'HHH.HHH.HHH', 'HHH.HHH.HHH', '.H..HHH..H.', '.H...H...H.', 'B....H....B', E],
  // y3 the canopy cap, a launcher on each pontoon (a Lens ahead of a Coil), the spine
  [E, E, E, E, '.....G.....', '.L.......L.', '.C...H...C.', '.H...H...H.', '.B...H...B.', E, E, E],
  // y4 the Chromeblade spine fin
  [E, E, E, E, E, E, E, '.....B.....', E, E, E, E],
]
export const BRAWLER_BUILD: Arrangement = arrangementFrom(BRAWLER_LAYERS.flatMap((rows, y) => rows.flatMap((row, z) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, z] as [number, number, number], id: BRAWLER_KEY[ch] }])))))!
