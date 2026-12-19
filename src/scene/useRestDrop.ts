/**
 * useRestDrop.ts - where an avatar's origin is drawn when it is not your own
 * fluid WALK (arkinox, 2026-11-17: "an avatar shard's ORIGIN is the point
 * that touches the ground geometry"): on the surface under its gibson's
 * centre, within a gibson of it, else on its gibson's floor
 * (store/walkWalls.ts restDrop). Zoomed out past a gibson to a cell, on the
 * cell's floor: half a cell under its centre, as fluid WALK has it.
 *
 * The drop is asked as the avatar renders at a new place (so the first frame
 * there already has it), and again whenever the shards in the world change.
 * easeRest moves a drawn drop toward it, so a wall arriving never pops an
 * avatar. Display only: nobody's coordinate, chain or step changes.
 */

import { useEffect, useRef, type MutableRefObject } from 'react'
import { CONTINUOUS_SCALE_MIN, type Position } from '../lib/space'
import { useShards } from '../store/useShards'
import { REST_FLOOR, restDrop } from '../store/walkWalls'

/** How long a drawn avatar takes to settle onto a new surface, in seconds (the time constant). */
export const REST_TAU_S = 0.12

/**
 * The drop for an avatar at `at` in `plane` at zoom 2^`scaleExp`, in render
 * cells under its cell's centre: at 2^0 (a cell is a gibson) the surface's,
 * coarser the cell's floor. REST_FLOOR when `at` is null.
 */
export function useRestDrop(at: Position | null, plane: number | null, scaleExp: number): MutableRefObject<number> {
  const drop = useRef(REST_FLOOR)
  const asked = useRef<string | null>(null)
  const key = at && plane !== null ? `${plane}|${scaleExp}|${at.x},${at.y},${at.z}` : ''
  const ask = (): void => { drop.current = at && plane !== null && scaleExp === 0 ? restDrop(at, plane).drop : REST_FLOOR }
  if (asked.current !== key) { asked.current = key; ask() }
  useEffect(() => {
    if (!key) return
    // The shards in the world changed (found, placed, deleted, a new list to show): asked again.
    return useShards.subscribe((st, prev) => {
      if (st.discovered !== prev.discovered || st.mine !== prev.mine || st.curated !== prev.curated || st.deleted !== prev.deleted || st.deletedBags !== prev.deletedBags || st.worldItems !== prev.worldItems) ask()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return drop
}

/**
 * How far an avatar's drawn group goes up from where it is placed, in render
 * cells along Cyberspace +Y: its `lift` (the icosahedron onto its lowest
 * vertex) less its `drop` (useRestDrop), below the continuous range.
 *
 * From CONTINUOUS_SCALE_MIN up the avatar is placed at its true point inside
 * its cell (lib/space.ts placeCentre), not at the cell's centre, so "the
 * cell's floor, half a cell under its centre" is half a cell under the
 * point, and the marker, shrunk to a sixteenth of a cell at 2^84
 * (lib/avatar.ts spectatorScale), was drawn that far down: out of the bottom
 * of its own cell wherever the point sat in the cell's lower half (owner,
 * 2026-12-17: a fresh spawn zoomed to 2^84 drew the avatar outside the
 * cursor's cube it stands in, and every block near looked far from it).
 * There the floor of what is drawn is its own gibson's, nothing at that
 * zoom, so the avatar stands where it is: 0, as it already was at 2^80.
 */
export function restShift(lift: number, drop: number, scaleExp: number): number {
  return scaleExp >= CONTINUOUS_SCALE_MIN ? 0 : lift - drop
}

/** `now` eased toward `to` over `dt` seconds (REST_TAU_S). */
export function easeRest(now: number, to: number, dt: number): number {
  const next = now + (to - now) * (1 - Math.exp(-Math.max(0, dt) / REST_TAU_S))
  return Math.abs(next - to) < 1e-4 ? to : next
}
