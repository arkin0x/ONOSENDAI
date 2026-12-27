/**
 * wildOrbit.ts - ORBIT: a watched wild well's whole path drawn in the world (owner, 2026-12-26: "a ORBIT button to
 * visualize the whole route (either home > current or home > home if its cyclical)"). The CODEX's WELLS row
 * (terrain/BagCodexWells.tsx) asks for it; scene/WildOrbit.tsx draws it, as a sprite's ROUTE is drawn.
 *
 * ORBIT opens a VIEW on the middle of the path at the zoom that fits it (lib/sprites/route.ts routeScale), and the path
 * is drawn while that VIEW lasts: ORBIT again, or the VIEW ending (closed, or anything else looked at), takes it off.
 * Nothing is published: the path is the well's own motion (lib/wildWells/watch.ts orbitPoints).
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import { routeScale } from '../lib/sprites/route'
import { orbitPoints, wildSizeWords } from '../lib/wildWells/watch'
import type { WildWell } from '../lib/wildWells/wildWells'
import { sceneFov } from './portraitFov'
import { useCyberspace } from './useCyberspace'
import { useTerrain } from './useTerrain'
import { wildClock } from './wildClock'

export interface WildOrbitShown {
  well: WildWell
  plane: Plane
  /** The VIEW's label: the path is drawn while a VIEW of this label lasts. */
  label: string
  /** The path, gibsons from the region's base, x y z in turn, HOME first. */
  points: Float64Array
}

export const useWildOrbit = create<{ shown: WildOrbitShown | null }>(() => ({ shown: null }))

/** The VIEW's label for a well's ORBIT. */
export const orbitLabel = (w: WildWell): string => `${wildSizeWords(w)} wild well orbit`.toUpperCase()

/** ORBIT: the path drawn and a VIEW fitted on it; the bag closes. */
export function showWildOrbit(w: WildWell, now: number = wildClock.now()): void {
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  const points = orbitPoints(w, now)
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < points.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], points[i + k]); hi[k] = Math.max(hi[k], points[i + k]) }
  if (!Number.isFinite(lo[0])) { lo = [0, 0, 0]; hi = [0, 0, 0] }
  const mid = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2)
  const radius = Math.max(...[0, 1, 2].map((k) => (hi[k] - lo[k]) / 2)) + w.core
  const aspect = typeof window === 'undefined' || !(window.innerHeight > 0) ? 1 : window.innerWidth / window.innerHeight
  const label = orbitLabel(w)
  // The VIEW first: a shown orbit of another label is taken off by the look changing.
  useCyberspace.getState().viewAt({ x: w.bx + BigInt(Math.floor(mid[0])), y: w.by + BigInt(Math.floor(mid[1])), z: w.bz + BigInt(Math.floor(mid[2])) }, w.plane, label, routeScale(radius, aspect, 0, sceneFov()))
  useWildOrbit.setState({ shown: { well: w, plane: w.plane, label, points } })
}

/** ORBIT taken off. */
export function hideWildOrbit(): void {
  if (useWildOrbit.getState().shown) useWildOrbit.setState({ shown: null })
}

/** Whether the ORBIT shown is this well's. */
export const orbitShownFor = (id: string): boolean => useWildOrbit.getState().shown?.well.id === id

// The VIEW it was drawn for is over, or something else is looked at: the path goes with it.
useCyberspace.subscribe((s) => {
  const shown = useWildOrbit.getState().shown
  if (!shown) return
  if (!s.focus || s.focus.view !== true || s.focus.label !== shown.label) hideWildOrbit()
})
