/**
 * pieces.ts - the track kit's road pieces (onosendai/cyber-hornet-2026-12-29/track-kit/TRACK-KIT.md, ported from its
 * sandbox/track.js): each one section swept along a path, as data. LOCAL ONLY: nothing here is published, and the kit
 * has no published form yet (the LANE spec PR comes first: TRACK-KIT-BRIEF.md "A test course to ride").
 *
 * Piece space: travel is -Z, up +Y, right +X, the entry connector's middle at the origin, a unit a gibson.
 *
 * | Part | What |
 * |---|---|
 * | the path | a turtle (lengths with a yaw or a pitch over each) or a function of t from 0 to 1; resampled to a frame every 2 g: a point, the way it runs (T), its up (U) and its right (R) |
 * | the section | a slab 24 wide and 2 thick: flat for `aL` + `aR`, each edge curling up by `rL`/`rR` through `tL`/`tR` degrees for `lL`/`lR` more (a wall, a pipe, a tunnel), round at its very edge |
 * | bank, shift | the deck rolled about the path (a bank, a twist), or the line moved sideways without turning the frame (an S-bend, a loop's side step) |
 * | ends | both ends are the one connector, unless the piece has an open end (a kicker's lip, a landing's mouth) |
 * | the lane | down the middle of the deck (TRACK-KIT section 6); a lane may carry its own strength over the vehicle's (owner's ruling, 2026-12-29), which no piece here uses yet |
 *
 * The show-off pieces (round 1 and the glass of round 2b), and the pieces of several parts (the Braid, the Drop, the
 * Island), are in lib/track/showoff.ts. The split and the ring pieces are not ported.
 */

import { Matrix4, Quaternion, Vector3 } from 'three'

export const DEG = Math.PI / 180
/** One frame every this many gibsons along a path. */
export const FRAME_STEP = 2

const sm = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x) }
const sm2 = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10) }
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x))

/** The section at one place along a piece, in the rider's frame: L is the rider's left. */
export interface Section {
  /** The flat deck, from the middle to its left and right edges. */
  aL: number
  aR: number
  /** How far each edge curls on past the flat (0: none), along the surface. */
  lL: number
  lR: number
  /** The curl's radius, and how far round it turns, degrees. */
  rL: number
  rR: number
  tL: number
  tR: number
  /** How thick the slab is: a blade under 1.5 is an open edge you fly off, never one you wrap round. */
  th: number
}

export const SECTION: Readonly<Section> = { aL: 11, aR: 11, lL: 0, lR: 0, rL: 12, rR: 12, tL: 90, tR: 90, th: 2 }
const SEC_KEYS = ['aL', 'aR', 'lL', 'lR', 'rL', 'rR', 'tL', 'tR', 'th'] as const
export const SEC_N = SEC_KEYS.length

export type PathSpec =
  | { kind: 'turtle'; segs: ReadonlyArray<{ len: number; yaw?: number; pitch?: number }> }
  | { kind: 'func'; f: (t: number) => readonly [number, number, number]; up?: (t: number, p: Vector3) => Vector3 }

export type Strip = 'boost' | 'pace'
export interface PieceDef {
  id: string
  name: string
  path: PathSpec
  /** The line moved to the right (+) by this, without turning the frame. */
  shift?: (s: number, L: number) => number
  /** The deck rolled about the path, degrees (positive: the right edge goes down). */
  bank?: (s: number, L: number) => number
  /** The section along it; `p` is the frame's point in piece space (a part whose frames are not even in z reads z back from it). */
  sec?: (s: number, L: number, p: Vector3) => Partial<Section>
  /** Which ends are connectors: both (left out), only the entry (a kicker: its exit is a lip), only the exit (a landing's mouth). */
  ends?: 'entry' | 'exit'
  kicker?: boolean
  landing?: boolean
  strip?: Strip
  gate?: 'start' | 'check'
  /** Dashed lines up the walls: on the left, the right or both. */
  wallLines?: 'L' | 'R' | 'LR'
  tunnel?: boolean
  /**
   * The lane's own strength over the vehicle's (TRACK-KIT section 6, ruled 2026-12-29: a rollercoaster piece), and a
   * side with no edge (`open`: the owner's ruling, 2026-12-31, a half-width of null): the surface carries on round
   * there, with no lip and no rail (the Brink rolls over its right edge).
   */
  lane?: { strength?: number; open?: 'L' | 'R' | 'LR' }
  /** Glass (the show-off pieces, round 2b): how far open into a barrel the road is at `s`, 0 to 1; glass past GLASS_FROM. */
  open?: (s: number, L: number) => number
  /** Glass the whole way (the Pane). */
  glassAll?: boolean
  /** Both faces are roads with their own lane: the top and the underside (the Pane). */
  twoFace?: boolean
  /** More dashed lane lines across a wide deck, gibsons from the middle (the Saucer). */
  lanesAt?: readonly number[]
  /** A hot ring round the open end you fly off (the Drop). */
  lipRing?: boolean
  /** A dark glass column the road winds round (the Pillar Wrap): its axis this far forward, its radius and its top. */
  column?: { z: number; r: number; top: number }
  /**
   * A piece of the GLASS TUBES set (lib/track/glassTubes.ts): all glass, both faces drawn, its ends the set's one ring
   * connector. `entry` and `exit` say which side of the glass each end lays its line on ('in' the floor, left out;
   * 'out' the crown; 'road' the Hornet's road, the adapter's narrow end), `faces` which faces are ridden (the lane's
   * dashes drawn there).
   */
  glassTube?: { faces: 'in' | 'out' | 'both' | 'switch'; entry?: 'in' | 'out' | 'road'; exit?: 'in' | 'out' | 'road' }
  /** Over a glass piece's thick lip you wrap onto its other face (the set's open pieces), instead of flying off. */
  wrap?: boolean
}

/** A glass piece's road turns to glass once it is this far open into a barrel (round2b.js GLASS_FROM). */
export const GLASS_FROM = 0.3
/** Whether a piece's road is glass at `s`. */
export const glassAt = (def: PieceDef, s: number, L: number): boolean => !!def.glassAll || (def.open ? def.open(s, L) > GLASS_FROM : !!def.glassTube)

export const bankEase = (deg: number, frac = 0.25) => (s: number, L: number): number => deg * sm2(Math.min(s / (L * frac), (L - s) / (L * frac)))
export const grow = (len: number) => (s: number, L: number): number => sm2(Math.min(s / len, (L - s) / len))
export const ST = (len: number): PathSpec => ({ kind: 'turtle', segs: [{ len }] })
export const ARC = (R: number, deg: number): PathSpec => ({ kind: 'turtle', segs: [{ len: R * Math.abs(deg) * DEG, yaw: deg }] })
const WALL_L = (12 * Math.PI) / 2 + 12
const PIPE_L = (16 * Math.PI) / 2 + 6
const TUN_R = 10
/**
 * A tunnel's curl: half a turn of radius TUN_R up its side, then exactly the flat's half width across the roof, so the
 * two edges meet at the roof's middle, at one point with one normal: a closed section is one loop of road (owner,
 * 2026-12-31: "I whip around the seam because the two sides aren't actually connected"). It overlapped by 0.4 g a side,
 * so going over the top threw you back 0.8 g. Use closedCurl for any section closed overhead (the barrels to come).
 */
export const closedCurl = (r: number, halfFlat: number): number => r * Math.PI + halfFlat
export const TUNNEL_CURL = closedCurl(TUN_R, 11)

/** The kit's road pieces (TRACK-KIT section 2), left-hand; the right-hand twin is the same piece mirrored. */
export const PIECES: readonly PieceDef[] = [
  { id: 'ST-64', name: 'STRAIGHT 64', path: ST(64) },
  { id: 'ST-128', name: 'STRAIGHT 128', path: ST(128) },
  { id: 'ST-256', name: 'STRAIGHT 256', path: ST(256) },
  { id: 'ST-512', name: 'STRAIGHT 512', path: ST(512) },
  { id: 'CV-32-180', name: 'HAIRPIN 32', path: ARC(32, 180) },
  { id: 'CV-64-90', name: 'CURVE 64', path: ARC(64, 90) },
  { id: 'CV-128-45', name: 'CURVE 128 / 45', path: ARC(128, 45) },
  { id: 'CV-128-90', name: 'CURVE 128', path: ARC(128, 90) },
  { id: 'CV-256-45', name: 'SWEEPER 256 / 45', path: ARC(256, 45) },
  { id: 'BK-64-180', name: 'BOWL 64', path: ARC(64, 180), bank: bankEase(45, 0.2) },
  { id: 'BK-128-90', name: 'BANK 128', path: ARC(128, 90), bank: bankEase(60, 0.3) },
  { id: 'BK-256-90', name: 'BANK 256', path: ARC(256, 90), bank: bankEase(45, 0.25) },
  { id: 'SB-32', name: 'S-BEND 32', path: ST(256), shift: (s, L) => -32 * sm2(s / L) },
  { id: 'SB-96', name: 'S-BEND 96', path: ST(384), shift: (s, L) => -96 * sm2(s / L), bank: (s, L) => 14 * Math.sin((2 * Math.PI * s) / L) },
  { id: 'RAMP-32', name: 'RAMP 32', path: { kind: 'func', f: (t) => [0, 32 * sm2(t), 256 * t] } },
  { id: 'KICK-10', name: 'KICKER 10', ends: 'entry', kicker: true, path: { kind: 'func', f: (t) => [0, 5.64 * t * t, 64 * t] }, sec: (s, L) => ({ th: 2 - 1.75 * sm(s / L) }) },
  { id: 'KICK-20', name: 'KICKER 20', ends: 'entry', kicker: true, path: { kind: 'func', f: (t) => [0, 17.47 * t * t, 96 * t] }, sec: (s, L) => ({ th: 2 - 1.75 * sm(s / L) }) },
  { id: 'LAND-FLAT', name: 'LANDING, FLAT', ends: 'exit', landing: true, path: ST(176), sec: (s) => { const w = 8 * (1 - sm(s / 96)); return { aL: 11 + w, aR: 11 + w, th: 0.25 + 1.75 * sm(s / 24) } } },
  { id: 'LAND-SLOPE', name: 'LANDING, SLOPE', ends: 'exit', landing: true, path: { kind: 'func', f: (t) => [0, -44 * (1 - (1 - t) * (1 - t)), 384 * t] }, sec: (s) => { const w = 8 * (1 - sm(s / 160)); return { aL: 11 + w, aR: 11 + w, th: 0.25 + 1.75 * sm(s / 24) } } },
  { id: 'LOOP-48', name: 'LOOP 48', path: { kind: 'turtle', segs: [{ len: 2 * Math.PI * 48, pitch: 360 }] }, shift: (s, L) => 32 * sm(s / L) },
  { id: 'LOOP-96', name: 'LOOP 96', path: { kind: 'turtle', segs: [{ len: 2 * Math.PI * 96, pitch: 360 }] }, shift: (s, L) => 32 * sm(s / L) },
  { id: 'TWIST-90', name: 'TWIST 90', path: ST(128), bank: (s, L) => 90 * sm2(s / L) },
  { id: 'TWIST-180', name: 'TWIST 180', path: ST(128), bank: (s, L) => 180 * sm2(s / L) },
  { id: 'TWIST-360', name: 'TWIST 360', path: ST(256), bank: (s, L) => 360 * sm2(s / L) },
  { id: 'CORK', name: 'CORKSCREW', path: { kind: 'func', f: (t) => { const a = 2 * Math.PI * sm2(t); return [-24 * Math.sin(a), 24 * (1 - Math.cos(a)), 384 * t] }, up: (_t, p) => new Vector3(-p.x, 24 - p.y, 0).normalize() } },
  { id: 'WALL', name: 'WALL RIDE', path: ST(384), sec: (s, L) => ({ lL: WALL_L * grow(72)(s, L) }), wallLines: 'L' },
  { id: 'PIPE', name: 'HALF-PIPE', path: ST(384), sec: (s, L) => ({ rL: 16, rR: 16, lL: PIPE_L * grow(72)(s, L), lR: PIPE_L * grow(72)(s, L) }), wallLines: 'LR' },
  { id: 'TUN', name: 'TUNNEL', path: ST(384), tunnel: true, wallLines: 'LR', sec: (s, L) => ({ rL: TUN_R, rR: TUN_R, tL: 180, tR: 180, lL: TUNNEL_CURL * grow(96)(s, L), lR: TUNNEL_CURL * grow(96)(s, L) }) },
  { id: 'TUN-BEND', name: 'TUNNEL BEND', path: ARC(128, 90), tunnel: true, wallLines: 'LR', sec: (s, L) => ({ rL: TUN_R, rR: TUN_R, tL: 180, tR: 180, lL: TUNNEL_CURL * grow(56)(s, L), lR: TUNNEL_CURL * grow(56)(s, L) }) },
  { id: 'BOOST', name: 'BOOST STRIP', path: ST(128), strip: 'boost' },
  { id: 'PACE', name: 'PACE STRIP', path: ST(128), strip: 'pace' },
  { id: 'GATE', name: 'START / FINISH GATE', path: ST(128), gate: 'start' },
  { id: 'CHECK', name: 'CHECKPOINT', path: ST(64), gate: 'check' },
]

const byId = new Map<string, PieceDef>(PIECES.map((p) => [p.id, p]))
export function pieceDef(id: string): PieceDef {
  const d = byId.get(id)
  if (!d) throw new Error(`no track piece ${id}`)
  return d
}
/** More road pieces (or the parts of a piece of several parts, lib/track/showoff.ts) into the kit. */
export function addPieces(defs: readonly PieceDef[]): void {
  for (const d of defs) if (!byId.has(d.id)) byId.set(d.id, d)
}
export const hasPiece = (id: string): boolean => byId.has(id)

/** Where along the start gate its lit line is, and along a checkpoint its ring (TRACK-KIT section 4). */
export const GATE_LINE_S = 61.2
export const CHECK_LINE_S = 32

// ---------------------------------------------------------------- paths

interface RawFrame { p: Vector3; T: Vector3; U: Vector3 }

/** Turtle path: half turn, step, half turn, so an arc is exact. */
function turtle(segs: ReadonlyArray<{ len: number; yaw?: number; pitch?: number }>): RawFrame[] {
  const raw: RawFrame[] = []
  const p = new Vector3(), T = new Vector3(0, 0, -1), U = new Vector3(0, 1, 0), R = new Vector3()
  raw.push({ p: p.clone(), T: T.clone(), U: U.clone() })
  for (const sg of segs) {
    const n = Math.max(1, Math.round(sg.len / 0.5)), h = sg.len / n
    const dy = ((sg.yaw ?? 0) * DEG) / n, dp = ((sg.pitch ?? 0) * DEG) / n
    const turn = (k: number): void => {
      if (dy) T.applyAxisAngle(U, dy * k)
      if (dp) { R.crossVectors(T, U).normalize(); T.applyAxisAngle(R, dp * k); U.applyAxisAngle(R, dp * k) }
    }
    for (let i = 0; i < n; i++) {
      turn(0.5); p.addScaledVector(T, h); turn(0.5)
      T.normalize(); U.normalize()
      raw.push({ p: p.clone(), T: T.clone(), U: U.clone() })
    }
  }
  return raw
}

/** Function path: f(t) is [right, up, forward]; up(t) a vector the frame's up leans toward (else +Y). */
function funcPath(f: (t: number) => readonly [number, number, number], upFn?: (t: number, p: Vector3) => Vector3): RawFrame[] {
  const N = 1200, raw: RawFrame[] = []
  const P = (t: number): Vector3 => { const [x, y, z] = f(t); return new Vector3(x, y, -z) }
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = P(t)
    const T = P(Math.min(1, t + 1e-4)).sub(P(Math.max(0, t - 1e-4))).normalize()
    const up = upFn ? upFn(t, p) : new Vector3(0, 1, 0)
    const U = up.clone().addScaledVector(T, -up.dot(T)).normalize()
    raw.push({ p, T, U })
  }
  return raw
}

/** A frame at a piece's end: a point, the way the line runs there (T) and its up (U), piece space. */
export interface EndFrame { p: Vector3; T: Vector3; U: Vector3 }

/**
 * Where a piece's path ends, worked out in closed form rather than read from its sampled frames (the track builder's
 * sockets, lib/track/builder/: owner, 2027-01-01, "lining up the pieces is the hardest part"): a turtle's arcs exactly
 * (radius len / angle: left turn, or pitch up), a function's point at t = 1 and its way there by a central difference.
 * Before the shift and the bank. Null for a turtle step that both turns and pitches (no piece has one).
 */
function exactPathEnd(path: PathSpec): EndFrame | null {
  if (path.kind === 'func') {
    const P = (t: number): Vector3 => { const [x, y, z] = path.f(t); return new Vector3(x, y, -z) }
    const h = 1e-5, p = P(1)
    const T = P(1 + h).sub(P(1 - h))
    // A function clamped at t = 1 (a smoothstep) has no slope past it: one side alone then.
    if (T.lengthSq() < 1e-24) T.copy(p).sub(P(1 - h))
    T.normalize()
    const up = path.up ? path.up(1, p.clone()) : new Vector3(0, 1, 0)
    const U = up.clone().addScaledVector(T, -up.dot(T)).normalize()
    return { p, T, U }
  }
  const p = new Vector3(), T = new Vector3(0, 0, -1), U = new Vector3(0, 1, 0), R = new Vector3(), tmp = new Vector3()
  for (const sg of path.segs) {
    const yaw = (sg.yaw ?? 0) * DEG, pitch = (sg.pitch ?? 0) * DEG
    if (yaw && pitch) return null
    R.crossVectors(T, U).normalize()
    if (!yaw && !pitch) { p.addScaledVector(T, sg.len); continue }
    const a = yaw || pitch, r = sg.len / a
    // Round an arc of radius r: forward r sin a, and toward the turn (left for a yaw, up for a pitch) r (1 - cos a).
    const toward = yaw ? tmp.copy(R).negate() : tmp.copy(U)
    p.addScaledVector(T, r * Math.sin(a)).addScaledVector(toward, r * (1 - Math.cos(a)))
    if (yaw) T.applyAxisAngle(U, a)
    else { T.applyAxisAngle(R, a); U.applyAxisAngle(R, a) }
    T.normalize(); U.normalize()
  }
  return { p, T, U }
}

/**
 * A piece's two ends in closed form (its sockets), piece space: the entry, and the exit with its shift and bank, or
 * null where the path has no closed form. `L` is the path's own length.
 */
export function exactEnds(def: PieceDef, L: number): { entry: EndFrame; exit: EndFrame } | null {
  const end = exactPathEnd(def.path)
  if (!end) return null
  const frame = (f: EndFrame, s: number): EndFrame => {
    const p = f.p.clone(), T = f.T.clone(), U = f.U.clone()
    if (def.shift) p.x += def.shift(s, L)
    const bank = def.bank ? def.bank(s, L) * DEG : 0
    if (bank) { const R = new Vector3().crossVectors(T, U).normalize(); U.multiplyScalar(Math.cos(bank)).addScaledVector(R, -Math.sin(bank)).normalize() }
    return { p: tidyPoint(p), T: tidyWay(T), U: tidyWay(U) }
  }
  let entry: EndFrame = { p: new Vector3(), T: new Vector3(0, 0, -1), U: new Vector3(0, 1, 0) }
  if (def.path.kind === 'func') {
    // A function's entry: its point at t = 0 and its way there (a landing's mouth may start sloped).
    const f = def.path.f
    const P = (t: number): Vector3 => { const [x, y, z] = f(t); return new Vector3(x, y, -z) }
    const p0 = P(0), T0 = P(1e-5).sub(P(-1e-5))
    if (T0.lengthSq() < 1e-24) T0.copy(P(1e-5)).sub(p0)
    T0.normalize()
    const up = def.path.up ? def.path.up(0, p0.clone()) : new Vector3(0, 1, 0)
    entry = { p: p0, T: T0, U: up.clone().addScaledVector(T0, -up.dot(T0)).normalize() }
  }
  return { entry: frame(entry, 0), exit: frame(end, L) }
}

/** A socket's point on the kit's grid where it is within rounding of it (1/1024 g): CURVE 128 ends at 128, not 127.99999999999999. */
const GRID = 1024
const tidyPoint = (p: Vector3): Vector3 => p.set(...(p.toArray().map((v) => { const g = Math.round(v * GRID) / GRID; return Math.abs(v - g) < 1e-7 ? g + 0 : v }) as [number, number, number]))
/** A socket's way or up with rounding taken off the parts that are 0, 1 or the half-diagonal (a 45 degree turn). */
const WAYS = [0, 1, -1, Math.SQRT1_2, -Math.SQRT1_2, 0.5, -0.5]
const tidyWay = (v: Vector3): Vector3 => v.set(...(v.toArray().map((c) => WAYS.find((w) => Math.abs(c - w) < 1e-9) ?? c).map((c) => c + 0) as [number, number, number])).normalize()

/** The most a sampled end may be off its closed form and still be pulled onto it, gibsons and radians. */
const SNAP_G = 0.05
const SNAP_RAD = 1e-3
const qa = new Quaternion(), qb = new Quaternion(), qd = new Quaternion(), qi = new Quaternion(), mb = new Matrix4()
const basisQ = (T: Vector3, U: Vector3, out: Quaternion): Quaternion => {
  const R = new Vector3().crossVectors(T, U).normalize(), Uo = new Vector3().crossVectors(R, T).normalize()
  return out.setFromRotationMatrix(mb.makeBasis(R, Uo, T.clone().negate()))
}

/**
 * The sampled frames pulled onto a piece's closed-form ends (exactEnds), so its connectors are exact and any two
 * pieces join with no gap at all: the end's small miss (the turtle's half-step arcs run a hair wide, under 0.001 g)
 * spread along the piece, nothing at the other end. Only a miss under SNAP_G and SNAP_RAD is pulled; anything larger
 * is a bug in the closed form and is left as sampled (lib/track/builder/__tests__ checks every piece).
 */
function snapEnds(def: PieceDef, out: PieceFrames): void {
  const ex = exactEnds(def, out.L)
  if (!ex) return
  const n = out.n
  const ends: Array<{ i: number; f: EndFrame; on: boolean }> = [
    { i: 0, f: ex.entry, on: def.ends !== 'exit' },
    { i: n - 1, f: ex.exit, on: def.ends !== 'entry' },
  ]
  const fix: Array<{ d: Vector3; q: Quaternion } | null> = ends.map(({ i, f, on }) => {
    if (!on) return null
    const p = new Vector3().fromArray(out.p, i * 3), T = new Vector3().fromArray(out.T, i * 3), U = new Vector3().fromArray(out.U, i * 3)
    const d = f.p.clone().sub(p)
    basisQ(f.T, f.U, qa); basisQ(T, U, qb)
    const q = qa.clone().multiply(qb.clone().invert())
    const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)))
    if (d.length() > SNAP_G || ang > SNAP_RAD) return null
    return { d, q }
  })
  if (!fix[0] && !fix[1]) return
  const v = new Vector3(), t = new Vector3(), u = new Vector3(), r = new Vector3()
  for (let i = 0; i < n; i++) {
    const w1 = n > 1 ? i / (n - 1) : 1, w0 = 1 - w1
    v.fromArray(out.p, i * 3); t.fromArray(out.T, i * 3); u.fromArray(out.U, i * 3)
    for (const [k, w] of [[0, w0], [1, w1]] as const) {
      const fx = fix[k]
      if (!fx || w <= 0) continue
      v.addScaledVector(fx.d, w)
      qd.copy(qi.identity()).slerp(fx.q, w)
      t.applyQuaternion(qd); u.applyQuaternion(qd)
    }
    // The ends themselves exactly as worked out (no slerp rounding left at a connector).
    if (i === 0 && fix[0]) { v.copy(ends[0].f.p); t.copy(ends[0].f.T); u.copy(ends[0].f.U) }
    if (i === n - 1 && fix[1]) { v.copy(ends[1].f.p); t.copy(ends[1].f.T); u.copy(ends[1].f.U) }
    t.normalize(); u.addScaledVector(t, -u.dot(t)).normalize(); r.crossVectors(t, u).normalize()
    v.toArray(out.p, i * 3); t.toArray(out.T, i * 3); u.toArray(out.U, i * 3); r.toArray(out.R, i * 3)
  }
}

/**
 * A piece made ready: its frames every FRAME_STEP gibsons (flat arrays, 3 numbers a vector), and its section at each.
 * `dir` is the true way the line runs (a shift moves the line without turning the frame).
 */
export interface PieceFrames {
  L: number
  step: number
  n: number
  p: Float64Array
  T: Float64Array
  U: Float64Array
  R: Float64Array
  dir: Float64Array
  sec: Float64Array
}

const ready = new Map<string, PieceFrames>()

/**
 * A piece's frames, worked out once. `exact` (the default): its two ends snapped onto their exact frames (snapEnds), so
 * the track builder's pieces meet and close to the hundred-thousandth; false: as drawn, for the courses recorded on v2
 * (CourseDef asDrawn), so a ride on them is number for number what it was there.
 */
export function pieceFrames(def: PieceDef, exact = true): PieceFrames {
  const key = exact ? def.id : `${def.id}|drawn`
  const got = ready.get(key)
  if (got) return got
  const raw = def.path.kind === 'turtle' ? turtle(def.path.segs) : funcPath(def.path.f, def.path.up)
  const acc = [0]
  for (let i = 1; i < raw.length; i++) acc.push(acc[i - 1] + raw[i].p.distanceTo(raw[i - 1].p))
  const L = acc[acc.length - 1], n = Math.max(2, Math.round(L / FRAME_STEP)) + 1, step = L / (n - 1)
  const out: PieceFrames = { L, step, n, p: new Float64Array(n * 3), T: new Float64Array(n * 3), U: new Float64Array(n * 3), R: new Float64Array(n * 3), dir: new Float64Array(n * 3), sec: new Float64Array(n * SEC_N) }
  const R0 = new Vector3(1, 0, 0), pp = new Vector3(), TT = new Vector3(), UU = new Vector3(), RR = new Vector3()
  let j = 0
  for (let i = 0; i < n; i++) {
    const s = step * i
    while (j < raw.length - 2 && acc[j + 1] < s) j++
    const k = acc[j + 1] > acc[j] ? (s - acc[j]) / (acc[j + 1] - acc[j]) : 0
    const a = raw[j], b = raw[j + 1]
    pp.copy(a.p).lerp(b.p, k); TT.copy(a.T).lerp(b.T, k).normalize(); UU.copy(a.U).lerp(b.U, k).normalize()
    if (def.shift) pp.addScaledVector(R0, def.shift(s, L))
    const bank = def.bank ? def.bank(s, L) * DEG : 0
    RR.crossVectors(TT, UU).normalize()
    if (bank) { UU.multiplyScalar(Math.cos(bank)).addScaledVector(RR, -Math.sin(bank)).normalize() }
    RR.crossVectors(TT, UU).normalize()
    pp.toArray(out.p, i * 3); TT.toArray(out.T, i * 3); UU.toArray(out.U, i * 3); RR.toArray(out.R, i * 3)
    const sec = { ...SECTION, ...(def.sec ? def.sec(s, L, pp) : {}) }
    for (let q = 0; q < SEC_N; q++) out.sec[i * SEC_N + q] = sec[SEC_KEYS[q]]
  }
  if (exact) snapEnds(def, out)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1)
    TT.set(out.p[b * 3] - out.p[a * 3], out.p[b * 3 + 1] - out.p[a * 3 + 1], out.p[b * 3 + 2] - out.p[a * 3 + 2]).normalize()
    TT.toArray(out.dir, i * 3)
  }
  ready.set(key, out)
  return out
}

/** A section's values from its flat array at index `i`. */
export function sectionOf(sec: Float64Array, i: number, out: Section): Section {
  const o = i * SEC_N
  out.aL = sec[o]; out.aR = sec[o + 1]; out.lL = sec[o + 2]; out.lR = sec[o + 3]; out.rL = sec[o + 4]; out.rR = sec[o + 5]; out.tL = sec[o + 6]; out.tR = sec[o + 7]; out.th = sec[o + 8]
  return out
}

/** The rider's left edge and right edge of a section, across (negative left). */
export const edgeL = (sec: Section): number => -sec.aL - sec.lL
export const edgeR = (sec: Section): number => sec.aR + sec.lR

/**
 * A point of the deck at `u` across (0 the middle, + right), in the section's own plane: x across, y up, the normal
 * (nx, ny) and the way across (dx, dy), written into `out` [x, y, nx, ny, dx, dy]. Past the flat it curls up along the
 * edge's arc, then runs straight on (a wall's upper part, a tunnel's roof).
 */
export function sectionPoint(sec: Section, u: number, out: Float64Array | number[]): void {
  if (u >= -sec.aL && u <= sec.aR) { out[0] = u; out[1] = 0; out[2] = 0; out[3] = 1; out[4] = u < 0 ? -1 : 1; out[5] = 0; return }
  const sg = u > 0 ? 1 : -1, a = sg > 0 ? sec.aR : sec.aL, q = Math.abs(u) - a
  const r = sg > 0 ? sec.rR : sec.rL, tm = (sg > 0 ? sec.tR : sec.tL) * DEG
  const qa = Math.min(q, r * tm), ph = qa / r
  const dx = Math.cos(ph), dy = Math.sin(ph)
  const x = a + r * Math.sin(ph) + (q - qa) * dx, y = r * (1 - Math.cos(ph)) + (q - qa) * dy
  out[0] = sg * x; out[1] = y; out[2] = -sg * Math.sin(ph); out[3] = Math.cos(ph); out[4] = sg * dx; out[5] = dy
}

export const smooth = { sm, sm2, clamp }
