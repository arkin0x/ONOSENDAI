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

import type { BlueprintCard } from './blueprintDb'
import { cellsFromBytes, fromBase64, readRecord, type Arrangement } from './format'
import { keyOf } from './keyClient'
import { COMPILER_RECIPE, MISSILE_BATTERY_RECIPE, MISSILE_RECIPE, QUARRY_CHARGE_RECIPE, SWARM_POD_RECIPE, sameArrangement } from './recipes'
import { AURORA_NAME, BATTERY_NAME, MISSILE_NAME, POD_NAME } from './gameCard'
import { flareOf } from '../flare/flareRecipe'
import { AURORA_RECIPE } from '../aurora/auroraRecipe'
import { MATERIAL_RECIPES } from '../materials/materialRecipes'
import { materialsOn } from '../materials/released'
import { isMade } from '../terrain/blocks'
import { hiddenRecipeOf } from './hiddenRecipes'

/** One known build: its arrangement and the name the preview gives it. */
export interface KnownBuild {
  name: string
  arrangement: Arrangement
  /** A hidden game recipe whose found card this player holds, its blocks checked: they know it, so they may be told when a build of it is wrong. */
  hidden?: true
}

/**
 * The game's recipes, named as their cards are (gameBlueprint.ts GAME_GIFTS; the beacon flare's, any block at its
 * centre, is told by flareOf in knownName). Every game recipe the smash compiles from its own copy (smash.ts compile)
 * belongs here, or a build of it said UNKNOWN RESULT (owner, 2026-12-17, the Swarm Pod and the Missile:
 * compileGameResult.test.ts checks every gift).
 */
export const GAME_BUILDS: ReadonlyArray<KnownBuild> = [
  // The Aurora's (DECK-0010 §8.7), its prize the room's sky.
  { name: AURORA_NAME, arrangement: AURORA_RECIPE },
  { name: 'The Compiler', arrangement: COMPILER_RECIPE },
  { name: 'The Quarry Charge', arrangement: QUARRY_CHARGE_RECIPE },
  { name: POD_NAME, arrangement: SWARM_POD_RECIPE },
  { name: MISSILE_NAME, arrangement: MISSILE_RECIPE },
  { name: BATTERY_NAME, arrangement: MISSILE_BATTERY_RECIPE },
]

const MATERIAL_BUILDS: ReadonlyArray<KnownBuild> = MATERIAL_RECIPES.map((m) => ({ name: m.title, arrangement: m.recipe }))

/** Every build the game knows on this page: its recipes, and the materials' where they can be made. */
export const gameBuilds = (): ReadonlyArray<KnownBuild> => (materialsOn() ? [...GAME_BUILDS, ...MATERIAL_BUILDS] : GAME_BUILDS)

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

/** The name of the known build an arrangement is, exactly: a game recipe first, then the player's; null when none. */
export function knownName(a: Arrangement | null, known: ReadonlyArray<KnownBuild> = []): string | null {
  if (!a) return null
  // A beacon flare's recipe, one per block (lib/flare/flareRecipe.ts).
  const flare = flareOf(a)
  if (flare !== null && (!isMade(flare) || materialsOn())) return 'The Beacon Flare'
  for (const k of gameBuilds()) if (sameArrangement(a, k.arrangement)) return k.name
  for (const k of known) if (sameArrangement(a, k.arrangement)) return k.name
  return null
}
