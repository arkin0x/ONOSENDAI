/**
 * gone.ts - a sprite that is no longer there, as much of it as can still be
 * shown (DECK-0011 §4.3).
 *
 * The DECK is a draft, and on 2026-12-21 its rules changed: classes 5 to 15 of
 * the first draft are retired and most of 3 and 4 no longer pass the odds. The
 * ids a player WATCHes or has seen stay in their record, marked as gone, and
 * are never dropped. Their look is still there to draw: it is their digest's
 * (and their ground's), which needs no odds. So this reads an id of any shape
 * the app has ever written and says what that sprite looked like, whether or
 * not its roll passes now.
 *
 * FOR THE CODEX AND A CARD ONLY. A gone sprite has no place and no movement, so
 * its type has neither, and nothing the scene draws takes one.
 */

import type { Plane } from 'cyberspace-core'
import { xyzOfHex } from '../coordFast'
import { hardness as hardnessOf, kAt } from '../terrain/generate'
import { HOME_BITS, TRAIL_SEEN_ID } from './constants'
import { knownSprite } from './id'
import { lookOf, residentDigest, type SpriteBase } from './resident'
import { homeBytes, isCurrent, travellerDigest } from './traveller'

/** The shapes of id there have been: `<base>:<n>` with n 3 to 15 (the first draft's), a traveller's `<base>:<n>.<j>` and a visitor's `<base>:v<p>.<j>`. */
const EVER = /^([0-9a-f]{64}):(?:([3-9]|1[0-5])|(1[0-5])\.([0-7])|v(0|[1-9][0-9]{0,9})\.([0-7])|L(0|[1-9][0-9]{0,9})|W([0-2]))$/

/**
 * Whether a text has the shape of a sprite id, of today's rules or the first draft's: what a record keeps, whether or
 * not it names anyone. And the trail followers' kind (TRAIL_SEEN_ID), which the CODEX keeps as seen in place of any one
 * of them: they have no ids of their own (trailFollower.ts).
 */
export const isSpriteIdEver = (text: string): boolean => text === TRAIL_SEEN_ID || EVER.test(text)

/** What is left of a gone sprite: its id, its class and its look. */
export type GoneSprite = { kind: 'gone'; id: string; n: number; /** Its home's base and side, gibsons. */ bx: bigint; by: bigint; bz: bigint; homeSide: number; plane: Plane; digest: Uint8Array; habitatK: number; hardness: number } &
  Pick<SpriteBase, 'side' | 'family' | 'lights' | 'size' | 'hue' | 'boidSeed' | 'kindId'>

const kept = new Map<string, GoneSprite | null>()
const MAX_KEPT = 20_000

/** What the sprite of `id` looked like, or null for a text that was never a sprite's id. Kept. */
export function goneSprite(id: string): GoneSprite | null {
  let g = kept.get(id)
  if (g === undefined) {
    g = readGone(id)
    if (kept.size >= MAX_KEPT) kept.clear()
    kept.set(id, g)
  }
  return g
}

function readGone(id: string): GoneSprite | null {
  const m = EVER.exec(id)
  const at = m && xyzOfHex(m[1])
  // A visitor's id, a swarm's and a wall dweller's name it for ever (visitor.ts, landfallSwarm.ts): never a gone one's.
  if (!m || !at || m[5] !== undefined || m[7] !== undefined || m[8] !== undefined) return null
  const lane = m[4] === undefined ? null : Number(m[4])
  const n = Number(m[2] ?? m[3])
  if (lane !== null && !isCurrent(n, lane)) return null
  const bits = lane === null ? n : HOME_BITS
  if (((at.x | at.y | at.z) & ((1n << BigInt(bits)) - 1n)) !== 0n) return null
  const digest = lane === null ? residentDigest(n, at.x, at.y, at.z, at.plane) : travellerDigest(homeBytes(n, lane, at.x, at.y, at.z, at.plane))
  const half = 1n << BigInt(bits - 1)
  const habitatK = kAt(at.x + half, at.y + half, at.z + half, at.plane)
  const hard = hardnessOf(habitatK)
  const { side, family, lights, size, hue, boidSeed, kindId } = lookOf(digest, habitatK, hard, n)
  return { kind: 'gone', id, n, bx: at.x, by: at.y, bz: at.z, homeSide: 2 ** bits, plane: at.plane, digest, habitatK, hardness: hard, side, family, lights, size, hue, boidSeed, kindId }
}

/** Whether `id` is a sprite's of an earlier draft that is no longer there. */
export const isGone = (id: string): boolean => knownSprite(id) === null && goneSprite(id) !== null
