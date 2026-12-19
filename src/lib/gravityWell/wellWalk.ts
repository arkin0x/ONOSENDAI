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
import { UP_HOLD } from './wellRules'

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
}

/** A new body at rest, up along +Y. Not for a frame: made once and kept. */
export const wellBody = (): WellBody => ({ p: vec3(), v: vec3(), up: vec3(0, 1, 0), grounded: false, onCore: false, core: -1, coreKey: '', coreGen: 0 })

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
}

/** Scratch, written by each step: the gravity there (g), the normal of the core that held the point, the world's up. */
export const wellScratch = { G: vec3(0, -1, 0), n: vec3(0, 1, 0), up0: vec3(0, 1, 0), across: vec3(0, 1, 0), pull: vec3(0, -1, 0) }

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
  if (!(b.onCore && b.core >= 0 && env.field.pullOf(b.core, p, env.plane, G))) {
    if (b.onCore) lockCore(b, env.field, -1)
    env.field.gravityAt(p, env.plane, env.down, G)
  }
  // Gravity: the whole of G, whichever way it points.
  const gk = env.g * dt
  v[0] += G[0] * gk
  v[1] += G[1] * gk
  v[2] += G[2] * gk
  // Across the ground: the part of the speed square to the way G points moves toward the wish. Split by -G itself, not
  // by the eased up, so a fall along G is never slowed, and an up still turning never turns a fall sideways; under
  // 1/16 g, where G points nowhere much, by the up held.
  const up = wellScratch.across
  const gm = Math.sqrt(G[0] * G[0] + G[1] * G[1] + G[2] * G[2])
  if (gm >= UP_HOLD) { up[0] = -G[0] / gm; up[1] = -G[1] / gm; up[2] = -G[2] / gm }
  else { up[0] = b.up[0]; up[1] = b.up[1]; up[2] = b.up[2] }
  const vn = v[0] * up[0] + v[1] * up[1] + v[2] * up[2]
  let tx = v[0] - vn * up[0]
  let ty = v[1] - vn * up[1]
  let tz = v[2] - vn * up[2]
  const w = env.wish
  const pushing = w[0] !== 0 || w[1] !== 0 || w[2] !== 0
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
      v[0] -= radial * n[0]; v[1] -= radial * n[1]; v[2] -= radial * n[2]
      b.grounded = true
      if (b.core >= 0) lockCore(b, env.field, at)
      return
    }
  }
  b.grounded = false
  b.onCore = false
  b.core = -1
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
