/**
 * bodyRoom.ts - the walker's width against the builds on a well's curved surface (`?wellbuild=1`): held BODY_ROOM from
 * every block and every still shard it meets, level, at every height of its body, whichever way it comes at them
 * (owner, 2027-01-02: "try running up against it from every side with your avatar. Then do it from different camera
 * angles along each axis; you'll find that the avatar's collision with the cube is uneven").
 *
 * The sweeps (collide.ts for blocks, shardWalls.ts for shards) stop the walker's line at a face. A line has no width,
 * so what it came to rest at depended on the way it came: straight at a face a hair short of it, aslant further, at a
 * corner wherever its line passed by. This holds the body BODY_ROOM off every face round it, measured level along many
 * ways at five heights, the same on every face of the well and every side of a build. Off a well, fluid WALK holds the
 * walker FLUID_WALL_REACH from its gibson's middle, so BODY_ROOM from a block's face: the same room.
 *
 * A face that can be stepped onto (a single layer, or a low shard, with room over it) is a stair's riser, not a wall: it
 * is left to the sweep, which steps up onto it when the feet reach it.
 *
 * Pure maths in the well's frame (gibsons from its centre), nothing drawn, nothing sent.
 */

import { FLUID_WALL_REACH } from '../fluidWalk'

type V = Float64Array | number[]

/** How near a face of a build the walker's middle comes, gibsons: as near as fluid WALK comes to a block's face off a well. */
export const BODY_ROOM = 0.5 - FLUID_WALL_REACH

/** The heights over the feet the room is measured at, gibsons: a hair over the ground, up to a hair under the head. */
const HEIGHTS = [0.05, 0.25, 0.5, 0.75, 0.95]
/** How many level ways it is measured along: every 11.25 degrees, so a flat face is found to within 2% of its distance, and the next push finds the rest. */
const WAYS = 32
/** How far past the room the first look goes, as a share of it. */
const LOOK = 1.25
/** At most this many pushes a step: a corner takes two. */
const PUSHES = 3

/**
 * What the walker meets along a level ray: `probe(o, d, reach, height)` is how far along the unit way `d` from `o` the
 * first face is (within `reach`), or NaN for none or for a face that can be stepped onto; `height` is how far `o` is over
 * the feet.
 */
export type RoomProbe = (o: readonly number[], d: readonly number[], reach: number, height: number) => number

const O = [0, 0, 0]
const D = [0, 0, 0]
const E1 = [0, 0, 0]
const E2 = [0, 0, 0]

/**
 * The walker at `p` pushed out, level, until its body is BODY_ROOM from every face `probe` finds, its speed toward them
 * gone (`v`). `inside(p)`: whether a body standing at `p` is in a build; a push that would put it in one is not made.
 * Whether it moved.
 */
export function keepRoom(p: V, v: V, probe: RoomProbe, inside: (p: V) => boolean): boolean {
  let moved = false
  for (let n = 0; n < PUSHES; n++) {
    const r = Math.hypot(p[0], p[1], p[2])
    if (r < 1e-9) return moved
    const ux = p[0] / r, uy = p[1] / r, uz = p[2] / r
    // Two level ways square to up and each other.
    const ax = Math.abs(ux) < 0.9 ? 1 : 0, ay = ax ? 0 : 1
    E1[0] = uy * 0 - uz * ay; E1[1] = uz * ax - ux * 0; E1[2] = ux * ay - uy * ax
    const l1 = Math.hypot(E1[0], E1[1], E1[2])
    E1[0] /= l1; E1[1] /= l1; E1[2] /= l1
    E2[0] = uy * E1[2] - uz * E1[1]; E2[1] = uz * E1[0] - ux * E1[2]; E2[2] = ux * E1[1] - uy * E1[0]
    // The nearest face round the body: its distance and the way to it.
    // Looked for a little past the room: round a corner's edge a way a step of WAYS off the nearest meets a face beyond
    // the edge up to 10% further off, and would miss a face just inside the room.
    let least = BODY_ROOM * LOOK, bestA = NaN, bestH = 0
    const at = (h: number, a: number, reach: number): number => {
      O[0] = p[0] + ux * h; O[1] = p[1] + uy * h; O[2] = p[2] + uz * h
      const c = Math.cos(a), s = Math.sin(a)
      D[0] = E1[0] * c + E2[0] * s; D[1] = E1[1] * c + E2[1] * s; D[2] = E1[2] * c + E2[2] * s
      return probe(O, D, reach, h)
    }
    for (const h of HEIGHTS) {
      for (let k = 0; k < WAYS; k++) {
        const a = (k / WAYS) * Math.PI * 2
        const t = at(h, a, least)
        if (t < least) { least = t; bestA = a; bestH = h }
      }
    }
    if (Number.isNaN(bestA)) return moved
    // The way to the nearest face found to a finer turn (round a corner's edge the nearest way is any way at all).
    for (let span = Math.PI / WAYS; span > Math.PI / (WAYS * 16); span /= 2) {
      for (const a of [bestA - span, bestA + span]) {
        const t = at(bestH, a, least)
        if (t < least) { least = t; bestA = a }
      }
    }
    if (least >= BODY_ROOM - 1e-6) return moved
    const c0 = Math.cos(bestA), s0 = Math.sin(bestA)
    const wx = E1[0] * c0 + E2[0] * s0, wy = E1[1] * c0 + E2[1] * s0, wz = E1[2] * c0 + E2[2] * s0
    const by = BODY_ROOM - least
    const was0 = p[0], was1 = p[1], was2 = p[2]
    p[0] -= wx * by; p[1] -= wy * by; p[2] -= wz * by
    // Kept at its height over the centre: the push is level.
    const r2 = Math.hypot(p[0], p[1], p[2])
    p[0] *= r / r2; p[1] *= r / r2; p[2] *= r / r2
    if (inside(p)) { p[0] = was0; p[1] = was1; p[2] = was2; return moved }
    moved = true
    const toward = v[0] * wx + v[1] * wy + v[2] * wz
    if (toward > 0) { v[0] -= toward * wx; v[1] -= toward * wy; v[2] -= toward * wz }
  }
  return moved
}
