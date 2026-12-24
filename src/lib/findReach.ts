/**
 * findReach.ts: how far what a find draws reaches from where it stands, so
 * its nearest edge can be told (lib/placeRoom.ts): a tower or a moon whose
 * middle is far off may stand right in front of you.
 *
 * Never less than what is drawn, sometimes more. What is known only once it
 * is fetched (a shard that places others, a look, a worn model), and a shard
 * in motion, counts as filling the cube its bag is sealed to, past which
 * nothing of it is drawn (lib/clip.ts).
 */

import { neededExtent, type ShardModel } from 'sno-core/shards'
import type { Hidden } from './hidden'
import { animOf } from './anim'
import { pointLookOf } from './pointLook'
import { sourceSpheres } from './audioWorld'

/** From where it stands, in gibsons, and how far past its bag's cube: as far as `far` lets it when it is not cut there. */
export interface FindReach { far: number; past: number }

/** A mark, a note, or a built-in chest or door with what floats over it. */
const MARK_REACH = 32
/** A shard's origin is half a gibson off its walls (lib/clip.ts shardRegionBox). */
const WALL = 1
/** A bloom is held to 64 units of its own scale each way (DECK-0008 §3.8), and up to 2^30 not cut (scene/WorldSeeds.tsx). */
const BLOOM_UNITS = 64
const BLOOM_UNCUT = 30

/** A shard's own, in its units: to the corner of what it holds, and its glow or its points past that (as scene/WorldShards.tsx farCullUnits). */
const own = new WeakMap<ShardModel, { far: number; glow: number }>()
function shardUnits(s: ShardModel): { far: number; glow: number } {
  let r = own.get(s)
  if (!r) {
    const look = pointLookOf(s)
    const glow = Math.max(look.glowRadius, (look.pointSize ?? 0) / 2)
    own.set(s, (r = { far: Math.sqrt(3) * Math.min(s.extent, neededExtent(s)) + glow, glow }))
  }
  return r
}

export function reachOfFind(h: Pick<Hidden, 'type' | 'at' | 'height' | 'shard' | 'audio' | 'seed' | 'inner'>): FindReach {
  if (h.shard) {
    const { far, glow } = shardUnits(h.shard)
    const unit = 2 ** h.shard.unit
    return { far: h.shard.parts?.length || animOf(h.shard).length ? Infinity : far * unit, past: glow * unit + WALL }
  }
  if (h.seed) {
    const far = Math.sqrt(3) * BLOOM_UNITS * 2 ** h.seed.scale
    return { far, past: h.seed.scale <= BLOOM_UNCUT ? Infinity : WALL }
  }
  if (h.audio) return { far: Math.max(MARK_REACH, sourceSpheres(h.audio, h.at, h.height).outer), past: Infinity }
  const wears = h.inner?.tags.some((t) => Array.isArray(t) && (t[0] === 'look' || t[0] === 'model'))
  return { far: wears ? Infinity : MARK_REACH, past: MARK_REACH }
}
