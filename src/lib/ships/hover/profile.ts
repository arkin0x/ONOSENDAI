/**
 * profile.ts - the hover ride's knobs for the craft you sit in. UNDERTOW, APSIS and NOCTURNE ride the one hover ride
 * (undertow/hover.ts, undertow/pad.ts, scene/trackRide.ts); each is a PROFILE, a tune file with the same knobs as
 * UNDERTOW's (undertow/tune.ts). `HOVER` is the seated craft's, set as you get in (hover/sync.ts); UNDERTOW's until then.
 *
 * `HOVER` is a live binding: the ride's files import it once and read the seated craft's numbers every frame.
 */

import { UNDERTOW_TUNE } from '../undertow/tune'
import { APSIS_TUNE } from '../apsis/tune'
import { NOCTURNE_TUNE } from '../nocturne/tune'

/** A literal type widened to its plain kind, deeply: UNDERTOW's `as const` numbers as numbers. */
type Widen<T> = T extends number ? number : T extends string ? string : T extends boolean ? boolean
  : T extends readonly (infer U)[] ? readonly Widen<U>[] : T extends object ? { readonly [K in keyof T]: Widen<T[K]> } : T

/**
 * The techniques a craft after UNDERTOW adds (hover/technique.ts; owner, 2027-01-01: "a different feel and a different
 * technique to master with the next ships"). Left out, none: UNDERTOW rides as it always has.
 */
export interface HoverExtras {
  /** JUMP: false, none (air only off the track's shape). Left out: the walk's jump, as UNDERTOW has. */
  readonly jump?: boolean
  /**
   * DRIFT: the path turns toward the nose at `grip` of the slip a second (more by `brakeGrip` with both airbrakes out);
   * one airbrake fully out pivots the nose `pivotDeg` a second; the slip is held to `maxSlipDeg`; sliding fully sideways
   * costs `slipCost` of the speed a second. Under `movingAt` gibsons a second the path follows less, none at rest.
   */
  readonly drift?: { readonly grip: number; readonly brakeGrip: number; readonly pivotDeg: number; readonly maxSlipDeg: number; readonly slipCost: number; readonly movingAt: number }
  /**
   * FLOAT HEIGHT, set in flight between floatControl's min and max (0 to 1 of the way): `rateS` seconds bottom to top,
   * `start` where it begins. The steering is `steerLow` of its own at the lowest, `steerHigh` at the highest; the
   * acceleration all of it at the lowest, `accelHigh` of it at the highest, falling with the square of the height (none
   * lost low, a clear loss high); the top speed the same at every height (owner, 2027-01-02: "instead of a speed cap
   * though, high float should reduce acceleration"; `topHigh` 0.9 was, a cap that fought the throttle). A dip's squeeze (gibsons a second per second) sinks the
   * cushion by itself over `stiff`: past the float it bottoms out, costing `bottomCost` of the speed a second. A crest's
   * lift past the hold (`holdLow` at the lowest, `holdHigh` at the highest) launches it at `launchK` of the excess, at
   * most `launchMost` gibsons a second. With `holdKnee`, the hold stays at `holdLow` to `holdKnee - holdWidth` and falls
   * to `holdHigh` by `holdKnee + holdWidth` in a smooth step (grip lost near the knee, technique.ts heightHold); else a
   * straight line. `crestRise`: gibsons the hull rides up off its float over a crest at the highest (a share of the hold
   * the crest takes, by the height), so a higher float follows the bumps less tightly before it lets go.
   */
  readonly height?: {
    readonly rateS: number; readonly start: number; readonly steerLow: number; readonly steerHigh: number; readonly accelHigh: number
    readonly stiff: number; readonly bottomCost: number; readonly holdLow: number; readonly holdHigh: number; readonly launchK: number; readonly launchMost: number
    readonly holdKnee?: number; readonly holdWidth?: number; readonly crestRise?: number
  }
  /**
   * TURN: the path's turn eased in, never snapped: whatever the steering, the airbrakes and the technique ask, it is held
   * softly under `mostDeg` degrees a second (a smooth curve toward it, no corner), and followed smoothly, with no
   * overshoot: 90% of the way to what is asked in `inS` seconds, back toward straight in `outS`. Set from WRACKLINE's tightest corners at
   * speed: its 256 corner at 256 g/s asks 57 degrees a second, its 128 hairpin at 128 the same (owner, 2027-01-01, after
   * riding both: "smooth out these turning curves a lot; we'd never need to turn that sharp"). Left out: as asked (UNDERTOW).
   */
  readonly turn?: { readonly mostDeg: number; readonly inS: number; readonly outS: number }
  /** SOFT FLOAT: the hull on a spring of `hz`, damped `zeta`, giving `give` gibsons per gibson a second per second of the curve's squeeze, at most `most`. */
  readonly spring?: { readonly hz: number; readonly zeta: number; readonly give: number; readonly most: number }
}

/** Every knob UNDERTOW has (a knob added there is one here too: a profile that leaves it out takes UNDERTOW's), and the techniques. */
export type HoverTune = Widen<typeof UNDERTOW_TUNE> & HoverExtras

/** The seated craft's knobs (UNDERTOW's until a hovercraft is sat in). */
export let HOVER: HoverTune = UNDERTOW_TUNE

const PROFILES = new Map<string, HoverTune>([['undertow', UNDERTOW_TUNE], ['apsis', APSIS_TUNE], ['nocturne', NOCTURNE_TUNE]])

/** A craft's profile, by its kind's id. */
export function registerHoverTune(id: string, tune: HoverTune): void {
  PROFILES.set(id, tune)
}

/** The profile of a kind (null: not a hovercraft). */
export const hoverTuneOf = (id: string | null | undefined): HoverTune | null => (id ? PROFILES.get(id) ?? null : null)

/** Sat in the kind `id`: its knobs become the ride's. Anything not a hovercraft leaves the last ones (nothing reads them then). */
export function pickHoverTune(id: string | null | undefined): void {
  const t = hoverTuneOf(id)
  if (t && t !== HOVER) HOVER = t
}

/** For tests: the knobs as given (null: UNDERTOW's). */
export function setHoverTuneForTest(t: HoverTune | null): void {
  HOVER = t ?? UNDERTOW_TUNE
}
