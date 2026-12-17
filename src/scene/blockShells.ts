/**
 * blockShells.ts: where the hyperjump blocks' cubes stand this frame, for the
 * far glints to show over them (owner, 2026-12-17: "every place with shards
 * nearby is by a block; the block fills a whole cell, so I can't actually see
 * any shards anyway at about 2^13").
 *
 * A block near the camera is a cube a whole cell across (lib/hyperspace/
 * blockCube.ts, scene/StopCubes.tsx), and the shards round a block stand
 * inside its cell, so inside its cube: from the 2^8s up, every shard of a
 * town at a port is behind the cube's faces, glint and all. A glint is a lens
 * effect, not a thing in the world, so a block's cube does not hide one that
 * stands inside it: the glint is drawn just in front of the face its line of
 * sight enters by (the glints' vertex shader, FarShardGlints.tsx), on the same
 * pixel, and still behind anything else in front of it (terrain, a shard,
 * another block's cube it is not inside). A glint outside every cube is drawn
 * where it is, so one behind a cube stays hidden by it.
 *
 * Each shell is one cube as drawn: its centre and half its edge in the world
 * frame, and the turn that takes the world into the cube's own frame (the
 * selected block's cube spins; the others stand square). StopCubes writes
 * them each frame, after sizing its cubes.
 */

/** The most shells: one per cube StopCubes draws (its MAX_CUBES is this). */
export const MAX_BLOCK_SHELLS = 24

/**
 * The shells: `count` of them. `boxes` holds four numbers each (the cube's
 * centre x, y, z and half its edge), `turns` four (the quaternion x, y, z, w
 * from the world into the cube's frame: its own turn, inverted).
 */
export const blockShells = { boxes: new Float32Array(MAX_BLOCK_SHELLS * 4), turns: new Float32Array(MAX_BLOCK_SHELLS * 4), count: 0 }

/** Adds a cube at (`x`, `y`, `z`) with edge `side`, turned by the quaternion (`qx`, `qy`, `qz`, `qw`); none past MAX_BLOCK_SHELLS. */
export function addShell(x: number, y: number, z: number, side: number, qx: number, qy: number, qz: number, qw: number): void {
  const n = blockShells.count
  if (n >= MAX_BLOCK_SHELLS) return
  const b = blockShells.boxes, t = blockShells.turns, j = n * 4
  b[j] = x; b[j + 1] = y; b[j + 2] = z; b[j + 3] = side / 2
  // Inverted: a unit quaternion's inverse is its conjugate.
  t[j] = -qx; t[j + 1] = -qy; t[j + 2] = -qz; t[j + 3] = qw
  blockShells.count = n + 1
}

/** `v` turned by the unit quaternion at `q[j..j+3]` (x, y, z, w), into `out`. */
function turn(q: ArrayLike<number>, j: number, vx: number, vy: number, vz: number, out: number[]): void {
  const qx = q[j]!, qy = q[j + 1]!, qz = q[j + 2]!, qw = q[j + 3]!
  // v + 2 q.xyz x (q.xyz x v + w v)
  const cx = qy * vz - qz * vy + qw * vx, cy = qz * vx - qx * vz + qw * vy, cz = qx * vy - qy * vx + qw * vz
  out[0] = vx + 2 * (qy * cz - qz * cy)
  out[1] = vy + 2 * (qz * cx - qx * cz)
  out[2] = vz + 2 * (qx * cy - qy * cx)
}

/**
 * How far along its line of sight from `eye` a glint at `p` (both in the
 * world frame) is drawn, as a share of its true distance: 1 where it is, or
 * less, just in front of the face of the cube it stands inside (the nearest,
 * if several), when the eye is outside that cube. The shader's rule
 * (GLINT_LIFT_GLSL), in its words, for the tests.
 */
export function glintLiftShare(eye: readonly number[], p: readonly number[], boxes: ArrayLike<number>, turns: ArrayLike<number>, n: number): number {
  const len = Math.hypot(p[0]! - eye[0]!, p[1]! - eye[1]!, p[2]! - eye[2]!)
  if (!(len > 0)) return 1
  let t = len
  const lp = [0, 0, 0], lo = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const j = i * 4, h = boxes[j + 3]!
    turn(turns, j, p[0]! - boxes[j]!, p[1]! - boxes[j + 1]!, p[2]! - boxes[j + 2]!, lp)
    if (Math.abs(lp[0]!) >= h || Math.abs(lp[1]!) >= h || Math.abs(lp[2]!) >= h) continue
    turn(turns, j, eye[0]! - boxes[j]!, eye[1]! - boxes[j + 1]!, eye[2]! - boxes[j + 2]!, lo)
    if (Math.abs(lo[0]!) < h && Math.abs(lo[1]!) < h && Math.abs(lo[2]!) < h) continue
    let enter = -Infinity
    for (let k = 0; k < 3; k++) {
      let d = (lp[k]! - lo[k]!) / len
      if (Math.abs(d) < 1e-9) d = d < 0 ? -1e-9 : 1e-9
      const a = (-h - lo[k]!) / d, b = (h - lo[k]!) / d
      enter = Math.max(enter, Math.min(a, b))
    }
    enter -= h * 0.01
    if (enter > 0 && enter < t) t = enter
  }
  return t / len
}

/**
 * The same rule in GLSL, for a vertex shader with `uBlockBoxes`,
 * `uBlockTurns` and `uBlockCount`: `glintLift(world)` is the share of the
 * glint's view-space place to project (multiply `mv.xyz` by it: the view is
 * a rigid move, so distances along the line of sight are the world's).
 */
export const GLINT_LIFT_GLSL = /* glsl */ `
uniform vec4 uBlockBoxes[${MAX_BLOCK_SHELLS}];
uniform vec4 uBlockTurns[${MAX_BLOCK_SHELLS}];
uniform int uBlockCount;
vec3 glintTurn(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
float glintLift(vec3 p) {
  float len = length(p - cameraPosition);
  if (len <= 0.0) return 1.0;
  float t = len;
  for (int i = 0; i < ${MAX_BLOCK_SHELLS}; i++) {
    if (i >= uBlockCount) break;
    vec4 b = uBlockBoxes[i];
    vec3 lp = glintTurn(uBlockTurns[i], p - b.xyz);
    if (any(greaterThanEqual(abs(lp), vec3(b.w)))) continue;
    vec3 lo = glintTurn(uBlockTurns[i], cameraPosition - b.xyz);
    if (all(lessThan(abs(lo), vec3(b.w)))) continue;
    vec3 d = (lp - lo) / len;
    // A line of sight along a face never meets that pair of faces; either sign of a tiny step says so.
    d = mix(vec3(1e-9), d, step(vec3(1e-9), abs(d)));
    vec3 a = (vec3(-b.w) - lo) / d;
    vec3 c = (vec3(b.w) - lo) / d;
    vec3 near = min(a, c);
    float enter = max(max(near.x, near.y), near.z) - b.w * 0.01;
    if (enter > 0.0 && enter < t) t = enter;
  }
  return t / len;
}
`
