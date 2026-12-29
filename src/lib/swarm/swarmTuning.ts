/**
 * swarmTuning.ts - the swarm's numbers the preview's sliders change
 * (DESIGN-2026-12-16 §2.5: sweep length, side bias, the exponent, the flight
 * time, wobble; the owner's 12-16 additions: the scatter radius, 4 or 8, and
 * the trajectory's chaos; the salvage chance per missile and the fly-on, 2026-12-18; and the
 * held panel's timeline, 2026-12-17: the
 * lid's flip, the toggle, the blink, lib/swarm/panelMotion.ts PanelTiming;
 * and the view's kick at each launch, lib/swarm/launchKick.ts).
 * The scatter, the beat and the flight's tunables are the chosen profile's (lib/swarm/swarmProfiles.ts, SCATTER or
 * FOCUS, owner 2026-12-18): the sliders change the profile in use, RESET puts it (and the shared numbers) back.
 * Only while the preview's grant is on (lib/swarm/swarmGrant.ts): anywhere else, production always, the profiles'
 * own numbers are used whatever was set, and the panel (terrain/SwarmTuningPanel.tsx) is never
 * drawn. Nothing here is kept or synced: a reload starts from the defaults (the profile chosen is kept).
 */

import { create } from 'zustand'
import { type FlightTuning } from './swarmFlight'
import { FLY_ON_CELLS, SALVAGE_SHARE } from './swarmRules'
import { SWARM_PROFILES, profileDefaults, profileNow, type SwarmProfile, type SwarmProfileId } from './swarmProfiles'
import { PANEL_TIMING, type PanelTiming } from './panelMotion'
import { KICK_TUNING, type KickTuning } from './launchKick'
import { swarmGranted } from './swarmGrant'

export interface SwarmTuningState {
  /** Each profile's numbers as tuned: its scatter, its beat, its flight. */
  profiles: Record<SwarmProfileId, SwarmProfile>
  /** The chance a missile brings one block it cleared back as a drop, 0 to 1. */
  salvage: number
  /** How far a missile whose cell is gone flies on to the next block, cells. */
  flyOn: number
  /** The held panel's timeline. */
  panel: PanelTiming
  /** The view's kick at each launch. */
  kick: KickTuning
  /** The panel open. */
  open: boolean
  /** Change numbers: the scatter, the beat and the flight's those of the profile in use (or `of`). */
  set: (patch: Partial<FlightTuning> & Partial<PanelTiming> & Partial<KickTuning> & { scatter?: number; fireEveryMs?: number; salvage?: number; flyOn?: number }, of?: SwarmProfileId) => void
  /** The profile in use (or `of`) back to its own numbers, and the shared ones to theirs. */
  reset: (of?: SwarmProfileId) => void
  setOpen: (open: boolean) => void
}

const freshProfiles = (): Record<SwarmProfileId, SwarmProfile> => ({ scatter: profileDefaults('scatter'), focus: profileDefaults('focus') })

export const useSwarmTuning = create<SwarmTuningState>((set) => ({
  profiles: freshProfiles(),
  salvage: SALVAGE_SHARE,
  flyOn: FLY_ON_CELLS,
  panel: { ...PANEL_TIMING },
  kick: { ...KICK_TUNING },
  open: false,
  set: ({ scatter, fireEveryMs, salvage, flyOn, lidOpenMs, switchAtMs, blinkAtMs, blinkMs, kickDeg, kickDecayMs, ...rest }, of = profileNow()) => set((s) => ({
    profiles: { ...s.profiles, [of]: { scatter: scatter ?? s.profiles[of].scatter, fireEveryMs: fireEveryMs ?? s.profiles[of].fireEveryMs, tuning: { ...s.profiles[of].tuning, ...rest } } },
    salvage: salvage ?? s.salvage,
    flyOn: flyOn ?? s.flyOn,
    panel: { lidOpenMs: lidOpenMs ?? s.panel.lidOpenMs, switchAtMs: switchAtMs ?? s.panel.switchAtMs, blinkAtMs: blinkAtMs ?? s.panel.blinkAtMs, blinkMs: blinkMs ?? s.panel.blinkMs },
    kick: { kickDeg: kickDeg ?? s.kick.kickDeg, kickDecayMs: kickDecayMs ?? s.kick.kickDecayMs },
  })),
  reset: (of = profileNow()) => set((s) => ({ profiles: { ...s.profiles, [of]: profileDefaults(of) }, salvage: SALVAGE_SHARE, flyOn: FLY_ON_CELLS, panel: { ...PANEL_TIMING }, kick: { ...KICK_TUNING } })),
  setOpen: (open) => set({ open }),
}))

/** The profile in use's numbers: as tuned on a preview with its grant on, its own otherwise. */
export function profileValuesNow(id: SwarmProfileId = profileNow()): Readonly<SwarmProfile> {
  return swarmGranted() ? useSwarmTuning.getState().profiles[id] : SWARM_PROFILES[id]
}

/** The trajectory's numbers in use (the profile in use's). */
export function tuningNow(id: SwarmProfileId = profileNow()): FlightTuning {
  return profileValuesNow(id).tuning
}

/** The scatter radius in use, cells. */
export function scatterNow(id: SwarmProfileId = profileNow()): number {
  return profileValuesNow(id).scatter
}

/** The beat in use: a missile every this many ms while LAUNCH is held. */
export function fireEveryNow(id: SwarmProfileId = profileNow()): number {
  return profileValuesNow(id).fireEveryMs
}

/** The salvage chance per missile in use: `fitted`, the pod's own (lib/salvage/salvage.ts), or a preview's slider once it was moved. */
export function salvageNow(fitted: number = SALVAGE_SHARE): number {
  const tuned = useSwarmTuning.getState().salvage
  return swarmGranted() && tuned !== SALVAGE_SHARE ? tuned : fitted
}

/** How far a missile flies on in use, cells. */
export function flyOnNow(): number {
  return swarmGranted() ? useSwarmTuning.getState().flyOn : FLY_ON_CELLS
}

/** The held panel's timeline in use. */
export function panelTimingNow(): Readonly<PanelTiming> {
  return swarmGranted() ? useSwarmTuning.getState().panel : PANEL_TIMING
}

/** The view's kick in use. */
export function kickNow(): Readonly<KickTuning> {
  return swarmGranted() ? useSwarmTuning.getState().kick : KICK_TUNING
}

/** One slider: its key, its words, its range and step. */
export interface TuningSlider { key: keyof FlightTuning | keyof PanelTiming | keyof KickTuning | 'scatter' | 'fireEveryMs' | 'salvage' | 'flyOn'; label: string; min: number; max: number; step: number }

export const TUNING_SLIDERS: readonly TuningSlider[] = [
  { key: 'scatter', label: 'Scatter', min: 0, max: 8, step: 1 },
  { key: 'fireEveryMs', label: 'Fire every ms', min: 25, max: 500, step: 25 },
  { key: 'salvage', label: 'Salvage per missile', min: 0, max: 1, step: 0.05 },
  { key: 'flyOn', label: 'Fly on', min: 3, max: 32, step: 1 },
  { key: 'lidOpenMs', label: 'Lid open ms', min: 100, max: 1500, step: 50 },
  { key: 'switchAtMs', label: 'Switch on at ms', min: 0, max: 2900, step: 50 },
  { key: 'blinkAtMs', label: 'Blink from ms', min: 0, max: 2950, step: 50 },
  { key: 'blinkMs', label: 'Blink ms', min: 50, max: 500, step: 25 },
  { key: 'kickDeg', label: 'Kick deg', min: 0, max: 1, step: 0.02 },
  { key: 'kickDecayMs', label: 'Kick decay ms', min: 20, max: 300, step: 10 },
  { key: 'sweep', label: 'Sweep length', min: 0, max: 0.8, step: 0.01 },
  { key: 'sideBias', label: 'Own side', min: 0.5, max: 1, step: 0.01 },
  { key: 'exponent', label: 'Whip', min: 0.8, max: 2.2, step: 0.01 },
  { key: 'flightBase', label: 'Flight time', min: 0.2, max: 1.2, step: 0.01 },
  { key: 'wobble', label: 'Wobble', min: 0, max: 0.15, step: 0.005 },
  { key: 'angleChaos', label: 'Angle chaos', min: 0, max: 1, step: 0.01 },
  { key: 'lengthChaos', label: 'Length chaos', min: 0, max: 0.8, step: 0.01 },
  { key: 'approach', label: 'Approach jitter', min: 0, max: 0.2, step: 0.01 },
  { key: 'wobbleGrowth', label: 'Wobble growth', min: 0, max: 6, step: 0.1 },
  { key: 'correction', label: 'Corrections', min: 0, max: 1, step: 0.01 },
]
