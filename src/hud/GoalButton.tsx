/**
 * GoalButton.tsx - GOAL, beside the star (arkinox, 2026-10-14): whenever the
 * spot at the center of the screen is not your avatar, one press plans the
 * trip there, the nearest port or landfall to leave the line at included,
 * and sets its destination at once, with no chip to confirm it (owner,
 * 2026-12-01; store/useGoal.ts, lib/goalRoute.ts). The two stand as one centered group
 * where the folded CHAT chip sits. Lit while the spot on screen is the goal.
 * Hidden while the /demo tour runs (arkinox, 2026-10-15: planning a route
 * there froze the tab).
 *
 * Only in VIEW, and only while the cursor is off your avatar (owner,
 * 2026-12-03: "The plot course button (GOAL) shows only in VIEW, and only when
 * the cursor is not on your avatar"): plotting a course is a thing you aim
 * with VIEW's cursor, and outside VIEW the button was one more thing on a
 * crowded screen.
 */

import type { ComponentType } from 'react'
import { Goal } from 'lucide-react'
import { starSpot, type StarSource } from '../lib/starred'
import { samePosition, useCyberspace } from '../store/useCyberspace'
import { useGoal, type Goal as GoalT } from '../store/useGoal'
import { useRideNow } from '../store/rideScreen'
import { useDemo } from '../store/useDemo'
import { StarChip } from './StarChip'

/** What GOAL shows for the state on screen: nothing outside VIEW or at your avatar, else the spot and whether it is already the goal. */
export function goalButtonState(s: StarSource & { viewing: () => boolean }, goal: GoalT | null): { label: string; set: boolean } | null {
  if (!s.viewing()) return null
  const spot = starSpot(s)
  if (!spot) return null
  return { label: spot.label, set: goal !== null && goal.plane === spot.plane && samePosition(goal.target, spot.position) }
}

/** The star and GOAL, one centered group where the folded CHAT chip sits; `guardRef` for a marker on the screen's edge to keep clear of it (hooks/useCover useGuard). */
/**
 * `partGuards` registers the star and GOAL themselves instead of the group:
 * in VIEW with a finger the group draws no box of its own (styles.css
 * display: contents), so a guard on it would measure nothing.
 */
export function StarGoalGroup({ Star = StarChip, GoalB = GoalButton, guardRef, partGuards }: { Star?: ComponentType<{ guardRef?: GuardRef }>; GoalB?: ComponentType<{ guardRef?: GuardRef }>; guardRef?: GuardRef; partGuards?: { star: GuardRef; goal: GuardRef } }): JSX.Element {
  return <div ref={partGuards ? undefined : guardRef} className="chatdock__chip goalgroup"><Star guardRef={partGuards?.star} /><GoalB guardRef={partGuards?.goal} /></div>
}

type GuardRef = (el: HTMLElement | null) => void

export function GoalButton({ guardRef }: { guardRef?: GuardRef } = {}): JSX.Element | null {
  const spotKey = useCyberspace((s) => { if (!s.viewing()) return ''; const sp = starSpot(s); return sp ? `${sp.plane}|${sp.input}` : '' })
  const goal = useGoal((s) => s.goal)
  const touring = useDemo((s) => s.active)
  // Mid-ride nothing aims you anywhere (store/rideScreen.ts): the goal waits for the landing.
  const riding = useRideNow()
  if (!spotKey || touring || riding) return null
  const state = goalButtonState(useCyberspace.getState(), goal)
  if (!state) return null
  const { set } = state
  const spot = state
  return (
    <button
      ref={guardRef}
      className={`chip chatdock__chip goalchip chamfered ${set ? 'is-set' : ''}`}
      onClick={() => useGoal.getState().plan()}
      aria-pressed={set}
      aria-label={set ? `Set the trip to ${spot.label} again` : `Set the destination to ${spot.label}`}
      title={set ? 'This is your goal. Tap to set the trip again' : 'Set the destination here: walking, or riding hyperspace to the stop nearest it'}
    >
      <Goal className="starchip__glyph" size={13} strokeWidth={2.25} aria-hidden />
    </button>
  )
}
