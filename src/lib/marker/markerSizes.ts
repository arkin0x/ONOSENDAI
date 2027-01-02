/**
 * markerSizes.ts - what each size of the Region Marker yields, in plain words, for its blueprint (owner, 2027-01-01:
 * "The blueprint should show every size, every model for that size, and explain what each yields in detail so people
 * understand it"). The seven sizes share the one blueprint (lib/marker/markerRecipe.ts MARKER_TIER_RECIPES): a build
 * with N Voidpearl in the column over the Lens yields that size's Marker, and a Marker names its own size or any
 * smaller one (owner, 2026-12-31). Chunk to Strata are sealed (an entry in the region's own bag, read by whoever has
 * been there), Lattice to Sector public (a name record anyone can look up, backed by a proof of work).
 *
 * Pure: words and numbers from the tier tables, the stand (lib/marker/markerStand.ts) and the proof's estimate
 * (lib/marker/nameProof.ts), nothing else. US spelling, no em dashes.
 */

import { markerItemName, markerVoidpearls } from './markerRecipe'
import { markerStandOf } from './markerStand'
import { estimateNameProofSeconds } from './nameProof'
import { MARKER_TIERS, isPublicTier, readByWords, tierName, tierSide } from './markerTiers'

/** Digits with commas every three places ("1,048,576"). */
function grouped(n: bigint): string {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** A duration as the placing card says it, "about 56 s", "about 19 min", "about 30 h" (hud/MarkerTierPicker.tsx aboutWords), the number and its unit never parted at a line's end. */
export function aboutTime(seconds: number): string {
  if (seconds < 90) return `about ${Math.max(1, Math.round(seconds))}\u00a0s`
  if (seconds < 90 * 60) return `about ${Math.round(seconds / 60)}\u00a0min`
  return `about ${Math.round(seconds / 3600)}\u00a0h`
}

/** "a Grid, Quarter or Chunk": the sizes a Marker can name besides its own, biggest first. */
function smallerWords(tier: number): string | null {
  const names = MARKER_TIERS.filter((t) => t < tier).map((t) => tierName(t)).reverse()
  if (names.length === 0) return null
  if (names.length === 1) return `a ${names[0]}`
  return `a ${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`
}

/** What the placed Marker of each size looks like (the approved design sheet, regions/tier-markers-2026-12-31). */
const LOOKS: Readonly<Record<number, string>> = {
  5: 'The plain one: a bench disc, a tablet with one carved rune, and a single stake with a lamp.',
  8: 'Two runes. Adds scrolls, a first rank of chrome petals, a mast and a short pennant.',
  12: 'The Tablet Disc. Three runes on a Voidpearl tablet over a bench disc, chrome petals behind, the Lens at its foot and a mast with a pennant.',
  16: 'Four runes, a lit stone beside each. A second disc step with its own ring of small petals, taller petals and two pennants.',
  20: 'Five runes. The public class begins: an amber plinth and crest, four chrome pylons and one halo.',
  24: 'Six runes. A three-step amber plinth, six pylons, two halos, twin masts and a second ring of petals.',
  30: 'Seven runes. A four-step amber plinth, eight pylons, three halos with the top one crowned in points, and twin masts with three pennants each.',
}

/** One size of the Region Marker, in words. */
export interface MarkerSizeFacts {
  tier: number
  /** "Strata". */
  name: string
  /** "The Strata Region Marker" (the Grid's is "The Region Marker", its name since it shipped). */
  item: string
  /** Voidpearl in the column over the Lens: 1 to 7. */
  voidpearls: number
  /** "4 Voidpearl in the column over the Lens." */
  build: string
  /** "A Strata, 65,536 gibsons on a side." */
  region: string
  /** "The Strata you stand in, or a Grid, Quarter or Chunk inside it." */
  names: string
  /** Sealed (Chunk to Strata) or public (Lattice and up). */
  public: boolean
  /** Who can read the name it gives. */
  readBy: string
  /** What placing it takes: "Instant." or the proof of work and its time. */
  placing: string
  /** Whether the proof runs only on a desktop today (the Nexus and the Sector). */
  desktopOnly: boolean
  /** The placed Marker's look. */
  look: string
  /** How it stands: "0.96 gibsons tall, on its own gibson." */
  stands: string
}

/** Everything the blueprint says about one size. */
export function markerSizeFacts(tier: number): MarkerSizeFacts {
  const name = tierName(tier)
  const pub = isPublicTier(tier)
  const smaller = smallerWords(tier)
  const stand = markerStandOf(tier)
  const proof = pub ? estimateNameProofSeconds(tier) : null
  const voidpearls = markerVoidpearls(tier)
  return {
    tier,
    name,
    item: markerItemName(tier),
    voidpearls,
    build: `${voidpearls} Voidpearl in the column over the Lens.`,
    region: `A ${name}, ${grouped(tierSide(tier))} gibsons on a side.`,
    names: smaller ? `The ${name} you stand in, or ${smaller} inside it.` : `The ${name} you stand in.`,
    public: pub,
    // The place card's facts say it in the same words (hud/MarkerTierPicker.tsx).
    readBy: readByWords(tier),
    placing: proof ? `A proof of work, ${aboutTime(proof.seconds)} on a desktop.` : 'Instant. No proof of work.',
    desktopOnly: !!proof && !proof.browserCan,
    look: LOOKS[tier] ?? LOOKS[12],
    stands: `${stand.stands.toFixed(2)} gibsons tall, ${stand.footprint === 3 ? 'over 3 by 3 gibsons, placed on the middle one' : 'on its own gibson'}.`,
  }
}
