/**
 * gameBlueprint.ts - the game's own blueprints, its gifts: the Compiler's,
 * and the Quarry Charge's (DECK-0010 §8.4 to §8.6), granted the same way.
 *
 * The Compiler's (owner,
 * 2026-11-27: "once a user collects at least 1 of the block types that are in
 * the compiler recipe, they should get the blueprint for the compiler
 * automatically added to their inventory. the blueprint should have the full
 * preview of the compiler").
 *
 * - The trigger: the first time the identity on screen holds at least one
 *   block of a type in the recipe (Ferrovein, Rustband or Glowcore), by its
 *   TERRAIN inventory. Checked whenever the inventory changes and whenever
 *   BLUEPRINTS loads, so a player who already holds one gets it at once.
 * - Kept per npub with the rest of BLUEPRINTS (IndexedDB, keyed by owner;
 *   switching identity never deletes): the card itself is the mark, so it is
 *   granted once and stays (archived or not).
 * - What it is: a built-in blueprint like the recipe itself. No published
 *   record and no card event: a tool prize comes only from the game's own
 *   recipe (DECK-0010 §8.1), and a smash of the recipe never reads records
 *   (smash.ts compile). Every block revealed; the prize public, with real
 *   pictures of the Compiler's model. Its maker is the game (GAME_MAKER),
 *   and it is never placed (its source is 'game').
 *
 * The Quarry Charge's (owner, 2026-11-27: "the game's Quarry Charge blueprint
 * is granted the first time an identity collects any one of its four block
 * types"): the same in every way, for Umberslate, Rustband, Cinderrock or
 * Ferrovein, with its own model's pictures (quarryModel.ts). Its prize is a
 * tool, so it wears the orange item mark too (itemMark.ts).
 *
 * The Missile Battery's (DECK-0010 §8.13) is not earned by a block: it is due
 * once the identity holds the Missile's blueprint (due). Nor are Salvage's
 * three (SALVAGE_GIFTS): each is due once the one before it has done its part. The Quarry Charge+'s (QUARRY_PLUS_GIFT)
 * is due once a hundred charges were placed, on all your devices together.
 */

import type { NostrEvent } from '../events'
import { gameCardKept, gameCardMissing, gameCardThere, useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { terrainSession, useTerrain } from '../../store/useTerrain'
import { holdBlueprintUnlocks, newUnlockBatch, raiseBlueprintUnlock } from '../../store/blueprintUnlock'
import { collectedFor, inventoryRecordFor, useInventorySync } from '../../store/inventorySync'
import { miningRecordFor, useMiningStats } from '../../store/miningStats'
import { totalsOf as miningTotals } from '../miningRecord'
import { inTurn } from '../claimRow'
import { bytesFromCells, recordTemplate, sealPrize, sheetShape, toBase64, type Arrangement, type Prize, type PrizeView, type RecordEvent } from './format'
import { hexToBytes } from '../events'
import { yieldTask } from '../hopStage'
import { BASALTINE, CHRONITE, CINDERROCK, COMPILER_RECIPE, FERROVEIN, FROSTSHALE, GLOWCORE, MISSILE_BATTERY_RECIPE, MISSILE_RECIPE, PRISMITE, QUARRY_CHARGE_COUNT, QUARRY_CHARGE_RECIPE, QUARRY_PLUS_COUNT, QUARRY_PLUS_RECIPE, RUSTBAND, SALVAGE_1_RECIPE, SALVAGE_2_RECIPE, SALVAGE_3_RECIPE, SWARM_POD_RECIPE, UMBERSLATE } from './recipes'
import { BATTERY_CARD_ID, BATTERY_KEY_HEX, BATTERY_LOOKUP, BATTERY_NAME, COMPILER_CARD_ID, FLARE_CARD_ID, FLARE_KEY_HEX, FLARE_LOOKUP, GAME_MAKER, MISSILE_CARD_ID, MISSILE_KEY_HEX, MISSILE_LOOKUP, POD_CARD_ID, POD_KEY_HEX, POD_LOOKUP, POD_NAME, QUARRY_CARD_ID, QUARRY_KEY_HEX, QUARRY_LOOKUP, QUARRY_PLUS_CARD_ID, QUARRY_PLUS_KEY_HEX, QUARRY_PLUS_LOOKUP, QUARRY_PLUS_NAME } from './gameCard'
import { MISSILE_BATTERY_COUNT, MISSILE_COUNT } from '../swarm/swarmRules'
import { CANOPY_GLASS, COBALTINE, FLARE_RECIPE, LUMENWOOD, GLOWCORE as FLARE_GLOWCORE } from '../flare/flareRecipe'
import { AURORA_KEY_HEX, AURORA_LOOKUP, AURORA_RECIPE, AURORA_TYPES } from '../aurora/auroraRecipe'
import { MARKER_KEY_HEX, MARKER_LOOKUP, MARKER_RECIPE, MARKER_TYPES } from '../marker/markerRecipe'
import { markerOn, markersGranted } from '../marker/markerFlag'
import { MARKER_CARD_ID, MARKER_PRIZE_NAME, MARKER_WHAT } from './gameCard'
import { AURORA_CARD_ID, AURORA_NAME, SALVAGE_CARD_IDS, SALVAGE_KEYS, VOIDSIREN_CARD_ID, salvageWhat } from './gameCard'
import { VOIDPEARL, VOIDSIREN_KEY_HEX, VOIDSIREN_LOOKUP, VOIDSIREN_NAME, VOIDSIREN_RECIPE } from '../voidsiren/recipe'
import { CELLS_NEEDED, ROOMS_NEEDED, salvageName, salvageProgress, type SalvageTier } from '../salvage/salvage'
import { BLUEPRINT_SHIPS, SHIP_KINDS, shipToolName, type BlueprintShip, type ShipKind } from '../ships/shipDef'
import { AMMO_CAN_CARD_ID, AMMO_CAN_COUNT, AMMO_CAN_KEY_HEX, AMMO_CAN_LOOKUP, AMMO_CAN_NAME, AMMO_CAN_RECIPE, AMMO_CAN_WHAT } from '../ships/ammoCan'
import { ownsShip } from '../terrain/terrainDb'
import { shipOpen } from '../ships/released'
import { craftAny, unlocked, type UnlockRule } from './unlockRules'
import type { ShardModel } from 'sno-core/shards'
import { MATERIAL_GIFTS, WELL_CORE_GIFTS, WELL_GIFT } from '../materials/materialGifts'
import { wellCoresOpen } from '../gravityWell/wellCore'
import { wellItemsOpen } from '../gravityWell/wellItem'
import { materialsOn } from '../materials/released'

export { COMPILER_CARD_ID, GAME_MAKER, GAME_NO_DEPLOY, QUARRY_CARD_ID, QUARRY_KEY_HEX, QUARRY_LOOKUP, QUARRY_NO_DEPLOY, gameNoDeploy, isGameCard } from './gameCard'

/** The Compiler recipe's key and lookup (PBKDF2-SHA256, 500,000 rounds; checked by test against the real derivation). */
export const COMPILER_KEY_HEX = '593eabd69f12d642d07764e4a7599d1ce1aa1f75912928ef892dfdead5821e77'
export const COMPILER_LOOKUP = '84b131f9c9fd4fe30f118e8c115e7dfd86c7debd3d2f7cef26ddddae053f8564'
/** The block types that earn it. */
export const COMPILER_TYPES: readonly number[] = [FERROVEIN, RUSTBAND, GLOWCORE]
/** What a screen reader hears when it arrives (the NEW BLUEPRINT chip: hud/BlueprintUnlockChip.tsx). */
export const COMPILER_FOUND = 'You found the Compiler blueprint'
/** The block types that earn the Quarry Charge's blueprint: any one of its four. */
export const QUARRY_TYPES: readonly number[] = [UMBERSLATE, RUSTBAND, CINDERROCK, FERROVEIN]
/** What a screen reader hears when it arrives (the NEW BLUEPRINT chip: hud/BlueprintUnlockChip.tsx). */
export const QUARRY_FOUND = 'You found the Quarry Charge blueprint'

type Pictures = Partial<Record<PrizeView, string>>

/** One of the game's own blueprints: what it is, what earns it, and how its pictures are drawn. */
export interface GameGift {
  cardId: string
  title: string
  /** The prize said in words, where no picture could be drawn. */
  text: string
  recipe: Arrangement
  keyHex: string
  lookup: string
  prize: Prize
  types: readonly number[]
  /**
   * When it is due, where that is not holding a block of `types` (holdsTypeOf): the Missile Battery's, once its owner
   * holds the Missile's blueprint. Asked only before it is granted.
   */
  due?: (owner: string, counts: Readonly<Record<number, number>>) => boolean
  /** What earns it, as a rule (unlockRules.ts), in place of `types` and `due`: how a new recipe states its own condition. */
  unlock?: UnlockRule
  /** What a screen reader hears when it arrives. */
  found: string
  draw: () => Promise<Pictures>
  /** Its prize hidden on the card (the beacon flare's guide: which flare a build makes is its centre block's). */
  hidePrize?: boolean
  /**
   * When its pictures' look was made, as its record's created_at (unix
   * seconds; FIRST_LOOK when unset): a card whose record is older shows an
   * older look, or none, and is drawn again (redrawIfStale). The record's
   * tags stay the spec's own.
   */
  lookAt?: number
}

/** When the game's first pictures were drawn: a card's look when its gift names none (lookAt). */
const FIRST_LOOK = 1_795_000_000
/** A gift's look, as its records' created_at. */
const lookOf = (gift: Pick<GameGift, 'lookAt'>): number => gift.lookAt ?? FIRST_LOOK

/** A model's colours lifted for its pictures, its darks the most: near-black faces, clear in the world's light and glow, are lost on the sheet's dark frames. */
export const liftDark = (m: ShardModel): ShardModel => ({ ...m, facecolors: m.facecolors?.map((c) => c.map((v) => Math.max(0, v) ** 0.55) as typeof c) })

/** The pictures of a model, as a render (empty where there is no canvas). */
async function drawModel(load: () => Promise<ShardModel | null>): Promise<Pictures> {
  try {
    const [m, { prizeImagesWhole }] = await Promise.all([load(), import('./prizeViews')])
    return m ? await prizeImagesWhole(m, 'render', ['iso', 'z', 'y', 'x']) : {}
  } catch { return {} }
}

/** The Missile card's pictures: the swarm's dart, drawn from its shape in code (lib/swarm/missileModel.ts). */
async function drawMissile(): Promise<Pictures> {
  try {
    const [{ missileGeometry }, { geometryImages }] = await Promise.all([import('../swarm/missileModel'), import('./prizeViews')])
    return geometryImages(missileGeometry(), 'render', ['iso', 'z', 'y', 'x'])
  } catch { return {} }
}

export const COMPILER_GIFT: GameGift = {
  cardId: COMPILER_CARD_ID, title: 'The Compiler', text: 'The Compiler: the hammer that compiles blueprints.',
  recipe: COMPILER_RECIPE, keyHex: COMPILER_KEY_HEX, lookup: COMPILER_LOOKUP, prize: { type: 'tool', tool: 'compiler' },
  types: COMPILER_TYPES, found: COMPILER_FOUND,
  draw: () => drawModel(async () => (await import('./compilerModel')).compilerModel()),
}

export const QUARRY_GIFT: GameGift = {
  cardId: QUARRY_CARD_ID, title: 'The Quarry Charge', text: 'Seven Quarry Charges: place one and it clears the blocks round it.',
  recipe: QUARRY_CHARGE_RECIPE, keyHex: QUARRY_KEY_HEX, lookup: QUARRY_LOOKUP, prize: { type: 'tool', tool: 'quarry-charge', count: QUARRY_CHARGE_COUNT },
  // The Tri-Pack (owner, 2026-11-28); the box of #952 was drawn at 1_795_000_000.
  types: QUARRY_TYPES, found: QUARRY_FOUND, lookAt: 1_795_000_001,
  draw: () => drawModel(async () => (await import('./quarryModel')).quarryModel()),
}

/** How many charges placed earn the Quarry Charge+'s blueprint. */
export const QUARRY_PLUS_AFTER = 100
/** What a screen reader hears when it arrives. */
export const QUARRY_PLUS_FOUND = 'You found the Quarry Charge+ blueprint'

/**
 * The Quarry Charge+'s (owner, 2026-12-24: "you obtain it once when you use 100 quarry charges or more"): due once
 * MINING counts a hundred charges placed over all your devices, the ones from before it existed too. Not among
 * GAME_GIFTS, as the Voidsiren's is not: its build is named, and warned about, only for somebody who has it.
 */
export const QUARRY_PLUS_GIFT: GameGift = {
  cardId: QUARRY_PLUS_CARD_ID, title: QUARRY_PLUS_NAME, text: `Seven ${QUARRY_PLUS_NAME}: place one and it clears a 15x15x15 area.`,
  recipe: QUARRY_PLUS_RECIPE, keyHex: QUARRY_PLUS_KEY_HEX, lookup: QUARRY_PLUS_LOOKUP, prize: { type: 'tool', tool: 'quarry-charge-plus', count: QUARRY_PLUS_COUNT },
  types: [], unlock: { kind: 'counted', stat: 'charges', min: QUARRY_PLUS_AFTER }, found: QUARRY_PLUS_FOUND, lookAt: 1_798_100_000,
  draw: () => drawModel(async () => { const m = await (await import('./quarryModel')).quarryModel('plus'); return m && liftDark(m) }),
}

/** The block types that earn the beacon flare's blueprint: any one of its four fixed ones. */
export const FLARE_TYPES: readonly number[] = [COBALTINE, LUMENWOOD, FLARE_GLOWCORE, CANOPY_GLASS]
/** What a screen reader hears when it arrives (the NEW BLUEPRINT chip: hud/BlueprintUnlockChip.tsx). */
export const FLARE_FOUND = 'You found the Beacon Flare blueprint'

/**
 * The beacon flare's (owner, 2026-12-11): one guide for every flare recipe, its centre the unknown block (any block
 * of your choice goes there), its prize hidden, never matched against (lib/flare/flareRecipe.ts). Granted as the
 * others are, the first time an identity holds one of the recipe's known blocks, a Cobaltine, Lumenwood, Glowcore or
 * Canopy glass ("you should get the flare blueprint only when you've collected one of the known blocks in the recipe,
 * not ANY block"): the centre is never among its types, so no other block, the unknown one included, reveals it.
 */
export const FLARE_GIFT: GameGift = {
  cardId: FLARE_CARD_ID, title: 'Beacon Flare', text: 'A beacon flare in the color of the block in the bottom center. Place it to light it.',
  recipe: FLARE_RECIPE, keyHex: FLARE_KEY_HEX, lookup: FLARE_LOOKUP, prize: { type: 'tool', tool: 'beacon-flare', block: FLARE_GLOWCORE },
  types: FLARE_TYPES, found: FLARE_FOUND, hidePrize: true,
  // Its prize hidden (owner, 2026-12-11): no picture is drawn, and the sealed one is never opened; a smash of a recipe
  // makes that recipe's own flare (smash.ts).
  draw: async () => ({}),
}

/** What a screen reader hears when the swarm pod's and the missile's blueprints arrive. */
export const POD_FOUND = 'You found the Swarm Pod blueprint'
export const MISSILE_FOUND = 'You found the Missile blueprint'

/**
 * The swarm pod's (owner, 2026-12-14; DESIGN-2026-12-16 §1.1, taken as recommended): shown once you hold a Chronite,
 * its one crown block. Gridstone is everywhere, so the usual "any of its blocks" rule would show it to everyone at once.
 */
export const POD_GIFT: GameGift = {
  cardId: POD_CARD_ID, title: POD_NAME, text: 'The Swarm Pod: a missile launcher worn on your back. Hold LAUNCH with it.',
  recipe: SWARM_POD_RECIPE, keyHex: POD_KEY_HEX, lookup: POD_LOOKUP, prize: { type: 'tool', tool: 'swarm-pod' },
  // The Hex Hive (owner, 2026-12-17): a card granted before it, described with no pictures at 1_795_000_000, is made
  // again once with them; a remake with no canvas keeps the card as it is and tries again later.
  types: [CHRONITE], found: POD_FOUND, lookAt: 1_795_000_003,
  draw: () => drawModel(async () => (await import('./podModel')).podModel()),
}

/**
 * The missile's: shown once you hold any one of its blocks, as every other blueprint (owner, 2026-12-17: "you should
 * get the missile blueprint as soon as you find one of the materials in the blueprint, just like any other
 * blueprint"); its card says it needs the Swarm Pod (gameCard.ts gameRequires).
 */
export const MISSILE_GIFT: GameGift = {
  cardId: MISSILE_CARD_ID, title: 'Missiles', text: 'Fifty missiles for the Swarm Pod.',
  recipe: MISSILE_RECIPE, keyHex: MISSILE_KEY_HEX, lookup: MISSILE_LOOKUP, prize: { type: 'tool', tool: 'missile', count: MISSILE_COUNT },
  types: [CINDERROCK, BASALTINE, FROSTSHALE, PRISMITE], found: MISSILE_FOUND,
  // The missile the swarm fires as its prize (owner, 2026-12-17: "i'd like the missile's model to be shown as the prize
  // (but x50)"); its count is the PRIZE line, "50 Missiles". A card granted before (described, at 1_795_000_000 saying
  // ten, or at 1_795_000_002 saying fifty) is made again once with the pictures.
  lookAt: 1_795_000_004,
  draw: () => drawMissile(),
}

/** What a screen reader hears when the Missile Battery's blueprint arrives. */
export const BATTERY_FOUND = 'You found the Missile Battery blueprint'

/** Whether `owner` holds the Missile's blueprint, archived or not: what makes the Missile Battery's due. */
export const holdsMissileCard = (owner: string): boolean => holdsGameCard(owner, MISSILE_CARD_ID)

/**
 * The Missile Battery's (DECK-0010 §8.13; owner, 2026-12-18: "4 missile blueprint builds adjacent in a bundle of four
 * ... 400 missiles in one smash"): four missiles built as one, 400 missiles in one smash. Due once you hold the
 * Missile's blueprint, so it comes right after it, and checked after it (GAME_GIFTS). Its card shows its own model, four
 * drums of the Swarm Pod's missiles racked round a mast (batteryModel.ts; owner, 2026-12-25), its PRIZE line "400 Missiles", and REQUIRES The
 * Swarm Pod, as the Missile's does (gameCard.ts gameRequires).
 */
export const BATTERY_GIFT: GameGift = {
  cardId: BATTERY_CARD_ID, title: BATTERY_NAME, text: 'Four hundred missiles for the Swarm Pod, from four missiles built as one.',
  recipe: MISSILE_BATTERY_RECIPE, keyHex: BATTERY_KEY_HEX, lookup: BATTERY_LOOKUP, prize: { type: 'tool', tool: 'missile', count: MISSILE_BATTERY_COUNT },
  types: [CINDERROCK, BASALTINE, FROSTSHALE, PRISMITE], due: (owner) => holdsMissileCard(owner), found: BATTERY_FOUND,
  // Its own look, so no other card's redraw moves it: a card drawn with the four darts, at 1_795_000_006, is made
  // again once with the rack's pictures.
  lookAt: 1_798_200_000,
  draw: () => drawModel(async () => (await import('./batteryModel')).batteryModel()),
}

/** What a screen reader hears when the Aurora's blueprint arrives. */
export const AURORA_FOUND = 'You found the Aurora blueprint'

/**
 * The Aurora's (DECK-0010 §8.7; owner, 2026-12-15): due the first time an identity holds any one of its five blocks,
 * Driftsilt, Rimeglass, Prismite, Glowcore or the Auroric (owner, 2026-12-17: "just like any other blueprint"; the
 * DECK's suggestion of the Auroric alone is the client's to take or not).
 */
export const AURORA_GIFT: GameGift = {
  cardId: AURORA_CARD_ID, title: AURORA_NAME, text: 'The Aurora: place it and it colors the sky of the h12 region you are in, in a color you pick.',
  recipe: AURORA_RECIPE, keyHex: AURORA_KEY_HEX, lookup: AURORA_LOOKUP, prize: { type: 'tool', tool: 'aurora' },
  // The Sky Projector (owner, 2026-12-18), the prize toy and the machine in the room (lib/aurora/auroraModel.ts), as
  // the pod's card shows the Hex Hive: a card granted before it, drawn with the crystal at 1_795_000_000, is made
  // again once with the projector's pictures.
  types: AURORA_TYPES, found: AURORA_FOUND, lookAt: 1_795_000_005,
  draw: () => drawModel(async () => (await import('../aurora/auroraModel')).auroraModel()),
}

/** A ship's card pictures: the look side's model of it (lib/ships/looks.ts), or its recipe as cubes (lib/ships/shipToy.ts). */
async function drawShip(kind: ShipKind): Promise<Pictures> {
  try {
    const [{ shipToyGeometry }, { geometryImages }, { shipLook }] = await Promise.all([import('../ships/shipToy'), import('./prizeViews'), import('../ships/flight'), import('../ships/looks')])
    // A model in a chunk of its own (the Brawler's) is waited for, or its pictures would be empty.
    await shipLook(kind.id).model?.load()
    return geometryImages((shipLook(kind.id).geometry ?? (() => shipToyGeometry(kind)))(), 'render', ['iso', 'z', 'y', 'x'])
  } catch { return {} }
}

/**
 * A ship's blueprint (owner, 2026-12-21; lib/ships/shipDef.ts): one per kind whose recipe the code holds, shown once
 * you hold one of the kind's unlock blocks, or have crafted a material it is built of.
 */
export const shipGift = (kind: BlueprintShip): GameGift => ({
  cardId: kind.cardId, title: kind.name, text: `${kind.name}: a ship you fly. Tap its slot to get in, and again to get out.`,
  recipe: kind.recipe, keyHex: kind.keyHex, lookup: kind.lookup, prize: { type: 'tool', tool: 'ship', ship: kind.id },
  // With no block named to hold, it is earned by crafting any material its recipe asks for (owner, 2026-12-21).
  types: kind.unlock, ...(kind.unlock.length ? {} : { unlock: craftAny(kind.recipe) }), found: `You found the ${kind.name.replace(/^The /, '')} blueprint`, lookAt: 1_795_000_007,
  draw: () => drawShip(kind),
})
/** One for each kind whose recipe the code holds (lib/ships/shipDef.ts BLUEPRINT_SHIPS). */
export const SHIP_GIFTS: readonly GameGift[] = BLUEPRINT_SHIPS.map(shipGift)

/** The game's gifts, in the order they are checked. */
export const GAME_GIFTS: readonly GameGift[] = [COMPILER_GIFT, QUARRY_GIFT, FLARE_GIFT, POD_GIFT, MISSILE_GIFT, BATTERY_GIFT, AURORA_GIFT]

/** A ship's gift is given, listed and counted only once that ship is out (lib/ships/released.ts). */
// A ship's blueprint is listed where its kind is open and the materials it is built of exist: nobody could build it without them.
const shipGifts = (): GameGift[] => !materialsOn() ? [] : SHIP_GIFTS.filter((g) => g.prize.type === 'tool' && g.prize.tool === 'ship' && shipOpen(g.prize.ship))

/**
 * When each Salvage's blueprint is due (owner, 2026-12-21), one at a time, whatever blocks are held: I once you made the
 * Compiler (a preview's grant is not one made), II once CELLS_NEEDED salvaged blocks were picked up, III once that
 * happened in ROOMS_NEEDED different rooms; II and III only with the one before it held. Counted over all your devices.
 */
const SALVAGE_DUE: Readonly<Record<SalvageTier, (owner: string) => boolean>> = {
  1: (owner) => inventoryRecordFor(owner).tools.compiler !== undefined || ((!terrainSession || terrainSession.owner === owner) && useTerrain.getState().inventory.compiler === 'made'),
  2: (owner) => holdsGameCard(owner, SALVAGE_CARD_IDS[1]) && salvageProgress(inventoryRecordFor(owner)).cells >= CELLS_NEEDED,
  3: (owner) => holdsGameCard(owner, SALVAGE_CARD_IDS[2]) && salvageProgress(inventoryRecordFor(owner)).rooms >= ROOMS_NEEDED,
}

const salvageGift = (tier: SalvageTier, recipe: Arrangement): GameGift => ({
  cardId: SALVAGE_CARD_IDS[tier], title: salvageName(tier),
  text: `${salvageName(tier)}: ${salvageWhat(tier)}`,
  recipe, keyHex: SALVAGE_KEYS[tier].key, lookup: SALVAGE_KEYS[tier].lookup, prize: { type: 'tool', tool: 'salvage', tier },
  types: [], due: SALVAGE_DUE[tier], found: `You found the ${salvageName(tier)} blueprint`, lookAt: 1_795_000_009 + tier,
  draw: async () => {
    try {
      const [{ salvageGeometry }, { geometryImages }] = await Promise.all([import('../salvage/salvageModel'), import('./prizeViews')])
      return geometryImages(salvageGeometry(tier), 'render', ['iso', 'z', 'y', 'x'])
    } catch { return {} }
  },
})

/** Salvage's three, in order. Not among GAME_GIFTS, whose recipes are everyone's: these come later (knownBuilds.ts CARD_BUILDS). */
export const SALVAGE_GIFTS: readonly GameGift[] = [salvageGift(1, SALVAGE_1_RECIPE), salvageGift(2, SALVAGE_2_RECIPE), salvageGift(3, SALVAGE_3_RECIPE)]
/** What a screen reader hears when the Voidsiren's blueprint arrives. */
export const VOIDSIREN_FOUND = 'You found the Voidsiren blueprint'

/**
 * The Voidsiren's (owner, 2026-12-23; lib/voidsiren/recipe.ts): shown once you hold a Voidpearl, its one rare block, as
 * the Swarm Pod's comes with a Chronite. Not among GAME_GIFTS, as Salvage's are not: a build of it is named, and warned
 * about, only for somebody who has it (knownBuilds.ts CARD_BUILDS). Its pictures are the instrument itself.
 */
export const VOIDSIREN_GIFT: GameGift = {
  cardId: VOIDSIREN_CARD_ID, title: VOIDSIREN_NAME, text: 'A kalimba grown in the void. Play it anywhere, or open what a melody has locked.',
  recipe: VOIDSIREN_RECIPE, keyHex: VOIDSIREN_KEY_HEX, lookup: VOIDSIREN_LOOKUP, prize: { type: 'tool', tool: 'voidsiren' },
  types: [VOIDPEARL], found: VOIDSIREN_FOUND, lookAt: 1_798_000_000,
  draw: async () => { try { return await (await import('../voidsiren/pictures')).voidsirenPictures() } catch { return {} } },
}

/** What a screen reader hears when the Region Marker's blueprint arrives. */
export const MARKER_FOUND = 'You found the Region Marker blueprint'

/**
 * The Region Marker's (DECK-0010 §8.19; owner, 2026-12-27; lib/marker/markerRecipe.ts): shown once you hold any one of
 * its four blocks, as every blueprint is (on a preview opened with `?marker=<n>`, at once), and only while the Marker is on (lib/marker/markerFlag.ts). Not among
 * GAME_GIFTS while it is behind its switch: a build of it is named only for somebody who has its card (knownBuilds.ts
 * CARD_BUILDS). Its pictures are the Tablet Disc itself (lib/marker/markerModel.ts).
 */
export const MARKER_GIFT: GameGift = {
  cardId: MARKER_CARD_ID, title: MARKER_PRIZE_NAME, text: `${MARKER_PRIZE_NAME}: ${MARKER_WHAT}`,
  recipe: MARKER_RECIPE, keyHex: MARKER_KEY_HEX, lookup: MARKER_LOOKUP, prize: { type: 'tool', tool: 'region-marker' },
  types: MARKER_TYPES, found: MARKER_FOUND, lookAt: 1_798_300_000,
  // Due once you hold any of its four blocks, or at once on a preview opened with `?marker=<n>`, which grants Markers to
  // test with (lib/marker/markerFlag.ts markersGranted: never on the production host), so the blueprint is there to examine.
  due: (_owner, counts) => markersGranted() > 0 || MARKER_TYPES.some((id) => (counts[id] ?? 0) > 0),
  draw: () => drawModel(async () => (await import('../marker/markerModel')).markerModel()),
}

/** What a screen reader hears when the Ammo Can's blueprint arrives. */
export const AMMO_CAN_FOUND = 'You found the Ammo Can blueprint'

/** The kinds of ship with a gatling: WEAPON has FIRE (lib/ships/shipDef.ts). */
const GUN_SHIPS: readonly ShipKind[] = SHIP_KINDS.filter((k) => k.weapon?.includes('fire'))

/**
 * Whether `owner` owns a ship with a gatling: one made on any device (the synced record), or one on this device's bag,
 * a preview's grant included (made or granted, coordinator 2026-12-29).
 */
export const ownsGunShip = (owner: string): boolean =>
  GUN_SHIPS.some((k) => inventoryRecordFor(owner).tools[shipToolName(k)] !== undefined || ((!terrainSession || terrainSession.owner === owner) && ownsShip(useTerrain.getState().inventory, k.id)))

/**
 * The Ammo Can's (Brawler slice 3; coordinator, 2026-12-29, the owner may change it; lib/ships/ammoCan.ts): due once you
 * own a ship with a gatling, made or granted. Not among GAME_GIFTS, as the Quarry Charge+'s is not: a build of it is
 * named, and warned about, only for somebody who has it (knownBuilds.ts CARD_BUILDS). Its pictures are the can itself.
 */
export const AMMO_CAN_GIFT: GameGift = {
  cardId: AMMO_CAN_CARD_ID, title: AMMO_CAN_NAME, text: AMMO_CAN_WHAT,
  recipe: AMMO_CAN_RECIPE, keyHex: AMMO_CAN_KEY_HEX, lookup: AMMO_CAN_LOOKUP, prize: { type: 'tool', tool: 'ammo-can', count: AMMO_CAN_COUNT },
  types: [], due: (owner) => ownsGunShip(owner), found: AMMO_CAN_FOUND, lookAt: 1_798_300_000,
  draw: async () => {
    try {
      const [{ ammoCanGeometry }, { geometryImages }] = await Promise.all([import('../ships/ammoCanModel'), import('./prizeViews')])
      return geometryImages(ammoCanGeometry(), 'render', ['iso', 'z', 'y', 'x'])
    } catch { return {} }
  },
}
/** Given where its materials can be made and a ship with a gatling is out (lib/ships/released.ts). */
const ammoGifts = (): GameGift[] => (materialsOn() && GUN_SHIPS.some((k) => shipOpen(k.id)) ? [AMMO_CAN_GIFT] : [])

/** Every gift given on this page, in the order they are checked: the game's, a ship's once it is out, the materials' where they can be made, a Well's where Wells are open, the Ammo Can's once a ship with a gatling is out, the Voidsiren's, the Region Marker's while it is on, the Quarry Charge+'s, and Salvage's. */
export const gameGifts = (): readonly GameGift[] => [...GAME_GIFTS, ...shipGifts(), ...(materialsOn() ? MATERIAL_GIFTS : []), ...(materialsOn() && wellCoresOpen() ? WELL_CORE_GIFTS : []), ...(materialsOn() && wellItemsOpen() ? [WELL_GIFT] : []), ...ammoGifts(), VOIDSIREN_GIFT, ...(markerOn() ? [MARKER_GIFT] : []), QUARRY_PLUS_GIFT, ...SALVAGE_GIFTS]

/**
 * A game blueprint's record: every block shown, the prize public with its pictures (or described, with none). A record
 * with no pictures of a prize that has them (its model not read: offline, or a deploy mid-session) is dated just
 * before its look, so it is drawn again once pictures can be drawn (review of #1317).
 */
export async function giftRecord(gift: GameGift, views: Pictures): Promise<RecordEvent> {
  const shown = Object.keys(views).length > 0
  const sheet = {
    ...sheetShape(gift.recipe, () => true),
    lock: 'standard' as const,
    prize: gift.hidePrize
      ? { reveal: 'hidden' as const, name: gift.title }
      : shown
        ? { reveal: 'render' as const, name: gift.title, views }
        : { reveal: 'description' as const, text: gift.text, name: gift.title },
  }
  const sealed = await sealPrize(hexToBytes(gift.keyHex), gift.prize)
  const createdAt = !gift.hidePrize && !shown ? lookOf(gift) - 1 : lookOf(gift)
  const t = recordTemplate({ lookup: gift.lookup, sheet, sealed, title: gift.title, createdAt })
  return { ...t, id: gift.cardId, pubkey: GAME_MAKER, sig: '' }
}

/** Whether a game card's record shows an older look of its prize than the gift's own (lookAt), or none; never a hidden prize's. */
export function staleLook(gift: Pick<GameGift, 'lookAt' | 'hidePrize'>, record: { created_at: number }): boolean {
  return !gift.hidePrize && record.created_at < lookOf(gift)
}

/** The Compiler's blueprint record. */
export const compilerRecord = (views: Pictures): Promise<RecordEvent> => giftRecord(COMPILER_GIFT, views)

/** Whether `counts` holds at least one block of a type in the gift's recipe. */
export const holdsTypeOf = (gift: GameGift, counts: Readonly<Record<number, number>>): boolean => gift.types.some((id) => (counts[id] ?? 0) > 0)
/** Whether `owner` holds the game's blueprint `cardId`, archived or not. */
const holdsGameCard = (owner: string, cardId: string): boolean => useBlueprints.getState().cards.some((c) => c.rowKey === `${owner}/${cardId}`)
/** Whether a gift is due for `owner` holding `counts`: its own rule (unlock, or due), or else a block of its recipe held. */
export const giftDue = (gift: GameGift, owner: string, counts: Readonly<Record<number, number>>): boolean => (gift.unlock ? unlocked(gift.unlock, { collected: counts, holdsCard: (c) => holdsGameCard(owner, c), counted: (stat) => miningTotals(miningRecordFor(owner)).c[stat] }) : gift.due ? gift.due(owner, counts) : holdsTypeOf(gift, counts))
/** Whether `counts` holds at least one block of a type in the Compiler's recipe. */
export const holdsRecipeType = (counts: Readonly<Record<number, number>>): boolean => holdsTypeOf(COMPILER_GIFT, counts)

const granting = new Set<string>()

/**
 * Grant a game blueprint to `owner` now if it is due: BLUEPRINTS loaded for
 * that owner, a block of its recipe held, and no such card yet. Returns
 * whether it granted. `draw` makes the pictures (tests pass their own);
 * `batch` is the notice it shares with the others due at the same moment.
 */
export async function grantGiftIfDue(gift: GameGift, owner: string, counts: Readonly<Record<number, number>>, draw: () => Promise<Pictures> = gift.draw, batch?: number): Promise<boolean> {
  const bp = useBlueprints.getState()
  const busy = `${gift.cardId}|${owner}`
  if (!owner || bp.owner !== owner || bp.loadedFor !== owner || granting.has(busy)) return false
  const rowKey = `${owner}/${gift.cardId}`
  const had = bp.cards.find((c) => c.rowKey === rowKey)
  // Already granted: drawn again if its pictures show an older look, and never granted twice.
  if (had) { if (staleLook(gift, had.record)) drawSoon(gift, owner, draw); return false }
  if (!giftDue(gift, owner, counts)) return false
  if (gift.unlock?.kind !== 'counted') return grantNow(gift, owner, draw, batch)
  // Counted for every tab at once: one of them has the notice, and the others take the card quietly.
  granting.add(busy)
  return inTurn(`onosendai:gift:${rowKey}`, async () => {
    const got = await grantNow(gift, owner, draw, batch, await gameCardThere(rowKey))
    if (got) await gameCardKept(rowKey)
    return got
  }).finally(() => granting.delete(busy))
}

/**
 * Grant `gift` to `owner` now: the card into BLUEPRINTS and its NEW BLUEPRINT chip at once, its pictures after
 * (drawSoon). Drawn first, a page closed while they were drawn had not granted it yet, and pictures that never came
 * held back the card and every gift after it. `quiet`: with no chip (giveBackGift).
 */
async function grantNow(gift: GameGift, owner: string, draw: () => Promise<Pictures>, batch?: number, quiet = false): Promise<boolean> {
  const busy = `${gift.cardId}|${owner}`
  const rowKey = `${owner}/${gift.cardId}`
  granting.add(busy)
  try {
    // One card a task: eight made in the one that picked the blocks up held the page. A message to ourselves, so it
    // comes within milliseconds, in a hidden tab too; a page that dies before it still owes the card.
    await yieldTask('blueprint')
    const record = await giftRecord(gift, {})
    // Still the same identity, and still not granted, after the record was made.
    const now = useBlueprints.getState()
    if (now.owner !== owner || now.cards.some((c) => c.rowKey === rowKey)) return false
    now.addGame({ prizeKind: gift.prize.type, lookup: gift.lookup, record: record as NostrEvent, secret: { cells: toBase64(bytesFromCells(gift.recipe.cells)), key: gift.keyHex, size: [...gift.recipe.size] as [number, number, number] } })
    // Its moment: the NEW BLUEPRINT chip, which stays until it is opened or put away (store/blueprintUnlock.ts; owner, 2026-12-16).
    if (!quiet) try { raiseBlueprintUnlock({ rowKey, owner, found: gift.found, ...(batch === undefined ? {} : { batch }) }) } catch { /* no chip here */ }
    if (staleLook(gift, record)) drawSoon(gift, owner, draw)
    return true
  } finally {
    granting.delete(busy)
  }
}

/** Cards waiting for their pictures, by gift and owner, each with how they are drawn now. */
const undrawn = new Map<string, () => Promise<Pictures>>()
let drawing: Promise<unknown> = Promise.resolve()
/** How long one card's pictures may keep the next card's waiting; pictures that come later still go in. */
const DRAW_WAIT_MS = 10_000

/** Draw a held card's pictures soon: one card after another, never in the task that granted it. One not drawn is tried again at the next check. */
function drawSoon(gift: GameGift, owner: string, draw: () => Promise<Pictures>): void {
  const key = `${gift.cardId}|${owner}`
  const waits = undrawn.has(key)
  undrawn.set(key, draw)
  if (waits) return
  drawing = drawing.then(() => yieldTask('blueprint')).then(async () => {
    const by = undrawn.get(key) ?? draw
    undrawn.delete(key)
    let late: ReturnType<typeof setTimeout> | undefined
    await Promise.race([redrawIfStale(gift, owner, by), new Promise((resolve) => { late = setTimeout(resolve, DRAW_WAIT_MS) })])
    clearTimeout(late)
  }).catch(() => { /* the card keeps its words */ })
}

/**
 * A milestone ladder rung's reward (lib/ladder/rungs.ts; decision 5 of MILESTONE-LADDER-2026-12-11): the gift granted
 * to `owner` now, whatever it holds, the same way its own rule grants it (the card into BLUEPRINTS > HELD, the NEW
 * BLUEPRINT chip). Only a blueprint: never a block, so the rarity curve is untouched. `'held'` when the card was
 * already there (its own rule came first), `'granted'` when it was granted now, `'not-ready'` when BLUEPRINTS is not
 * loaded for `owner` yet, the same gift is being granted, or the card is not on this device yet (asked again later):
 * the rung is marked as rewarded for good on the other two.
 */
export async function grantGiftReward(gift: GameGift, owner: string, draw: () => Promise<Pictures> = gift.draw): Promise<'granted' | 'held' | 'not-ready'> {
  const rowKey = `${owner}/${gift.cardId}`
  const held = (): boolean => useBlueprints.getState().cards.some((c) => c.rowKey === rowKey)
  const bp = useBlueprints.getState()
  if (!owner || bp.owner !== owner || bp.loadedFor !== owner || granting.has(`${gift.cardId}|${owner}`)) return 'not-ready'
  const is = held() ? 'held' : await grantNow(gift, owner, draw) ? 'granted' : held() ? 'held' : 'not-ready'
  return is === 'not-ready' || await gameCardKept(rowKey) ? is : 'not-ready'
}

/**
 * A reward marked as given whose card never reached this device (the mark was once written before the card was): the
 * card now, quietly. Told from one removed on purpose by the row: the game's own cards refuse DELETE, and a deleted
 * card leaves a tombstone. Only the blueprint, as ever: no prize. Returns whether it was given back.
 */
export async function giveBackGift(gift: GameGift, owner: string, draw: () => Promise<Pictures> = gift.draw): Promise<boolean> {
  if (!await gameCardMissing(`${owner}/${gift.cardId}`)) return false
  const bp = useBlueprints.getState()
  if (!owner || bp.loadedFor !== owner || granting.has(`${gift.cardId}|${owner}`)) return false
  return grantNow(gift, owner, draw, undefined, true)
}

/** The game's gift whose card id is `cardId`, or null. */
export const giftByCard = (cardId: string): GameGift | null => gameGifts().find((g) => g.cardId === cardId) ?? null

/**
 * A game card already granted, drawn with an older look of its prize (the
 * Quarry Charge's box, before the Tri-Pack): its record is made again with
 * the pictures of the look it has now, once, quietly. Returns whether it was.
 */
export async function redrawIfStale(gift: GameGift, owner: string, draw: () => Promise<Pictures> = gift.draw): Promise<boolean> {
  const rowKey = `${owner}/${gift.cardId}`
  const busy = `${gift.cardId}|${owner}|redraw`
  const had = useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)
  if (!had || !staleLook(gift, had.record) || granting.has(busy)) return false
  granting.add(busy)
  try {
    const views = await draw()
    // No pictures (no canvas, WebGL lost): the card keeps the ones it has, and is tried again another time (review of #962).
    if (!Object.keys(views).length) return false
    const record = await giftRecord(gift, views)
    if (useBlueprints.getState().owner !== owner) return false
    useBlueprints.getState().redrawGame(rowKey, record as NostrEvent)
    return true
  } finally {
    granting.delete(busy)
  }
}

/** The Compiler's blueprint, if it is due. */
export const grantCompilerIfDue = (owner: string, counts: Readonly<Record<number, number>>, draw?: () => Promise<Pictures>): Promise<boolean> => grantGiftIfDue(COMPILER_GIFT, owner, counts, draw)
/** The Quarry Charge's blueprint, if it is due. */
export const grantQuarryIfDue = (owner: string, counts: Readonly<Record<number, number>>, draw?: () => Promise<Pictures>): Promise<boolean> => grantGiftIfDue(QUARRY_GIFT, owner, counts, draw)

/** The longest the NEW BLUEPRINT chip is held back for the gifts still being checked. */
const UNLOCK_HOLD_MS = 8000

let started = false

/**
 * Watch for the moment a gift is due: the TERRAIN inventory changing, and
 * BLUEPRINTS loading for an identity. `draw`, for tests, draws every gift's
 * pictures; otherwise each draws its own model.
 */
export function startCompilerGrant(draw?: () => Promise<Pictures>): void {
  if (started) return
  started = true
  // Checks that overlap (blocks still coming in while pictures are drawn) are one moment, so one notice: even what is
  // granted after the chip was let up joins it.
  let running = 0
  let batch = 0
  const check = (): void => {
    const me = useCyberspace.getState().identity.pubkey
    // The TERRAIN inventory is the identity's whose session it is.
    if (terrainSession && terrainSession.owner !== me) return
    // What you hold, and every kind you ever collected on any device (store/inventorySync.ts): a gift earned on another
    // device arrives here too, even with those blocks spent since.
    const counts = { ...collectedFor(me), ...useTerrain.getState().inventory.counts }
    // One after the other, so they wait in the order they are checked (store/blueprintUnlock.ts).
    // The chip waits for the last of them, never for long.
    if (running++ === 0) batch = newUnlockBatch()
    const mine = batch
    const release = holdBlueprintUnlocks()
    const giveUp = setTimeout(release, UNLOCK_HOLD_MS)
    void (async () => { try { for (const g of gameGifts()) await grantGiftIfDue(g, me, counts, draw, mine) } finally { running--; clearTimeout(giveUp); release() } })()
  }
  // A ship made or granted can make a gift due (the Ammo Can's) with no block changing hands.
  useTerrain.subscribe((t, prev) => { if (t.inventory.counts !== prev.inventory.counts || t.inventory.ships !== prev.inventory.ships) check() })
  useBlueprints.subscribe((b, prev) => { if (b.loadedFor !== prev.loadedFor) check() })
  useInventorySync.subscribe((v, prev) => { if (v.flips !== prev.flips) check() })
  // MINING changes with every block; only a charge placed can make a gift due.
  const placed = (): string => { const me = useCyberspace.getState().identity.pubkey; return `${me}|${miningTotals(miningRecordFor(me)).c.charges}` }
  let had = placed()
  useMiningStats.subscribe((v, prev) => {
    if (v.flips === prev.flips) return
    const now = placed()
    if (now !== had) { had = now; check() }
  })
  check()
}
/** The same watch, by what it does now: every game blueprint. */
export const startGameGrants = startCompilerGrant
