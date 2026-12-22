/**
 * rideScreen.ts - the ride screen past the tour (owner, 2026-12-18: the ride's interface "has the old controls panel.
 * I'd like this to be updated and relevant in the controls that it provides"; then "while you are on a ride, which may
 * take hours, it would be nice if you were still able to go VIEW other stuff, just not be able to move"; and
 * 2026-12-19: "the hud looks the same as before - old controls instead of new ones, strange chat chip").
 *
 * While a ride of yours is under way (store/rideRun.ts rideUnderWay: boarded, proved here, or HOSAKA's), the bottom of
 * the screen is the HUD of the mode you rode from, every part in its place, and the ride itself is the bar at the top
 * left with its CANCEL (hud/HyperspaceBar.tsx). The old pad and its CONTROLS chip never show, nor after the ride while
 * GO is on its way back (`over`). Two states:
 *
 * - `home`: the ride itself (the avatar in the tunnel, or the ride's own look over the cube for a ride proved here),
 *   under GO's HUD, or VIEW-behind-you's, its move controls at rest (hud/RideDock.tsx).
 * - `view`: a free VIEW over the ride, with VIEW's own HUD: the one you rode from, or one opened from `home` (the mode
 *   button, or V). A free look anywhere, SCAN, saved places, placing from the hotbar and the bag (placing signs no chain
 *   event: lib/hidden.ts bag and hidden kinds never name the chain head). RECALL comes back to `home`
 *   (store/viewToggle.ts).
 *
 * Whichever way the ride ends (it lands, CANCEL, EXIT, a failure) the mode on screen goes on: GO, VIEW behind you, or
 * the free VIEW (`useRideFrom`; store/viewToggle.ts viewOrMain).
 *
 * A paid ride that stops short of landing (CANCEL, a declined signature, HOSAKA out of reach) is over for the screen and
 * kept for RESUME: you come off the line, the mode you rode from goes on, and the bar says RIDE PAID with RESUME and
 * FORFEIT (`useRideKept`). Its proof stays good for as long as you sign nothing else, and the first step asks
 * (store/paidRide.ts).
 *
 * Nothing moves the avatar until the ride lands: HOP HERE, ROUTE, GOAL, a portal's USE and BOARD or RIDE again are
 * hidden, and the store refuses a hop or a step as a backstop (useCyberspace commitToward). The tour keeps its own
 * ride layout: its RIDE step points at the menu's HYPERSPACE panel and waits on the old screen (tutorial/script.ts
 * EARTH_RIDE), so all of this is past the tour only (rideHudApplies), whatever pad the tour stands on.
 */

import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { ownStand, samePosition, useCyberspace } from './useCyberspace'
import type { Position } from '../lib/space'
import { currentPadMode, viewHome } from './padMode'
import { exitHyperspaceView, useHyperspace, markViewedStop } from './useHyperspace'
import { hosakaRideUnderWay, rideUnderWay, useRideRun } from './rideRun'
import { paidRideHere, paidRideKept } from './paidRide'
import { customModesApply, useCustomModesApply } from './modeOrder'
import { useBuilder } from './useBuilder'
import { useTerrain } from './useTerrain'
import { useScan } from './useScan'
import { useFollowView } from './followView'
import { useAirPlace } from './useAirPlace'
import { useTutorial } from './useTutorial'
import { useDemo } from './useDemo'
import { newcomerViewOf, useNewcomer } from '../newcomer/useNewcomer'
import { useTutorialSwitch } from '../tutorial/gate'

/** The ride's own look's label (hud/HyperspacePanel.tsx startRide): the whole cube, the path threading through it. */
export const RIDE_LOOK_LABEL = 'THE RIDE'
/** The ride's look's zoom: the whole cube. */
const RIDE_LOOK_SCALE = 81

/** A ride of yours under way, read now. */
export function rideNow(): boolean {
  return rideUnderWay(useCyberspace.getState())
}

/**
 * Whether a ride has the ride's own HUD and bar (hud/HyperspaceBar.tsx): never in the tutorial or the newcomer view,
 * asked by name, whose ride has the tour's bar. /demo is past the tour (store/modeOrder.ts customModesApply).
 */
export function rideHudApplies(): boolean {
  return customModesApply() && (useDemo.getState().active || !(useTutorial.getState().active || newcomerViewOf(useNewcomer.getState().record)))
}

/** rideHudApplies, for React. */
export function useRideHudApplies(): boolean {
  useCustomModesApply()
  useDemo((d) => d.active)
  useNewcomer((n) => n.record)
  useTutorial((t) => t.active)
  useTutorialSwitch((t) => t.value)
  return rideHudApplies()
}

/** Past the tour, your own chain, a ride under way: the ride screen applies (see the head). */
export function rideScreenOn(): boolean {
  const cs = useCyberspace.getState()
  return cs.spectate === null && rideNow() && rideHudApplies()
}

/** The mode you rode from: GO, VIEW behind you (store/followView.ts), or a free VIEW. */
export type RideFrom = 'go' | 'view' | 'free'

interface RideFromState {
  /** The mode on screen as the ride began, and through it the one whose HUD shows and which goes on once it is over. */
  from: RideFrom
  /** A ride (or a BOARD being answered) that GO or VIEW has not been seen after yet: true through the ride and until then. */
  over: boolean
  /** GO had a block's distance beside PLACE as the ride began (terrain/AirStepper.tsx), so it rests there too. */
  air: boolean
}

export const useRideFrom = create<RideFromState>(() => ({ from: 'go', over: false, air: false }))

/** A ride of yours, or the BOARD that begins one, going on now. */
function rideOrBoarding(): boolean {
  return rideNow() || useRideRun.getState().boarding
}

/**
 * The mode on screen, kept as it changes and held from the press of BOARD or RIDE on. Read a microtask after a change,
 * so what a flow passes through is never taken for a mode: a look at a block from GO goes by way of VIEW, and is a look,
 * not a mode you were in (owner, 2026-12-14: a RETURN "restores ... the mode the player was in").
 */
let looking = false
function watchFrom(): void {
  if (rideOrBoarding() && !useRideFrom.getState().over) useRideFrom.setState({ over: true, air: useAirPlace.getState().ghost !== 'off' })
  if (looking) return
  looking = true
  queueMicrotask(() => {
    looking = false
    if (rideOrBoarding()) return
    const mode = currentPadMode()
    const was = useRideFrom.getState()
    // HOP is only ever passed through past the tour: GO is about to open, and the ride's HUD stands until it has.
    if (mode === 'hop' && customModesApply()) return
    const from: RideFrom = mode === 'terrain' ? (useFollowView.getState().on ? 'view' : 'go')
      : mode === 'view' && !useHyperspace.getState().viewOwned ? 'free' : was.from
    if (from !== was.from || was.over) useRideFrom.setState({ from, over: false })
  })
}

export type RideScreen = 'off' | 'home' | 'view'

/**
 * Which ride screen is up: `view` while a VIEW (SCAN, a placing session) is open over the ride, else `home`. `home` too
 * while BOARD is being answered and after the ride until GO has opened, so the old pad is never seen between them. Not
 * while GO itself is still up: its own HUD is the one on screen.
 */
export function rideScreenNow(): RideScreen {
  const cs = useCyberspace.getState()
  if (cs.spectate !== null || !rideHudApplies()) return 'off'
  const mode = currentPadMode()
  if (mode === 'terrain') return 'off'
  if (!rideNow()) {
    const between = mode === 'hop' && cs.exploreIndex === null && (cs.focus === null || rideLookUp()) && (useRideRun.getState().boarding || useRideFrom.getState().over)
    return between ? 'home' : 'off'
  }
  const b = useBuilder.getState()
  return cs.viewing() || (b.active && b.quiet) ? 'view' : 'home'
}

const STORES = [useCyberspace, useRideRun, useRideFrom, useBuilder, useTerrain, useScan, useTutorial, useNewcomer, useDemo] as const

function subscribe(onChange: () => void): () => void {
  const offs = STORES.map((s) => (s as { subscribe: (l: () => void) => () => void }).subscribe(onChange))
  return () => { for (const off of offs) off() }
}

/**
 * Whether App draws the old pad (hud/TouchControls.tsx): open, not under the menu on a phone, not held for MAIN or VIEW
 * (store/mainOrView.ts oldPadHeld), and never on the ride screen, whose HUD is GO's (hud/RideDock.tsx; owner,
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
 * be watched threading through it (scene/RidePath.tsx). The proof neither knows nor cares where the camera sits. Ridden
 * from a free VIEW it is that VIEW, looking at the cube, so VIEW's HUD stays as it was.
 */
export function rideLook(): void {
  const { plane } = useCyberspace.getState()
  const free = rideHudApplies() && useCyberspace.getState().viewing() && (!useHyperspace.getState().viewOwned || useRideFrom.getState().from === 'free')
  useCyberspace.getState().focusOn({ x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }, plane, RIDE_LOOK_LABEL, RIDE_LOOK_SCALE, free, false, free ? { view: true } : {})
  // After the look: another VIEW taking a hyperspace view's place drops the ownership (useHyperspace).
  if (!useHyperspace.getState().viewOwned) useHyperspace.setState({ viewOwned: true })
  markViewedStop(null)
}

/** rideNow, for React: a ride of yours under way, tour or not. */
export function useRideNow(): boolean {
  return useSyncExternalStore(subscribe, rideNow, rideNow)
}

/**
 * Landed while in VIEW over the ride: VIEW goes on, and it and its cursor come to where you landed (padMode viewHome), so
 * HOP HERE never stands ready to hop you back to where you boarded. A ride that ends where it began (a CANCEL, an EXIT)
 * leaves the view where it was. A look at a block over a ride from GO is no mode of yours: it ends, and GO opens. Not
 * while placing, spectating or on the teaching list.
 */
let rideStart: Position | null = null
function watchLanding(): void {
  const cs = useCyberspace.getState()
  if (rideNow()) { if (rideStart === null) rideStart = { ...ownStand(cs) }; return }
  if (rideStart === null) return
  const start = rideStart
  rideStart = null
  if (samePosition(ownStand(cs), start) || !rideHudApplies() || cs.spectate !== null || !cs.viewing() || useBuilder.getState().active) return
  if (useHyperspace.getState().viewOwned && useRideFrom.getState().from !== 'free') exitHyperspaceView()
  else viewHome()
}
useCyberspace.subscribe(watchLanding)
useRideRun.subscribe(watchLanding)
for (const s of [useCyberspace, useRideRun, useTerrain, useFollowView, useHyperspace, useScan, useBuilder] as const) (s as { subscribe: (l: () => void) => () => void }).subscribe(watchFrom)

/** Whether a paid ride is kept for where you stand, with nothing of it under way: past the tour, on your own chain. */
export function rideKept(): boolean {
  const run = useRideRun.getState()
  return !run.hosaka && run.progress === null && !hosakaRideUnderWay(useCyberspace.getState()) && rideHudApplies() && paidRideHere() !== null
}

/** rideKept, for React. Another tab buys, lands or gives up rides too, so its records count. */
export function useRideKept(): boolean {
  return useSyncExternalStore(subscribeKept, rideKept, rideKept)
}
function subscribeKept(onChange: () => void): () => void {
  const off = subscribe(onChange)
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return off
  window.addEventListener('storage', onChange)
  return () => { off(); window.removeEventListener('storage', onChange) }
}

/** Kept, or its order not answered yet: off the line, so GO goes on. The next step on the chain ends a boarding anyway (§3.3). */
function watchKept(): void {
  const cs = useCyberspace.getState()
  const run = useRideRun.getState()
  if (cs.transit === null || cs.spectate !== null || run.hosaka || run.progress !== null || run.boarding || hosakaRideUnderWay(cs) || !rideHudApplies()) return
  if (paidRideKept()) cs.cancelTransit()
}
useCyberspace.subscribe(watchKept)
useRideRun.subscribe(watchKept)
