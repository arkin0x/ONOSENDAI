/**
 * blueprintUnlockKey.ts - the offer's key (Y), for what it opens: the shard on offer first, as before (or the sprite
 * offered in its place, hud/spriteOffer.ts); with none, the
 * blueprint on the NEW BLUEPRINT chip (hud/BlueprintUnlockChip.tsx openUnlockByKey); the portal's USE (hud/portalKey.ts),
 * the newest offer first.
 *
 * Its own small file so the key handlers (hooks/useKeyboard.ts, terrain/TerrainView.tsx) never load the chip, and with
 * it the bag, the BLUEPRINTS list and the placing code's store watchers (store/hotbarPlace.ts), just to ask. The chip
 * lends its opener when it is loaded (lendUnlockOpener), as terrain/openBag.ts lends reopenBag; until then, and
 * wherever the chip is never loaded, the key is the shard's alone.
 */

import { openOfferByKey } from './ShardOfferChip'
import { openSpriteOfferByKey } from './spriteOffer'

let unlockOpener: ((repeat: boolean) => boolean) | null = null

/** The chip's own answer to the key (openUnlockByKey), lent as its module loads. */
export function lendUnlockOpener(open: (repeat: boolean) => boolean): void {
  unlockOpener = open
}

/** In what order the offers the key answers came on screen: each arrival numbered, the latest the highest. */
let tick = 0

/** The next arrival's number (hud/portalKey.ts numbers the portal's offer and the shard's with it). */
export function nextOfferTick(): number {
  tick += 1
  return tick
}

/** NEW BLUEPRINT chips on screen now, and when the latest of them came: 0 with none on screen. */
let unlockChips = 0
let unlockShownAt = 0

/**
 * A NEW BLUEPRINT chip came on screen (hud/BlueprintUnlockChip.tsx, once per blueprint it shows): numbered as it
 * arrives, and forgotten once no chip is left, so an offer that has gone never outranks the portal.
 */
export function noteUnlockChipShown(): () => void {
  unlockChips += 1
  unlockShownAt = nextOfferTick()
  return () => {
    unlockChips -= 1
    if (unlockChips <= 0) { unlockChips = 0; unlockShownAt = 0 }
  }
}

/** When the NEW BLUEPRINT chip on screen came, or 0 with none on screen. */
export function unlockChipShownAt(): number {
  return unlockShownAt
}

let portalOpener: ((repeat: boolean) => boolean) | null = null
let portalFirst: () => boolean = () => false

/**
 * The portal card's answer to the key (hud/portalKey.ts enterPortalByKey: USE), and whether its offer is the newest,
 * lent as that module loads with the card.
 */
export function lendPortalOpener(open: (repeat: boolean) => boolean, newest: () => boolean): void {
  portalOpener = open
  portalFirst = newest
}

/**
 * The offer's key, for what it opens (terrain/TerrainView.tsx in MAIN, hooks/useKeyboard.ts in VIEW and WALK, both
 * past the tour): the shard on offer first; with none, the blueprint on the NEW BLUEPRINT chip; with neither, the
 * portal you stand in (USE). The portal's offer newer than the others, it goes first (owner, 2026-12-17: "Maybe Y
 * again"): one press, one thing, the offer that came last.
 */
export function openOfferedByKey(repeat: boolean): boolean {
  const portal = (): boolean => portalOpener?.(repeat) ?? false
  // A sprite's offer stands where a shard's would (one or the other is on the OPEN line: hud/spriteOffer.ts).
  const others = (): boolean => openOfferByKey(repeat) || openSpriteOfferByKey(repeat) || (unlockOpener?.(repeat) ?? false)
  // With none of those, the Region Marker of the room you stand in (hud/MarkerChip.tsx): the last thing the key opens.
  return (portalFirst() ? portal() || others() : others() || portal()) || (!repeat && (markerOpener?.() ?? false))
}

let markerOpener: (() => boolean) | null = null

/** The Region Marker chip's answer to the key (store/useMarkers.ts openMarkerByKey), lent as that chip loads. */
export function lendMarkerOpener(open: () => boolean): void {
  markerOpener = open
}
