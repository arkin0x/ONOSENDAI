/**
 * groundGrip.ts - a ground vehicle holding to whatever it rides (lib/ships/ground/ride.ts; the Cyber Hornet, owner,
 * 2026-12-29: "as if all shards and blocks are mossveil to the cyber hornet"; 2026-12-30: "it will wrap around shards
 * too right?"). Read from WALK's walls (store/walkWalls.ts), which are the field's blocks and every placed shard alike,
 * so one rule holds for both: no block is read here.
 *
 * | Met while riding | What happens |
 * |---|---|
 * | an outer edge (the ground ends ahead, and a face runs down from it at least the kind's wrapDepth deep) | over it in one step: one gibson on and one down, and down turns onto that face; the speed carries round (store/walkFluid.ts rolledOver) |
 * | a wall ahead (a face two or more high holds the walk: the seat steps up one at most) | up it: down turns onto the wall, and the speed it hit the wall at carries on up it, all of it |
 * | the end of a sheet thinner than wrapDepth, or nothing to wrap onto | off it, as a jump along the way it was going: the walk's own fall, and its failsafe if nothing catches |
 *
 * The view turns to the new up over the turn Mossweave's takes (lib/materials/mossWalls.ts beginViewTurn), which is
 * how the wrap is seen; the way it faces turns with it at once, so its forward is never lost for a frame and it never
 * stops for a wrap. Out of the seat the view comes back upright. Nothing is published for any of it: down is the
 * walk's own, as Mossweave's is.
 */

import { beginViewTurn, PUSH_FRESH_MS, viewWithUp } from '../lib/materials/mossWalls'
import { groundFacing, shipDrive } from '../lib/ships/drive'
import { stepFor, type AxisDirection, type AxisName, type Position } from '../lib/space'
import { walkNow } from '../lib/stallDt'
import { sameDir, upOf } from '../lib/walkDown'
import { walkFacing } from '../lib/walkEye'
import { useCyberspace } from './useCyberspace'
import { fallState, useWalk, walkDown } from './useWalk'
import { fluidCarry, fluidState, fluidWish } from './walkFluid'
import { bodySweep, stepLimit, wallItemsAt } from './walkWalls'

/** In a ground vehicle's seat. */
export const groundSeat = (): boolean => shipDrive.seated && !!shipDrive.ground

/** How high a step its seat climbs as a stair: one gibson. A face two or more high is a wall, ridden up. */
export const GROUND_LIFT = 1n

/** The up the view had before the ride turned it; null while it is upright. */
let home: AxisDirection | null = null
/** How many wraps the ride has made, over an edge and up a wall, and how many times it let go of a face (lettingGo): for tests and the pictures. */
export const groundWraps = { over: 0, up: 0, off: 0 }


const vec = (d: AxisDirection): [number, number, number] => [d.axis === 'x' ? d.dir : 0, d.axis === 'y' ? d.dir : 0, d.axis === 'z' ? d.dir : 0]

/** `v` turned a quarter turn in the plane of `a` and `b` (unit axes at right angles), `a` onto `b`, in place. */
function quarter(v: { x: number; y: number; z: number }, a: AxisDirection, b: AxisDirection): void {
  const A = vec(a), B = vec(b), p = [v.x, v.y, v.z]
  const va = p[0] * A[0] + p[1] * A[1] + p[2] * A[2], vb = p[0] * B[0] + p[1] * B[1] + p[2] * B[2]
  const o = [0, 1, 2].map((i) => p[i] - va * A[i] - vb * B[i] + va * B[i] - vb * A[i])
  v.x = o[0]; v.y = o[1]; v.z = o[2]
}

/** Remember the way it faces now, when the scene has told it. */
function keepFacing(): void {
  if (!walkFacing.valid) return
  groundFacing.valid = true
  groundFacing.x = walkFacing.forward.x; groundFacing.y = walkFacing.forward.y; groundFacing.z = walkFacing.forward.z
}

/** Turn the view so `up` is up (down follows it: store/useWalk.ts), the way it faces turned with it. */
function turnTo(up: AxisDirection): void {
  const cs = useCyberspace.getState()
  const view = viewWithUp(cs.view, up)
  if (view === cs.view) return
  const was = upOf(walkDown())
  keepFacing()
  beginViewTurn(cs.view, view, performance.now())
  if (was.axis !== up.axis) {
    if (groundFacing.valid) quarter(groundFacing, was, up)
    if (walkFacing.valid) { quarter(walkFacing.forward, was, up); quarter(walkFacing.right, was, up) }
  }
  useCyberspace.setState({ view })
}

/** Onto the face whose way out is `up`: home kept from before the first turn, forgotten once upright again. */
function onto(up: AxisDirection): void {
  const was = upOf(walkDown())
  if (!home) home = was
  else if (sameDir(home, up)) home = null
  turnTo(up)
}

const moved = (p: Position, d: AxisDirection, n: bigint): Position => ({ ...p, [d.axis]: p[d.axis] + BigInt(d.dir) * n })

/**
 * The walk's step from `from` to `to` (fluidCross asks it, as it asks Mossweave's rule: store/useWalk.ts CornerHook),
 * under down `g`, `floored` when the walk stands at `to`, `main` the way it goes. Over an outer edge: the step that goes
 * round it, and the turn. Else 'go': ground on, or off a ledge as any walk goes off one.
 */
export function groundCorner(from: Position, to: Position, g: Readonly<AxisDirection>, floored: boolean, main: Readonly<AxisDirection>): 'go' | { along: AxisDirection; turn: () => void } {
  if (main.axis === g.axis || fallState()) return 'go'
  const ride = shipDrive.ground
  if (!ride) return 'go'
  if (lettingGo(from, to, g, main)) return 'go'
  if (floored) return 'go'
  const cs = useCyberspace.getState()
  const step = stepFor(cs.scaleExp)
  const items = wallItemsAt(cs.plane, from)
  const along: AxisDirection = { axis: main.axis, dir: main.dir }
  const back: AxisDirection = { axis: main.axis, dir: main.dir > 0 ? -1 : 1 }
  const down: AxisDirection = { axis: g.axis, dir: g.dir }
  // A hovercraft never goes over an edge (owner, 2026-12-31: "riding over the edge [is] a property unique to cyber
  // bikes"): off it, as a jump along the way it was going, the walk's own fall.
  if (ride.hover) return 'go'
  // One on, level with where it stands: room there, and room one down from it.
  const level = moved(from, along, step)
  if (stepLimit(from, along.axis, along.dir, step, items).reach < step) return 'go'
  if (stepLimit(level, down.axis, down.dir, step, items).reach < step) return 'go'
  // How far under it the face it stands on is (half a gibson for a block, whose walls are centred on their gibsons; a
  // whole one for a shard's face on a whole gibson), and then a face running down from the edge, met from beyond it,
  // half way down each of wrapDepth gibsons under that: a sheet thinner than that is a ledge, left as a jump.
  const k = Number(step)
  const G = vec(down).map((v) => v * k), M = vec(along).map((v) => v * k), B = vec(back).map((v) => v * k * 1.5)
  const top = bodySweep(from, [0, 0, 0], G.map((v) => v * 2), items)
  if (!top) return 'go'
  const s0 = top.s * 2
  for (let n = 1; n <= Math.max(1, ride.wrapDepth); n++) {
    const d = s0 + n - 0.5
    if (!bodySweep(from, [M[0] + G[0] * d, M[1] + G[1] * d, M[2] + G[2] * d], B, items)) return 'go'
  }
  return { along, turn: () => { groundWraps.over++; onto(along) } }
}

/**
 * Riding down a wall (turned off upright: `home` kept), the way that was down before the first turn, onto a face that
 * falls away under it, step by step (the walk's step settles toward its down `g`): the underside of a round shard past its
 * middle. Followed on, it would carry the bike in under the shard into the crease where shard meets ground, with no room
 * to stand there (a ball on the floor: owner, 2026-12-30, the coordinator's "stalls the bike and throws the rider").
 * Instead it lets go there: upright again, its speed turned with it onto the way it faces (away from the shard), and it
 * leaves the face as a jump down to the ground, as off a ledge. A flat wall's edge never settles a step (groundCorner goes
 * round it), so a block is still ridden all the way round.
 */
function lettingGo(from: Position, to: Position, g: Readonly<AxisDirection>, main: Readonly<AxisDirection>): boolean {
  if (!home || main.axis !== home.axis || main.dir === home.dir) return false
  // How far the step settled toward down: none on a flat face.
  if ((to[g.axis] - from[g.axis]) * BigInt(g.dir) <= 0n) return false
  const was = upOf(walkDown())
  const up = home
  home = null
  groundWraps.off++
  turnTo(up)
  const v = fluidState().v as { x: number; y: number; z: number }
  if (was.axis !== up.axis) quarter(v, was, up)
  return true
}

/**
 * One frame of the seat (store/useShip.ts tickShip): a wall it is pushing into takes it up; out of the seat, upright.
 * Fails as nothing met.
 */
export function groundGripFrame(): void {
  try {
    if (!groundSeat()) { if (home) { const up = home; home = null; turnTo(up) } groundFacing.valid = false; return }
    keepFacing()
    const cs = useCyberspace.getState()
    if (!cs.walking || !cs.atHead() || !useWalk.getState().gravity || fallState()) return
    const down = walkDown()
    const now = walkNow()
    // A face that holds the walk now, across down, the way it is driven: a wall. Its way back is the new up.
    for (const [k, held] of fluidState().held) {
      if (held.edge || now - held.at > PUSH_FRESH_MS) continue
      const axis = k[0] as AxisName
      if (axis === down.axis) continue
      const dir: 1 | -1 = k[1] === '+' ? 1 : -1
      if (!(fluidWish[axis] * dir > 0)) continue
      const was = upOf(down)
      groundWraps.up++
      onto({ axis, dir: dir > 0 ? -1 : 1 })
      // All the speed it hit the wall at goes on up it.
      fluidCarry({ axis, dir }, was, now, Infinity)
      return
    }
  } catch { /* a frame that fails meets nothing */ }
}

/** For tests: upright, nothing kept. */
export function resetGroundGrip(): void {
  home = null
  groundFacing.valid = false
  groundWraps.over = 0
  groundWraps.up = 0
  groundWraps.off = 0
}
