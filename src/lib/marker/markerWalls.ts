/**
 * markerWalls.ts - where a Region Marker's walls stand and what they say, as numbers and words (DECK-0010 §8.19.9,
 * ONOSENDAI notes; the owner's rulings of 2026-12-28: a walk-through sign in the look of the h13+ boundary walls).
 * scene/MarkerWall.tsx draws them; store/useMarkers.ts reads the rooms next door.
 *
 * You always stand inside your own h12 room, so the side you stand on is settled by which room you are in: on a face of
 * your room the wall says "NOW LEAVING" over your room's title (when you see one), and "NOW ENTERING" over the title of
 * the room on the other side (when you see one there). Where both are named the two take turns by rows. Crossing the
 * face puts you in the other room, and the same face now reads the other way round.
 *
 * One face per axis, the nearer of your room's two (as the h13+ walls: lib/hxWall.ts), so up to three. A face shows
 * from HX_FAR steps away and is full at HX_NEAR, the h13+ walls' own fade. The room next door across a face is worked
 * out (its key derived) once you are within NEIGHBOUR_NEAR steps of that face; no key yet means no words for it, never
 * a wrong name (§8.19.9).
 *
 * The sign on crossing in: the first time you are seen to stand in a named room after being somewhere else, its chip
 * glows once (crossedIn). Entering the same room again after leaving it glows again; anything else (a read of the
 * room's bags, an edit of its title, a reload of the same room) never does.
 */

import { alignTo, type AxisName, type Position } from '../space'
import { AXIS_MAX } from 'cyberspace-core'
import { HX_FAR, HX_NEAR, hxStrength } from '../hxWall'
import { MARKER_HEIGHT, roomBaseOf } from './markerEntry'

export { HX_FAR as MARKER_WALL_FAR, HX_NEAR as MARKER_WALL_NEAR }

/** Steps from a face within which the room on its other side is worked out (DECK-0010 §8.19.9: 64 gibsons). */
export const NEIGHBOUR_NEAR = 64
/** A room's side, gibsons. */
export const ROOM_SPAN = 1n << BigInt(MARKER_HEIGHT)

const AXES: readonly AxisName[] = ['x', 'y', 'z']

/** One face of your room near you. */
export interface MarkerFace {
  axis: 0 | 1 | 2
  /** -1 the face below you on its axis, 1 above. */
  side: -1 | 1
  /** The first gibson past it on its axis. */
  line: bigint
  /** Steps from crossing it: 1 standing on the last gibson before it. */
  steps: number
  /** How strongly it shows, 0 to 1 (the h13+ walls' fade). */
  strength: number
  /** The base corner of the room on its other side, or null at the edge of cyberspace. */
  next: Position | null
}

/** Your room's nearer face on each axis to the gibson `p`. */
export function markerFaces(p: Position): [MarkerFace, MarkerFace, MarkerFace] {
  return [0, 1, 2].map((a) => {
    const k = AXES[a]
    const v = p[k]
    const lo = alignTo(v, MARKER_HEIGHT), hi = lo + ROOM_SPAN
    const toLo = Number(v - lo) + 1, toHi = Number(hi - v)
    const side: -1 | 1 = toLo <= toHi ? -1 : 1
    const line = side < 0 ? lo : hi
    const steps = Math.min(toLo, toHi)
    const base = { x: alignTo(p.x, MARKER_HEIGHT), y: alignTo(p.y, MARKER_HEIGHT), z: alignTo(p.z, MARKER_HEIGHT) }
    const n = side < 0 ? lo - ROOM_SPAN : hi
    const next = n < 0n || n > AXIS_MAX ? null : { ...base, [k]: n }
    return { axis: a as 0 | 1 | 2, side, line, steps, strength: hxStrength(steps), next }
  }) as [MarkerFace, MarkerFace, MarkerFace]
}

/** The rooms next door worth working out now: across each face within NEIGHBOUR_NEAR steps. */
export function neighboursToRead(p: Position): Position[] {
  return markerFaces(p).filter((f) => f.next && f.steps <= NEIGHBOUR_NEAR).map((f) => f.next!)
}

/** One label on a wall: its first line and the title under it, in the HUD's capitals. */
export interface WallLabel { head: 'NOW LEAVING' | 'NOW ENTERING'; title: string }

/**
 * What a face of your room says: NOW LEAVING over your room's title, NOW ENTERING over the next room's, both taking
 * turns by rows when both are named; nothing when neither is. Titles are shown in the HUD's capitals.
 */
export function wallLabels(inside: string | null, outside: string | null): WallLabel[] {
  const out: WallLabel[] = []
  if (inside) out.push({ head: 'NOW LEAVING', title: inside.toUpperCase() })
  if (outside) out.push({ head: 'NOW ENTERING', title: outside.toUpperCase() })
  return out
}

/** A room's key for the maps here: its base corner. */
export const roomKey = (b: Position): string => `${b.x}:${b.y}:${b.z}`

/**
 * The sign on crossing in, as a small state: `see(room, named)` each time the room you stand in or its name is looked
 * at; true exactly once per crossing into a named room. A room entered unnamed and named a moment later (its bags read
 * after you arrived) glows when the name comes, once.
 */
export function crossedIn(): { see: (room: string | null, named: boolean) => boolean } {
  let room: string | null = null
  let shown = false
  return {
    see(next, named) {
      if (next !== room) { room = next; shown = false }
      if (!next || !named || shown) return false
      shown = true
      return true
    },
  }
}

/**
 * The name the walls give the room you stand in: the Marker seen, only while the read it came from is of the room at
 * `at`. Just over a line, before the new room is read, the old room's name is never put on the new room's faces.
 */
export function insideTitle(room: { base: Position } | null, seen: { title: string } | null, at: Position): string | null {
  if (!room || !seen) return null
  const b = roomBaseOf(at)
  return room.base.x === b.x && room.base.y === b.y && room.base.z === b.z ? seen.title : null
}
