/**
 * markerRecipe.ts - what the Region Marker is built of (owner, 2026-12-27; the read of his five layer pictures confirmed
 * 2026-12-28, "build as read"): 22 blocks, 3 wide, 3 deep and 5 high, stepping up toward the back.
 *
 * One Lens at the bottom centre, three Voidpearl in the column above it, two Struts on top of the back centre column,
 * and sixteen Chromeblade round them. Five high is past a bare hand's reach of 3, so only the Compiler compiles it. Not
 * secret: its blueprint is the game's own, shown once you hold any block of it (lib/blueprint/gameBlueprint.ts
 * MARKER_GIFT), and only while the Marker is on (lib/marker/markerFlag.ts).
 *
 * Each layer, from the ground up, lists its rows from the back (+Z) to the front, a row reading -X to +X, as the
 * Voidsiren's recipe does (lib/voidsiren/recipe.ts).
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { CHROMEBLADE, LENS, STRUT } from '../materials/materialRecipes'
import { VOIDPEARL } from '../voidsiren/recipe'

export const MARKER_NAME = 'The Region Marker'

const KEY: Record<string, number> = { C: CHROMEBLADE, L: LENS, S: STRUT, V: VOIDPEARL }
const LAYERS: readonly (readonly string[])[] = [
  ['CCC', 'CLC', 'CCC'],
  ['CCC', 'CVC', '...'],
  ['CCC', '.V.', '...'],
  ['.S.', '.V.', '...'],
  ['.S.', '...', '...'],
]

export const MARKER_RECIPE: Arrangement = arrangementFrom(LAYERS.flatMap((rows, y) => rows.flatMap((row, r) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, rows.length - 1 - r] as [number, number, number], id: KEY[ch] }])))))!

/** The blocks that earn its blueprint: any one of its four (as every blueprint, owner 2026-12-17). */
export const MARKER_TYPES: readonly number[] = [LENS, VOIDPEARL, STRUT, CHROMEBLADE]

/** The recipe's key and lookup (PBKDF2-SHA256, 500,000 rounds; checked by test against the real derivation). */
export const MARKER_KEY_HEX = 'af27c95c6c78088cf9d2db6e2f7638d2493cdd0caa630b372e5ba41744418821'
export const MARKER_LOOKUP = '217f34b2be533c70f65f00e1eb06335dd16f75ac48b6106f2948f1c2b7c7965b'
