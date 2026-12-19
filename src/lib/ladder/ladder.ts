/**
 * ladder.ts - the milestone ladder's rules, pure: whether a rung is met by what the client holds, what a player has
 * earned, and which rung is the goal now (the NEXT chip's). The rungs are lib/ladder/rungs.ts; the facts and the record
 * kept per identity on the device are store/useLadder.ts.
 *
 * COUNTED ONCE, KEPT FOREVER (the plan's rules, MILESTONE-LADDER-2026-12-11). A rung once earned stays earned whatever
 * happens to what earned it (blocks spent, an Aurora picked up), with the time it was first seen met. Every rung is
 * checked every time, not only the current one, so a player who found a Chronite before an Auroric has CHRONITE, and an
 * existing player has every rung already met counted the first time (decision 13: retroactive). Idempotent: the same
 * facts again change nothing.
 */

import type { LadderPlaced, LadderRung, LadderTrigger } from './rungs'

/** What the client holds now, as the triggers read it (store/useLadder.ts gatherFacts). */
export interface LadderFacts {
  /** MINING's totals over every device (lib/miningRecord.ts totalsOf `c`), plus `collected`: every block ever collected. */
  stats: Readonly<Record<string, number>>
  /** Every block kind ever held, on any device, with what is held now. */
  held: Readonly<Record<number, number>>
  /** Items and tools ever made from their recipes (lib/inventoryRecord.ts names: charge, compiler, swarm_pod, missile, aurora). */
  crafted: ReadonlySet<string>
  /** What of yours stands, or stood, in the world (the builder's rungs: lib/ladder/worldFacts.ts). */
  placed: ReadonlySet<LadderPlaced>
  /** Blueprint card ids held in BLUEPRINTS (archived too). */
  cards: ReadonlySet<string>
}

export const NO_FACTS: LadderFacts = { stats: {}, held: {}, crafted: new Set(), placed: new Set(), cards: new Set() }

/** Whether `facts` meet `t`. */
export function meets(t: LadderTrigger, facts: LadderFacts): boolean {
  switch (t.kind) {
    case 'stat': return (facts.stats[t.stat] ?? 0) >= t.min
    case 'held': return (facts.held[t.block] ?? 0) > 0
    case 'crafted': return facts.crafted.has(t.item)
    case 'placed': return facts.placed.has(t.what)
    case 'card': return facts.cards.has(t.card)
    case 'any': return t.of.some((x) => meets(x, facts))
  }
}

/** What one identity has earned, kept on the device (store/useLadder.ts). Times are unix seconds. */
export interface LadderProgress {
  /** Each rung earned, by id, with when it was first seen met. */
  earned: Readonly<Record<string, number>>
  /** Each rung whose reward was granted (or found already held), by id, with when. */
  rewarded: Readonly<Record<string, number>>
  /** When BADGES (in the Bag) was last seen: a rung earned after it puts the dot on the Bag's BADGES button. 0 before it ever was. */
  seen: number
}

export const NO_PROGRESS: LadderProgress = { earned: {}, rewarded: {}, seen: 0 }

/**
 * `progress` with every rung `facts` meet now counted, at `now` (unix seconds), and the ids newly earned in ladder
 * order. A rung earned before keeps its time. The same object back when nothing is new.
 */
export function evaluate(rungs: readonly LadderRung[], progress: LadderProgress, facts: LadderFacts, now: number): { progress: LadderProgress; fresh: string[] } {
  const fresh = rungs.filter((r) => progress.earned[r.id] === undefined && meets(r.trigger, facts)).map((r) => r.id)
  if (fresh.length === 0) return { progress, fresh }
  const earned = { ...progress.earned }
  for (const id of fresh) earned[id] = now
  return { progress: { ...progress, earned }, fresh }
}

/** The goal now: the first rung in ladder order not yet earned, or null once every rung is. */
export function currentRung(rungs: readonly LadderRung[], progress: LadderProgress): LadderRung | null {
  return rungs.find((r) => progress.earned[r.id] === undefined) ?? null
}

/** The rungs earned whose reward is still owed. */
export function rewardsOwed(rungs: readonly LadderRung[], progress: LadderProgress): LadderRung[] {
  return rungs.filter((r) => r.reward && progress.earned[r.id] !== undefined && progress.rewarded[r.id] === undefined)
}

/** Whether a rung was earned since BADGES was last seen: the dot on the Bag's BADGES button. */
export function hasUnseen(progress: LadderProgress): boolean {
  return Object.values(progress.earned).some((at) => at > progress.seen)
}

/** How many rungs are earned. */
export const earnedCount = (rungs: readonly LadderRung[], progress: LadderProgress): number => rungs.filter((r) => progress.earned[r.id] !== undefined).length

/** A stored record read back: anything not in its shape is read as nothing earned, and unknown fields are dropped. */
export function readProgress(raw: string | null): LadderProgress {
  if (!raw) return NO_PROGRESS
  let v: unknown
  try { v = JSON.parse(raw) } catch { return NO_PROGRESS }
  if (!v || typeof v !== 'object') return NO_PROGRESS
  const o = v as Record<string, unknown>
  const times = (x: unknown): Record<string, number> => {
    const out: Record<string, number> = {}
    if (!x || typeof x !== 'object') return out
    for (const [k, t] of Object.entries(x as Record<string, unknown>)) if (typeof t === 'number' && Number.isFinite(t) && t > 0) out[k] = Math.floor(t)
    return out
  }
  const seen = typeof o.seen === 'number' && Number.isFinite(o.seen) && o.seen > 0 ? Math.floor(o.seen) : 0
  return { earned: times(o.earned), rewarded: times(o.rewarded), seen }
}

/** A record as it is stored. */
export function writeProgress(p: LadderProgress): string {
  return JSON.stringify({ v: 1, earned: p.earned, rewarded: p.rewarded, seen: p.seen })
}

/**
 * Two records of one identity as one (another tab wrote while this one was open): every rung earned in either, at the
 * earlier time; every reward granted in either; the later panel view.
 */
export function mergeProgress(a: LadderProgress, b: LadderProgress): LadderProgress {
  const min = (x: Readonly<Record<string, number>>, y: Readonly<Record<string, number>>): Record<string, number> => {
    const out: Record<string, number> = { ...x }
    for (const [k, t] of Object.entries(y)) out[k] = out[k] === undefined ? t : Math.min(out[k], t)
    return out
  }
  return { earned: min(a.earned, b.earned), rewarded: min(a.rewarded, b.rewarded), seen: Math.max(a.seen, b.seen) }
}
