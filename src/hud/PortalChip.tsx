/**
 * PortalChip.tsx - a portal in the instrument stack (store/usePortals.ts;
 * DECK-0003 §3.6).
 *
 * | When | It shows |
 * |---|---|
 * | a portal is near (within APPROACH gibsons) | PORTAL · its name, the hop's time here and how far it leads |
 * | you stepped into it | its name alone (USE says what it is), the same second line, with USE (or Y, hud/portalKey.ts): one press starts the ordinary HOP there (its proof, signature and any HOSAKA price are the HOP's own, shown by its own panel) |
 * | USE pressed | nothing: the HOP's own progress says how it goes |
 * | you arrived through one | RETURN PORTAL with MAKE, which opens the BAG on SHARDS › MINE with the next portal leading back; ✕ skips it |
 *
 * The chip keeps one height in every state, so nothing below it jumps, and
 * each line is cut short rather than wrapped: the time leads the second line
 * so a phone cuts the distance, never the time (as the PORTAL card's foot).
 *
 * USE was ENTER (owner, 2026-12-17: "maybe change "ENTER" to "USE""), and Y presses it where there is a keyboard,
 * printed on it as PLACE prints its E (hud/portalKey.ts; no keycap on a touch screen). The button keeps its size.
 */

import { Orbit, Undo2 } from 'lucide-react'
import { formatDistance } from 'sno-core/scale'
import { etaLabel, type PortalEta } from '../lib/portal'
import { usePortals } from '../store/usePortals'
import { useRideNow } from '../store/rideScreen'
import { dropPortalPrefill, usePortalDraft } from '../store/portalDraft'
import { useShards } from '../store/useShards'
import { useTerrain } from '../store/useTerrain'
import { openBagOn } from '../terrain/openBag'
import { useBagOpen } from '../terrain/bagOpen'
import { ModalClose } from './ui/ModalClose'
import { Key } from '../terrain/TerrainKey'
import { SHARD_OFFER_KEY } from './shardOffer'
import { usePortalCardDrawn } from './portalKey'

/** The chip's second line: the hop's time on this machine (or ROUTE) first, then how far the destination is. */
export function portalMeta(distance: bigint, eta: PortalEta): string {
  const far = formatDistance(distance)
  if (!eta.oneHop) return `ROUTE · ${far}`
  const t = etaLabel(eta.seconds)
  return t ? `${t} · ${far}` : far
}

/**
 * What the chip is called: PORTAL, and the destination's name when it has
 * one. With USE showing (`entering`), the name alone, so it has the room
 * USE takes; PORTAL still when it has no name.
 */
export function portalTitle(label: string, entering = false): string {
  if (!label) return 'PORTAL'
  return entering ? label : `PORTAL · ${label}`
}

/**
 * MAKE on RETURN PORTAL: the next portal placed leads back, and the BAG opens on SHARDS › MINE (unified BAG plan,
 * PR 6), where a portal shard's PLACE puts it where every PLACE does: at the spot MAIN's crosshair points at, at VIEW's
 * cursor, or at the build cursor in the teaching BUILD mode. The bag closed without placing anything forgets the way
 * back (below), as BUILD ending did.
 */
export function makeReturnPortal(): void {
  const r = usePortals.getState().returnOffer
  if (!r) return
  usePortalDraft.setState({ prefill: { to: r.to, label: '' } })
  usePortals.getState().dismissReturn()
  openBagOn('shards', { source: 'mine' })
}

// The bag closed with nothing lined up from it (✕, Esc, I, the menu or the workshop opening): a RETURN not placed is
// not carried into the next portal placed some other time. A placement under way from the bag has taken it already.
useTerrain.subscribe((s, prev) => {
  if (s.sheet || !prev.sheet || !usePortalDraft.getState().prefill) return
  queueMicrotask(() => {
    if (useTerrain.getState().sheet || useBagOpen.getState().returnTo !== null || useShards.getState().pending !== null) return
    dropPortalPrefill()
  })
})

export function PortalChip(): JSX.Element | null {
  const near = usePortals((s) => s.near)
  const offer = usePortals((s) => s.offer)
  const entering = usePortals((s) => s.entering)
  const back = usePortals((s) => s.returnOffer)
  // Y acts only on a card you can see (hud/portalKey.ts enterPortalByKey).
  // Mid-ride nothing moves you (store/rideScreen.ts): no portal offered, so no USE and no Y.
  const riding = useRideNow()
  usePortalCardDrawn(!entering && !riding && offer !== null)
  if (entering || riding) return null
  if (offer) {
    return (
      <div className="hyperbar portalbar portalbar--offer" role="status">
        <Orbit className="toast__build portalbar__mark" size={16} strokeWidth={2.25} aria-hidden />
        <span className="hyperbar__text">
          <span className="hyperbar__label">{portalTitle(offer.to.label, true)}</span>
          <span className="hyperbar__meta">{portalMeta(offer.distance, offer.eta)}</span>
        </span>
        <button className="hyperbar__end portalbar__enter" onClick={() => { void usePortals.getState().enter() }} title="Hop there" aria-keyshortcuts={SHARD_OFFER_KEY}>USE<Key desktop>{SHARD_OFFER_KEY}</Key></button>
        <ModalClose className="portalbar__close" onClose={() => usePortals.getState().dismiss()} label="Not now" />
      </div>
    )
  }
  if (near) {
    return (
      <div className="hyperbar portalbar" role="status">
        <Orbit className="toast__build portalbar__mark" size={16} strokeWidth={2.25} aria-hidden />
        <span className="hyperbar__text">
          <span className="hyperbar__label">{portalTitle(near.to.label)}</span>
          <span className="hyperbar__meta">{portalMeta(near.distance, near.eta)}</span>
        </span>
      </div>
    )
  }
  if (back) {
    return (
      <div className="hyperbar portalbar portalbar--return" role="status">
        <Undo2 className="toast__build portalbar__mark" size={16} strokeWidth={2.25} aria-hidden />
        <span className="hyperbar__text">
          <span className="hyperbar__label">RETURN PORTAL</span>
          <span className="hyperbar__meta">Back to where you came from</span>
        </span>
        <button className="hyperbar__end portalbar__make" onClick={makeReturnPortal} title="Place a portal here that leads back">MAKE</button>
        <ModalClose className="portalbar__close" onClose={() => usePortals.getState().dismissReturn()} label="Skip" />
      </div>
    )
  }
  return null
}
