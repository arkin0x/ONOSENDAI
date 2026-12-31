/**
 * RightShipButton.tsx - RIGHT SHIP (owner, 2026-12-31: "add a button that appears in the top right underneath the 3D
 * compass that rights your ship to a Y up orientation. I'm not sure if there's a nautical term for that, but let's use
 * that on the button if it exists"): righting is the sailor's word.
 *
 * Under the compass, in RECENTER's box (hud/RecentreButton.tsx: the compass's width, the plane chip's height, the HUD
 * plate's chamfered line and ground), the ship's wheel over the word and, with a mouse, its key (H) under it. Always
 * there while you fly a ship, shown only while its top is more than 15 degrees off upright (store/rightShip.ts): it
 * fades in and out in place, so nothing moves when it comes and goes. A press turns the ship upright over 0.8 s, the
 * heading kept; held in an orbit, belly to the core, nose along the lane.
 */

import { ShipWheel } from 'lucide-react'
import { upOf } from '../lib/walkDown'
import { rightShip, RIGHT_SHIP_KEY, useRightShip } from '../store/rightShip'
import { useShip } from '../store/useShip'
import { walkDown } from '../store/useWalk'

function press(): void { rightShip(upOf(walkDown())) }

export function RightShipButton({ hidden = false }: { hidden?: boolean }): JSX.Element | null {
  const flying = useShip((s) => !!s.seated && !s.seated.ground)
  const shows = useRightShip((s) => s.shows) && !hidden
  if (!flying) return null
  return (
    <button
      type="button"
      className={shows ? 'rightship chamfered is-on' : 'rightship chamfered'}
      title={`Right ship: upright again, the heading kept (${RIGHT_SHIP_KEY})`}
      aria-label="Right ship: upright again, the heading kept"
      aria-keyshortcuts={RIGHT_SHIP_KEY}
      aria-hidden={!shows}
      tabIndex={shows ? 0 : -1}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (shows) press() }}
      // Enter or Space on the focused button (a press already went on pointerdown).
      onClick={(e) => { if (e.detail === 0 && shows) press() }}
    >
      <ShipWheel className="rightship__icon" size={14} strokeWidth={2} aria-hidden="true" />
      <span className="rightship__word" aria-hidden>RIGHT SHIP</span>
      <span className="rightship__key" aria-hidden>{RIGHT_SHIP_KEY}</span>
    </button>
  )
}
