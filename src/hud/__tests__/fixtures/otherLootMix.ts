/**
 * otherLootMix.ts - one fixed OTHER LOOT, the same on every run: every kind it can hold (messages and a coin,
 * shards, a sound, a seed, DNA, a chest, a door, a blueprint) and one row archived, signed by fixed keys at fixed
 * times, for comparing what OTHER LOOT draws now with what v2 drew before its tabs (otherLootV2.modal.html, rendered
 * from v2's InventoryPanel.tsx with this mix; otherLootTabsLayout.test.tsx says how).
 */

import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../../lib/events'
import { messageInnerTemplate, type HiddenType } from '../../../lib/hidden'
import type { HeldItem } from '../../../lib/inventory'

/** The moment the mix is looked at (unix ms): set as the clock, so "N d ago" is the same on every run. */
export const MIX_NOW_MS = Date.UTC(2026, 11, 5, 12, 0, 0)

const DAY = 86_400
const key = (n: number): Uint8Array => new Uint8Array(32).fill(n)

/** Whose ITEMS they are. */
export const MIX_OWNER = getPublicKey(key(1))

export function otherLootMix(): HeldItem[] {
  const now = Math.floor(MIX_NOW_MS / 1000)
  let n = 1
  const row = (type: HiddenType, name: string, daysAgo: number, chestName: string, extra: Partial<HeldItem> = {}, tags: string[][] = []): HeldItem => {
    n += 1
    const at = now - daysAgo * DAY - n
    const tpl = messageInnerTemplate(`${name} text`, { x: 1n, y: 2n, z: 3n }, 0, at)
    const ev = finalizeEvent({ ...tpl, tags: [...tpl.tags, ...tags] }, key(n)) as NostrEvent
    return {
      rowKey: `${MIX_OWNER}/${ev.id}`, owner: MIX_OWNER, id: ev.id, type, name, event: ev, author: ev.pubkey, verified: true, source: 'taken',
      place: { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4 },
      from: { chestId: 'c'.repeat(64), chestName }, at, ...(type === 'message' ? { text: `${name} text` } : {}), ...extra,
    }
  }
  return [
    row('message', '"deliver to the skyway court"', 13, 'Abandoned Crate'),
    row('shard', 'basilica-prop-candle-stand', 13, 'Abandoned Crate'),
    row('shard', 'Start line', 21, 'Tutorial course chest'),
    row('message', 'Pieces for a course of your own', 21, 'Tutorial course chest'),
    row('audio', 'Night Drive', 2, 'Wind Chest'),
    row('seed', 'Moss seed', 5, 'Garden box'),
    row('dna', 'Fern DNA', 6, 'Garden box'),
    row('chest', 'Little chest', 8, 'Wind Chest'),
    row('chest', 'Back door', 9, 'Wind Chest', {}, [['door', '3']]),
    row('blueprint', 'Smash crate', 10, 'Wind Chest'),
    row('message', 'cashuAeyJ0b2tlbiI6W119', 7, 'Wind Chest', { text: 'cashuAeyJ0b2tlbiI6W119' }),
    row('shard', 'Platform 4', 22, 'Tutorial course chest', { archived: now - DAY }),
  ]
}
