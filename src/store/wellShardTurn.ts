/**
 * wellShardTurn.ts - a shard put on a gravity well's surface through the world's own placing (`?wellbuild=1`,
 * store/wellBuilds.ts). The first PLACE with a shard in hand lines it up as anywhere (store/hotbarPlace.ts
 * placeHeldFromMain: the cards, TURN among them); while the cross is on a well, the well takes it: its ghost stands in
 * the well's cell on the well's local up (scene/WellBuilds.tsx), the world's ghost is not drawn (scene/ShardGhost.tsx),
 * and PLACE, or the cards' own PLACE, puts it in that cell (placeOnWell), lined up again after as anywhere.
 *
 * Its facing: toward the player by default, in quarter steps (lib/wellGrid/shardPose.ts facingSpin), and the TURN
 * card's Y (BUILD's Z) adds its quarter turns on top. Its X and Z turns are not a well's: a shard on a well stands up.
 */

import { wellBuildOn } from '../lib/wellGrid/switch'
import { heldInHand } from '../lib/terrain/hotbarSlots'
import { useShards } from './useShards'
import { useTerrain, headNow, terrainSession } from './useTerrain'
import { useCyberspace } from './useCyberspace'
import { buildAt } from '../lib/buildCursor'
import { busy, linedUpHeld, startHeld } from './hotbarPlace'
import { endMainPlacing, mainPlacing, placeMainAt } from './mainPlace'
import { nearWellBuild, placeOnWell, shardInHand, wellAim } from './wellBuilds'

/** The quarter turns about up the lined-up TURN card adds to a shard's facing on a well (its Y), else none. */
export function wellQuarters(): number {
  const s = useShards.getState()
  return s.pending?.type === 'shard' ? s.deployTurn[1] : 0
}

/** Whether the well takes the shard lined up now: the sandbox on, the cross on a well's cell, the hand's shard lined up. */
export function wellTakesPlacing(): boolean {
  return wellBuildOn() && !!wellAim.now?.target && shardInHand() !== null && useShards.getState().pending?.type === 'shard' && linedUpHeld()
}

/**
 * Whether the hand's shard is lined up with the world's aim beside a sandbox well (within its reach over the shell):
 * nothing is built world-aligned beside a well (the spec draft's §1), so the world's ghost is not drawn there and its
 * PLACE does not go out (deployOnWell). VIEW's PLACE HERE lines up at its cursor: the same.
 */
export function linedUpBesideWell(): boolean {
  const s = terrainSession
  const at = buildAt(useCyberspace.getState())
  if (!wellBuildOn() || !s || useShards.getState().pending?.type !== 'shard') return false
  const o = s.world.origin
  return nearWellBuild(o, s.plane, { x: Number(at.x - o.x) + 0.5, y: Number(at.y - o.y) + 0.5, z: Number(at.z - o.z) + 0.5 })
}

/** What the cards' PLACE says beside a well when the cross is not on its surface: no world-aligned shard there. */
export const ON_THE_WELL = 'Place it on the well\'s surface.'

/**
 * The cards' PLACE while the well takes the shard: into the well's cell instead of the world. Beside a well with the
 * cross off its surface, refused (ON_THE_WELL). True when it took the press.
 */
export function deployOnWell(): boolean {
  const aim = wellAim.now
  if (aim && wellTakesPlacing()) { placeOnWell(aim, wellQuarters()); return true }
  if (linedUpBesideWell()) { useTerrain.getState().say(ON_THE_WELL); return true }
  return false
}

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
