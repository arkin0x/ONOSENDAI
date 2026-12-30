/**
 * wellTakes.ts - whether a gravity well takes the shard lined up now (`?wellbuild=1`, store/wellShardTurn.ts
 * wellTakesPlacing), written by the terrain's frame (scene/TerrainLayer.tsx) and read by the world's placing ghost
 * (scene/ShardGhost.tsx), which is not drawn then. Its own module, so the ghost and useShards import nothing of the
 * placing.
 */

import { create } from 'zustand'

/**
 * `now`: the well takes the lined-up shard. `aim`: the cross is on a valid cell of a sandbox well's height now; MAIN's
 * placing is never refused as too close then (store/mainPlace.ts beginMainPlacing): the well, not the world's crosshair
 * cell, says where a shard goes.
 */
export const wellTakes: { now: boolean; aim: boolean } = { now: false, aim: false }

/**
 * The well cell a lined-up shard would go to now, as the spot a placement there is kept under (store/wellShardTurn.ts
 * wellSpot), or null when no well takes it: the cards' PLACED HERE reads it as the world's spot (useShards atLastSpot).
 * Written only when it changes.
 */
export const useWellSpot = create<{ spot: string | null }>(() => ({ spot: null }))
export function setWellSpot(spot: string | null): void {
  if (useWellSpot.getState().spot !== spot) useWellSpot.setState({ spot })
}
