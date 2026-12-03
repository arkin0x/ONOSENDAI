/**
 * LiveSwitch.tsx - LOCAL and LIVE, in the chain chip's open body (owner,
 * 2026-12-02: "LOCAL / LIVE moves into the chain chip"; the closed chip
 * shows the state as a dot, green LIVE or grey with a slash LOCAL, ruled
 * 2026-12-03). It was the pair of buttons under COMMIT on the pad
 * (hud/TouchControls.tsx), so a desktop had it only there; now every screen
 * reaches it from the chip.
 *
 * WHO SEES WHAT YOU DO, two 44px buttons (the current one lit) and one line
 * saying what that means. Going LIVE asks first, with arkinox's words exactly
 * as he wrote them (GO_LIVE_BODY), in the same ConfirmModal; going LOCAL
 * needs no question. The switch is not moved until the confirm, so a cancel,
 * a tap on the backdrop, or the chip closing under the card all leave the
 * identity on LOCAL. Moves kept on this device while LOCAL are counted in
 * the line under it, which the closed chip used to say.
 */

import { useState } from 'react'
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

/** The one line under the switch, for each state. */
export const LIVE_LINE = {
  live: 'LIVE: your moves and what you hide go to the relays.',
  local: 'LOCAL: your chain stays on this device. Nothing is published.',
} as const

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
      <span className="liveswitch__head">WHO SEES WHAT YOU DO</span>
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
      <span className="liveswitch__line">{live ? LIVE_LINE.live : LIVE_LINE.local}</span>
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
