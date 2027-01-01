/**
 * wellItem.ts - the Wells (owner's design, 2026-12-31, step 2 of the gravity well blueprint:
 * onosendai/well-blueprint-2026-12-31/DESIGN.md): "take a single well core and wrap it in coils (6 sides). at the empty
 * corners, put cobaltine. then wrap that whole thing in a chromeblade surface (5x5x5 cube I believe), but leave off each
 * of the 8 corners so it's slightly rounded. this recipe will produce "Well <x>" that you can place in the world."
 *
 * One recipe per Well Core (lib/gravityWell/wellCore.ts), a 5 x 5 x 5 build of 117 blocks:
 *   - the inner 3 x 3 x 3: the Well Core x at its center, a Coil on each of its six faces, and Cobaltine in the other 20
 *     cells (its 12 edges and 8 corners: owner, RULED A, 2026-12-31);
 *   - round it a Chromeblade shell one block thick, without its 8 corners: 90 Chromeblade.
 * It is the same from every side, so any way it is turned it is the one arrangement and the one key. Five wide, so only
 * the Compiler compiles it (lib/blueprint/smash.ts BARE_REACH).
 *
 * Each Well x is a made block (DECK-0009's made range, ids 78 to 83), so it stacks, syncs and is carried as every
 * material is, one stack a size. In the hand and in the bag it is a sculpted piece (lib/materials/craft/build.ts
 * wellItem), never a cube. It is never set in a layer: PLACE with one in hand opens the gravity well's card and places a
 * well of x cores (store/useGravityWells.ts, DECK-0010 §8.12), taking the Well; picking that well up gives the Well
 * back, by the entry's own `["from", "well"]` (lib/gravityWell/wellRules.ts placedFromWell, DECK-0010 §8.12.4).
 *
 * ONE BLUEPRINT for all six (owner, 2026-12-31: "there's only one gravity well recipe and you can just swap in any well
 * core size you want"): the Gravity Well, its middle a Well Core slot (WELL_GUIDE: the unknown block, 255, reads "Any
 * Well Core" and cycles through the six), as the beacon flare's guide has one cell of your choice. As there, nothing in
 * the matcher takes "any": the six builds stay six exact recipes with their own keys (wellItemOf), and the Well made is
 * the one of the core in the middle. Compiling any Well Core teaches it: its card is due once any Well Core was ever
 * collected, on any device (lib/blueprint/unlockRules.ts 'crafted').
 *
 * Out for everyone since 2.72.0 (owner, 2027-01-01: "all pass. ship it."). WELL_ITEM_RELEASED, one word, closes them
 * again: then only a preview's `?wells=1` (wellGrant.ts) compiles them or shows their blueprints, and nothing else on
 * the page says they exist. The block kinds themselves are always known, so one made on a preview is never an unknown
 * block. The grant's test kit stays on previews only.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement, FinderView } from '../blueprint/format'
import { WELL_CORES, type WellCoreDef } from './wellCore'
import { radiusOf } from './wellRules'
import { wellsGranted } from './wellGrant'

/** The Wells: out for everyone (owner, 2027-01-01, after his preview test). */
export const WELL_ITEM_RELEASED: boolean = true
let releasedForTest: boolean | null = null
/** Whether the Wells' recipes, blueprints and placing work on this page: released, or a preview's grant. */
export const wellItemsOpen = (): boolean => (releasedForTest ?? WELL_ITEM_RELEASED) || wellsGranted()
/** For tests: the Wells out as they will be once released (true), closed (false), or as written (no argument). */
export function setWellItemsReleasedForTest(on?: boolean): void { releasedForTest = on ?? null }

export const WELL_1 = 78
export const WELL_2 = 79
export const WELL_4 = 80
export const WELL_8 = 81
export const WELL_16 = 82
export const WELL_32 = 83

/** The blocks of the shell (DECK-0009 §2.3): Cobaltine 41, Chromeblade 65 and Coil 68, written here so this file imports no material's. */
const COBALTINE = 41, CHROMEBLADE = 65, COIL = 68

export interface WellItemDef {
  /** The size of the well it places: its Singularity cores. */
  x: number
  /** Its block id. */
  id: number
  /** What it is called. */
  name: string
  /** The Well Core at its heart. */
  core: WellCoreDef
  /** Its look (items.png): chrome blades and rings, as many as the far-off well sign has (lib/gravityWell/farSize.ts). */
  blades: number
  rings: number
  /** Its blueprint's key and lookup (PBKDF2, checked by test against the real derivation). */
  keyHex: string
  lookup: string
}

const KEYS: Readonly<Record<number, readonly [string, string]>> = {
  1: ['55f2126f48b70d8efafc0a6f4b57179cb65df5d2ccc6c00476c11fee06a4e035', '6cc8795c0956c198de7cb7cb5197b87868755c9234fffedf6eaafbb54de7a9b3'],
  2: ['2bf35bad93b35d103b9030c7e151246b7f54a8abf30c2ebb86018bc58d575ebb', 'cbb4aa681adc1d2a3a30ced746112f6af53ab08e0c94f71a359cc51bc2c4d93a'],
  4: ['0c8a6ff47acc088b129478b1215b66e7ecaaf3f5a120e9c8c4d9fd49936d67ba', '544a2d5f20ec68b30a6cf1b95aa87a7e779bad2678149251471c585257105546'],
  8: ['8b90be78967d2d8b9df22e68a4489c040c411713372acf2e10b47241c4b9e959', '0c8ebe955c3902e5a8ab78a0a8e5a4c75d864abd596182e1d1befb165e21cad8'],
  16: ['ff462ef2f86970fcf45c81c8d07e81845c4518d514fc93c6c4af00b89af670b7', 'fb24cef5b95a4d180eae4c3f626abb97e05188e9928a5920ca11236835995a62'],
  32: ['8da8e326fc545028a61816a0450699fddbcb22fae51d217d914bacedcdfabb0d', '68509d93b44fd29cebf250270451c35cf4aeb115495002cab7b5524757c7939d'],
}

export const WELL_ITEMS: readonly WellItemDef[] = WELL_CORES.map((core, i) => ({
  x: core.x, id: WELL_1 + i, name: `Well ${core.x}`, core,
  blades: [2, 4, 6, 8, 10, 12][i], rings: core.rings, keyHex: KEYS[core.x][0], lookup: KEYS[core.x][1],
}))

/** What each Well needs, besides its Well Core: 6 Coil, 20 Cobaltine and 90 Chromeblade. */
export const WELL_SHELL: Readonly<Record<number, number>> = { [COIL]: 6, [COBALTINE]: 20, [CHROMEBLADE]: 90 }

/** Whether a block is a Well. */
export const isWellItem = (id: number): boolean => id >= WELL_1 && id <= WELL_32
/** The Well of a block id, or null. */
export const wellItemById = (id: number): WellItemDef | null => WELL_ITEMS.find((w) => w.id === id) ?? null
/** The one blueprint's card id in BLUEPRINTS, and what it is called. */
export const WELL_CARD_ID = 'game:gravity-well'
export const WELL_BLUEPRINT_NAME = 'Gravity Well'
/**
 * The card's own key and lookup: its middle takes any Well Core, so it has no derived key (as the beacon flare's guide:
 * lib/blueprint/gameCard.ts FLARE_KEY_HEX). These stand in for the built-in card only, the SHA-256 of
 * "CYBERSPACE_GRAVITY_WELL" and the SHA-256 of that; a smash never reads records under them (smash.ts compile: each
 * Well compiles under its own lookup).
 */
export const WELL_CARD_KEY_HEX = '1309ca6cd1cba834086ee143c7ad8d9448ba345f3fb74210c59e5719bd12adcb'
export const WELL_CARD_LOOKUP = '871f12459215bace16dc717ae1af049229d445a02ae998c06a4eee6d69c53bd0'
/** Whether `cardId` is the Gravity Well's blueprint. */
export const isWellCard = (cardId: string | undefined): boolean => cardId === WELL_CARD_ID
/**
 * The six cards the Wells had before they were one (2026-12-31, previews only): never given again, and not listed where
 * a preview gave one (hud/blueprint/BlueprintsModal.tsx useListedCards).
 */
export const isRetiredWellCard = (cardId: string | undefined): boolean => !!cardId && /^game:well-(1|2|4|8|16|32)$/.test(cardId)
/** The Well of `cores` (a step: 1, 2, 4 ... 32), or null. */
export const wellItemOfCores = (cores: number): WellItemDef | null => WELL_ITEMS.find((w) => w.x === cores) ?? null

/** What sits in cell (x, y, z) of a Well built round the block `core`, each 0 to 4. */
export function wellCell(x: number, y: number, z: number, core: number): number {
  const edge = (v: number): boolean => v === 0 || v === 4
  const out = [x, y, z].filter(edge).length
  // The shell: one block thick, its 8 corners left off.
  if (out === 3) return 0
  if (out > 0) return CHROMEBLADE
  // The inner 3 x 3 x 3: the core at the center, a Coil on each face, Cobaltine in the other 20.
  const off = [x, y, z].filter((v) => v !== 2).length
  return off === 0 ? core : off === 1 ? COIL : COBALTINE
}

/** The Well built round the block `core`, as its blueprint shows it. */
export function wellBuild(core: number): Arrangement {
  const blocks: Array<{ at: [number, number, number]; id: number }> = []
  for (let y = 0; y < 5; y++) for (let z = 0; z < 5; z++) for (let x = 0; x < 5; x++) {
    const id = wellCell(x, y, z, core)
    if (id) blocks.push({ at: [x, y, z], id })
  }
  return arrangementFrom(blocks)!
}

/** The guide's middle: the unknown block, never placed, standing for "a Well Core of your choice" (flareRecipe.ts ANY_BLOCK). */
export const WELL_ANY_CORE = 255
/** The middle cell's index in scan order, (2, 2, 2): x first, then z, then y (lib/blueprint/format.ts cellIndex). */
export const WELL_ANY_INDEX = 2 + 5 * (2 + 5 * 2)
/** The one blueprint's guide: the Well build with the unknown block in the middle. Never matched against. */
export const WELL_GUIDE: Arrangement = wellBuild(WELL_ANY_CORE)

/**
 * Whether a picture is of the Gravity Well's guide: its size, its middle the unknown block, and every cell it shows the
 * guide's own. Only there does the unknown block read "Any Well Core" and cycle through the six (lib/blueprint/draw.ts
 * WELL_CORE_TILES).
 */
export function isWellGuideView(view: Pick<FinderView, 'size' | 'revealed'>): boolean {
  const [sx, sy, sz] = view.size
  if (sx !== 5 || sy !== 5 || sz !== 5 || view.revealed.get(WELL_ANY_INDEX) !== WELL_ANY_CORE) return false
  for (const [i, id] of view.revealed) if (WELL_GUIDE.cells[i] !== id) return false
  return true
}

/** Each Well's recipe, by its x. */
export const WELL_RECIPES: ReadonlyMap<number, Arrangement> = new Map(WELL_ITEMS.map((w) => [w.x, wellBuild(w.core.id)]))

/**
 * The Well an arrangement compiles into, or null: exactly a Well's build round one of the six Well Cores. Any other
 * block at the heart, a cell left empty, a corner filled or anything more is no Well.
 */
export function wellItemOf(a: Arrangement | null): WellItemDef | null {
  if (!a || a.size[0] !== 5 || a.size[1] !== 5 || a.size[2] !== 5) return null
  const w = WELL_ITEMS.find((d) => d.core.id === a.cells[WELL_ANY_INDEX])
  if (!w) return null
  const r = WELL_RECIPES.get(w.x)!
  for (let i = 0; i < r.cells.length; i++) if (a.cells[i] !== r.cells[i]) return null
  return w
}

/** What a Well is, on its card. */
export const wellItemAbout = (w: Pick<WellItemDef, 'x'>): string =>
  `A gravity well of ${w.x} Singularity core${w.x === 1 ? '' : 's'}, ready to place. Set it down near you and pick its strength: it pulls from ${radiusOf(w.x)} gibsons away. Pick it up again to carry it.`

/** What the Gravity Well's blueprint says: the Well's size is the core's in the middle. */
export const WELL_BLUEPRINT_ABOUT = 'A gravity well, ready to place: its size is the Well Core you set in the middle, from 1 to 32 Singularity cores. Set it down near you and pick its strength. Pick it up again to carry it.'
