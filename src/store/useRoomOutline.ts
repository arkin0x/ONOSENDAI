/**
 * useRoomOutline.ts: the breath of a room's outline, and the room you are in
 * (lib/roomOutline.ts; owner, 2026-12-02).
 *
 * A breath is one room and the moment it began. OPEN on a door starts one
 * for its room (hud/ItemRows.tsx), and so do SHOW on the ROOM chip and O
 * (hud/RoomChip.tsx, hooks/useKeyboard.ts). A new breath replaces the one
 * before, from its start. scene/RoomOutline.tsx draws it.
 *
 * The room you are in is worked out from what the world draws, as the world
 * draws it open (useShards worldItems, useOpenedChests openedByHand, as
 * scene/ChestLooks does): one version of each door, mutes and the /demo
 * tour's authors applied, every door open for this identity as a room, then
 * the innermost one holding your avatar. CLOSE takes a room away with its door.
 */

import { useMemo } from 'react'
import { create } from 'zustand'
import type { Hidden } from '../lib/hidden'
import type { DoorLike } from '../lib/roomOutline'
import { openRooms, roomHere, roomOfDoor, type OpenRoom } from '../lib/roomOutline'
import { useCyberspace } from './useCyberspace'
import { openedByHand, useOpenedChests } from './useOpenedChests'
import { useMutes } from './useMutes'
import { useShards, type WorldItem } from './useShards'

export interface Breath {
  room: OpenRoom
  /** performance.now() when it began. */
  startedAt: number
  /** Bumped by every breath, so the same room breathing again is a new one. */
  seq: number
}

interface RoomOutlineState {
  breath: Breath | null
}

export const useRoomOutline = create<RoomOutlineState>(() => ({ breath: null }))

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** Never reused, so a breath is never taken for one already over (scene/RoomOutline). */
let seq = 0

/** Breathe a room's outline once, from now. */
export function breatheRoom(room: OpenRoom, at: number = now()): void {
  useRoomOutline.setState({ breath: { room, startedAt: at, seq: ++seq } })
}

/** A door just opened: its room breathes. Nothing for a chest. */
export function breatheDoorRoom(door: Hidden, at?: number): void {
  const room = roomOfDoor(door)
  if (room) breatheRoom(room, at)
}

/** A door as the world draws it, as a room is read (WorldItem's key is the door's id). */
function doorOf(w: WorldItem): DoorLike {
  return { eventId: w.key, at: w.at, plane: w.plane, inner: w.event as Hidden['inner'], chestId: w.chestId, chest: w.chest, type: w.type }
}

/** The rooms open to `me` now. */
export function openRoomsNow(me: string): OpenRoom[] {
  return openRooms(useShards.getState().worldItems().map(doorOf), (d) => !!d.chest && openedByHand(me, d.eventId, d.chest.lockPubkey))
}

/** The room your avatar stands in now, or null. */
export function roomHereNow(): OpenRoom | null {
  const c = useCyberspace.getState()
  return roomHere(openRoomsNow(c.identity.pubkey), c.position, c.headPlane)
}

/** SHOW: the room you stand in breathes again. False when you stand in none. */
export function showRoomHere(): boolean {
  const room = roomHereNow()
  if (!room) return false
  breatheRoom(room)
  return true
}

/** The room your avatar stands in, kept current as you move and as doors open and close. */
export function useRoomHere(): OpenRoom | null {
  const me = useCyberspace((s) => s.identity.pubkey)
  const position = useCyberspace((s) => s.position)
  const plane = useCyberspace((s) => s.headPlane)
  // What worldItems is built from (useShards), so the rooms follow what the world draws.
  const discovered = useShards((s) => s.discovered)
  const mine = useShards((s) => s.mine)
  const curated = useShards((s) => s.curated)
  const muted = useMutes((s) => s.muted)
  // A fresh record on every open, close and store change (useOpenedChests).
  const opened = useOpenedChests((s) => s.opened)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rooms = useMemo(() => openRoomsNow(me), [me, discovered, mine, curated, muted, opened])
  const here = useMemo(() => roomHere(rooms, position, plane), [rooms, position, plane])
  // The same room as one object while you move about inside it.
  const key = here?.key ?? null
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => here, [key, here?.name])
}
