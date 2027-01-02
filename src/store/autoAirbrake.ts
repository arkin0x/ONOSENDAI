/**
 * autoAirbrake.ts - AUTO AIRBRAKE, a racer's cockpit switch (owner, 2027-01-02): on, the steering held at full lock past
 * a moment opens that side's airbrake by itself (lib/ships/undertow/tune.ts autoAirbrake); off, only Q and E do. Kept
 * per device. Until it is switched here, it follows the device: on where fingers drive the page (a phone, a tablet:
 * hooks/useFingerInput.ts), off with a keyboard and mouse.
 */

import { useSyncExternalStore } from 'react'
import { fingerInput, onFingerInputChange } from '../hooks/useFingerInput'

const KEY = 'onosendai:autoAirbrake'

/**
 * The keyboard's AUTO AIRBRAKE switch in a hovercraft's seat (owner, 2027-01-02: "we need a keyboard toggle for auto
 * airbrake"): H, which nothing else does there (WASD, Q and E, Space and C, Shift, X, Z, R, the hotbar's numbers and
 * MAIN's letters are all taken; H is only the Brawler's ULTRASURVEY report, a seat of its own).
 */
export const AUTO_AIRBRAKE_CODE = 'KeyH'
/** Its cap as printed. */
export const AUTO_AIRBRAKE_CAP = 'H'
const listeners = new Set<() => void>()

function read(): boolean | null {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    return v === '1' ? true : v === '0' ? false : null
  } catch { return null }
}

let chosen: boolean | null = read()

/** Whether AUTO AIRBRAKE is on now on this device. */
export function autoAirbrakeOn(): boolean {
  return chosen ?? fingerInput()
}

/** Switched in the cockpit: kept on this device from now on. */
export function setAutoAirbrake(on: boolean): void {
  chosen = on
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private mode: for this page only */ }
  for (const l of listeners) l()
}

/** The switch flipped (H in the seat, or a click on it). */
export function toggleAutoAirbrake(): void {
  setAutoAirbrake(!autoAirbrakeOn())
}

/** For tests: forget the choice (the device's default again). */
export function resetAutoAirbrakeForTest(): void {
  chosen = null
  try { localStorage.removeItem(KEY) } catch { /* none */ }
  for (const l of listeners) l()
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  const off = onFingerInputChange(l)
  return () => { listeners.delete(l); off() }
}

/** AUTO AIRBRAKE as a React value. */
export function useAutoAirbrake(): boolean {
  return useSyncExternalStore(subscribe, autoAirbrakeOn, autoAirbrakeOn)
}
