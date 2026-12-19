/**
 * RouteOverlay.tsx - the route the cursor lines up, live, above the controls.
 *
 * The Movement proof panel lists the steps of the way to the cursor; on a
 * phone that panel is behind the menu, and on any screen the cursor moves
 * while it is read. This is the same list (routePreview.ts), compact, pinned
 * above the pad, changing as the cursor does: what the COMMIT button will do
 * first, and everything after it.
 *
 * It sits in the lower left, over the menu button, and fills the width up to
 * the controls without ever reaching them (styles.css, "Route overlay"). It
 * grows upward with the number of steps until it is 35% of the screen tall,
 * and past that the list scrolls with no visible bar. Taps pass through it to
 * the scene while everything fits; only once the list overflows does it take
 * the pointer, so a finger, a wheel or the arrow keys can scroll it. Never in
 * WALK, where there is no route to line up: every press is already a move.
 *
 * In VIEW (owner, 2026-12-07, items 11 and 18) it is ROUTE's (store/routePlan.ts): on, it stands over VIEW's top bar,
 * right of where NUDGE's arrows open, so the two never cover each other and nothing moves when either comes or goes
 * (styles.css "Route overlay in VIEW"). It lists the route HOP HERE would take from your avatar to the cursor, and
 * steps aside while HOP HERE is held (its own panel says what the hop costs), while SCAN is on and while a move or a
 * HOSAKA job runs. Where riding hyperspace is the quicker way there, a RIDE line names the stop nearest the cursor, and
 * a press on it makes that stop the HYPERSPACE destination, as GOAL's press did, for exactly the spot the line names
 * (store/useGoal.ts planTo; reviews of #1212: GOAL's ride is ROUTE's now). While the cursor moves on, the plan is the
 * last still spot's: dim, its RIDE not pressable. A route nobody can walk says why in one line.
 */

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useCyberspace, shownProof, shownPlan } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { useScan } from '../store/useScan'
import { useHopHold } from '../store/hopHold'
import { useRoutePlan } from '../store/routePlan'
import { useViewDock } from '../hooks/useViewTouch'
import { previewWindow, routeLabel, useRoutePreview, useSettled, VIEW_SETTLE_MS } from './routePreview'
import { useDemo } from '../store/useDemo'
import { useGoal } from '../store/useGoal'
import { getStopIndex, useHyperspace } from '../store/useHyperspace'
import { planGoal, type GoalPlan } from '../lib/goalRoute'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { starSpot } from '../lib/starred'

type RidePlan = Extract<GoalPlan, { kind: 'ride' }>
/** A ride, and the spot it was planned for: a press sets exactly that (review 2 of #1212). */
export interface RideLine { plan: RidePlan; target: Position; plane: Plane; label: string; moving: boolean }

/**
 * GOAL's ride to the spot on screen (lib/goalRoute.ts planGoal, as store/useGoal.ts plans it), when riding the line is
 * quicker than walking; null otherwise, before the line has synced, while `on` is false and in the /demo tour (where
 * planning a route froze the tab, as GOAL was hidden there). Planned once the spot has been still for VIEW_SETTLE_MS.
 */
export function useRide(on: boolean): RideLine | null {
  const spotKey = useCyberspace((s) => { const sp = on ? starSpot(s) : null; return sp ? `${sp.plane}|${sp.position.x},${sp.position.y},${sp.position.z}|${sp.label}` : '' })
  const key = useSettled(spotKey, VIEW_SETTLE_MS, on ? 'on' : 'off')
  const moving = spotKey !== key
  const position = useCyberspace((s) => s.position)
  const headPlane = useCyberspace((s) => s.headPlane)
  const ready = useHyperspace((h) => h.sync.status === 'ready')
  const tip = useHyperspace((h) => h.tipHeight)
  const touring = useDemo((d) => d.active)
  const line = useMemo((): Omit<RideLine, 'moving'> | null => {
    if (!on || touring || !key || !ready || tip === null) return null
    const [p, xyz, ...words] = key.split('|')
    const [x, y, z] = xyz.split(',').map((v) => BigInt(v))
    const target = { x, y, z }
    const plane = Number(p) as Plane
    const plan = planGoal({ here: position, herePlane: headPlane, target, targetPlane: plane, index: getStopIndex(), tip, ready })
    return plan.kind === 'ride' ? { plan, target, plane, label: words.join('|') } : null
  }, [on, touring, key, ready, tip, position, headPlane])
  return useMemo(() => (line === null || !spotKey ? null : { ...line, moving }), [line, spotKey, moving])
}

// Enough rows to reach the 35% cap on any screen, so the height follows the
// route and the rest scrolls; a walk longer than this still folds its middle
// into a gap row, which keeps a 2,000 step walk from rebuilding 2,000 rows on
// every cursor press.
const HEAD = 40
const TAIL = 10

/** RIDE pressed: GOAL's press for the spot the line names, never wherever the cursor has gone since. */
export function pressRide(ride: RideLine): void {
  if (ride.moving) return
  useGoal.getState().planTo(ride.target, ride.plane, ride.label)
}

export function RouteOverlay(): JSX.Element | null {
  const atHead = useCyberspace((s) => s.atHead())
  const plan = useCyberspace(shownPlan)
  const computing = useCyberspace((s) => shownProof(s).status === 'computing')
  // Not in WALK. There the cursor is the walk's predicted head, out ahead of
  // the chain, so between two steps' proofs (no plan, nothing computing) it
  // read as a route lined up and the list flashed up, vanished as the next
  // proof started, and came back after it (arkinox, 2026-10-13). A walk's
  // feedback is the LOSING SYNC warning and a stop's reason, nothing else.
  // So in WALK nothing is planned for it either (routePreview.ts): planning a
  // route nobody sees was most of a walking frame in the Cyber City.
  const walking = useCyberspace((s) => s.walking)
  const preview = useRoutePreview(!walking)
  // VIEW's ROUTE, on: over VIEW's row (useViewDock), not while SCAN, BUILD or HOP HERE's hold has the screen, nor while
  // a HOSAKA job runs (its own pulse stands over the bar).
  const routeOn = useRoutePlan((r) => r.on)
  const viewDock = useViewDock()
  const building = useBuilder((b) => b.active)
  const scanning = useScan((sc) => sc.active)
  const holding = useHopHold((h) => h.phase !== null)
  const cloudIdle = useCyberspace((s) => s.cloud.status === 'idle')
  const inView = routeOn && viewDock && !building && !scanning && !holding && cloudIdle
  const shown = (atHead || inView) && !walking && plan === null && !computing && preview !== null
  const ride = useRide(inView && !atHead && !walking && plan === null && !computing)
  const rideSet = useGoal((g) => ride !== null && g.goal?.rideSet === ride.plan.exit.height)
  // Whether the list is taller than the cap allows, measured after layout so
  // the class is right before paint. Re-measured whenever the route changes
  // (a new preview) and whenever the list box itself resizes (the viewport).
  const listRef = useRef<HTMLUListElement>(null)
  const [scrollable, setScrollable] = useState(false)
  useLayoutEffect(() => {
    const el = listRef.current
    if (!shown || !el) { setScrollable(false); return }
    const measure = () => setScrollable(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [shown, preview])
  if (!shown || preview === null) return null

  const { hop, route, steps, needsCloud } = preview
  const summary = route === null
    ? 'ONE HOP'
    : route.infeasibleAt !== null ? 'OUT OF REACH' : routeLabel(route).toUpperCase()
  const rows = route === null
    ? [{ index: 0, kind: 'HOP', height: `2^${hop.maxHeight}`, state: 'next', label: 'this machine' }]
    : steps ? previewWindow(steps, HEAD, TAIL) : []

  return (
    // Moving (VIEW's cursor not yet still): the last still spot's route, dim, and its RIDE not to be pressed.
    <div className={`routeov ${needsCloud ? 'routeov--cloud' : ''} ${route?.infeasibleAt !== null && route !== null ? 'routeov--blocked' : ''}${scrollable ? ' routeov--scroll' : ''}${atHead ? '' : ' routeov--view chamfered'}${preview.moving ? ' routeov--moving' : ''}`} role="status" aria-live="off" aria-busy={preview.moving || undefined}>
      <div className="routeov__head">
        <span className="routeov__title">ROUTE</span>
        <span className="routeov__sum">{summary}{needsCloud ? ' · HOSAKA' : ''}</span>
      </div>
      {ride && (
        // GOAL's press for the spot this line was planned for (store/useGoal.ts planTo): its nearest stop becomes the
        // HYPERSPACE destination, with the panel's own confirmation, or its refusal while another destination is set.
        // Not while the cursor moves on: the line is then an earlier spot's (review 2 of #1212).
        <button
          type="button"
          className={`routeov__ride chamfered${rideSet ? ' is-set' : ''}`}
          aria-pressed={rideSet}
          disabled={ride.moving || preview.moving}
          title={`Board at block ${ride.plan.station.height}, ride ${ride.plan.blocks.toLocaleString('en-US')} blocks to block ${ride.plan.exit.height}, then walk h${ride.plan.exit.distance}`}
          aria-label={rideSet ? `The HYPERSPACE destination is block ${ride.plan.exit.height}` : `Set the HYPERSPACE destination to block ${ride.plan.exit.height}, the stop nearest the cursor`}
          onClick={(e) => { e.currentTarget.blur(); pressRide(ride) }}
        >
          <span className="routeov__ride-kind">RIDE</span>
          <span className="routeov__ride-stop">{`BLOCK ${ride.plan.exit.height}`}</span>
          <span className="routeov__ride-state">{rideSet ? 'DESTINATION SET' : `${ride.plan.exit.kind === 'port' ? 'PORT' : 'LANDFALL'} · h${ride.plan.exit.distance} LEFT`}</span>
        </button>
      )}
      {rows.length === 0 && route !== null && (
        // Nothing to list: say why, in one plain line (review of #1212: OUT OF REACH stood over an empty box).
        <p className="routeov__why">{route.infeasibleAt !== null ? 'Farther than this machine or HOSAKA can prove from here.' : 'More steps than the list can hold.'}</p>
      )}
      {rows.length > 0 && (
        <ul
          ref={listRef}
          className="route route--preview route--overlay"
          // Focusable only while there is something to scroll, so the arrow
          // keys and Page Up/Down reach it after a click or tap on it.
          tabIndex={scrollable ? 0 : undefined}
          aria-label={scrollable ? 'Route steps, scrollable' : undefined}
        >
          {rows.map((r, i) => typeof r === 'number' ? (
            <li key={`gap-${i}`} className="route__step route__step--gap">
              <span className="route__index">…</span>
              <span className="route__kind">{`${r} more`}</span>
            </li>
          ) : (
            <li key={r.index} className={`route__step route__step--${r.state}`}>
              <span className="route__index">{r.index + 1}</span>
              <span className="route__kind">{r.kind}</span>
              <span className="route__height">{r.height}</span>
              <span className="route__state">{r.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
