/**
 * flareLook.ts - what each block's beacon flare looks like (owner's rulings of
 * 2026-12-11, and the design page flare-colors/index.html rev 3): one colour
 * per block type, rarer blocks cooler, and for the rare band a fan of five
 * light lines over about 15 degrees each way and an effect of its own.
 *
 * The colour of a flare is the colour of the block in the centre of its
 * build's bottom layer, kept on the item for good (lib/flare/flareItem.ts).
 * A block id this client has no row for is drawn as the unknown block's
 * grey-blue, as its tile is.
 *
 * Pure: no three, no store.
 */

import { materialsOn } from '../materials/released'

/** A rare block's own effect, drawn by scene/flarePlume.ts. */
export type FlareFx = 'heartbeat' | 'void' | 'auroric' | 'echo' | 'static' | 'singularity' | 'relic' | 'genesis'

export interface FlareLook {
  /** The sparks' colour. */
  color: string
  /** A second colour: a rim, a heart, an echo or a crown, as the effect uses it. */
  accent?: string
  /** A third, for Gibsonite's static. */
  third?: string
  /** The rare band: a fan of light lines and an effect of its own. */
  rare: boolean
  fx?: FlareFx
}

/** The unknown block's look (lib/terrain/blocks.ts UNKNOWN_KIND's edge). */
export const UNKNOWN_FLARE: FlareLook = { color: '#9aa3b5', rare: false }

/** The materials' flares, each its picture's own colour: none until they are on (lib/materials/released.ts). */
const MADE: Readonly<Record<number, FlareLook>> = {
  64: { color: '#93a1b0', rare: false }, // Hullplate
  65: { color: '#e4f2ff', rare: false }, // Chromeblade
  66: { color: '#3560a8', rare: false }, // Darkglass
  67: { color: '#a9b5c1', rare: false }, // Strut
  68: { color: '#3f74ff', rare: false }, // Coil
  69: { color: '#ff6a1f', rare: false }, // Thruster
  70: { color: '#ffb52e', rare: false }, // Lens
  71: { color: '#1fd68a', rare: false }, // Mossweave
}

/** Every block's flare, by DECK-0009 block id. */
export const FLARE_LOOKS: Readonly<Record<number, FlareLook>> = {
  ...(materialsOn() ? MADE : {}),
  // Ground: strata and skins.
  1: { color: '#b8b4aa', rare: false }, // Gridstone
  2: { color: '#7d9ab3', rare: false }, // Umberslate
  3: { color: '#bf9a6e', rare: false }, // Driftsilt
  4: { color: '#b3d94a', rare: false }, // Mossveil
  5: { color: '#c86a3e', rare: false }, // Rustband
  6: { color: '#bdf0ff', rare: false }, // Frostshale
  7: { color: '#ff4218', rare: false }, // Cinderrock
  9: { color: '#b0708a', rare: false }, // Basaltine
  10: { color: '#8cc4ff', rare: false }, // Rimeglass
  // Features: pools, pockets and trees.
  11: { color: '#2a62f0', rare: false }, // Tidewater
  12: { color: '#ff7a10', rare: false }, // Magmaflow
  13: { color: '#8dffd2', rare: false }, // Lumenwood
  14: { color: '#4be35f', rare: false }, // Canopy glass
  // Veins.
  40: { color: '#ffe600', rare: false }, // Ferrovein
  41: { color: '#6f9dff', rare: false }, // Cobaltine
  8: { color: '#8f45ff', rare: false }, // Prismite
  // The rare band, commonest first.
  42: { color: '#00e5ff', rare: true, fx: 'heartbeat' }, // Glowcore
  193: { color: '#b48cff', accent: '#0a0614', rare: true, fx: 'void' }, // Voidpearl
  194: { color: '#6dffd8', rare: true, fx: 'auroric' }, // Auroric
  195: { color: '#c9d2e6', accent: '#f0d29c', rare: true, fx: 'echo' }, // Chronite
  43: { color: '#d33bff', accent: '#dfe6f2', third: '#8a8f98', rare: true, fx: 'static' }, // Gibsonite
  196: { color: '#ffffff', rare: true, fx: 'singularity' }, // Singularity core
  192: { color: '#ff3474', accent: '#ffffff', rare: true, fx: 'relic' }, // Relic shard
  197: { color: '#ffb000', accent: '#fff1c2', rare: true, fx: 'genesis' }, // Genesis shard
}

/** A block's flare look: its row, or the unknown block's. */
export function flareLook(block: number): FlareLook {
  return FLARE_LOOKS[block] ?? UNKNOWN_FLARE
}

/** The effects in shader order (scene/flarePlume.ts reads `fx` as this index plus one; 0 is none). */
export const FX_ORDER: readonly FlareFx[] = ['heartbeat', 'void', 'auroric', 'echo', 'static', 'singularity', 'relic', 'genesis']

/** A look's effect as the shader's number: 0 for none. */
export function fxIndex(look: FlareLook): number {
  return look.fx ? FX_ORDER.indexOf(look.fx) + 1 : 0
}

/** How many sparks a plume draws: the rare band more, Auroric three times as dense, Chronite twice (owner: "Auroric denser"; design rev 3). */
export function sparkCount(look: FlareLook): number {
  if (look.fx === 'auroric') return 3 * 160
  if (look.fx === 'echo') return 2 * 160
  return look.rare ? 160 : 120
}
