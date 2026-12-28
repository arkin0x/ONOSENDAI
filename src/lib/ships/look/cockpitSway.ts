/**
 * cockpitSway.ts - what every ship's cockpit does with the flight, shared (sailfin/sailfinCockpit.ts,
 * brawler/brawlerCockpit.ts): the frame leans into a turn and a slide, lags a climb, is pressed back by speed gained,
 * shakes on the afterburner and floats a little at rest. Each ship gives only its feel (how far, how fast); the Brawler's
 * is heavier than the Sailfin's. And the display's numbers, filled from the flight the same way for every ship.
 */

import { Matrix4 } from 'three'
import { clampTo, speedShare, type ShipFlightState } from './shipFlightState'
import type { HudValues } from '../skiff/hud'

const ease = (now: number, to: number, dt: number, rate: number): number => now + (to - now) * (1 - Math.exp(-dt * rate))

/** A ship's feel in the seat. Each lean is [limit, gain, rate]; roll has a second gain, for the slide. */
export interface SwayFeel {
  roll: readonly [limit: number, yaw: number, strafe: number, rate: number]
  swing: readonly [limit: number, yaw: number, rate: number]
  tilt: readonly [limit: number, pitch: number, rate: number]
  slide: readonly [gain: number, rate: number]
  rise: readonly [gain: number, rate: number]
  /** Pressed back: by speed gained (clamped low to high) and by the afterburner. */
  press: readonly [low: number, high: number, gain: number, burn: number, rate: number]
  /** The afterburner's shake, its four frequencies, and the idle float and its frequency. */
  shake: number
  shakeHz: readonly [number, number, number, number]
  float: number
  floatHz: number
}

/** The Sailfin's, the block cockpit's numbers. */
export const SAILFIN_SWAY: SwayFeel = {
  roll: [0.16, 0.07, 0.06, 7], swing: [0.07, 0.03, 6], tilt: [0.07, 0.035, 6], slide: [0.035, 8], rise: [0.03, 8],
  press: [-0.05, 0.09, 0.07, 0.03, 5], shake: 0.007, shakeHz: [71.3, 113.7, 89.1, 131.9], float: 0.003, floatHz: 1.1,
}

export interface CockpitSway {
  /** The frame's motion this frame (the display rides it too). */
  motion: Matrix4
  /** Seconds of updates so far. */
  clock: () => number
  /** A frame: writes `rig` (the cockpit's matrix: motion, the dip, the eye) and gives what the rest of the cockpit reads. */
  update(state: ShipFlightState, step: number, still: boolean, rig: Matrix4): { burn: number; strafe: number }
}

/** The sway of a cockpit with the eye at `eye` (ship units) looking down by `dip` radians (a number, or read each frame). */
export function cockpitSway(feel: SwayFeel, eye: readonly [number, number, number], dip: number | (() => number)): CockpitSway {
  const dipNow = typeof dip === 'function' ? dip : (): number => dip
  let roll = 0, tilt = 0, swing = 0, slide = 0, rise = 0, press = 0, lastShare = 0, clock = 0, seen = false
  const mRoll = new Matrix4(), mTilt = new Matrix4(), mSwing = new Matrix4(), mMove = new Matrix4(), mEye = new Matrix4(), mDip = new Matrix4(), motion = new Matrix4()
  const f = feel
  return {
    motion,
    clock: () => clock,
    update(state, step, still, rig) {
      const share = speedShare(state), burn = clampTo(state.burn, 0, 1)
      const yaw = clampTo(state.yawRate, -4, 4), pitch = clampTo(state.pitchRate, -4, 4)
      const strafe = clampTo(state.strafe, -1, 1), lift = clampTo(state.lift, -1, 1)
      clock += step
      // How hard it is speeding up or slowing, in shares of the top speed a second.
      const gain = seen && step > 0 ? (share - lastShare) / step : 0
      lastShare = share; seen = true
      if (still) {
        roll = tilt = swing = slide = rise = press = 0
      } else {
        roll = ease(roll, Math.max(-f.roll[0], Math.min(f.roll[0], yaw * f.roll[1] - strafe * f.roll[2])), step, f.roll[3])
        swing = ease(swing, Math.max(-f.swing[0], Math.min(f.swing[0], yaw * f.swing[1])), step, f.swing[2])
        tilt = ease(tilt, Math.max(-f.tilt[0], Math.min(f.tilt[0], -pitch * f.tilt[1])), step, f.tilt[2])
        slide = ease(slide, -strafe * f.slide[0], step, f.slide[1])
        rise = ease(rise, -lift * f.rise[0], step, f.rise[1])
        press = ease(press, Math.max(f.press[0], Math.min(f.press[1], gain * f.press[2])) + burn * f.press[3], step, f.press[4])
      }
      const shake = still ? 0 : burn * f.shake
      const float = still ? 0 : f.float
      const [a, b, c, d] = f.shakeHz
      const sx = shake * (Math.sin(clock * a) + Math.sin(clock * b)) * 0.5
      const sy = shake * (Math.sin(clock * c + 1.3) + Math.sin(clock * d)) * 0.5 + float * Math.sin(clock * f.floatHz)
      mEye.makeTranslation(-eye[0], -eye[1], -eye[2])
      mDip.makeRotationX(dipNow())
      mSwing.makeRotationY(swing)
      mTilt.makeRotationX(tilt)
      mRoll.makeRotationZ(roll)
      mMove.makeTranslation(slide + sx, rise + sy - press * 0.25, -press)
      motion.copy(mMove).multiply(mRoll).multiply(mTilt).multiply(mSwing)
      rig.copy(motion).multiply(mDip).multiply(mEye)
      return { burn, strafe }
    },
  }
}

/**
 * The display's numbers from the flight. The heading and the way to the target come with the flight's state when the
 * ship system gives them; until then, from the camera (`seen`). The rungs, the ship's steps above stopped, are kept in
 * `rungs` until the ship hands over a different list.
 */
export function fillHudValues(values: HudValues, state: ShipFlightState, burn: number, seen: { heading: number; target: number | null; above: number | null }, rungs: { from?: readonly number[]; steps: readonly number[] }): HudValues {
  if (state.steps !== rungs.from) { rungs.from = state.steps; rungs.steps = (state.steps ?? []).filter((s) => s > 0) }
  values.seated = state.seated; values.speed = state.speed; values.top = state.topSpeed; values.steps = rungs.steps
  values.step = state.step; values.burn = burn
  const given = state as unknown as { heading?: number; target?: number | null; targetAbove?: number | null }
  values.heading = Number.isFinite(given.heading) ? (given.heading as number) : seen.heading
  values.target = given.target !== undefined ? given.target : seen.target
  values.above = given.targetAbove !== undefined ? given.targetAbove : seen.above
  return values
}
