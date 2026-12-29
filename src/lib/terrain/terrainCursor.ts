/**
 * terrainCursor.ts - what MAIN's crosshair points at now (scene/TerrainLayer.tsx writes it every frame), kept in its
 * own module so a store can read it without importing the scene: the block hit, or with no block in reach the ghost
 * at arm's length PLACE would fill (`air`, lib/terrain/airPlace.ts), while a block is in hand.
 *
 * `crosshairSpot` turns it into a place in cyberspace: the cell a block would go into (the hit's cell plus its face's
 * normal), else the air ghost's cell, else the cell as far along the look as the ghost would stand (`ahead`, written
 * whatever is in hand), else null. Placing from MAIN opens the cards there (store/mainPlace.ts).
 */

import type { RayHit } from './raycast'
import type { AirAim } from '../../store/useTerrain'
import type { Position } from '../space'
import { AIR_TOO_CLOSE } from './airPlace'

export const terrainCursor: {
  hit: RayHit | null
  air: AirAim | null
  ahead?: readonly [number, number, number] | null
  /** The eye, in the field's cells (its centre at whole numbers), written with the rest: what your body takes runs from the walker to it. */
  eye?: readonly [number, number, number] | null
  /** Where the cross looks, unit, in the field's frame, written with the eye: a swarm pod's missiles cast along it (store/useSwarm.ts). */
  look?: readonly [number, number, number] | null
} = { hit: null, air: null, ahead: null, eye: null, look: null }

/**
 * The word when the only spot the cross offers is one your own body takes (looking down at your feet, or into a wall at
 * arm's length): the air ghost's own (lib/terrain/airPlace.ts), so a block and a shard say it alike, and it says what
 * to do (step back).
 */
export const TOO_CLOSE = AIR_TOO_CLOSE

type Cell3 = readonly [number, number, number]

/**
 * The cell MAIN places at, from what the cross points at (review of #1135: never past the block it looks at): the cell
 * on the face it looks at; with no block met, the air ghost's cell, else as far along the look as the ghost would stand.
 * Refused (TOO_CLOSE) when that cell is one `body` takes: never a jump along the look past the block, which would land
 * inside a wall or under the ground. Null when it points at nothing.
 */
export function mainCell(cursor: Pick<typeof terrainCursor, 'hit' | 'air' | 'ahead'>, body: readonly Cell3[]): { cell: Cell3 } | { refused: string } | null {
  const h = cursor.hit
  const cell: Cell3 | null = h ? [h.cell[0] + h.normal[0], h.cell[1] + h.normal[1], h.cell[2] + h.normal[2]] : cursor.air?.cell ?? cursor.ahead ?? null
  if (!cell) return null
  if (body.some((b) => b[0] === cell[0] && b[1] === cell[1] && b[2] === cell[2])) return { refused: TOO_CLOSE }
  return { cell }
}

/** The field's origin, in gibsons: where a cell's cs offsets count from. */
type Origin = { x: bigint; y: bigint; z: bigint }

/** A cell's gibson, from the field's origin. */
export function cellAt(origin: Origin, c: Cell3): Position {
  return { x: origin.x + BigInt(c[0]), y: origin.y + BigInt(c[1]), z: origin.z + BigInt(c[2]) }
}

/**
 * The gibson MAIN's crosshair points at, from the field's origin (mainCell's cell); null when it points at nothing in
 * reach, or only at a cell `body` takes.
 */
export function crosshairSpot(origin: Origin | null, cursor: Pick<typeof terrainCursor, 'hit' | 'air' | 'ahead'> = terrainCursor, body: readonly Cell3[] = []): Position | null {
  if (!origin) return null
  const m = mainCell(cursor, body)
  return m && 'cell' in m ? cellAt(origin, m.cell) : null
}

/**
 * How the eye moves, cells a second in the field's frame, smoothed over a few frames (trackEye, written with the eye):
 * what a missile leaving a moving seat carries (store/useSwarm.ts launchOne). A jump (a new anchor, a teleport) or a
 * gap of frames reads as still.
 */
export const eyeMotion = { vel: [0, 0, 0] as [number, number, number], last: [0, 0, 0] as [number, number, number], at: -1 }

/** The fastest the eye is believed to move, cells a second: more is a jump. */
const EYE_JUMP = 120

/** The eye's step this frame, cells a second: kept, as trackEye runs every frame. */
const stepVel = [0, 0, 0]

/** Note the eye at `now` (ms). */
export function trackEye(eye: readonly number[], now: number): void {
  const m = eyeMotion, dt = (now - m.at) / 1000
  // Twice in one frame: nothing new.
  if (m.at >= 0 && dt >= 0 && dt <= 1e-4) return
  const v = stepVel
  v[0] = (eye[0] - m.last[0]) / dt; v[1] = (eye[1] - m.last[1]) / dt; v[2] = (eye[2] - m.last[2]) / dt
  if (m.at >= 0 && dt < 0.25 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]) && Math.hypot(v[0], v[1], v[2]) < EYE_JUMP) {
    const k = Math.min(1, dt / 0.08)
    for (let a = 0; a < 3; a++) m.vel[a] += (v[a] - m.vel[a]) * k
  } else m.vel.fill(0)
  m.last[0] = eye[0]; m.last[1] = eye[1]; m.last[2] = eye[2]; m.at = now
}
