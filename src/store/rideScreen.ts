/**
 * rideScreen.ts - the ride screen past the tour (owner, 2026-12-18: the ride's interface "has the old controls panel.
 * I'd like this to be updated and relevant in the controls that it provides"; then "while you are on a ride, which may
 * take hours, it would be nice if you were still able to go VIEW other stuff, just not be able to move").
 *
 * While a ride of yours is under way (store/rideRun.ts rideUnderWay: boarded, proved here, or HOSAKA's), the screen is
 * MAIN's shell (hud/RideDock.tsx): the status row, the compass, the ride's plate in the hotbar's band with its progress
 * and CANCEL, and the bottom row with MENU, CHAT, the pinned blueprint, BAG and VIEW. The old pad and its CONTROLS chip
 * never show. Two states:
 *
 * - `home`: the ride itself (the avatar in the tunnel, or the ride's own look over the cube for a ride proved here).
 * - `view`: VIEW opened from it (the row's VIEW, or V): a free look anywhere, SCAN, saved places, placing from the
 *   hotbar and the bag (placing signs no chain event: lib/hidden.ts bag and hidden kinds never name the chain head).
 *   The ride's plate stays on screen. VIEW again, or RETURN, comes back to `home` (store/viewToggle.ts).
 *
 * Nothing moves the avatar until the ride lands: HOP HERE, ROUTE, GOAL, a portal's USE and BOARD or RIDE again are
 * hidden, and the store refuses a hop or a step as a backstop (useCyberspace commitToward). The tour keeps its own
 * ride layout: its RIDE step points at the menu's HYPERSPACE panel and waits on the old screen (tutorial/script.ts
 * EARTH_RIDE), so `rideScreenOn` is past the tour only.
 */

import { useSyncExternalStore } from 'react'
import { ownStand, samePosition, useCyberspace } from './useCyberspace'
import type { Position } from '../lib/space'
import { viewToAvatar } from './padMode'
import { useHyperspace, markViewedStop } from './useHyperspace'
import { rideUnderWay, useRideRun } from './rideRun'
import { customModesApply } from './modeOrder'
import { useBuilder } from './useBuilder'
import { useTutorial } from './useTutorial'
import { useDemo } from './useDemo'
import { useNewcomer } from '../newcomer/useNewcomer'

/** The ride's own look's label (hud/HyperspacePanel.tsx startRide): the whole cube, the path threading through it. */
export const RIDE_LOOK_LABEL = 'THE RIDE'
/** The ride's look's zoom: the whole cube. */
const RIDE_LOOK_SCALE = 81

/** A ride of yours under way, read now. */
export function rideNow(): boolean {
  return rideUnderWay(useCyberspace.getState())
}

/** Past the tour, your own chain, a ride under way: the ride screen applies (see the head). */
export function rideScreenOn(): boolean {
  const cs = useCyberspace.getState()
  return cs.spectate === null && rideNow() && customModesApply()
}

export type RideScreen = 'off' | 'home' | 'view'

/** Which ride screen is up: `view` while a VIEW (SCAN, a placing session) is open over the ride, else `home`. */
export function rideScreenNow(): RideScreen {
  if (!rideScreenOn()) return 'off'
  const cs = useCyberspace.getState()
  const b = useBuilder.getState()
  return cs.viewing() || (b.active && b.quiet) ? 'view' : 'home'
}

const STORES = [useCyberspace, useRideRun, useBuilder, useTutorial, useNewcomer, useDemo] as const

function subscribe(onChange: () => void): () => void {
  const offs = STORES.map((s) => (s as { subscribe: (l: () => void) => () => void }).subscribe(onChange))
  return () => { for (const off of offs) off() }
}

/**
 * Whether App draws the old pad (hud/TouchControls.tsx): open, not under the menu on a phone, not held for MAIN or VIEW
 * (store/mainOrView.ts oldPadHeld), and never on the ride screen, whose HUD is MAIN's and VIEW's (hud/RideDock.tsx; owner,
 * 2026-12-19: "old controls instead of new ones"). In VIEW over the ride the pad is VIEW's own. Pure.
 */
export function padShows(p: { open: boolean; menuCrowded: boolean; held: boolean; ride: RideScreen }): boolean {
  return p.open && !p.menuCrowded && !p.held && p.ride !== 'home'
}

/** rideScreenNow, for React. */
export function useRideScreen(): RideScreen {
  return useSyncExternalStore(subscribe, rideScreenNow, rideScreenNow)
}

/** Whether the ride's own look (a ride proved here) is the one on screen. */
export function rideLookUp(): boolean {
  return useHyperspace.getState().viewOwned && useCyberspace.getState().focus?.label === RIDE_LOOK_LABEL
}

/**
 * The ride's own look: a ride proved here is a spectacle, so the camera pulls back to the whole cube and the path can
 * be watched threading through it (scene/RidePath.tsx). The proof neither knows nor cares where the camera sits.
 */
export function rideLook(): void {
  if (!useHyperspace.getState().viewOwned) useHyperspace.setState({ viewOwned: true })
  markViewedStop(null)
  const { plane } = useCyberspace.getState()
  useCyberspace.getState().focusOn({ x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }, plane, RIDE_LOOK_LABEL, RIDE_LOOK_SCALE)
}

/** rideNow, for React: a ride of yours under way, tour or not. */
export function useRideNow(): boolean {
  return useSyncExternalStore(subscribe, rideNow, rideNow)
}

/**
 * Landed while in VIEW over the ride: the view and its cursor come to where you landed (padMode viewToAvatar, RECALL's
 * own move), so HOP HERE never stands ready to hop you back to where you boarded. A ride that ends where it began (a
 * CANCEL, an EXIT) leaves the view where it was. Not while placing, spectating or on the teaching list.
 */
let rideFrom: Position | null = null
function watchLanding(): void {
  const cs = useCyberspace.getState()
  const riding = rideNow()
  if (riding) { if (rideFrom === null) rideFrom = { ...ownStand(cs) }; return }
  if (rideFrom === null) return
  const from = rideFrom
  rideFrom = null
  if (samePosition(ownStand(cs), from) || !customModesApply() || cs.spectate !== null || !cs.viewing() || useBuilder.getState().active) return
  viewToAvatar()
}
useCyberspace.subscribe(watchLanding)
useRideRun.subscribe(watchLanding)
