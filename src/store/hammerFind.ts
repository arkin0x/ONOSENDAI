/**
 * hammerFind.ts - how a player comes by the Hammer (owner, 2026-12-26; lib/hammer/hammerRules.ts has the rules):
 *
 * - Every block taken counts, per identity, on this device (lib/kvStore.ts takesKey). After surveying, the third take
 *   makes the Hammer fall out of the block just taken, into the world where it stood (noteTake).
 * - A player already past their third take (this device's count, or MINING's blocks mined) and without the Hammer or
 *   the Compiler finds it beside them on their next visit (dueOnVisit, asked by scene/HammerPickup.tsx once the
 *   field's saved inventory is read).
 * - It floats where it fell, turning, and flies to you once you are near enough (scene/HammerPickup.tsx); arriving, it
 *   is yours for good (useTerrain gainHammer: on the bar, kept, synced as `hammer`).
 *
 * The Hammer lying in the world is this device's alone and in memory only: nothing is sent or kept for it. A reload
 * before it is picked up drops it again beside you, since it is still due.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { HAMMER_AFTER_TAKES, hammerDue, takesKey, takesSeen } from '../lib/hammer/hammerRules'
import { hammerAgain } from '../lib/blueprint/devGrant'
import { totalsOf } from '../lib/miningRecord'
import { miningRecordFor } from './miningStats'
import { fieldLoaded, terrainSession, useTerrain, type TerrainSession } from './useTerrain'

/** The Hammer lying in the world: the field it is in, where (cs offsets, the middle of a cell), and when it fell. */
export interface HammerDrop {
  field: TerrainSession
  owner: string
  at: readonly [number, number, number]
  t: number
}

export const useHammerDrop = create<{ drop: HammerDrop | null }>(() => ({ drop: null }))

/** The takes seen for `owner`: this device's count, or MINING's blocks mined. */
export function takesFor(owner: string): number {
  let mined = 0
  try { mined = totalsOf(miningRecordFor(owner)).c.mined } catch { mined = 0 }
  return takesSeen(kvGet(takesKey(owner)), mined)
}

/** One more block taken in field `s`, at `cell`: counted, and on the third the Hammer falls out where it stood. */
export function noteTake(s: TerrainSession, cell: readonly [number, number, number]): void {
  if (!s.owner) return
  const n = takesSeen(kvGet(takesKey(s.owner)), 0) + 1
  kvSet(takesKey(s.owner), String(n))
  if (useHammerDrop.getState().drop?.field === s) return
  const inv = useTerrain.getState().inventory
  // A preview's ?hammer=again: every third take, the Hammer yours or not (never with the Compiler).
  const again = hammerAgain() && n % HAMMER_AFTER_TAKES === 0 && inv.compiler !== 'made' && inv.compiler !== 'granted'
  if (!again && !hammerDue(inv, Math.max(n, takesFor(s.owner)))) return
  dropHammer(s, [cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5])
}

/** The Hammer falls out at `at` (the middle of a cell) in field `s`. */
export function dropHammer(s: TerrainSession, at: readonly [number, number, number], t: number = performance.now()): void {
  useHammerDrop.setState({ drop: { field: s, owner: s.owner, at: [at[0], at[1], at[2]], t } })
}

/** Whether the Hammer is due beside you now, on a visit: a field whose saved inventory is read, no Hammer lying yet. */
export function dueOnVisit(s: TerrainSession | null = terrainSession): boolean {
  if (!s || !s.owner || !fieldLoaded(s)) return false
  const d = useHammerDrop.getState().drop
  if (d && d.field === s) return false
  return hammerDue(useTerrain.getState().inventory, takesFor(s.owner))
}

/** The Hammer picked up: yours for good, and no longer lying anywhere. */
export function collectHammer(): void {
  useHammerDrop.setState({ drop: null })
  useTerrain.getState().gainHammer()
}

/** A Hammer lying in a field no longer on screen, or no longer due (the Compiler made meanwhile), is gone. */
export function forgetStaleDrop(s: TerrainSession | null = terrainSession): void {
  const d = useHammerDrop.getState().drop
  if (!d) return
  const inv = useTerrain.getState().inventory
  if (d.field !== s || (inv.hammer === 'found' && !hammerAgain()) || inv.compiler === 'made' || inv.compiler === 'granted') useHammerDrop.setState({ drop: null })
}

/** For tests. */
export function resetHammerDrop(): void {
  useHammerDrop.setState({ drop: null })
}
