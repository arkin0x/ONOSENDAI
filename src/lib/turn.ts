/**
 * turn.ts - a deployed copy turned by quarter turns on X, Y and Z.
 *
 * The deploy bar turns what goes out, never the workshop's model, the way it
 * already sets its size (SCALE) and its bearing on Earth (spin). A quarter
 * turn is exact on the lattice: every point in whole ticks lands on whole
 * ticks, so nothing is rounded, and a proper rotation keeps every face's
 * winding, so fronts stay fronts (DECK-0003 §1.4). Placed objects turn with
 * the points: their origins swing about the model's origin and each takes the
 * same quarter itself (sno-core quarterTurnPart). No spec field is involved:
 * the turn is baked into the copy, so every reader, old or new, draws it as
 * turned (arkinox chose this over a new orientation field, 2026-09-27).
 *
 * Order: X, then Y, then Z, each about the model's own origin, in the model
 * frame the geometry is stored in.
 */

import { quarterTurnPart } from 'sno-core/parts'
import { ticksOf, vertexAt, type ShardModel } from 'sno-core/shards'

/** Quarter turns about X, Y and Z, each 0..3. */
export type Turns = [number, number, number]

/** The plane each axis turns in, taking its first axis toward its second: right-handed positive. */
const PLANE: Array<[0 | 1 | 2, 0 | 1 | 2]> = [[1, 2], [2, 0], [0, 1]]

/** One quarter turn in the plane (a, b), taking a toward b. */
function quarter(p: readonly number[], a: 0 | 1 | 2, b: 0 | 1 | 2): [number, number, number] {
  const q = [p[0], p[1], p[2]] as [number, number, number]
  q[a] = -p[b]
  q[b] = p[a]
  return q
}

/** A direction turned as turnShard turns a model's points: where a side of the model faces once turned. */
export function turnDirection(d: readonly [number, number, number], turns: Turns): [number, number, number] {
  let q = [d[0], d[1], d[2]] as [number, number, number]
  turns.forEach((t, axis) => {
    const [a, b] = PLANE[axis]
    for (let k = 0; k < ((t % 4) + 4) % 4; k++) q = quarter(q, a, b)
  })
  return q
}

/** The shard turned; the same object when there is nothing to turn. */
export function turnShard(s: ShardModel, turns: Turns): ShardModel {
  if (turns.every((t) => ((t % 4) + 4) % 4 === 0)) return s
  let vertices = s.vertices
  let parts = s.parts
  turns.forEach((t, axis) => {
    const [a, b] = PLANE[axis]
    for (let k = 0; k < ((t % 4) + 4) % 4; k++) {
      vertices = vertices.map((v) => vertexAt(quarter(ticksOf(v), a, b), v.c))
      if (parts) parts = parts.map((part) => quarterTurnPart(part, a, b, [0, 0]) ?? part)
    }
  })
  return parts ? { ...s, vertices, parts } : { ...s, vertices }
}

/**
 * How far, in whole model units, a "corner" shard is moved after `turns` so
 * that its origin's gibson stays the gibson it fills (DECK-0003 §1.21).
 *
 * A "corner" shard is drawn from its gibson's low corner, and the gibson runs
 * from there along Cyberspace's +X, +Y and +Z: in this model's frame (the
 * wire's Z negated, the bench's frame) that is the unit cell [0, 1] on every
 * axis. A quarter turn about the origin carries that cell to a neighbour, so
 * a turned shard built on whole units would land a cell off the one the
 * cursor shows. The move takes the turned cell back onto it. Each component
 * is 0 or 1, a whole unit, so the move is a whole number of gibsons at any
 * unit and exact.
 */
export function cornerTurnShift(turns: Turns): [number, number, number] {
  const lo: [number, number, number] = [Infinity, Infinity, Infinity]
  for (let i = 0; i < 8; i++) {
    const q = turnDirection([i & 1, (i >> 1) & 1, (i >> 2) & 1], turns)
    for (let a = 0; a < 3; a++) lo[a] = Math.min(lo[a], q[a])
  }
  // The cell's low corner in this frame is the origin.
  return [0 - lo[0] + 0, 0 - lo[1] + 0, 0 - lo[2] + 0]
}

/**
 * The shard a deploy hides and its ghost shows, turned by the TURN row: the
 * same as turnShard, and a "corner" shard (`corner`) moved by cornerTurnShift
 * so that it stays in the cursor's cell. Both the ghost (scene/ShardGhost)
 * and the deploy (store/useShards posedForDeploy) call this, so what is shown
 * is what lands. A shard drawn from its centre is turned about the centre of
 * its gibson already, and is never moved.
 */
export function turnForDeploy(s: ShardModel, turns: Turns, corner: boolean): ShardModel {
  const turned = turnShard(s, turns)
  if (!corner || turned === s) return turned
  const d = cornerTurnShift(turns)
  if (d[0] === 0 && d[1] === 0 && d[2] === 0) return turned
  const vertices = turned.vertices.map((v) => ({ ...v, p: [v.p[0] + d[0], v.p[1] + d[1], v.p[2] + d[2]] as [number, number, number] }))
  const parts = turned.parts?.map((part) => ({ ...part, at: [part.at[0] + d[0] * 120, part.at[1] + d[1] * 120, part.at[2] + d[2] * 120] as [number, number, number] }))
  return parts ? { ...turned, vertices, parts } : { ...turned, vertices }
}
