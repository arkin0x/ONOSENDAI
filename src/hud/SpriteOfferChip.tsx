/**
 * SpriteOfferChip.tsx - OPEN and a sprite's kind, after a tap on the sprite in
 * the scene (owner, 2026-12-19: "probably a chip like shards, then tap the
 * chip or press Y to view a simple modal"; hud/spriteOffer.ts says what offers
 * it and what takes it away). The shard's own chip (hud/ShardOfferChip.tsx):
 * its plate, its place on the OPEN line at the foot of the top-left stack,
 * its key (Y) printed with a mouse, its Escape. Where the shard's wears the
 * pyramid, this wears a dot of the sprite's own colour. Its tap opens the
 * sprite's card (hud/SpriteModal.tsx), and the chip goes.
 */

import { useEffect, useRef, type CSSProperties } from 'react'
import { KEEPS_LOOK, useEscape } from '../hooks/useEscape'
import { spriteFamilyName, spriteKindName } from '../lib/sprites/detail'
import { useCyberspace } from '../store/useCyberspace'
import { useTv } from '../store/useTv'
import { SHARD_OFFER_KEY } from './shardOffer'
import { spriteCss } from './spriteLook'
import { clearSpriteOffer, installSpriteOfferTaps, noteSpriteChipDrawn, openOfferedSprite, useSpriteOffer } from './spriteOffer'

export function SpriteOfferChip(): JSX.Element | null {
  const offer = useSpriteOffer((s) => s.offer)
  useEscape('chip', offer !== null, clearSpriteOffer, KEEPS_LOOK)
  const drawn = offer !== null
  useEffect(() => (drawn ? noteSpriteChipDrawn() : undefined), [drawn])
  if (!offer) return null
  // The card's own title (hud/SpriteModal.tsx): the chip and the card name it alike.
  const words = `Open ${(offer.kindId !== undefined ? spriteKindName({ kindId: offer.kindId, family: offer.family }) : spriteFamilyName(offer.family)).toLowerCase()}`
  return (
    <button
      type="button"
      className="statchip statchip--offer statchip--sprite chamfered"
      onClick={() => { openOfferedSprite() }}
      title={words}
      aria-label={words}
      aria-keyshortcuts={SHARD_OFFER_KEY}
    >
      <span className="spritedot" style={{ '--sprite': spriteCss(offer.side, offer.hardness, offer.hue) } as CSSProperties} aria-hidden />
      <span className="statchip__words">{words}</span>
      <kbd className="statchip__key" aria-hidden>{SHARD_OFFER_KEY}</kbd>
    </button>
  )
}

/**
 * Takes the offer away, for as long as App is up, as the shard's watch does (hud/ShardOfferChip.tsx
 * useShardOfferWatch): any other tap on the scene, and a switch between MAIN and VIEW, to another identity, or into
 * Cyberspace TV. A sprite no longer drawn is the scene's to tell (scene/Sprites.tsx).
 */
export function useSpriteOfferWatch(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    return installSpriteOfferTaps(window)
  }, [])
  const viewing = useCyberspace((s) => s.focus !== null)
  const me = useCyberspace((s) => s.identity.pubkey)
  const tv = useTv((s) => s.on)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    clearSpriteOffer()
  }, [viewing, me, tv])
}
