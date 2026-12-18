/**
 * ChipRide.tsx - BOARD and the two ride buttons on the HYPERSPACE chip
 * (arkinox, 2026-11-30: "copy the BOARD and the 2 ride buttons into the
 * hyperspace chip so you don't need to open the menu to initiate a
 * hyperspace ride").
 *
 * The chip opens the Hyperspace overlay, where SET DESTINATION already
 * picks the block; these sit at its foot, so picking, boarding and riding
 * are one place. They are the panel's own buttons (BoardButton,
 * RideHereButton, RideHosakaButton, RideButton) lit by the panel's own
 * hook (useRideControls), with its reason lines: the same presses, the
 * same gates, prices and HOSAKA invoice, and the same words when a press
 * is refused. The menu keeps its buttons.
 *
 * Fixed places, so nothing moves under a finger: BOARD holds the left column
 * in every state (BOARDED once you are on the line), and the rest of the
 * row is RIDE, or RIDE HERE and RIDE VIA HOSAKA once HOSAKA is asked. The
 * pay terms keep their line while HOSAKA is asked and show with the price.
 *
 * Opening the overlay is a tap on the chip, so for OPEN_GUARD_MS a press on
 * these is ignored: a quick second tap meant for the chip never boards or
 * starts a ride (or a payment) by accident.
 */

import { useRef } from 'react'
import type { MouseEvent } from 'react'
import { useHyperspace } from '../store/useHyperspace'
import { customModesApply } from '../store/modeOrder'
import { PayTerms } from './ui/PayTerms'
import { say } from '../newcomer/names'
import { BoardButton, boardFromAnywhere, RideButton, RideHereButton, RideHosakaButton, RideReasons, useRideControls } from './HyperspacePanel'

/** How long after the controls appear a press on them is ignored, in milliseconds. */
export const OPEN_GUARD_MS = 500

/** Whether a press at `now` comes too soon after the controls appeared at `openedAt`. Pure. */
export function tooSoonAfterOpen(openedAt: number, now: number, guardMs = OPEN_GUARD_MS): boolean {
  return now - openedAt < guardMs
}

/**
 * BOARD from the chip: the panel's boardFromAnywhere. Boarding brings the
 * camera home to your avatar, which ends a hyperspace view and with it the
 * overlay; here the overlay is put back where it was (no fly, the mark
 * stays parked), so RIDE is right there for the next tap.
 */
export async function boardKeepingOverlay(): Promise<void> {
  const parked = useHyperspace.getState().scrubHeight
  const run = boardFromAnywhere()
  if (parked !== null && useHyperspace.getState().scrubHeight === null) useHyperspace.getState().setScrubHeight(parked)
  await run
}

export function ChipRide({ guardMs = OPEN_GUARD_MS, now = () => performance.now() }: { guardMs?: number; now?: () => number }): JSX.Element | null {
  const c = useRideControls()
  const openedAt = useRef<number | null>(null)
  if (openedAt.current === null) openedAt.current = now()
  // Spectating or in history the chain is not yours: nothing to board or ride from.
  if (!c.ownChain) return null

  // Before any button's own onClick: a press inside the guard stops here.
  const guard = (e: MouseEvent): void => {
    if (tooSoonAfterOpen(openedAt.current ?? 0, now(), guardMs)) {
      e.preventDefault()
      e.stopPropagation()
    }
  }
  // A ride under way is the HYPERSPACE bar's to follow and cancel; here both ways stay dark meanwhile.
  const busy = c.progress !== null || c.hosakaRiding
  // Past the tour the ride's plate follows it (hud/RideDock.tsx): nothing here to press until it lands.
  if (busy && customModesApply()) return null
  const priced = c.quote.status !== 'hidden'

  return (
    <div className="chipride" onClickCapture={guard}>
      <hr className="linescrub__hr" />
      <div className={`chipride__row ${priced ? 'is-priced' : ''}`}>
        {c.onLine
          ? <button className="hyper__btn hyper__btn--board" disabled>{say('BOARDED', c.plain)}</button>
          : <BoardButton c={c} onBoard={boardKeepingOverlay} />}
        {priced ? (
          <>
            <RideHereButton c={c} held={busy} />
            <RideHosakaButton c={c} held={busy} />
          </>
        ) : (
          <RideButton c={c} held={busy} />
        )}
      </div>
      {priced && (
        <div className={`chipride__terms ${c.offer === null ? 'is-waiting' : ''}`} aria-hidden={c.offer === null}>
          <PayTerms className="hyper__terms" />
        </div>
      )}
      <div className="chipride__why">
        <RideReasons c={c} compact />
      </div>
    </div>
  )
}
