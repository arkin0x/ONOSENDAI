/**
 * spriteOffer.ts - a tap on a sprite offers its card, as a tap on a shard
 * does (owner, 2026-12-19: "i want to be able to tap on sprites to see
 * something. probably a chip like shards, then tap the chip or press Y to
 * view a simple modal showing the sprite's details"; hud/shardOffer.ts is the
 * shard's).
 *
 * The scene's tap on a sprite's light (scene/Sprites.tsx SpriteTap) puts the
 * sprite here; the chip on the OPEN line (hud/SpriteOfferChip.tsx) names it,
 * and its tap, or Y, opens the card (hud/SpriteModal.tsx). One offer at a
 * time on that line: a sprite's takes a shard's place and a shard's takes a
 * sprite's.
 *
 * What takes the offer away, as the shard's:
 * - another sprite's tap, or a shard's;
 * - any other tap on the scene (installSpriteOfferTaps). A drag is the camera's and leaves it;
 * - Escape;
 * - its sprite no longer among those the scene draws (spritesListed: zoomed
 *   out past its class, flown off, the Sprites switch off), a switch between
 *   MAIN and VIEW, another identity, Cyberspace TV;
 * - the chip's own tap, which opens the card.
 *
 * Light on purpose, as shardOffer.ts: zustand and the scene canvas's test.
 */

import { create } from 'zustand'
import { isSceneTarget, MAX_MS, SLOP } from '../hooks/useCanvasTap'
import { modalUp } from '../hooks/useEscape'
import { modeCardOpen } from '../hooks/useMouseLock'
import type { SpriteFamily, SpriteSide } from '../lib/sprites/constants'
import { clearShardOffer, useShardOffer } from './shardOffer'

/** A sprite a tap hit: its id (DECK-0011 §4) and as much of it as the chip draws. */
export interface SpriteOffer {
  id: string
  family: SpriteFamily
  /** Its kind (lib/sprites/kinds.ts), when the scene knew it: what the chip names it. */
  kindId?: string
  side: SpriteSide
  hardness: number
  hue: number
  /** A Stirring's own: its colour (lib/sprites/stirring.ts STIR_COLOURS's id) and whether it follows your own trail. */
  stir?: StirLook
}

/** What a Stirring's card shows of the one tapped: they have no ids of their own (lib/sprites/trailFollower.ts). */
export interface StirLook {
  colour: string
  own: boolean
  /** The one tapped, as this page names it (lib/sprites/trailFollower.ts trailFollowerById), for its ROUTE: never kept or shared. */
  id?: string
}

export const useSpriteOffer = create<{ offer: SpriteOffer | null }>(() => ({ offer: null }))

/** The sprite whose card is open (hud/SpriteModal.tsx), by id, or null. */
export const useSpriteCard = create<{ id: string | null; stir?: StirLook }>(() => ({ id: null }))

/** Bumped by every offer, so the tap that made one can tell it did (installSpriteOfferTaps). */
let offers = 0

/** A tap hit this sprite: the chip offers it, in place of any other, a shard's too. */
export function offerSprite(s: SpriteOffer): void {
  offers += 1
  clearShardOffer()
  const now = useSpriteOffer.getState().offer
  if (now && now.id === s.id && now.stir?.colour === s.stir?.colour && now.stir?.own === s.stir?.own) return
  useSpriteOffer.setState({ offer: { id: s.id, family: s.family, ...(s.kindId !== undefined ? { kindId: s.kindId } : {}), side: s.side, hardness: s.hardness, hue: s.hue, ...(s.stir ? { stir: { ...s.stir } } : {}) } })
}

/** The chip away, with nothing opened. */
export function clearSpriteOffer(): void {
  if (useSpriteOffer.getState().offer !== null) useSpriteOffer.setState({ offer: null })
}

/** The chip's tap, or its key: the offered sprite's card opens, and the chip goes. False when nothing was offered. */
export function openOfferedSprite(): boolean {
  const now = useSpriteOffer.getState().offer
  if (!now) return false
  useSpriteOffer.setState({ offer: null })
  useSpriteCard.setState(now.stir ? { id: now.id, stir: now.stir } : { id: now.id, stir: undefined })
  return true
}

/**
 * How many sprite chips are drawn now: the key acts only on a chip you can see, as the shard's does
 * (hud/ShardOfferChip.tsx offerChipDrawn). The chip counts itself in while it is mounted.
 */
let drawnChips = 0

export function noteSpriteChipDrawn(): () => void {
  drawnChips += 1
  return () => { drawnChips -= 1 }
}

/**
 * The offer's key pressed (Y, hud/shardOffer.ts SHARD_OFFER_CODE; asked by hud/blueprintUnlockKey.ts
 * openOfferedByKey after the shard's): with a sprite offered and its chip drawn, its card opens, as the chip's click
 * does. Left alone, false: nothing offered, or a dialog or a mode's own card up, which keep their own keys (the
 * shard's rules, hud/ShardOfferChip.tsx openOfferByKey). A held key opens once.
 */
export function openSpriteOfferByKey(repeat: boolean): boolean {
  if (useSpriteOffer.getState().offer === null || drawnChips <= 0 || modalUp() || modeCardOpen()) return false
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) return false
  if (!repeat) openOfferedSprite()
  return true
}

/** A sprite's card, by its id: from the chip, and from a list or a bookmark later. */
export function openSpriteCard(id: string, stir?: StirLook): void {
  useSpriteCard.setState({ id, stir })
}

export function closeSpriteCard(): void {
  if (useSpriteCard.getState().id !== null) useSpriteCard.setState({ id: null, stir: undefined })
}

/**
 * The sprites the scene draws from now (scene/Sprites.tsx tells it whenever the engine hands over a new list, never per
 * frame; null when it draws none at all): an offered sprite not among them goes, as nothing in the scene stands
 * behind its chip any more. An open card stays: it is read from the id alone.
 */
export function spritesListed(sprites: ReadonlyArray<{ id: string }> | null): void {
  const now = useSpriteOffer.getState().offer
  if (!now) return
  if (sprites) for (let i = 0; i < sprites.length; i++) if (sprites[i].id === now.id) return
  clearSpriteOffer()
}

// A shard offered by any road (its tap, a probe) takes the line.
useShardOffer.subscribe((s) => { if (s.offer !== null) clearSpriteOffer() })

/**
 * Any other tap on the scene takes the offer away, as the shard's does (hud/shardOffer.ts installShardOfferTaps, the
 * same rule and the same reasons): decided at the click, heard on the window as it bubbles, after the scene's handlers
 * have had theirs, so a tap that offered a sprite during that click keeps its offer and every other tap clears it.
 * Returns the uninstall.
 */
export function installSpriteOfferTaps(win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>): () => void {
  let start: { x: number; y: number; t: number; offers: number } | null = null
  let tapped = false
  const down = (ev: Event): void => {
    const e = ev as PointerEvent
    tapped = false
    start = isSceneTarget(e.target) && e.isPrimary !== false ? { x: e.clientX, y: e.clientY, t: e.timeStamp, offers } : null
  }
  const up = (ev: Event): void => {
    const e = ev as PointerEvent
    const s = start
    if (!s) return
    tapped = e.timeStamp - s.t <= MAX_MS && Math.hypot(e.clientX - s.x, e.clientY - s.y) <= SLOP
  }
  const click = (e: Event): void => {
    const s = start
    const was = tapped
    start = null
    tapped = false
    if (!s || !was || !isSceneTarget(e.target)) return
    if (offers !== s.offers) return
    clearSpriteOffer()
  }
  const cancel = (): void => { start = null; tapped = false }
  win.addEventListener('pointerdown', down, { capture: true, passive: true })
  win.addEventListener('pointerup', up, { capture: true, passive: true })
  win.addEventListener('click', click, { passive: true })
  win.addEventListener('pointercancel', cancel, { passive: true })
  return () => {
    win.removeEventListener('pointerdown', down, { capture: true })
    win.removeEventListener('pointerup', up, { capture: true })
    win.removeEventListener('click', click)
    win.removeEventListener('pointercancel', cancel)
  }
}

// DEV window handle, the house pattern (__shardOffer): a browser check offers a sprite or opens a card by hand.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __spriteOffer?: unknown }).__spriteOffer = { offer: useSpriteOffer, card: useSpriteCard }
}
