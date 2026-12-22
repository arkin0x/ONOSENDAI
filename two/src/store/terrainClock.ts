/**
 * terrainClock.ts: the clock of MINING's time in TERRAIN (store/miningStatsLive.ts
 * wires it to the app). Time counts for an identity only while `counting` names
 * it: TERRAIN on, the tab on screen, and you standing in a chunk that is
 * surveyed or developed, where there is something to mine (owner, 2026-12-06:
 * "only count mining time when youre in a surveyed or developed chunk").
 *
 * `tick` adds the time since the last one, if it was counting then, and looks
 * again. `sample` is the cheap look in between: it ticks only when what
 * `counting` names has changed (you walked from a surveyed chunk into an
 * unsurveyed one, or back), so a crossing between two ticks is placed to within
 * one sample, never credited or lost for the whole tick.
 */

export interface TerrainClockDeps {
  /** Milliseconds. */
  now: () => number
  /** The identity time counts for now, or '' when it counts for nobody. */
  counting: () => string
  /** Add `seconds` for `who`. */
  add: (seconds: number, who: string) => void
}

export interface TerrainClock {
  /** Add the time since the last look, then look again. */
  tick: () => void
  /** Tick only if what counts has changed since the last look. */
  sample: () => void
}

export function terrainClock(d: TerrainClockDeps): TerrainClock {
  let since: number | null = null
  let owner = ''
  const tick = (): void => {
    const now = d.now()
    if (since !== null && owner) d.add((now - since) / 1000, owner)
    owner = d.counting()
    since = owner ? now : null
  }
  const sample = (): void => {
    if (d.counting() !== owner) tick()
  }
  return { tick, sample }
}
