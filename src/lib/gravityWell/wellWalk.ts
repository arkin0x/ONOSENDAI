/**
 * wellWalk.ts - one step of a walker moved under the wells (DECK-0010 §8.12.7): down is G, the walker walks across
 * the plane square to its up, stands on what G presses it against (a well's solid core here; blocks and faces are
 * the walk's own, store/walkFluid.ts), and jumps along its up. Arithmetic on the caller's own typed arrays: nothing
 * allocated, no number boxed, so it can run in every substep of every frame.
 *
 * Units: gibsons and seconds. The point `p` is measured from the middle of the walker's anchor gibson (the walk's
 * cursor), as the field measures each well's centre (lib/gravityWell/wellField.ts). A pull of 1 g is the walk's own
 * WALK_GRAVITY, about 66.7 gibsons/s^2 (store/walkGravity.ts).
 *
 * What it never does: publish, sign, or change a step. Where the walker goes is recorded by the walk as every walk is,
 * in whole-gibson steps on the chain (§8.12.10).
 */

import { vec3, type V3, type WellField } from './wellField'
import { coreRadiusOf, radiusOf, UP_HOLD } from './wellRules'

/**
 * Static grip (owner, 2026-12-19: "under a certain threshold I shouldn't be moving because I'm standing solid on
 * ground ... you'd have to be fairly close to the singularity point"). A walker standing on a block's or a shard's
 * face is held there as by static friction: the part of G along the face (its tangential part, |Gt|) moves it only
 * once it is more than GRIP_STATIC times the part of G pressing it into the face (N), Coulomb's law with the
 * walker's own gravity as the weight. Once sliding, it slides until |Gt| falls to GRIP_KINETIC times N, a little
 * less, so a walker at the edge of the grip never flickers between the two (hysteresis). Client physics only
 * (DECK-0010 §8.12.6: how a client integrates motion under G is its own); G itself, and the up that follows it,
 * are unchanged.
 *
 * Why 3. Standing level with a well's centre, its pull lies along the floor (|Gt| = s f) and what presses the walker
 * down is the world's gravity faded under the well (N = 1 - f, §8.12.6). It slides once s f > mu (1 - f), that is
 * once f > mu / (s + mu): inside d = r_c + (R - r_c) s / (s + mu). Every well's core is 1/32 of its radius, so with
 * mu = 3 that is 0.17 R at 0.5x, 0.27 R at 1x (about the inner quarter of the well, the owner's "fairly close") and 0.42 R
 * at 2x, for wells of every size (gripRadius). The law is G's own, so a core under the floor (pressing harder) grips
 * longer, one over the head (lifting) grips less, and overlapping wells grip by their summed pull.
 */
export const GRIP_STATIC = 3
/** Once sliding, it keeps sliding while |Gt| > GRIP_KINETIC x N (0.29 R at 1x level with the centre): 10% under GRIP_STATIC. */
export const GRIP_KINETIC = 2.7

/**
 * How far from a lone well's centre a walker standing level with it is held by `mu` (GRIP_STATIC: where it starts to
 * slide; GRIP_KINETIC: where a slide stops), gibsons: r_c + (R - r_c) s / (s + mu). The pull is along the floor
 * there and the world's gravity, faded by f, is the weight.
 */
export function gripRadius(cores: number, strength: number, mu: number = GRIP_STATIC): number {
  const R = radiusOf(cores)
  const rc = coreRadiusOf(cores)
  return rc + ((R - rc) * strength) / (strength + mu)
}

/** One walker under the wells. */
export interface WellBody {
  /** The point (its feet), gibsons from the middle of the anchor gibson. */
  p: V3
  /** Its velocity, gibsons a second. */
  v: V3
  /** Its up (a unit vector), eased by the caller (wellField.ts easeUp). */
  up: V3
  /** Whether it stood on something at the end of the last step: a core, or (set by the walk) a block's face G presses it against. */
  grounded: boolean
  /** Whether what it stood on was a core: only then is it kept to the core's curving surface as it walks on. */
  onCore: boolean
  /**
   * The field slot of the core it stands on, -1 off every core (§8.12.7, owner's play test of 2026-12-18): while it
   * stands on a core, that core alone pulls it; jumping, walking or falling off, the wells' sum again; landing on any
   * core, that core.
   */
  core: number
  /**
   * The well that core is (its key) and the field's gen when `core` was last its slot: after the field's slots move
   * (WellField.set compacts them) the lock is found again by the key, so it never points at another well, not even for
   * one substep (review of #1345).
   */
  coreKey: string
  coreGen: number
  /**
   * The faces it stood on at the end of the last step (set by the walk, wellStandOn): on each axis the way G pressed
   * it into one, +1 or -1, 0 for none. Read by the next step for the grip, then cleared.
   */
  contact: V3
  /** Whether it is sliding along a face it stands on (GRIP_STATIC to start, GRIP_KINETIC to stop); kept through a moment in the air. */
  sliding: boolean
}

/** A new body at rest, up along +Y. Not for a frame: made once and kept. */
export const wellBody = (): WellBody => ({ p: vec3(), v: vec3(), up: vec3(0, 1, 0), grounded: false, onCore: false, core: -1, coreKey: '', coreGen: 0, contact: vec3(), sliding: false })

/**
 * The walk found the body standing on a face on `axis` (0, 1, 2), G pressing it that way (`dir`, +1 or -1): it is on
 * the ground, and the next step grips it there (GRIP_STATIC).
 */
export function wellStandOn(b: WellBody, axis: number, dir: number): void {
  b.grounded = true
  b.contact[axis] = dir
}

/** Lock the body to the core in slot `i` of `field`, or let go (-1). */
function lockCore(b: WellBody, field: WellField, i: number): void {
  b.core = i
  b.coreKey = i >= 0 ? field.keyOf(i) : ''
  b.coreGen = field.gen
}

/** What one step reads besides the body. Numbers are read, never written, so none is boxed. */
export interface WellStepEnv {
  field: WellField
  plane: number
  /** The step's length, seconds. */
  dt: number
  /** The world's down, a unit vector (the walk's down: -Y in the default view). */
  down: V3
  /** 1 g in gibsons/s^2. */
  g: number
  /** The way the walker is pushed, gibsons a second, already square to `up` (wishAcross). Zero when nothing is held. */
  wish: V3
  /** How fast the speed across the ground moves toward the wish: on the ground, and in the air. */
  accel: number
  decel: number
  airAccel: number
  airDecel: number
  /**
   * A ground vehicle's ride (store/groundWell.ts): walking on round a core, its speed along the surface is turned with
   * it whole, as a wheel's is, not cut by the part that pointed off the curve (at 128 on an 8-core well that cut held
   * it to 73). Left out, a walker's step, as ever.
   */
  carry?: boolean
}

/** Scratch, written by each step: the gravity there (g), the normal of the core that held the point, the world's up. */
export const wellScratch = { G: vec3(0, -1, 0), n: vec3(0, 1, 0), up0: vec3(0, 1, 0), across: vec3(0, 1, 0), pull: vec3(0, -1, 0), press: vec3(0, -1, 0), wish: vec3() }

/**
 * One step of `env.dt` seconds at the field's io[NOW]: G pulls (wellField gravityAt, into `wellScratch.G`; W in the
 * field's io[W_OUT]), the speed across the ground moves toward the wish, the point moves, and a core holds it at its
 * surface, the speed into the core taken out.
 */
export function wellStep(b: WellBody, env: WellStepEnv): void {
  const G = wellScratch.G
  const p = b.p
  const v = b.v
  const dt = env.dt
  // Standing on a core: that core alone pulls (§8.12.7), every other well and the world's faded gravity left out, until
  // the walker leaves it. Off every core: the sum, as the field gives it. A lock older than the field's slots is found
  // again by its well's key first (-1 when that well is gone).
  if (b.core >= 0 && b.coreGen !== env.field.gen) lockCore(b, env.field, env.field.slotOf(b.coreKey))
  // Which wells pulled, and how hard, is kept from this same step (the field's `pulls`).
  if (b.onCore && b.core >= 0 && env.field.pullOf(b.core, p, env.plane, G)) env.field.pullsAlone(b.core, G)
  else {
    if (b.onCore) lockCore(b, env.field, -1)
    env.field.gravityAt(p, env.plane, env.down, G, env.field.pulls)
  }
  // A ground vehicle standing on a core: round it exactly, as on the flat (rideRound).
  if (env.carry && b.onCore && b.grounded && b.core >= 0 && rideRound(b, env)) return
  // Standing on a face: gripped (GRIP_STATIC) unless the pull along it is too strong. N is the part of G pressing the
  // walker into the faces it stands on, Gt the rest; a face G no longer presses it into does not count.
  const press = wellScratch.press
  const c = b.contact
  let gripped = false
  let N = 0
  if (b.grounded && !b.onCore && (c[0] !== 0 || c[1] !== 0 || c[2] !== 0)) {
    let n2 = 0
    for (let j = 0; j < 3; j++) {
      const gj = G[j]
      if (c[j] !== 0 && gj * c[j] > 0) { press[j] = gj; n2 += gj * gj } else press[j] = 0
    }
    if (n2 > 0) {
      N = Math.sqrt(n2)
      const ax = G[0] - press[0]
      const ay = G[1] - press[1]
      const az = G[2] - press[2]
      const t = Math.sqrt(ax * ax + ay * ay + az * az)
      if (b.sliding) { if (t <= GRIP_KINETIC * N) b.sliding = false }
      else if (t > GRIP_STATIC * N) b.sliding = true
      gripped = !b.sliding
    }
  } else if (b.onCore) b.sliding = false
  c[0] = 0; c[1] = 0; c[2] = 0
  // Gravity: the whole of G, whichever way it points; gripped, only its part into the faces, which hold the walker.
  const a = gripped ? press : G
  const gk = env.g * dt
  v[0] += a[0] * gk
  v[1] += a[1] * gk
  v[2] += a[2] * gk
  // Across the ground: the part of the speed square to the way G points moves toward the wish. Split by -G itself, not
  // by the eased up, so a fall along G is never slowed, and an up still turning never turns a fall sideways; under
  // 1/16 g, where G points nowhere much, by the up held. Gripped, split by the faces' own normal, so the speed along
  // them comes to rest and stays there.
  const up = wellScratch.across
  const gm = Math.sqrt(G[0] * G[0] + G[1] * G[1] + G[2] * G[2])
  if (gripped) { up[0] = -press[0] / N; up[1] = -press[1] / N; up[2] = -press[2] / N }
  else if (gm >= UP_HOLD) { up[0] = -G[0] / gm; up[1] = -G[1] / gm; up[2] = -G[2] / gm }
  else { up[0] = b.up[0]; up[1] = b.up[1]; up[2] = b.up[2] }
  const vn = v[0] * up[0] + v[1] * up[1] + v[2] * up[2]
  let tx = v[0] - vn * up[0]
  let ty = v[1] - vn * up[1]
  let tz = v[2] - vn * up[2]
  let w = env.wish
  const pushing = w[0] !== 0 || w[1] !== 0 || w[2] !== 0
  if (N > 0 && pushing) {
    // The wish (laid across the eased up, which leans with G) laid flat on the faces, at its own speed: walking on
    // ground, gripped or sliding along it, neither lifts off it nor digs in.
    const ws = wellScratch.wish
    const wn = (w[0] * press[0] + w[1] * press[1] + w[2] * press[2]) / N
    ws[0] = w[0] - (wn * press[0]) / N; ws[1] = w[1] - (wn * press[1]) / N; ws[2] = w[2] - (wn * press[2]) / N
    const flat = Math.sqrt(ws[0] * ws[0] + ws[1] * ws[1] + ws[2] * ws[2])
    const full = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2])
    if (flat > 0.1 * full) { const kk = full / flat; ws[0] *= kk; ws[1] *= kk; ws[2] *= kk }
    w = ws
  }
  const rate = b.grounded ? (pushing ? env.accel : env.decel) : pushing ? env.airAccel : env.airDecel
  const dx = w[0] - tx
  const dy = w[1] - ty
  const dz = w[2] - tz
  const dl = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const most = rate * dt
  if (dl <= most) { tx = w[0]; ty = w[1]; tz = w[2] }
  else if (dl > 0) { const k = most / dl; tx += dx * k; ty += dy * k; tz += dz * k }
  v[0] = tx + vn * up[0]
  v[1] = ty + vn * up[1]
  v[2] = tz + vn * up[2]
  // On the ground still (a jump has left it already): speed taken across a leaning up never carries the walker off a face
  // the pull presses it into. Off it, the next riser would be met in the air, as a wall.
  if (N > 0) for (let j = 0; j < 3; j++) if (press[j] !== 0 && v[j] * press[j] < 0) v[j] = 0
  // Move.
  p[0] += v[0] * dt
  p[1] += v[1] * dt
  p[2] += v[2] * dt
  // The solid cores: the point back on the surface, the speed into it gone. Standing when G presses it there.
  const n = wellScratch.n
  const up0 = wellScratch.up0
  up0[0] = -env.down[0]; up0[1] = -env.down[1]; up0[2] = -env.down[2]
  if (env.field.holdOutOfCores(p, env.plane, up0, n) > 0) {
    const into = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]
    if (into < 0) { v[0] -= into * n[0]; v[1] -= into * n[1]; v[2] -= into * n[2] }
    // Landing on a core, or standing on it: that core holds the walker. Its own pull always presses it there, so any
    // core it comes down on is stood on, whatever the others pull (§8.12.7). A core that cannot pull it (ramping out)
    // holds it only while the sum presses it there, as before.
    const held = env.field.heldCore
    const own = env.field.pullOf(held, p, env.plane, wellScratch.pull)
    const g = own ? wellScratch.pull : G
    b.grounded = g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0
    b.onCore = b.grounded
    lockCore(b, env.field, b.grounded && own ? held : -1)
    return
  }
  // Walking on, the surface curving away under the feet: kept to it, as the walk steps down a stair, unless the
  // walker is leaving it on purpose (a jump) or G no longer presses it there. Its speed turns with the surface.
  if (b.onCore) {
    const out = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]
    const at = out < LEAVE_SPEED ? env.field.snapToCore(p, env.plane, n) : -1
    if (at >= 0 && G[0] * n[0] + G[1] * n[1] + G[2] * n[2] < 0) {
      const radial = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]
      const whole = env.carry ? Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) : 0
      v[0] -= radial * n[0]; v[1] -= radial * n[1]; v[2] -= radial * n[2]
      if (whole > 0) {
        const along = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
        if (along > 0.5 * whole) { const k = whole / along; v[0] *= k; v[1] *= k; v[2] *= k }
      }
      b.grounded = true
      if (b.core >= 0) lockCore(b, env.field, at)
      return
    }
  }
  b.grounded = false
  b.onCore = false
  b.core = -1
}

const ride = { c: new Float64Array(4), n: vec3(), w: vec3() }

/**
 * A ground vehicle on a core (env.carry, standing on it): the step as on flat ground, in the plane the surface has where
 * it stands, and the move along the surface itself (owner, 2027-01-01, on the preview: above the first stage the bike
 * went down into the well, and at speed a held turn could not leave the circle it rode).
 *
 * | Part | Here | Before (the walker's step, still every walker's) |
 * |---|---|---|
 * | the speed | only along the surface, square to the normal where it stands | G added, then the part into the core taken out |
 * | toward the wish | the wish laid on that plane at its own size, the speed moved toward it at the ride's rate (as lib/fluidWalk.ts accelerate on the flat) | split by G, the wish as laid at the frame's start |
 * | the move | round the core's centre by the arc it covers, the speed turned with it, exactly (a great circle's step): the height kept to the hair, the speed's size kept, and its way turned as the surface turns under it and nothing else, as the look is (scene/wellRoll.ts, the shortest turn of the up) | a straight step, then snapped back to the surface |
 *
 * False, and nothing done, when this step is not one: the core not standing here, G not pressing it there, or the speed
 * leaving the surface (a jump): then the walker's step.
 */
function rideRound(b: WellBody, env: WellStepEnv): boolean {
  const c = ride.c
  if (!env.field.surfaceOf(b.core, env.plane, c)) return false
  const p = b.p, v = b.v, n = ride.n, G = wellScratch.G
  const R = c[3]
  let nx = p[0] - c[0], ny = p[1] - c[1], nz = p[2] - c[2]
  const d = Math.sqrt(nx * nx + ny * ny + nz * nz)
  if (d < 1e-9 || R < 1e-9) return false
  nx /= d; ny /= d; nz /= d
  // Leaving it (a jump), or no longer pressed there: the walker's step.
  if (v[0] * nx + v[1] * ny + v[2] * nz >= LEAVE_SPEED || G[0] * nx + G[1] * ny + G[2] * nz >= 0) return false
  n[0] = nx; n[1] = ny; n[2] = nz
  const dt = env.dt
  // The speed along the surface.
  const vn = v[0] * nx + v[1] * ny + v[2] * nz
  let tx = v[0] - vn * nx, ty = v[1] - vn * ny, tz = v[2] - vn * nz
  // The wish laid on the surface here, at its own size.
  const wv = env.wish, w = ride.w
  const full = Math.sqrt(wv[0] * wv[0] + wv[1] * wv[1] + wv[2] * wv[2])
  const pushing = full > 0
  if (pushing) {
    const wn = wv[0] * nx + wv[1] * ny + wv[2] * nz
    w[0] = wv[0] - wn * nx; w[1] = wv[1] - wn * ny; w[2] = wv[2] - wn * nz
    const flat = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2])
    if (flat > 1e-9) { const kk = full / flat; w[0] *= kk; w[1] *= kk; w[2] *= kk } else { w[0] = 0; w[1] = 0; w[2] = 0 }
  } else { w[0] = 0; w[1] = 0; w[2] = 0 }
  const rate = pushing ? env.accel : env.decel
  const dx = w[0] - tx, dy = w[1] - ty, dz = w[2] - tz
  const dl = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const most = rate * dt
  if (dl <= most) { tx = w[0]; ty = w[1]; tz = w[2] } else if (dl > 0) { const kk = most / dl; tx += dx * kk; ty += dy * kk; tz += dz * kk }
  // Round the centre by the arc the speed covers: about n x t, by |t| dt / R; the speed turned the same.
  const speed = Math.sqrt(tx * tx + ty * ty + tz * tz)
  if (speed > 1e-9) {
    const ux = tx / speed, uy = ty / speed, uz = tz / speed
    const a = (speed * dt) / R
    const ca = Math.cos(a), sa = Math.sin(a)
    // In the plane of n and u: n' = n cos a + u sin a, u' = u cos a - n sin a.
    const mx = nx * ca + ux * sa, my = ny * ca + uy * sa, mz = nz * ca + uz * sa
    const vx = ux * ca - nx * sa, vy = uy * ca - ny * sa, vz = uz * ca - nz * sa
    p[0] = c[0] + mx * R; p[1] = c[1] + my * R; p[2] = c[2] + mz * R
    v[0] = vx * speed; v[1] = vy * speed; v[2] = vz * speed
    n[0] = mx; n[1] = my; n[2] = mz
  } else {
    p[0] = c[0] + nx * R; p[1] = c[1] + ny * R; p[2] = c[2] + nz * R
    v[0] = 0; v[1] = 0; v[2] = 0
  }
  // The normal where it stands now (the up the ride reads: store/walkFluid.ts), standing on the same core.
  const out = wellScratch.n
  out[0] = n[0]; out[1] = n[1]; out[2] = n[2]
  b.grounded = true
  b.onCore = true
  return true
}

/** Leaving a core faster than this, gibsons a second, is leaving it (a jump): it is not drawn back to the surface. */
export const LEAVE_SPEED = 2

/** A jump along up, from the ground only: `speed` gibsons a second (the walk's own JUMP_SPEED). Whether it jumped. A press's, not a frame's. */
export function wellJump(b: WellBody, speed: number): boolean {
  if (!b.grounded) return false
  const v = b.v
  const up = b.up
  const vn = v[0] * up[0] + v[1] * up[1] + v[2] * up[2]
  const add = Math.max(0, speed - Math.max(0, vn))
  v[0] += up[0] * add
  v[1] += up[1] * add
  v[2] += up[2] * add
  b.grounded = false
  b.onCore = false
  b.core = -1
  return true
}

/**
 * A fresh JUMP press in the air while the wells hold the walker: the double jump (store/useWalk.ts (F)), along its up
 * (away from the pull), its speed up set to `speed` (DOUBLE_JUMP_SPEED), never lowered: rising faster already, it is
 * kept. On the ground it is no double jump (wellJump is the jump there): false.
 */
export function wellDoubleJump(b: WellBody, speed: number): boolean {
  if (b.grounded) return false
  const v = b.v
  const up = b.up
  const vn = v[0] * up[0] + v[1] * up[1] + v[2] * up[2]
  const add = Math.max(0, speed - vn)
  v[0] += up[0] * add
  v[1] += up[1] * add
  v[2] += up[2] * add
  return true
}

/** What wishAcross reads: where the camera looks (unit vectors), the walker's up, how far each way is pushed (-1 to 1), and the speed. */
export interface WishInput { forward: V3; right: V3; up: V3; fwd: number; strafe: number; speed: number }

/**
 * The way to go, laid flat across `up`: forward and right by how far each is pushed, each taken square to up and made
 * unit, then scaled to the speed (part of it for a stick pushed part way). Written into `out`; zero when nothing is
 * pushed, or forward and right both run along up.
 */
export function wishAcross(w: WishInput, out: V3): void {
  out[0] = 0; out[1] = 0; out[2] = 0
  const fwd = w.fwd
  const strafe = w.strafe
  if (fwd === 0 && strafe === 0) return
  const up = w.up
  const f = w.forward
  const r = w.right
  const fn = f[0] * up[0] + f[1] * up[1] + f[2] * up[2]
  let fx = f[0] - fn * up[0]
  let fy = f[1] - fn * up[1]
  let fz = f[2] - fn * up[2]
  const fl = Math.sqrt(fx * fx + fy * fy + fz * fz)
  if (fl > 1e-6) { fx /= fl; fy /= fl; fz /= fl } else { fx = 0; fy = 0; fz = 0 }
  const rn = r[0] * up[0] + r[1] * up[1] + r[2] * up[2]
  let rx = r[0] - rn * up[0]
  let ry = r[1] - rn * up[1]
  let rz = r[2] - rn * up[2]
  const rl = Math.sqrt(rx * rx + ry * ry + rz * rz)
  if (rl > 1e-6) { rx /= rl; ry /= rl; rz /= rl } else { rx = 0; ry = 0; rz = 0 }
  const x = fx * fwd + rx * strafe
  const y = fy * fwd + ry * strafe
  const z = fz * fwd + rz * strafe
  const l = Math.sqrt(x * x + y * y + z * z)
  if (l < 1e-9) return
  // A push under full (the phone's stick part way) goes part of the speed.
  const push = Math.sqrt(fwd * fwd + strafe * strafe)
  const k = (w.speed * (push > 1 ? 1 : push)) / l
  out[0] = x * k
  out[1] = y * k
  out[2] = z * k
}
