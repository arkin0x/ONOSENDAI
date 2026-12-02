/**
 * RoomChip.tsx: ROOM in the instrument stack while your avatar stands in a
 * room you opened (owner, 2026-12-02; lib/roomOutline.ts).
 *
 * | When | It shows |
 * |---|---|
 * | you stand in a room you opened | ROOM and the door's name, with SHOW |
 * | SHOW, or O on a keyboard | the room's outline breathes once more (scene/RoomOutline.tsx) |
 * | you step out of it, or close its door | nothing |
 *
 * Not in BUILD, where your own rooms already show (scene/DoorRooms.tsx), and
 * not in region mode: each keeps the stack to what it needs (App). One line
 * and one height, so nothing below it moves. The house chamfer
 * (hud/ui/chamfer.css) in the red of a lock, as the outline it shows.
 */

import { DoorOpen } from 'lucide-react'
import { roomChipLabel } from '../lib/roomOutline'
import { useBuilder } from '../store/useBuilder'
import { useRegion } from '../store/useRegion'
import { showRoomHere, useRoomHere } from '../store/useRoomOutline'

export function RoomChip(): JSX.Element | null {
  const room = useRoomHere()
  const building = useBuilder((s) => s.active)
  const regionOn = useRegion((s) => s.active)
  if (!room || building || regionOn) return null
  const label = roomChipLabel(room)
  return (
    <div className="roombar" role="group" aria-label={label}>
      <DoorOpen className="roombar__mark" size={15} strokeWidth={2.25} aria-hidden />
      <span className="roombar__label" title={label}>{label}</span>
      <button type="button" className="roombar__show" onClick={() => { showRoomHere() }} title="Show the room's outline (O)">
        SHOW
        <span className="touchpad__keyhint roombar__key" aria-hidden>O</span>
      </button>
    </div>
  )
}
