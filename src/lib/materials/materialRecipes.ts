/**
 * materialRecipes.ts - the seven materials' recipes, Hullplate's bulk one (ideation/MATERIALS-2026-12-21.md §6), and
 * Mossweave's (owner, 2026-12-25).
 *
 * A material is a made block (DECK-0009 §2.3, ids 64 to 71), so a compile yields blocks: `count` of `id`. Each recipe is
 * one arrangement, one way round: a layer or a column reads bottom to top, along cyberspace +Y. All but the bulk
 * Hullplate fit a bare hand's reach of 3.
 *
 * Keys and lookups are the real derivation's (PBKDF2, 500,000 rounds), checked by test.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { WELL_CORES, coreBox, wellCoreAbout, wellCoresOpen } from '../gravityWell/wellCore'
import { WELL_ITEMS, WELL_RECIPES, wellItemAbout, wellItemsOpen } from '../gravityWell/wellItem'
import { CINDERROCK, COBALTINE, FERROVEIN, FROSTSHALE, GLOWCORE, GRIDSTONE, MOSSVEIL, PRISMITE, UMBERSLATE, sameArrangement } from '../blueprint/recipes'

export const HULLPLATE = 64
export const CHROMEBLADE = 65
export const DARKGLASS = 66
export const STRUT = 67
export const COIL = 68
export const THRUSTER = 69
export const LENS = 70
export const MOSSWEAVE = 71

const RIMEGLASS = 10
const CANOPY_GLASS = 14

/** Layers of one block each, bottom to top, `wide` by `wide`. */
function sandwich(layers: readonly number[], wide: number): Arrangement {
  const blocks: Array<{ at: [number, number, number]; id: number }> = []
  layers.forEach((id, y) => { for (let z = 0; z < wide; z++) for (let x = 0; x < wide; x++) blocks.push({ at: [x, y, z], id }) })
  return arrangementFrom(blocks)!
}
const column = (ids: readonly number[]): Arrangement => sandwich(ids, 1)

/** A Glowcore with a Coil on each of its six faces. */
const THRUSTER_BUILD = arrangementFrom([
  { at: [1, 1, 1], id: GLOWCORE },
  ...([[0, 1, 1], [2, 1, 1], [1, 0, 1], [1, 2, 1], [1, 1, 0], [1, 1, 2]] as const).map((at) => ({ at, id: COIL })),
])!

export interface MaterialRecipe {
  /** Its blueprint's card id (lib/blueprint/gameCard.ts). */
  cardId: string
  /** Its blueprint's name, and what the smash preview says it compiles. */
  title: string
  recipe: Arrangement
  /** The material it makes, and how many. */
  id: number
  count: number
  /** What the block does, in play: its prize's card and its blueprint's row say it (lib/blueprint/gameCard.ts). */
  about: string
  keyHex: string
  lookup: string
  /**
   * Compiles only where every block was placed by somebody. The ground makes this shape by itself (temperate ground is
   * Mossveil on Umberslate: lib/terrain/generate.ts), so ground left standing among the blocks is no part of a build.
   */
  placedOnly?: boolean
}

/** Both of Hullplate's recipes make the one block. */
const HULLPLATE_ABOUT = 'A solid hull block; plates laid side by side join into one armored skin. It is the body of the Sailfin.'

export const MATERIAL_RECIPES: readonly MaterialRecipe[] = [
  { cardId: 'game:hullplate', title: 'Hullplate', id: HULLPLATE, count: 8, about: HULLPLATE_ABOUT, recipe: sandwich([GRIDSTONE, FERROVEIN, UMBERSLATE], 3),
    keyHex: '36077482319a6a4f4e896b680391f68a88ee30071851698cd28af10c2cc9a40a', lookup: '62e92bc0f85f8ff4d9710b910c8ae2ba45a379c5abb5557ecf9e531c056ebc7d' },
  // Four of the sandwiches side by side: six wide, so it needs the Compiler.
  { cardId: 'game:hullplate-bulk', title: 'Bulk Hullplate', id: HULLPLATE, count: 40, about: HULLPLATE_ABOUT, recipe: sandwich([GRIDSTONE, FERROVEIN, UMBERSLATE], 6),
    keyHex: 'a639406e8f7ec5ef84ce00f49fe74f2a52fa47a9d0247820fd04b2a8b266163c', lookup: '5040ee33809b337fcd8ee6b83c07105614de1c22bbaaf0611d5e7fcb236dfccb' },
  { cardId: 'game:chromeblade', title: 'Chromeblade', id: CHROMEBLADE, count: 4, about: 'A solid, mirror-bright block for rails, bands and trim. It shines with the sky around it.', recipe: sandwich([FROSTSHALE, FERROVEIN, RIMEGLASS], 3),
    keyHex: '04488ecdf93dd04953ff673bfbc5504facc774bca95fb8b3b27c715ead599cde', lookup: '4846e21c091af1f961d7666a195b30393e78477b62084e6d95f81a0e526dbf42' },
  { cardId: 'game:darkglass', title: 'Darkglass', id: DARKGLASS, count: 3, about: 'Smoky glass you can see through but not walk through, for windows, canopies and floors with a view.', recipe: column([CANOPY_GLASS, CINDERROCK, CANOPY_GLASS]),
    keyHex: '5f295c23853a89ef4183437af0e78fc8331c0b53bf1644fb3157ed8abfbdcc49', lookup: '9a28da2793b5ec18e58b30aa15f25cbd8b4f2611c537cd49218f58f1426ff632' },
  { cardId: 'game:strut', title: 'Strut', id: STRUT, count: 3, about: 'A thin spar for frames, rails and legs that reaches out to whatever is beside it. You see past it, but cannot slip through.', recipe: column([FERROVEIN, FERROVEIN, FERROVEIN]),
    keyHex: '081111b384182fdd59bda85ba47992aae4bbbb8632f524ecc29ca84ec277e9f9', lookup: '56e5af7641d86a5073676f96043566f128b7e59dbed600c5ee2b6cfe310c1cb6' },
  { cardId: 'game:coil', title: 'Coil', id: COIL, count: 3, about: 'A wound duct that joins with other Coils in a line. Thrusters are built with it, and so is the Sailfin.', recipe: column([COBALTINE, CINDERROCK, COBALTINE]),
    keyHex: 'f83a0f346ea40fefa483c0186984b6de376fc75128c550896c5925fe6c07b674', lookup: '37c73acf796dd35ff5e6b121bc60d8649690204d98aa1a684d9997e61f1b72a7' },
  { cardId: 'game:thruster', title: 'Thruster', id: THRUSTER, count: 1, about: 'An engine block with an ember-lit mouth that turns toward open air. The Sailfin is built with it.', recipe: THRUSTER_BUILD,
    keyHex: '1ff567acc10d9e215e8b4033610f9761e045013de5cbd8591b91a45c976bf818', lookup: '2cda33308f0cdbea7397586548d9504d4457e8beb48da7cb79471da0f8d461fd' },
  { cardId: 'game:lens', title: 'Lens', id: LENS, count: 3, about: 'A lamp that casts amber light into the dark. With a glowing block behind it, its glass shines in that color, unbroken along a row of Lenses.', recipe: column([CANOPY_GLASS, PRISMITE, CANOPY_GLASS]),
    keyHex: 'b4afd4c7c0be4989cd17d2f85757d8b1ee245805d822dc2649830abebcfa4776', lookup: '619d55c6b5926abd76fc4366ef0bdaa8d38b6a806c4eeb31bf9f70a179f13fdf' },
  // A layer of Mossveil on a layer of Umberslate (owner, 2026-12-25): 18 in, 12 out, by a bare hand.
  { cardId: 'game:mossweave', title: 'Mossweave', id: MOSSWEAVE, count: 12, about: 'A block you can walk on and climb. With gravity on, it holds your feet to its walls and ceilings, so they become your floor.', recipe: sandwich([UMBERSLATE, MOSSVEIL], 3), placedOnly: true,
    keyHex: 'ebb6096bf49c5ba0ad49b364626d3fcab64b31956547572a1c81de799724d2ea', lookup: 'd9f4ff75a3390ef56af903b1b93f548e8542f62f7209dcb10f93f0f77b4890e0' },
]

/**
 * The Well Cores (lib/gravityWell/wellCore.ts) as made blocks with blueprints of their own, one way round each as their
 * cards show them: listed with the materials, but compiled upright, turned about +Y any way (smash.ts compile, wellCoreOf), and only where
 * they are open (wellCoresOpen).
 */
export const WELL_CORE_MATERIALS: readonly MaterialRecipe[] = WELL_CORES.map((w) => ({
  cardId: w.cardId, title: w.name, recipe: coreBox(w.box), id: w.id, count: 1, about: wellCoreAbout(w), keyHex: w.keyHex, lookup: w.lookup,
}))

/**
 * The Wells (lib/gravityWell/wellItem.ts), each a made block with a blueprint of its own, round the Well Core of its size:
 * listed with the materials, compiled from their own copy (smash.ts compile, wellItemOf), and only where they are open
 * (wellItemsOpen). Each is the same from every side.
 */
export const WELL_ITEM_MATERIALS: readonly MaterialRecipe[] = WELL_ITEMS.map((w) => ({
  cardId: w.cardId, title: w.name, recipe: WELL_RECIPES.get(w.x)!, id: w.id, count: 1, about: wellItemAbout(w), keyHex: w.keyHex, lookup: w.lookup,
}))

/** The recipe an arrangement is, exactly, or null. */
export const materialRecipeOf = (a: Arrangement): MaterialRecipe | null => MATERIAL_RECIPES.find((r) => sameArrangement(a, r.recipe)) ?? null
export const materialByCard = (cardId: string | undefined): MaterialRecipe | null =>
  MATERIAL_RECIPES.find((r) => r.cardId === cardId) ?? (wellCoresOpen() ? WELL_CORE_MATERIALS.find((r) => r.cardId === cardId) : undefined) ??
  (wellItemsOpen() ? WELL_ITEM_MATERIALS.find((r) => r.cardId === cardId) : undefined) ?? null
/** What a made block does, from its blueprint: a material's, a Well Core's or a Well's. */
export const madeAbout = (id: number): string | undefined => (MATERIAL_RECIPES.find((m) => m.id === id) ?? WELL_CORE_MATERIALS.find((m) => m.id === id) ?? WELL_ITEM_MATERIALS.find((m) => m.id === id))?.about
