/**
 * wellNudgeHook.ts - where the placing cursor's arrows go first (`?wellbuild=1`): while a gravity well takes the shard
 * lined up, store/wellShardTurn.ts steps its cell in the well face's own frame (lib/wellGrid/wellStep.ts) instead of
 * the world's X, Y and Z. Its own module, with nothing in it, so the cyberspace store and the cursor's steps import
 * nothing of the placing.
 *
 * `step`: one arrow along `dir` (the screen's, lib/moves.ts moveDirection). VIEW's cursor (`cursor` given) answers with
 * where the cursor goes now, or true when nothing moves; over MAIN (`cursor` null), true when the well took it. False:
 * the world's step, as ever. `takes`: whether the well takes the arrows now (none is dimmed then).
 */

import type { AxisDirection, Position } from '../lib/space'

export const wellNudgeHook: {
  step: ((dir: AxisDirection, cursor: Position | null) => Position | boolean) | null
  takes: (() => boolean) | null
} = { step: null, takes: null }
