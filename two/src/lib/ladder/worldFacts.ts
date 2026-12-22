/**
 * worldFacts.ts - what the builder's rungs read (owner, 2026-12-19: "new goals: create a shard in the workshop
 * (something with at least a few verts; place a shard in cyberspace; forge an item and put it somewhere; seal a room to
 * that item; build something in that room"), pure, from records the client already keeps for the identity on screen:
 *
 * | Fact | Read from |
 * |---|---|
 * | `shard` made | a workshop shard grown into a real shape while this identity was on screen (store/craftMarks.ts `shard`, marked by store/shardMark.ts), or one of your placed shards with a real shape (retroactive) |
 * | `shard` placed | your deployments (store/useShards.ts `mine`, the bag rows encrypted to their places): a shard row whose object you signed. Another's published shard placed by reference does not count |
 * | `item` placed | a key row (FORGE AN ITEM makes a keypair item and hides it at the build cursor) whose item event you signed: forged by you. One found and hidden again keeps its forger's signature and does not count |
 * | `room` sealed | a door row (a chest with a `door` height) locked to an item you forged: one still placed (the key rows above), or one held in ITEMS as forged by you |
 * | `in-room` | a shard row of yours standing in a room (`room.doorId`) whose door is one of your sealed doors: locked to an item you forged, as `room` |
 *
 * A REAL SHAPE: a fresh shard (store/useWorkshop.ts freshShard) has no points at all, and one stamp of the smallest
 * shape puts down a few, so a shard counts once it holds at least SHAPE_MIN_POINTS distinct positions: a cube's worth.
 * Colours are not counted; two points at the same place are one.
 *
 * Device-local, read-only, per identity: nothing here signs or sends anything.
 */

import type { ShardModel } from 'sno-core/shards'
import { lastImportOf } from '../importKeep'

/** Distinct point positions a shard needs to count as made (a cube's eight corners). */
export const SHAPE_MIN_POINTS = 8

/** The craft mark a workshop shard grown into a real shape leaves (store/craftMarks.ts). */
export const SHARD_MARK = 'shard'

/** How many distinct positions a shard's points stand at (whole units and ticks; colour ignored). */
export function distinctPoints(shard: Pick<ShardModel, 'vertices'> | null | undefined, stopAt = Infinity): number {
  if (!shard || !Array.isArray(shard.vertices)) return 0
  const at = new Set<string>()
  for (const v of shard.vertices) {
    if (!v || !Array.isArray(v.p)) continue
    const t = v.t ?? [0, 0, 0]
    at.add(`${v.p[0]},${v.p[1]},${v.p[2]}|${t[0]},${t[1]},${t[2]}`)
    // Enough said: a big shard is not walked to its end.
    if (at.size >= stopAt) break
  }
  return at.size
}

/** Whether a shard holds a real shape (SHAPE_MIN_POINTS distinct positions), counting no further than that. */
export const realShape = (shard: Pick<ShardModel, 'vertices'> | null | undefined): boolean => distinctPoints(shard, SHAPE_MIN_POINTS) >= SHAPE_MIN_POINTS

/** Whether two import marks (lib/importKeep.ts) are the same import, or both none. */
function sameImport(a: ReturnType<typeof lastImportOf>, b: ReturnType<typeof lastImportOf>): boolean {
  if (!a || !b) return a === b
  return a.from === b.from && a.local === b.local && a.core === b.core && a.at === b.at
}

/**
 * Whether an edit grew a workshop shard into a real shape: a shard already in the list before, without one then, with
 * one now. A shard new to the list (an import, a paste, a copy, another tab's) is not counted: only one built up here.
 * Nor is a kit import's UPDATE or OVERWRITE of one already in the list (store/useShardImport.ts replaceShard, the same
 * id): it leaves a new import mark (lib/importKeep.ts lastImportOf), and an import is not making one.
 */
export function grewIntoShape(before: readonly Pick<ShardModel, 'id' | 'vertices'>[], after: readonly Pick<ShardModel, 'id' | 'vertices'>[]): boolean {
  if (before === after) return false
  const was = new Map(before.map((s) => [s.id, s]))
  return after.some((s) => {
    const prev = was.get(s.id)
    if (!prev || prev === s) return false
    if (!sameImport(lastImportOf(prev as ShardModel), lastImportOf(s as ShardModel))) return false
    return !realShape(prev) && realShape(s)
  })
}

/** A deployment row as these facts read it (store/useShards.ts MyDeployment). */
export interface DeployedRow {
  eventId: string
  type: string
  inner: { pubkey: string }
  shard?: Pick<ShardModel, 'vertices'>
  key?: { itemPubkey: string }
  chest?: { lockPubkey: string; door?: number }
  room?: { doorId: string }
}

/** A held item as these facts read it (lib/inventory.ts HeldItem). */
export interface HeldRow {
  owner: string
  author: string
  verified: boolean
  source: string
  key?: { itemPubkey: string }
}

export type WorldPlaced = 'shard' | 'item' | 'room' | 'in-room'

/** What `me` has built in the world, from their deployments and held items. */
export function worldFacts(me: string, mine: readonly DeployedRow[], held: readonly HeldRow[]): { shardMade: boolean; placed: Set<WorldPlaced> } {
  const placed = new Set<WorldPlaced>()
  if (!me) return { shardMade: false, placed }
  const own = mine.filter((d) => d && d.inner && d.inner.pubkey === me)
  const shards = own.filter((d) => d.type === 'shard')
  if (shards.length > 0) placed.add('shard')
  const shardMade = shards.some((d) => realShape(d.shard))
  // Items you forged: placed (signed by you), or held in ITEMS as yours.
  const forged = new Set<string>()
  for (const d of own) if (d.type === 'key' && d.key?.itemPubkey) { placed.add('item'); forged.add(d.key.itemPubkey) }
  for (const h of held) if (h.owner === me && h.key?.itemPubkey && (h.source === 'forged' || (h.author === me && h.verified))) forged.add(h.key.itemPubkey)
  const doors = own.filter((d) => d.type === 'chest' && typeof d.chest?.door === 'number')
  if (doors.some((d) => forged.has(d.chest!.lockPubkey))) placed.add('room')
  // Your sealed rooms: doors locked to an item you forged, as SEAL A ROOM counts them.
  const doorIds = new Set(doors.filter((d) => forged.has(d.chest!.lockPubkey)).map((d) => d.eventId))
  if (shards.some((d) => !!d.room && doorIds.has(d.room.doorId))) placed.add('in-room')
  return { shardMade, placed }
}
