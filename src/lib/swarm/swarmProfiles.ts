/**
 * swarmProfiles.ts - the swarm pod's two ways to fire, chosen while LAUNCH is held (owner, 2026-12-18: "show 2
 * different profiles when you are holding the LAUNCH button - Scatter and Focus. These profiles should feel different
 * in how the missiles behave - Scatter has scatter 8 and the missiles seem more chaotic. Focus has scatter 3 and the
 * missiles should seem more directed, with low angular chaos, wide sweep, and only fire one missile every 250ms, and
 * less wobble/etc. You can tap a profile to switch to it. It stays until you switch to the other profile. Default is
 * scatter"; and "scatter profile can have a longer flight time. try .4").
 *
 * Each profile is a whole set of the missile's numbers: its scatter radius, its beat, and its flight's tunables
 * (lib/swarm/swarmFlight.ts FlightTuning). The one chosen is kept on the device (localStorage) until the other is;
 * SCATTER the first time. The preview's sliders change the chosen profile's numbers (lib/swarm/swarmTuning.ts).
 *
 * Pure but for the chosen profile's store.
 */

import { create } from 'zustand'
import { DEFAULT_TUNING, type FlightTuning } from './swarmFlight'
import { LAUNCH_EVERY_MS } from './swarmRules'

export type SwarmProfileId = 'scatter' | 'focus'

export const SWARM_PROFILE_IDS: readonly SwarmProfileId[] = ['scatter', 'focus']

/** One profile's numbers. */
export interface SwarmProfile {
  /** The scatter radius round the reticle, cells. */
  scatter: number
  /** A missile every this many ms while LAUNCH is held. */
  fireEveryMs: number
  /** The flight's tunables. */
  tuning: FlightTuning
}

/** The chip's word for each. */
export const PROFILE_WORD: Readonly<Record<SwarmProfileId, string>> = { scatter: 'SCATTER', focus: 'FOCUS' }

/**
 * SCATTER: wide (8 cells), a missile every 50 ms as before, a little wilder than the 12-16 defaults (more angle and
 * length chaos, more wobble, more corrections), longer in the air (0.4 s base; the default is 0.3), and the wide
 * outward swing with a hard whip at the end (sweep 0.6, whip 1.6: owner, 2026-12-18, "give scatter mode a wide swing").
 * FOCUS: tight (2 cells), one every 150 ms, every missile on its own side (side bias 1), barely any swing (sweep 0.05,
 * its floor shrunk with it: lib/swarm/swarmFlight.ts) and no whip (1.0, an even pace), hardly any angle chaos (0.1),
 * next to no wobble, jitter or late corrections: nearly straight to the target (owner, 2026-12-18: "make focus mode be
 * very narrow and directed").
 */
export const SWARM_PROFILES: Readonly<Record<SwarmProfileId, Readonly<SwarmProfile>>> = {
  scatter: {
    scatter: 8,
    fireEveryMs: LAUNCH_EVERY_MS,
    tuning: { ...DEFAULT_TUNING, sweep: 0.6, exponent: 1.6, flightBase: 0.4, angleChaos: 0.65, lengthChaos: 0.4, wobble: 0.04, approach: 0.08, wobbleGrowth: 3, correction: 0.4 },
  },
  focus: {
    scatter: 2,
    fireEveryMs: 150,
    tuning: { ...DEFAULT_TUNING, sweep: 0.05, sideBias: 1, exponent: 1, angleChaos: 0.1, lengthChaos: 0.05, wobble: 0.005, approach: 0.01, wobbleGrowth: 0.5, correction: 0 },
  },
}

/** A fresh copy of a profile's defaults. */
export const profileDefaults = (id: SwarmProfileId): SwarmProfile => ({ ...SWARM_PROFILES[id], tuning: { ...SWARM_PROFILES[id].tuning } })

/** Where the choice is kept on the device. */
export const PROFILE_KEY = 'onosendai:swarm-profile'

const isProfile = (v: unknown): v is SwarmProfileId => v === 'scatter' || v === 'focus'

/** The profile kept on the device, SCATTER when none (or storage refused). */
export function keptProfile(): SwarmProfileId {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(PROFILE_KEY) : null
    return isProfile(v) ? v : 'scatter'
  } catch { return 'scatter' }
}

export interface SwarmProfileState {
  active: SwarmProfileId
  /** Switch to a profile at once (mid-volley too), kept until the other is chosen. */
  choose: (id: SwarmProfileId) => void
}

export const useSwarmProfile = create<SwarmProfileState>((set) => ({
  active: keptProfile(),
  choose: (id) => {
    if (!isProfile(id)) return
    try { localStorage.setItem(PROFILE_KEY, id) } catch { /* kept for this page only */ }
    set({ active: id })
  },
}))

/** The profile in use. */
export const profileNow = (): SwarmProfileId => useSwarmProfile.getState().active

/** The other profile: the wheel's switch while LAUNCH is held (terrain/TerrainView.tsx terrainWheel). */
export const otherProfile = (id: SwarmProfileId): SwarmProfileId => (id === 'scatter' ? 'focus' : 'scatter')
