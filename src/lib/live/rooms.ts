/**
 * rooms.ts - the rooms a place is heard from: its own, and every neighbour
 * whose nearest point is within NEAR (the draft DECK "Live state" §4). One to
 * eight of them, by the live place and never by the last scan.
 */

import { AXIS_BITS } from 'cyberspace-core'
import type { Position } from '../space'
import { roomBase } from './message'
import { NEAR, ROOM_GIBSONS } from './tuning'

const SIDE = BigInt(ROOM_GIBSONS)
const EDGE = 1n << BigInt(AXIS_BITS)
/** A room stays while it is this much farther than NEAR, so a walk along the line is not a subscription a step. */
export const ROOM_SLACK = 64

export const roomId = (base: Position): string => `${base.x},${base.y},${base.z}`

/** The corners of the rooms to hear from `at`, your own first. `held` are those heard now, let go a little later than they are taken. */
export function roomsNear(at: Position, held: ReadonlySet<string> = new Set()): Position[] {
  const base = roomBase(at)
  const away = (axis: 'x' | 'y' | 'z', side: number): number => side === 0 ? 0 : side < 0 ? Number(at[axis] - base[axis]) + 1 : ROOM_GIBSONS - Number(at[axis] - base[axis])
  const out: Position[] = [base]
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
    if (dx === 0 && dy === 0 && dz === 0) continue
    const far = Math.hypot(away('x', dx), away('y', dy), away('z', dz))
    if (far > NEAR + ROOM_SLACK) continue
    const p = { x: base.x + BigInt(dx) * SIDE, y: base.y + BigInt(dy) * SIDE, z: base.z + BigInt(dz) * SIDE }
    if (p.x < 0n || p.y < 0n || p.z < 0n || p.x >= EDGE || p.y >= EDGE || p.z >= EDGE) continue
    if (far <= NEAR || held.has(roomId(p))) out.push(p)
  }
  return out
}
