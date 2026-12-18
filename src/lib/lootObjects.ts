/**
 * lootObjects.ts: which 3D objects float out of an opened chest (arkinox,
 * 2026-10-30):
 *
 *   "3D objects float out of the chest corresponding to the contents. if
 *   there is one or more messages, a scroll object comes out. if an object
 *   is inside, scale it so it looks small enough to fit in the chest and
 *   then have that float out. if the chest contains an Item, and the item
 *   has a model, make that model float out; if not, have a generic item
 *   object float out. one loot object can represent multiple enclosed
 *   objects (ex. 1 scroll means 1 or more messages.)"
 *
 *   "if an item is in your inventory and in the chest, hide it on the chest
 *   so it feels like you took it."
 *
 * So, from what a chest holds:
 *   - every message, Cashu coins included, and every hidden audio: one
 *     SCROLL for them all (audio is words of another kind, sealed as a
 *     message is; the ruling names messages only, so this is a choice);
 *   - every object (shard): itself, one per model, as TAKE takes one shard
 *     per model (lib/inventory.ts holdsModel);
 *   - every item (key): the model it wears, else the generic ITEM;
 *   - every chest inside: a small treasure chest;
 *   - every blueprint card: a BLUEPRINT sheet of its own, one per card,
 *     with a drawing of what it builds (arkinox, 2026-12-04: "the
 *     blueprints are shown as scrolls... aren't messages shown as scrolls
 *     too? I'd like blueprints to have a blueprint appearance").
 * What is held already is left out, and a loot object left with nothing to
 * stand for goes. Pure: the scene draws them (scene/ChestLoot.tsx).
 */

import type { ShardModel } from 'sno-core/shards'
import type { ChestEntry } from './chests'
import type { LookKind } from './looks'
import { modelPrint } from './inventory'
import { wearOf, type ItemWear } from './itemModel'
import type { NostrEvent } from './events'

/** What a loot object is drawn as. */
export type LootKind = 'scroll' | 'blueprint' | 'shard' | 'item' | 'chest'

/** One object floating out of a chest, standing for one or more of its contents. */
export interface LootObject {
  /** Stable while it stands for the same things: the first content's id, by kind. */
  key: string
  kind: LootKind
  /** The contents it stands for, by id. */
  ids: string[]
  /** For a shard: its model. */
  shard?: ShardModel
  /** For an item that wears a model or a look: what it wears, read as an item's is (hooks/useItemModel). */
  model?: ItemWear
  /** For a blueprint: its maker's record, whose shape the sheet draws (scene/BlueprintSheet). */
  record?: NostrEvent
}

/** The order they come out in: words first, then blueprints, items, objects, chests. */
const ORDER: Record<LootKind, number> = { scroll: 0, blueprint: 1, item: 2, shard: 3, chest: 4 }

/**
 * The loot objects for a chest's contents, leaving out what `held` says is
 * already held. `keyHex`, the key of the bag that holds the chest, opens a
 * key's sealed look (DECK-0004 §2.5).
 */
export function lootOf(entries: readonly ChestEntry[], held: (e: ChestEntry) => boolean, keyHex?: string): LootObject[] {
  const out: LootObject[] = []
  let scroll: LootObject | null = null
  const byModel = new Map<string, LootObject>()
  for (const e of entries) {
    if (held(e)) continue
    const body = e.body
    if (body.type === 'message' || body.type === 'audio') {
      if (!scroll) out.push(scroll = { key: `scroll:${e.id}`, kind: 'scroll', ids: [] })
      scroll.ids.push(e.id)
    } else if (body.type === 'shard' && body.shard) {
      const print = modelPrint(body.shard)
      const same = byModel.get(print)
      if (same) { same.ids.push(e.id); continue }
      const o: LootObject = { key: `shard:${e.id}`, kind: 'shard', ids: [e.id], shard: body.shard }
      byModel.set(print, o)
      out.push(o)
    } else if (body.type === 'key' && body.key) {
      // Its look under its signer when that is a fact (DECK-0004 §2.5), else its model.
      const wear = wearOf(body.key, e.verified ? e.event.pubkey : null, keyHex)
      out.push({ key: `item:${e.id}`, kind: 'item', ids: [e.id], ...(wear ? { model: wear } : {}) })
    } else if (body.type === 'dna') {
      // A DNA (DECK-0008 §8.1) floats out as an item, with no model of its own.
      out.push({ key: `item:${e.id}`, kind: 'item', ids: [e.id] })
    } else if (body.type === 'chest' && body.chest) {
      out.push({ key: `chest:${e.id}`, kind: 'chest', ids: [e.id] })
    } else if (body.type === 'blueprint' && body.blueprint) {
      // A blueprint card (DECK-0010 §7.3): a sheet of its own, one per card, never the messages' scroll,
      // since it is taken into BLUEPRINTS and not ITEMS. Held once a copy is in BLUEPRINTS (holdsEntry).
      out.push({ key: `blueprint:${e.id}`, kind: 'blueprint', ids: [e.id], record: body.blueprint.record })
    }
  }
  return out.sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
}

/**
 * The loot over an opened chest as the world draws it: none over a door (a
 * room is not treasure, and what is behind it stands in the room), none
 * while this identity's ITEMS are still loading (or every held thing would
 * float out for a moment after an identity switch), and otherwise lootOf:
 * everything in a chest stays in it, wherever it was aimed (lib/looks
 * keptInChest).
 */
export function chestLoot(o: {
  look: LookKind
  entries: readonly ChestEntry[] | undefined
  held: (e: ChestEntry) => boolean
  itemsReady: boolean
  /** The key of the bag that holds the chest. */
  keyHex?: string
}): LootObject[] {
  if (o.look !== 'chest' || !o.entries || !o.itemsReady) return []
  return lootOf(o.entries, o.held, o.keyHex)
}
