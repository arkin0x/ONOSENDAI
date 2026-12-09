/**
 * LiveSwitch.tsx - LOCAL and LIVE, in the chain chip's open body (owner,
 * 2026-12-02: "LOCAL / LIVE moves into the chain chip"; the closed chip
 * shows the state as a dot, green LIVE or grey with a slash LOCAL, ruled
 * 2026-12-03). It was the pair of buttons under COMMIT on the pad
 * (hud/TouchControls.tsx), so a desktop had it only there; now every screen
 * reaches it from the chip.
 *
 * Two 44px buttons (no head: the line under them says it all, owner
 * 2026-12-05) (the current one lit) and one line
 * saying what that means. Going LIVE asks first, with arkinox's words exactly
 * as he wrote them (GO_LIVE_BODY), in the same ConfirmModal; going LOCAL
 * needs no question. The switch is not moved until the confirm, so a cancel,
 * a tap on the backdrop, or the chip closing under the card all leave the
 * identity on LOCAL. Moves kept on this device while LOCAL are counted in
 * the line under it, which the closed chip used to say.
 *
 * While LIVE, work nobody else can see is said under the line in amber
 * (owner item 24, 2026-12-07; ChainExplorer.tsx unpublishedOf): your last
 * moves not on a relay, your blocks here waiting for this device's builder
 * key, and PUBLISH when a tap sends them. Gone the moment they are out.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useEscape } from '../hooks/useEscape'
import { setStatusPanel, useCloseOnOutsideTap, useStatusPanelOpen } from './statusPanels'
import { CircleOff, CloudOff, HardDrive, Radio, Upload } from 'lucide-react'
import { ConfirmModal } from './ConfirmModal'
import { useCyberspace } from '../store/useCyberspace'
import { DEFAULT_RELAY } from '../store/useRelays'
import { noCallout } from '../hooks/useRepeatable'
import { useNewcomerView, useRevealClass } from '../newcomer/useNewcomer'
import { say } from '../newcomer/names'

/**
 * arkinox's wording, kept exactly as he wrote it, bullet shapes and blank
 * lines included: `.modal__pre` is `white-space: pre-wrap` so the line
 * breaks and the leading space on the first bullet survive to the screen.
 */
export const GO_LIVE_BODY = [
  'LIVE means actions you take and things you hide in cyberspace are published to relays so others can see them. LOCAL holds your chain and what you hide on this device privately.',
  '',
  'If you switch to LIVE,',
  ' - your next movement action will be published as well as your entire chain history',
  '- hidden objects stay LOCAL until each one is published by clicking the LIVE button next to it',
  '',
  'Switch to LIVE now?',
].join('\n')

/** The one line under the switch, for each state. */
export const LIVE_LINE = {
  live: 'LIVE: your moves and what you hide go to the relays.',
  local: 'LOCAL: your chain stays on this device. Nothing is published.',
} as const

/** The line under the switch, in the newcomer view's plain words when that is on (newcomer/names.ts). */
export function liveLine(live: boolean, plain: boolean): string {
  const line = live ? LIVE_LINE.live : LIVE_LINE.local
  return plain ? line.replace(/^(LIVE|LOCAL):/, (_, w: string) => `${say(w, true)}:`) : line
}

/** "3 moves kept on this device" for a LOCAL chain with moves not yet sent; '' with none. */
export function keptLine(kept: number): string {
  return kept > 0 ? `${kept.toLocaleString('en-US')} ${kept === 1 ? 'move' : 'moves'} kept on this device` : ''
}

/**
 * What of your own work nobody else can see while you are LIVE (owner item
 * 24, 2026-12-07: a player sat in LIVE for days with his moves kept behind
 * the shut gate and his blocks saved only on his device, and never knew).
 * The CHAIN chip (hud/ChainExplorer.tsx unpublishedOf) wears it in amber
 * for as long as it lasts, the notice line says it with a count, and the
 * open chip says it in a sentence with PUBLISH when a tap can send it.
 */
export interface Unpublished {
  /** Your moves not on a relay: kept behind the shut gate, or still waiting STUCK_AFTER_S (ChainExplorer.tsx) after the oldest was signed. 0 for none. */
  moves: number
  /** They are kept behind the shut release gate, so PUBLISH sends them (store publishNow). */
  canPublish: boolean
  /** Your blocks here wait only because this device's builder key is not named on the relay yet (store/terrainShare.ts `unnamed`). */
  builds: boolean
}

/** The open chip's sentence for the moves: "Nobody else can see your last 12 moves." */
export function unpublishedLine(moves: number): string {
  return moves === 1 ? 'Nobody else can see your last move.' : `Nobody else can see your last ${moves.toLocaleString('en-US')} moves.`
}

/** The open chip's sentence for the blocks, with how it clears when no PUBLISH can (the key is named on your next move). */
export function buildsLine(canPublish: boolean): string {
  return `Your builds here are only on this device. Your builder key isn't on the relay yet.${canPublish ? '' : ' It goes out with your next move.'}`
}

export function LiveSwitch({ kept = 0, unpub = null }: { kept?: number; unpub?: Unpublished | null }): JSX.Element {
  const live = useCyberspace((s) => s.live)
  const plain = useNewcomerView()
  const veil = useRevealClass()
  // Open only while going LOCAL to LIVE: the switch itself is not moved until the confirm.
  const [goLive, setGoLive] = useState(false)
  const extra = !live ? keptLine(kept) : ''
  return (
    <div className={`liveswitch${veil('pad.publish')}`} role="group" aria-label="Publishing mode">
      <div className="liveswitch__row">
        <button
          type="button"
          className={`liveswitch__opt liveswitch__opt--local chamfered${live ? '' : ' is-on'}`}
          aria-pressed={!live}
          title="Local: sign actions but keep them on this device"
          {...noCallout}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); useCyberspace.getState().setLive(false) }}
          onClick={(e) => { if (e.detail === 0) useCyberspace.getState().setLive(false) }}
        ><CircleOff size={13} strokeWidth={2} aria-hidden />{say('LOCAL', plain)}</button>
        <button
          type="button"
          className={`liveswitch__opt liveswitch__opt--live chamfered${live ? ' is-on' : ''}`}
          aria-pressed={live}
          title={`Live: your next action publishes it and the whole chain behind it to ${DEFAULT_RELAY.replace(/^wss:\/\//, '')}`}
          {...noCallout}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (!live) setGoLive(true) }}
          onClick={(e) => { if (e.detail === 0 && !live) setGoLive(true) }}
        ><Radio size={13} strokeWidth={2} aria-hidden />{say('LIVE', plain)}</button>
      </div>
      <span className="liveswitch__line">{liveLine(live, plain)}</span>
      {extra && <span className="liveswitch__line liveswitch__line--kept">{extra}</span>}
      {live && unpub && <UnpublishedLines unpub={unpub} />}
      {goLive && (
        <ConfirmModal
          title="Publishing"
          body={<span className="modal__pre">{GO_LIVE_BODY}</span>}
          confirmLabel="SWITCH TO LIVE"
          cancelLabel="CANCEL"
          danger={false}
          cardClassName="golive"
          onConfirm={() => { setGoLive(false); useCyberspace.getState().setLive(true) }}
          onCancel={() => setGoLive(false)}
        />
      )}
    </div>
  )
}

/**
 * LOCAL and LIVE where the chain chip is not drawn: BUILD (the chain chip
 * steps out of BUILD's way), ?nochip=1, and the tour. The LIVE dot alone,
 * 44px, first in the status row; a tap drops the same switch under it, and a
 * tap again, a tap anywhere else, or Esc, closes it. Veiled with the switch until the newcomer
 * tour reaches publishing.
 */
export function LiveChip(): JSX.Element {
  const live = useCyberspace((s) => s.live)
  const veil = useRevealClass()
  // One status-row panel open at a time (hud/statusPanels.ts): opening the switch closes NEARBY or the notices' list.
  const open = useStatusPanelOpen('live')
  const close = useCallback(() => setStatusPanel('live', false), [])
  useEscape('chip', open, close)
  // A tap anywhere else closes it too (it lies over BUILD's bar while open).
  const wrap = useRef<HTMLDivElement>(null)
  useCloseOnOutsideTap(wrap, open, close)
  useEffect(() => close, [close])
  const toggle = (): void => setStatusPanel('live', !open)
  return (
    <div ref={wrap} className={`statchip-wrap${open ? ' is-open' : ''}${veil('pad.publish')}`}>
      <button
        type="button"
        className="statchip statchip--live chamfered"
        aria-label={`Publishing: ${live ? 'LIVE' : 'LOCAL'}`}
        aria-expanded={open}
        {...noCallout}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); toggle() }}
        onClick={(e) => { if (e.detail === 0) toggle() }}
      ><span className={`livedot ${live ? 'livedot--live' : 'livedot--local'}`} aria-hidden /></button>
      {open && <div className="explorer__body livechip__drop hudplate hudpanel chamfered"><LiveSwitch /></div>}
    </div>
  )
}

/**
 * Your work nobody else can see, in the open chip while LIVE: one amber line
 * for the moves, one for the blocks, and PUBLISH when the moves are kept
 * behind the shut gate (publishNow, the notice's own tap). No hint words:
 * the fact, then the one action.
 */
export function UnpublishedLines({ unpub }: { unpub: Unpublished }): JSX.Element {
  const publish = (): void => useCyberspace.getState().publishNow()
  return (
    <div className="liveswitch__unpub" role="status">
      {unpub.moves > 0 && (
        <span className="liveswitch__line liveswitch__line--unpub"><CloudOff size={11} strokeWidth={2.25} aria-hidden />{unpublishedLine(unpub.moves)}</span>
      )}
      {unpub.builds && (
        <span className="liveswitch__line liveswitch__line--unpub"><HardDrive size={11} strokeWidth={2.25} aria-hidden />{buildsLine(unpub.canPublish)}</span>
      )}
      {unpub.canPublish && unpub.moves > 0 && (
        <button
          type="button"
          className="liveswitch__publish chamfered"
          {...noCallout}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); publish() }}
          onClick={(e) => { if (e.detail === 0) publish() }}
        ><Upload size={13} strokeWidth={2} aria-hidden />PUBLISH</button>
      )}
    </div>
  )
}
