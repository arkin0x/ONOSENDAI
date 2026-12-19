/**
 * constants.ts - the constants of DECK-0011, Sprites (§2), draft.
 *
 * The domain strings end in _DRAFT until the DECK is ratified (DECK-0008 §9):
 * ratifying gives them _V1 names and new vectors, and every sprite moves.
 * After ratification, any change to a value here is a new revision of the
 * DECK with new domain strings (§2, §13.8), never an edit. ODDS_SHIFT came
 * while the DECK was still a draft, so the domains stayed: it only lowers
 * the threshold, and every sprite it keeps keeps its id and its path.
 */

const enc = new TextEncoder()

/** Hash domain of a region's roll and genome (§3.2). */
export const RESIDENT_DOMAIN = enc.encode('CYBERSPACE_SPRITE_RESIDENT_DRAFT')
/** Hash domain of a block's vector (§5.3). */
export const STEP_DOMAIN = enc.encode('CYBERSPACE_SPRITE_STEP_DRAFT')

/** The ladder: class 3 (one cube of 8) to class 15 (1,024 chunks) (§3.1). */
export const CLASS_MIN = 3
export const CLASS_MAX = 15
/** Sprite units per gibson: 2^FRAC (§5.1). */
export const FRAC = 16
/** Blocks per lap of the home path: one difficulty period (§5.2). */
export const SEASON = 2016
/** Vectors drawn per block, of which the sprite grazes toward one (§5.3). */
export const CANDIDATES = 3
/** How far sprite time runs behind the wall clock, seconds (§5.4, arkinox 2026-12-16). */
export const LAG = 21600
/**
 * How far the base odds sit below 2^-n: a region of height n holds a resident
 * with odds 2^-(n + ODDS_SHIFT) on ordinary ground, about one sprite per 7.5
 * chunks (§3.3; ruling 13, arkinox 2026-12-19: "then they feel more special").
 */
export const ODDS_SHIFT = 6
/** Odds multiplier by habitat hardness 0 to 8 (§3.4). */
export const HABITAT: readonly number[] = [1, 1, 1, 1, 1, 2, 2, 4, 4]
/** Number of lights by the top three bits of genome byte 4 (§3.5). */
export const LIGHTS: readonly number[] = [1, 1, 2, 3, 5, 8, 13, 21]

/** The three habitat families (§3.5, ruling 12): drifters (hardness 0 to 4), nebula flocks (5 to 7), core sprites (8). */
export type SpriteFamily = 'drifter' | 'nebula' | 'core'
/** The side of the nebulas its habitat lies in (§3.4). */
export type SpriteSide = 'pale' | 'blue' | 'red'

/** Family and side as small numbers, for the per-frame arrays: index into these. */
export const FAMILIES: readonly SpriteFamily[] = ['drifter', 'nebula', 'core']
export const SIDES: readonly SpriteSide[] = ['pale', 'blue', 'red']
