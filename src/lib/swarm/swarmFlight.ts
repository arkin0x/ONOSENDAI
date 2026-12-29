/**
 * swarmFlight.ts - one missile's flight, fixed at launch (DESIGN-2026-12-16
 * §2.1 and §2.2, with the owner's 12-16 additions: a little chaos in the
 * trajectory, never in the timing).
 *
 * Each missile flies one cubic Bezier curve, P0 (its launcher) to P3 (its
 * target):
 * - P1 = P0 + S·s: the sweep out of the pack. S = D × sweep, clamped to 3 to
 *   12 cells; s = normalize(-0.5 F + cos φ R + sin φ U + 0.25 U), φ round the
 *   look, drawn on the missile's own side SIDE_BIAS of the time, so the swarm
 *   opens like a flower from both shoulders with a few crossing over;
 * - P2 = T + 0.35 (P1 - T) + j: the approach, each turning in from its own
 *   side, j square to the line from launcher to target (the axis);
 * - and two motions the shader adds (scene/SwarmFx.tsx): a wobble that grows
 *   through the middle of the flight and is gone at the hit, and now and then
 *   a late course correction, a sideways jink that has settled by the end.
 *   Both are square to the axis, and the wobble keeps to one plane per
 *   missile: a snake, never a corkscrew (owner, 2026-12-16 after his preview
 *   test: "little swirlies in looped loops" read as "comically bad").
 *
 * Never a loop: along the axis, P0 is 0, P1 a little behind (the sweep peels
 * back), P2 and P3 ahead and in order, and the jitter, the jink and the
 * wobble are all square to the axis, so the progress toward the target falls
 * once, through the sweep, and from there only rises (one turn, no loop;
 * swarmFlight.test.ts samples it).
 *
 * The timing is mechanical (owner, 2026-12-16: "the timing to feel really
 * consistent and mechanical, but the trajectory ... a little chaotic and
 * wobbly"): the flight time is the formula's own, 0.3 s + D / 45 per second
 * (owner, 2026-12-17: "lets bump flight time down to 0.3"; it was 0.55),
 * clamped to 0.7 to 2.0 s, with no random term; the curve is read at
 * u = (t / t_f)^1.35. Every random number comes from the missile's own seed.
 *
 * Reduced motion: no sweep (P1 = P0 + 2 F), no approach jitter, no wobble, no
 * roll, no correction.
 *
 * The packed layout (PATH_FLOATS per missile, eight vec4s, one row of the
 * scene's data texture): P0 and the launch time; P1 and t_f; P2 and the seed;
 * P3 and the side; the correction vector and the wobble amplitude; the dash's
 * end and its time (setDash: P3 and 0 until a missile flies on); its own whip
 * (the exponent) and wobble growth, so a profile switched while it flies
 * (lib/swarm/swarmProfiles.ts) never bends it; the ship's way and speed it
 * carries as it leaves (carry) and the seat's tube it left plus one (0 for none); before them how far the seat's
 * launchers were swung out as it left (0 to 1, lib/ships/brawler/splay.ts).
 *
 * The sweep's floor (SWEEP_MIN) shrinks with a sweep under the 12-16 default,
 * so a narrow profile (FOCUS, owner 2026-12-18: "very narrow and directed")
 * flies nearly straight; at the default and above it is as it was.
 *
 * Pure: no store, no three.
 */

import { seeded } from './swarmRules'

export type Vec3 = [number, number, number]

/** The trajectory's tunables. The preview's sliders change them (lib/swarm/swarmTuning.ts); nothing else does. */
export interface FlightTuning {
  /** Sweep length as a share of the distance (S = D × sweep, clamped to 3 to 12 cells). */
  sweep: number
  /** How often φ is drawn on the missile's own side. */
  sideBias: number
  /** The curve is read at u = s^exponent: a lazy peel-off, then a whip. */
  exponent: number
  /** Flight time's base, s (t_f = base + D / speed). */
  flightBase: number
  /** Cells a second added to the flight time per distance (t_f = base + D / speed). */
  speed: number
  /** Wobble, cells, at its widest. */
  wobble: number
  /** Chaos: how far φ strays from its side's centre (0 none, 1 the whole half circle). */
  angleChaos: number
  /** Chaos: the sweep's length varies by up to this share either way. */
  lengthChaos: number
  /** Chaos: approach jitter, as a share of D (DESIGN 0.1). */
  approach: number
  /** Chaos: how much the wobble swells through the middle of the flight. */
  wobbleGrowth: number
  /** Chaos: the share of missiles that make a late course correction. */
  correction: number
}

/** The defaults (owner, 2026-12-16 after his preview test: half as wild; wobble, approach jitter and jink halved). */
export const DEFAULT_TUNING: Readonly<FlightTuning> = {
  sweep: 0.3, sideBias: 0.8, exponent: 1.35, flightBase: 0.3, speed: 45, wobble: 0.03,
  angleChaos: 0.55, lengthChaos: 0.35, approach: 0.06, wobbleGrowth: 2.5, correction: 0.3,
}

/** The late correction's jink at its largest: this share of the distance, at most JINK_MAX cells (halved 12-16). */
export const JINK_SHARE = 0.05
export const JINK_MAX = 1.25

/** Floats a missile's path takes in the data texture: five vec4s. */
export const PATH_FLOATS = 32
/** A sweep's length, clamped (DESIGN §2.2). */
export const SWEEP_MIN = 3
export const SWEEP_MAX = 12
/** Flight time's bounds, s. */
export const FLIGHT_MIN_S = 0.7
export const FLIGHT_MAX_S = 2.0

/** The flight time for a distance, s: the formula's own value, never random (owner, 2026-12-16). */
export function flightTime(distance: number, t: Pick<FlightTuning, 'flightBase' | 'speed'> = DEFAULT_TUNING): number {
  return Math.min(FLIGHT_MAX_S, Math.max(FLIGHT_MIN_S, t.flightBase + distance / Math.max(1, t.speed)))
}

/** The launch frame: the look forward (F), right (R) and world up (U), all unit; V is up square to the look (R × F). */
export interface Frame { F: Vec3; R: Vec3; U: Vec3; V: Vec3 }

const norm = (v: number[]): number[] => { const l = Math.hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; return v }

/** The frame from a look direction: R = F × U, falling back to +X when looking straight up or down. */
export function frameOf(look: readonly number[]): Frame {
  const F = norm([look[0], look[1], look[2]]) as Vec3
  const U: Vec3 = [0, 1, 0]
  let R = [F[1] * U[2] - F[2] * U[1], F[2] * U[0] - F[0] * U[2], F[0] * U[1] - F[1] * U[0]]
  if (Math.hypot(R[0], R[1], R[2]) < 1e-3) R = [1, 0, 0]
  norm(R)
  const V = norm([R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]]) as Vec3
  return { F, R: R as Vec3, U, V }
}

/** The two launchers (DESIGN §2.1), from the eye: just behind it and beside it, a little low, so missiles enter the view from its edges. */
export function launcherAt(eye: readonly number[], f: Frame, side: 1 | -1, out: Vec3): Vec3 {
  for (let a = 0; a < 3; a++) out[a] = eye[a] - 0.3 * f.U[a] - 0.45 * f.F[a] + side * 0.55 * f.R[a]
  return out
}

/**
 * One missile's path, written into `out` at `at` (PATH_FLOATS floats): from the launcher `p0` (side 1 right, -1 left)
 * to the target `p3`, launched at `launchS` (the scene's clock, s), with its seed. Returns its flight time, s.
 * `lead`: cells it first flies straight along the look before it turns for the target, its sweep mostly given up, or
 * 'sweep': the sweep's own length (the pod's peel-back, chaos and all). `leadDir` (unit): the way that first straight
 * goes in place of the look (the way the Brawler's tube points), and none of the sweep's own way, so the missile
 * leaves along its tube (round 9: its tubes flipped up, back and out, so it peels back as the pod's do).
 */
export function planFlight(out: Float32Array, at: number, o: { p0: readonly number[]; p3: readonly number[]; frame: Frame; side: 1 | -1; launchS: number; seed: number; reduced?: boolean; tuning?: FlightTuning; lead?: number | 'sweep'; leadDir?: readonly number[]; carry?: readonly number[]; tube?: number; splay?: number }): number {
  const tun = o.tuning ?? DEFAULT_TUNING
  const rand = seeded(o.seed)
  const { F, R, U } = o.frame
  const p0 = o.p0, p3 = o.p3
  const D = Math.hypot(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2])
  const tf = flightTime(D, tun)
  const p1 = [0, 0, 0], p2 = [0, 0, 0], jink = [0, 0, 0]
  let wobble = tun.wobble
  if (o.reduced) {
    const L = o.leadDir ?? F
    for (let a = 0; a < 3; a++) p1[a] = p0[a] + 2 * L[a]
    for (let a = 0; a < 3; a++) p2[a] = p3[a] + 0.35 * (p1[a] - p3[a])
    wobble = 0
  } else {
    // φ round the look: on the missile's own side (its launcher's) SIDE_BIAS of the time, strayed from that side's
    // centre by the angle chaos; the rest cross over.
    const own = rand() < tun.sideBias ? o.side : -o.side
    const centre = own > 0 ? 0 : Math.PI
    const phi = centre + (rand() * 2 - 1) * (Math.PI / 2) * Math.min(1, Math.max(0, tun.angleChaos) + 0.25)
    const floor = SWEEP_MIN * Math.min(1, Math.max(0, tun.sweep) / DEFAULT_TUNING.sweep)
    const len = Math.min(SWEEP_MAX, Math.max(floor, D * tun.sweep)) * (1 + (rand() * 2 - 1) * tun.lengthChaos)
    const s = norm([
      -0.5 * F[0] + Math.cos(phi) * R[0] + Math.sin(phi) * U[0] + 0.25 * U[0],
      -0.5 * F[1] + Math.cos(phi) * R[1] + Math.sin(phi) * U[1] + 0.25 * U[1],
      -0.5 * F[2] + Math.cos(phi) * R[2] + Math.sin(phi) * U[2] + 0.25 * U[2],
    ])
    for (let a = 0; a < 3; a++) p1[a] = p0[a] + len * s[a]
    // Fired along the flight line: straight ahead first, with a fifth of the sweep left so no two fly the same line.
    const lead = o.lead === 'sweep' ? len : o.lead
    if (lead !== undefined && lead > 0) {
      const L = o.leadDir ?? F, sweep = o.leadDir ? 0 : 0.2 * len
      for (let a = 0; a < 3; a++) p1[a] = p0[a] + lead * L[a] + sweep * s[a]
    }
    // Never past half way along the axis (launcher to target): a sweep longer than a near target is far would carry
    // the missile beyond it and back, a turn back on itself.
    const axis = norm([p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]])
    const ahead = (p1[0] - p0[0]) * axis[0] + (p1[1] - p0[1]) * axis[1] + (p1[2] - p0[2]) * axis[2]
    if (ahead > 0.5 * D) for (let a = 0; a < 3; a++) p1[a] -= (ahead - 0.5 * D) * axis[a]
    // The approach jitter: square to the axis, up to `approach` of D, so it never sets the missile back along its way.
    const j = perpendicular(axis, rand, D * tun.approach * Math.sqrt(rand()))
    for (let a = 0; a < 3; a++) p2[a] = p3[a] + 0.35 * (p1[a] - p3[a]) + j[a]
    // Now and then a late course correction: a sideways jink, square to the axis, up to JINK_SHARE of D.
    if (rand() < tun.correction) {
      const k = perpendicular(axis, rand, Math.min(JINK_MAX, D * JINK_SHARE) * (0.5 + 0.5 * rand()))
      jink[0] = k[0]; jink[1] = k[1]; jink[2] = k[2]
    }
  }
  const seed01 = (o.seed % 100003) / 100003
  out.set([p0[0], p0[1], p0[2], o.launchS, p1[0], p1[1], p1[2], tf, p2[0], p2[1], p2[2], seed01, p3[0], p3[1], p3[2], o.side, jink[0], jink[1], jink[2], wobble, p3[0], p3[1], p3[2], 0, tun.exponent, o.reduced ? 0 : tun.wobbleGrowth, o.lead === 'sweep' || (o.lead !== undefined && o.lead > 0) ? 1 : 0, o.splay !== undefined && Number.isFinite(o.splay) ? Math.min(1, Math.max(0, o.splay)) : 0, ...carried(o.carry), o.tube !== undefined && o.tube >= 0 ? Math.floor(o.tube) + 1 : 0], at)
  return tf
}

/** The longest a missile's dash on past its target may take, s: flown on far, it goes faster rather than late. */
export const DASH_MAX_S = 0.15

/**
 * How long a missile takes to fly on `distance` cells past the end of its curve (owner, 2026-12-18, the fly-on): at the
 * speed it arrives with (the curve's end, 3 |P3 - P2| x exponent / t_f, cells a second), no longer than DASH_MAX_S.
 */
export function dashTime(p: Float32Array, at: number, distance: number, exponent: number = p[at + 24] || DEFAULT_TUNING.exponent, late = 0): number {
  if (!(distance > 0)) return 0
  const tf = Math.max(1e-3, p[at + 7])
  const end = Math.max(1e-3, 3 * Math.hypot(p[at + 12] - p[at + 8], p[at + 13] - p[at + 9], p[at + 14] - p[at + 10]) * exponent / tf)
  const even = distance / end
  let ext = Math.min(DASH_MAX_S, even)
  // Said `late` s after the curve's end, while the missile already flew on at its arriving speed (posAt): the dash gains
  // its speed gently enough that where it is drawn now moves by no more than DASH_SNAP cells.
  const d = Number.isFinite(late) ? Math.max(0, late) : 0
  if (d > 0 && ext < even) {
    const a = DASH_SNAP, b = end * d * d, c = distance * d * d
    ext = Math.max(ext, (-b + Math.sqrt(b * b + 4 * a * c)) / (2 * a))
  }
  return Math.min(even, ext)
}

/** The most a dash said late may move where the missile is drawn, cells (dashTime). */
export const DASH_SNAP = 0.1

/** A dash past the curve's end: straight on from P3 to `to` over `ext` s, the impact there at its end (scene/SwarmFx.tsx). */
export function setDash(p: Float32Array, at: number, to: readonly number[], ext: number): void {
  p[at + 20] = to[0]; p[at + 21] = to[1]; p[at + 22] = to[2]; p[at + 23] = Math.max(0, ext)
}

/**
 * How long past its curve's end a missile flies on along the way it arrives while the app has not yet said whether it
 * strikes there or dashes on, s (owner, 2026-12-29: "some of the missiles seem to jump after they exit the launcher";
 * the app's word comes on a timer, often a frame or more late, and the missile used to vanish at the curve's end and
 * come back further along its dash, at the dash's own speed). Then it is gone.
 */
export const DASH_WAIT_S = 0.1

/** The missile struck at its curve's end (no dash): it is drawn no further (p[at + 23] < 0). */
export function settle(p: Float32Array, at: number): void {
  p[at + 20] = p[at + 12]; p[at + 21] = p[at + 13]; p[at + 22] = p[at + 14]; p[at + 23] = -1
}

/** The flight's end, s after launch: the curve's once struck there, the dash's, or DASH_WAIT_S on while not yet known. */
export function endOf(p: Float32Array, at: number): number {
  const ext = p[at + 23]
  return p[at + 7] + (ext > 0 ? ext : ext < 0 ? 0 : DASH_WAIT_S)
}

/**
 * Where the missile is drawn `t` s after launch, wobble included (scene/SwarmFx.tsx posAt, the same sums), into `out`:
 * on the curve, the seat's carry given up by its end (carryTime); then on along the way it arrives at the speed it
 * arrives with (3 |P3 - P2| x exponent / t_f), through a dash gaining speed so it ends where it strikes. Continuous in
 * place and in speed at the curve's end.
 */
export function posAt(p: Float32Array, at: number, t: number, out: number[]): number[] {
  const tf = p[at + 7], ex = Math.max(0.1, p[at + 24] || DEFAULT_TUNING.exponent)
  if (t <= tf) {
    const u = pathU(t, tf, ex), v = 1 - u, c = Math.max(t, 0) * v * v
    drawnPoint(p, at, u, p[at + 25], out)
    for (let a = 0; a < 3; a++) out[a] += p[at + 28 + a] * c
    return out
  }
  const d = [p[at + 12] - p[at + 8], p[at + 13] - p[at + 9], p[at + 14] - p[at + 10]]
  const len = Math.hypot(d[0], d[1], d[2]), tau = t - tf
  const v = (3 * len * ex) / Math.max(tf, 1e-3)
  const ext = p[at + 23]
  if (ext > 0) {
    const to = [p[at + 20] - p[at + 12], p[at + 21] - p[at + 13], p[at + 22] - p[at + 14]]
    const D = Math.hypot(to[0], to[1], to[2]), x = Math.min(tau, ext), k = x / ext
    const s = v * x + Math.max(0, D - v * ext) * k * k
    for (let a = 0; a < 3; a++) out[a] = p[at + 12 + a] + (to[a] / Math.max(D, 1e-6)) * s
    return out
  }
  for (let a = 0; a < 3; a++) out[a] = p[at + 12 + a] + (d[a] / Math.max(len, 1e-6)) * v * tau
  return out
}

/** Where the missile strikes: the dash's end (P3 itself until it flies on). */
export function impactOf(p: Float32Array, at: number, out: number[]): number[] {
  out[0] = p[at + 20]; out[1] = p[at + 21]; out[2] = p[at + 22]
  return out
}

/** A random vector square to the unit `dir`, of length `len`. */
function perpendicular(dir: readonly number[], rand: () => number, len: number): number[] {
  const a = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
  const u = norm([dir[1] * a[2] - dir[2] * a[1], dir[2] * a[0] - dir[0] * a[2], dir[0] * a[1] - dir[1] * a[0]])
  const v = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]]
  const th = rand() * Math.PI * 2
  return [(u[0] * Math.cos(th) + v[0] * Math.sin(th)) * len, (u[1] * Math.cos(th) + v[1] * Math.sin(th)) * len, (u[2] * Math.cos(th) + v[2] * Math.sin(th)) * len]
}

/** The curve's point at u (0 to 1), without the shader's wobble, into `out`: as the shader reads it, jink included. */
export function pathPoint(p: Float32Array, at: number, u: number, out: number[]): number[] {
  const v = 1 - u
  const b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u
  const bump = smooth(0.45, 0.65, u) * (1 - smooth(0.8, 1, u))
  for (let a = 0; a < 3; a++) out[a] = b0 * p[at + a] + b1 * p[at + 4 + a] + b2 * p[at + 8 + a] + b3 * p[at + 12 + a] + bump * p[at + 16 + a]
  return out
}

/** The wobble's waves over the flight (u 0 to 1), in radians of its sine: about two and a half side to side. */
export const WOBBLE_WAVES = 15

/**
 * The point the shader draws at u (scene/SwarmFx.tsx pathPos), wobble included, into `out`: the curve and its jink
 * (pathPoint), and the wobble, in the one plane square to the axis that the missile's seed picks. Kept in step with
 * the shader by hand; the tests read it.
 */
export function drawnPoint(p: Float32Array, at: number, u: number, growth: number, out: number[]): number[] {
  pathPoint(p, at, u, out)
  const ax = norm([p[at + 12] - p[at] + 1e-4, p[at + 13] - p[at + 1] + 1e-4, p[at + 14] - p[at + 2] + 1e-4])
  const a = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
  const o1 = norm([ax[1] * a[2] - ax[2] * a[1], ax[2] * a[0] - ax[0] * a[2], ax[0] * a[1] - ax[1] * a[0]])
  const o2 = [ax[1] * o1[2] - ax[2] * o1[1], ax[2] * o1[0] - ax[0] * o1[2], ax[0] * o1[1] - ax[1] * o1[0]]
  const seed = p[at + 11], th = seed * 6.2832
  const env = Math.sin(Math.PI * u) * (1 + growth * smooth(0.15, 0.6, u)) * (1 - smooth(0.82, 1, u))
  const w = p[at + 19] * env * Math.sin(u * WOBBLE_WAVES + seed * 40)
  for (let k = 0; k < 3; k++) out[k] += w * (Math.cos(th) * o1[k] + Math.sin(th) * o2[k])
  return out
}

/** u at a time since launch, s: (t / t_f)^exponent, held between 0 and 1. */
export function pathU(tSince: number, tf: number, exponent: number = DEFAULT_TUNING.exponent): number {
  return Math.pow(Math.min(1, Math.max(0, tSince / tf)), exponent)
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** The direction the missile arrives along (the tangent at the hit), unit, into `out`. */
export function arrival(p: Float32Array, at: number, out: number[]): number[] {
  out[0] = p[at + 12] - p[at + 8]; out[1] = p[at + 13] - p[at + 9]; out[2] = p[at + 14] - p[at + 10]
  return norm(out)
}

/** The most a missile carries of the ship it leaves, cells a second. */
export const CARRY_MAX = 64

/** A carry, cells a second: finite and at most CARRY_MAX, else none. */
function carried(c: readonly number[] | undefined): [number, number, number] {
  if (!c || !c.every((x) => Number.isFinite(x))) return [0, 0, 0]
  const l = Math.hypot(c[0], c[1], c[2])
  const k = l > CARRY_MAX ? CARRY_MAX / l : 1
  return [c[0] * k, c[1] * k, c[2] * k]
}

/**
 * How far the ship's motion has carried a missile `t` s after it left, as seconds of that motion (owner, 2026-12-28,
 * from the seat: "missiles are still behind the swarm pod tubes during launch"): a missile from a moving seat leaves
 * at the ship's own speed, so it slides out of its tube ahead of the ship rather than falling back into it, and gives
 * that up as it flies (all of it gone at the curve's end, u 1), so it still strikes its target. In step with the
 * shader's (scene/SwarmFx.tsx posAt).
 */
export function carryTime(t: number, u: number): number {
  if (!(t > 0)) return 0
  const v = 1 - Math.min(1, Math.max(0, u))
  return t * v * v
}
