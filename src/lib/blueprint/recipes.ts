/**
 * recipes.ts - the recipes the game ships. They use exactly the same key and
 * lookup as everyone's blueprints (design page 3, "The starter recipes are
 * blueprints"); the game simply knows them, with every block revealed.
 *
 * The Compiler (owner, 2026-11-27: "a 3x3 hammer", replacing the plus of
 * 2026-11-26): an upright T hammer. A handle of two Ferrovein standing on
 * each other, a Glowcore on top, and a Rustband either side of the Glowcore
 * along X: the head. In world axes (+Y up, TERRAIN's up): a box 3 wide (X),
 * 3 high (Y) and 1 deep (Z), 9 cells read with the empty ones. It fits a
 * bare hand's reach of 3 on every axis, so it compiles bare-handed struck at
 * any of its blocks, as anything that fits does (owner, 2026-11-28), and it
 * is the only way to get a Compiler.
 *
 * The Quarry Charge (DECK-0010 §8.5) is the second game recipe: below. The
 * swarm pod and its missiles (owner, 2026-12-14; DECK-0010 §8.9 and §8.10)
 * follow, and the Missile Battery (owner, 2026-12-18; DECK-0010 §8.13), four
 * missiles as one, is last.
 */

import { arrangementFrom } from './arrangement'
import type { Arrangement } from './format'

export const GRIDSTONE = 1
export const UMBERSLATE = 2
export const RUSTBAND = 5
export const CINDERROCK = 7
export const FERROVEIN = 40
export const GLOWCORE = 42
export const DRIFTSILT = 3
export const MOSSVEIL = 4
export const LUMENWOOD = 13
export const FROSTSHALE = 6
export const PRISMITE = 8
export const BASALTINE = 9
export const MAGMAFLOW = 12
export const COBALTINE = 41
export const CHRONITE = 195
/** The rare block every Salvage has at its core. */
export const GIBSONITE = 43

/** The Compiler's arrangement, in world axes: the T hammer. */
export const COMPILER_RECIPE: Arrangement = arrangementFrom([
  { at: [1, 0, 0], id: FERROVEIN },
  { at: [1, 1, 0], id: FERROVEIN },
  { at: [0, 2, 0], id: RUSTBAND },
  { at: [1, 2, 0], id: GLOWCORE },
  { at: [2, 2, 0], id: RUSTBAND },
])!

/**
 * The Quarry Charge's arrangement (DECK-0010 §8.5, owner 2026-11-27), in
 * world axes: a cross of seven in a box of 3 on every axis. A Ferrovein at
 * the centre; Rustband on -X, -Z and +Z of it and a Cinderrock on +X; an
 * Umberslate below the centre and another above it. The Cinderrock sets its
 * facing: mirrored across X it is another arrangement and compiles nothing,
 * while mirrored across Y or Z it is the same. It fits a bare hand's reach,
 * so it compiles in either hand (owner, 2026-11-28: smash.ts compiles), and
 * yields seven Quarry Charges.
 */
export const QUARRY_CHARGE_RECIPE: Arrangement = arrangementFrom([
  { at: [1, 0, 1], id: UMBERSLATE },
  { at: [1, 1, 0], id: RUSTBAND },
  { at: [0, 1, 1], id: RUSTBAND },
  { at: [1, 1, 1], id: FERROVEIN },
  { at: [2, 1, 1], id: CINDERROCK },
  { at: [1, 1, 2], id: RUSTBAND },
  { at: [1, 2, 1], id: UMBERSLATE },
])!

/** How many Quarry Charges one compile of its recipe gives (DECK-0010 §8.5: its prize's count). */
export const QUARRY_CHARGE_COUNT = 7

/**
 * The Quarry Charge+ (owner, 2026-12-24): the Quarry Charge's cross of seven, unchanged, in the middle of a full cube of
 * 27. Mossveil on its 8 corners, Lumenwood on its 4 upright edges, Driftsilt on the 8 that lie. Its facing and its
 * mirrors are the cross's own. Two layers alike below and above, and the middle one; each lists its rows from -Z to +Z, a
 * row reading -X to +X.
 */
const PLUS_KEY: Record<string, number> = { M: MOSSVEIL, D: DRIFTSILT, L: LUMENWOOD, U: UMBERSLATE, R: RUSTBAND, F: FERROVEIN, C: CINDERROCK }
const PLUS_LAYERS: readonly (readonly string[])[] = [['MDM', 'DUD', 'MDM'], ['LRL', 'RFC', 'LRL'], ['MDM', 'DUD', 'MDM']]
export const QUARRY_PLUS_RECIPE: Arrangement = arrangementFrom(PLUS_LAYERS.flatMap((rows, y) => rows.flatMap((row, z) =>
  [...row].map((ch, x) => ({ at: [x, y, z] as [number, number, number], id: PLUS_KEY[ch] })))))!

/** How many one compile of its recipe gives. */
export const QUARRY_PLUS_COUNT = 7

/**
 * The swarm pod's arrangement (owner, 2026-12-14, v2: POD-BLUEPRINT-v2), in world axes: 11 wide (X) by 4 tall (Y) by
 * 5 deep (Z), 44 blocks, symmetric across X. The backpack at the centre (a Gridstone frame round an open slot, a
 * Chronite at its back, Basaltine either side and below the back, a Cobaltine, then a Glowcore on top behind), and a
 * launcher either side: a Magmaflow thruster under a plus of five Basaltine capped with a plus of five Prismite, each
 * joined to the centre by a Gridstone arm; two more Magmaflow under the backpack's sides. Gridstone 14, Basaltine 13,
 * Prismite 10, Magmaflow 4, Chronite 1, Cobaltine 1, Glowcore 1. Every block connects to the rest. Eleven wide, so
 * only the Compiler (reach 16) gathers it.
 *
 * The rows below are the owner's layers Y0 to Y3, each listed sunward (+Z) first, x = 0 to 10 left to right.
 */
const POD_KEY: Record<string, number> = { G: GRIDSTONE, M: MAGMAFLOW, B: BASALTINE, C: CHRONITE, O: COBALTINE, W: GLOWCORE, P: PRISMITE }
const POD_LAYERS: readonly (readonly string[])[] = [
  ['.....G.....', '.....G.....', '....GGG....', '....M.M....', '...........'],
  ['.....G.....', '....G.G....', '....G.G....', '.M.GBCBG.M.', '.....B.....'],
  ['...........', '...........', '.B.......B.', 'BBBG...GBBB', '.B...O...B.'],
  ['...........', '...........', '.P.......P.', 'PPP.....PPP', '.P...W...P.'],
]
export const SWARM_POD_RECIPE: Arrangement = arrangementFrom(POD_LAYERS.flatMap((rows, y) => rows.flatMap((row, i) =>
  [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ at: [x, y, rows.length - 1 - i] as [number, number, number], id: POD_KEY[ch] }])))))!

/**
 * The missile's arrangement (owner, 2026-12-14, v2): a column of four, bottom to top Cinderrock, Basaltine,
 * Frostshale, Prismite. Four tall, so it needs the Compiler (a bare hand reaches 3). One compile makes 50
 * (lib/swarm/swarmRules.ts MISSILE_COUNT).
 */
export const MISSILE_RECIPE: Arrangement = arrangementFrom([
  { at: [0, 0, 0], id: CINDERROCK },
  { at: [0, 1, 0], id: BASALTINE },
  { at: [0, 2, 0], id: FROSTSHALE },
  { at: [0, 3, 0], id: PRISMITE },
])!

/**
 * The Missile Battery's arrangement (owner, 2026-12-18: "4 missile blueprint builds adjacent in a bundle of four ...
 * 400 missiles in one smash"; DECK-0010 §8.13): four missile columns side by side in a square of two by two, each
 * upright, bottom to top Cinderrock, Basaltine, Frostshale, Prismite, so every layer is four of one block. A box 2 (X)
 * by 4 (Y) by 2 (Z), every cell filled: the same under every quarter turn about Y and every mirror across X or Z.
 * Four tall, so it needs the Compiler. Four columns with a gap between them are four missiles, each its own build; four
 * in a row are another arrangement, which compiles nothing. One compile makes 400 (lib/swarm/swarmRules.ts
 * MISSILE_BATTERY_COUNT).
 */
export const MISSILE_BATTERY_RECIPE: Arrangement = arrangementFrom(([[0, 0], [1, 0], [0, 1], [1, 1]] as const).flatMap(([x, z]) =>
  [CINDERROCK, BASALTINE, FROSTSHALE, PRISMITE].map((id, y) => ({ at: [x, y, z] as [number, number, number], id }))))!

/** Salvage's three rings, each five by five about the Gibsonite: `F` Ferrovein, `R` Rustband, `W` Glowcore, `C` Cobaltine, `P` Prismite. */
const SALVAGE_KEY: Record<string, number> = { F: FERROVEIN, R: RUSTBAND, W: GLOWCORE, G: GIBSONITE, C: COBALTINE, P: PRISMITE }
const ring = (rows: readonly string[], at: (a: number, b: number) => [number, number, number]): Array<{ at: [number, number, number]; id: number }> =>
  rows.flatMap((row, b) => [...row].flatMap((ch, a) => (ch === '.' ? [] : [{ at: at(a, b), id: SALVAGE_KEY[ch] }])))
/** Lying flat, the first ring round the core: 21 blocks. Rows are Z, across is X. */
const salvageFlat = (y: number): Array<{ at: [number, number, number]; id: number }> => ring(['FFWFF', 'F.R.F', 'WRGRW', 'F.R.F', 'FFWFF'], (x, z) => [x, y, z])
/** Standing up across X, joined to the flat ring by two Rustbands. Rows are Y. */
const SALVAGE_UPRIGHT = ring(['CCWCC', 'C.R.C', '.....', 'C.R.C', 'CCWCC'], (x, y) => [x, y, 2])
/** Standing up along Z, of Prismite. Rows are Y. */
const SALVAGE_CROSS = ring(['PP.PP', 'P...P', '.....', 'P...P', 'PP.PP'], (z, y) => [2, y, z])

/**
 * Salvage I, II and III (owner, approved 2026-12-21; drafted as DECK-0010 §8.15): one ring, two, then three about a
 * Gibsonite, each tier the whole build with its own Gibsonite. I lies flat, 5 by 1 by 5 and 21 blocks; II stands a ring
 * of Cobaltine through it, 5 by 5 by 5 and 37 blocks; III a ring of Prismite through both, 49 blocks. One way round
 * each, as every blueprint: I is the same under a quarter turn about Y, II and III are other arrangements turned. They
 * come one at a time and are no public recipe (knownBuilds.ts CARD_BUILDS). Five across, so they need the Compiler.
 */
export const SALVAGE_1_RECIPE: Arrangement = arrangementFrom(salvageFlat(0))!
export const SALVAGE_2_RECIPE: Arrangement = arrangementFrom([...salvageFlat(2), ...SALVAGE_UPRIGHT])!
export const SALVAGE_3_RECIPE: Arrangement = arrangementFrom([...salvageFlat(2), ...SALVAGE_UPRIGHT, ...SALVAGE_CROSS])!

/** Whether two arrangements are the same build (same box, same blocks in the same cells). */
export function sameArrangement(a: Arrangement, b: Arrangement): boolean {
  if (a.size[0] !== b.size[0] || a.size[1] !== b.size[1] || a.size[2] !== b.size[2] || a.cells.length !== b.cells.length) return false
  for (let i = 0; i < a.cells.length; i++) if (a.cells[i] !== b.cells[i]) return false
  return true
}

/** The blocks a recipe needs, by id. */
export function recipeNeeds(a: Arrangement): Record<number, number> {
  const out: Record<number, number> = {}
  for (const id of a.cells) if (id) out[id] = (out[id] ?? 0) + 1
  return out
}
