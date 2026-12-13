/**
 * gameCard.ts - what marks the game's own blueprints (the Compiler's and the
 * Quarry Charge's, granted by gameBlueprint.ts), with no store behind it, so
 * lists, placing and the smash's rules can ask without loading TERRAIN.
 */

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
/** The beacon flare's card id in BLUEPRINTS: one per identity. */
export const FLARE_CARD_ID = 'game:beacon-flare'
/**
 * The beacon flare recipe's key and lookup: it takes any block in one cell, so it has no derived key (lib/flare/
 * flareRecipe.ts). These stand in for the built-in card only, the SHA-256 of "CYBERSPACE_BEACON_FLARE" and the
 * SHA-256 of that; a smash of the recipe never reads records under them (smash.ts compile).
 */
export const FLARE_KEY_HEX = 'a00f4d3fbd73c051129fc2e3bccadec4700ef8858d061e81894b90680520f637'
export const FLARE_LOOKUP = '73f4656914e4ef98631087ea652124a872ffd74a99106b49e462a89336b8d729'
/** What a game blueprint says where DEPLOY would be. */
export const GAME_NO_DEPLOY = 'Everyone gets this one. The Compiler can smash a 16x16x16 blueprint build with speed and style.'
/** What the Quarry Charge's blueprint says there. */
export const QUARRY_NO_DEPLOY = 'Everyone gets this one. Quarry Charges loosen all blocks in a 7x7x7 area so you can easily collect them.'
/** CONSTRUCTION on a game blueprint's card row (owner's wording, 2026-11-28), in place of "May be built anywhere". */
export const GAME_CONSTRUCTION = 'Air gapped.'
/** CONSTRUCTION on a game blueprint's examine sheet, after its label (owner's wording, 2026-11-28). */
export const GAME_CONSTRUCTION_SHEET = 'air-gapped. Build must not touch any other blocks. Use Air Placement (under PLACE button).'
/** Short, where the title block has room for a word or two. */
export const GAME_CONSTRUCTION_SHORT = 'In the air'
/** PRIZE on a game blueprint (owner's wording, 2026-11-28): the Compiler's is "The Compiler", the Quarry Charge's "7 Quarry Charges". */
export const gamePrizeName = (cardId?: string): string => (cardId === QUARRY_CARD_ID ? '7 Quarry Charges' : cardId === FLARE_CARD_ID ? 'A Beacon Flare' : 'The Compiler')
/** Whether a card is the game's own (never placed, never put in a chest). */
export const isGameCard = (card: { source?: string }): boolean => card.source === 'game'
/** What a game card says where DEPLOY would be: its own line. */
export const gameNoDeploy = (card: { record?: { id?: string } }): string => (card.record?.id === QUARRY_CARD_ID ? QUARRY_NO_DEPLOY : card.record?.id === FLARE_CARD_ID ? FLARE_NO_DEPLOY : GAME_NO_DEPLOY)
/** What the beacon flare's blueprint says there. */
export const FLARE_NO_DEPLOY = 'Everyone gets this one. The block in the bottom centre sets the colour of the flare.'
/** Whether a prize is a beacon flare. */
export const isFlarePrize = (p: { type: string; tool?: string }): p is { type: 'tool'; tool: 'beacon-flare'; block: number } => p.type === 'tool' && p.tool === 'beacon-flare'

/** Whether a prize is Quarry Charges (a tool from the Quarry Charge's recipe). */
export const isQuarryPrize = (p: { type: string; tool?: string }): boolean => p.type === 'tool' && p.tool === 'quarry-charge'
/** What a tool prize is called. */
export const toolName = (p: { type: string; tool?: string }): string => (isQuarryPrize(p) ? QUARRY_NAME : isFlarePrize(p) ? 'Beacon Flare' : 'The Compiler')
/** What a tool prize is, in one line where it waits to be taken. */
export function toolWhat(p: { type: string; tool?: string; count?: number }): string {
  if (isFlarePrize(p)) return 'A beacon flare. It joins your hotbar: PLACE it to light it.'
  if (!isQuarryPrize(p)) return 'A tool. It joins your hotbar: hold SMASH with it.'
  const n = p.count ?? 1
  return `${n === 7 ? 'Seven' : n} Quarry Charges. They join your hotbar: PLACE one and it clears the blocks round it.`
}
