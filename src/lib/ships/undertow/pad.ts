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
export const hoverPad = { on: false, drive: 0, steer: 0, driving: false, steering: false, locked: false, over: 0 }

/**
 * THE TOP DETENT (owner, 2027-01-01: "I miss the throttle stages on the racers because you could set it for max and not
 * have to hold any buttons. Add a stage at the very top of the throttle where it sticks to max speed. Pressing down
 * detaches it and lets the craft decelerate naturally until you accel again"): DRIVE pushed on past full by `lockPx`
 * px, or W (or Shift) held at full for `lockS` seconds, locks the drive at full; the finger or the key may leave. A
 * slide down on DRIVE, or S, lets it go: the craft coasts down (the coast's rate) until asked again. The press that
 * lets it go only lets it go (`coast`: no brake while it lasts); the next press down brakes.
 */
export const hoverLock = { keyS: 0, coast: false }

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
  // Locked in the top detent: full, until pulled down (the pad's own slide down lets it go: padDriveMove).
  if (padDrives()) return hoverPad.locked && hoverPad.drive >= 0 ? 1 : hoverLock.coast && hoverPad.drive < 0 ? 0 : clamp(hoverPad.drive, -1, 1)
  return hoverKeys.both ? (hoverKeys.release ? 0 : -1) : hoverKeys.up || hoverPad.locked ? 1 : 0
}

/**
 * A thumb (or the mouse) on DRIVE slid `upPx` CSS px up from where it landed (down negative): the drive it asks, and the
 * detent. Past full by `lockPx` it locks; slid down past the dead px it lets go, and brakes as far as it slides.
 */
export function padDriveMove(upPx: number): number {
  const d = padShare(upPx, T.pads.drivePx)
  if (upPx >= T.pads.drivePx + T.pads.lockPx) hoverPad.locked = true
  else if (hoverPad.locked && d < 0) { hoverPad.locked = false; hoverLock.coast = true }
  if (d >= 0) hoverLock.coast = false
  hoverPad.drive = d
  hoverPad.driving = true
  return d
}

/**
 * The keys' way into the detent, one frame of `dt` seconds: W (or Shift, `accel`) held with nothing pulling down, for
 * `lockS` seconds, locks; S (the full brake) lets it go. A drive pad held by a pointer is its own (padDriveMove).
 */
export function hoverLockFrame(dt: number, accel = false): void {
  if (hoverKeys.both) { if (hoverPad.locked) { hoverPad.locked = false; hoverKeys.release = true } hoverLock.keyS = 0; return }
  hoverKeys.release = false
  if (padDrives()) { hoverLock.keyS = 0; return }
  hoverLock.coast = false
  if (hoverKeys.up || accel) {
    hoverLock.keyS += Math.max(0, Number.isFinite(dt) ? dt : 0)
    if (hoverLock.keyS >= T.pads.lockS) hoverPad.locked = true
  } else hoverLock.keyS = 0
}

/**
 * The speed asked after `dt` seconds of the drive pad at `drive`, from `asked` (null: none yet, start from `speed`),
 * with the top speed `top`. Up: toward `drive` of the top, climbing from CLIMB's `from` to its `to` rate the further
 * up; back down toward a lower ask at the coast's ease. Let go: coasting down at the coast's rate. Down: no more than
 * the speed now, and falling at the full brake's rate by how far (the ride brakes the craft itself: hover.ts). `climb`: the
 * share of the climb's rate the craft has now (1 all of it).
 */
export function padAsk(asked: number | null, drive: number, dt: number, speed: number, top: number, climb = 1): number {
  const d = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0))
  const v = Math.max(0, Number.isFinite(speed) ? speed : 0)
  let a = asked === null || !Number.isFinite(asked) ? v : asked
  const k = clamp(drive, -1, 1)
  if (k > 0) {
    const want = top * k
    // `climb`: the share of CLIMB's rate the craft has now (APSIS's FLOAT HEIGHT: hover/technique.ts heightAccel).
    const rate = (T.climb.from + (T.climb.to - T.climb.from) * k) * clamp(climb, 0, 1)
    a = a < want ? Math.min(want, a + rate * d) : Math.max(want, a - T.coast.ease * d)
  } else {
    a = Math.max(0, a - T.coast.decel * d)
    if (k < 0) a = Math.max(0, Math.min(a, v) - T.fullBrake * -k * d)
  }
  return clamp(a, 0, top)
}

/** Both pads let go (out of the seat, the controls folded). */
export function hoverPadLet(): void {
  hoverPad.drive = 0; hoverPad.steer = 0; hoverPad.driving = false; hoverPad.steering = false; hoverPad.locked = false
  hoverLock.keyS = 0; hoverLock.coast = false; hoverKeys.release = false
}
