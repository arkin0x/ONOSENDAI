/**
 * knownBuilds.ts - the builds this player knows, for the smash preview's "COMPILES: <name>" (owner's ruling,
 * 2026-11-28: "COMPILE means it is a known recipe you have or have made before, and it shows the name too").
 *
 * A build is known when its whole arrangement is on this device, so it is compared here, block for block, with no
 * key made and no relay asked: nothing new is learned before the smash (DECK-0010 §4.4):
 *
 * - the game's recipes (recipes.ts), named as their cards are ("The Compiler", "The Quarry Charge");
 * - a blueprint this player made (MINE: its maker's secret keeps the whole arrangement);
 * - a blueprint held (HELD) whose record reveals every block, once those blocks are checked against the record's
 *   lookup (verifyCard: their key made in the worker, once, the prize never opened), since a record could show one
 *   build and answer to another. One with blocks hidden as smoke is not known: only the key could tell.
 *
 * Left out, so that "COMPILES: X" always means the smash yields X (compile in smash.ts): a location-locked blueprint
 * (only its region's key could say whether this place satisfies it), a card whose maker is muted (§6.2: never
 * unsealed), and a player's card whose prize is a tool or of a kind this client cannot open (§5.5). A known gap: a
 * held card whose blocks are true but whose sealed prize this client cannot open still counts, since the check never
 * opens prizes (the smash then says so: smash.ts UNKNOWN_LINE). Of one maker's
 * records under one lookup only the newest counts, and the names come in the smash's order (§6.2: yours, then people
 * you follow, then everyone else, newest first).
 */

import { BLUEPRINT_SHIPS, shipBuildsOf, shipKind } from '../ships/shipDef'
import { shipOpen } from '../ships/released'
import type { BlueprintCard } from './blueprintDb'
import { arrangementFrom } from './arrangement'
import { cellsFromBytes, fromBase64, readRecord, type Arrangement, type Prize } from './format'
import { keyOf } from './keyClient'
import { COMPILER_RECIPE, MISSILE_BATTERY_RECIPE, MISSILE_RECIPE, QUARRY_CHARGE_RECIPE, QUARRY_PLUS_COUNT, QUARRY_PLUS_RECIPE, SALVAGE_1_RECIPE, SALVAGE_2_RECIPE, SALVAGE_3_RECIPE, SWARM_POD_RECIPE, sameArrangement } from './recipes'
import { AURORA_NAME, BATTERY_NAME, MISSILE_NAME, POD_NAME, QUARRY_NAME, QUARRY_PLUS_CARD_ID, QUARRY_PLUS_LOOKUP, QUARRY_PLUS_NAME, SALVAGE_CARD_IDS, SALVAGE_KEYS, VOIDSIREN_CARD_ID } from './gameCard'
import { SALVAGE_TIERS, salvageName } from '../salvage/salvage'
import { flareOf } from '../flare/flareRecipe'
import { AURORA_RECIPE } from '../aurora/auroraRecipe'
import { VOIDSIREN_LOOKUP, VOIDSIREN_NAME, VOIDSIREN_RECIPE } from '../voidsiren/recipe'
import { MARKER_BUILD_TIERS, MARKER_LOOKUP, MARKER_TIER_RECIPES, markerItemName } from '../marker/markerRecipe'
import { MARKER_CARD_ID } from './gameCard'
import { MATERIAL_RECIPES } from '../materials/materialRecipes'
import { WELL_CORES, coreBox, wellCoreTurns, wellCoresOpen } from '../gravityWell/wellCore'
import { WELL_CARD_ID, WELL_ITEMS, WELL_RECIPES, wellItemsOpen } from '../gravityWell/wellItem'
import { materialsOn } from '../materials/released'
import { isMade } from '../terrain/blocks'
import { hiddenRecipeOf } from './hiddenRecipes'
import { AMMO_CAN_CARD_ID, AMMO_CAN_COUNT, AMMO_CAN_LOOKUP, AMMO_CAN_NAME, AMMO_CAN_RECIPE } from '../ships/ammoCan'

/** One known build: its arrangement and the name the preview gives it. */
export interface KnownBuild {
  name: string
  arrangement: Arrangement
  /**
   * A blueprint held that shows this build, though nothing here can promise the smash yields it (heldBuildsOf): never
   * named, and never called a game recipe built wrong. Its hidden blocks are HIDDEN_BLOCK.
   */
  unsure?: true
  /**
   * A game recipe that is not everyone's, whose card this player holds: a secret one, hidden in the world, its blocks
   * checked, or one that comes later (CARD_BUILDS). They know it, so they may be told when a build of it is wrong
   * (toldRecipes).
   */
  hidden?: true
}

/** One of the game's builds, with its words where its name does not give them (nearMiss.ts). */
export interface GameBuild extends KnownBuild {
  /** Its short id; its name where it has none. */
  id?: string
  /** What it makes in a sentence, "Won't make ...", where that is not "the" or "a" and its name: "Quarry Charges". */
  makes?: string
  /** One build of it, before "build" or "builds": "a Lens build", "two Missile builds". */
  one: string
}

/** A hidden block (smoke) in an unsure build: some block is there. */
export const HIDDEN_BLOCK = 0xffff

/**
 * The game's recipes, named as their cards are (gameBlueprint.ts GAME_GIFTS; the beacon flare's, any block at its
 * centre, is told by flareOf in knownName). Every game recipe the smash compiles from its own copy (smash.ts compile)
 * belongs here, or a build of it said UNKNOWN RESULT (owner, 2026-12-17, the Swarm Pod and the Missile:
 * compileGameResult.test.ts checks every gift). The warning before a wasted smash reads this list too (nearMiss.ts), so
 * a recipe here is covered; smashWarning.test.ts fails for a recipe written anywhere that is not.
 */
export const GAME_BUILDS: ReadonlyArray<GameBuild> = [
  // The Aurora's (DECK-0010 §8.7), its prize the room's sky.
  { name: AURORA_NAME, one: 'Aurora', arrangement: AURORA_RECIPE },
  { id: 'compiler', name: 'The Compiler', one: 'Compiler', arrangement: COMPILER_RECIPE },
  { id: 'quarry', makes: QUARRY_NAME, name: 'The Quarry Charge', one: 'Quarry Charge', arrangement: QUARRY_CHARGE_RECIPE },
  { name: POD_NAME, one: 'Swarm Pod', arrangement: SWARM_POD_RECIPE },
  { makes: MISSILE_NAME, name: MISSILE_NAME, one: 'Missile', arrangement: MISSILE_RECIPE },
  { name: BATTERY_NAME, one: BATTERY_NAME, arrangement: MISSILE_BATTERY_RECIPE },
]

const MATERIAL_BUILDS: ReadonlyArray<GameBuild> = MATERIAL_RECIPES.map((m) => ({ name: m.title, makes: m.title, one: m.title, arrangement: m.recipe }))

/** A ship's, one per kind whose recipe the code holds and that is out (lib/ships/released.ts): a ship not out yet is no build the game knows. */
// Known where its kind is open and the materials it is built of exist (as its blueprint: gameBlueprint.ts shipGifts).
const shipBuilds = (): GameBuild[] => !materialsOn() ? [] : BLUEPRINT_SHIPS.filter((k) => shipOpen(k.id)).flatMap((k) => shipBuildsOf(k).map((b) => { const name = shipKind(b.ship)?.name ?? k.name; return { name, one: name.replace(/^The /, ''), arrangement: b.arrangement } }))

/** The Well Cores' (lib/gravityWell/wellCore.ts), each box every way it stands, where they are open. */
const WELL_CORE_BUILDS: ReadonlyArray<GameBuild> = WELL_CORES.flatMap((w) => wellCoreTurns(w).map((box) => ({ name: w.name, makes: w.name, one: w.name, arrangement: coreBox(box) })))
const wellCoreBuilds = (): ReadonlyArray<GameBuild> => (materialsOn() && wellCoresOpen() ? WELL_CORE_BUILDS : [])

/** Every build the game knows on this page, all of them public: its recipes, a ship's once it is out, and the materials' where they can be made. */
export const gameBuilds = (): ReadonlyArray<GameBuild> => {
  const more = [...shipBuilds(), ...(materialsOn() ? MATERIAL_BUILDS : []), ...wellCoreBuilds()]
  // With nothing more it is the game's own list, itself.
  return more.length ? [...GAME_BUILDS, ...more] : GAME_BUILDS
}

/**
 * The game's recipes that are told only once their own card is held: Salvage's three, which come one at a time
 * (gameBlueprint.ts SALVAGE_GIFTS), the Voidsiren's, which comes with a Voidpearl (VOIDSIREN_GIFT), and the Quarry
 * Charge+'s, which comes with the hundredth charge placed (QUARRY_PLUS_GIFT), and the Ammo Can's, which comes with a ship
 * with a gatling (AMMO_CAN_GIFT). The smash
 * compiles them for anyone (smash.ts), but nothing names one or warns about one until its card is held
 * (cardBuildsOf): a build of one not found yet looks like any build at all. `prize` is what it makes, under `lookup`.
 */
export const CARD_BUILDS: ReadonlyArray<GameBuild & { cardId: string; lookup: string; prize: Prize }> = [
  ...SALVAGE_TIERS.map((tier) => ({
    name: salvageName(tier), makes: salvageName(tier), one: salvageName(tier), cardId: SALVAGE_CARD_IDS[tier], arrangement: [SALVAGE_1_RECIPE, SALVAGE_2_RECIPE, SALVAGE_3_RECIPE][tier - 1],
    lookup: SALVAGE_KEYS[tier].lookup, prize: { type: 'tool' as const, tool: 'salvage' as const, tier },
  })),
  { name: VOIDSIREN_NAME, one: 'Voidsiren', cardId: VOIDSIREN_CARD_ID, arrangement: VOIDSIREN_RECIPE, lookup: VOIDSIREN_LOOKUP, prize: { type: 'tool', tool: 'voidsiren' } },
  // The Region Marker's, whose card comes only while the Marker is on (lib/marker/markerFlag.ts); smash.ts compiles it only then.
  // One build per size (lib/marker/markerRecipe.ts MARKER_TIER_RECIPES), all under the one blueprint's lookup: the Grid's
  // prize carries no tier, as it always has; every other size names its tier.
  ...MARKER_BUILD_TIERS.map((tier) => ({
    name: markerItemName(tier), one: markerItemName(tier).replace(/^The /, ''), cardId: MARKER_CARD_ID, arrangement: MARKER_TIER_RECIPES[tier], lookup: MARKER_LOOKUP,
    prize: tier === 12 ? { type: 'tool' as const, tool: 'region-marker' as const } : { type: 'tool' as const, tool: 'region-marker' as const, tier },
  })),
  { name: QUARRY_PLUS_NAME, makes: QUARRY_PLUS_NAME, one: QUARRY_PLUS_NAME, cardId: QUARRY_PLUS_CARD_ID, arrangement: QUARRY_PLUS_RECIPE, lookup: QUARRY_PLUS_LOOKUP, prize: { type: 'tool', tool: 'quarry-charge-plus', count: QUARRY_PLUS_COUNT } },
  // The Ammo Can's, which comes once you own a ship with a gatling (gameBlueprint.ts AMMO_CAN_GIFT).
  { name: AMMO_CAN_NAME, makes: 'an Ammo Can', one: AMMO_CAN_NAME, cardId: AMMO_CAN_CARD_ID, arrangement: AMMO_CAN_RECIPE, lookup: AMMO_CAN_LOOKUP, prize: { type: 'tool', tool: 'ammo-can', count: AMMO_CAN_COUNT } },
]

/** The six Wells' one id as a recipe (nearMiss.ts RecipeId). */
export const WELL_BUILD_ID = 'well'
/**
 * The Wells' (lib/gravityWell/wellItem.ts), told like CARD_BUILDS: all six under the one Gravity Well blueprint, taught
 * by compiling any Well Core, so nothing names one or warns about one until that card is held; then each is named by
 * the core in its middle ("Well 8"). One id for the six, so a near miss says "a Well" and not one size (nearMiss.ts).
 * Only where they are open: the smash compiles them there for anyone (smash.ts), and nowhere else.
 */
export const wellItemBuilds = (): ReadonlyArray<GameBuild & { cardId: string }> => (materialsOn() && wellItemsOpen() ? WELL_ITEM_BUILDS : [])
const WELL_ITEM_BUILDS: ReadonlyArray<GameBuild & { cardId: string }> = WELL_ITEMS.map((w) => ({ id: WELL_BUILD_ID, name: w.name, makes: 'a Well', one: 'Well', cardId: WELL_CARD_ID, arrangement: WELL_RECIPES.get(w.x)! }))

/** The ones of CARD_BUILDS (and of the Wells', where they are open) whose card the player holds, as builds they know. */
export function cardBuildsOf(cards: ReadonlyArray<BlueprintCard>): GameBuild[] {
  const held = new Set(cards.filter((c) => c.source === 'game').map((c) => c.record.id))
  return [...CARD_BUILDS, ...wellItemBuilds()].filter((b) => held.has(b.cardId)).map(({ id, name, makes, one, arrangement }) => ({ ...(id ? { id } : {}), name, makes, one, arrangement, hidden: true as const }))
}

/**
 * The one list of recipes a player may be told they built wrong (nearMiss.ts), and the only place that decides it: the
 * game's public ones, and a secret or a later one only for a player who holds its card. A secret recipe is never put in the
 * public list, and anything else a player holds is no recipe of the game's: a build close to a secret recipe they have
 * not found looks, to them, like any build at all.
 */
export const toldRecipes = (known: ReadonlyArray<KnownBuild>): ReadonlyArray<GameBuild> => [...gameBuilds(), ...known.filter((k) => k.hidden && !k.unsure).map((k) => ({ ...k, one: k.name.replace(/^The /, '') }))]

/** Prize kinds this client opens and shows (an absent kind is a found card's sealed prize: opened at the smash). */
const OPENABLE: ReadonlySet<string | undefined> = new Set([undefined, 'sno', 'item'])

/** The whole arrangement a card shows: the maker's secret, or a record that reveals every block; null otherwise. */
export function cardArrangement(card: BlueprintCard): Arrangement | null {
  if (card.secret) {
    const bytes = fromBase64(card.secret.cells)
    return bytes ? { size: [...card.secret.size] as [number, number, number], cells: cellsFromBytes(bytes) } : null
  }
  const rec = readRecord(card.record)
  if (!rec || rec.cells.some((v) => v === null)) return null
  return { size: [rec.sheet.size.x, rec.sheet.size.y, rec.sheet.size.z], cells: Uint16Array.from(rec.cells as number[]) }
}

/** Whether a held card wants checking: a standard record that reveals every block, not checked yet. */
export function needsVerify(card: BlueprintCard): boolean {
  if (card.source !== 'found' || card.verified !== undefined || card.secret) return false
  const rec = readRecord(card.record)
  return !!rec && rec.sheet.lock !== 'location' && rec.cells.every((v) => v !== null)
}

/** Check a held card's shown blocks against its lookup: their key made (in the worker), the prize never opened. Null when the key could not be made. */
export async function verifyCard(card: BlueprintCard): Promise<boolean | null> {
  const a = cardArrangement(card)
  if (!a) return false
  try { return (await keyOf(a)).lookup === card.lookup } catch { return null }
}

/**
 * The player's known builds from their cards, in the order a smash opens them (§6.2): the player's own, then people
 * they follow, then everyone else, newest first. A card they made counts (its blocks are theirs); a held card only once
 * verified. `muted` are pubkeys whose records are never opened.
 */
export function knownBuildsOf(cards: ReadonlyArray<BlueprintCard>, muted: ReadonlySet<string>, me = '', follows: ReadonlySet<string> = new Set()): KnownBuild[] {
  // First the newest record of each maker under each lookup, among all the cards, as the smash opens only that one
  // (§6.2); then that winner must itself be known: an older verified card under a newer unverified one names nothing
  // (review of #984). Records seen on the device without a card are not looked at (a known gap: they need the
  // database, read when the smash asks).
  const newest = new Map<string, BlueprintCard>()
  for (const card of cards) {
    if (card.source === 'game') continue
    const k = `${card.record.pubkey}|${card.lookup}`
    const was = newest.get(k)
    if (!was || card.record.created_at > was.record.created_at || (card.record.created_at === was.record.created_at && card.record.id < was.record.id)) newest.set(k, card)
  }
  const out: Array<KnownBuild & { maker: string; at: number }> = []
  for (const card of newest.values()) {
    if (card.source === 'found' && card.verified !== true) continue
    const rec = readRecord(card.record)
    if (!rec || rec.sheet.lock === 'location') continue
    // A hidden game recipe gives the game's own prize, whoever's card it is: its name is the game's, and a mute changes nothing.
    const hidden = hiddenRecipeOf(card.lookup)
    if (!hidden && (muted.has(card.record.pubkey) || !OPENABLE.has(card.prizeKind))) continue
    const arrangement = cardArrangement(card)
    if (arrangement) out.push({ name: hidden?.title ?? rec.title, arrangement, maker: card.record.pubkey, at: card.record.created_at, ...(hidden ? { hidden: true as const } : {}) })
  }
  const rank = (maker: string): number => (maker === me ? 1 : follows.has(maker) ? 2 : 3)
  return out.sort((a, b) => rank(a.maker) - rank(b.maker) || b.at - a.at).map(({ maker: _maker, at: _at, ...build }) => build)
}

/**
 * Every build the player's own and held blueprints show, for the warning before a wasted smash alone: a build of one is
 * never called a game recipe built wrong (nearMiss.ts). Wider than knownBuildsOf, which promises what the smash yields:
 * a card locked to a place, one not checked yet, one whose prize this client cannot open, and one with some blocks
 * hidden (at least half its blocks shown, so a card of smoke does not silence the warning for everything its size). A
 * muted maker's, and a record that showed one build and answered to another, stay out: smashing those yields nothing.
 */
export function heldBuildsOf(cards: ReadonlyArray<BlueprintCard>, muted: ReadonlySet<string>): KnownBuild[] {
  const out: KnownBuild[] = []
  for (const card of cards) {
    if (card.source === 'game' || card.verified === false || muted.has(card.record.pubkey)) continue
    const whole = cardArrangement(card)
    if (whole) { out.push({ name: '', arrangement: whole, unsure: true }); continue }
    const rec = readRecord(card.record)
    if (!rec) continue
    const hidden = rec.cells.filter((v) => v === null).length
    if (hidden * 2 > rec.cells.filter((v) => v !== 0).length) continue
    out.push({ name: '', arrangement: { size: [rec.sheet.size.x, rec.sheet.size.y, rec.sheet.size.z], cells: Uint16Array.from(rec.cells, (v) => v ?? HIDDEN_BLOCK) }, unsure: true })
  }
  return out
}

/** Whether blocks are one of the player's known or held builds, a hidden block standing for any. */
export function isKnownBuild(blocks: ReadonlyArray<{ at: readonly [number, number, number]; id: number }>, known: ReadonlyArray<KnownBuild>): boolean {
  const a = arrangementFrom(blocks)
  return !!a && known.some(({ arrangement: b }) => a.size.every((v, i) => v === b.size[i]) && a.cells.every((id, i) => id === b.cells[i] || (b.cells[i] === HIDDEN_BLOCK && id !== 0)))
}

/** The name of the known build an arrangement is, exactly: a game recipe first, then the player's; null when none. */
export function knownName(a: Arrangement | null, known: ReadonlyArray<KnownBuild> = []): string | null {
  if (!a) return null
  // A beacon flare's recipe, one per block (lib/flare/flareRecipe.ts).
  const flare = flareOf(a)
  if (flare !== null && (!isMade(flare) || materialsOn())) return 'The Beacon Flare'
  for (const k of gameBuilds()) if (sameArrangement(a, k.arrangement)) return k.name
  for (const k of known) if (!k.unsure && sameArrangement(a, k.arrangement)) return k.name
  return null
}
