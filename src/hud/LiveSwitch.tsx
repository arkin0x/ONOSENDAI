/**
 * LiveSwitch.tsx - LOCAL and LIVE, in the chain chip's open body (owner,
 * 2026-12-02: "LOCAL / LIVE moves into the chain chip"; the closed chip
 * shows the state as a dot, green LIVE or grey with a slash LOCAL, ruled
 * 2026-12-03). It was the pair of buttons under COMMIT on the pad
 * (hud/TouchControls.tsx), so a desktop had it only there; now every screen
 * reaches it from the chip.
 *
 * A head saying what the current state means (ACTIONS ARE PUBLIC / ACTIONS ARE
 * NOT PUBLISHED, owner 2026-12-05), two 44px buttons (the current one lit) and one line
 * saying what that means. Going LIVE asks first, with arkinox's words exactly
 * as he wrote them (GO_LIVE_BODY), in the same ConfirmModal; going LOCAL
 * needs no question. The switch is not moved until the confirm, so a cancel,
 * a tap on the backdrop, or the chip closing under the card all leave the
 * identity on LOCAL. Moves kept on this device while LOCAL are counted in
 * the line under it, which the closed chip used to say.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useEscape } from '../hooks/useEscape'
import { setStatusPanel, useCloseOnOutsideTap, useStatusPanelOpen } from './statusPanels'
import { CircleOff, Radio } from 'lucide-react'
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

/** The switch's head, for each state (owner, 2026-12-05). */
export const LIVE_HEAD = {
  live: 'ACTIONS ARE PUBLIC',
  local: 'ACTIONS ARE NOT PUBLISHED',
} as const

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

export function LiveSwitch({ kept = 0 }: { kept?: number }): JSX.Element {
  const live = useCyberspace((s) => s.live)
  const plain = useNewcomerView()
  const veil = useRevealClass()
  // Open only while going LOCAL to LIVE: the switch itself is not moved until the confirm.
  const [goLive, setGoLive] = useState(false)
  const extra = !live ? keptLine(kept) : ''
  return (
    <div className={`liveswitch${veil('pad.publish')}`} role="group" aria-label="Publishing mode">
      <span className="liveswitch__head">{live ? LIVE_HEAD.live : LIVE_HEAD.local}</span>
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
