/**
 * id.ts - a sprite's text id and its bookmark (DECK-0011 §4).
 *
 * A resident's id is `<base>:<n>`: the 64 lowercase hex of its region's base
 * coordinate (which carries the plane), a colon, and the class in decimal, no
 * sign and no leading zeros. It is valid when n is 3 or 4 and the base's low n
 * bits are zero on every axis. A traveller's is `<base>:<n>.<j>`: its home
 * cell's base, the class 10 to 15, a full stop and the lane 0 to 7, valid when
 * the base's low 7 bits are zero. An id names a sprite when, also, the roll
 * passes. It says where the sprite's home is: for a traveller, never where it
 * is now.
 *
 * Ids of the first draft's classes 5 to 15 (`<base>:<n>`) are no longer valid,
 * and nearly every one of classes 3 and 4 names nobody now (§4.3). What a
 * reader still shows of those is gone.ts.
 *
 * A seasonal visitor's is `<base>:v<p>.<j>` (§4.4): its home cell's base, the season p (a difficulty period) and the
 * lane j of the class-10 current it rides. It names the visitor for ever, whether or not its season is now.
 */

import type { Plane } from 'cyberspace-core'
import { xyzOfHex } from '../coordFast'
import { CLASS_MAX, CLASS_MIN, HOME_BITS, LANES, V_CLASS } from './constants'
import { residentOf, type KReader, type Sprite } from './resident'
import { isCurrent, travellerOf } from './traveller'
import { isSeason, visitorOf } from './visitor'
import { isSwarmId, swarmOfId } from './landfallSwarm'
import { isWallId, wallDwellerOfId } from './wallDweller'
import { isTrailId, trailSpecimen } from './trailFollower'
import { TRAIL_SEEN_ID } from './constants'

/** A valid id taken apart: class, base and plane, and a traveller's lane (absent for a resident). */
export interface SpriteRef {
  n: number
  lane?: number
  /** A visitor's season (§3.9); absent for any other sprite. */
  visit?: number
  bx: bigint
  by: bigint
  bz: bigint
  plane: Plane
}

const ID = /^([0-9a-f]{64}):(([1-9][0-9]*)(?:\.(0|[1-9][0-9]*))?|v(0|[1-9][0-9]{0,9})\.([0-9]))$/

/** The parts of a valid text id, or null for anything else (§4). */
export function parseSpriteId(text: string): SpriteRef | null {
  const m = ID.exec(text)
  if (!m) return null
  if (m[5] !== undefined) {
    const visit = Number(m[5]), lane = Number(m[6])
    if (!isSeason(visit) || lane >= LANES) return null
    const xyz = xyzOfHex(m[1])
    if (!xyz || ((xyz.x | xyz.y | xyz.z) & ((1n << BigInt(HOME_BITS)) - 1n)) !== 0n) return null
    return { n: V_CLASS, lane, visit, bx: xyz.x, by: xyz.y, bz: xyz.z, plane: xyz.plane }
  }
  const n = Number(m[3])
  const lane = m[4] === undefined ? undefined : Number(m[4])
  if (lane === undefined ? n < CLASS_MIN || n > CLASS_MAX : !isCurrent(n, lane)) return null
  const xyz = xyzOfHex(m[1])
  if (!xyz) return null
  const mask = (1n << BigInt(lane === undefined ? n : HOME_BITS)) - 1n
  if (((xyz.x | xyz.y | xyz.z) & mask) !== 0n) return null
  const at = { bx: xyz.x, by: xyz.y, bz: xyz.z, plane: xyz.plane }
  return lane === undefined ? { n, ...at } : { n, lane, ...at }
}

/** The sprite a text id names, or null: invalid, or a valid id of an empty home (a reader says so, rather than drawing anything). */
export function spriteOfId(text: string, k?: KReader): Sprite | null {
  if (isSwarmId(text)) return swarmOfId(text, k)
  if (isWallId(text)) return wallDwellerOfId(text, k)
  // Trail followers have no ids anyone can look up (trailFollower.ts): only the kind's stand-in, for the CODEX.
  if (text === TRAIL_SEEN_ID) return trailSpecimen()
  if (isTrailId(text)) return null
  const ref = parseSpriteId(text)
  if (!ref) return null
  if (ref.visit !== undefined) return visitorOf(ref.lane as number, ref.visit, ref.bx, ref.by, ref.bz, ref.plane, k)
  return ref.lane === undefined ? residentOf(ref.n, ref.bx, ref.by, ref.bz, ref.plane, k) : travellerOf(ref.n, ref.lane, ref.bx, ref.by, ref.bz, ref.plane, k)
}

/** The sprites ids name, kept for the page: what an id names never changes. */
const known = new Map<string, Sprite | null>()
const MAX_KNOWN = 20_000

/** `spriteOfId`, kept: for whoever asks the same ids again and again (the CODEX, WATCH). */
export function knownSprite(id: string): Sprite | null {
  let s = known.get(id)
  if (s === undefined) {
    s = spriteOfId(id)
    if (known.size >= MAX_KNOWN) known.clear()
    known.set(id, s)
  }
  return s
}

/** The shareable bookmark (§4.3, non-normative): ONOSENDAI's https form, the base in the path and the rest as `?sprite=` (`3`, `12.5` or `v485.2`). */
export function spriteBookmarkUrl(id: string, origin = 'https://www.onosendai.tech'): string | null {
  const m = ID.exec(id)
  if (!m || !parseSpriteId(id)) return null
  return `${origin}/C/${m[1]}?sprite=${m[2]}`
}
