/**
 * wellTakes.ts - whether a gravity well's surface takes the shard lined up now (`?wellbuild=1`, store/wellShardTurn.ts
 * wellTakesPlacing), written by the terrain's frame (scene/TerrainLayer.tsx) and read by the world's placing ghost
 * (scene/ShardGhost.tsx), which is not drawn then. Its own module, so the ghost imports nothing of the placing.
 */
export const wellTakes: { now: boolean } = { now: false }
