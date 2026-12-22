/**
 * flareRecipe.ts - the beacon flare's recipes (owner's rulings of 2026-12-11).
 *
 * A 3 by 3 by 3 build, in world axes (+Y up):
 *   Y0: 8 Cobaltine round a centre block;
 *   Y1: 8 Lumenwood round a Glowcore;
 *   Y2: 9 Canopy glass.
 *
 * One ordinary game recipe per centre block, each exact, each its own item
 * (flare_<block>), all made from one table (lib/flare/flareLook.ts FLARE_LOOKS,
 * the same table that gives each its colour) so they stay in step (owner,
 * 2026-12-11: "make 1 flare item per color and make the blueprint hide the
 * reward ... you don't need a blueprint to compile its result, just a correct
 * smash and the lookup"). A smash of one compiles through an exact table
 * lookup, as the Compiler's and the Quarry Charge's do (smash.ts compile):
 * nothing in the matcher takes "any block".
 *
 * The blueprint players are shown is one guide (FLARE_RECIPE), its centre the
 * unknown block (255, the hatched tile; DECK-0009's extension marker, never
 * placed), its prize hidden. It is never matched against; only the near-miss
 * hint and the card's progress read its centre as "any block here".
 *
 * Both rings are uniform and the glass is always on top, so each build is the
 * same turned any way about Y; upside down it is another arrangement and
 * compiles nothing. It must stand in the air, touching nothing, as every
 * recipe must (arrangement.ts gather), and it fits a bare hand's reach of 3.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import { cellIndex, type Arrangement, type FinderView } from '../blueprint/format'
import { FLARE_LOOKS } from './flareLook'

export const LUMENWOOD = 13
export const CANOPY_GLASS = 14
export const COBALTINE = 41
export const GLOWCORE = 42
/** The guide's centre: the unknown block, never placed, standing for "a block of your choice". */
export const ANY_BLOCK = 255

/** The centre cell: the bottom layer's middle. */
export const ANY_AT: readonly [number, number, number] = [1, 0, 1]

function cells(centre: number): Array<{ at: [number, number, number]; id: number }> {
  const out: Array<{ at: [number, number, number]; id: number }> = []
  for (let y = 0; y < 3; y++) {
    for (let z = 0; z < 3; z++) {
      for (let x = 0; x < 3; x++) {
        const mid = x === 1 && z === 1
        const id = y === 0 ? (mid ? centre : COBALTINE) : y === 1 ? (mid ? GLOWCORE : LUMENWOOD) : CANOPY_GLASS
        out.push({ at: [x, y, z], id })
      }
    }
  }
  return out
}

/** The guide shown on the blueprint: the unknown block in the centre. Never matched against. */
export const FLARE_RECIPE: Arrangement = arrangementFrom(cells(ANY_BLOCK))!

/** The centre cell's index in scan order. */
export const ANY_INDEX = cellIndex(FLARE_RECIPE.size, ANY_AT[0], ANY_AT[1], ANY_AT[2])

/**
 * Whether a picture is of the flare's guide blueprint: its size, its centre
 * the unknown block, and every cell it shows the guide's own. Only there does
 * the unknown block read "Any block" and cycle through the blocks
 * (lib/blueprint/draw.ts CYCLING_TILES); anywhere else it is the unknown block.
 */
export function isFlareGuideView(view: Pick<FinderView, 'size' | 'revealed'>): boolean {
  const [sx, sy, sz] = view.size
  const [gx, gy, gz] = FLARE_RECIPE.size
  if (sx !== gx || sy !== gy || sz !== gz || view.revealed.get(ANY_INDEX) !== ANY_BLOCK) return false
  for (const [i, id] of view.revealed) if (FLARE_RECIPE.cells[i] !== id) return false
  return true
}

/** Every block a flare is made from: one recipe and one item each, from the colour table. */
export const FLARE_BLOCKS: readonly number[] = Object.keys(FLARE_LOOKS).map(Number).filter((b) => Number.isInteger(b) && b >= 1 && b <= 254).sort((a, b) => a - b)

/** The exact recipe of the flare of `block`. */
export function flareRecipeOf(block: number): Arrangement {
  return arrangementFrom(cells(block))!
}

/** Every flare recipe, by block. */
export const FLARE_RECIPES: ReadonlyMap<number, Arrangement> = new Map(FLARE_BLOCKS.map((b) => [b, flareRecipeOf(b)]))

const keyOfArr = (a: Arrangement): string => `${a.size.join('x')}:${a.cells.join(',')}`
let byCells: Map<string, number> | null = null

/** The flare an arrangement compiles into: the block of the recipe it is exactly, or null. A table lookup, never a wildcard. */
export function flareOf(a: Arrangement | null): number | null {
  if (!a) return null
  byCells ??= new Map([...FLARE_RECIPES].map(([b, r]) => [keyOfArr(r), b]))
  return byCells.get(keyOfArr(a)) ?? null
}

/** Whether a block fits a guide's cell: the unknown block there stands for any block (near-miss hints and the card's progress only). */
export function fitsGuide(should: number, is: number): boolean {
  return should === ANY_BLOCK ? is >= 1 && is <= 254 : should === is
}

/** The blocks the recipe needs besides the one of your choice. */
export const FLARE_NEEDS: Readonly<Record<number, number>> = { [COBALTINE]: 8, [LUMENWOOD]: 8, [GLOWCORE]: 1, [CANOPY_GLASS]: 9 }

/** What the recipe's prize is called. */
export const FLARE_NAME = 'Beacon Flare'
