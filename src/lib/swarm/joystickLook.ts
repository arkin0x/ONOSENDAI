/**
 * joystickLook.ts - the held stick's moving parts for a pose of the launch
 * timeline (lib/swarm/panelMotion.ts PanelPose): how far the lid is swung,
 * where the lever leans, how deep the button is, how far the trigger is
 * pulled, how much of the bar is lit, and each light. Pure;
 * terrain/swarmJoystick.ts draws it.
 *
 * The owner's sequence (2026-12-17), on the timeline's own times:
 *   150 ms   the lid has flipped up; the first lamp is on;
 *   1 s      the lever flips forward, the yellow warning light comes on; the second lamp;
 *   2 s      the red button is pushed in and blinks; the third lamp;
 *   3 s      the trigger pulls: the salvo. It stays pulled while the missiles fly, the button flashing with each;
 *   let go   the lid comes down taking the lever with it, the button and the trigger come back, the lights go off.
 * The bar fills over the whole 3 s hold, stays full for the salvo, and drains as the lid shuts.
 */

import type { PanelPose } from './panelMotion'

/** The lid's swing when open, radians (a little past upright, as his covers stand). */
export const LID_OPEN = 1.92
/** The lever's lean, radians about the stick's x: off back toward you (under the shut lid), on forward. */
export const LEVER_OFF = -0.72
export const LEVER_ON = 0.5
/** How far the button's cap sinks, model units: down to its collar. */
export const PRESS_DEPTH = 0.05
/** The trigger's pull, radians: its tip back to the grip. */
export const TRIGGER_PULL = 0.3

export interface JoystickLook {
  /** The lid's swing about its hinge, radians: 0 shut. */
  lid: number
  /** The lever's lean, radians. */
  lever: number
  /** The button's cap, down by this, model units. */
  press: number
  /** The trigger's turn about its pin, radians: 0 out. */
  trigger: number
  /** The bar's lit share, 0 to 1. */
  fill: number
  /** The yellow warning light and the red button's glow, 0 to 1. */
  warn: number
  button: number
  /** The three lamps on the flank, 0 to 1: the lid up, the lever on, the button in. */
  lamp0: number
  lamp1: number
  lamp2: number
}

export const newLook = (): JoystickLook => ({ lid: 0, lever: LEVER_OFF, press: 0, trigger: 0, fill: 0, warn: 0, button: 0, lamp0: 0, lamp1: 0, lamp2: 0 })

const unit = (v: number): number => Math.min(1, Math.max(0, v))

/** The stick's look for `pose`, written into `out` (the held stick passes the same one every frame). */
export function joystickLook(pose: PanelPose, out: JoystickLook): JoystickLook {
  out.lid = pose.cover * LID_OPEN
  out.lever = LEVER_OFF * (1 - pose.toggle) + LEVER_ON * pose.toggle
  out.press = pose.press * PRESS_DEPTH
  out.trigger = pose.trigger * TRIGGER_PULL
  out.fill = unit(pose.fill)
  out.warn = pose.light
  out.button = pose.button
  out.lamp0 = unit(pose.cover)
  out.lamp1 = unit(pose.toggle)
  out.lamp2 = unit(pose.press)
  return out
}
