/**
 * panelMotion.ts - how the held launch panel moves (owner, 2026-12-16: "a
 * covered launch button": a red flip cover over a toggle, an arming light, a
 * big red button; terrain/HeldLaunchPanel.tsx draws it). Pure: given the
 * pod's LAUNCH state (store/useSwarm.ts), the timings and the time, the
 * panel's pose.
 *
 * The owner's timeline (2026-12-17), from the start of the hold, every time a
 * tunable (PanelTiming, lib/swarm/swarmTuning.ts on a preview):
 *
 *   opening   0 s: the lid flips open over `lidOpenMs` (150 ms; owner,
 *             2026-12-17: "nice and snappy"), eased, a
 *             slight overshoot as it seats; all dark;
 *   switched  `switchAtMs` (1 s): the toggle under the lid flips on and the
 *             yellow light comes on at once (store/useSwarm.ts plays the click
 *             and the warm-up);
 *   ready     `blinkAtMs` (2 s): the red button is pushed in and blinks,
 *             `blinkMs` (250 ms) on and as long off, so twice before the
 *             salvo (owner, 2026-12-17: the press and the flicker are the
 *             warm-up's); with no missiles it never lights nor goes in;
 *   firing    3 s (the spin-up, unchanged): the trigger pulls and the salvo
 *             starts (owner, 2026-12-17: "the trigger pulls to start the
 *             launch"); it stays pulled, the button in and flashing with each
 *             missile that leaves on the 50 ms beat;
 *   armed     the salvo's phase before its first missile, or with none left:
 *             the trigger pulled, the button in, dark;
 *   closing   let go, at any point, or out of missiles: the lid comes down
 *             from wherever it was and turns the toggle off with it, the
 *             light goes off at once, the button comes back up and the
 *             trigger comes back out (the close's click is store/useSwarm.ts's).
 *
 * `fill` is how far through the spin-up the hold is (the held stick's bar,
 * terrain/swarmJoystick.ts): full for the salvo, falling as the lid shuts.
 *
 * With reduced motion the same states and times, the lid with no overshoot,
 * and no blink: the button steady from `blinkAtMs` and while firing.
 */

import { LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS } from './swarmRules'

export type PanelState = 'idle' | 'opening' | 'switched' | 'ready' | 'armed' | 'firing' | 'closing'

/** The owner's timeline, ms from the start of the hold. */
export interface PanelTiming {
  /** How long the lid takes to flip open. */
  lidOpenMs: number
  /** When the toggle flips on and the yellow light comes on. */
  switchAtMs: number
  /** When the red button starts to blink. */
  blinkAtMs: number
  /** Each blink's on, and its off. */
  blinkMs: number
}

export const PANEL_TIMING: Readonly<PanelTiming> = { lidOpenMs: 150, switchAtMs: 1000, blinkAtMs: 2000, blinkMs: 250 }

export interface PanelInput {
  phase: 'idle' | 'spinning' | 'firing'
  /** When the spin-up began, the barrage began firing, the last missile left (performance.now), or null. */
  since: number | null
  firingAt: number | null
  lastLaunchAt: number | null
  /** Missiles ready. */
  ammo: number
  reduced: boolean
  /** The timeline (PANEL_TIMING unless tuned). */
  timing?: Readonly<PanelTiming>
}

export interface PanelPose {
  state: PanelState
  /** The lid's swing, 0 shut to 1 open (a little over 1 in the overshoot). */
  cover: number
  /** The toggle, 0 off to 1 on. */
  toggle: number
  /** The yellow light, 0 to 1. */
  light: number
  /** The button's glow, 0 to 1. */
  button: number
  /** How far the button is pushed in, 0 up to 1 down. */
  press: number
  /** The trigger, 0 out to 1 pulled: pulled as the salvo starts, for as long as it lasts. */
  trigger: number
  /** How far through the spin-up the hold is, 0 to 1: full for the salvo, falling as the lid shuts. */
  fill: number
}

/** The toggle's flip, the button's push in and its return, and the lid's close, ms. */
export const SWITCH_FLIP_MS = 80
export const PRESS_MS = 70
/** The trigger's pull, ms: home by the first missile's beat. */
export const TRIGGER_MS = 50
export const LIFT_MS = 140
export const COVER_CLOSE_MS = 220
/** How long a launch's flash takes to fall, ms (under the 50 ms beat, so each reads as its own). */
export const FLASH_MS = 40
/** The button's glow between flashes while firing, and its steady glow with reduced motion. */
export const BUTTON_REST = 0.18
export const BUTTON_STEADY = 0.75

/** Ease out with a slight overshoot (back), 0 to 1 over t in 0 to 1. */
export function easeOutBack(t: number, s = 1.2): number {
  const u = Math.min(1, Math.max(0, t)) - 1
  return 1 + u * u * ((s + 1) * u + s)
}

const smooth = (t: number): number => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u) }

/** The blink, `into` ms after it began: on for `blinkMs`, off as long; steady with reduced motion. */
export function blinkGlow(into: number, blinkMs: number, reduced: boolean): number {
  if (into < 0) return 0
  if (reduced) return BUTTON_STEADY
  return into % (2 * blinkMs) < blinkMs ? 1 : 0
}

/** The panel's pose from one frame to the next: it remembers only where it was, to close and come up from there. */
export class PanelMotion {
  private was: PanelState = 'idle'
  private cover = 0
  private toggle = 0
  private press = 0
  private closeFrom = 0
  private toggleFrom = 0
  private trigger = 0
  private fill = 0
  private pressFrom = 0
  private triggerFrom = 0
  private fillFrom = 0
  private closeAt = 0

  /**
   * The pose at `now`. Written into `out` when given (the held panel passes the same one every frame, so a frame makes
   * no object); a new one otherwise.
   */
  step(i: PanelInput, now: number, out?: PanelPose): PanelPose {
    const tm = i.timing ?? PANEL_TIMING
    let state: PanelState
    let cover = 0, toggle = 0, light = 0, button = 0, press = 0, trigger = 0, fill = 0
    if (i.phase === 'spinning' && i.since !== null) {
      const e = now - i.since
      state = 'opening'
      const t = e / Math.max(1, tm.lidOpenMs)
      cover = i.reduced ? smooth(t) : easeOutBack(t)
      fill = Math.min(1, Math.max(0, e / LAUNCH_SPINUP_MS))
      if (e >= tm.switchAtMs) {
        state = 'switched'
        toggle = smooth((e - tm.switchAtMs) / SWITCH_FLIP_MS)
        light = 1
      }
      if (e >= tm.blinkAtMs && i.ammo > 0) {
        state = 'ready'
        button = blinkGlow(e - tm.blinkAtMs, tm.blinkMs, i.reduced)
        // Pushed in as it starts to blink (owner, 2026-12-17: the button's press and flicker are the warm-up's end).
        press = smooth((e - tm.blinkAtMs) / PRESS_MS)
      }
    } else if (i.phase === 'firing') {
      cover = 1
      toggle = 1
      light = 1
      // Already in from the blink; with no missiles it was never pushed, so it goes in now.
      press = i.firingAt !== null ? Math.max(this.press, smooth((now - i.firingAt) / PRESS_MS)) : 1
      // The trigger pulls to start the salvo (owner, 2026-12-17: "the trigger pulls to start the launch") and stays pulled.
      trigger = i.firingAt !== null ? smooth((now - i.firingAt) / TRIGGER_MS) : 1
      fill = 1
      const fired = i.lastLaunchAt !== null && i.firingAt !== null && i.lastLaunchAt >= i.firingAt
      // A flash only for a missile that left: with none left, none leaves, so it never flashes.
      if (fired) {
        state = 'firing'
        button = i.reduced ? BUTTON_STEADY : BUTTON_REST + (1 - BUTTON_REST) * Math.max(0, 1 - (now - (i.lastLaunchAt as number)) / FLASH_MS)
      } else {
        state = 'armed'
        // The beat between the spin-up's end and the first missile: the blink's last on carries over, so no dark gap.
        if (i.ammo > 0 && i.firingAt !== null && now - i.firingAt < LAUNCH_EVERY_MS) button = i.reduced ? BUTTON_STEADY : 1
      }
    } else {
      // Let go: from wherever it was, the lid down taking the toggle with it, the light off, the button up.
      if (this.was !== 'idle' && this.was !== 'closing') {
        this.closeFrom = this.cover; this.toggleFrom = this.toggle; this.pressFrom = this.press; this.closeAt = now
        this.triggerFrom = this.trigger; this.fillFrom = this.fill
      }
      const t = (now - this.closeAt) / COVER_CLOSE_MS
      const up = (now - this.closeAt) / LIFT_MS
      if (this.was === 'idle' || (t >= 1 && up >= 1)) state = 'idle'
      else {
        state = 'closing'
        const k = Math.min(1, Math.max(0, t))
        cover = this.closeFrom * (1 - k * k)
        // The toggle goes down with the lid: off by the time it is shut.
        toggle = this.toggleFrom * (1 - k)
        press = this.pressFrom * (1 - smooth(up))
        // The trigger comes back with the button; the bar drains as the lid shuts.
        trigger = this.triggerFrom * (1 - smooth(up))
        fill = this.fillFrom * (1 - k)
      }
    }
    this.was = state
    this.cover = cover
    this.toggle = toggle
    this.press = press
    this.trigger = trigger
    this.fill = fill
    if (!out) return { state, cover, toggle, light, button, press, trigger, fill }
    out.state = state; out.cover = cover; out.toggle = toggle; out.light = light; out.button = button; out.press = press
    out.trigger = trigger; out.fill = fill
    return out
  }
}
