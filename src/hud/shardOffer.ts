/**
 * shardOffer.ts - a tap on a shard offers its card, it does not open it
 * (owner, 2026-12-05: "When you tap on a shard, it immediately loads that
 * shard's modal. However, this is kind of troublesome when there are a lot of
 * shards around. Instead, if your tap hits a shard, let's add a small chip in
 * the top left with the shard icon 'open <name>'. Tapping the chip makes it
 * disappear and opens the shard modal.").
 *
 * The scene's tap on a placed shard (scene/WorldShards.tsx tapPlaced) puts the
 * shard here; the chip at the foot of the top-left stack (hud/ShardOfferChip.tsx) shows OPEN
 * and its name, and its tap opens the card the tap used to open. Messages,
 * chests, doors, sounds, blueprints, items and seeds still open from a tap, as
 * every way in from a list (NEARBY, the bag, the workshop) does.
 *
 * What takes the offer away:
 * - another shard's tap, which offers that one instead;
 * - any other tap on the scene: on nothing, on a block, on one of the other
 *   kinds (installShardOfferTaps below). A drag is the camera's and leaves it;
 * - Escape (the chip's place on the Escape stack);
 * - its shard no longer drawn in the scene (setDrawnShards: out of reach after
 *   a far landing, another plane, muted, deleted), a switch between MAIN and
 *   VIEW, another identity, Cyberspace TV (hud/ShardOfferChip.tsx
 *   useShardOfferWatch);
 * - the chip's own tap, which opens the card.
 * No timeout: the chip waits for the player, as every way of clearing it is
 * something they did.
 *
 * Light on purpose: zustand and the scene canvas's test, no store of the
 * world, so whatever imports it (the scene's shards, the HUD) stays light.
 */

import { create } from 'zustand'
import { isSceneTarget, MAX_MS, SLOP } from '../hooks/useCanvasTap'

/**
 * The key that opens the offered shard, as the chip's click does (owner, 2026-12-14: "when the shard chip appears, we
 * should have a keyboard command to trigger it", and "let's do Y to open the shard chip toast"), as
 * KeyboardEvent.code and as printed on the chip. Y was free everywhere past the tour (owner, 2026-12-12: "Y and H
 * don't actually do anything useful, so we can unmap those"). The one place to change it: TERRAIN's keys hear it in
 * MAIN, with the mouse captured or not (terrain/TerrainView.tsx terrainKeys), the rest hear it in VIEW and WALK
 * (hooks/useKeyboard.ts), the chip prints it (hud/ShardOfferChip.tsx) and the controls list names it (hud/Hud.tsx).
 */
export const SHARD_OFFER_CODE = 'KeyY'
export const SHARD_OFFER_KEY = 'Y'

/** Whether a keydown's `code` is the offer's key. */
export function isShardOfferKey(code: string): boolean {
  return code === SHARD_OFFER_CODE
}

/** A shard a tap hit: its item key (useShards selectSecret's) and its name. */
export interface ShardOffer {
  key: string
  name: string
}

export const useShardOffer = create<{ offer: ShardOffer | null }>(() => ({ offer: null }))

/** Bumped by every offer, so the tap that made one can tell it did (installShardOfferTaps). */
let offers = 0

/** A tap hit the shard `key`: the chip offers it, in place of any other. */
export function offerShard(key: string, name: string): void {
  offers += 1
  const now = useShardOffer.getState().offer
  if (now && now.key === key && now.name === name) return
  useShardOffer.setState({ offer: { key, name } })
}

/**
 * The shards the scene draws now, within its reach (scene/WorldShards.tsx tells it on every change): an offer whose
 * shard is not among them goes, as nothing in the scene stands behind it any more.
 */
let drawn: ReadonlySet<string> = new Set()

/** The scene's shards drawn now (their item keys); an offered shard not among them is cleared. */
export function setDrawnShards(keys: Iterable<string>): void {
  drawn = new Set(keys)
  const now = useShardOffer.getState().offer
  if (now && !drawn.has(now.key)) clearShardOffer()
}

/** The chip away, with nothing opened. */
export function clearShardOffer(): void {
  if (useShardOffer.getState().offer !== null) useShardOffer.setState({ offer: null })
}

/** The chip's tap: the shard it offered, and the chip away. Null when nothing was offered. */
export function takeShardOffer(): string | null {
  const now = useShardOffer.getState().offer
  if (!now) return null
  useShardOffer.setState({ offer: null })
  return now.key
}

/** The words on the chip: OPEN and the name (drawn in capitals), or OPEN SHARD for a shard with none. */
export function offerWords(name: string): string {
  const n = name.trim()
  return `Open ${n || 'shard'}`
}

/**
 * Any other tap on the scene takes the offer away (see the head): a tap as
 * useCanvasTap counts one (a press that stays within SLOP and lifts within
 * MAX_MS), on the scene's own canvas. Decided at the click, heard on the
 * window as it bubbles, after the scene's handlers have had theirs (R3F
 * listens below the window): a tap that offered a shard during that click
 * keeps its offer, and every other tap clears it. Never cleared and offered
 * again in the one click, so the chip never blinks. Returns the uninstall.
 */
export function installShardOfferTaps(win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>): () => void {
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
    clearShardOffer()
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

// DEV window handle, the house pattern (__store, __shards): the browser probe offers a shard by hand (scripts/shard-offer-probe.mjs).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __shardOffer?: unknown }).__shardOffer = useShardOffer
}
