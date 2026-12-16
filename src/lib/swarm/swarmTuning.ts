/**
 * swarmTuning.ts - the swarm's numbers the preview's sliders change
 * (DESIGN-2026-12-16 §2.5: sweep length, side bias, the exponent, the flight
 * time, wobble; the owner's 12-16 additions: the scatter radius, 4 or 8, and
 * the trajectory's chaos; and the ready light, how long before the first
 * missile the button lights). Only while the preview's grant is on
 * (lib/swarm/swarmGrant.ts): anywhere else, production always, the defaults
 * are used whatever was set, and the panel (terrain/SwarmTuning.tsx) is never
 * drawn. Nothing here is kept or synced: a reload starts from the defaults.
 */

import { create } from 'zustand'
import { DEFAULT_TUNING, type FlightTuning } from './swarmFlight'
import { MISSILE_SCATTER, READY_LIGHT_MS } from './swarmRules'
import { swarmGranted } from './swarmGrant'

export interface SwarmTuningState {
  tuning: FlightTuning
  scatter: number
  /** The ready light, ms before the first missile. */
  ready: number
  /** The panel open. */
  open: boolean
  set: (patch: Partial<FlightTuning> & { scatter?: number; ready?: number }) => void
  reset: () => void
  setOpen: (open: boolean) => void
}

export const useSwarmTuning = create<SwarmTuningState>((set) => ({
  tuning: { ...DEFAULT_TUNING },
  scatter: MISSILE_SCATTER,
  ready: READY_LIGHT_MS,
  open: false,
  set: ({ scatter, ready, ...rest }) => set((s) => ({ tuning: { ...s.tuning, ...rest }, scatter: scatter ?? s.scatter, ready: ready ?? s.ready })),
  reset: () => set({ tuning: { ...DEFAULT_TUNING }, scatter: MISSILE_SCATTER, ready: READY_LIGHT_MS }),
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

/** The ready light in use, ms before the first missile. */
export function readyNow(): number {
  return swarmGranted() ? useSwarmTuning.getState().ready : READY_LIGHT_MS
}

/** One slider: its key, its words, its range and step. */
export interface TuningSlider { key: keyof FlightTuning | 'scatter' | 'ready'; label: string; min: number; max: number; step: number }

export const TUNING_SLIDERS: readonly TuningSlider[] = [
  { key: 'scatter', label: 'Scatter', min: 0, max: 8, step: 1 },
  { key: 'ready', label: 'Ready light ms', min: 0, max: 1500, step: 50 },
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
