/**
 * recipe.ts: what the Voidsiren is built of (owner, 2026-12-23): 64 blocks, five wide, two tall and twelve long, lying
 * down as the instrument does. The yoke you hold it by is at +Z, its tines reach toward -Z. Not secret: its blueprint is
 * the game's own, and comes with the first Voidpearl held (lib/blueprint/gameBlueprint.ts VOIDSIREN_GIFT).
 *
 * Two layers, from the ground up; each lists its rows from the yoke to the tips of the tines, a row reading -X to +X.
 * Below, a frame of Lumenwood round a bed of Basaltine; above, the pearls, the bridge that holds the tines, and the
 * tines themselves.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { BASALTINE, FERROVEIN, GLOWCORE } from '../blueprint/recipes'
import { LUMENWOOD } from '../flare/flareRecipe'
import { RIMEGLASS } from '../aurora/auroraRecipe'

export const VOIDSIREN_NAME = 'The Voidsiren'
/** The rare block its blueprint comes with. */
export const VOIDPEARL = 193

const KEY: Record<string, number> = { B: BASALTINE, L: LUMENWOOD, R: RIMEGLASS, F: FERROVEIN, G: GLOWCORE, V: VOIDPEARL }
const LAYERS: readonly (readonly string[])[] = [
  ['BBBBB', 'L...L', 'LBBBL', 'LB.BL', 'LBBBL', 'LBBBL', 'LBBBL', 'LBBBL', 'LBBBL', '.BBB.', '.....', '.....'],
  ['.....', '.....', '.V.V.', '.....', '..V..', '.FFF.', '.GRG.', '.RRR.', '.RRR.', '.RRR.', '..R..', '..R..'],
]
export const VOIDSIREN_RECIPE: Arrangement = arrangementFrom(LAYERS.flatMap((rows, y) => rows.flatMap((row, r) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, rows.length - 1 - r] as [number, number, number], id: KEY[ch] }])))))!

/** The recipe's key and lookup (PBKDF2-SHA256, 500,000 rounds; checked by test against the real derivation). */
export const VOIDSIREN_KEY_HEX = '15302d08ebaa14d7e071b2928dd1eb2139f227cd2cc35ec86c9f8c538cde628d'
export const VOIDSIREN_LOOKUP = '4d9fbfc7616d8df1983e4638ab4e6f05ae62dc81ffe5d91ca63bbd2b3082a623'
