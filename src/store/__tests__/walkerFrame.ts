/**
 * walkerFrame.ts - a test shard's geometry, written in the walker's frame.
 *
 * WALK's tests set faces where a walker meets them: a floor whose top is the
 * plane the walker's point moves in, a wall one gibson ahead of it, a face it
 * touches at the start of a step. A walker is a point at the centre of its
 * gibson, and until 2026-11-28 a shard's origin was drawn there too, so a
 * test wrote those faces on whole units from the shard's origin.
 *
 * A shard's origin is now drawn at its gibson's low corner in its own frame
 * (lib/space.ts shardOriginPoint; DECK-0003 §1.12): half a gibson down X and
 * Y, and half a gibson up Cyberspace's Z, from the walker's point. A test
 * that means its faces to sit where they sat, relative to the walker, moves
 * its geometry half a gibson the other way, here, once: every scenario,
 * touching cases included, and every expectation stays exactly what it was.
 * What changed for shapes built on whole units is pinned by
 * scene/__tests__/shardOriginCorner.test.ts.
 *
 * In the model's held frame Z is Cyberspace's (sno-core holds a model with
 * the wire's Z negated), so the move is (+1/2, +1/2, -1/2) gibsons, in
 * ticks of the shard's own lattice: 60 at unit 0, 30 at unit 1, 15 at unit 2.
 * A placement's offset is moved with the vertices, so a shard that places its
 * walls moves them too; only the shard in the world is moved, never one it
 * places, which moves with it.
 */

import type { ShardModel } from 'sno-core/shards'

/** `shard` with every vertex and placement moved half a gibson, so its faces sit where the walker's frame puts them. */
export function inWalkerFrame<T extends ShardModel>(shard: T): T {
  const h = 60 / 2 ** shard.unit
  // From unit 3 up half a gibson is not a whole tick: no vertex can be written
  // there, and no face of such a shard can lie in a walker's plane at all.
  // It is left as it is, and a test at such a unit expects its faces half a
  // gibson from the walker (walkWalls.test.ts, the monument cases).
  if (!Number.isInteger(h)) return shard
  const move = [h, h, -h]
  const vertices = shard.vertices.map((v) => {
    const total = [0, 1, 2].map((k) => v.p[k] * 120 + (v.t?.[k] ?? 0) + move[k])
    const p = total.map((t) => Math.floor(t / 120)) as [number, number, number]
    const t = total.map((x, k) => x - p[k] * 120) as [number, number, number]
    const { t: _t, ...rest } = v
    return t.some((x) => x !== 0) ? { ...rest, p, t } : { ...rest, p }
  })
  const parts = shard.parts?.map((part) => ({ ...part, at: part.at.map((a, k) => a + move[k]) as typeof part.at }))
  return { ...shard, vertices, ...(parts ? { parts } : {}) }
}
