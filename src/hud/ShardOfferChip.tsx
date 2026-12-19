/**
 * ShardOfferChip.tsx - OPEN and a shard's name, top left, after a
 * tap on the shard in the scene (owner, 2026-12-05; hud/shardOffer.ts says
 * what offers it and what takes it away). Its tap opens the shard's card, the
 * one a tap on the shard opened before (SecretModal), and the chip goes.
 *
 * The stack's last line, under the fold arrow (App.tsx), folded or not: its
 * coming and going moves no other chip, and folding the chips never hides it,
 * so a shard's tap always shows something. Not in the status row: on a phone
 * the row has about 78px left beside the compass at 412px wide and none at
 * 360px, so the chip there read OPEN… with no name, or wrapped the row and
 * pushed every chip under it down. A long name ends in an ellipsis: the chip
 * keeps one line and stays short of the compass (styles.css .statchip--offer).
 *
 * With the mouse captured in MAIN the chip is no card (owner, 2026-12-14: "clicking a shard will unlock your cursor
 * automatically. it shouldnt do that"): the mouse keeps looking and no triangle comes up for it (useEscape keepsLook,
 * hooks/useMouseLock.ts cardOpen), and its key (hud/shardOffer.ts SHARD_OFFER_CODE, Y) opens the shard instead, in
 * MAIN, VIEW and WALK alike, printed on the chip as CHUNK LOCK prints J on UNLOCK (terrain/ChunkLockChip.tsx), with a
 * mouse only (styles.css). With the mouse free a click on the chip opens it, as before; a finger taps it, as before.
 */

import { useEffect, useRef } from 'react'
import { ItemIcon } from './ItemIcon'
import { clearShardOffer, installShardOfferTaps, offerWords, SHARD_OFFER_KEY, takeShardOffer, useShardOffer } from './shardOffer'
import { useShards } from '../store/useShards'
import { KEEPS_LOOK, modalUp, useEscape } from '../hooks/useEscape'
import { modeCardOpen } from '../hooks/useMouseLock'
import { useCyberspace } from '../store/useCyberspace'
import { useTv } from '../store/useTv'
import { SpriteOfferChip } from './SpriteOfferChip'
import { useSpriteOffer } from './spriteOffer'

/** Open the offered shard's card, the chip away. */
export function openOfferedShard(): void {
  const key = takeShardOffer()
  if (key) useShards.getState().selectSecret(key)
}

/**
 * How many OPEN chips are drawn now: the key acts only on a chip you can see (review of #1278: App takes the whole
 * stack away while a shard is being placed, while HOSAKA's offer is up or with the screen crowded, and the offer stays
 * set behind it; Y then opened the card over the placing bar).
 */
let drawnChips = 0

/** Whether an OPEN chip is drawn now (ShardOfferChip mounted with something to offer). */
export function offerChipDrawn(): boolean {
  return drawnChips > 0
}

/**
 * The offer's key pressed (terrain/TerrainView.tsx terrainKeys in MAIN, hooks/useKeyboard.ts elsewhere, both past the
 * tour): with a shard offered it opens that shard as the chip's click does, and a captured mouse stays captured (the
 * card's triangle works it then). Left alone, false: nothing offered, or a dialog up (the modal layer, anything
 * aria-modal, the FIELD SURVEY card among them), or a mode's own card (the bag, MAIN's placing cards), which keep their
 * own keys. The MENU open beside the scene leaves the chip drawn, so it leaves the key too, as it does the portal's and
 * the NEW BLUEPRINT chip's (review of #1334: else Y skipped the shard there and used an older offer). The chips on the Escape stack never stop it (review of #1278: VIEW's bar, the ride's bar, BUILD's,
 * NOW PLAYING and who is here are always up there). A field with the caret never gets here (its callers). A held key
 * opens once: its repeats are taken and do nothing. Only while the chip is drawn (offerChipDrawn).
 */
export function openOfferByKey(repeat: boolean): boolean {
  if (useShardOffer.getState().offer === null || !offerChipDrawn() || modalUp() || modeCardOpen()) return false
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) return false
  if (!repeat) openOfferedShard()
  return true
}

export function ShardOfferChip(): JSX.Element | null {
  const offer = useShardOffer((s) => s.offer)
  // A shard deleted, muted or blocked since its tap offers nothing: the chip goes, as an open card closes (SecretModal).
  const gone = useShards((s) => (offer ? s.secretByEvent(offer.key) === null : false))
  useEffect(() => { if (offer && gone) clearShardOffer() }, [offer, gone])
  useEscape('chip', offer !== null && !gone, clearShardOffer, KEEPS_LOOK)
  const drawn = offer !== null && !gone
  useEffect(() => {
    if (!drawn) return
    drawnChips += 1
    return () => { drawnChips -= 1 }
  }, [drawn])
  if (!offer || gone) return null
  const words = offerWords(offer.name)
  return (
    <button
      type="button"
      className="statchip statchip--offer chamfered"
      onClick={openOfferedShard}
      title={words}
      aria-label={words}
      aria-keyshortcuts={SHARD_OFFER_KEY}
    >
      <ItemIcon type="shard" size={13} />
      <span className="statchip__words">{words}</span>
      <kbd className="statchip__key" aria-hidden>{SHARD_OFFER_KEY}</kbd>
    </button>
  )
}

/** The OPEN chip on its own line at the foot of the stack (a shard's, or a sprite's); nothing at all while nothing is offered, so no gap is left. */
export function ShardOfferLine(): JSX.Element | null {
  const offered = useShardOffer((s) => s.offer !== null)
  // A sprite's offer stands on the same line, in the shard's place: one or the other (hud/spriteOffer.ts).
  const sprite = useSpriteOffer((s) => s.offer !== null)
  if (offered) return <div className="shardoffer-line"><ShardOfferChip /></div>
  return sprite ? <div className="shardoffer-line"><SpriteOfferChip /></div> : null
}

/**
 * Takes the offer away, for as long as App is up: any other tap on the scene (hud/shardOffer.ts
 * installShardOfferTaps), and a switch between MAIN and VIEW, to another identity, or into Cyberspace TV, as the chip
 * would stand for a shard tapped somewhere you are no longer looking from. A shard no longer drawn (a far landing, out
 * of reach) is the scene's to tell (scene/WorldShards.tsx setDrawnShards).
 */
export function useShardOfferWatch(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    return installShardOfferTaps(window)
  }, [])
  const viewing = useCyberspace((s) => s.focus !== null)
  const me = useCyberspace((s) => s.identity.pubkey)
  const tv = useTv((s) => s.on)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    clearShardOffer()
  }, [viewing, me, tv])
}
