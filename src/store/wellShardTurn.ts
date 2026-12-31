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
import { useTerrain, headNow } from './useTerrain'
import { busy, startHeld } from './hotbarPlace'
import { endMainPlacing, mainPlacing, placeMainAt } from './mainPlace'
import { buildsOf, placeShardOnWell, wellPending, wellShardAim, type WellAim } from './wellBuilds'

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
// A workshop shard's own size, for one put on a well straight from the hand.
wellPending.unitOf = (id) => useWorkshop.getState().shards.find((x) => x.id === id)?.unit ?? 0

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
  if (!aim.air && h && buildsOf(aim.well.id).shards.has(`${h.f}:${h.i}:${h.j}:${h.k}`)) return cellSpot(aim.well.id, h)
  return aim.target ? cellSpot(aim.well.id, aim.target) : null
}

/** The lined-up shard into `aim`'s cell. True when it took the press. */
export function placePendingOnWell(aim: WellAim): boolean {
  const p = pendingWellShard()
  if (!p || !aim.target) return false
  // On the spot of the last one: it waits for a move, as the cards' PLACED HERE says (useShards atLastSpot).
  if (wellSpot(aim) === useWellSpot.getState().spot && atLastSpot(useShards.getState(), useCyberspace.getState())) return true
  const t = aim.target
  const key = `${t.f}:${t.i}:${t.j}:${t.k}`
  const before = buildsOf(aim.well.id).shards.has(key)
  // At the size the cards say (SCALE), as the world places it.
  const placed = placeShardOnWell(aim, p.id, p.model, wellQuarters(), useShards.getState().deployUnit)
  // In the cell now: the cards go on as after any placement (lined up again, the count, DONE).
  if (!before && buildsOf(aim.well.id).shards.has(key)) useShards.getState().placedElsewhere(cellSpot(aim.well.id, t))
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
