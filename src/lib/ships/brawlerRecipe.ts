/**
 * brawlerRecipe.ts - what the Brawler is built of (coordinator's call, 2026-12-28; the owner may change it;
 * lib/ships/shipDef.ts BRAWLER): 68 blocks, every one a crafted material but the Singularity core at its heart (every
 * ship but the starter Sailfin runs on one, owner's ruling 2026-12-22). Not secret: its blueprint is the game's own,
 * shown by crafting any of these materials, as the Sailfin's is.
 *
 * A broad, flat armoured hull of Hullplate, a Chromeblade prow, a Darkglass canopy, the core sealed in Hullplate behind
 * it, a launcher on each shoulder (a Coil on a Strut, a Lens at its mouth) and three Thrusters at the tail, one for
 * each exhaust. The layers go from the ground up; each lists its rows from the nose to the tail, and a row reads left
 * to right.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { CHROMEBLADE, COIL, DARKGLASS, HULLPLATE, LENS, STRUT, THRUSTER } from '../materials/materialRecipes'

/** The Singularity core (lib/terrain/blocks.ts id 196; shipDef.ts SINGULARITY_CORE, here so this file needs nothing of it). */
const CORE = 196
const BRAWLER_KEY: Record<string, number> = { H: HULLPLATE, B: CHROMEBLADE, G: DARKGLASS, S: STRUT, C: COIL, T: THRUSTER, L: LENS, O: CORE }
const NONE = '.........'
const BRAWLER_LAYERS: readonly (readonly string[])[] = [
  // The belly: the prow, the broad hull, struts at the tail's corners and the three engines.
  ['....B....', '...BHB...', '...HHH...', '..HHHHH..', '..HHHHH..', '..HHHHH..', '..HHHHH..', '..HHHHH..', '..SHHHS..', '..T.T.T..'],
  // The deck: the canopy, the shoulders with the launchers' coils, the core sealed in the middle.
  [NONE, NONE, '....G....', '...HGH...', '...HGH...', '.CSHHHSC.', '...HOH...', '...HHH...', '....H....', NONE],
  // The top: the launchers' lenses ahead of their coils, the spine over the core.
  [NONE, NONE, NONE, NONE, '.L.....L.', '.C..H..C.', '....H....', '....H....', NONE, NONE],
]
export const BRAWLER_BUILD: Arrangement = arrangementFrom(BRAWLER_LAYERS.flatMap((rows, y) => rows.flatMap((row, z) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, z] as [number, number, number], id: BRAWLER_KEY[ch] }])))))!
