/**
 * gameCard.ts - what marks the game's own blueprints (the Compiler's and the
 * Quarry Charge's, granted by gameBlueprint.ts), with no store behind it, so
 * lists, placing and the smash's rules can ask without loading TERRAIN.
 */

import { BUILT_IN, SALVAGE_SHARES, SALVAGE_TIERS, salvageName, type SalvageTier } from '../salvage/salvage'
import { MISSILE_BATTERY_COUNT, MISSILE_COUNT } from '../swarm/swarmRules'
import { BLUEPRINT_SHIPS, SHIP_KINDS, isVehicleCard, isVehiclePrize, shipByCard, shipOfPrize } from '../ships/shipDef'
import { hiddenPrizeOf } from './hiddenRecipes'
import { madeAbout, materialByCard } from '../materials/materialRecipes'
import { WELL_BLUEPRINT_ABOUT, isWellCard } from '../gravityWell/wellItem'
import { blockName } from '../terrain/blocks'
import { VOIDSIREN_NAME } from '../voidsiren/recipe'
import { AMMO_CAN_CARD_ID, AMMO_CAN_NAME, AMMO_CAN_WHAT } from '../ships/ammoCan'
import { markerItemName } from '../marker/markerRecipe'
import { MARKER_TIERS, tierName } from '../marker/markerTiers'

/** The game as a blueprint's maker: never a key, shown as ONOSENDAI. */
export const GAME_MAKER = 'onosendai'
/** The card's id in BLUEPRINTS: one per identity. */
export const COMPILER_CARD_ID = 'game:compiler'
/** The Quarry Charge's card id in BLUEPRINTS: one per identity. */
export const QUARRY_CARD_ID = 'game:quarry-charge'
/** The Quarry Charge recipe's key and lookup (DECK-0010 §8.5 and §11; checked by test against the real derivation and the vectors). */
export const QUARRY_KEY_HEX = '4a98648039e97902a1e300ec678a4a2d37dfdebf177b8ef5d644343cad3819d9'
export const QUARRY_LOOKUP = 'e12e7f66a13349efa89ad831967ef367411d0c9831081b8d420993c4afb46995'
/** What its prize is called. */
export const QUARRY_NAME = 'Quarry Charges'
/** The Quarry Charge+'s card id in BLUEPRINTS: one per identity. */
export const QUARRY_PLUS_CARD_ID = 'game:quarry-charge-plus'
/** Its recipe's key and lookup (checked by test against the real derivation). */
export const QUARRY_PLUS_KEY_HEX = 'fcbe887e51896107ae211ddcab40e807097e635efa2b4fd15daaa82a95f1d2a3'
export const QUARRY_PLUS_LOOKUP = '2249a6089a966c2610f619278cce1e0f51b24ae95d665f41229eb44b489c9ee2'
/** What it is called (owner, 2026-12-24: "call it the quarry charge+"), one or many. */
export const QUARRY_PLUS_NAME = 'Quarry Charge+'
/** The beacon flare's card id in BLUEPRINTS: one per identity. */
export const FLARE_CARD_ID = 'game:beacon-flare'
/**
 * The beacon flare recipe's key and lookup: it takes any block in one cell, so it has no derived key (lib/flare/
 * flareRecipe.ts). These stand in for the built-in card only, the SHA-256 of "CYBERSPACE_BEACON_FLARE" and the
 * SHA-256 of that; a smash of the recipe never reads records under them (smash.ts compile).
 */
export const FLARE_KEY_HEX = 'a00f4d3fbd73c051129fc2e3bccadec4700ef8858d061e81894b90680520f637'
export const FLARE_LOOKUP = '73f4656914e4ef98631087ea652124a872ffd74a99106b49e462a89336b8d729'
/** The swarm pod's card id in BLUEPRINTS: one per identity (owner, 2026-12-14). */
export const POD_CARD_ID = 'game:swarm-pod'
/** The missile's card id in BLUEPRINTS: one per identity. */
export const MISSILE_CARD_ID = 'game:missile'
/**
 * The swarm pod recipe's key and lookup, and the missile recipe's (lib/blueprint/recipes.ts; DECK-0010 §8 entries
 * owed): made with the spec's reference (decks/blueprints-reference.mjs) and checked by test against the real derivation.
 */
export const POD_KEY_HEX = '0a11c4a3c3ccf8a26f11b0052c00f01d2e98633fc3030cfab84183d6676d7be0'
export const POD_LOOKUP = '11f9dfe72b4f154e3a4164cc76d3d311be0e85bb111fa660022351e98546baaf'
export const MISSILE_KEY_HEX = '2cfd6f4babc465db642c975cfd16507997958dbfc588cd6108a013ce02b29530'
export const MISSILE_LOOKUP = '7130c1f0776a53730dfb8961e1269a6d0078008679ee5e57d540eeea0f6b02ae'
/** The Missile Battery's card id in BLUEPRINTS: one per identity (DECK-0010 §8.13). */
export const BATTERY_CARD_ID = 'game:missile-battery'
/** The Missile Battery recipe's key and lookup (DECK-0010 §8.13 and §11; checked by test against the real derivation). */
export const BATTERY_KEY_HEX = '244c1783813cca7df2367de401c99d2f14fb025c4521f59f5ec0ccde16138c0a'
export const BATTERY_LOOKUP = '3c686803e1915ca9f0a81d01130f57a5e526de7f784e2d280ab5f18f0c004032'
/** The Aurora's card id in BLUEPRINTS: one per identity (DECK-0010 §8.7). Its key and lookup: lib/aurora/auroraRecipe.ts. */
export const AURORA_CARD_ID = 'game:aurora'
/** What its prize is called. */
export const AURORA_NAME = 'The Aurora'
/** What the Aurora's blueprint says where DEPLOY would be. */
export const AURORA_NO_DEPLOY = 'Everyone gets this one. Place the Aurora and it colors the sky of the h12 region you are in.'
/** The Region Marker's card id in BLUEPRINTS: one per identity (DECK-0010 §8.19). Its recipe, key and lookup: lib/marker/markerRecipe.ts. */
export const MARKER_CARD_ID = 'game:region-marker'
/** The Region Marker's name. */
export const MARKER_PRIZE_NAME = 'The Region Marker'
/** What the Region Marker's blueprint says where DEPLOY would be, and what it does where it waits (its designer's words, 2026-12-28). */
export const MARKER_WHAT = 'Plant it and the region you are in takes the name you give it. Everyone who comes here sees that name on a chip and on the walls as they enter and leave. Pick it up whenever you like.'
export const MARKER_NO_DEPLOY = `Everyone gets this one. ${MARKER_WHAT}`
/**
 * The sizes a game blueprint's builds come in, in its row's words, or undefined for one of one size: the Region
 * Marker's seven share its blueprint (lib/marker/markerRecipe.ts MARKER_TIER_RECIPES), "7, Chunk to Sector".
 */
export const gameSizes = (cardId?: string): string | undefined => (cardId === MARKER_CARD_ID ? `${MARKER_TIERS.length}, ${tierName(MARKER_TIERS[0])} to ${tierName(MARKER_TIERS[MARKER_TIERS.length - 1])}` : undefined)
/** The Voidsiren's card id in BLUEPRINTS: one per identity. Its recipe, key and lookup: lib/voidsiren/recipe.ts. */
export const VOIDSIREN_CARD_ID = 'game:voidsiren'
/** What the Voidsiren's blueprint says where DEPLOY would be. */
export const VOIDSIREN_NO_DEPLOY = 'A kalimba grown in the void. Play it anywhere, or open what a melody has locked.'
/** What their prizes are called. */
export const POD_NAME = 'The Swarm Pod'
export const MISSILE_NAME = 'Missiles'
/** What the Missile Battery's blueprint is called: its prize is missiles, 400 of them (gamePrizeName). */
export const BATTERY_NAME = 'Missile Battery'
/** What the pod's and the missile's blueprints say where DEPLOY would be. */
export const POD_NO_DEPLOY = 'Everyone gets this one. The Swarm Pod fires missiles at whatever you aim at.'
export const MISSILE_NO_DEPLOY = 'Everyone gets this one. Fifty missiles for the Swarm Pod.'
/** What the Missile Battery's blueprint says there. */
export const BATTERY_NO_DEPLOY = 'Everyone gets this one. Four hundred missiles for the Swarm Pod in one smash.'
/** The Salvages' card ids in BLUEPRINTS, by tier (lib/salvage/salvage.ts): each comes when its own condition is met (gameBlueprint.ts). */
export const SALVAGE_CARD_IDS = { 1: 'game:salvage-1', 2: 'game:salvage-2', 3: 'game:salvage-3' } as const
/** Their recipes' keys and lookups (drafted as DECK-0010 §8.15; checked by test against the real derivation). */
export const SALVAGE_KEYS: Readonly<Record<SalvageTier, { key: string; lookup: string }>> = {
  1: { key: '44de5ed4d5de1366178e3b198244e4316a54200ad58e5e9bc5dc367ebd70bcd7', lookup: '56a83d157e2669b6c9aa3e1fe63398dc3cc9bffa16fd9160e026b2d35d945ee1' },
  2: { key: 'c7cb387c44c257d0640844bb040fdf0046ac59c404432ac0e026e4434797320b', lookup: '39aeea3bac318c1fb73d993cd95295b84e8607063c292e1682bd0cfdc7ff9abb' },
  3: { key: 'ca4fc6734bf6f9fa2e1e8210749be9ece828e3162c36c9c9fe55a6a9b8300374', lookup: '0df721119d091478896de991ada7247a9e2ffb2dc03b3e135d9de593465f8474' },
}
/** The tier a Salvage's card is, or 0 for every other card. */
export const salvageOfCard = (cardId?: string): 0 | SalvageTier => SALVAGE_TIERS.find((t) => SALVAGE_CARD_IDS[t] === cardId) ?? 0
/**
 * What a tier does on each tool it goes on, in plain words: the pod's is its chance for each missile (DECK-0010 §8.11),
 * so the two are said apart. The pod has a Salvage I of its own, so a Salvage I speaks of the Compiler alone.
 */
export const salvageWhat = (tier: SalvageTier): string =>
  `On the Compiler, ${SALVAGE_SHARES[tier] * 100}% of a smash comes back.${tier > BUILT_IN.pod ? ` On the Swarm Pod, ${SALVAGE_SHARES[tier] * 100}% of missiles bring back a block.` : ''}`
/** What a game blueprint says where DEPLOY would be. */
export const GAME_NO_DEPLOY = 'Everyone gets this one. The Compiler can smash a 16x16x16 blueprint build with speed and style.'
/** What the Quarry Charge's blueprint says there. */
export const QUARRY_NO_DEPLOY = 'Everyone gets this one. Quarry Charges loosen all blocks in a 7x7x7 area so you can easily collect them.'
/** What the Quarry Charge+'s says there. */
export const QUARRY_PLUS_NO_DEPLOY = 'Quarry Charge+ loosens all blocks in a 15x15x15 area so you can easily collect them.'
/** CONSTRUCTION on a game blueprint's card row (owner's wording, 2026-11-28), in place of "May be built anywhere". */
export const GAME_CONSTRUCTION = 'Air gapped.'
/** CONSTRUCTION on a game blueprint's examine sheet, after its label (owner's wording, 2026-11-28). */
export const GAME_CONSTRUCTION_SHEET = 'air-gapped. Build must not touch any other blocks. Use Air Placement (under PLACE button).'
/** Short, where the title block has room for a word or two. */
export const GAME_CONSTRUCTION_SHORT = 'In the air'
const materialPrizeName = (cardId?: string): string | null => {
  const m = materialByCard(cardId)
  return m && blocksName({ type: 'block', block: m.id, count: m.count })
}
/** PRIZE on the Gravity Well's blueprint: one Well, its size the core's in the middle. */
const WELL_PRIZE_NAME = 'A Well'
/** PRIZE on a game blueprint (owner's wording, 2026-11-28): the Compiler's is "The Compiler", the Quarry Charge's "7 Quarry Charges". */
export const gamePrizeName = (cardId?: string): string => materialPrizeName(cardId) ?? (isWellCard(cardId) ? WELL_PRIZE_NAME : salvageOfCard(cardId) ? salvageName(salvageOfCard(cardId)) : shipByCard(cardId) ? shipByCard(cardId)!.name : cardId === QUARRY_CARD_ID ? '7 Quarry Charges' : cardId === QUARRY_PLUS_CARD_ID ? `7 ${QUARRY_PLUS_NAME}` : cardId === FLARE_CARD_ID ? 'A Beacon Flare' : cardId === POD_CARD_ID ? POD_NAME : cardId === MISSILE_CARD_ID ? `${MISSILE_COUNT} Missiles` : cardId === BATTERY_CARD_ID ? `${MISSILE_BATTERY_COUNT} Missiles` : cardId === AURORA_CARD_ID ? AURORA_NAME : cardId === MARKER_CARD_ID ? MARKER_PRIZE_NAME : cardId === VOIDSIREN_CARD_ID ? VOIDSIREN_NAME : cardId === AMMO_CAN_CARD_ID ? AMMO_CAN_NAME : 'The Compiler')
/**
 * REQUIRES on a game blueprint: what its prize needs to work (owner, 2026-12-17: the missile's "should clearly say that
 * it requires the Swarm Pod to operate"), the Missile Battery's too, its prize being missiles, and each Salvage the one before it; none for the rest.
 */
export const gameRequires = (cardId?: string): string | undefined => (salvageOfCard(cardId) > 1 ? salvageName(salvageOfCard(cardId) - 1) : cardId === MISSILE_CARD_ID || cardId === BATTERY_CARD_ID ? POD_NAME : cardId === AMMO_CAN_CARD_ID ? gunShipName() : undefined)
/** The Ammo Can's REQUIRES: the first kind of ship whose WEAPON has FIRE (lib/ships/shipDef.ts), as no ship is named here. */
const gunShipName = (): string | undefined => SHIP_KINDS.find((k) => k.weapon?.includes('fire'))?.name
/** Whether a card is the game's own (never placed, never put in a chest). */
export const isGameCard = (card: { source?: string }): boolean => card.source === 'game'
/** What a material's blueprint says there. */
export const materialNoDeploy = (about: string): string => `Everyone gets this one. ${about}`
/** What a game card says where DEPLOY would be: its own line. */
export const gameNoDeploy = (card: { record?: { id?: string } }): string => {
  const id = card.record?.id
  const ship = shipByCard(id)
  if (ship) return ship.about ? `Everyone gets this one. ${ship.about}` : SHIP_NO_DEPLOY
  const salvage = salvageOfCard(id)
  if (salvage) return salvageWhat(salvage)
  // The Gravity Well's is taught, not everyone's (lib/gravityWell/wellItem.ts): what it does, alone.
  if (isWellCard(id)) return WELL_BLUEPRINT_ABOUT
  const material = materialByCard(id)
  if (material) return materialNoDeploy(material.about)
  return id === QUARRY_CARD_ID ? QUARRY_NO_DEPLOY : id === QUARRY_PLUS_CARD_ID ? QUARRY_PLUS_NO_DEPLOY : id === FLARE_CARD_ID ? FLARE_NO_DEPLOY : id === POD_CARD_ID ? POD_NO_DEPLOY : id === MISSILE_CARD_ID ? MISSILE_NO_DEPLOY : id === BATTERY_CARD_ID ? BATTERY_NO_DEPLOY : id === AURORA_CARD_ID ? AURORA_NO_DEPLOY : id === MARKER_CARD_ID ? MARKER_NO_DEPLOY : id === VOIDSIREN_CARD_ID ? VOIDSIREN_NO_DEPLOY : id === AMMO_CAN_CARD_ID ? AMMO_CAN_WHAT : GAME_NO_DEPLOY
}
/** What a ship's blueprint says there. */
export const SHIP_NO_DEPLOY = 'Everyone gets this one. Tap its slot to get in, and again to get out.'
/** What the beacon flare's blueprint says there. */
export const FLARE_NO_DEPLOY = 'Everyone gets this one. The block in the bottom center sets the color of the flare.'
/** Whether a prize is a beacon flare. */
export const isFlarePrize = (p: { type: string; tool?: string }): p is { type: 'tool'; tool: 'beacon-flare'; block: number } => p.type === 'tool' && p.tool === 'beacon-flare'

/** Whether a prize is Quarry Charges (a tool from the Quarry Charge's recipe). */
export const isQuarryPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'quarry-charge'
/** Whether a prize is Quarry Charge+. */
export const isQuarryPlusPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'quarry-charge-plus'
/** Whether a prize is the swarm pod. */
export const isPodPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'swarm-pod'
/** Whether a prize is missiles. */
export const isMissilePrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'missile'
/** Whether a prize is the Missile Battery's: missiles, as many as one compile of its recipe makes (DECK-0010 §8.13). */
export const isBatteryPrize = (p: { type: string; tool?: string; count?: number }): boolean => isMissilePrize(p) && p.count === MISSILE_BATTERY_COUNT
/** Whether a prize is the Aurora. */
export const isAuroraPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'aurora'
/** Whether a prize is the Region Marker. */
export const isMarkerPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'region-marker'
/** Whether a prize is the Voidsiren. */
export const isVoidsirenPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'voidsiren'
/** Whether a prize is Ammo Cans (lib/ships/ammoCan.ts). */
export const isAmmoCanPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'ammo-can'
/** Whether a prize is a Salvage. */
export const isSalvagePrize = (p: { type: string; tool?: string; tier?: number }): p is { type: 'tool'; tool: 'salvage'; tier: SalvageTier } => p.type === 'tool' && p.tool === 'salvage'
/** Whether a prize is blocks (a material's). */
export const isBlockPrize = (p: { type: string }): p is { type: 'block'; block: number; count?: number } => p.type === 'block'
/** What a prize of blocks is called: "8 Hullplate", or its name alone for one. */
export const blocksName = (p: { type: 'block'; block: number; count?: number }): string => ((p.count ?? 1) === 1 ? blockName(p.block) : `${p.count} ${blockName(p.block) === 'Lens' ? 'Lenses' : blockName(p.block)}`)
/** Whether a prize is the Compiler. */
export const isCompilerPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'compiler'
/** What a tool this version has no name for is called where it waits, and what is said of it: never another tool's name. */
export const LATER_NAME = 'A prize from a newer version'
export const LATER_WHAT = 'This version cannot open it yet. It waits here.'
/** What a tool prize is called. */
export const toolName = (p: { type: string; tool?: string; tier?: number }): string => (shipOfPrize(p) ? shipOfPrize(p)!.name : isSalvagePrize(p) ? salvageName(p.tier) : isQuarryPrize(p) ? QUARRY_NAME : isQuarryPlusPrize(p) ? QUARRY_PLUS_NAME : isFlarePrize(p) ? 'Beacon Flare' : isPodPrize(p) ? POD_NAME : isMissilePrize(p) ? MISSILE_NAME : isAuroraPrize(p) ? AURORA_NAME : isMarkerPrize(p) ? markerItemName(p.tier ?? 12) : isVoidsirenPrize(p) ? VOIDSIREN_NAME : isAmmoCanPrize(p) ? AMMO_CAN_NAME : isCompilerPrize(p) ? 'The Compiler' : LATER_NAME)
/** What a tool or a block prize does, where it waits to be taken and in what you hold (owner, 2026-12-27: "a proper description" that "explains what it does"). */
export function toolWhat(p: { type: string; tool?: string; tier?: number; block?: number; count?: number }): string {
  const ship = shipOfPrize(p)
  if (ship) return ship.about ?? `${ship.name}. It joins your hotbar: tap its slot to get in, and again to get out.`
  if (isBlockPrize(p)) return madeAbout(p.block) ?? 'Blocks to build with.'
  if (isFlarePrize(p)) return 'A beacon you set down and light from your hotbar. For a short time it can be seen in its own color from anywhere in Cyberspace.'
  if (isSalvagePrize(p)) return `An upgrade you fit to your tools, so smashing gives blocks back. ${salvageWhat(p.tier)}`
  if (isPodPrize(p)) return 'A missile launcher for your back. It fires at whatever you aim at, and its missiles destroy only blocks.'
  if (isAuroraPrize(p)) return 'A sky projector. Place it and it colors the sky of the h12 region you are in.'
  if (isMarkerPrize(p)) return MARKER_WHAT
  if (isVoidsirenPrize(p)) return 'The Voidsiren, a kalimba grown in the void. Play it anywhere, or use it to open what a melody has locked.'
  if (isAmmoCanPrize(p)) return AMMO_CAN_WHAT
  if (isBatteryPrize(p)) return 'Four hundred missiles, the ammunition the Swarm Pod fires.'
  // What a compile makes now (MISSILE_COUNT), whatever count a card saved before the owner's 50 (2026-12-17) carries.
  if (isMissilePrize(p)) return `${MISSILE_COUNT === 50 ? 'Fifty' : MISSILE_COUNT} missiles, the ammunition the Swarm Pod fires.`
  if (isCompilerPrize(p)) return 'A heavy hammer that smashes builds up to 16 blocks across, and compiles the ones that match a blueprint.'
  if (isQuarryPlusPrize(p)) return `${p.count === 7 ? 'Seven' : p.count ?? 1} ${QUARRY_PLUS_NAME}. Set one down and it loosens every block in a 15x15x15 area, ready to collect.`
  if (!isQuarryPrize(p)) return LATER_WHAT
  const n = p.count ?? 1
  return `${n === 7 ? 'Seven' : n} Quarry Charges. Set one down and it loosens every block in a 7x7x7 area, ready to collect.`
}

/**
 * The tool blueprints, first in every list of blueprints and first among NEW BLUEPRINT chips raised together (owner,
 * 2026-12-17: "tool blueprints should be prioritized over all others"), in this order, the Missile Battery's just after
 * the Missile's. A ship's blueprint comes before them all (2026-12-22: a ship's card to the front of those waiting, ahead
 * of the tools'). A tool blueprint is one of the game's own (gameBlueprint.ts GAME_GIFTS): its row key is
 * `${owner}/${card id}`.
 */
export const TOOL_CARD_ORDER: readonly string[] = [...BLUEPRINT_SHIPS.map((k) => k.cardId), COMPILER_CARD_ID, QUARRY_CARD_ID, QUARRY_PLUS_CARD_ID, FLARE_CARD_ID, POD_CARD_ID, MISSILE_CARD_ID, BATTERY_CARD_ID, AMMO_CAN_CARD_ID, AURORA_CARD_ID, MARKER_CARD_ID, VOIDSIREN_CARD_ID, ...Object.values(SALVAGE_CARD_IDS)]

/** Whether the row key is a ship's blueprint card, of any kind of ship (lib/ships/shipDef.ts SHIP_KINDS). */
export function isShipCard(rowKey: string): boolean {
  const id = rowKey.slice(rowKey.indexOf('/') + 1)
  return SHIP_KINDS.some((k) => k.cardId === id)
}

/**
 * What an obtained blueprint makes, as BLUEPRINTS' tabs sort it (owner, 2026-12-23: "all other blueprints
 * created by users will yield shards"): a tool, a vehicle or a material only for
 * the game's own (isGameCard), by its card's id, never by a title or a maker's words; every player's is a shard's,
 * whatever it shows of its prize. Null for a game card this version does not know: it says nothing of its kind.
 *
 * VEHICLES (owner, 2026-12-29: "it's time to separate the vehicles from tools ... In blueprints, same order. Tools,
 * vehicles, materials, shards"): a game card whose id is a vehicle's in the ship registry (shipDef.ts isVehicleCard),
 * and a card found in the world whose lookup is a listed hidden recipe yielding a vehicle (the Skiff's: hiddenRecipes.ts),
 * shown exactly as before, only in VEHICLES.
 */
export function makesOf(card: { source?: string; rowKey: string; record: { id: string }; lookup?: string }): 'tools' | 'vehicles' | 'materials' | 'shards' | null {
  if (!isGameCard(card)) {
    const hidden = hiddenPrizeOf(card.lookup)
    return hidden && isVehiclePrize(hidden) ? 'vehicles' : 'shards'
  }
  // A Well is an object you place, as the Aurora is, not blocks to build with: with the tools (lib/gravityWell/wellItem.ts).
  if (isWellCard(card.record.id)) return 'tools'
  if (materialByCard(card.record.id)) return 'materials'
  if (isVehicleCard(card.record.id) || isShipCard(card.rowKey)) return 'vehicles'
  return toolRank(card.rowKey) >= 0 ? 'tools' : null
}

/** A card's place among the tools by its row key, or -1 for every other blueprint. */
export function toolRank(rowKey: string): number {
  return TOOL_CARD_ORDER.indexOf(rowKey.slice(rowKey.indexOf('/') + 1))
}

/** Tools first, in TOOL_CARD_ORDER; 0 between two others, so a stable sort keeps their order as it was. */
export function toolsFirst(a: { rowKey: string }, b: { rowKey: string }): number {
  const ra = toolRank(a.rowKey)
  const rb = toolRank(b.rowKey)
  return (ra < 0 ? TOOL_CARD_ORDER.length : ra) - (rb < 0 ? TOOL_CARD_ORDER.length : rb)
}
