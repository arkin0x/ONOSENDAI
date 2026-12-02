/**
 * PortalChip.tsx - a portal in the instrument stack (store/usePortals.ts;
 * DECK-0003 §3.6).
 *
 * | When | It shows |
 * |---|---|
 * | a portal is near (within APPROACH gibsons) | PORTAL · its name, how far it leads and the hop's time here |
 * | you stepped into it | the same, with ENTER: one press starts the ordinary HOP there (its proof, signature and any HOSAKA price are the HOP's own, shown by its own panel) |
 * | ENTER pressed | nothing: the HOP's own progress says how it goes |
 * | you arrived through one | RETURN PORTAL with MAKE, which opens PLACE OBJECT with the next portal leading back; ✕ skips it |
 *
 * The chip keeps one height in every state, so nothing below it jumps.
 */

import { Orbit, Undo2 } from 'lucide-react'
import { formatDistance } from 'sno-core/scale'
import { etaLabel, type PortalEta } from '../lib/portal'
import { usePortals } from '../store/usePortals'
import { usePortalDraft } from '../store/portalDraft'
import { useBuilder } from '../store/useBuilder'
import { useStash } from './stash'
import { ModalClose } from './ui/ModalClose'

/** The chip's second line: how far the destination is, and the hop's time on this machine. */
export function portalMeta(distance: bigint, eta: PortalEta): string {
  const far = formatDistance(distance)
  if (!eta.oneHop) return `${far} · ROUTE`
  const t = etaLabel(eta.seconds)
  return t ? `${far} · ${t}` : far
}

/** What the chip is called: PORTAL, and the destination's name when it has one. */
export function portalTitle(label: string): string {
  return label ? `PORTAL · ${label}` : 'PORTAL'
}

/** MAKE on RETURN PORTAL: the next portal placed leads back, and PLACE OBJECT opens in BUILD. */
export function makeReturnPortal(): void {
  const r = usePortals.getState().returnOffer
  if (!r) return
  usePortalDraft.setState({ prefill: { to: r.to, label: '' } })
  usePortals.getState().dismissReturn()
  if (!useBuilder.getState().active) useBuilder.getState().enter('build')
  useStash.getState().openModels()
}

export function PortalChip(): JSX.Element | null {
  const near = usePortals((s) => s.near)
  const offer = usePortals((s) => s.offer)
  const entering = usePortals((s) => s.entering)
  const back = usePortals((s) => s.returnOffer)
  if (entering) return null
  if (offer) {
    return (
      <div className="hyperbar portalbar portalbar--offer" role="status">
        <Orbit className="toast__build portalbar__mark" size={16} strokeWidth={2.25} aria-hidden />
        <span className="hyperbar__text">
          <span className="hyperbar__label">{portalTitle(offer.to.label)}</span>
          <span className="hyperbar__meta">{portalMeta(offer.distance, offer.eta)}</span>
        </span>
        <button className="hyperbar__end portalbar__enter" onClick={() => { void usePortals.getState().enter() }} title="Hop there">ENTER</button>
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
