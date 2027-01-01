/**
 * hover.ts - what makes UNDERTOW a hovercraft on the Hornet's proven ride (scene/trackRide.ts, lib/track/follow.ts),
 * one frame at a time, as plain numbers: its airbrakes, the path lagging the nose (ARC LAG), and the float its look and
 * voice read (state.ts undertowLive). Every number is a knob in tune.ts.
 *
 * | Part | What |
 * |---|---|
 * | airbrakes | Q and E held (hoverKeys); steering past `airbrakeFrom` of the travel (a thumb, or A or D held) opens that side's, more the further. One out turns you that way by up to `airbrakeBiteDeg` a second and costs `airbrakeCost` of the speed a second; both out are the FULL BRAKE: S held (hoverKeys.both), or DRIVE pulled down on a phone |
 * | arc lag | the turn asked (steering and airbrake) reaches the path `arcLag` seconds behind; the nose is drawn ahead by the difference, so the tail swings wide |
 * | the float | the hull over its glide path: squats with speed, dips on a landing, a slow bob at rest; the cushion squeezed high on a wall or scraping a lip, light in the air |
 */

// The seated craft's knobs (UNDERTOW's, APSIS's or NOCTURNE's: hover/profile.ts), read live each frame.
import { HOVER as T } from '../hover/profile'
import { undertowLive } from './state'
import { hoverTechnique, techniqueReset } from '../hover/technique'

/**
 * The keys held in a hovercraft's seat (hooks/useKeyboard.ts): Q and E its airbrakes, S both (the full brake), W the
 * drive (as DRIVE pushed all the way up: no stages; let go, it coasts; owner, 2027-01-01).
 */
/** `release`: the S press that let DRIVE's top detent go (pad.ts hoverLock): it only lets go, a coast, no brake, while it lasts. */
export const hoverKeys = { left: false, right: false, both: false, up: false, release: false }

const ease = (now: number, to: number, dt: number, tau: number): number => (tau > 0 && dt > 0 ? now + (to - now) * (1 - Math.exp(-dt / tau)) : to)
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, Number.isFinite(x) ? x : 0))

/** How far `push` (-1 to 1, the steering: a thumb's slide or A and D's wind-up) opens each airbrake. */
export function steerAirbrake(push: number, from: number = T.airbrakeFrom): { l: number; r: number } {
  const p = clamp(push, -1, 1), a = Math.abs(p)
  const x = a > from ? Math.min(1, (a - from) / Math.max(1e-6, 1 - from)) : 0
  // Eased in, never snapped open: a smooth step over the last of the travel.
  const k = x * x * (3 - 2 * x)
  return { l: p < 0 ? k : 0, r: p > 0 ? k : 0 }
}

/** The ride's hover state between frames. */
export const hover = { lagYaw: 0, yawAdd: 0 }

export interface HoverOut {
  /** The turn the path takes this frame, radians a second, positive right (after the lag). */
  yaw: number
  /** Both airbrakes out, 0 to 1: the full brake's share. */
  full: number
  /** The share of the speed the airbrakes take this frame. */
  scrub: number
}

/**
 * One frame (`dt` seconds): the airbrakes eased toward what is held, the turn asked (`steerYaw`, radians a second
 * from the steering, positive right) with the airbrakes' bite, lagged onto the path; the nose's lead written to
 * undertowLive. `open`: the controls are the player's (no menu over them).
 */
export function hoverFrame(dt: number, push: number, steerYaw: number, open: boolean, brake = 0): HoverOut {
  // The steering past the airbrake point opens that side's, on a phone and a keyboard alike (owner, 2027-01-01: A or D
  // held must open it as the thumb does).
  const fromSteer = open ? steerAirbrake(push) : { l: 0, r: 0 }
  // The drive pad pulled down (pad.ts), or S held: both airbrakes out together, the full brake (the pad's by how far).
  const both = open ? Math.max(clamp(brake, 0, 1), hoverKeys.both && !hoverKeys.release ? 1 : 0) : 0
  const wantL = open ? Math.max(hoverKeys.left ? 1 : 0, fromSteer.l, both) : 0
  const wantR = open ? Math.max(hoverKeys.right ? 1 : 0, fromSteer.r, both) : 0
  const L = (undertowLive.brakeL = clamp(ease(undertowLive.brakeL, wantL, dt, T.airbrakeTau), 0, 1))
  const R = (undertowLive.brakeR = clamp(ease(undertowLive.brakeR, wantR, dt, T.airbrakeTau), 0, 1))
  const full = Math.min(L, R)
  // One side out beyond the other turns you that way; what both have in common is the brake.
  const bite = ((R - L) * T.airbrakeBiteDeg * Math.PI) / 180
  hover.yawAdd = bite
  const asked = steerYaw + bite
  hover.lagYaw = ease(hover.lagYaw, asked, dt, T.arcLag)
  // The turn as the craft shows it (the antigrav waves out on the outside, the fins): the turn asked against the
  // steering's full turn at this speed (the turn asked a share of push, its power 1; else the floor's), eased as the
  // path is. The hull slides a little to the outside while the path catches up.
  const reach = Math.abs(push) > 0.05 && Math.abs(steerYaw) > 1e-6 ? Math.abs(steerYaw / push) : (T.steer.degS * T.steer.floor * Math.PI) / 180
  undertowLive.turn = clamp(ease(undertowLive.turn, clamp(asked / Math.max(1e-3, reach), -1, 1), dt, T.arcLag), -1, 1)
  undertowLive.slide = clamp(-(asked - hover.lagYaw) * T.arcLag * 1.5, -0.6, 0.6)
  const most = (T.noseLeadDeg * Math.PI) / 180
  undertowLive.noseYaw = clamp((asked - hover.lagYaw) * T.arcLag * 2, -most, most)
  const scrub = clamp(T.airbrakeCost * Math.max(L, R) * (1 - full) * Math.max(0, dt), 0, 1)
  // The seated craft's technique last (hover/technique.ts: APSIS's float height, NOCTURNE's drift; UNDERTOW none).
  return hoverTechnique(dt, { yaw: hover.lagYaw, full, scrub }, steerYaw, R - L, open)
}

/**
 * The float and the cushion this frame (state.ts): `speed` of `top`, how high up a wall (0 to 1), scraping a lip (0 to
 * 1), in the air, and the seconds since the last landing.
 */
export function floatFrame(clock: number, speed: number, top: number, wall: number, lip: number, air: boolean, sinceLand: number): void {
  const x = top > 0 ? clamp(speed / top, 0, 1) : 0
  // The landing's dip, by how hard it hit (state.ts impact): a gentle touchdown barely dips, a hard hit squashes the cushion flat.
  const hit = 0.3 + 0.7 * clamp(undertowLive.impact, 0, 1)
  const dip = sinceLand >= 0 && sinceLand < T.float.landS * 3 ? hit * Math.exp(-sinceLand / (T.float.landS / 2)) * Math.sin(Math.min(Math.PI / 2, (sinceLand / T.float.landS) * 6)) : 0
  const bob = T.float.bob * (1 - x) * Math.sin(2 * Math.PI * T.float.bobHz * clock)
  undertowLive.float = air ? T.float.height + 0.15 : T.float.height - T.float.squat * x - T.float.landDip * dip + bob
  undertowLive.squeeze = air ? -0.6 : clamp(0.25 * x + 0.8 * dip + 0.5 * wall + 0.6 * lip, -1, 1)
  undertowLive.speed = speed
  undertowLive.top = top
  undertowLive.wall = clamp(wall, 0, 1)
  undertowLive.lip = clamp(lip, 0, 1)
  undertowLive.air = air
  undertowLive.clock = clock
}

/** Everything back at rest (getting out). */
export function hoverReset(): void {
  hover.lagYaw = 0; hover.yawAdd = 0
  hoverKeys.left = false; hoverKeys.right = false; hoverKeys.both = false; hoverKeys.up = false; hoverKeys.release = false
  undertowLive.brakeL = 0; undertowLive.brakeR = 0; undertowLive.noseYaw = 0; undertowLive.turn = 0; undertowLive.slide = 0; undertowLive.lip = 0; undertowLive.wall = 0
  undertowLive.squeeze = 0; undertowLive.float = T.float.height; undertowLive.air = false
  undertowLive.impact = 0; undertowLive.scrape = 0; undertowLive.scrapeSide = 0
  techniqueReset()
}
