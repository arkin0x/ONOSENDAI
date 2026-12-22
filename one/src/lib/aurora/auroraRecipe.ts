/**
 * auroraRecipe.ts - the Aurora's recipe (DECK-0010 §8.7; the owner's own design, 2026-12-15).
 *
 * 22 blocks in a box of 3 on every axis, in world axes (+Y up):
 *   y = 0: a Glowcore at the centre, a ring of eight Driftsilt round it;
 *   y = 1: the Auroric at the centre, standing on the Glowcore, a ring of eight Rimeglass round it;
 *   y = 2: a Prismite on each of the four corners, nothing else.
 *
 * The same under every quarter turn about Y and every mirror across X or Z; upside down it is another arrangement and
 * compiles nothing. It fits a bare hand's reach of 3, so it compiles with or without the Compiler (owner, 2026-12-15:
 * it stays bare-handed). Its prize is one Aurora, `{"type": "tool", "tool": "aurora"}`, from the client's own copy:
 * records under its lookup are never read (smash.ts compile).
 *
 * Its key and lookup are the spec's (§8.7, §11), checked by test against the real derivation and the vectors.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'

export const DRIFTSILT = 3
export const PRISMITE = 8
export const RIMEGLASS = 10
export const GLOWCORE = 42
export const AURORIC = 194

/** The ring round a layer's centre: every cell of the 3 by 3 layer but its centre. */
const RING: ReadonlyArray<readonly [number, number]> = [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]]
const CORNERS: ReadonlyArray<readonly [number, number]> = [[0, 0], [2, 0], [0, 2], [2, 2]]

export const AURORA_RECIPE: Arrangement = arrangementFrom([
  { at: [1, 0, 1], id: GLOWCORE },
  ...RING.map(([x, z]) => ({ at: [x, 0, z] as [number, number, number], id: DRIFTSILT })),
  { at: [1, 1, 1], id: AURORIC },
  ...RING.map(([x, z]) => ({ at: [x, 1, z] as [number, number, number], id: RIMEGLASS })),
  ...CORNERS.map(([x, z]) => ({ at: [x, 2, z] as [number, number, number], id: PRISMITE })),
])!

/** The recipe's key and lookup (DECK-0010 §8.7). */
export const AURORA_KEY_HEX = '7d2a621d01796534ff928fba303dd18c943705bc9e9033c1e80aff80da0ac07e'
export const AURORA_LOOKUP = '7a3cf68036b4b6d9c897a68e3edb979acde394ca5326244965a096815fc6d96d'

/**
 * The block types that earn its blueprint: any one of its five (owner, 2026-12-17: "just like any other blueprint").
 * The Auroric is a rare-band block; it counts as any held block does.
 */
export const AURORA_TYPES: readonly number[] = [DRIFTSILT, RIMEGLASS, PRISMITE, GLOWCORE, AURORIC]
