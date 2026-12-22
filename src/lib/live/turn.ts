/**
 * turn.ts - the little vector and quaternion arithmetic live state needs, on
 * plain arrays and with nothing made per call: src/lib/live has no scene and
 * no three.js in it, so an agent can use it as it is.
 *
 * A turn is a quaternion [x, y, z, w] that takes the body's front, +Z, to the
 * way it faces and its top, +Y, to its up, in Cyberspace axes.
 */

export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]

export const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
const RAD = 180 / Math.PI

/** The angle between two directions of any length, degrees. */
export function degreesBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const n = Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)
  if (!(n > 0)) return 0
  return Math.acos(clamp((ax * bx + ay * by + az * bz) / n, -1, 1)) * RAD
}

/** `v` made one long; +Z when it has no length. */
export function unit(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[1], v[2])
  if (!(n > 0)) { v[0] = 0; v[1] = 0; v[2] = 1; return v }
  v[0] /= n; v[1] /= n; v[2] /= n
  return v
}

/**
 * The turn that faces `f` with its top toward `u`. Where `f` runs along `u`
 * there is no top to keep, and the body's side is kept from `near`, the turn
 * before it, so looking straight up never spins anybody.
 */
export function facing(f: Vec3, u: Vec3, near: Quat | null, out: Quat): Quat {
  const n = Math.hypot(f[0], f[1], f[2]) || 1
  const fx = f[0] / n, fy = f[1] / n, fz = f[2] / n
  // The side: up cross front.
  let rx = u[1] * fz - u[2] * fy, ry = u[2] * fx - u[0] * fz, rz = u[0] * fy - u[1] * fx
  let rn = Math.hypot(rx, ry, rz)
  if (rn < 0.05 * (Math.hypot(u[0], u[1], u[2]) || 1)) {
    // The side of the turn before it, squared off to the new front; else any side.
    if (near) {
      const [x, y, z, w] = near
      rx = 1 - 2 * (y * y + z * z); ry = 2 * (x * y + z * w); rz = 2 * (x * z - y * w)
    } else if (Math.abs(fx) < 0.9) { rx = 1; ry = 0; rz = 0 } else { rx = 0; ry = 0; rz = 1 }
    const d = rx * fx + ry * fy + rz * fz
    rx -= d * fx; ry -= d * fy; rz -= d * fz
    rn = Math.hypot(rx, ry, rz)
    if (rn < 1e-6) { rx = fy; ry = -fx; rz = 0; rn = Math.hypot(rx, ry) || 1 }
  }
  rx /= rn; ry /= rn; rz /= rn
  const ux = fy * rz - fz * ry, uy = fz * rx - fx * rz, uz = fx * ry - fy * rx
  return fromBasis(rx, ry, rz, ux, uy, uz, fx, fy, fz, out)
}

function fromBasis(m00: number, m10: number, m20: number, m01: number, m11: number, m21: number, m02: number, m12: number, m22: number, out: Quat): Quat {
  const tr = m00 + m11 + m22
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1)
    out[3] = 0.25 / s; out[0] = (m21 - m12) * s; out[1] = (m02 - m20) * s; out[2] = (m10 - m01) * s
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22)
    out[3] = (m21 - m12) / s; out[0] = 0.25 * s; out[1] = (m01 + m10) / s; out[2] = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22)
    out[3] = (m02 - m20) / s; out[0] = (m01 + m10) / s; out[1] = 0.25 * s; out[2] = (m12 + m21) / s
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11)
    out[3] = (m10 - m01) / s; out[0] = (m02 + m20) / s; out[1] = (m12 + m21) / s; out[2] = 0.25 * s
  }
  return out
}

/** Between two turns, always the shorter way round. */
export function slerp(a: Quat, b: Quat, t: number, out: Quat): Quat {
  if (t <= 0) return copyQuat(a, out)
  if (t >= 1) return copyQuat(b, out)
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const s = dot < 0 ? -1 : 1
  dot *= s
  let ka = 1 - t, kb = t * s
  if (dot < 0.9995) {
    const th = Math.acos(dot), sin = Math.sin(th)
    ka = Math.sin((1 - t) * th) / sin
    kb = (Math.sin(t * th) / sin) * s
  }
  const x = a[0] * ka + b[0] * kb, y = a[1] * ka + b[1] * kb, z = a[2] * ka + b[2] * kb, w = a[3] * ka + b[3] * kb
  const n = Math.hypot(x, y, z, w) || 1
  out[0] = x / n; out[1] = y / n; out[2] = z / n; out[3] = w / n
  return out
}

export function copyQuat(q: Quat, out: Quat): Quat {
  out[0] = q[0]; out[1] = q[1]; out[2] = q[2]; out[3] = q[3]
  return out
}

/** The turn that takes `b` to `a`: `turned(apart(a, b), b)` is `a`. */
export function apart(a: Quat, b: Quat, out: Quat): Quat {
  return turned(a, [-b[0], -b[1], -b[2], b[3]], out)
}

/** The turn `b` and then the turn `a`. */
export function turned(a: Quat, b: Quat, out: Quat): Quat {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b
  out[0] = aw * bx + ax * bw + ay * bz - az * by
  out[1] = aw * by - ax * bz + ay * bw + az * bx
  out[2] = aw * bz + ax * by - ay * bx + az * bw
  out[3] = aw * bw - ax * bx - ay * by - az * bz
  return out
}

/** The way a turn faces. */
export function frontOf(q: Quat, out: Vec3): Vec3 {
  const [x, y, z, w] = q
  out[0] = 2 * (x * z + y * w); out[1] = 2 * (y * z - x * w); out[2] = 1 - 2 * (x * x + y * y)
  return out
}

/** The top of a turn. */
export function topOf(q: Quat, out: Vec3): Vec3 {
  const [x, y, z, w] = q
  out[0] = 2 * (x * y - z * w); out[1] = 1 - 2 * (x * x + z * z); out[2] = 2 * (y * z + x * w)
  return out
}

/** How far apart two turns are, degrees. */
export function turnBetween(a: Quat, b: Quat): number {
  return 2 * Math.acos(clamp(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]), 0, 1)) * RAD
}
