/**
 * markerTiers.ts - the seven tiers of the Region Marker (DECK-0010 §8.19.1, §8.19.12.1; the owner's rulings of
 * 2026-12-29, 2026-12-30 and 2026-12-31). A tier is the height of the aligned region a Marker names. Four are sealed
 * (an entry in the owner's bag of that tier's room, read by whoever holds the room's key) and three are public (a
 * name record anyone can find by its lookup, paid for with a name proof, and a sign in the owner's Grid bag).
 *
 * Pure: a table and a few helpers, nothing else.
 */

/** Every tier this revision defines, smallest first. Every other height is reserved for later revisions. */
export const MARKER_TIERS = [5, 8, 12, 16, 20, 24, 30] as const
/** A tier: the height of the region a Marker names. */
export type MarkerTier = (typeof MARKER_TIERS)[number]
/** The tiers kept as a sealed entry in the bag of that tier's room (§8.19.4). */
export const SEALED_TIERS = [5, 8, 12, 16] as const
/** The tiers named by a public record with a name proof, and a sign in the Grid's bag (§8.19.12). */
export const PUBLIC_TIERS = [20, 24, 30] as const
export type SealedTier = (typeof SEALED_TIERS)[number]
export type PublicTier = (typeof PUBLIC_TIERS)[number]

/** The height of the bag a sign of a public tier stands in: the Grid that holds its C (§8.19.12.4). */
export const SIGN_ROOM_HEIGHT = 12

/** Each tier's name (arkinox, 2026-12-30): abstract on purpose, since no geographic word fits any of them. */
export const TIER_NAMES: Readonly<Record<MarkerTier, string>> = {
  5: 'Chunk', 8: 'Quarter', 12: 'Grid', 16: 'Strata', 20: 'Lattice', 24: 'Nexus', 30: 'Sector',
}

/** Whether a number is one of the seven tiers. */
export function isMarkerTier(t: unknown): t is MarkerTier {
  return typeof t === 'number' && (MARKER_TIERS as readonly number[]).includes(t)
}

/** Whether a tier is sealed: Chunk, Quarter, Grid or Strata. */
export function isSealedTier(t: unknown): t is SealedTier {
  return typeof t === 'number' && (SEALED_TIERS as readonly number[]).includes(t)
}

/** Whether a tier is public: Lattice, Nexus or Sector. */
export function isPublicTier(t: unknown): t is PublicTier {
  return typeof t === 'number' && (PUBLIC_TIERS as readonly number[]).includes(t)
}

/**
 * Who can read the name a size gives: a public name anyone anywhere, a sealed one only those who have been in the
 * region. One set of words for the place card's facts and the Region Marker blueprint's READ BY (#1709 markerSizes.ts
 * readBy), short enough for the card's one line on a phone.
 */
export const READ_BY_PUBLIC = 'Anyone, from anywhere in cyberspace.'
export const READ_BY_SEALED = 'Only people who have been there.'
export function readByWords(t: number): string {
  return isPublicTier(t) ? READ_BY_PUBLIC : READ_BY_SEALED
}

/** A tier's name, or hN for a height that is not a tier (a reserved height still has a way to be shown). */
export function tierName(t: number): string {
  return isMarkerTier(t) ? TIER_NAMES[t] : `h${t}`
}

/** A tier's side in gibsons: 2^t. */
export function tierSide(t: number): bigint {
  return 1n << BigInt(t)
}

/**
 * Voidpearls a Marker of each tier costs to place (owner ruling): one for a Chunk, one more for each tier up, seven
 * for a Sector. Zero for a height that is not a tier.
 */
export function voidpearlsOf(t: number): number {
  const i = (MARKER_TIERS as readonly number[]).indexOf(t)
  return i < 0 ? 0 : i + 1
}

/** Digits with commas every three places, as American copy writes them ("65,536"). */
function grouped(n: bigint): string {
  const s = n.toString()
  let out = ''
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ','
    out += s[i]
  }
  return out
}

/** A number to three significant digits ("1.05", "16.8", "107"): the short form of the large sides. */
function threeDigits(v: number): string {
  if (v >= 100) return String(Math.round(v))
  if (v >= 10) return (Math.round(v * 10) / 10).toFixed(1)
  return (Math.round(v * 100) / 100).toFixed(2)
}

/**
 * A short label for a tier's edge: the side in gibsons in full below a million ("32 g", "4,096 g", "65,536 g") and
 * to three significant digits above ("1.05 M g", "16.8 M g", "1.07 B g"), so it fits a picker row on a phone.
 */
export function tierLabelSide(t: number): string {
  const side = tierSide(t)
  if (side < 1_000_000n) return `${grouped(side)} g`
  if (side < 1_000_000_000n) return `${threeDigits(Number(side) / 1e6)} M g`
  return `${threeDigits(Number(side) / 1e9)} B g`
}
