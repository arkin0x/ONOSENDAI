/**
 * defaultHammerModel.ts - the default hammer's look, a design study (owner, 2026-12-26: "a default hammer that gets
 * replaced by the compiler ... metallic and utilitarian looking, with a worn yellow spraypaint job on part of the
 * handle side ... more chunky in the hilt and overall smaller than the compiler, but still a 2 hander. the head of the
 * hammer should be a fireman style with a hook on the back, also spraypainted yellow and worn").
 *
 * In the game as the Hammer (lib/terrain/terrainDb.ts HAMMER_ID): held as the Compiler is (terrain/HeldCompiler.tsx
 * HeldHammer), and lying in the world where it falls out of the third block taken (scene/HammerPickup.tsx).
 *
 * An original model made for the app, bundled as a built-in object the way the Compiler is (compilerModel.ts): one
 * solid body with a colour on each face and its light baked in, its one glowing part (the finding band over the grip)
 * carried inside it (DECK-0003 §1.10), keyed under the zero pubkey, so it draws with no fetch; read only when first
 * drawn. Its axes are the Compiler's, so it can be held the same way (terrain/HeldCompiler.tsx): the haft along Y, the
 * head's long axis X with the striking face at -X and the hook at +X. (Turned half round its haft from the design
 * study's, owner 2026-12-26: "its facing the wrong way": held so, its face leads the blow and the hook trails.)
 */

import { fromPayload, type ShardModel } from 'sno-core/shards'
import { keepOwnTable } from '../carried'

/** The key its carried part is filed under. */
export const DEFAULT_HAMMER_AUTHOR = '0'.repeat(64)

/**
 * Where a hand would hold it, in the model's own units, as HeldCompiler.tsx has the Compiler's (GRIP_Y -3, HEAD_Y 5,
 * HEAD_HALF 3.45): the top of the grip, the middle of the head, and how far the striking face and the hook's point
 * reach from the haft. The whole tool is 10.9 long, the Compiler 14.75.
 */
export const DEFAULT_HAMMER_HOLD = { gripY: -1.6, headY: 4.25, faceX: -2.17, hookX: 3.4 } as const

let model: Promise<ShardModel | null> | null = null

/** The default hammer's model, read once; a read that failed is forgotten, so the next use tries again. */
export function defaultHammerModel(): Promise<ShardModel | null> {
  const p = model ??= import('./defaultHammer.sno.json').then((m) => {
    const s = fromPayload((m as { default: unknown }).default, 'default-hammer')
    const kept = s ? keepOwnTable(s, DEFAULT_HAMMER_AUTHOR) : null
    if (!kept) model = null
    return kept
  }).catch(() => { model = null; return null })
  return p
}
