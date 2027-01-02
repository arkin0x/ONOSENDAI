/**
 * wellShardTurn.ts - a shard put on a gravity well through the world's own placing (`?wellbuild=1`,
 * store/wellBuilds.ts). Whatever lined the shard up (the hand's PLACE, the bag, the workshop, PLACE A COPY from the
 * shard feed), while the cross is on a valid cell of a well's height (on its ground, on a build, or in the air inside
 * its shell) the well takes it: its ghost stands in that cell on the well's local up (scene/WellBuilds.tsx), the
 * world's ghost is not drawn (scene/ShardGhost.tsx), and PLACE, the cards' PLACE or HIDE, HIDE ANYWAY included (every
 * way into useShards deploy), puts it there (placeShardOnWell), lined up again after as anywhere. With the cross off
 * every well's height, the world's placing goes on as anywhere.
 *
 * Its facing: toward the player by default, in quarter steps (lib/wellGrid/shardPose.ts facingSpin), and the TURN
 * card's Y (BUILD's Z) adds its quarter turns on top. Its X and Z turns are not a well's: a shard on a well stands up.
 */

import type { ShardModel } from 'sno-core/shards'
import { wellBuildOn } from '../lib/wellGrid/switch'
import { heldInHand } from '../lib/terrain/hotbarSlots'
import { atLastSpot, takeDeployWhen, useShards } from './useShards'
import { useCyberspace } from './useCyberspace'
import { useWellSpot } from './wellTakes'
import type { Cell } from '../lib/wellGrid/wellGrid'
import { useWorkshop } from './useWorkshop'
import { resolvePartsShared } from '../lib/parts'
import { useTerrain, headNow } from './useTerrain'
import { busy, startHeld } from './hotbarPlace'
import { endMainPlacing, mainPlacing, placeMainAt } from './mainPlace'
import { centreInField, linedLowestSeat, placeShardOnWell, shardSeatedAt, wellAim, wellCursor, wellLook, wellNudge, wellPending, wellShardAim, type WellAim } from './wellBuilds'
import { wellNudgeHook } from './wellNudgeHook'
import { moveNameOf, stepCell } from '../lib/wellGrid/wellStep'
import { cellCentre } from '../lib/wellGrid/wellGrid'
import type { AxisDirection, Position } from '../lib/space'

/**
 * The shard lined up now, from wherever it came, with the id it stands under and its model: null for none, a LIVE
 * LINK (its pose is its author's), a shard going into a chest, or the edit of one already placed in the world.
 */
export function pendingWellShard(): { id: string; model: ShardModel } | null {
  const s = useShards.getState()
  const p = s.pending
  if (p?.type !== 'shard' || p.intoChest || p.edit || s.deployLink || s.deployStatus === 'working') return null
  const model = s.pendingShard()
  return model ? { id: p.shardId, model } : null
}

wellPending.shard = () => pendingWellShard() !== null
wellPending.lined = () => { const p = pendingWellShard(); return p ? { model: p.model, unit: useShards.getState().deployUnit } : null }
// A workshop shard's own size, for one put on a well straight from the hand.
wellPending.unitOf = (id) => useWorkshop.getState().shards.find((x) => x.id === id)?.unit ?? 0
wellPending.modelOf = (id) => (useWorkshop.getState().shards.find((x) => x.id === id) as ShardModel | undefined) ?? null
wellPending.stamp = () => useWorkshop.getState().shards
wellPending.partsOf = (m) => resolvePartsShared(m)

/** The quarter turns about up the lined-up TURN card adds to a shard's facing on a well (its Y), else none. */
export function wellQuarters(): number {
  const s = useShards.getState()
  return s.pending?.type === 'shard' ? s.deployTurn[1] : 0
}

/** Whether the well takes the shard lined up now: the sandbox on, the cross on a valid cell of a well, a shard lined up. */
export function wellTakesPlacing(): boolean {
  return wellBuildOn() && !!wellShardAim()?.target && pendingWellShard() !== null
}

/** The spot a shard placed in `cell` of `well` is kept under (the cards' PLACED HERE, useShards placedElsewhere). */
const cellSpot = (well: string, c: Cell): string => `well:${well}:${c.f}:${c.i}:${c.j}:${c.k}`

/**
 * The spot the cross is on, for the cards' PLACED HERE: the shard it meets, when it meets one, else the cell a shard would
 * go into. Just after a placement the cross meets the shard just placed, as in the world the cursor is still on it, so the
 * cards say PLACED HERE until you move (in the world the spot is the cursor; on a well a shard fills its cell, so the cell
 * before it is free and would otherwise take another at once).
 */
export function wellSpot(aim: WellAim): string | null {
  const h = aim.hit?.cell
  if (!aim.air && h && shardSeatedAt(aim.well.id, h) !== null) return cellSpot(aim.well.id, h)
  return aim.target ? cellSpot(aim.well.id, aim.target) : null
}

/** The lined-up shard into `aim`'s cell. True when it took the press. */
export function placePendingOnWell(aim: WellAim): boolean {
  const p = pendingWellShard()
  if (!p || !aim.target) return false
  // On the spot of the last one: it waits for a move, as the cards' PLACED HERE says (useShards atLastSpot).
  if (wellSpot(aim) === useWellSpot.getState().spot && atLastSpot(useShards.getState(), useCyberspace.getState())) return true
  const t = aim.target
  // Seated in the aimed cell (its origin may be under it, or over it: store/wellBuilds.ts settledShardCell).
  const before = shardSeatedAt(aim.well.id, t) !== null
  // At the size the cards say (SCALE), as the world places it.
  const placed = placeShardOnWell(aim, p.id, p.model, wellQuarters(), useShards.getState().deployUnit)
  // In the cell now: the cards go on as after any placement (lined up again, the count, DONE).
  if (!before && shardSeatedAt(aim.well.id, t) !== null) useShards.getState().placedElsewhere(cellSpot(aim.well.id, t))
  return placed
}

/** Every way into deploy() (PLACE, the cards' PLACE, HIDE, HIDE ANYWAY, the pad) while the well takes it: into the well's cell. */
export function deployOnWell(): boolean {
  const aim = wellShardAim()
  if (!aim || !wellTakesPlacing()) return false
  return placePendingOnWell(aim)
}

takeDeployWhen(deployOnWell)

/**
 * The first PLACE with a shard in hand while the cross is on a well: the shard lined up as anywhere (its cards, TURN
 * among them), with the world's aim parked at your head and following the look (mainPlace placeMainAt), never refused
 * as too close: the well, not the world's crosshair cell, says where it goes while the cross is on it. True when it
 * took the press (lined up, or a refusal said).
 */
export function lineUpOnWell(): boolean {
  const st = useTerrain.getState()
  const e = heldInHand(st.inventory)
  if (!e || e.kind !== 'shard' || mainPlacing()) return false
  const why = busy()
  if (why) { st.say(why); return true }
  placeMainAt({ ...headNow() })
  const refused = startHeld(e)
  if (refused) {
    if (useShards.getState().pending !== null) useShards.getState().cancelDeploy()
    endMainPlacing()
    st.say(refused)
  }
  return true
}

/** Whether the placing cursor's arrows step on a well now: a shard lined up that a well takes. */
export function wellTakesArrows(): boolean {
  return wellBuildOn() && pendingWellShard() !== null && !!wellShardAim()?.target
}

/**
 * One of the placing cursor's arrows while a well takes the shard (store/wellNudgeHook.ts): a step in the well face's
 * own frame where the cursor is (lib/wellGrid/wellStep.ts), never along the world's X, Y and Z. Over MAIN (`cursor`
 * null) it adds to the offset held over the cross; in VIEW it moves the cell, and VIEW's cursor to that cell's middle,
 * so the view goes with it.
 */
export function wellStepHook(dir: AxisDirection, cursor: Position | null): Position | boolean {
  if (!wellTakesArrows()) return false
  const aim = wellShardAim()!
  const cs = useCyberspace.getState()
  const name = moveNameOf(dir, cs.screenAxes ?? cs.axes())
  if (!name) return false
  if (cursor === null) {
    if (cs.placeAim === null) return false
    const o = wellNudge.off
    if (name === 'up' || name === 'down') o.up += name === 'up' ? 1 : -1
    else if (name === 'right' || name === 'left') o.right += name === 'right' ? 1 : -1
    else o.away += name === 'away' ? 1 : -1
    // Held to what the layers allow from the cross's own cell, so a press past the top or the ground is not banked.
    const base = wellAim.now?.target ? wellAim.now : wellCursor.now
    // A shard's down goes on under the ground while it still reaches above it (owner, 2027-01-02; shardPose.ts lowestSeat).
    if (base?.target) o.up = Math.max(Math.min(0, linedLowestSeat(base.well.grid)) - base.target.k, Math.min(base.well.grid.layers - 1 - base.target.k, o.up))
    wellNudge.mode = 'main'
    wellNudge.version++
    return true
  }
  const w = aim.well
  const next = stepCell(w.grid, aim.target!, name, wellLook, undefined, linedLowestSeat(w.grid))
  // VIEW's cursor to the middle of that cell (the gibson holding it), so the view follows the shard; under the ground,
  // the ground cell over it, where the shard comes out (the view never goes into the core).
  const origin = w.wild ? { x: w.wild.bx, y: w.wild.by, z: w.wild.bz } : w.at
  const c: [number, number, number] = [0, 0, 0]
  centreInField(w, origin, c)
  const m = cellCentre(w.grid, next.k < 0 ? { ...next, k: 0 } : next)
  const to: Position = { x: origin.x + BigInt(Math.floor(c[0] + m[0])), y: origin.y + BigInt(Math.floor(c[1] + m[1])), z: origin.z + BigInt(Math.floor(c[2] + m[2])) }
  wellNudge.held = { key: w.key, cell: next, cursor: to }
  wellNudge.mode = 'view'
  wellNudge.version++
  return to
}

wellNudgeHook.step = wellStepHook
wellNudgeHook.takes = wellTakesArrows
