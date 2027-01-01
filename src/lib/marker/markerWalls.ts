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

/** Your room's nearer face on each axis to the gibson `p`, for the room of height `height` (the Grid's 12 by default). */
export function markerFaces(p: Position, height: number = MARKER_HEIGHT): [MarkerFace, MarkerFace, MarkerFace] {
  const span = 1n << BigInt(height)
  return [0, 1, 2].map((a) => {
    const k = AXES[a]
    const v = p[k]
    const lo = alignTo(v, height), hi = lo + span
    const toLo = Number(v - lo) + 1, toHi = Number(hi - v)
    const side: -1 | 1 = toLo <= toHi ? -1 : 1
    const line = side < 0 ? lo : hi
    const steps = Math.min(toLo, toHi)
    const base = { x: alignTo(p.x, height), y: alignTo(p.y, height), z: alignTo(p.z, height) }
    const n = side < 0 ? lo - span : hi
    const next = n < 0n || n > AXIS_MAX ? null : { ...base, [k]: n }
    return { axis: a as 0 | 1 | 2, side, line, steps, strength: hxStrength(steps), next }
  }) as [MarkerFace, MarkerFace, MarkerFace]
}

/** The rooms next door worth working out now, at height `height`: across each face within NEIGHBOUR_NEAR steps. */
export function neighboursToRead(p: Position, height: number = MARKER_HEIGHT): Position[] {
  return markerFaces(p, height).filter((f) => f.next && f.steps <= NEIGHBOUR_NEAR).map((f) => f.next!)
}

// ---------- every tier (DECK-0010 §8.19.9 and §8.19.12.10, ONOSENDAI notes) ----------

/** Every tier a Marker names, smallest first: the four sealed rooms and the three public regions. */
export const WALL_TIERS: readonly number[] = [5, 8, 12, 16, 20, 24, 30]
/** The sealed tiers, whose rooms next door are worked out by their keys (the public ones by their name lookups). */
export const SEALED_WALL_TIERS: readonly number[] = [5, 8, 12, 16]

/**
 * A face near you, as every tier sees it. Every tier's room is aligned, so each face of a bigger room is also a face of
 * every smaller one, and the chunk's nearer face on an axis is the only face within a wall's reach there: it carries the
 * tiers whose room it bounds, smallest first, and for each the base of that tier's room across it.
 */
export interface TierFace extends MarkerFace {
  /** The tiers whose room this face bounds, smallest first (always the Chunk's). */
  tiers: number[]
  /** The base of the room of `tier` across this face, or null at the edge of cyberspace. */
  nextAt: (tier: number) => Position | null
}

/** The chunk's nearer face on each axis to `p`, each with every tier it bounds. */
export function tierFaces(p: Position): [TierFace, TierFace, TierFace] {
  return markerFaces(p, 5).map((f) => {
    const tiers = WALL_TIERS.filter((t) => f.line % (1n << BigInt(t)) === 0n)
    const nextAt = (t: number): Position | null => {
      if (!f.next) return null
      const k = AXES[f.axis]
      const span = 1n << BigInt(t)
      const base = { x: alignTo(p.x, t), y: alignTo(p.y, t), z: alignTo(p.z, t) }
      const n = f.side < 0 ? base[k] - span : base[k] + span
      return n < 0n || n > AXIS_MAX ? null : { ...base, [k]: n }
    }
    return { ...f, tiers, nextAt }
  }) as [TierFace, TierFace, TierFace]
}

/** A room next door of one tier to work out, by its key (DECK-0010 §8.19.9: within 64 gibsons of its face). */
export interface TierNeighbour { tier: number; base: Position }

/** The sealed rooms next door worth working out now, every tier: across each of that tier's faces within NEIGHBOUR_NEAR steps. */
export function tierNeighboursToRead(p: Position, tiers: readonly number[] = SEALED_WALL_TIERS): TierNeighbour[] {
  return tiers.flatMap((tier) => neighboursToRead(p, tier).map((base) => ({ tier, base })))
}

/** A room's key for the maps here, with its tier: "12:<x>:<y>:<z>". */
export const tierRoomKey = (tier: number, b: Position): string => `${tier}:${roomKey(b)}`
/** The key the names next door are kept by: the Grid's plain (as it always was), every other tier's with its tier. */
export const nextKey = (tier: number, b: Position): string => (tier === MARKER_HEIGHT ? roomKey(b) : tierRoomKey(tier, b))

/**
 * What a face says, every tier (§8.19.12.10: the LARGEST tier crossed there that has a name the user sees): of the tiers
 * the face bounds, the biggest with a name on either side, its NOW LEAVING and NOW ENTERING; nothing when none has one.
 * `inside(tier)` is the name you see in the room of that tier you stand in; `outside(tier, base)` the name across.
 */
export function faceWords(face: TierFace, inside: (tier: number) => string | null, outside: (tier: number, base: Position) => string | null): WallLabel[] {
  for (let i = face.tiers.length - 1; i >= 0; i--) {
    const t = face.tiers[i]
    const there = face.nextAt(t)
    const a = inside(t), b = there ? outside(t, there) : null
    if (a || b) return wallLabels(a, b)
  }
  return []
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
