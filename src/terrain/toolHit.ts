/**
 * toolHit.ts - the quick hit's clock (lib/blueprint/hammerAnim.ts HIT_SWINGS; owner, 2026-12-26): with the Hammer or
 * the Compiler in hand, a touch or Q on a placed block is one quick hit. The held tool (terrain/HeldCompiler.tsx) reads
 * this clock each frame; a new hit starts from wherever the last one has the tool, with a swing other than the last.
 */

import { create } from 'zustand'
import { IDLE_HIT, nextHit, type HitClock } from '../lib/blueprint/hammerAnim'

export const useToolHit = create<{ clock: HitClock }>(() => ({ clock: IDLE_HIT }))

/** One quick hit begins at `now`. Returns its clock. */
export function startToolHit(now: number = performance.now(), calm = false): HitClock {
  const clock = nextHit(useToolHit.getState().clock, now, Math.random(), calm)
  useToolHit.setState({ clock })
  return clock
}

/** The hit clock now (for a frame). */
export const toolHitClock = (): HitClock => useToolHit.getState().clock

/** For tests: back to rest. */
export function resetToolHit(): void {
  useToolHit.setState({ clock: IDLE_HIT })
}
