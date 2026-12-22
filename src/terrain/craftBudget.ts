/**
 * craftBudget.ts - how each chunk's crafted pieces are drawn, so the whole view keeps within CORNERS_VIEW
 * (lib/materials/craft/limit.ts) however much is built round you. The nearest chunks have theirs first: whole, or without the
 * finest parts in the middle distance. One there is no room for is drawn in plain sealed blocks of the same metal, and
 * where there is no room for that, as every other block is.
 */

import { CORNERS_VIEW } from '../lib/materials/craft/limit'

export type CraftLook = 'near' | 'far' | 'plain' | 'blocks'

/** Past this many blocks from the eye a chunk's crafted pieces are drawn without the finest parts, and under the first they are drawn whole again. */
export const CRAFT_FAR: readonly [near: number, far: number] = [32, 40]
/** How much nearer, in blocks, another chunk must be to take the room of one already drawn whole: nothing flickers as you walk between two. */
const HOLD = 8

/** What a chunk asks for (limit.ts askOf), how far it is from the eye in blocks, and how it is drawn now (null for not yet). */
export interface CraftAsk { near: number; plain: number; away: number; look: CraftLook | null }

/** Every chunk's look, by its key. */
export function craftLooks<K>(chunks: ReadonlyMap<K, CraftAsk>): Map<K, CraftLook> {
  const held = (c: CraftAsk): number => c.away - (c.look === 'near' || c.look === 'far' ? HOLD : 0)
  const out = new Map<K, CraftLook>()
  let left = CORNERS_VIEW
  for (const [k, c] of [...chunks].sort((a, b) => held(a[1]) - held(b[1]))) {
    const look: CraftLook = c.near <= left ? (c.away > CRAFT_FAR[c.look === 'far' ? 0 : 1] ? 'far' : 'near') : c.plain <= left ? 'plain' : 'blocks'
    left -= look === 'blocks' ? 0 : look === 'plain' ? c.plain : c.near
    out.set(k, look)
  }
  return out
}
