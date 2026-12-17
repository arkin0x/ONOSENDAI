/**
 * swarmTuning.ts - the swarm's numbers the preview's sliders change
 * (DESIGN-2026-12-16 §2.5: sweep length, side bias, the exponent, the flight
 * time, wobble; the owner's 12-16 additions: the scatter radius, 4 or 8, and
 * the trajectory's chaos; and the held panel's timeline, 2026-12-17: the
 * lid's flip, the toggle, the blink, lib/swarm/panelMotion.ts PanelTiming;
 * and the view's kick at each launch, lib/swarm/launchKick.ts; and how a hit
 * fades with distance and the hit marker's level, 2026-12-17,
 * lib/swarm/hitFalloff.ts).
 * Only while the preview's grant is on (lib/swarm/swarmGrant.ts): anywhere else, production always, the defaults
 * are used whatever was set, and the panel (terrain/SwarmTuning.tsx) is never
 * drawn. Nothing here is kept or synced: a reload starts from the defaults.
 */

import { create } from 'zustand'
import { DEFAULT_TUNING, type FlightTuning } from './swarmFlight'
import { MISSILE_SCATTER } from './swarmRules'
import { PANEL_TIMING, type PanelTiming } from './panelMotion'
import { KICK_TUNING, type KickTuning } from './launchKick'
import { HIT_TUNING, type HitTuning } from './hitFalloff'
import { swarmGranted } from './swarmGrant'

export interface SwarmTuningState {
  tuning: FlightTuning
  scatter: number
  /** The held panel's timeline. */
  panel: PanelTiming
  /** The view's kick at each launch. */
  kick: KickTuning
  /** How a hit fades with distance, and the hit marker's level. */
  hit: HitTuning
  /** The panel open. */
  open: boolean
  set: (patch: Partial<FlightTuning> & Partial<PanelTiming> & Partial<KickTuning> & Partial<HitTuning> & { scatter?: number }) => void
  reset: () => void
  setOpen: (open: boolean) => void
}

export const useSwarmTuning = create<SwarmTuningState>((set) => ({
  tuning: { ...DEFAULT_TUNING },
  scatter: MISSILE_SCATTER,
  panel: { ...PANEL_TIMING },
  kick: { ...KICK_TUNING },
  hit: { ...HIT_TUNING },
  open: false,
  set: ({ scatter, lidOpenMs, switchAtMs, blinkAtMs, blinkMs, kickDeg, kickDecayMs, hitNear, hitFloor, hitRolloff, markerLevel, ...rest }) => set((s) => ({
    tuning: { ...s.tuning, ...rest },
    scatter: scatter ?? s.scatter,
    panel: { lidOpenMs: lidOpenMs ?? s.panel.lidOpenMs, switchAtMs: switchAtMs ?? s.panel.switchAtMs, blinkAtMs: blinkAtMs ?? s.panel.blinkAtMs, blinkMs: blinkMs ?? s.panel.blinkMs },
    kick: { kickDeg: kickDeg ?? s.kick.kickDeg, kickDecayMs: kickDecayMs ?? s.kick.kickDecayMs },
    hit: { hitNear: hitNear ?? s.hit.hitNear, hitFloor: hitFloor ?? s.hit.hitFloor, hitRolloff: hitRolloff ?? s.hit.hitRolloff, markerLevel: markerLevel ?? s.hit.markerLevel },
  })),
  reset: () => set({ tuning: { ...DEFAULT_TUNING }, scatter: MISSILE_SCATTER, panel: { ...PANEL_TIMING }, kick: { ...KICK_TUNING }, hit: { ...HIT_TUNING } }),
  setOpen: (open) => set({ open }),
}))

/** The trajectory's numbers in use: the preview's when its grant is on, the defaults otherwise. */
export function tuningNow(): FlightTuning {
  return swarmGranted() ? useSwarmTuning.getState().tuning : DEFAULT_TUNING
}

/** The scatter radius in use, cells. */
export function scatterNow(): number {
  return swarmGranted() ? useSwarmTuning.getState().scatter : MISSILE_SCATTER
}

/** The held panel's timeline in use. */
export function panelTimingNow(): Readonly<PanelTiming> {
  return swarmGranted() ? useSwarmTuning.getState().panel : PANEL_TIMING
}

/** The view's kick in use. */
export function kickNow(): Readonly<KickTuning> {
  return swarmGranted() ? useSwarmTuning.getState().kick : KICK_TUNING
}

/** How a hit fades with distance, and the marker's level, in use. */
export function hitNow(): Readonly<HitTuning> {
  return swarmGranted() ? useSwarmTuning.getState().hit : HIT_TUNING
}

/** One slider: its key, its words, its range and step. */
export interface TuningSlider { key: keyof FlightTuning | keyof PanelTiming | keyof KickTuning | keyof HitTuning | 'scatter'; label: string; min: number; max: number; step: number }

export const TUNING_SLIDERS: readonly TuningSlider[] = [
  { key: 'scatter', label: 'Scatter', min: 0, max: 8, step: 1 },
  { key: 'lidOpenMs', label: 'Lid open ms', min: 100, max: 1500, step: 50 },
  { key: 'switchAtMs', label: 'Switch on at ms', min: 0, max: 2900, step: 50 },
  { key: 'blinkAtMs', label: 'Blink from ms', min: 0, max: 2950, step: 50 },
  { key: 'blinkMs', label: 'Blink ms', min: 50, max: 500, step: 25 },
  { key: 'kickDeg', label: 'Kick deg', min: 0, max: 1, step: 0.02 },
  { key: 'kickDecayMs', label: 'Kick decay ms', min: 20, max: 300, step: 10 },
  { key: 'hitNear', label: 'Hit full within', min: 1, max: 40, step: 1 },
  { key: 'hitFloor', label: 'Hit floor', min: 0, max: 1, step: 0.01 },
  { key: 'hitRolloff', label: 'Hit rolloff', min: 0, max: 2, step: 0.05 },
  { key: 'markerLevel', label: 'Hit marker', min: 0, max: 0.6, step: 0.01 },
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
