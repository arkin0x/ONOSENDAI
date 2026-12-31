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
import type { Object3D, Vector3 } from 'three'
import { CONTINUOUS_SCALE_MIN, type AxisDirection, type Position, type ViewAxes } from '../lib/space'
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

/** A point or vector in render space, read and written in place (a three Vector3 is one). */
export interface XYZ { x: number; y: number; z: number }

/**
 * Where another person's avatar stands each frame (scene/OtherAvatar.tsx), its origin on the surface under it and the
 * icosahedron lifted onto it, the live game's and Cyberspace TV's alike (owner, 2026-12-28: TV parity with the game).
 *
 * `shift` moves the drawn point `p` (its gibson's centre, glide included) up by restShift along `up`, the render
 * direction of the avatar's up: cyberspace +Y on the ground, a Mossweave face's way out on a wall or a ceiling (TV:
 * lib/tv/tapeFacing.ts tapeUp). A move under way goes from the drop and the up it left with to the new ones as it
 * glides, so a walker on a slope keeps its feet on it and one stepping from the floor onto a wall swings onto it; at
 * rest they settle (easeRest). `moved` notes a new move: how far its glide has to go, render cells.
 *
 * The up is kept in cyberspace's axes and laid into the view's each frame, so only a change of the face stood on (TV,
 * Mossweave) eases; a turn of the view moves every avatar with the world at once, as it always did (review of #1658:
 * eased in render space, a view turn slid every avatar off its floor for a moment).
 *
 * Nothing allocated in a frame.
 */
export class AvatarRest {
  private dropNow: number | null = null
  private dropFrom: number | null = null
  private glideLen = 0
  private at: number | null = null
  /** The up now and the up the move left with, in cyberspace's axes (x, y, z). */
  private readonly upNow: [number, number, number] = [0, 1, 0]
  private upSet = false
  private readonly upFrom: [number, number, number] = [0, 1, 0]
  private upFromSet = false
  /** The shift `shift` applied last, render cells: what restedFrom takes back off. */
  readonly last: XYZ = { x: 0, y: 0, z: 0 }

  /** A move starts, its glide `glideLen` render cells long: the drop and the up it leaves with are blended from. */
  moved(glideLen: number): void {
    this.dropFrom = this.dropNow
    this.upFromSet = this.upSet
    this.upFrom[0] = this.upNow[0]; this.upFrom[1] = this.upNow[1]; this.upFrom[2] = this.upNow[2]
    this.glideLen = glideLen
  }

  /**
   * One frame at `now` (ms): `left` the glide's offset still to go (render cells), `dropTo` the drop under its gibson
   * (useRestDrop), `lift` the icosahedron's (scene/avatarLift.ts liftOf), `zoom` the scale's exponent, `up` the
   * avatar's up (cyberspace's axes, upOfAxis), `axes` the view's. Moves `p` (render space) in place.
   */
  shift(p: XYZ, left: number, now: number, dropTo: number, lift: number, zoom: number, up: readonly [number, number, number], axes: ViewAxes): void {
    const gliding = left > 1e-3 && this.glideLen > 1e-9
    const t = gliding ? Math.min(1, Math.max(0, 1 - left / this.glideLen)) : 1
    const dt = this.at === null ? 0 : (now - this.at) / 1000
    if (this.dropNow === null) this.dropNow = dropTo
    else if (gliding && this.dropFrom !== null) this.dropNow = this.dropFrom + (dropTo - this.dropFrom) * t
    else this.dropNow = easeRest(this.dropNow, dropTo, dt)
    const u = this.upNow
    if (!this.upSet) { u[0] = up[0]; u[1] = up[1]; u[2] = up[2]; this.upSet = true }
    else if (gliding && this.upFromSet) for (let i = 0; i < 3; i++) u[i] = this.upFrom[i] + (up[i] - this.upFrom[i]) * t
    else for (let i = 0; i < 3; i++) u[i] = easeRest(u[i], up[i], dt)
    this.at = now
    const k = restShift(lift, this.dropNow, zoom)
    // Into the view's axes: render x, y, z are its right, up and out (lib/space.ts renderDirection).
    this.last.x = u[AXIS[axes.right.axis]] * axes.right.dir * k
    this.last.y = u[AXIS[axes.up.axis]] * axes.up.dir * k
    this.last.z = u[AXIS[axes.out.axis]] * axes.out.dir * k
    p.x += this.last.x
    p.y += this.last.y
    p.z += this.last.z
  }
}

const AXIS = { x: 0, y: 1, z: 2 } as const
/** The six ways, +x, -x, +y, -y, +z, -z. */
const UPS: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
/** An up as AvatarRest takes it, cyberspace's axes, from one of the six ways (null: cyberspace +Y). The same array each time. */
export function upOfAxis(up: AxisDirection | null): readonly [number, number, number] {
  return up ? UPS[AXIS[up.axis] * 2 + (up.dir < 0 ? 1 : 0)] : UPS[2]
}

/** Where OtherAvatar keeps its AvatarRest's `last` on the group it registers (lib/targets drawnAvatars). */
export const REST_KEY = 'restShift'

/**
 * Where a drawn avatar's group `g` (lib/targets drawnAvatars) is placed before AvatarRest stood it on its surface, into
 * `out`, world space: its gibson's centre, glide included. What Cyberspace TV's camera and trails follow, as they did
 * before TV stood avatars on the floor, so its framing, cutaway and trail ends are as they were.
 */
export function restedFrom(g: Object3D, out: Vector3): Vector3 {
  g.getWorldPosition(out)
  const r = g.userData[REST_KEY] as XYZ | undefined
  if (r) { out.x -= r.x; out.y -= r.y; out.z -= r.z }
  return out
}
