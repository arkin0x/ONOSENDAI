/**
 * podModel.ts - the Swarm Pod's look: the Hex Hive (owner, 2026-12-17: "Hex
 * hive is my pick"), twin honeycomb drums of seven hexagonal tubes each,
 * swung out on a crossbar over the shoulders, a Chronite hub on the spine.
 * It is drawn on the pod's blueprint card and stands as the pod's prize toy;
 * the hotbar keeps the rendered remote (assets/swarm-pod.png), and nothing
 * is worn on the avatar's back yet.
 *
 * An original model made for the app, bundled as a built-in object like the
 * Compiler (compilerModel.ts), never one of the owner's private kits. Its
 * parts travel inside it (DECK-0003 §1.10), keyed under the zero pubkey, so
 * it draws with no fetch; it is read only when first drawn, and a read that
 * failed is forgotten, so the next use tries again (as quarryModel.ts).
 */

import { fromPayload, type ShardModel } from 'sno-core/shards'
import { keepOwnTable } from '../carried'

/** The key its carried parts are filed under. */
export const POD_AUTHOR = '0'.repeat(64)

let model: Promise<ShardModel | null> | null = null

/** The Swarm Pod's model, read once. */
export function podModel(): Promise<ShardModel | null> {
  const p = model ??= import('./swarmPodHexHive.sno.json').then((m) => {
    const s = fromPayload((m as { default: unknown }).default, 'swarm-pod-hex-hive')
    const kept = s ? keepOwnTable(s, POD_AUTHOR) : null
    if (!kept) model = null
    return kept
  }).catch(() => { model = null; return null })
  return p
}
