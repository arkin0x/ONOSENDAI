/**
 * knownBuilds.ts - the builds this player knows, for the smash preview's "COMPILES: <name>" (owner's ruling,
 * 2026-11-28: "COMPILE means it is a known recipe you have or have made before, and it shows the name too").
 *
 * A build is known when its whole arrangement is on this device, so it is compared here, block for block, with no
 * key made and no relay asked: nothing new is learned before the smash (DECK-0010 §4.4):
 *
 * - the game's recipes (recipes.ts), named as their cards are ("The Compiler", "The Quarry Charge");
 * - a blueprint this player made (MINE: its maker's secret keeps the whole arrangement);
 * - a blueprint held (HELD) whose record reveals every block. One with blocks hidden as smoke is not known: its hidden
 *   blocks could be anything, and only the key could tell.
 *
 * Left out, so that "COMPILES: X" always means the smash yields X (compile in smash.ts): a location-locked blueprint
 * (only its region's key could say whether this place satisfies it), a card whose maker is muted (§6.2: never
 * unsealed), and a player's card whose prize is a tool (never shown: §5.5).
 */

import type { BlueprintCard } from './blueprintDb'
import { cellsFromBytes, fromBase64, readRecord, type Arrangement } from './format'
import { COMPILER_RECIPE, QUARRY_CHARGE_RECIPE, sameArrangement } from './recipes'

/** One known build: its arrangement and the name the preview gives it. */
export interface KnownBuild {
  name: string
  arrangement: Arrangement
}

/** The game's recipes, named as their cards are (gameBlueprint.ts). */
export const GAME_BUILDS: ReadonlyArray<KnownBuild> = [
  { name: 'The Compiler', arrangement: COMPILER_RECIPE },
  { name: 'The Quarry Charge', arrangement: QUARRY_CHARGE_RECIPE },
]

/**
 * The player's known builds from their cards (MINE and HELD), in the order a smash would open them: their own first,
 * then the newest. `muted` are pubkeys whose records are never opened.
 */
export function knownBuildsOf(cards: ReadonlyArray<BlueprintCard>, muted: ReadonlySet<string>, me = ''): KnownBuild[] {
  const out: Array<KnownBuild & { mine: boolean; at: number }> = []
  for (const card of cards) {
    if (card.source === 'game') continue
    const rec = readRecord(card.record)
    if (!rec || rec.sheet.lock === 'location' || muted.has(card.record.pubkey) || card.prizeKind === 'tool') continue
    let arrangement: Arrangement | null = null
    if (card.secret) {
      const bytes = fromBase64(card.secret.cells)
      if (bytes) arrangement = { size: [...card.secret.size] as [number, number, number], cells: cellsFromBytes(bytes) }
    } else if (rec.cells.every((v) => v !== null)) {
      arrangement = { size: [rec.sheet.size.x, rec.sheet.size.y, rec.sheet.size.z], cells: Uint16Array.from(rec.cells as number[]) }
    }
    if (!arrangement) continue
    out.push({ name: rec.title, arrangement, mine: card.record.pubkey === me || card.source === 'made', at: card.record.created_at })
  }
  out.sort((a, b) => Number(b.mine) - Number(a.mine) || b.at - a.at)
  return out.map(({ name, arrangement }) => ({ name, arrangement }))
}

/** The name of the known build an arrangement is, exactly: a game recipe first, then the player's; null when none. */
export function knownName(a: Arrangement | null, known: ReadonlyArray<KnownBuild> = []): string | null {
  if (!a) return null
  for (const k of GAME_BUILDS) if (sameArrangement(a, k.arrangement)) return k.name
  for (const k of known) if (sameArrangement(a, k.arrangement)) return k.name
  return null
}
