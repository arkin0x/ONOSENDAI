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
 * stands inside it: the glint is drawn at the cube's near side (the glints'
 * vertex shader, FarShardGlints.tsx), and still behind anything else in front
 * of it (terrain, a shard, another block's cube it is not inside).
 *
 * Each shell is a sphere round one cube, its centre in the world frame and
 * its radius half the cube's diagonal, so a spinning cube's every turn is
 * inside it. StopCubes writes them each frame, after sizing its cubes.
 */

/** The most shells the glints test against: StopCubes draws at most 24 cubes. */
export const MAX_BLOCK_SHELLS = 32

/** The shells: `count` of them, each four numbers (x, y, z, radius) in `data`. */
export const blockShells = { data: new Float32Array(MAX_BLOCK_SHELLS * 4), count: 0 }

/** A cube's shell radius for an edge of `side` render units: half its diagonal. */
export function shellRadius(side: number): number {
  return side * 0.8660254037844386
}

/**
 * Where a glint `p` (view space: the eye at the origin) is drawn, given the
 * shells (`shells` in view space, `n` of them): at its own place, or, inside a
 * shell the eye is outside of, just in front of where its line of sight
 * enters that shell. Only how far along its line of sight it is changes, so it
 * lands on the same pixel. The shader's rule (GLINT_LIFT_GLSL), in its words,
 * for the tests.
 */
export function liftedGlint(p: readonly [number, number, number], shells: ArrayLike<number>, n: number): [number, number, number] {
  const len = Math.hypot(p[0], p[1], p[2])
  if (!(len > 0)) return [p[0], p[1], p[2]]
  const dx = p[0] / len, dy = p[1] / len, dz = p[2] / len
  let t = len
  for (let i = 0; i < n; i++) {
    const cx = shells[i * 4]!, cy = shells[i * 4 + 1]!, cz = shells[i * 4 + 2]!, r = shells[i * 4 + 3]!
    const ox = p[0] - cx, oy = p[1] - cy, oz = p[2] - cz
    if (ox * ox + oy * oy + oz * oz >= r * r) continue
    const cc = cx * cx + cy * cy + cz * cz
    if (cc <= r * r) continue
    const tc = dx * cx + dy * cy + dz * cz
    const enter = tc - Math.sqrt(Math.max(r * r - (cc - tc * tc), 0)) - r * 0.01
    if (enter > 0 && enter < t) t = enter
  }
  return [dx * t, dy * t, dz * t]
}

/**
 * The same rule in GLSL, for a vertex shader with `uBlockShells` (vec4, world
 * frame) and `uBlockShellCount`: `glintLift(mv)` is the view-space place to
 * project.
 */
export const GLINT_LIFT_GLSL = /* glsl */ `
uniform vec4 uBlockShells[${MAX_BLOCK_SHELLS}];
uniform int uBlockShellCount;
vec3 glintLift(vec3 p) {
  float len = length(p);
  if (len <= 0.0) return p;
  vec3 dir = p / len;
  float t = len;
  for (int i = 0; i < ${MAX_BLOCK_SHELLS}; i++) {
    if (i >= uBlockShellCount) break;
    vec4 s = uBlockShells[i];
    vec3 c = (viewMatrix * vec4(s.xyz, 1.0)).xyz;
    vec3 o = p - c;
    if (dot(o, o) >= s.w * s.w) continue;
    float cc = dot(c, c);
    if (cc <= s.w * s.w) continue;
    float tc = dot(dir, c);
    float enter = tc - sqrt(max(s.w * s.w - (cc - tc * tc), 0.0)) - s.w * 0.01;
    if (enter > 0.0 && enter < t) t = enter;
  }
  return dir * t;
}
`
