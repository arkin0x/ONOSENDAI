/**
 * direction.ts: which way a thing is from where you are looking, as an arrow
 * and plain words (shared piece "Distance and direction": "Up and to the
 * left · 466 pm").
 *
 * Given the thing's offset in the camera's own frame (x to the right, y up,
 * looking down -z), the arrow is the turn on screen toward it, 0 degrees
 * straight up and clockwise from there, and the words say the same thing a
 * person would: ahead, behind you, to the left, up and to the right, below.
 *
 * Pure: the camera and the thing are passed in as numbers.
 */

/** An arrow's turn in degrees (0 up, clockwise) and the words for it. */
export interface Direction { deg: number; words: string }

/** Nearer than this share of a unit vector off centre counts as straight ahead or behind. */
const SIDE = 0.38

/**
 * The direction of an offset in camera space. `near` is how close counts as
 * right here, in the offset's own units.
 */
export function directionOf(offset: readonly [number, number, number], near = 1e-6): Direction {
  const [x, y, z] = offset
  const len = Math.hypot(x, y, z)
  if (!(len > near)) return { deg: 0, words: 'Right here' }
  const ux = x / len
  const uy = y / len
  const ahead = -z / len
  // On screen: straight up is 0, to the right is 90. A thing dead behind points down.
  const deg = Math.abs(ux) < 1e-9 && Math.abs(uy) < 1e-9 ? (ahead >= 0 ? 0 : 180) : ((Math.atan2(ux, uy) * 180) / Math.PI + 360) % 360
  const side = ux > SIDE ? 'right' : ux < -SIDE ? 'left' : null
  const height = uy > SIDE ? 'up' : uy < -SIDE ? 'down' : null
  let words: string
  if (ahead < -0.5) words = side ? `Behind you to the ${side}` : height ? `Behind you and ${height === 'up' ? 'above' : 'below'}` : 'Behind you'
  else if (side && height) words = `${height === 'up' ? 'Up' : 'Down'} and to the ${side}`
  else if (side) words = `To the ${side}`
  else if (height) words = height === 'up' ? 'Above' : 'Below'
  else words = ahead >= 0 ? 'Ahead' : 'Behind you'
  // Straight ahead the arrow points up, as the words say, not at the small offset left over.
  if (words === 'Ahead') return { deg: 0, words }
  return { deg: Math.round(deg), words }
}

/** A unit quaternion, x y z w, as three's Quaternion or a plain array. */
export type Quat = readonly [number, number, number, number] | { x: number; y: number; z: number; w: number }

function quat(q: Quat): [number, number, number, number] {
  return Array.isArray(q) ? [q[0], q[1], q[2], q[3]] : [(q as { x: number }).x, (q as { y: number }).y, (q as { z: number }).z, (q as { w: number }).w]
}

/** `v` turned by the unit quaternion `q` (q v q*). */
export function turnBy(v: readonly [number, number, number], q: Quat): [number, number, number] {
  const [qx, qy, qz, qw] = quat(q)
  const [x, y, z] = v
  // t = 2 (q.xyz × v); v' = v + w t + q.xyz × t
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  return [
    x + qw * tx + (qy * tz - qz * ty),
    y + qw * ty + (qz * tx - qx * tz),
    z + qw * tz + (qx * ty - qy * tx),
  ]
}

/**
 * Which way the camera turned by `q` looks on the level, in render space
 * (the scene's up is render +Y): a unit [x, z], or null when it cannot be
 * told (the camera rolled onto its side and looking straight up or down).
 *
 * Its line of sight laid flat, except that looking straight down the line
 * of sight has no level part left. So the top of the screen is blended in
 * by how far the view is pitched: looking down, the top of the screen
 * points the way you face; looking up, its bottom does. With the forward
 * f and the screen's up u, the heading is u.y f - f.y u, laid flat, which
 * is the same heading at every pitch.
 */
export function viewHeading(q: Quat): [number, number] | null {
  const f = turnBy([0, 0, -1], q)
  const u = turnBy([0, 1, 0], q)
  let hx = u[1] * f[0] - f[1] * u[0]
  let hz = u[1] * f[2] - f[1] * u[2]
  let len = Math.hypot(hx, hz)
  if (len < 1e-6) { hx = f[0]; hz = f[2]; len = Math.hypot(hx, hz) }
  if (len < 1e-6) return null
  return [hx / len, hz / len]
}

/**
 * Where a render-space offset lies on the level from a camera facing
 * `heading` (viewHeading): its share to your right and ahead of you, each
 * a share of its level length (so the two make a unit vector), and the
 * arrow on a compass with the way you look at the top: 0 degrees ahead, 90
 * to your right, clockwise. Null when the offset has no level part
 * (straight above or below you).
 */
export function levelBearing(offset: readonly [number, number, number], heading: readonly [number, number]): { right: number; ahead: number; deg: number } | null {
  const [x, , z] = offset
  const len = Math.hypot(x, z)
  if (!(len > 1e-12)) return null
  const [hx, hz] = heading
  // Your right on the level: the heading turned a quarter clockwise seen from above (heading × up).
  const right = (x * -hz + z * hx) / len
  const ahead = (x * hx + z * hz) / len
  const deg = ((Math.atan2(right, ahead) * 180) / Math.PI + 360) % 360
  return { right, ahead, deg }
}
