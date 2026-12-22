/**
 * trailSwitch.ts: Settings > Protocol visualization > Chain trail, and the
 * switch under it (owner, 2026-12-14: "if you turn off chain trail in the
 * settings it should reveal a sub toggle that's on by default and it says
 * 'show only last 1,000 movements'. If you turn this off, then the chain
 * trail is truly and completely off. I think the new default should just be
 * show the last thousand movements so the full-chain trail will be off for
 * new users").
 *
 * | Chain trail | Show only last 1,000 movements | What scene/PathTrail.tsx draws |
 * |---|---|---|
 * | on | (hidden) | The whole chain, as before |
 * | off | on (the default) | The last 1,000 movements: the work is bounded by 1,000, whatever the chain's length |
 * | off | off | Nothing: no trail is built, read off the chain or drawn in a frame |
 *
 * Cyberspace TV's trails are the tape's own and follow neither (scene/TvLayer.tsx).
 *
 * KEPT PER IDENTITY IN INDEXEDDB (owner, 2026-11-19: "all local data per
 * npub, in IndexedDB"): `onosendai:chain-trail:<pubkey>` and
 * `onosendai:chain-trail-recent:<pubkey>`, through lib/kvStore.ts (the
 * prefixes are in its MOVED_PREFIXES), as store/hudSwitches.ts keeps its
 * switches. `1` is on and `0` is off. An identity with no record of its own
 * keeps the choice this device made before, the device-wide
 * `onosendai:showTrail` (written only by a flip of the old switch): `1`, the
 * whole trail; `0`, no trail at all. With neither, the new default. The old
 * record is read, never written or deleted.
 */

import { identitySwitch } from './hudSwitches'

/** Chain trail's record prefix; the pubkey follows. */
export const CHAIN_TRAIL_PREFIX = 'onosendai:chain-trail:'

/** Show only last 1,000 movements' record prefix; the pubkey follows. */
export const CHAIN_TRAIL_RECENT_PREFIX = 'onosendai:chain-trail-recent:'

/** The old switch's record, one for the device: `1` on, `0` off, none when it was never flipped. */
export const OLD_SHOW_TRAIL_KEY = 'onosendai:showTrail'

/** How many movements the recent trail draws at most. */
export const RECENT_MOVES = 1_000

/** The choice this device made with the old switch, or null for none. */
function oldChoice(): boolean | null {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(OLD_SHOW_TRAIL_KEY) : null
    return v === '1' ? true : v === '0' ? false : null
  } catch { return null }
}

/** Chain trail: the whole chain. Off by default; on where this device had turned the old switch back on. */
export const chainTrail = identitySwitch(CHAIN_TRAIL_PREFIX, () => oldChoice() === true)

/** Show only last 1,000 movements, read while Chain trail is off. On by default; off where this device had turned the old switch off. */
export const chainTrailRecent = identitySwitch(CHAIN_TRAIL_RECENT_PREFIX, () => oldChoice() !== false)

/** What the trail draws: the whole chain, its last RECENT_MOVES movements, or nothing. */
export type TrailMode = 'full' | 'recent' | 'off'

/** The mode the two switches make. */
export function trailModeOf(full: boolean, recent: boolean): TrailMode {
  return full ? 'full' : recent ? 'recent' : 'off'
}

/** The mode for the identity on screen. */
export function trailMode(): TrailMode {
  return trailModeOf(chainTrail.on(), chainTrailRecent.on())
}

/** The mode for the identity on screen, drawn again on every flip here or in another tab. */
export function useTrailMode(): TrailMode {
  const full = chainTrail.use()
  const recent = chainTrailRecent.use()
  return trailModeOf(full, recent)
}

/** Where the drawn part of a chain of `n` positions starts: the first position of its last RECENT_MOVES movements, or 0. */
export function trailStart(n: number, mode: TrailMode): number {
  return mode === 'recent' ? Math.max(0, n - (RECENT_MOVES + 1)) : 0
}
