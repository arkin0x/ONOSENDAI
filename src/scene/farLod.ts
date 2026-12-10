/**
 * farLod.ts: a world shard's entry in the size cull (scene/farCull.ts), handed
 * to everything it draws, so what it draws can ask its form without a render.
 *
 * ShardMesh renders its vertex dots as shown or not by the entry's form at
 * the time (FarCull keeps them so between renders, showDetail), and its
 * per-frame work, and that of its billboards and halos, sleeps below FULL
 * (lodSleeps). Null outside the world's shards (the bench, TV's finds,
 * thumbnails): nothing there changes.
 */

import { createContext } from 'react'
import type { FarCullEntry } from './farCull'

export const FarLod = createContext<FarCullEntry | null>(null)
