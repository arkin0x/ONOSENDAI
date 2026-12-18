/**
 * portalKey.ts - Y uses the portal you stand in, as USE on its card does (owner, 2026-12-17: "need a keyboard shortcut
 * for portals. Maybe Y again. And maybe change "ENTER" to "USE"").
 *
 * Y is the offer's key (hud/shardOffer.ts SHARD_OFFER_CODE: "open what is offered"), and the portal's card is an offer
 * too, so it is the same key, heard where the shard's is (terrain/TerrainView.tsx terrainKeys in MAIN,
 * hooks/useKeyboard.ts in VIEW and WALK, past the tour only), with the same rules: never from a field with the caret
 * or with Ctrl, Cmd or Alt held (its callers), a held key uses it once, and only while the card is drawn and no modal
 * or mode's own card is up; the menu open beside the scene is fine (hud/ShardOfferChip.tsx openOfferByKey).
 *
 * Several offers up at once (a shard clicked, a NEW BLUEPRINT, the portal), one press does one thing: the newest offer
 * takes it (portalNewest). The portal's card and the OPEN chip sit in different places on the screen, so "on top"
 * says nothing; the one that came last is the one the player just saw arrive.
 *
 * Loaded with the card (hud/PortalChip.tsx), which lends the key handlers its answer (hud/blueprintUnlockKey.ts
 * lendPortalOpener), so they never load the portals store just to ask.
 */

import { useEffect } from 'react'
import { usePortals } from '../store/usePortals'
import { modalUp } from '../hooks/useEscape'
import { modeCardOpen } from '../hooks/useMouseLock'
import { useShardOffer } from './shardOffer'
import { lendPortalOpener, nextOfferTick, unlockChipShownAt } from './blueprintUnlockKey'

/** When the portal's offer and the shard's came (numbered with the NEW BLUEPRINT chip's, blueprintUnlockKey.ts). */
let portalAt = 0
let shardAt = 0

usePortals.subscribe((s, prev) => { if (s.offer && s.offer !== prev.offer) portalAt = nextOfferTick() })
useShardOffer.subscribe((s, prev) => { if (s.offer && s.offer !== prev.offer) shardAt = nextOfferTick() })

/**
 * Whether the portal's offer came after every other offer the key could answer now. Only offers still up count (review
 * of #1329): a shard offer cleared (its ✕, Esc, a tap elsewhere) or a NEW BLUEPRINT chip gone from the screen never
 * outranks the portal, however late it came.
 */
export function portalNewest(): boolean {
  const shard = useShardOffer.getState().offer !== null ? shardAt : 0
  return portalAt > shard && portalAt > unlockChipShownAt()
}

/** How many portal cards with USE are drawn now: the key acts only on a card you can see (as the OPEN chip's). */
let drawnCards = 0

/** The card with USE drawn (PortalChip, while it offers the portal): counted for as long as it stands. */
export function usePortalCardDrawn(drawn: boolean): void {
  useEffect(() => {
    if (!drawn) return
    drawnCards += 1
    return () => { drawnCards -= 1 }
  }, [drawn])
}

/**
 * The offer's key pressed: with the portal's card up it goes through, as USE does. Left alone, false: no portal
 * offered, already going through, the card not drawn, or a modal or a mode's own card up (the menu open beside it is fine). A held key uses
 * it once: its repeats are taken and do nothing.
 */
export function enterPortalByKey(repeat: boolean): boolean {
  const s = usePortals.getState()
  // The gate the NEW BLUEPRINT chip's key has (hud/BlueprintUnlockChip.tsx openUnlockByKey): a modal or the bag up, or
  // no card drawn. The MENU open beside the scene leaves the card drawn, so it leaves the key too (owner, 2026-12-18).
  if (!s.offer || s.entering || drawnCards <= 0 || modalUp() || modeCardOpen()) return false
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) return false
  if (!repeat) void s.enter()
  return true
}

lendPortalOpener(enterPortalByKey, portalNewest)
