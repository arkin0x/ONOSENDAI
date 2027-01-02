/**
 * RightShipButton.tsx - RIGHT SHIP (owner, 2026-12-31: "add a button that appears in the top right underneath the 3D
 * compass that rights your ship to a Y up orientation. I'm not sure if there's a nautical term for that, but let's use
 * that on the button if it exists"): righting is the sailor's word.
 *
 * Under the compass, its right edge on the compass's, one small row (owner, 2026-12-31: "too large ... icon left of the
 * text, all inline"): the ship's wheel, RIGHT SHIP and, with a mouse, its key (CTRL), on the HUD plate's chamfered line
 * and ground. RIGHT SHIP shows while its top is more than 15 degrees off upright (store/rightShip.ts). A press, or Ctrl
 * tapped alone, turns the ship upright over 0.8 s, the heading kept; held in an orbit, belly to the core, nose along
 * the lane. The button fades out in place only under a card, a menu or a crowded HUD, so nothing moves.
 *
 * LOCK UPRIGHT (owner, 2027-01-01: "Instead of the Right Ship going away when pressed, it should become a 'Lock Upright'
 * button ... Lock Upright should have lucide lock-open icon, and when activated the border, icon, and text should become
 * gold and the icon should change to lucide lock"; "pressing RIGHT SHIP rights your ship as it does today. the button
 * turns to unlocked LOCK UPRIGHT white, and pressing again locks and turns to gold"): the same slot the whole flight.
 * RIGHT SHIP while tipped and unlocked, exactly as before; LOCK UPRIGHT otherwise, white with LockOpen; once locked,
 * LOCKED in gold with Lock (owner, 2027-01-01: "when it's locked and golden, change the text to 'LOCKED'";
 * store/lockUpright.ts). Every word sits in one cell, so the button is as wide in every state.
 *
 * Only at the controls (owner, 2027-01-02: "in cursor mode we probably dont need the lock upright button to show at
 * all"): in GO and in VIEW behind the ship. Once the camera lets go of you (a free VIEW: the cursor's mode, the ship
 * parked, store/useShip.ts), or you look back along your chain, it fades out in place, and Ctrl tapped does nothing.
 * It wears the face of every chip under the compass (hud/CompassChip.tsx), RECENTER's too, so the two are one set.
 */

import { useEffect } from 'react'
import { Lock, LockOpen, ShipWheel } from 'lucide-react'
import { upOf } from '../lib/walkDown'
import { CompassChipFace } from './CompassChip'
import { ctrlTap, rightShipPress, RIGHT_SHIP_KEY, useRightShip } from '../store/rightShip'
import { useLockUpright } from '../store/lockUpright'
import { useShip } from '../store/useShip'
import { walkDown } from '../store/useWalk'
import { useCyberspace } from '../store/useCyberspace'

function press(): void { rightShipPress(upOf(walkDown())) }

/**
 * Whether you are at the controls: walking at your own head, first person or VIEW behind you (store/followView.ts).
 * Anything else is the cursor's: a free VIEW, BUILD, SCAN, a look along your chain. useShip's canSit, less TERRAIN,
 * which a seat never stands without.
 */
export function atControls(s: { walking: boolean; atHead: () => boolean }): boolean {
  return s.walking && s.atHead()
}

export function RightShipButton({ hidden = false }: { hidden?: boolean }): JSX.Element | null {
  const flying = useShip((s) => !!s.seated && !s.seated.ground)
  const right = useRightShip((s) => s.shows)
  const locked = useLockUpright((s) => s.on)
  const controls = useCyberspace(atControls)
  const shows = !hidden && controls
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
  const label = right
    ? 'Right ship: upright again, the heading kept'
    : locked ? 'Lock upright: on, the ship held upright' : 'Lock upright: off, the ship turns freely'
  const Icon = right ? ShipWheel : locked ? Lock : LockOpen
  const word = right ? 'RIGHT SHIP' : locked ? 'LOCKED' : 'LOCK UPRIGHT'
  const cls = ['rightship', 'compasschip', 'chamfered', shows ? 'is-on' : '', right ? 'is-right' : 'is-lock', !right && locked ? 'is-locked' : ''].filter(Boolean).join(' ')
  return (
    <button
      type="button"
      className={cls}
      title={`${label} (${RIGHT_SHIP_KEY})`}
      aria-label={label}
      aria-pressed={right ? undefined : locked}
      aria-keyshortcuts="Control"
      aria-hidden={!shows}
      tabIndex={shows ? 0 : -1}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (shows) press() }}
      // Enter or Space on the focused button (a press already went on pointerdown).
      onClick={(e) => { if (e.detail === 0 && shows) press() }}
    >
      <CompassChipFace icon={Icon} word={word} keyName={RIGHT_SHIP_KEY} />
    </button>
  )
}
