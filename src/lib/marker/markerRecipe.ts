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
 *
 * SIZES (owner, 2026-12-31: "We could actually do +1 voidpearl for each rank though for the region marker. That would be
 * fair."). One build per tier, each its own item: the Voidpearl column over the Lens holds one Voidpearl for a Chunk
 * Marker, two for a Quarter, three for a Grid (the recipe above, unchanged), and one more for each rank up to seven for
 * a Sector, the column standing taller than the Struts from the Lattice up (8 high at most, inside the Compiler's reach
 * of 16). Everything else is the same 19 blocks. All seven share the one blueprint and its lookup, as the Cyber Hornet's
 * colorways share theirs (lib/ships/shipDef.ts shipBuildsOf): the card shows the Grid's, and a build of any size yields
 * that size. A Marker names its own tier or any smaller one.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { CHROMEBLADE, LENS, STRUT } from '../materials/materialRecipes'
import { VOIDPEARL } from '../voidsiren/recipe'
import { markerTierName } from './markerEntry'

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

/** The tiers a Marker can be built for, smallest first, by the height of the region each names (owner, 2026-12-30). */
export const MARKER_BUILD_TIERS: readonly number[] = [5, 8, 12, 16, 20, 24, 30]

/** How many Voidpearl a tier's build takes: 1 for a Chunk Marker, one more each rank, 7 for a Sector Marker. */
export const markerVoidpearls = (tier: number): number => MARKER_BUILD_TIERS.indexOf(tier) + 1

/**
 * The build of a tier's Marker: the Grid's with its Voidpearl column cut to `markerVoidpearls(tier)` over the Lens,
 * or raised past the Struts. The column is the middle cell (x 1, z 1) from the layer above the Lens upward.
 */
function tierRecipe(tier: number): Arrangement {
  const n = markerVoidpearls(tier)
  const blocks: Array<{ at: [number, number, number]; id: number }> = []
  LAYERS.forEach((rows, y) => rows.forEach((row, r) => [...row].forEach((ch, x) => {
    if (ch === '.' || ch === 'V') return
    blocks.push({ at: [x, y, rows.length - 1 - r], id: KEY[ch] })
  })))
  for (let i = 0; i < n; i++) blocks.push({ at: [1, 1 + i, 1], id: VOIDPEARL })
  return arrangementFrom(blocks)!
}

/** A tier's Marker as an item is called: "The Strata Region Marker"; the Grid's is still "The Region Marker", its name since it shipped. */
export const markerItemName = (tier: number): string => (tier === 12 ? MARKER_NAME : `The ${markerTierName(tier)} Region Marker`)

/** Each tier's build, by tier. The Grid's is MARKER_RECIPE itself. */
export const MARKER_TIER_RECIPES: Readonly<Record<number, Arrangement>> = Object.fromEntries(MARKER_BUILD_TIERS.map((t) => [t, t === 12 ? MARKER_RECIPE : tierRecipe(t)]))

/** The blocks that earn its blueprint: any one of its four (as every blueprint, owner 2026-12-17). */
export const MARKER_TYPES: readonly number[] = [LENS, VOIDPEARL, STRUT, CHROMEBLADE]

/** The recipe's key and lookup (PBKDF2-SHA256, 500,000 rounds; checked by test against the real derivation). */
export const MARKER_KEY_HEX = 'af27c95c6c78088cf9d2db6e2f7638d2493cdd0caa630b372e5ba41744418821'
export const MARKER_LOOKUP = '217f34b2be533c70f65f00e1eb06335dd16f75ac48b6106f2948f1c2b7c7965b'
