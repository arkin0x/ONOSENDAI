/**
 * RightShipButton.tsx - RIGHT SHIP (owner, 2026-12-31: "add a button that appears in the top right underneath the 3D
 * compass that rights your ship to a Y up orientation. I'm not sure if there's a nautical term for that, but let's use
 * that on the button if it exists"): righting is the sailor's word.
 *
 * Under the compass, its right edge on the compass's, one small row (owner, 2026-12-31: "too large ... icon left of the
 * text, all inline"): the ship's wheel, RIGHT SHIP and, with a mouse, its key (CTRL), on the HUD plate's chamfered line
 * and ground. Always there while you fly a ship, shown only while its top is more than 15 degrees off upright
 * (store/rightShip.ts): it fades in and out in place, so nothing moves when it comes and goes. A press, or Ctrl tapped
 * alone, turns the ship upright over 0.8 s, the heading kept; held in an orbit, belly to the core, nose along the lane.
 */

import { useEffect } from 'react'
import { ShipWheel } from 'lucide-react'
import { upOf } from '../lib/walkDown'
import { ctrlTap, rightShip, RIGHT_SHIP_KEY, useRightShip } from '../store/rightShip'
import { useShip } from '../store/useShip'
import { walkDown } from '../store/useWalk'

function press(): void { rightShip(upOf(walkDown())) }

export function RightShipButton({ hidden = false }: { hidden?: boolean }): JSX.Element | null {
  const flying = useShip((s) => !!s.seated && !s.seated.ground)
  const shows = useRightShip((s) => s.shows) && !hidden
  // Ctrl tapped alone, while it shows (store/rightShip.ts ctrlTap).
  useEffect(() => {
    if (!flying || !shows) return
    const tap = ctrlTap(press)
    const other = (): void => tap.other()
    window.addEventListener('keydown', tap.down, true)
    window.addEventListener('keyup', tap.up, true)
    window.addEventListener('pointerdown', other, true)
    window.addEventListener('wheel', other, true)
    window.addEventListener('blur', other)
    return () => {
      window.removeEventListener('keydown', tap.down, true)
      window.removeEventListener('keyup', tap.up, true)
      window.removeEventListener('pointerdown', other, true)
      window.removeEventListener('wheel', other, true)
      window.removeEventListener('blur', other)
    }
  }, [flying, shows])
  if (!flying) return null
  return (
    <button
      type="button"
      className={shows ? 'rightship chamfered is-on' : 'rightship chamfered'}
      title={`Right ship: upright again, the heading kept (${RIGHT_SHIP_KEY})`}
      aria-label="Right ship: upright again, the heading kept"
      aria-keyshortcuts="Control"
      aria-hidden={!shows}
      tabIndex={shows ? 0 : -1}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (shows) press() }}
      // Enter or Space on the focused button (a press already went on pointerdown).
      onClick={(e) => { if (e.detail === 0 && shows) press() }}
    >
      <ShipWheel className="rightship__icon" size={12} strokeWidth={2} aria-hidden="true" />
      <span className="rightship__word" aria-hidden>RIGHT SHIP</span>
      <kbd className="rightship__key" aria-hidden>{RIGHT_SHIP_KEY}</kbd>
    </button>
  )
}
