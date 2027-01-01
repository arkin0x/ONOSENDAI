/**
 * pad.ts - UNDERTOW's two thumb pads on a touch screen (owner, 2026-12-31: "maybe have a steering joy pad on the left
 * and throttle on the right, or maybe an acceleration throttle combo pad"). The left pad steers (store/useShip.ts
 * pushSide, as the lever's side push did); the right pad is the drive: slid up it asks for speed, the further the more
 * (that share of the top, climbing at CLIMB's rates); let go it coasts; slid down it brakes on both airbrakes (hover.ts),
 * the further the harder. Drawn by hud/HoverPads.tsx; every number in tune.ts (pads, climb, coast, fullBrake).
 */

// The seated craft's knobs (UNDERTOW's, APSIS's or NOCTURNE's: hover/profile.ts), read live.
import { HOVER as T } from '../hover/profile'
import { hoverKeys } from './hover'

/**
 * The pads as the thumbs hold them. `drive`: -1 (full brake) to 1 (full drive). `on`: fingers drive the page (the pads
 * are the controls; with a mouse and keys they stand too, moved by the keys: hud/HoverPads.tsx).
 */
export const hoverPad = { on: false, drive: 0, steer: 0, driving: false, steering: false }

/**
 * Whether the drive pad asks the speed now: a pointer (a thumb, a pen or a mouse) holds DRIVE. Let go, the keys ask
 * (nothing held is a coast either way), so W drives on a touch laptop whose pads are the finger's too.
 */
export const padDrives = (): boolean => hoverPad.driving

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, Number.isFinite(x) ? x : 0))

/** A thumb's slide of `px` CSS px as a share of `full` px, the first `dead` px asking nothing, -1 to 1. */
export function padShare(px: number, full: number, dead: number = T.pads.dead): number {
  const a = Math.abs(clamp(px, -1e6, 1e6))
  if (a <= dead) return 0
  return Math.sign(px) * Math.min(1, (a - dead) / Math.max(1, full - dead))
}

/** The brake the drive pad asks, 0 to 1 (pulled down). */
export const padBrake = (): number => Math.max(0, -hoverDrive())

/**
 * The drive asked now, -1 (full brake) to 1 (full drive): the pad's slide while it drives, else the keys', W all the way
 * up, S all the way down, neither let go (owner, 2027-01-01: "I guess the undertow does have stages on desktop... maybe
 * it shouldn't though"). One drive for every input, so the keys ride exactly as DRIVE does.
 */
export function hoverDrive(): number {
  if (padDrives()) return clamp(hoverPad.drive, -1, 1)
  return hoverKeys.both ? -1 : hoverKeys.up ? 1 : 0
}

/**
 * The speed asked after `dt` seconds of the drive pad at `drive`, from `asked` (null: none yet, start from `speed`),
 * with the top speed `top`. Up: toward `drive` of the top, climbing from CLIMB's `from` to its `to` rate the further
 * up; back down toward a lower ask at the coast's ease. Let go: coasting down at the coast's rate. Down: no more than
 * the speed now, and falling at the full brake's rate by how far (the ride brakes the craft itself: hover.ts).
 */
export function padAsk(asked: number | null, drive: number, dt: number, speed: number, top: number): number {
  const d = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0))
  const v = Math.max(0, Number.isFinite(speed) ? speed : 0)
  let a = asked === null || !Number.isFinite(asked) ? v : asked
  const k = clamp(drive, -1, 1)
  if (k > 0) {
    const want = top * k
    const rate = T.climb.from + (T.climb.to - T.climb.from) * k
    a = a < want ? Math.min(want, a + rate * d) : Math.max(want, a - T.coast.ease * d)
  } else {
    a = Math.max(0, a - T.coast.decel * d)
    if (k < 0) a = Math.max(0, Math.min(a, v) - T.fullBrake * -k * d)
  }
  return clamp(a, 0, top)
}

/** Both pads let go (out of the seat, the controls folded). */
export function hoverPadLet(): void {
  hoverPad.drive = 0; hoverPad.steer = 0; hoverPad.driving = false; hoverPad.steering = false
}
