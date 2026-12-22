/**
 * roomOutline.ts: where a room you opened stands, and how its outline
 * breathes (owner, 2026-12-02).
 *
 * | When | The room's outline |
 * |---|---|
 * | you open its door (OPEN, or OPEN again after CLOSE) | one breath: in, then out, over BREATH_MS |
 * | SHOW on the ROOM chip, or O, while you stand in it | the same breath again |
 * | VIEW, while you stand in it | faint the whole time (VIEW_FAINT), a breath over it rising from there |
 * | anything else | not drawn |
 *
 * Before this a visitor never saw a room's extent: only its owner did, in
 * BUILD (scene/DoorRooms.tsx). The outline is crisp, with no bloom (his
 * ruling on the door-open breath), so it writes the bloom's tag
 * (shardFaces.ts CRISP_LINE_BLEND).
 *
 * "The room you are in" is the innermost opened room holding your avatar
 * (the chain head) in its plane, among the doors the world draws (useShards
 * worldItems: one version of each, mutes and the /demo tour's authors
 * applied). Rooms of one signer, height and region are
 * one room (§3.7.5, lib/doors.ts roomKeyOf), however many doors lead in.
 */

import { roomKeyOf } from './doors'
import { doorHeightOf } from './looks'
import type { Hidden } from './hidden'
import type { Position } from './space'

/** One breath, in and out, in milliseconds. */
export const BREATH_MS = 2400

/** The breath's top: the outline as the owner's own rooms draw it (DoorRooms, 0.95), a little under. */
export const BREATH_PEAK = 0.9

/** The outline of the room you are in, all the time in VIEW: there, and quiet. */
export const VIEW_FAINT = 0.22

/** A room opened here: where it stands, its height, and the name of the door that opened it. */
export interface OpenRoom {
  /** One per room (roomKeyOf): the same for every door of it. */
  key: string
  doorId: string
  at: Position
  height: number
  plane: number
  name: string
}

/**
 * The breath's opacity `ms` after it began: a raised cosine, 0 at both ends
 * and BREATH_PEAK at the middle, so it eases in and out with no edge. 0
 * before it starts and after it ends.
 */
export function breathAlpha(ms: number): number {
  if (!(ms > 0) || ms >= BREATH_MS) return 0
  return BREATH_PEAK * (0.5 - 0.5 * Math.cos((2 * Math.PI * ms) / BREATH_MS))
}

/**
 * The outline's opacity: the breath, over the faint VIEW line while you are
 * in VIEW and in this room. A breath never dims the faint line under it.
 */
export function outlineAlpha(breathMs: number | null, faint: boolean): number {
  const b = breathMs === null ? 0 : breathAlpha(breathMs)
  return Math.max(b, faint ? VIEW_FAINT : 0)
}

/** What a room is read from: a door as found or hidden (Hidden), or as the world draws it (useShards WorldItem, by its id). */
export type DoorLike = Pick<Hidden, 'eventId' | 'at' | 'plane' | 'inner' | 'chestId' | 'chest' | 'type'>

/** A door as a room: null for a chest, a malformed door, or a door found inside a chest (which opens no room, §3.7.1). */
export function roomOfDoor(door: Omit<DoorLike, 'type'>): OpenRoom | null {
  if (door.chestId) return null
  const h = doorHeightOf(door.inner?.tags)
  if (typeof h !== 'number') return null
  const key = roomKeyOf(door)
  if (!key) return null
  return { key, doorId: door.eventId, at: door.at, height: h, plane: door.plane, name: door.chest?.name?.trim() ?? '' }
}

/**
 * The rooms behind `doors` that are open (`isOpen`), one per room: the
 * first named door of a room names it.
 */
export function openRooms(doors: Iterable<DoorLike>, isOpen: (door: DoorLike) => boolean): OpenRoom[] {
  const rooms = new Map<string, OpenRoom>()
  for (const d of doors) {
    if (d.type !== 'chest' || !d.chest) continue
    const room = roomOfDoor(d)
    if (!room || !isOpen(d)) continue
    const was = rooms.get(room.key)
    if (!was || (!was.name && room.name)) rooms.set(room.key, room)
  }
  return [...rooms.values()]
}

/** Whether `p` stands in the region of `height` holding `at`. */
export function standsIn(p: Position, at: Position, height: number): boolean {
  const h = BigInt(height)
  return (p.x >> h) === (at.x >> h) && (p.y >> h) === (at.y >> h) && (p.z >> h) === (at.z >> h)
}

/** The innermost of `rooms` holding `p` in `plane`, or null. Two of one size: the first by key, so it never flips. */
export function roomHere(rooms: readonly OpenRoom[], p: Position, plane: number): OpenRoom | null {
  let best: OpenRoom | null = null
  for (const r of rooms) {
    if (r.plane !== plane || !standsIn(p, r.at, r.height)) continue
    if (!best || r.height < best.height || (r.height === best.height && r.key < best.key)) best = r
  }
  return best
}

/** The ROOM chip's words: ROOM, then the door's name when it has one. */
export function roomChipLabel(room: Pick<OpenRoom, 'name'>): string {
  return room.name ? `ROOM · ${room.name}` : 'ROOM'
}
