/**
 * id.ts - a sprite's text id and its bookmark (DECK-0011 §4).
 *
 * The id is `<base>:<n>`: the 64 lowercase hex of the home region's base
 * coordinate (which carries the plane), a colon, and the class in decimal,
 * no sign and no leading zeros. It is valid when n is 3 to 15 and the base's
 * low n bits are zero on every axis; it names a sprite when, also, the
 * region's roll passes. A bookmark stores the text id and nothing else.
 */

import type { Plane } from 'cyberspace-core'
import { xyzOfHex } from '../coordFast'
import { CLASS_MAX, CLASS_MIN } from './constants'
import { residentOf, type KReader, type Sprite } from './resident'

/** A valid id taken apart: class, base and plane. */
export interface SpriteRef {
  n: number
  bx: bigint
  by: bigint
  bz: bigint
  plane: Plane
}

const ID = /^([0-9a-f]{64}):([1-9][0-9]*)$/

/** The parts of a valid text id, or null for anything else (§4: lowercase hex, decimal class 3 to 15, a base aligned to 2^n). */
export function parseSpriteId(text: string): SpriteRef | null {
  const m = ID.exec(text)
  if (!m) return null
  const n = Number(m[2])
  if (n < CLASS_MIN || n > CLASS_MAX) return null
  const xyz = xyzOfHex(m[1])
  if (!xyz) return null
  const mask = (1n << BigInt(n)) - 1n
  if ((xyz.x & mask) !== 0n || (xyz.y & mask) !== 0n || (xyz.z & mask) !== 0n) return null
  return { n, bx: xyz.x, by: xyz.y, bz: xyz.z, plane: xyz.plane }
}

/** The sprite a text id names, or null: invalid, or a valid id of an empty region (a reader says so, rather than drawing anything). */
export function spriteOfId(text: string, k?: KReader): Sprite | null {
  const ref = parseSpriteId(text)
  return ref ? residentOf(ref.n, ref.bx, ref.by, ref.bz, ref.plane, k) : null
}

/** The shareable bookmark (§4, non-normative): ONOSENDAI's https form, the base in the path and the class as `?sprite=`. */
export function spriteBookmarkUrl(id: string, origin = 'https://www.onosendai.tech'): string | null {
  const m = ID.exec(id)
  if (!m || !parseSpriteId(id)) return null
  return `${origin}/C/${m[1]}?sprite=${m[2]}`
}
