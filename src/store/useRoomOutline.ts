/**
 * useRoomOutline.ts: the breath of a room's outline, and the room you are in
 * (lib/roomOutline.ts; owner, 2026-12-02).
 *
 * A breath is one room and the moment it began. OPEN on a door starts one
 * for its room (hud/ItemRows.tsx), and so do SHOW on the ROOM chip and O
 * (hud/RoomChip.tsx, hooks/useKeyboard.ts). A new breath replaces the one
 * before, from its start. scene/RoomOutline.tsx draws it.
 *
 * The room you are in is worked out from what the world already draws as
 * open (store/useOpenedChests openedByHand, scene/ChestLooks): every door
 * found or hidden here, open for this identity, as rooms, then the innermost
 * one holding your avatar. CLOSE takes a room away with its door.
 */

import { useMemo } from 'react'
import { create } from 'zustand'
import type { Hidden } from '../lib/hidden'
import { openRooms, roomHere, roomOfDoor, type OpenRoom } from '../lib/roomOutline'
import { doorAsFound } from './rooms'
import { useCyberspace } from './useCyberspace'
import { openedByHand, useOpenedChests } from './useOpenedChests'
import { useShards } from './useShards'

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

/** Breathe a room's outline once, from now. */
export function breatheRoom(room: OpenRoom, at: number = now()): void {
  useRoomOutline.setState((s) => ({ breath: { room, startedAt: at, seq: (s.breath?.seq ?? 0) + 1 } }))
}

/** A door just opened: its room breathes. Nothing for a chest. */
export function breatheDoorRoom(door: Hidden, at?: number): void {
  const room = roomOfDoor(door)
  if (room) breatheRoom(room, at)
}

/** Every door this device holds, found or hidden by you, as the world reads it. */
function allDoors(): Hidden[] {
  const s = useShards.getState()
  const out = new Map<string, Hidden>()
  for (const h of Object.values(s.discovered)) out.set(h.eventId, h)
  for (const d of s.mine) {
    if (!d.chest || out.has(d.eventId)) continue
    const h = doorAsFound(d.eventId)
    if (h) out.set(h.eventId, h)
  }
  return [...out.values()]
}

/** The rooms open to `me` now. */
export function openRoomsNow(me: string): OpenRoom[] {
  return openRooms(allDoors(), (d) => !!d.chest && openedByHand(me, d.eventId, d.chest.lockPubkey))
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
  const discovered = useShards((s) => s.discovered)
  const mine = useShards((s) => s.mine)
  // A fresh record on every open, close and store change (useOpenedChests).
  const opened = useOpenedChests((s) => s.opened)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rooms = useMemo(() => openRoomsNow(me), [me, discovered, mine, opened])
  const here = useMemo(() => roomHere(rooms, position, plane), [rooms, position, plane])
  // The same room as one object while you move about inside it.
  const key = here?.key ?? null
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => here, [key, here?.name])
}
