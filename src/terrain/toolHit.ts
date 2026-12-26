/**
 * toolHit.ts - the quick hit's clock (lib/blueprint/hammerAnim.ts HIT_SWINGS; owner, 2026-12-26): with the Hammer or
 * the Compiler in hand, a touch or Q on a placed block is one quick hit. The held tool (terrain/HeldCompiler.tsx) reads
 * this clock each frame; a new hit starts from wherever the last one has the tool, with a swing other than the last.
 * The Hammer swings its own (HAMMER_HIT_SWINGS: the smash's arc, faster, leaned a different way each hit).
 */

import { create } from 'zustand'
import { HAMMER_HIT_SWINGS, HIT_SWINGS, IDLE_HIT, nextHit, type HitClock } from '../lib/blueprint/hammerAnim'

export const useToolHit = create<{ clock: HitClock }>(() => ({ clock: IDLE_HIT }))

/** One quick hit with `tool` begins at `now` (the Hammer's own swings, HAMMER_HIT_SWINGS, or the Compiler's). Returns its clock. */
export function startToolHit(now: number = performance.now(), calm = false, tool: 'hammer' | 'compiler' = 'compiler'): HitClock {
  const clock = nextHit(useToolHit.getState().clock, now, Math.random(), calm, tool === 'hammer' ? HAMMER_HIT_SWINGS : HIT_SWINGS)
  useToolHit.setState({ clock })
  return clock
}

/** The hit clock now (for a frame). */
export const toolHitClock = (): HitClock => useToolHit.getState().clock

/** For tests: back to rest. */
export function resetToolHit(): void {
  useToolHit.setState({ clock: IDLE_HIT })
}
