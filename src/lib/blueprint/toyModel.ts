/**
 * toyModel.ts - which built-in model a game tool's prize toy stands as
 * (scene/PrizeToys.tsx): the Quarry Charge's Tri-Pack, the Swarm Pod's Hex
 * Hive (owner, 2026-12-17), or the Compiler. The missiles have no model of
 * their own: their toy shows none. The beacon flare's is drawn from its
 * block (lib/flare/flareModel.ts), not read, so it is not chosen here.
 */

import type { ShardModel } from 'sno-core/shards'
import { compilerModel } from './compilerModel'
import { quarryModel } from './quarryModel'
import { podModel } from './podModel'
import { isMissilePrize, isPodPrize, isQuarryPrize } from './gameCard'

/** The reader of a tool prize's toy model, or null where it has none (the missiles). */
export function toyModelFor(prize: { type: string; tool?: string }): (() => Promise<ShardModel | null>) | null {
  if (isMissilePrize(prize)) return null
  if (isPodPrize(prize)) return podModel
  if (isQuarryPrize(prize)) return quarryModel
  return compilerModel
}
