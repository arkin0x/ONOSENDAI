/**
 * batteryModel.ts - the Missile Battery's look (owner, 2026-12-25: "missile battery is missing its 3D graphic"): four
 * honeycomb drums of the Swarm Pod's missiles, seven tubes each as the Hex Hive's, racked round a pointed Chronite
 * mast and leaning out, on four swept blades. It is drawn on the battery's blueprint card, stands as its prize toy and
 * turns on the tap card and the bag's prize row.
 *
 * An original model made for the app, bundled as a built-in object like the Hex Hive (podModel.ts), never one of the
 * owner's private kits. Its parts travel inside it (DECK-0003 §1.10), keyed under the zero pubkey, so it draws with
 * no fetch; it is read only when first drawn, and a read that failed is forgotten, so the next use tries again.
 */

import { fromPayload, type ShardModel } from 'sno-core/shards'
import { keepOwnTable } from '../carried'

/** The key its carried parts are filed under. */
export const BATTERY_AUTHOR = '0'.repeat(64)

let model: Promise<ShardModel | null> | null = null

/** The Missile Battery's model, read once. */
export function batteryModel(): Promise<ShardModel | null> {
  const p = model ??= import('./missileBattery.sno.json').then((m) => {
    const s = fromPayload((m as { default: unknown }).default, 'missile-battery')
    const kept = s ? keepOwnTable(s, BATTERY_AUTHOR) : null
    if (!kept) model = null
    return kept
  }).catch(() => { model = null; return null })
  return p
}
