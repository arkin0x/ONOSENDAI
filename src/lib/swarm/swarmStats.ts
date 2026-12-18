/**
 * swarmStats.ts - how much the missiles clear, for the preview's tuning panel (terrain/SwarmTuningPanel.tsx; owner,
 * 2026-12-18: "a lot of missiles do nothing"). Per volley (from the barrage's first launch to the next barrage's) and
 * per session (since the page loaded): missiles fired, missiles landed, those that cleared nothing and those that
 * cleared under 5 (nothing included), the blocks cleared, and why each one that cleared nothing did (lib/swarm/
 * swarmRules.ts StrikeWhy). Kept in memory only: never stored, synced or published.
 */

import { create } from 'zustand'
import type { StrikeWhy } from './swarmRules'
import type { SwarmProfileId } from './swarmProfiles'

/** Under this many blocks cleared, a missile counts as weak. */
export const WEAK_UNDER = 5

export interface StrikeTally {
  fired: number
  /** Missiles whose strike (or burst) is known. */
  landed: number
  zero: number
  /** Cleared fewer than WEAK_UNDER, the zeros included. */
  weak: number
  cleared: number
  why: Record<StrikeWhy, number>
  /** Missiles fired under each profile (lib/swarm/swarmProfiles.ts; a volley may switch midway). */
  by: Record<SwarmProfileId, number>
}

export const emptyTally = (): StrikeTally => ({ fired: 0, landed: 0, zero: 0, weak: 0, cleared: 0, why: { empty: 0, protected: 0, locked: 0, range: 0, other: 0 }, by: { scatter: 0, focus: 0 } })

/** A tally with one more missile fired. */
export const withFired = (t: StrikeTally, profile: SwarmProfileId = 'scatter'): StrikeTally => ({ ...t, fired: t.fired + 1, by: { ...t.by, [profile]: t.by[profile] + 1 } })

/** A tally with one more missile landed, `cleared` blocks gone; `why` it cleared nothing (`other` when not known). */
export function withLanded(t: StrikeTally, cleared: number, why: StrikeWhy | null): StrikeTally {
  const zero = cleared <= 0
  return {
    ...t,
    landed: t.landed + 1,
    zero: t.zero + (zero ? 1 : 0),
    weak: t.weak + (cleared < WEAK_UNDER ? 1 : 0),
    cleared: t.cleared + Math.max(0, cleared),
    why: zero ? { ...t.why, [why ?? 'other']: t.why[why ?? 'other'] + 1 } : t.why,
  }
}

/** The blocks cleared a missile landed, or 0. */
export const perMissile = (t: StrikeTally): number => (t.landed ? t.cleared / t.landed : 0)

export interface SwarmStatsState { volley: StrikeTally; session: StrikeTally }

export const useSwarmStats = create<SwarmStatsState>(() => ({ volley: emptyTally(), session: emptyTally() }))

/** A barrage begins firing: its own volley from here. */
export function startVolley(): void {
  useSwarmStats.setState({ volley: emptyTally() })
}

export function noteFired(profile: SwarmProfileId = 'scatter'): void {
  const s = useSwarmStats.getState()
  useSwarmStats.setState({ volley: withFired(s.volley, profile), session: withFired(s.session, profile) })
}

export function noteLanded(cleared: number, why: StrikeWhy | null): void {
  const s = useSwarmStats.getState()
  useSwarmStats.setState({ volley: withLanded(s.volley, cleared, why), session: withLanded(s.session, cleared, why) })
}

/** For tests and the panel: both tallies back to nothing. */
export function resetSwarmStats(): void {
  useSwarmStats.setState({ volley: emptyTally(), session: emptyTally() })
}
