/**
 * AirStepper.tsx - how far the ghost block is along your look, under
 * PLACE (lib/terrain/airPlace.ts, store/useAirPlace.ts): a compact − and +
 * round the distance in blocks, for touch, where there is no wheel. It shows
 * only while the ghost does, or would (your look meets no block in reach, a
 * block in hand); its slot is always kept, so nothing round it moves
 * (owner's taste: no layout jumps).
 *
 * The number in the middle turns air placing off and on (owner, 2026-11-27:
 * "Tapping the middle of the place distance button should toggle it off so
 * you can't see the place cube. Tap again to toggle it on."; store/airSwitch.ts,
 * kept per identity). Off, the middle shows an eye struck through over the
 * number struck through, the frame dims, and − and + are dimmed (the wheel
 * leaves the distance alone too): a press anywhere on it, − and + included,
 * turns it back on. The middle is a button like any other: a click with the
 * mouse, a tap, or Enter and Space on a keyboard (no letter key: H is HOP's).
 *
 * All of the box is the button (owner, 2026-12-23: "make sure that the hit
 * area of the air place button is filling the whole button"): the frame's cut
 * corners, which its clip takes from the buttons in it, are the slot's, as −
 * or + beside them; − and + are never `disabled` while it shows, which would
 * swallow a touch; and JUMP and DOWN's box lets go of its empty foot, which
 * lay over it (styles.css .walkside).
 *
 * On a desktop the wheel sets the distance while the ghost shows
 * (TerrainView.tsx terrainWheel); the wheel's hint sits under it, never in
 * the number's cell, where a mouse read as a zero (review of #949), so the
 * distance is always in sight while it matters.
 *
 * With a Well in hand it does not show (coordinator for the owner, 2026-12-31: one placement per item): a Well places
 * one gravity well where the cross aims (lib/gravityWell/wellItem.ts), never a count of blocks. Its slot stays.
 */

import { EyeOff, Minus, Mouse, Plus } from 'lucide-react'
import { useAirPlace } from '../store/useAirPlace'
import { airPlacing, toggleAirPlacing, useAirPlacing } from '../store/airSwitch'
import { AIR_MAX, AIR_MIN } from '../lib/terrain/airPlace'
import { noCallout } from '../hooks/useRepeatable'
import { useTerrain } from '../store/useTerrain'
import { isWellItem, wellItemsOpen } from '../lib/gravityWell/wellItem'

export function AirStepper({ resting = false }: { resting?: boolean } = {}): JSX.Element {
  const ghost = useAirPlace((s) => s.ghost)
  const distance = useAirPlace((s) => s.distance)
  const on = useAirPlacing()
  const wellInHand = useTerrain((s) => isWellItem(s.inventory.hotbar[s.inventory.slot]) && wellItemsOpen())
  // At rest mid-ride (hud/RideDock.tsx): shown as it stood, every part of it off. Never with a Well in hand.
  const shown = !wellInHand && (resting || ghost !== 'off')
  const live = shown && on && !resting
  // A press on the stepper is the stepper's alone: nothing under it (the scene, the pad) hears it.
  const press = (act: () => void) => (e: React.PointerEvent<HTMLButtonElement>): void => {
    e.preventDefault(); e.stopPropagation()
    act()
  }
  // − and +: the distance while the ghost shows; switched off, they switch it on, as all of the stepper does.
  const step = (by: number): void => {
    if (!airPlacing()) toggleAirPlacing()
    else if (useAirPlace.getState().ghost !== 'off') useAirPlace.getState().nudge(by)
  }
  const nudge = (by: number) => press(() => step(by))
  // What the buttons do not cover: the frame's cut corners, the top left one by − and the bottom right one by +.
  const corner = (e: React.PointerEvent<HTMLSpanElement>): void => {
    e.preventDefault(); e.stopPropagation()
    const b = e.currentTarget.getBoundingClientRect()
    step(e.clientX < b.left + b.width / 2 ? -1 : 1)
  }
  const nearest = !live || distance <= AIR_MIN, farthest = !live || distance >= AIR_MAX
  return (
    <span className={`terrain-tools__slot terrain-tools__slot--air${shown ? '' : ' is-off'}`} aria-hidden={!shown || undefined} onPointerDown={shown ? corner : undefined}>
      <span
        className={`terrain-air${ghost === 'bad' && on ? ' is-bad' : ''}${on ? '' : ' is-paused'}`}
        role="group"
        aria-label={on ? `Ghost block distance: ${distance} blocks` : 'Air Placement: off'}
        title={on ? `Air Placement: ${distance} blocks away. Tap the number to turn it off` : 'Air Placement: off. Tap it to turn it on'}
      >
        <button className={`terrain-air__btn${nearest ? ' is-dim' : ''}`} {...noCallout} disabled={!shown} aria-disabled={nearest} tabIndex={live ? 0 : -1} onPointerDown={nudge(-1)} aria-label="Nearer"><Minus size={13} strokeWidth={2.5} aria-hidden /></button>
        <button
          className="terrain-air__value"
          {...noCallout}
          disabled={!shown || resting}
          tabIndex={shown ? 0 : -1}
          onPointerDown={press(() => { toggleAirPlacing() })}
          // Enter and Space: a click the keyboard made (no pointer, detail 0). A pointer's own click after its press is
          // ignored, so a tap never turns it twice.
          onClick={(e) => { e.stopPropagation(); if (e.detail === 0) toggleAirPlacing() }}
          aria-pressed={on}
          aria-label={on ? `Air Placement on, ${distance} blocks: turn it off` : 'Air Placement off: turn it on'}
        >
          {on ? distance : <><EyeOff size={11} strokeWidth={2.25} aria-hidden data-icon="eye-off" /><s className="terrain-air__struck">{distance}</s></>}
        </button>
        <button className={`terrain-air__btn${farthest ? ' is-dim' : ''}`} {...noCallout} disabled={!shown} aria-disabled={farthest} tabIndex={live ? 0 : -1} onPointerDown={nudge(1)} aria-label="Farther"><Plus size={13} strokeWidth={2.5} aria-hidden /></button>
      </span>
      {/* The wheel's hint, where there is a wheel (styles.css), outside the frame with a clear gap; none while off. */}
      <span className="terrain-air__hint" aria-hidden>{on && <><Mouse size={11} strokeWidth={2} />WHEEL</>}</span>
    </span>
  )
}
