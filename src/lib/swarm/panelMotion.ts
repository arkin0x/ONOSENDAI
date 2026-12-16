/**
 * panelMotion.ts - how the held launch panel moves (owner, 2026-12-16: "a
 * covered launch button": a red flip cover over a toggle, an arming light, a
 * big red button; terrain/HeldLaunchPanel.tsx draws it). Pure: given the
 * pod's LAUNCH state (store/useSwarm.ts) and the time, the panel's pose.
 *
 *   idle     cover shut, light off, button dark;
 *   opening  LAUNCH held: the cover swings open over the spin-up, eased, with
 *            a slight overshoot as it seats; still dark;
 *   ready    the spin-up's last READY_LIGHT_MS (half a second, a tunable): the
 *            big red button lights, flashing on the launch beat, the cue that
 *            missiles are coming (owner, 2026-12-16); the cover and the
 *            arming light keep their own timing; let go now and it goes dark
 *            and shuts as ever; with no missiles it never lights;
 *   armed    spun up: the cover open, the toggle flipped, the light on, steady;
 *   firing   a missile left: the button flashes on each one, so on the 50 ms
 *            beat; with none left it never flashes;
 *   closing  let go, or out of missiles: the cover returns shut from wherever
 *            it was, light and button off at once.
 *
 * With reduced motion the cover opens quickly with no overshoot, and the
 * button holds a steady glow when ready and while firing instead of flashing.
 */

import { LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS, READY_LIGHT_MS } from './swarmRules'

export type PanelState = 'idle' | 'opening' | 'ready' | 'armed' | 'firing' | 'closing'

export interface PanelInput {
  phase: 'idle' | 'spinning' | 'firing'
  /** When the spin-up began, the barrage began firing, the last missile left (performance.now), or null. */
  since: number | null
  firingAt: number | null
  lastLaunchAt: number | null
  /** Missiles ready. */
  ammo: number
  reduced: boolean
  /** The ready light: how long before the first missile the button lights, ms (READY_LIGHT_MS unless tuned). */
  readyMs?: number
}

export interface PanelPose {
  state: PanelState
  /** The cover's swing, 0 shut to 1 open (a little over 1 in the overshoot). */
  cover: number
  /** The toggle, 0 safe to 1 armed. */
  toggle: number
  /** The arming light, 0 to 1. */
  light: number
  /** The button's glow, 0 to 1. */
  button: number
}

/** The cover's open time with reduced motion, and its close times, ms. */
export const COVER_OPEN_REDUCED_MS = 350
export const COVER_CLOSE_MS = 220
export const COVER_CLOSE_REDUCED_MS = 140
/** How long a launch's flash takes to fall, ms (under the 50 ms beat, so each reads as its own). */
export const FLASH_MS = 40
/** The button's glow between flashes, and its steady glow with reduced motion. */
export const BUTTON_REST = 0.18
export const BUTTON_STEADY = 0.75

/** Ease out with a slight overshoot (back), 0 to 1 over t in 0 to 1. */
export function easeOutBack(t: number, s = 1.2): number {
  const u = Math.min(1, Math.max(0, t)) - 1
  return 1 + u * u * ((s + 1) * u + s)
}

/** The ready light's glow, `into` ms after it lit: flashing on the launch beat, or steady with reduced motion. */
function readyGlow(into: number, reduced: boolean): number {
  if (reduced) return BUTTON_STEADY
  return BUTTON_REST + (1 - BUTTON_REST) * Math.max(0, 1 - (into % LAUNCH_EVERY_MS) / FLASH_MS)
}

const smooth = (t: number): number => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u) }

/** The panel's pose from one frame to the next: it remembers only where the cover was, to close from there. */
export class PanelMotion {
  private was: PanelState = 'idle'
  private cover = 0
  private closeFrom = 0
  private closeAt = 0

  /**
   * The pose at `now`. Written into `out` when given (the held panel passes the same one every frame, so a frame makes
   * no object); a new one otherwise.
   */
  step(i: PanelInput, now: number, out?: PanelPose): PanelPose {
    let state: PanelState
    let cover = 0, toggle = 0, light = 0, button = 0
    if (i.phase === 'spinning' && i.since !== null) {
      state = 'opening'
      const t = (now - i.since) / (i.reduced ? COVER_OPEN_REDUCED_MS : LAUNCH_SPINUP_MS)
      cover = i.reduced ? smooth(t) : easeOutBack(t)
      const readyMs = i.readyMs ?? READY_LIGHT_MS
      const into = now - i.since - (LAUNCH_SPINUP_MS - readyMs)
      if (readyMs > 0 && into >= 0 && i.ammo > 0) { state = 'ready'; button = readyGlow(into, i.reduced) }
    } else if (i.phase === 'firing') {
      cover = 1
      toggle = 1
      light = 1
      const fired = i.lastLaunchAt !== null && i.firingAt !== null && i.lastLaunchAt >= i.firingAt
      // A flash only for a missile that left: with none left, none leaves, so it never flashes.
      if (fired) {
        state = 'firing'
        button = i.reduced ? BUTTON_STEADY : BUTTON_REST + (1 - BUTTON_REST) * Math.max(0, 1 - (now - (i.lastLaunchAt as number)) / FLASH_MS)
      } else {
        state = 'armed'
        // On the beat between the spin-up's end and the first missile, the ready light stays lit.
        const readyMs = i.readyMs ?? READY_LIGHT_MS
        if (readyMs > 0 && i.ammo > 0 && i.firingAt !== null) button = readyGlow(now - i.firingAt + readyMs, i.reduced)
      }
    } else {
      // Let go: from wherever it was, shut.
      if (this.was !== 'idle' && this.was !== 'closing') { this.closeFrom = this.cover; this.closeAt = now }
      const span = i.reduced ? COVER_CLOSE_REDUCED_MS : COVER_CLOSE_MS
      const t = (now - this.closeAt) / span
      if (this.was === 'idle' || t >= 1 || this.closeFrom <= 0) { state = 'idle'; cover = 0 }
      else { state = 'closing'; cover = this.closeFrom * (1 - t * t) }
    }
    this.was = state
    this.cover = cover
    if (!out) return { state, cover, toggle, light, button }
    out.state = state; out.cover = cover; out.toggle = toggle; out.light = light; out.button = button
    return out
  }
}
