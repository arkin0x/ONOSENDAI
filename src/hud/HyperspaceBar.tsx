/**
 * HyperspaceBar.tsx - what is true while you are on the line.
 *
 * Boarded is a real chain state with nothing visible in the scene: the enter
 * event is signed and the next ride departs from it, but the avatar has not
 * moved (§3.3). Without a bar saying so, BOARDED would be indistinguishable
 * from standing still, and the way out would vanish whenever the panels fold.
 * Modelled on SpectateBar; the two are mutually exclusive in practice, since
 * boarding requires being at your own head, but this one stacks below it so a
 * surprise overlap never hides either exit button.
 */

import { formatMs } from '../lib/space'
import { useCyberspace } from '../store/useCyberspace'
import { useHyperspace } from '../store/useHyperspace'
import { rideFraction } from '../lib/hyperspace/ridePool'
import { abortRide, useRideRun } from './HyperspacePanel'
import { useEscape } from '../hooks/useEscape'
import { returnToAvatar } from '../store/viewToggle'
import { useCustomModesApply } from '../store/modeOrder'
import { endRide, rideLineOf } from './rideLine'
import { paidRideKept, resumePaidRide } from '../store/paidRide'
import { useRideKept } from '../store/rideScreen'
import { rideCapabilityIssue } from '../lib/proofCapability'
import { useTwoPress } from './twoPress'

/**
 * RETURN from the ride's look: the look ends, and past the tour you land in MAIN, or in VIEW with HOP HERE ready when
 * the cursor was left off you (a goal's last mile lined up on landing: store/useGoal.ts; viewToggle returnToAvatar).
 */
function returnFromRide(): void {
  returnToAvatar()
}

/** A HOSAKA ride is being computed or paid for: the bar shows it, and owns the slot. */
function useHosakaRiding(): boolean {
  const cloudStatus = useCyberspace((s) => s.cloud.status)
  const hosakaRide = useCyberspace((s) => s.cloud.job?.action === 'ride')
  return hosakaRide && cloudStatus !== 'idle' && cloudStatus !== 'error'
}

/**
 * VIEWING the ride's look, with its RETURN (a block, EARTH or a station is a
 * VIEW now and has the focus bar): the always-visible
 * way home from a hyperspace view, since the panel column may be folded
 * away. Its own component so it stands with the other RETURN chips at the
 * top of the stack (arkinox, 2026-10-14), apart from the ride's status,
 * which stays in the middle with the other things that are simply true.
 * While a ride or a boarding is under way the ride's bar is what shows, as
 * it always was.
 */
export function HyperspaceViewBar(): JSX.Element | null {
  const transit = useCyberspace((s) => s.transit)
  const progress = useRideRun((s) => s.progress)
  const riding = useHosakaRiding()
  // A VIEW has the focus bar (FocusBar); this is for the ride's look.
  const owned = useHyperspace((s) => s.viewOwned)
  const aView = useCyberspace((s) => s.focus?.view === true)
  const viewOwned = owned && !aView
  const focusLabel = useCyberspace((s) => s.focus?.label ?? null)
  // Viewing a stop, EARTH or your station: Escape is RETURN, a chip on the
  // Escape stack (arkinox, 2026-10-01). Boarding and riding are chain states,
  // not views, and Escape never touched them; it still does not.
  useEscape('chip', viewOwned, returnFromRide)
  if (riding || transit !== null || progress !== null || !viewOwned) return null
  return (
    <div className="hyperbar" role="status">
      <span className="hyperbar__glyph" aria-hidden="true">◆</span>
      <span className="hyperbar__text">
        <span className="hyperbar__label">VIEWING</span>
        <span className="hyperbar__meta">{focusLabel ?? 'HYPERSPACE'}</span>
      </span>
      <button className="hyperbar__end" onClick={returnFromRide}>RETURN</button>
    </div>
  )
}

/**
 * A ride of yours past the tour: its name, how far it is, and its way out in two presses. One line and a slim bar, as
 * tall as the chips above it (owner's round, 2026-12-22); a screen reader hears the whole sentence. A paid ride that
 * stopped short of landing is RIDE PAID, with RESUME and a quiet FORFEIT in two presses, whatever the mode. The one sign of the
 * ride on the HUD, which is otherwise the mode's you rode from (hud/RideDock.tsx, store/rideScreen.ts).
 */
function RideBar(): JSX.Element | null {
  const transit = useCyberspace((s) => s.transit)
  const cloud = useCyberspace((s) => s.cloud)
  const progress = useRideRun((s) => s.progress)
  const path = useRideRun((s) => s.path)
  // Being planned or sent to HOSAKA, before there is a job.
  const hosaka = useRideRun((s) => s.hosaka)
  // A ride that failed leaves you boarded: its reason, in the words the panel uses.
  const runError = useRideRun((s) => s.error)
  const kept = useRideKept()
  const line = rideLineOf({ transit, cloud }, { progress, path, hosaka }, kept)
  const paid = line.end === 'FORFEIT'
  // One button, EXIT then CANCEL as a ride starts: an EXIT? armed before is forgotten, never a one-press CANCEL.
  const { armed, press } = useTwoPress(endRide, undefined, line.end)
  if (!line.moving && transit === null && !paid) return null
  const why = line.moving ? null : (paid ? rideCapabilityIssue() : null) ?? runError ?? cloud.rideError
  const pct = line.share === null ? null : Math.round(line.share * 100)
  return (
    <div className="ridebar-line">
      <div className={`hyperbar hyperbar--ride${paid ? ' hyperbar--paid' : ''}`}>
        <span className="hyperbar__glyph" aria-hidden="true">◆</span>
        <span className="sr-only" role="status">{line.said}</span>
        <span className="hyperbar__text">
          <span className="hyperbar__label" aria-hidden="true">{line.name}{pct !== null && <span className="hyperbar__pct">{pct}%</span>}</span>
          {line.moving && (
            <span className={`hyperbar__track${line.share === null ? ' is-unknown' : ''}`} aria-hidden="true">
              <span className="hyperbar__fill" style={line.share === null ? undefined : { transform: `scaleX(${line.share})` }} />
            </span>
          )}
          {!paid && why && <span className="hyperbar__meta is-why">{why}</span>}
        </span>
        {paid && <button className="hyperbar__end chamfered" onClick={resumePaidRide}>RESUME</button>}
        <button className={`hyperbar__end${paid ? ' is-quiet chamfered' : ''}${armed ? ' is-armed' : ''}`} title={line.moving && cloud.job?.action === 'ride' ? 'Unpaid, nothing is charged; paid, the job is kept for RESUME' : undefined} onClick={press}>{line.end}{armed ? '?' : ''}</button>
        {paid && why && <span className="hyperbar__meta is-why">{why}</span>}
      </div>
    </div>
  )
}

export function HyperspaceBar(): JSX.Element | null {
  const modes = useCustomModesApply()
  return modes ? null : <TourRideBar />
}

/**
 * A ride's bar past the tour, on a line of its own under the stack's arrow (App.tsx), as the OPEN chip: a ride starting,
 * waiting paid for or ending moves no chip, NEXT or arrow, and it stays in sight with the chips folded.
 */
export function RideBarLine(): JSX.Element | null {
  const modes = useCustomModesApply()
  return modes ? <RideBar /> : null
}

/** The bar on the teaching list, whose steps name its words and its one-press EXIT (tutorial/script.ts EARTH_BOARD). */
function TourRideBar(): JSX.Element | null {
  const transit = useCyberspace((s) => s.transit)
  const progress = useRideRun((s) => s.progress)
  // A ride HOSAKA is computing (arkinox, 2026-10-11): ten minutes with the
  // panels folded on a phone, so the bar says so and offers the way out.
  const cloudStatus = useCyberspace((s) => s.cloud.status)
  const cloudProgress = useCyberspace((s) => s.cloud.progress)
  const riding = useHosakaRiding()
  // Kept or let go meanwhile: `paid` below is read again.
  useCyberspace((s) => s.cloud.job)
  // One gesture whatever the stage: stop any pool, forget the boarding. The
  // wire needs nothing, the next ordinary hop cancels it there (§3.3).
  const exit = (): void => {
    abortRide()
    useCyberspace.getState().cancelTransit()
  }
  // With a paid ride kept, EXIT stands where its CANCEL was: a double tap on CANCEL must not leave the line as well, so
  // it asks a second time. Any other EXIT and CANCEL is one press, as ever.
  const paid = transit !== null && progress === null && !riding && paidRideKept()
  const twice = useTwoPress(exit, undefined, paid)
  if (riding) {
    const meta = cloudStatus === 'awaiting_payment' ? 'AWAITING PAYMENT'
      : cloudStatus === 'verifying' ? 'CHECKING THE PROOF HERE'
        : cloudStatus === 'computing' ? 'HOSAKA IS COMPUTING THE PROOF'
          : 'STARTING'
    const pct = cloudStatus === 'computing' && cloudProgress !== null ? ` ${Math.round(cloudProgress * 100)}%` : ''
    return (
      <div className="hyperbar" role="status">
        <span className="hyperbar__glyph" aria-hidden="true">◆</span>
        <span className="hyperbar__text">
          <span className="hyperbar__label">RIDING VIA HOSAKA{pct}</span>
          <span className="hyperbar__meta">{meta}</span>
        </span>
        <button className="hyperbar__end" title="Unpaid, nothing is charged; paid, the job is kept for RESUME" onClick={() => useCyberspace.getState().cancelCloud()}>CANCEL</button>
      </div>
    )
  }
  // Just looking is HyperspaceViewBar's, at the top of the stack.
  if (transit === null && progress === null) return null

  const label = progress !== null
    ? `RIDING ${Math.round(rideFraction(progress) * 100)}%`
    : 'HYPERSPACE · BOARDED'
  // Every block first, then the re-roll price (§5.5): attempts against the
  // expected count, which an unlucky search can pass.
  const eta = progress?.etaMs != null ? ` · ETA ${formatMs(progress.etaMs)}` : ''
  const meta = progress === null
    ? 'PICK A BLOCK AND RIDE · MOVING CANCELS'
    : progress.price === null
      ? `BLOCK ${progress.done}/${progress.total}${eta}`
      : `PRICE ${progress.price.attempts}/~${progress.price.expected}${eta}`

  return (
    <div className="hyperbar" role="status">
      <span className="hyperbar__glyph" aria-hidden="true">◆</span>
      <span className="hyperbar__text">
        <span className="hyperbar__label">{label}</span>
        <span className="hyperbar__meta">{meta}</span>
      </span>
      <button className="hyperbar__end" onClick={paid ? twice.press : exit}>{progress !== null ? 'CANCEL' : paid && twice.armed ? 'EXIT?' : 'EXIT'}</button>
    </div>
  )
}
