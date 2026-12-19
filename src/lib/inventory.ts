/**
 * inventory.ts: what an identity holds, as pure shapes and functions.
 *
 * Items are knowledge (quests design F5, ruled): a key can be held by whoever
 * has read its private key, and is once they TAKE it (arkinox, 2026-10-26),
 * and a chest's contents by whoever opened it and took them. So the inventory is a local list, kept per identity in IndexedDB like
 * region keys (store/useInventory.ts), and this file is everything about it
 * that does not touch a database: the row shape, how a find, a forging, a
 * taking or a paste becomes a row, the text a key travels as between devices,
 * and the split between the DISCOVERED panel (what the identity's keys have
 * opened, where it stands) and the LOOT panel (what the identity holds).
 *
 * The key text is `cyberspace-key:` followed by the key item's event as JSON,
 * so the same bytes that sat in the bag are what another device reads, name,
 * item public key, signature and hider included. A pasted key verifies its
 * signature when it has one and its secret against its `item` tag either way.
 */

import type { Plane } from 'cyberspace-core'
import { getEventHash, verifyEvent } from 'nostr-tools/pure'
import { toPayload, type ShardModel } from 'sno-core/shards'
import { withAuthoredConstrain } from './walkConstrain'
import type { NostrEvent } from './events'
import type { ChestEntry, OpeningKey } from './chests'
import type { AudioItem } from './audioItem'
import { isGuideKey } from './commentSubjects'
import { wearOf, type ItemWear } from './itemModel'
import { KEY_KIND, hiddenLabel, itemLineage, keyItemOf, type ChestItem, type Hidden, type HiddenType, type ItemBody, type KeyItem } from './hidden'

/** What a key looks like as text, for COPY and PASTE across devices. */
export const KEY_TEXT_PREFIX = 'cyberspace-key:'

/** How a held item came to be held. */
export type HeldSource = 'forged' | 'found' | 'taken' | 'pasted'

/** Where a held item was found: the bag it was in and the point it was placed at. */
export interface HeldPlace {
  lookupId: string
  bagId: string
  at: { x: string; y: string; z: string }
  plane: Plane
  height: number
  /**
   * Who signed the bag: who the in-world card names as the author of what was
   * found there (Hidden `author`), so a key item's COMMENT in ITEMS opens the
   * thread its card opens (lib/commentSubjects.ts). For something taken out
   * of a chest, the chest's hider as the chest was opened. Absent on rows
   * held before it was kept. Kept on this device only, like the rest.
   */
  author?: string
  /**
   * The bag was sealed by a tutorial guide key (tutorial/guideBags.ts), as
   * told when it was taken: never a thread, whatever guide key this device
   * keeps later (lib/commentSubjects subjectOfHeld). Its bag was never on a
   * relay, and a comment would name the guide key in public.
   */
  guide?: true
  /**
   * The key of the bag it stood in when it was read (of the bag holding the
   * chest, for one taken out of a chest), hex: what opens the sealed look its
   * event names (DECK-0004 §2.5), so it is drawn in hand and in ITEMS as it
   * was in the world, and sealed again when it is placed in another bag. A
   * MOVE of the key keeps it, since the row keeps the event it was held as.
   * Kept on this device only, like the rest; absent on rows held before it
   * was kept.
   */
  keyHex?: string
  /**
   * The sealed looks (DECK-0004 §2.5) its event names that were never sent: a
   * key of yours hidden while LOCAL and TAKEN. Its row may be deleted, or its
   * key moved to another bag, and this is then the only copy: PLACE from
   * ITEMS carries it into the bag, and sends it first when LIVE (review of
   * #1325). Kept on this device only, like the rest.
   */
  lookObjects?: NostrEvent[]
}

/** The chest a taken item came out of. */
export interface HeldFrom {
  chestId: string
  chestName: string
}

/** A find that came out of a chest: the chest, and where the chest stands. */
export interface InChest {
  from: HeldFrom
  place: HeldPlace
}

/** One held item: a key, or a content taken from a chest. One row per item per identity. */
export interface HeldItem {
  /** The IndexedDB key: `${owner}/${id}`. */
  rowKey: string
  /** The identity that holds it. */
  owner: string
  /** The item event's id, which is what makes a second read of the same key the same row. */
  id: string
  type: HiddenType
  name: string
  /** The item's event as it was read: a key's signed event (or unsigned when pasted so), a taken content's event. */
  event: NostrEvent
  /** Who made it: the event's pubkey (the hider, for a key they forged). A claim unless `verified`. */
  author: string
  /**
   * Its author was a fact when it was read: it carried a signature that
   * checked out, or it was a rumor vouched for by the signed chest it was
   * taken from (lib/chests.ts readContents). Otherwise its author is a claim,
   * never a fact (spec §7.6). A rumor's copy proves nothing to anyone else:
   * this is what this device saw, not something it can show.
   */
  verified: boolean
  source: HeldSource
  /** Where it was found, or null for a key pasted from another device. */
  place: HeldPlace | null
  from: HeldFrom | null
  /** Unix seconds when this identity came to hold it. */
  at: number
  key?: KeyItem
  chest?: ChestItem
  text?: string
  shard?: ShardModel
  /** Hidden audio taken from a chest (DECK-0007): its file and key, so ITEMS can play it and save it (LISTEN). */
  audio?: AudioItem
  /**
   * Unix seconds when it left the TAKEN list: moved into the workshop
   * (arkinox, 2026-10-11). Rows cleared by the old X or CLEAR ALL (both gone
   * since 2026-11-14) carry it too. The row is kept on disk but is
   * no longer in ITEMS (inItems), so the chest it came out of offers it
   * again with TAKE (arkinox, 2026-11-09: "it should check each item against
   * my ITEMS current state. anything missing should appear again"), and a
   * TAKE of it holds it afresh in this row's place (addHeld).
   */
  cleared?: number
  /**
   * Found by watching Cyberspace TV, not in play: it opens a chest only when
   * you OPEN it, never on a reload's reopening (openingKeys `auto`), so nothing
   * TV showed unlocks a message or a coin on its own (review of #390). Gone
   * once the same key is found in play.
   */
  watched?: true
  /**
   * Unix seconds when it was filed away under ARCHIVED (arkinox, 2026-11-06:
   * "refuse and offer archive instead to file it away behind a modal.
   * Inventory and Archived"). Still held for what a key does: it opens and
   * seals chests and doors, and keeps its secret on this device. Not drawn
   * as held in the world (WorldMessages), and out of the INVENTORY list.
   * UNARCHIVE takes it back.
   */
  archived?: number
}

/**
 * What is in ITEMS now: INVENTORY and ARCHIVED, without the rows cleared off
 * the TAKEN list (`cleared`), which no list shows.
 */
export function inItems(items: Record<string, HeldItem>): Record<string, HeldItem> {
  let out: Record<string, HeldItem> | null = null
  for (const [id, it] of Object.entries(items)) {
    if (!it.cleared) continue
    out ??= { ...items }
    delete out[id]
  }
  return out ?? items
}

/** What is not filed away under ARCHIVED: what the world draws as held. */
export function unarchived(items: Record<string, HeldItem>): Record<string, HeldItem> {
  let out: Record<string, HeldItem> | null = null
  for (const [id, it] of Object.entries(items)) {
    if (!it.archived) continue
    out ??= { ...items }
    delete out[id]
  }
  return out ?? items
}

export function rowKeyOf(owner: string, id: string): string {
  return `${owner}/${id}`
}

/** A found item's place, as the inventory keeps it. */
/**
 * What a held key wears (lib/itemModel.ts wearOf): its look, read under its
 * signer when that was a fact and opened with the key of the bag it was found
 * in (HeldPlace keyHex), else its model.
 */
export function heldWear(item: Pick<HeldItem, 'key'> & Partial<Pick<HeldItem, 'event' | 'verified' | 'place'>>): ItemWear | null {
  return wearOf(item.key, item.verified && item.event ? item.event.pubkey : null, item.place?.keyHex)
}

export function placeOf(h: Pick<Hidden, 'lookupId' | 'bagId' | 'at' | 'plane' | 'height'> & Partial<Pick<Hidden, 'author' | 'keyHex'>>): HeldPlace {
  return { lookupId: h.lookupId, bagId: h.bagId, at: { x: h.at.x.toString(), y: h.at.y.toString(), z: h.at.z.toString() }, plane: h.plane, height: h.height, ...(h.author ? { author: h.author } : {}), ...(h.keyHex ? { keyHex: h.keyHex } : {}) }
}

function row(owner: string, event: NostrEvent, body: ItemBody, verified: boolean, source: HeldSource, given: HeldPlace | null, from: HeldFrom | null, at: number): HeldItem {
  // Sealed by a tutorial guide key: said on the place at TAKE, so it holds after a reload or a new guide key.
  const place = given?.author && isGuideKey(given.author) ? { ...given, guide: true as const } : given
  return {
    rowKey: rowKeyOf(owner, event.id),
    owner,
    id: event.id,
    type: body.type,
    name: hiddenLabel(body, 48),
    event,
    author: event.pubkey,
    verified,
    source,
    place,
    from,
    at,
    ...(body.key ? { key: body.key } : {}),
    ...(body.chest ? { chest: body.chest } : {}),
    ...(body.text !== undefined ? { text: body.text } : {}),
    ...(body.shard ? { shard: body.shard } : {}),
    ...(body.audio ? { audio: body.audio } : {}),
  }
}

/**
 * A key found in a bag, held because TAKE was pressed on it (arkinox,
 * 2026-10-26: found is not held, "i want to TAKE them"). Null
 * for anything that is not a key with its event: the ceremony's preview items
 * come out of no bag and carry none.
 */
export function heldFromFind(owner: string, h: Hidden, at: number, watched = false, inChest: InChest | null = null): HeldItem | null {
  if (h.type !== 'key' || !h.key || !h.inner) return null
  // A bag's items are verified against the bag's author before they are found
  // at all (hidden.ts innerAuthentic), and a key is never a rumor there. One
  // revealed from a chest is a fact unless its reading said it is a claim
  // (chests.ts revealedIn `claim`). One out of a chest is held as taken
  // from it, at the chest's place, the same row TAKE on the chest's own
  // list writes (heldFromEntry), whichever TAKE was pressed.
  const held = inChest
    ? row(owner, h.inner as NostrEvent, { type: 'key', key: h.key }, !h.claim, 'taken', inChest.place, inChest.from, at)
    : row(owner, h.inner as NostrEvent, { type: 'key', key: h.key }, !h.claim, 'found', placeOf(h), null, at)
  return watched ? { ...held, watched: true } : held
}

/**
 * A key the identity forged, held as forged: picked up by TAKE on one of its
 * own (arkinox, 2026-11-06: hiding no longer holds it, B1 §3.1 as amended).
 * Rows held at hiding before then stay.
 */
export function heldFromForged(owner: string, event: NostrEvent, key: KeyItem, place: HeldPlace, at: number): HeldItem {
  return row(owner, event, { type: 'key', key }, true, 'forged', place, null, at)
}

/** A content taken out of an opened chest. */
export function heldFromEntry(owner: string, entry: ChestEntry, from: HeldFrom, place: HeldPlace | null, at: number): HeldItem {
  return row(owner, entry.event, entry.body, entry.verified, 'taken', place, from, at)
}

/** A key pasted as text from another device; `verified` is parseKeyText's word on its signature. */
export function heldFromPasted(owner: string, event: NostrEvent, key: KeyItem, verified: boolean, at: number): HeldItem {
  return row(owner, event, { type: 'key', key }, verified, 'pasted', null, null, at)
}

/**
 * An item's lineage as held: its author and its first version's id
 * (lib/hidden.ts itemLineage). Only its author can move it, so only an event
 * by the same author is a version of it: a `d` is a claim anyone can write,
 * and another key's item carrying this one's id as its `d` is not this item
 * (review of #595).
 */
export function lineageKey(author: string, lineage: string): string {
  return `${author}:${lineage}`
}

/**
 * The lineages of what is held (lineageKey). An item its hider moved (MOVE,
 * EDIT) is a new event at the new place that carries its first version's id
 * as `d`, so a version held before the move and the one standing now are one
 * item: its blue box stays, and TAKE does not hold it a second time.
 */
export function heldLineages(items: Record<string, HeldItem>): Set<string> {
  const out = new Set<string>()
  for (const it of Object.values(items)) {
    out.add(lineageKey(it.event.pubkey, itemLineage(it.event) ?? it.id))
    if (it.type === 'key' && it.key) out.add(keypairKey(it.key.itemPubkey))
  }
  return out
}

/**
 * A key's keypair among held lineages. Holding a key is holding its keypair
 * (lib/hidden.ts KeyItem secretHex), so every instance of it is held: one
 * PLACEd again from ITEMS is the same key (arkinox, 2026-11-06), as HIDE
 * AGAIN's copy is.
 */
export function keypairKey(itemPubkey: string): string {
  return `key:${itemPubkey}`
}

/**
 * Whether this item is held: by its own id, as a version, by the same
 * author, of one held (heldLineages), or, for a key, by its keypair
 * (`keypair`, its item public key).
 */
export function holdsItem(items: Record<string, HeldItem>, id: string, lineage?: string | null, author?: string | null, lineages?: ReadonlySet<string>, keypair?: string | null): boolean {
  if (items[id]) return true
  const held = lineages ?? heldLineages(items)
  if (keypair && held.has(keypairKey(keypair))) return true
  return !!lineage && !!author && held.has(lineageKey(author, lineage))
}

/**
 * Hold more items. One row per item: an item already held keeps its row, so
 * a key read twice (a rescan, a second device's bag) is held once, and so is
 * a version of it its hider moved, or another instance of its keypair
 * (holdsItem), and the place and time of the first holding stand. Only what
 * is in ITEMS counts (inItems): a row cleared off the TAKEN list is replaced
 * by the item held afresh. `byLineage: false` is a chest's TAKE, which goes
 * by the item's own identity (holdsEntry): its id, or a key's keypair, never
 * a lineage shared with another item. Returns what was new.
 */
export function addHeld(items: Record<string, HeldItem>, add: HeldItem[], { byLineage = true }: { byLineage?: boolean } = {}): { items: Record<string, HeldItem>; added: HeldItem[] } {
  const added: HeldItem[] = []
  let next = items
  const lineages = heldLineages(inItems(items))
  for (const item of add) {
    const lineage = lineageKey(item.event.pubkey, itemLineage(item.event) ?? item.id)
    const keypair = item.type === 'key' && item.key ? keypairKey(item.key.itemPubkey) : null
    const was = next[item.id]
    // A cleared row gives way to the same item held again, never to another cleared copy.
    if ((was && (!was.cleared || item.cleared)) || (byLineage && lineages.has(lineage)) || (keypair && lineages.has(keypair))) continue
    if (next === items) next = { ...items }
    next[item.id] = item
    lineages.add(lineage)
    if (keypair) lineages.add(keypair)
    added.push(item)
  }
  return { items: next, added }
}

/** A held key as text to carry to another device: the prefix and the key item's event. */
export function keyText(item: Pick<HeldItem, 'event'>): string {
  return KEY_TEXT_PREFIX + JSON.stringify(item.event)
}

const HEX_64 = /^[0-9a-f]{64}$/

/**
 * A key read back from its text, or null when the text is not one: not the
 * prefix, not JSON, not a key item, a secret that does not match its `item`
 * tag, or a signature that does not verify. An unsigned key (no `sig`) is
 * read, with its hider a claim, as §7.6 allows of any unsigned item; its id
 * is its hash, whatever the text claimed, so it can never stand in the
 * inventory for a real key's row. `verified` is whether a signature was
 * there and checked out.
 */
export function parseKeyText(text: string): { event: NostrEvent; key: KeyItem; verified: boolean } | null {
  const t = text.trim()
  if (!t.startsWith(KEY_TEXT_PREFIX)) return null
  let parsed: unknown
  try { parsed = JSON.parse(t.slice(KEY_TEXT_PREFIX.length)) } catch { return null }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const ev = parsed as Partial<NostrEvent>
  if (ev.kind !== KEY_KIND || typeof ev.content !== 'string' || !Array.isArray(ev.tags) || typeof ev.pubkey !== 'string' || !HEX_64.test(ev.pubkey)) return null
  if (!ev.tags.every((tag) => Array.isArray(tag) && tag.every((v) => typeof v === 'string'))) return null
  const plain = { pubkey: ev.pubkey, created_at: typeof ev.created_at === 'number' ? ev.created_at : 0, kind: ev.kind, tags: ev.tags, content: ev.content }
  const signed = typeof ev.sig === 'string' && ev.sig.length > 0
  let event: NostrEvent
  try {
    if (signed) {
      if (typeof ev.id !== 'string' || !HEX_64.test(ev.id)) return null
      event = { ...plain, id: ev.id, sig: ev.sig as string }
      if (!verifyEvent(event)) return null
    } else {
      event = { ...plain, id: getEventHash(plain), sig: '' }
    }
  } catch {
    return null
  }
  const key = keyItemOf(event)
  return key ? { event, key, verified: signed } : null
}

/**
 * The held keys as the opener needs them (lib/chests.ts openerFor). For a
 * chest a reload opens again because it was opened by hand before (`auto`,
 * useShards addDiscovered), not a key found by watching TV.
 */
export function openingKeys(items: Record<string, HeldItem>, auto = false): OpeningKey[] {
  const out: OpeningKey[] = []
  for (const it of Object.values(items)) if (it.type === 'key' && it.key && !(auto && it.watched)) out.push({ id: it.id, itemPubkey: it.key.itemPubkey, secretHex: it.key.secretHex })
  return out
}

/** A key this identity made: its id (its event's), its name, when, and the key. */
export interface MadeKey {
  id: string
  name: string
  at: number
  key: KeyItem
}

/** What madeKeys reads of a deployment row of this identity's (store/useShards MyDeployment). */
export interface MadeRow {
  eventId: string
  inner: { pubkey: string; created_at: number }
  createdAt: number
  key?: KeyItem
  /** A chest's contents as sealed, kept on the device that sealed it. */
  sealed?: readonly unknown[]
}

/**
 * The keys this identity made on this device, held or not (arkinox,
 * 2026-11-06: "when i place an item: i want to pick it up for the first time,
 * not have it automatically"): each key it placed, from its deployment rows,
 * and each key it forged inside a chest it placed, from that chest's contents
 * as sealed. Their secrets were never anywhere else, so nothing is asked
 * again. Only its own: a row or an entry by another identity is left out.
 * One per keypair, the first met.
 */
export function madeKeys(rows: readonly MadeRow[], me: string): MadeKey[] {
  const out: MadeKey[] = []
  const seen = new Set<string>()
  const add = (k: MadeKey): void => { if (!seen.has(k.key.itemPubkey)) { seen.add(k.key.itemPubkey); out.push(k) } }
  for (const d of rows) {
    if (!me || d.inner.pubkey !== me) continue
    if (d.key) add({ id: d.eventId, name: d.key.name, at: d.createdAt, key: d.key })
    for (const e of d.sealed ?? []) {
      const ev = e as Partial<NostrEvent>
      if (typeof ev.id !== 'string' || ev.pubkey !== me || typeof ev.kind !== 'number' || !Array.isArray(ev.tags) || typeof ev.content !== 'string') continue
      const key = keyItemOf(ev as NostrEvent)
      if (key) add({ id: ev.id, name: key.name, at: ev.created_at ?? d.createdAt, key })
    }
  }
  return out
}

/**
 * What the hider's own work opens a chest of theirs with: the keys held, and
 * every key it made (madeKeys), held or not. For EDIT, ADD, CONVERT and the
 * bag's guard against carrying a chest's contents in the open, never for
 * opening a chest in play, which takes a key held (openingKeys).
 */
export function hiderKeys(items: Record<string, HeldItem>, rows: readonly MadeRow[], me: string): OpeningKey[] {
  const out = openingKeys(items)
  const have = new Set(out.map((k) => k.itemPubkey))
  for (const m of madeKeys(rows, me)) if (!have.has(m.key.itemPubkey)) { have.add(m.key.itemPubkey); out.push({ id: m.id, itemPubkey: m.key.itemPubkey, secretHex: m.key.secretHex }) }
  return out
}

/**
 * The keys a chest or a door can be sealed to from the composer: every key
 * held, then every key this identity made and has not picked up (madeKeys),
 * newest first, one per keypair.
 */
export function sealableKeys(items: Record<string, HeldItem>, rows: readonly MadeRow[], me: string): MadeKey[] {
  const held = Object.values(items).filter((it): it is HeldItem & { key: KeyItem } => it.type === 'key' && !!it.key).map((it) => ({ id: it.id, name: it.name, at: it.at, key: it.key }))
  const have = new Set(held.map((k) => k.key.itemPubkey))
  const out: MadeKey[] = [...held]
  for (const m of madeKeys(rows, me)) if (!have.has(m.key.itemPubkey)) { have.add(m.key.itemPubkey); out.push(m) }
  return out.sort((a, b) => b.at - a.at)
}

/** Which of these chests a key opens: those whose lock is the key's public key. */
export function chestsOpenedBy(key: Pick<KeyItem, 'itemPubkey'>, chests: Array<{ id: string; chest: ChestItem }>): string[] {
  return chests.filter((c) => c.chest.lockPubkey === key.itemPubkey).map((c) => c.id)
}

/** One place in the DISCOVERED panel: a bag this identity's keys have opened, and what was in it. */
export interface DiscoveredPlace {
  bagId: string
  lookupId: string
  author: string
  height: number
  plane: Plane
  /** The newest item's time, which orders the places. */
  at: number
  /** Newest first. */
  items: Hidden[]
}

/** What the LOOT panel shows: the keys held, and the contents taken from chests. */
export interface Loot {
  /** Newest held first, not archived. */
  keys: HeldItem[]
  /** Everything taken that is not a key, newest first, not archived. */
  taken: HeldItem[]
  /** Everything filed away under ARCHIVED, newest first. */
  archived: HeldItem[]
}

const newestFirst = <T extends { at: number }>(a: T, b: T): number => b.at - a.at

/**
 * Which of the ITEMS panel's two buttons a held row is under (owner,
 * 2026-11-14: "key items with a key emoji, and loot items with a sparkle
 * emoji"). A KEY ITEM is a keypair item, the kind 3340 event of DECK-0004:
 * the one thing a chest or a door can be sealed to, so the one thing that
 * opens them. That holds however it came to be held: forged, found, pasted,
 * or taken out of a chest. Everything else held is OTHER LOOT: shards,
 * messages and Cashu coins, sounds, seeds and DNA, and chests taken out of
 * chests, since a chest is locked by a key and is never one. Region and room
 * keys are not held items at all; they are in the KEYRING.
 */
export const isKeyItem = (it: Pick<HeldItem, 'type'>): boolean => it.type === 'key'

/**
 * The public keys of every key item held, archived ones too: KEY ITEMS
 * > FEED leaves these out, and a lock shown with its key item says IN YOUR
 * ITEMS for them. Matched by keypair, so a renamed copy is the same key.
 */
export function heldKeypairs(items: Record<string, Pick<HeldItem, 'type' | 'key' | 'cleared'>>): Set<string> {
  return new Set(Object.values(items).flatMap((it) => (isKeyItem(it) && it.key && !it.cleared ? [it.key.itemPubkey] : [])))
}

/** Whether a key item with this public key is held (heldKeypairs), for one lock. */
export function holdsKeypair(items: Record<string, Pick<HeldItem, 'type' | 'key' | 'cleared'>>, itemPubkey: string): boolean {
  return Object.values(items).some((it) => isKeyItem(it) && !it.cleared && it.key?.itemPubkey === itemPubkey)
}

/**
 * The three-panel model's two local panels, as one pure split (B1 ruling 14):
 * DISCOVERED is everything opened where it stands, grouped by the bag it was
 * in and newest first; LOOT is what is held, keys apart from the rest. A key
 * found is in DISCOVERED, and in LOOT too once it is taken; a chest found is
 * in DISCOVERED until something is taken out of it, and what is taken is in LOOT.
 */
export function splitPanels(discovered: Hidden[], held: HeldItem[]): { discovered: DiscoveredPlace[]; loot: Loot } {
  const places = new Map<string, DiscoveredPlace>()
  for (const h of discovered) {
    const p = places.get(h.bagId)
    if (p) {
      p.items.push(h)
      if (h.createdAt > p.at) p.at = h.createdAt
    } else {
      places.set(h.bagId, { bagId: h.bagId, lookupId: h.lookupId, author: h.author, height: h.height, plane: h.plane, at: h.createdAt, items: [h] })
    }
  }
  const grouped = [...places.values()].sort(newestFirst)
  for (const p of grouped) p.items.sort((a, b) => b.createdAt - a.createdAt)
  return {
    discovered: grouped,
    loot: {
      keys: held.filter((it) => isKeyItem(it) && !it.archived).sort(newestFirst),
      taken: held.filter((it) => !isKeyItem(it) && !it.cleared && !it.archived).sort(newestFirst),
      // Never a row cleared off the list (moved into the workshop): it is out of ITEMS, archived or not.
      archived: held.filter((it) => !!it.archived && !it.cleared).sort(newestFirst),
    },
  }
}

/**
 * A shard's model with its name and id set aside: two contents with the same
 * geometry are the same model, whatever they are called (arkinox,
 * 2026-10-11: a chest's two identical Columns are one shard to take).
 */
export function modelPrint(shard: ShardModel): string {
  // Taken as it publishes, so one hidden before the WALK default (no field)
  // and one hidden after ("opaque") are the same model (DECK-0003 §1.12).
  return JSON.stringify(toPayload(withAuthoredConstrain({ ...shard, id: '', name: '' })))
}

/**
 * Whether a chest's content is in ITEMS now (arkinox, 2026-11-09: "it should
 * check each item against my ITEMS current state. anything missing should
 * appear again"), and so hidden on the chest, in its rows and its loot
 * (arkinox, 2026-10-30: "hide it on the chest so it feels like you took
 * it"). In ITEMS is INVENTORY and ARCHIVED, never a row cleared off the
 * TAKEN list (inItems). Matched by the item's own identity: its id; for a
 * key, its keypair, held under any row (keys ARE items: every instance of
 * one is the same key, review of #615); for a shard, one per model (arkinox,
 * 2026-10-11), its model held under any name. Never by an author's lineage
 * shared with some other item. A chest's TAKE refuses exactly what this
 * holds (store/useInventory take), so TAKE ALL always finishes.
 */
/**
 * Whether this identity holds a copy of a blueprint record, by its event id:
 * a card is taken into BLUEPRINTS (store/useBlueprints), never into ITEMS, so
 * that store says so here as it is made (store/useBlueprints setCardHeld).
 * Nothing is held until it is set.
 */
let cardHeld: (recordId: string) => boolean = () => false
export function setCardHeld(fn: (recordId: string) => boolean): void {
  cardHeld = fn
}

export function holdsEntry(items: Record<string, HeldItem>, entry: ChestEntry): boolean {
  // A blueprint card is held in BLUEPRINTS, by its record (DECK-0010 §7.4), never as an ITEMS row.
  if (entry.body.type === 'blueprint') return !!entry.body.blueprint && cardHeld(entry.body.blueprint.record.id)
  const row = items[entry.id]
  if (row && !row.cleared) return true
  const keypair = entry.body.type === 'key' ? entry.body.key?.itemPubkey : null
  if (keypair) for (const it of Object.values(items)) if (!it.cleared && it.type === 'key' && it.key?.itemPubkey === keypair) return true
  return entry.body.type === 'shard' && !!entry.body.shard && holdsModel(items, entry.body.shard)
}

/** Whether a shard with this model is in ITEMS (inItems): taking it again would only duplicate it. */
export function holdsModel(items: Record<string, HeldItem>, shard: ShardModel): boolean {
  const print = modelPrint(shard)
  for (const it of Object.values(items)) if (!it.cleared && it.shard && modelPrint(it.shard) === print) return true
  return false
}
