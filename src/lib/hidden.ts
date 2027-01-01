/**
 * hidden.ts — content hidden at a location.
 *
 * A hidden thing is a nostr event, wrapped: the inner event is serialized,
 * encrypted to the region key for where it sits (spec §7), and carried inside
 * a kind:33330 envelope (spec §8.6) whose only public parts are the lookup id
 * and a height hint. Discovery decrypts the envelope, checks the inner event
 * against the envelope's signer (innerAuthentic: a signature, or for a
 * message a rumor's id), and renders by the inner kind. Nothing about where the
 * thing is, or what it is, leaks: the coordinate lives inside the ciphertext.
 *
 * A bag is a list of entries (spec §7.6). An entry that is an event is an
 * item carried inline; four inner kinds so far:
 *   - a shard, kind 3330 (v1's shard kind), geometry in the content;
 *   - a message, kind 1, text in the content;
 *   - a key, kind 3340: an item that is a keypair. The content is the item's
 *     private key, so whoever reads it can hold it, and does once they TAKE
 *     it (Keys and Chests B1, §2.1; arkinox, 2026-10-26);
 *   - a chest, kind 3341: a list of entries sealed with NIP-44 v2 to a public
 *     key, an item's or a person's (B1 §2.2). The sealing and opening live in
 *     lib/chests.ts; here the chest is read as an item like any other.
 *   - hidden audio, kind 1063 (DECK-0007): a NIP-94 file event naming an
 *     encrypted file on Blossom, with its key (lib/audioItem.ts).
 *   - a seed, kind 3351 (DECK-0008): one planting of a DNA, whose bloom every
 *     reader grows (lib/seeds/). A DNA, kind 3350, carried in the same bag is
 *     handed to the DNA resolver and is not an item of its own.
 *   - a blueprint card, kind 3343 (DECK-0010 §7): a copy of a blueprint
 *     record, signed by whoever placed it, its content the creator's whole
 *     signed record (lib/blueprint/format.ts). The record is checked, its
 *     signature included, or the card is dropped.
 * All five carry their coordinate in a `C` tag, decoded on discovery, and the
 * NIP-70 `-` tag (arkinox, 2026-10-20): they only ever live inside bags, and
 * a relay that honours `-` accepts the event only from its author, so no
 * finder can republish one under the hider's name. A message goes further
 * and is sealed as a rumor (rumorOf): an id and no signature, so a copy of it
 * is not a note its hider ever signed; hidden audio is sealed the same way. Who wrote it is vouched for by the
 * envelope, which the hider does sign (innerAuthentic).
 *
 * An entry that is an array is a reference: `["a", "<kind>:<pubkey>:<d>",
 * relay, coord]` or `["e", id, relay, coord]`, naming an event published on
 * its own. That event is FF-1 partially encrypted: a public preview in
 * `content` and `["encrypted", "aes-256-gcm", ct, "cyberspace:region"]`,
 * sealed with the same region key as the bag and saying nothing about where
 * it is. A large shard is hidden this way, as a kind 33331 object (DECK-0003
 * §3.2, §3.4), so one big shard does not make the whole bag big. Any other
 * entry a full bag moves out goes as a sealed entry, kind 33335 (spec §7.6
 * Sealed entries, lib/sealed.ts): its payload is the very item the bag would
 * hold inline, and it reads exactly as that item would (fromReference).
 *
 * The envelope does not carry NIP-70's `-` (bagTemplate says why); the items
 * inside it do.
 *
 * Pure: signing happens in the store, which holds the key. This sees templates
 * and finished events only.
 */

import { AURORA_HEIGHT, AURORA_KIND, oneStanding, readAuroraEntry, roomBaseOf, type Aurora } from './aurora/auroraEntry'
import { WELL_HEIGHT, WELL_KIND, readWellEntry } from './gravityWell/wellRules'
import { MARKER_KIND, MARKER_TIERS, SEALED_TIERS, SIGN_ROOM_HEIGHT, entryTier, isPublicTier, oneStandingMarker, readMarkerEntry, roomBaseAt, type Marker } from './marker/markerEntry'
import { doorHeightOf, isDoor, lookPayloadPasses } from './looks'
import { doorRefusal } from './doors'
import { getEventHash, getPublicKey } from 'nostr-tools/pure'
import { verifyOnce } from './verifiedSigs'
import { precheck } from './sigCheck'
import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import { bytesToHex, hexToBytes, positionHex, type EventTemplate, type NostrEvent } from './events'
import { fromPayload, toPayload, type ShardModel } from 'sno-core/shards'
import { capsFromTags, tryParseDna } from 'sno-core/seeds'
import { withAuthoredConstrain } from './walkConstrain'
import { keepOwnTable } from './carried'
import { signalRescan } from './rescanSignal'
import { Arrivals } from './arrivals'
import { reachOfFind } from './findReach'
import { EDIT_CHARS, PLACE_CHARS, roomFor, sizeOf, standingAt, type BagRoom, type Turn } from './placeRoom'
import { creditTags, type Credit } from 'sno-core/feed'
import { ALGO, decryptForRegion, encryptForRegion } from './shardCrypto'
import { SECTOR_HINT, hintFits, hintTags, parseHint, type HintHeights } from './hint'
import { imetaTag, pictureOf, type PictureDim } from './itemPicture'
import { animationOf, itemLookOf, modelOf, wornTags, type ItemAnimation, type ItemModelRef } from './itemModel'
import type { Position } from './space'
import { mentionTags } from './mentions'
import { MELODY_TAG, melodyAskOf, melodyTag, type MelodyAsk } from './melody/format'
import { cashuTokensAsWritten } from './cashu'
import { countNftLinks, NFT_WORDS, replaceNftLinks } from './nftLink'
import { AUDIO_KIND, audioItemOf, type AudioItem } from './audioItem'
import { DNA_KIND, SEED_KIND, noteBagDna, seedItemOf, type SeedItem } from './seeds/seedItem'
import { BLUEPRINT_CARD_KIND, cardRecord, cardTemplate, readRecord } from './blueprint/format'
import { SEALED_KIND, openSealed, rememberSealed, sealedAddress, sealedEventRefusal, sealedItemOf, sealedPayload, sealedRefParts } from './sealed'

/** The location-encrypted envelope (spec §8.6). */
export const HIDDEN_KIND = 33330
/** A blueprint card, inside the envelope or a chest (DECK-0010 §7): never published on its own. */
export const BLUEPRINT_KIND = BLUEPRINT_CARD_KIND
/**
 * The same envelope in the ephemeral range: a relay hands it to whoever is
 * subscribed at that moment and keeps nothing. Chat lives here. A 23330 is a
 * 33330 in every respect but the kind: same `d`, same `encrypted`, same `H`.
 */
export const CHAT_BAG_KIND = 23330
/** A chat line, inside the ephemeral envelope; the kind other clients use for ephemeral chat. */
export const CHAT_KIND = 23333

/**
 * The bag's height tag (spec §8.6): `["H", "<height>"]` on a 33330 bag and a
 * 23330 chat envelope. Uppercase since 2026-10-21 (arkinox), because NIP-29
 * claims `h` on every kind as a group id. `h` is read only on events written
 * before then (heightHint) and never written.
 */
export const HEIGHT_TAG = 'H'
export const LEGACY_HEIGHT_TAG = 'h'
/** Longest chat line. Short on purpose: it is a room, not a wall. */
export const MAX_CHAT_LENGTH = 500
/** A shard, inside the envelope (v1's shard kind). */
export const SHARD_KIND = 3330
/** A plain note, inside the envelope. */
export const MESSAGE_KIND = 1
/**
 * A key, inside the envelope (Keys and Chests B1 §2.1): an item that is a
 * keypair, its private key in the content. A regular kind unused anywhere
 * else in this client; these items are never published on their own, so a
 * collision on a relay could not matter.
 */
export const KEY_KIND = 3340
/** A chest, inside the envelope (B1 §2.2): a list of entries sealed to a public key. */
export const CHEST_KIND = 3341
/** Longest name a key or a chest carries: a label for a row, not a letter. The `requires` label is capped the same. */
export const MAX_ITEM_NAME = 64
/** Longest `about` a key carries: a sentence. */
export const MAX_ABOUT = 280
/** A standalone SNO object (DECK-0003 §3.1); a shard hidden by reference is one of these (§3.4). */
export const OBJECT_KIND = 33331
/** FF-1's key derivation for a key computed from a place rather than served (spec §7.6). */
export const REGION_KEY_DERIVATION = 'cyberspace:region'
/** The public face of an object hidden by reference: what any client that cannot open it shows. */
export const OBJECT_PREVIEW = 'This object is hidden at a place in cyberspace. Find it with ONOSENDAI: https://onosendai.tech'
/**
 * A shard whose payload is larger than this is hidden by reference. Every
 * shard an author hides in one region shares one bag, and the bag is
 * rewritten whole on every change, so a large shard carried inline makes
 * every later change to that region pay for it again. 16 KB is roughly a
 * few hundred vertices; smaller shards stay inline, one fetch instead of two.
 */
export const REFERENCE_THRESHOLD_BYTES = 16_384

/** A reference entry (spec §7.6): ["a" | "e", target, relay hint, coord hex]. */
export type Reference = string[]
/**
 * An event as a bag or a chest carries it: signed, or a rumor with no `sig`
 * (a chat line, and a message since 2026-10-20). A signed event is one of
 * these too.
 */
export type Rumor = Omit<NostrEvent, 'sig'> & { sig?: string }
/** One entry of a bag's list: an inline item, signed or a rumor, or a reference. */
export type BagEntry = NostrEvent | Rumor | Reference
/** Fetches the event a reference names, or null. Injected so this file stays pure. */
export type ResolveReference = (ref: Reference, arrivals?: Arrivals) => Promise<NostrEvent | null>

/** What a reference names, without its point: an address or an event id. A bag opens each once, however many entries name it. */
export function refName(ref: Reference): string {
  return `${ref[0]}:${ref[1]}`
}

/** A well-formed reference entry: an `a` or `e` tag of strings. */
export function isReference(x: unknown): x is Reference {
  return Array.isArray(x) && (x[0] === 'a' || x[0] === 'e') && typeof x[1] === 'string' && x[1].length > 0 && x.every((v) => typeof v === 'string')
}

/** One entry of a decrypted bag's list as it may be read: a reference, or an object with a numeric `kind`. */
export function isEntryShaped(e: unknown): e is BagEntry {
  return isReference(e) || (!!e && !Array.isArray(e) && typeof e === 'object' && typeof (e as NostrEvent).kind === 'number')
}

/**
 * A stable identity for an entry, for de-duplicating a bag's list. A
 * reference's point is part of it: one object placed at two points is two
 * entries, and removing one must not remove the other.
 */
export function entryKey(e: BagEntry): string {
  return isReference(e) ? `${e[0]}:${e[1]}@${e[3] ?? ''}` : e.id
}

/**
 * The identity of a LIVE LINK: a reference to a public object (one with no
 * `encrypted` tag, yours or another author's), whose author's edits change
 * its event id. The bag and the entry, `<lookup id>/<entry key>`: the same
 * object at the same point in two bags (two heights, or two hiders) is two
 * items, and one deleted leaves the other (verification review of #233).
 * The deploy and the scan both key it this way.
 */
export function linkKey(lookupId: string, ref: Reference): string {
  return `${lookupId}/${entryKey(ref)}`
}

/**
 * The most references one bag may make this client fetch, and how many it
 * opens at once. A bag of references alone holds some 850 of them under the
 * 240,000-byte cap (spec §7.6 Size), so this is above that: a full bag opens
 * whole. The fetches are batched (lib/references.ts: one query per kind and
 * author, in chunks), so the bound is on work, not round trips. A bag past it
 * says how many it did not fetch (BagReading `skipped`, spec §7.6 Reading,
 * rule 8).
 */
export const MAX_REFERENCES_PER_BAG = 1024
const REFERENCE_CONCURRENCY = 8

/** Where a reference without its own point is drawn: the base of the region the bag is sealed to. */
export interface RegionOrigin { at: Position; plane: Plane }

/** Whether a shard is large enough to hide by reference. */
export function wantsReference(shard: ShardModel): boolean {
  return new TextEncoder().encode(JSON.stringify(toPayload(withAuthoredConstrain(shard)))).length > REFERENCE_THRESHOLD_BYTES
}

/**
 * The kind 33331 object a large shard is hidden as (DECK-0003 §3.4): the
 * payload sealed with the region key, a public preview, and a `d` the caller
 * chooses. The caller passes a fresh random `d` for every placement, because
 * 33331 is addressable: two placements of one shard under one `d` would
 * replace each other on the relay, and each is sealed to a different place.
 * No `name`, `C`, height (`H`), hint or sector tag: nothing that could say where.
 */
export async function objectTemplate(shard: ShardModel, regionKey: Uint8Array, d: string, createdAt: number): Promise<EventTemplate> {
  // OPAQUE for a shard whose author never chose (DECK-0003 §1.12), as every hidden shard.
  return objectTemplateOf(JSON.stringify(toPayload(withAuthoredConstrain(shard))), regionKey, d, createdAt)
}

/**
 * objectTemplate from a payload already written: an inline shard's `content`,
 * sealed exactly as it was carried, for a shard that goes by reference because
 * its bag would not hold it inline (lib/bagFit.ts). The same object, byte for
 * byte, that a reader would have read inline.
 */
export async function objectTemplateOf(payload: string, regionKey: Uint8Array, d: string, createdAt: number): Promise<EventTemplate> {
  const ciphertext = await encryptForRegion(regionKey, payload)
  return {
    kind: OBJECT_KIND,
    created_at: createdAt,
    content: OBJECT_PREVIEW,
    tags: [['d', d], ['alt', OBJECT_PREVIEW], ['encrypted', ALGO, ciphertext, REGION_KEY_DERIVATION]],
  }
}

/** The reference entry that hides a signed object at a point (spec §7.6). */
export function referenceTo(object: NostrEvent, at: Position, plane: Plane, relayHint: string): Reference {
  const d = object.tags.find((t) => t[0] === 'd')?.[1] ?? ''
  return ['a', `${object.kind}:${object.pubkey}:${d}`, relayHint, positionHex(at, plane)]
}

/**
 * Longest hidden message. The relay is the only hard limit and it is far
 * off: the canonical relay (relay.onosendai.tech) takes events up to 524,288
 * bytes, the former one (cyberspace.nostr1.com, strfry) 262,140 bytes of
 * content, and the sealed envelope of a 10,000-character message is under 15 KB. Two
 * thousand was a placeholder, and it cut a Cashu token of six proofs in
 * half as it was pasted; ten thousand leaves room for thirty.
 */
export const MAX_MESSAGE_LENGTH = 10_000

/**
 * 'dna' is read only out of a chest (DECK-0008 §8.1, Public or hidden: a DNA
 * carried as an item in a chest): a bag's DNA is handed to the resolver and is
 * never an item of its own (fromInner), so nothing in the world is one.
 */
export type HiddenType = 'shard' | 'message' | 'key' | 'chest' | 'audio' | 'seed' | 'dna' | 'blueprint'

/**
 * What a blueprint card carries (DECK-0010 §7.2): the creator's signed
 * record, checked by every rule of §5.4 and its signature verified, and its
 * title. Who made it is the record's pubkey; who left it here is the signer
 * of the bag, room bag or chest that holds the card.
 */
export interface BlueprintItem {
  record: NostrEvent
  title: string
}

/** A DNA carried in a chest (DECK-0008 §8.1): its name, the `dna` line of a written one, or null for a mixed one. */
export interface DnaItem {
  name: string
}

/** What a key item carries, read out of its event (B1 §2.1). */
export interface KeyItem {
  name: string
  /** The hider's sentence about it, or empty. */
  about: string
  /** The item's public key: the lock a chest names when it is sealed to this key. */
  itemPubkey: string
  /** The item's private key, 64 lowercase hex. Holding it is holding the item. */
  secretHex: string
  /**
   * The item's picture (lib/itemPicture.ts): a raster data URI at most 32
   * pixels a side, shown as its icon in ITEMS and wherever it is listed
   * (arkinox, 2026-10-10). Optional; an item without one wears its kind's
   * icon. `imageDim` is its width and height, known when it was forged and
   * carried in the tag's `dim`, so no reader has to decode the picture to
   * know its size. Both are set together or not at all.
   */
  image?: string
  imageDim?: PictureDim
  /**
   * The SNO the item wears in cyberspace, by its address, and how it moves
   * (lib/itemModel.ts, arkinox, 2026-10-21). Optional; an item without a
   * model is drawn as the note's cube. `animation` is only read or written
   * with a model or a look, and is absent when it stands still.
   */
  model?: ItemModelRef
  /**
   * The SNO the item carries instead of naming one (DECK-0004 §2.5): the
   * payload of its counted `look` tag, exactly as the tag carries it, inline
   * or a sealed look's wrapper (lib/itemModel.ts itemLookOf). With a look the
   * item has no `model`: one is never read beside it, nor written.
   */
  look?: string
  animation?: ItemAnimation[]
}

/** What a chest item carries, read out of its event (B1 §2.2); the payload is still sealed. */
export interface ChestItem {
  name: string
  /** The public key the chest is sealed to: an item's, or a person's. */
  lockPubkey: string
  /** The one-time sender key's public half, which the opener needs for the conversation key. */
  senderPubkey: string
  /** The hider's label of what opens it, for a reader who does not hold it. */
  requires: string
  /** The NIP-44 v2 payload, base64, as the chest carries it. */
  payload: string
  /**
   * The chest's `look` tags exactly as they were read (DECK-0004 §3.6), so
   * every reseal and move writes them back unchanged; lib/looks.ts lookTagsOf
   * reads them. Absent: it wears the built-in.
   */
  look?: string[][]
  /** A door's height, from its `door` tag (DECK-0004 §3.7.1). Absent on a chest. */
  door?: number
  /** What its lock asks for when it opens to a melody (DECK-0004 §3.8.7, draft). It names the lock it belongs to, and is written only beside that one. */
  melody?: MelodyAsk
}

const HEX_64 = /^[0-9a-f]{64}$/

/** Whether an item's content and tags have the shape every reading below assumes: an unsigned entry may have any shape at all. */
function wellShaped(ev: Pick<NostrEvent, 'content' | 'tags'>): boolean {
  return typeof ev.content === 'string' && Array.isArray(ev.tags)
}

/** The first tag of that name's value; a tag that is not an array of strings is passed over. */
function tagValue(tags: string[][], name: string): string | undefined {
  const t = tags.find((t) => Array.isArray(t) && t[0] === name)
  return t && typeof t[1] === 'string' ? t[1] : undefined
}

/** A tag's text as a label: trimmed, one space between words, capped at `max`. */
function capped(tags: string[][], name: string, max: number): string {
  return (tagValue(tags, name) ?? '').trim().replace(/\s+/g, ' ').slice(0, max)
}

/**
 * A key's or a chest's title, capped; `fallback` when it carries none. The tag
 * is `title`, the one other nostr kinds use for a human name, so a client that
 * knows nothing of keys and chests can still label one (arkinox, 2026-10-09).
 * Items forged before the switch carry `name`, and are still read.
 */
function nameOf(tags: string[][], fallback: string): string {
  return capped(tags, 'title', MAX_ITEM_NAME) || capped(tags, 'name', MAX_ITEM_NAME) || fallback
}

/**
 * A key item out of its event, or null when it is not one this client can
 * hold: the `secret` tag must be a valid 32-byte secret, and an `item` tag,
 * when carried, must be the public key that secret derives, or the item is
 * corrupt and nothing sealed to it could ever be opened with it.
 *
 * Keys forged on 2026-10-09, before the secret moved into its tag, carry it
 * as the content and their sentence in an `about` tag; they are still read.
 */
export function keyItemOf(ev: Pick<NostrEvent, 'kind' | 'content' | 'tags'>): KeyItem | null {
  if (ev.kind !== KEY_KIND || !wellShaped(ev)) return null
  const tagged = tagValue(ev.tags, 'secret')
  const secretHex = (tagged ?? ev.content).trim()
  if (!HEX_64.test(secretHex)) return null
  let itemPubkey: string
  try { itemPubkey = getPublicKey(hexToBytes(secretHex)) } catch { return null }
  const claimed = tagValue(ev.tags, 'item')
  if (claimed !== undefined && claimed !== itemPubkey) return null
  const about = tagged !== undefined
    ? ev.content.trim().replace(/\s+/g, ' ').slice(0, MAX_ABOUT)
    : capped(ev.tags, 'about', MAX_ABOUT)
  // The picture, when the item carries one this client accepts: only a data
  // URI, at most 32 a side (lib/itemPicture pictureOf, and why). An imeta tag
  // that says anything else is passed over, and the item reads as one without.
  const picture = pictureOf(ev.tags)
  // The model and its motions, when the item names a SNO this client can
  // fetch (lib/itemModel.ts); motions with no model move nothing, and are
  // not read. A look that counts by its shape comes first, and then the
  // model is not read at all, whatever the look turns out to hold
  // (DECK-0004 §2.5, A model or a look). Its motions are read only when the
  // look's payload passes (lib/looks.ts lookPayloadPasses): a look that reads
  // as nothing moves nothing.
  const look = itemLookOf(ev.tags)
  const model = look === null ? modelOf(ev.tags) : null
  const animation = model || (look !== null && lookPayloadPasses(look)) ? animationOf(ev.tags) : []
  return {
    name: nameOf(ev.tags, 'key'), about, itemPubkey, secretHex,
    ...(picture ? { image: picture.image, imageDim: picture.dim } : {}),
    ...(model ? { model } : {}),
    ...(look !== null ? { look } : {}),
    ...(animation.length > 0 ? { animation } : {}),
  }
}

/** A chest item out of its event, or null when its lock tag or payload is malformed. */
export function chestItemOf(ev: Pick<NostrEvent, 'kind' | 'content' | 'tags'>): ChestItem | null {
  if (ev.kind !== CHEST_KIND || !wellShaped(ev)) return null
  const lock = ev.tags.find((t) => Array.isArray(t) && t[0] === 'lock')
  if (!lock || typeof lock[1] !== 'string' || typeof lock[2] !== 'string' || !HEX_64.test(lock[1]) || !HEX_64.test(lock[2])) return null
  if (!ev.content) return null
  // A door whose `door` tag lacks a well-formed height is dropped, never read as a chest (DECK-0004 §3.7.1).
  if (doorHeightOf(ev.tags) === 'malformed') return null
  const look = ev.tags.filter((t) => Array.isArray(t) && t[0] === 'look' && typeof t[1] === 'string')
  const door = doorHeightOf(ev.tags)
  const melody = melodyAskOf(ev.tags, lock[1])
  return { name: nameOf(ev.tags, 'chest'), lockPubkey: lock[1], senderPubkey: lock[2], requires: capped(ev.tags, 'requires', MAX_ITEM_NAME), payload: ev.content, ...(look.length ? { look } : {}), ...(typeof door === 'number' ? { door } : {}), ...(melody ? { melody } : {}) }
}

/** What an inline item is, by its kind: the part of a Hidden that is not about where or who. */
export interface ItemBody {
  type: HiddenType
  shard?: ShardModel
  text?: string
  key?: KeyItem
  chest?: ChestItem
  audio?: AudioItem
  /** A seed (DECK-0008 §8.2), read with every check before its DNA. */
  seed?: SeedItem
  /** A DNA taken out of a chest (DECK-0008 §8.1). */
  dna?: DnaItem
  /** A blueprint card (DECK-0010 §7). */
  blueprint?: BlueprintItem
}

/**
 * The blueprint a card carries, or null when the card must be dropped
 * (DECK-0010 §7.2 step 2): its content is not a record that passes every
 * check of §5.4, its signature included.
 */
export function blueprintItemOf(card: Pick<NostrEvent, 'kind' | 'content'>): BlueprintItem | null {
  const record = cardRecord(card)
  if (!record) return null
  let authentic = false
  try { authentic = verifyOnce(record as NostrEvent) } catch { authentic = false }
  if (!authentic) return null
  const view = readRecord(record)
  return view ? { record: record as NostrEvent, title: view.title } : null
}

/**
 * Read an inline item by its kind, or null for a kind this client does not
 * know or an item that does not parse (spec §7.6: a reader skips what it
 * cannot read, and only that). The same reading serves a bag's items and a
 * chest's contents, so a key is a key wherever it is found.
 */
export function readItem(inner: Pick<NostrEvent, 'kind' | 'content' | 'tags' | 'id'>, author: string | null): ItemBody | null {
  if (!wellShaped(inner)) return null
  if (inner.kind === SHARD_KIND) {
    let raw: unknown
    try { raw = JSON.parse(inner.content) } catch { return null }
    const shard = fromPayload(raw, inner.id)
    // The pieces it carries count only under `author` (DECK-0003 §1.10): the
    // item's signer, or for an unsigned one the bag's or chest's signer, never
    // the pubkey it claims; null honours none.
    return shard ? { type: 'shard', shard: keepOwnTable(shard, author) } : null
  }
  if (inner.kind === MESSAGE_KIND) {
    return inner.content ? { type: 'message', text: inner.content.slice(0, MAX_MESSAGE_LENGTH) } : null
  }
  if (inner.kind === KEY_KIND) {
    const key = keyItemOf(inner)
    return key ? { type: 'key', key } : null
  }
  if (inner.kind === CHEST_KIND) {
    const chest = chestItemOf(inner)
    return chest ? { type: 'chest', chest } : null
  }
  if (inner.kind === AUDIO_KIND) {
    const audio = audioItemOf(inner)
    return audio ? { type: 'audio', audio } : null
  }
  if (inner.kind === SEED_KIND) {
    // Its tags and its work at the base price, before anything is fetched for it (DECK-0008 §8.2).
    const ev = inner as Pick<NostrEvent, 'kind' | 'content' | 'tags' | 'id'> & Partial<Pick<NostrEvent, 'pubkey' | 'created_at'>>
    if (typeof ev.pubkey !== 'string' || typeof ev.created_at !== 'number') return null
    const seed = seedItemOf({ id: ev.id, kind: ev.kind, pubkey: ev.pubkey, created_at: ev.created_at, tags: ev.tags, content: ev.content })
    return seed ? { type: 'seed', seed } : null
  }
  if (inner.kind === DNA_KIND) {
    // A written DNA, by its `dna` line, with caps that price (§7, §8.1); one
    // whose text the engine refuses is skipped (a reader never grows it, §3).
    // A mixed DNA (empty content) is not read as a chest item yet. Its
    // signature is checked by the chest reader (lib/chests.ts readEntry).
    if (inner.content === '' || capsFromTags(inner.tags) === null) return null
    const read = tryParseDna(inner.content)
    return read.ok ? { type: 'dna', dna: { name: read.dna.name } } : null
  }
  if (inner.kind === BLUEPRINT_KIND) {
    const blueprint = blueprintItemOf(inner)
    return blueprint ? { type: 'blueprint', blueprint } : null
  }
  return null
}

/**
 * A short one-line look at a message, for a title or a row. A nonfungible.cash
 * claim link reads as "NFT link": its key is what claims, so no row, title or
 * label ever shows it (lib/nftLink).
 */
export function messagePreview(text: string, max = 32): string {
  const t = replaceNftLinks(text, NFT_WORDS).trim().replace(/\s+/g, ' ')
  return t.length > max ? `${t.slice(0, max)}…` : t || 'empty'
}

/** What a hidden thing is called in a row, a chip or a ghost: a message's preview, else its name. */
export function hiddenLabel(h: Pick<ItemBody, 'type' | 'text' | 'shard' | 'key' | 'chest' | 'audio' | 'seed' | 'dna'> & Partial<Pick<ItemBody, 'blueprint'>>, max = 32): string {
  if (h.type === 'message') return messagePreview(h.text ?? '', max)
  if (h.type === 'audio') return h.audio?.title ?? 'audio'
  if (h.type === 'key') return h.key?.name ?? 'key'
  if (h.type === 'chest') return h.chest?.name ?? 'chest'
  if (h.type === 'seed') return h.seed?.title || 'seed'
  if (h.type === 'dna') return h.dna ? `${h.dna.name} DNA` : 'DNA'
  if (h.type === 'blueprint') return h.blueprint?.title || 'blueprint'
  return h.shard?.name ?? 'shard'
}

/** What a decoded hidden thing carries, ready to render. */
export interface Hidden {
  /**
   * The item's stable identity: its inner event id. For a LIVE LINK (a
   * reference to a public object) it is `linkKey`: the bag and the entry.
   */
  eventId: string
  /**
   * The inner event itself, verified (innerAuthentic: a message is a rumor
   * with no `sig`, vouched for by the bag's signature), and the region key
   * that opened its bag, as hex. Together they let a find of your own become a deployment
   * on this device: enough to rebuild, broadcast or delete the bag from here.
   * Absent on the ceremony's preview items, which came out of no bag.
   */
  inner?: Rumor
  keyHex?: string
  /** The envelope (bag) currently holding it; changes when the bag is rewritten. */
  bagId: string
  /** The bag's `d` tag (spec §8.6 lookup id): with the author it is the bag's address. */
  lookupId: string
  /** The author, from the inner (and envelope) pubkey. */
  author: string
  at: Position
  plane: Plane
  /**
   * The height of the bag's region, the discovery radius: the height of the
   * key that opened it when the reader knows it, else the bag's height tag
   * (`H`, or a legacy `h`; heightHint), which is optional (spec §8.6). A bag
   * that omits it still has a height.
   */
  height: number
  /**
   * What the bag says in public: its `H`, its hint, its riddle (BagSettings),
   * shared by every item in it. Absent on the ceremony's preview items, which
   * came out of no bag.
   */
  bag?: BagSettings
  /** When the inner event was made. */
  createdAt: number
  type: HiddenType
  shard?: ShardModel
  text?: string
  key?: KeyItem
  chest?: ChestItem
  audio?: AudioItem
  seed?: SeedItem
  /** A blueprint card (DECK-0010 §7): the creator's record. Its placer is `author`, the bag's or chest's signer. */
  blueprint?: BlueprintItem
  /**
   * Set when the item was hidden by reference: the entry itself, which is what
   * a rewrite of the bag must carry forward. `inner` is then the referenced
   * event (the kind 33331 object), and its author may differ from `author`,
   * the key that placed it (spec §7.6).
   */
  ref?: Reference
  /**
   * Set when the item was read from a sealed entry (kind 33335, spec §7.6):
   * the bag's reference to it, and the signed sealed entry. The item itself
   * is `inner`, read exactly as if it stood inline, so it is identified,
   * attributed and placed by its own id, lineage and `C`; `ref` stays unset.
   * A rewrite of the bag carries the reference, never the item inline.
   */
  sealedRef?: Reference
  sealedEvent?: NostrEvent
  /**
   * Set when this was revealed from inside a chest: that chest's inner event
   * id. It is then not a bag entry but part of the chest's sealed contents,
   * so taking it out means sealing the chest again without it (useShards
   * removeFromChest), never rewriting the bag's entries directly.
   */
  chestId?: string
  /**
   * Set when this was revealed from inside a chest and its author is a
   * claim (lib/chests.ts readContents): unsigned, and not a rumor of the
   * chest's signer. Never set on a bag's own items, which are checked
   * against the bag's signer or dropped.
   */
  claim?: true
  /**
   * Set when this was read from a room bag (DECK-0004 §3.7.2): the door whose
   * room it stands in. Its `lookupId` and `keyHex` are then the room bag's
   * and the room key, and its `height` the room's.
   */
  room?: { doorId: string }
  /**
   * When the bag it was read from was written: what says a bag read now is newer
   * than something this device thinks is in it (useShards pruneGoneDoors).
   */
  bagAt?: number
}

/**
 * Why no reader could open this shard, or null when every reader can.
 *
 * A bag is opened with the same `fromPayload` every client runs, and an item
 * it refuses is dropped in silence (fromInner). So the check runs before the
 * seal: the same round trip a stranger's client will make. There is no size
 * in it, because the format has no ceiling (DECK-0003 §1.8); what remains is
 * the malformed and the empty, which the workshop should never produce and
 * which this catches if it ever does.
 */
export function shardRefusal(shard: ShardModel): string | null {
  if (shard.vertices.length === 0 && (shard.parts?.length ?? 0) === 0) return 'This shard has no vertices and places nothing.'
  if (!fromPayload(toPayload(shard), shard.id)) return 'The format refuses this shard as it is, so nobody could open it. Check it in the workshop.'
  return null
}

/**
 * NIP-70's protected tag. Every item sealed in a bag or a chest carries it
 * (arkinox, 2026-10-20): a relay that honours it accepts the event only from
 * its author, so a finder cannot republish the hider's item. Never on what
 * is published on its own (a kind 33331 object, which others place by
 * reference), never on the envelope, never on chat.
 */
export const PROTECTED_TAG: readonly string[] = ['-']

/** Whether a list of tags carries NIP-70's `-`. */
export function isProtectedTags(tags: readonly (readonly string[])[]): boolean {
  return tags.some((t) => Array.isArray(t) && t[0] === '-')
}

/** The inner shard event template (kind 3330), signed by the author, with NIP-70's `-`. */
export function shardInnerTemplate(shard: ShardModel, at: Position, plane: Plane, createdAt: number, credit?: Credit): EventTemplate {
  return {
    kind: SHARD_KIND,
    created_at: createdAt,
    // OPAQUE for a shard whose author never chose (DECK-0003 §1.12).
    content: JSON.stringify(toPayload(withAuthoredConstrain(shard))),
    // A copy of someone else's object credits it (sno-core creditTags). The
    // item is sealed in the bag, so the credit is as private as the item.
    tags: [['C', positionHex(at, plane)], ...(credit ? creditTags(credit) : []), [...PROTECTED_TAG]],
  }
}

/**
 * The identity an item keeps across EDIT (arkinox, 2026-10-16: "keep the d
 * tag so comments and reactions aren't lost"). An item carried inline is a
 * regular event, so moving it signs a new one with a new id; the new one
 * carries `["d", <first version's id>]`, and comments and reactions name that
 * id, whichever version they were made on. The tag is sealed in the bag like
 * the rest of the item, so it says nothing to a relay. An item with no `d` is
 * its own first version. A shard hidden by reference is a kind 33331 object
 * with a `d` of its own, which EDIT keeps, so it needs nothing here (null).
 */
export function itemLineage(inner: Pick<NostrEvent, 'id' | 'kind' | 'tags'> | undefined): string | null {
  if (!inner || inner.kind === OBJECT_KIND) return null
  // Only an event id: a `d` of any other shape is not a lineage, and is ignored.
  return inner.tags.find((t) => t[0] === 'd' && /^[0-9a-f]{64}$/.test(t[1] ?? ''))?.[1] ?? inner.id
}

/**
 * An edited item's template: the new place (`C`, from `next`) and the
 * lineage `d`, then every other tag the version it replaces carried (a
 * credit, a picture), so a move changes only where it is. NIP-70's `-` goes
 * out when `next` carries it, so an item hidden before every item carried
 * it gains it on its first move, and never twice.
 */
export function editedTemplate(next: EventTemplate, previous: Pick<NostrEvent, 'id' | 'kind' | 'tags'>): EventTemplate {
  const at = next.tags.find((t) => t[0] === 'C')
  const lineage = itemLineage(previous) ?? previous.id
  const kept = previous.tags.filter((t) => t[0] !== 'C' && t[0] !== 'd')
  const protect = isProtectedTags(next.tags) && !isProtectedTags(kept) ? [[...PROTECTED_TAG]] : []
  return { ...next, tags: [...(at ? [at] : []), ['d', lineage], ...kept, ...protect] }
}

/**
 * MOVE of an item carried inline that is not a shard (a key item, a message,
 * hidden audio): the same item at a new place. Its kind, content and every
 * tag stay exactly as the version it replaces had them, so nothing about it
 * changes but where it is; editedTemplate gives it the new `C` and the
 * lineage `d`. `replace` names tags the move sets afresh (hidden audio's
 * `fade`, clamped to the room it has at the new place): `tags` stand where
 * the first old one of those names stood, or at the end when there was
 * none, and the old ones go.
 */
export function movedTemplate(
  previous: Pick<NostrEvent, 'id' | 'kind' | 'tags' | 'content'>,
  at: Position,
  plane: Plane,
  createdAt: number,
  replace: { names: readonly string[]; tags: readonly string[][] } = { names: [], tags: [] },
): EventTemplate {
  const fresh = replace.tags.map((t) => [...t])
  let placed = false
  const kept = previous.tags.flatMap((t) => {
    if (!replace.names.includes(t[0])) return [t]
    if (placed) return []
    placed = true
    return fresh
  })
  const next: EventTemplate = { kind: previous.kind, created_at: createdAt, content: previous.content, tags: [['C', positionHex(at, plane)], [...PROTECTED_TAG]] }
  const edited = editedTemplate(next, { id: previous.id, kind: previous.kind, tags: kept })
  return placed ? edited : { ...edited, tags: [...edited.tags, ...fresh] }
}

/** The `d` of an addressable event, or ''. */
export function dOf(ev: Pick<NostrEvent, 'tags'>): string {
  return ev.tags.find((t) => t[0] === 'd')?.[1] ?? ''
}

/**
 * The inner message event template (kind 1), with NIP-70's `-`. It is
 * sealed as a rumor (rumorOf), never signed: a signed kind 1 lifted out of
 * the bag would show anywhere as the hider's own public note, with the exact
 * coordinate it was hidden at, and a rumor proves nothing once copied
 * (arkinox, 2026-10-20). This holds in a chest as in a bag.
 */
export function messageInnerTemplate(text: string, at: Position, plane: Plane, createdAt: number): EventTemplate {
  return {
    kind: MESSAGE_KIND,
    created_at: createdAt,
    content: text.slice(0, MAX_MESSAGE_LENGTH),
    tags: [['C', positionHex(at, plane)], [...PROTECTED_TAG]],
  }
}

/**
 * The inner key event template (kind 3340), signed by the hider (B1 §2.1).
 * The private key rides in a `secret` tag and never in the content: a client
 * that does not know this kind shows an item's content as text, and a secret
 * must not be the thing it shows (arkinox, 2026-10-09). The content is the
 * hider's sentence about the key, or empty. `item` is the public key, so a
 * reader can check one against the other; `-` is NIP-70, so a finder cannot
 * republish the hider's signed item to a compliant relay.
 *
 * A picture rides in NIP-92's `imeta` tag as a data URI with its mime and
 * size (lib/itemPicture.ts, arkinox, 2026-10-10). The tag is optional and a
 * reader that does not know it skips it, so an item with a picture reads the
 * same as one without on a client that only knows the tags above (the MCP
 * server among them). The model and its motions ride the same way, in a
 * `model` and an `animate` tag (lib/itemModel.ts, arkinox, 2026-10-21), or
 * the item's own object in a `look` tag in place of the `model` (DECK-0004
 * §2.5): inline here; one too large for its tag is sealed at the hide
 * (store/useShards.ts), with the key of the bag it goes into.
 */
export function keyInnerTemplate(key: KeyItem, at: Position, plane: Plane, createdAt: number): EventTemplate {
  const tags: string[][] = [['C', positionHex(at, plane)], ['title', key.name.slice(0, MAX_ITEM_NAME)], ['item', key.itemPubkey], ['secret', key.secretHex], ['-']]
  const picture = key.image && key.imageDim ? imetaTag(key.image, key.imageDim) : null
  if (picture) tags.push(picture)
  // The SNO it wears and how it moves (lib/itemModel.ts): optional, and
  // skipped by a reader that does not know them, as the picture is. Its look
  // or its model, never both (DECK-0004 §2.5).
  tags.push(...wornTags(key))
  return { kind: KEY_KIND, created_at: createdAt, content: key.about.slice(0, MAX_ABOUT), tags }
}

/**
 * The inner blueprint card template (kind 3343, DECK-0010 §7.1), signed by
 * whoever places it: the creator's whole signed record as its content,
 * unchanged (a copy left by a finder carries the same record, §7.5), its `C`
 * and NIP-70's `-`. No title or other tag of its own: what it is lives in the
 * record.
 */
export function blueprintInnerTemplate(record: NostrEvent, at: Position, plane: Plane, createdAt: number): EventTemplate {
  return cardTemplate(record, positionHex(at, plane), createdAt)
}


/** Whether a chest or door carries a melody tag, of any version. */
export function hasMelodyTag(ev: Pick<NostrEvent, 'tags'>): boolean {
  return ev.tags.some((t) => Array.isArray(t) && t[0] === MELODY_TAG)
}

/** The melody tag of the lock a chest or door is sealed to, or none: one made for another lock is never written beside it. */
function ownMelody(chest: ChestItem): string[][] {
  return chest.melody?.lock === chest.lockPubkey ? [melodyTag(chest.melody)] : []
}

/** What a chest or door with more than one lock says to a change that would seal it again: this client seals to one, so the others would be lost. */
export const TWO_LOCKS = 'It has more than one lock, and this app can only seal it to one. Nothing was changed.'

/** Whether a chest or door carries more than one lock, as a newer client may write. The first is the one read here (chestItemOf). */
export function hasMoreLocks(ev: Pick<NostrEvent, 'tags'>): boolean {
  return ev.tags.filter((t) => Array.isArray(t) && t[0] === 'lock').length > 1
}

/**
 * The tags of a chest or door signed again: the old ones as they stand, in
 * their order, a second tag of a known kind and one never heard of among
 * them, with only what changed replaced where it stood (as movedTemplate does
 * for a key). What a newer client wrote is so never dropped, except where it
 * spoke of what changed:
 *
 * - a new place takes the old `C` with it, values after the place included;
 * - a new title takes the old title, its old spelling `name` and their values;
 * - a new lock takes the old one's values, its label's and its melody. Beside
 *   another lock a melody would ask for a tune that opens nothing, and a label
 *   longer than is read here would go out with text its hider never saw.
 *
 * Text nobody changed goes out as it was written: what is read here is
 * trimmed and capped, and a newer client's may be longer. Throws TWO_LOCKS
 * when it would seal again what carries more than one lock.
 */
function chestTagsAgain(before: readonly string[][], own: { place: string; title: string; chest: ChestItem }): string[][] {
  const { place, title, chest } = own
  const old = before.filter((t) => Array.isArray(t) && typeof t[0] === 'string')
  const lock = old.find((t) => t[0] === 'lock') ?? []
  const sameLock = lock[1] === chest.lockPubkey
  // The sender is a one-time key, so the same one is the same seal.
  const sameSeal = sameLock && lock[2] === chest.senderPubkey
  if (!sameSeal && hasMoreLocks({ tags: old })) throw new Error(TWO_LOCKS)
  const samePlace = tagValue(old, 'C') === place
  // Trimmed on both sides: the cap can leave a space at the end of what is read, which a form then trims.
  const sameTitle = nameOf(old, 'chest').trim() === title.trim()
  const sameLabel = sameLock && capped(old, 'requires', MAX_ITEM_NAME).trim() === chest.requires.trim()
  const sameDoor = tagValue(old, 'door') === String(chest.door)
  // The melody its lock was made for, when it is a new one or an older tab dropped its tag.
  const melody = ownMelody(chest)
  const looks = (chest.look ?? []).map((t) => [...t])
  const kindOf = (t: readonly string[]): string => `${t.length} ${t[2] ?? ''}`
  /** The look that stands where `t` did: itself, when it is still worn, else the one of its kind. */
  const lookFor = (t: string[]): string[][] => {
    const same = looks.findIndex((l) => l.length === t.length && l.every((v, i) => v === t[i]))
    const at = same >= 0 ? same : looks.findIndex((l) => kindOf(l) === kindOf(t))
    return at < 0 ? [] : looks.splice(at, 1)
  }
  const seen = new Set<string>()
  const tags = old.flatMap((t): string[][] => {
    const name = t[0] === 'name' ? 'title' : t[0]
    const first = !seen.has(name)
    seen.add(name)
    switch (name) {
      case 'C': return samePlace ? [[...t]] : first ? [['C', place]] : []
      case 'title': return sameTitle ? [[...t]] : first ? [['title', title]] : []
      case 'lock': return sameSeal ? [[...t]] : [['lock', chest.lockPubkey, chest.senderPubkey, ...(sameLock ? t.slice(3) : [])]]
      case 'requires':
        if (sameLabel) return [[...t]]
        if (!sameLock) return first ? [['requires', chest.requires]] : []
        return first ? [['requires', chest.requires, ...t.slice(2)]] : [[...t]]
      case 'door': return chest.door === undefined ? [] : sameDoor || !first ? [[...t]] : [['door', String(chest.door), ...t.slice(2)]]
      case 'look': return lookFor(t)
      case MELODY_TAG: return sameLock ? [[...t]] : first ? melody : []
      default: return [[...t]]
    }
  })
  // What it had no tag for: a chest that becomes a door, a first look, a first label.
  const added = [
    ...(!seen.has('title') && !sameTitle ? [['title', title]] : []),
    ...(!seen.has('requires') && chest.requires ? [['requires', chest.requires]] : []),
    ...looks,
    ...(!seen.has('door') && chest.door !== undefined ? [['door', String(chest.door)]] : []),
    ...(!seen.has(MELODY_TAG) ? melody : []),
  ]
  const end = tags.findIndex((t) => t[0] === PROTECTED_TAG[0])
  return end < 0 ? [...tags, ...added, [...PROTECTED_TAG]] : [...tags.slice(0, end), ...added, ...tags.slice(end)]
}

/**
 * The inner chest event template (kind 3341), signed by the hider (B1 §2.2).
 * The content is the sealed payload (lib/chests.ts sealEntries); `lock` names
 * the public key it is sealed to and the one-time sender's public key, and
 * `requires` is the hider's label of what opens it, and `look` what it is
 * drawn as, closed and open (DECK-0004 §3.6), carried as read. On a door,
 * `door` gives its height (§3.7.1). `-` is NIP-70, as on every item. A chest stays signed: its signature is what vouches for the
 * messages sealed inside it, which are rumors (lib/chests.ts readContents).
 *
 * `previous` is the version this one replaces (an edit, a move, a reseal, a
 * conversion): its tags stay as they stand but for what changed
 * (chestTagsAgain). Every caller that signs a standing chest or door again
 * MUST pass it; without it, a tag a newer client wrote is lost for good.
 */
export function chestInnerTemplate(chest: ChestItem, at: Position, plane: Plane, createdAt: number, previous?: Pick<NostrEvent, 'tags'>): EventTemplate {
  const place = positionHex(at, plane)
  const title = chest.name.slice(0, MAX_ITEM_NAME)
  return {
    kind: CHEST_KIND,
    created_at: createdAt,
    content: chest.payload,
    tags: previous
      ? chestTagsAgain(previous.tags, { place, title, chest })
      : [['C', place], ['title', title], ['lock', chest.lockPubkey, chest.senderPubkey], ['requires', chest.requires], ...(chest.look ?? []).map((t) => [...t]), ...(chest.door !== undefined ? [['door', String(chest.door)]] : []), ...ownMelody(chest), [...PROTECTED_TAG]],
  }
}

/**
 * The inner chat event template (kind 23333). It goes out as a rumor
 * (chatRumor): an id and no signature.
 *
 * Never published bare: it only ever travels inside a CHAT_BAG_KIND envelope
 * keyed to the region it was said in, so a relay sees ciphertext and the
 * people standing in that region see the words.
 */
export function chatInnerTemplate(text: string, at: Position, plane: Plane, createdAt: number, lookupId: string, mentions: readonly string[] = []): EventTemplate {
  return {
    kind: CHAT_KIND,
    created_at: createdAt,
    content: text.slice(0, MAX_CHAT_LENGTH),
    // `d` names the room the way other ephemeral-chat clients do, and the room
    // is the region: its lookup id. `C` is where the speaker stood. A `p` per
    // person mentioned follows, after both, so a line with no mentions is
    // exactly what it was before mentions existed (arkinox, 2026-10-11).
    tags: [['d', lookupId], ['C', positionHex(at, plane)], ...mentionTags(mentions)],
  }
}

/**
 * A chat line as it is sealed: an unsigned rumor, the way NIP-17 carries a
 * kind 14 (arkinox, 2026-10-13). Its id is computed, so replies, mentions
 * and the history still name it, but it has no signature: a signed line
 * could be lifted out of the envelope and shown anywhere as standalone proof
 * of who said it, and a rumor cannot be republished as a valid event. Who
 * said it is vouched for by the envelope, which the speaker does sign
 * (chatInners requires the two pubkeys to match).
 */
export type ChatRumor = Rumor

/**
 * Seal-ready rumor of a template, by `pubkey`: its id computed as NIP-01
 * computes it, and no signature. A chat line and a message are sealed this
 * way; `pubkey` must be the key that signs the envelope (or the chest) that
 * carries it, or no reader will accept it.
 */
export function rumorOf(template: EventTemplate, pubkey: string): Rumor {
  const unsigned = { kind: template.kind, created_at: template.created_at, tags: template.tags, content: template.content, pubkey }
  return { ...unsigned, id: getEventHash(unsigned) }
}

/** Seal-ready rumor of a chat template, said by `pubkey`. */
export const chatRumor: (template: EventTemplate, pubkey: string) => ChatRumor = rumorOf

/**
 * Whether a rumor is what it says: its fields have their types and its `id`
 * is the hash of them (NIP-01). Says nothing of who wrote it; that is the
 * signer of whatever carries it.
 */
export function rumorHolds(ev: Partial<Rumor>): boolean {
  if (typeof ev.kind !== 'number' || typeof ev.created_at !== 'number' || typeof ev.content !== 'string' || typeof ev.pubkey !== 'string' || typeof ev.id !== 'string') return false
  if (!Array.isArray(ev.tags) || !ev.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === 'string'))) return false
  try {
    return getEventHash({ kind: ev.kind, created_at: ev.created_at, tags: ev.tags, content: ev.content, pubkey: ev.pubkey }) === ev.id
  } catch { return false }
}

/**
 * The kinds a writer seals as rumors, and so the only unsigned kinds a bag
 * vouches for (spec §7.6 Rumors): a message (arkinox, 2026-10-20) and hidden
 * audio (DECK-0007 §3, 2026-10-23). Both are kinds other clients show in a
 * public feed, where a signed copy lifted out of the bag would read as the
 * hider's own post.
 */
export const RUMOR_KINDS: ReadonlySet<number> = new Set([MESSAGE_KIND, AUDIO_KIND])

/** Whether a kind is written as a rumor (RUMOR_KINDS). */
export function sealedAsRumor(kind: number): boolean {
  return RUMOR_KINDS.has(kind)
}

/**
 * Whether an inline item of a bag is authentic for the key that signed the
 * bag (arkinox, 2026-10-20). Its `pubkey` must be the bag's signer, always:
 * an envelope carrying someone else's event is not theirs to place. Then:
 *   - a message (kind 1) or hidden audio (kind 1063) with no `sig` (or an
 *     empty one) is a rumor, accepted when its id is its hash (rumorHolds),
 *     and its author is the bag's signer, whose signature over the bag
 *     covers it (RUMOR_KINDS);
 *   - anything that carries a `sig` must verify: a signed message from a
 *     client before 2026-10-20 still reads;
 *   - any other kind without a `sig` is dropped, as it always was here.
 */
export function innerAuthentic(inner: Partial<Rumor>, signer: string): boolean {
  if (!inner || typeof inner !== 'object' || Array.isArray(inner) || typeof inner.kind !== 'number' || inner.pubkey !== signer) return false
  // No `sig`, or an empty one, is unsigned (spec 7.6), as the chest reader has it.
  if (inner.sig === undefined || inner.sig === '') return sealedAsRumor(inner.kind) && rumorHolds(inner)
  try { return verifyOnce(inner as NostrEvent) } catch { return false }
}

/**
 * Longest riddle a bag carries in its `content` (spec §7.7 "Riddles"). It is
 * public plaintext that every seeker reads in the HIDDEN BAGS list before finding
 * anything, so it is a clue rather than a letter: 280 characters, a post's
 * length, is room for a riddle of a few lines and keeps the list legible. A
 * longer message belongs inside the bag, where MAX_MESSAGE_LENGTH applies.
 */
export const MAX_RIDDLE_LENGTH = 280

/**
 * What a bag says in public about itself, beyond its lookup id: three choices
 * the hider makes in the deploy bar (arkinox, 2026-10-01). They belong to the
 * BAG, not to any one item: a bag is one addressable event per author and
 * region holding everything hidden there (spec §7.6), so every rewrite of it
 * carries them forward.
 *   - `heightTag`: whether the bag carries its `H` tag (spec §8.6, optional),
 *     which tells seekers what height to compute to.
 *   - `hint`: the hint box's heights (spec §7.7), or null for no hint. The
 *     deploy bar offers the sector hint, 30 on every axis; a finer box another
 *     client wrote is kept as it is.
 *   - `riddle`: the plaintext the bag's `content` carries for humans (§7.7).
 */
export interface BagSettings {
  heightTag: boolean
  hint: HintHeights | null
  riddle: string
  /** Publish what is inside, by kind and count, money and NFTs left out unless `money` (`contents` tags; bagContentsTags). */
  contents: boolean
  /**
   * Publish that money or NFTs are inside, when a cashu token or an NFT claim
   * link is: their counts with `contents`, their rows alone without
   * (bagContentsTags). Off unless the hider turns it on (arkinox, 2026-11-15:
   * "money off by default"; owner ruling 2026-11-16: NFT claim links are
   * hidden by default the same way, spec §7.7 Claimable kinds). Named for
   * money because the saved choice was money's first (store/deployHintPrefs.ts).
   */
  money: boolean
}

/** A bag as this client always wrote one before the choices existed: its height, no hint, no riddle, nothing said of its contents. */
export const DEFAULT_BAG_SETTINGS: BagSettings = { heightTag: true, hint: null, riddle: '', contents: false, money: false }

/**
 * A NEW bag's settings with the sector hint on (owner ruling 2026-11-13: "by
 * default sector hints should be ON for all bags"), where a sector can
 * contain a region of `height`. The game and tutorial bags take these as
 * they are; the deploy bar lays the player's saved hint switches over them
 * (store/deployHintPrefs.ts, all ON until touched). A hint must be at least the bag's height (spec §7.7) and a sector
 * is 30 on every axis, so above height 30 it starts off. DEFAULT_BAG_SETTINGS
 * stays what a bag that names no settings means, so a bag already out, a
 * room's bag (lib/doors.ts ROOM_BAG_SETTINGS) and a chat envelope keep theirs.
 */
export function newBagSettings(height: number): BagSettings {
  return { ...DEFAULT_BAG_SETTINGS, hint: hintFits(SECTOR_HINT, height) ? SECTOR_HINT : null }
}

/**
 * What a bag holds, by kind: shards (in the bag or by reference), messages,
 * keys, chests, hidden audio, and the cashu tokens and nonfungible.cash claim links (NFTs,
 * lib/nftLink) written in its messages.
 */
export interface BagContents { shard: number; message: number; key: number; chest: number; cashu: number; nft: number; audio: number; door: number; seed: number; dna: number; blueprint: number }

/**
 * What a bag holds, counted as spec §7.7 counts (Contents). An inline item by
 * its kind. A reference to a kind 33331 object as a shard, from its
 * coordinate alone. A sealed entry (33335) by the item it holds, exactly as if
 * that item stood inline, when that item is known: read when its bag was
 * opened, or kept when it was sealed (lib/sealed.ts sealedItemOf), whether
 * the bag names it by an `a` reference or an `e`. Any other reference, and a
 * sealed entry whose item was never read, counts as nothing.
 *
 * A blueprint card counts as `blueprint` wherever it stands, inside a chest
 * the bag holds too (DECK-0010 §7.6): `cardsInChests` is how many cards each
 * chest of the bag holds, by the chest's event id, as its writer sealed it.
 * What else a chest holds is never counted.
 */
export function bagContents(inners: readonly (BagEntry | ChatRumor)[], held?: ReadonlyMap<string, Pick<Rumor, 'kind' | 'content' | 'tags'>>, cardsInChests?: ReadonlyMap<string, number>): BagContents {
  const out: BagContents = { shard: 0, message: 0, key: 0, chest: 0, cashu: 0, nft: 0, audio: 0, door: 0, seed: 0, dna: 0, blueprint: 0 }
  for (const entry of inners) {
    let e: Pick<Rumor, 'kind' | 'content' | 'tags'>
    if (isReference(entry)) {
      if (entry[0] === 'a' && entry[1].startsWith(`${OBJECT_KIND}:`)) { out.shard++; continue }
      // An `e` reference says no kind: it counts by its item only once it was read as a sealed entry (sealedItemOf by event id).
      const item = sealedRefParts(entry) ? held?.get(entry[1]) ?? sealedItemOf(entry) : entry[0] === 'e' ? sealedItemOf(entry) : undefined
      if (!item) continue
      e = item
    } else e = entry
    if (e.kind === SHARD_KIND) out.shard++
    else if (e.kind === MESSAGE_KIND) { out.message++; out.cashu += cashuTokensAsWritten(e.content).length; out.nft += countNftLinks(e.content) }
    else if (e.kind === KEY_KIND) out.key++
    // A door counts as `door`, never as `chest` (spec §7.7, #82); what its room holds is never counted.
    else if (e.kind === CHEST_KIND) {
      if (isDoor(e.tags)) out.door++
      else {
        out.chest++
        const id = (e as Partial<Rumor>).id
        if (cardsInChests && typeof id === 'string') out.blueprint += cardsInChests.get(id) ?? 0
      }
    }
    else if (e.kind === AUDIO_KIND) out.audio++
    // Seeds and the DNAs hidden with them (DECK-0008 §8.2, Contents).
    else if (e.kind === SEED_KIND) out.seed++
    else if (e.kind === DNA_KIND) out.dna++
    // A blueprint card (DECK-0010 §7.6), after `dna`.
    else if (e.kind === BLUEPRINT_KIND) out.blueprint++
  }
  return out
}

/**
 * The order a bag's `contents` tags are written in, and read in. Hidden audio
 * (DECK-0007) came last, after the money kinds, so every bag written before
 * it keeps the order spec §7.7 gives; `door` (DECK-0004 §3.7, spec #82)
 * after it, for the same reason.
 */
export const CONTENTS_KINDS = ['shard', 'message', 'key', 'chest', 'cashu', 'nft', 'audio', 'door', 'seed', 'dna', 'blueprint'] as const

/**
 * The kinds anyone who reads them can redeem: a Cashu token and an NFT claim
 * link (spec §7.7 Claimable kinds). An NFT is not money; it is claimable.
 */
export const CLAIMABLE_KINDS = ['cashu', 'nft'] as const

function isClaimable(kind: string): boolean {
  return (CLAIMABLE_KINDS as readonly string[]).includes(kind)
}

/**
 * The public tags a bag's contents settings write (arkinox, 2026-10-18:
 * "a hint type that indicates money is hidden" and "an optional contents
 * hint toggle that advertises what is in the bag"). Worked out from what is
 * in the bag each time it is sealed, so they are never stale. Spec §7.7
 * "Contents" (#75) and "Claimable kinds".
 *
 * The claimable kinds, cashu tokens and NFT claim links, are said only with
 * `money` on (arkinox, 2026-11-15: "money off by default"; owner ruling
 * 2026-11-16: NFTs the same way, since whoever finds a claim link can
 * redeem it). With `contents` on and `money` off, one
 * `["contents", kind, count]` per other kind present, and the cashu and nft
 * rows left out entirely, count and all: no row says them another way,
 * there is no total, and a message that holds a token or a link counts as a
 * message, as any other does. So a bag with them says exactly what it would
 * without them. With both on, cashu and NFTs are counted beside the rest.
 * With `money` alone, `["contents", "cashu"]` while a token is inside and
 * `["contents", "nft"]` while a link is, with no count, and nothing once
 * neither is.
 */
export function bagContentsTags(inners: readonly (BagEntry | ChatRumor)[], settings: Pick<BagSettings, 'contents' | 'money'>, held?: ReadonlyMap<string, Pick<Rumor, 'kind' | 'content' | 'tags'>>, cardsInChests?: ReadonlyMap<string, number>): string[][] {
  if (!settings.contents && !settings.money) return []
  const c = bagContents(inners, held, cardsInChests)
  if (settings.contents) return CONTENTS_KINDS.filter((k) => c[k] > 0 && (settings.money || !isClaimable(k))).map((k) => ['contents', k, String(c[k])])
  return CLAIMABLE_KINDS.filter((k) => c[k] > 0).map((k) => ['contents', k])
}

/**
 * A count as spec §7.7 writes one: a positive integer in decimal, with no
 * sign and no leading zeros (the rules of §10), and no cap. "03", "+3",
 * "1e2" and "0" are not counts.
 */
const CONTENTS_COUNT = /^[1-9][0-9]*$/

/** A bag's published counts by kind, each exactly as written (CONTENTS_COUNT), so a count of any size reads as it was written. */
export type ContentsCounts = Partial<Record<keyof BagContents, string>>

/**
 * What a bag's public tags say it holds (spec §7.7 "Reading contents"). A
 * row of a kind this client does not know is ignored, and so is a row whose
 * count is there but is not a count (CONTENTS_COUNT). What is left: whether
 * money is inside (a counted cashu row, or the cashu row with no count),
 * whether the money-alone form was written, whether an NFT is (a counted nft
 * row, or the nft row with no count: the claimable kinds are the ones with a
 * count-free form, spec §7.7 Claimable alone), and the counts when given. A
 * row of any other kind with no count says nothing. A claim, for display
 * only: what the bag holds is its plaintext.
 */
export function readBagContents(tags: string[][]): { money: boolean; moneyAlone: boolean; nft: boolean; nftAlone: boolean; counts: ContentsCounts | null } {
  const counts: ContentsCounts = {}
  let counted = false
  let moneyAlone = false
  let nftAlone = false
  for (const t of tags) {
    if (t[0] !== 'contents' || !(CONTENTS_KINDS as readonly string[]).includes(t[1] ?? '')) continue
    const kind = t[1] as keyof BagContents
    if (t[2] === undefined) { if (kind === 'cashu') moneyAlone = true; if (kind === 'nft') nftAlone = true; continue }
    if (typeof t[2] !== 'string' || !CONTENTS_COUNT.test(t[2])) continue
    counts[kind] = t[2]
    counted = true
  }
  return { money: moneyAlone || counts.cashu !== undefined, moneyAlone, nft: nftAlone || counts.nft !== undefined, nftAlone, counts: counted ? counts : null }
}

function sameHint(a: HintHeights | null, b: HintHeights | null): boolean {
  return a === null ? b === null : b !== null && a.every((h, i) => h === b[i])
}

/**
 * The settings a rewrite of a bag goes out with, field by field: what the
 * hider changed in the deploy bar (`chosen` differs from `seed`, the values
 * the controls started at) wins; what they left alone takes the bag's
 * `current` value, which may be newer than the seed because another device
 * rewrote the bag since. So a riddle or hint you never touched is carried
 * forward, never silently dropped, and one you cleared on purpose stays
 * cleared. `current` is null for a region with no bag yet. A hint that cannot
 * contain a region of `height` (spec §7.7) is dropped, and the riddle comes
 * out as the bag will carry it, trimmed and capped.
 */
export function resolveBagSettings(chosen: BagSettings, seed: BagSettings, current: BagSettings | null, height: number): BagSettings {
  const now = current ?? chosen
  const hint = sameHint(chosen.hint, seed.hint) ? now.hint : chosen.hint
  return {
    heightTag: chosen.heightTag !== seed.heightTag ? chosen.heightTag : now.heightTag,
    hint: hint && hintFits(hint, height) ? hint : null,
    riddle: (chosen.riddle !== seed.riddle ? chosen.riddle : now.riddle).trim().slice(0, MAX_RIDDLE_LENGTH),
    contents: chosen.contents !== seed.contents ? chosen.contents : now.contents,
    // A hide then sends money as the deploy bar shows it (store/deployHintPrefs.ts asShown).
    money: chosen.money !== seed.money ? chosen.money : now.money,
  }
}

/**
 * The settings a published bag carries. `height` is the region height the
 * reader knows the bag's key belongs to, used to judge a hint when the bag
 * itself states no height; a hint the spec calls malformed is read as absent
 * (§7.7). A bag read by a legacy `h` reads as `heightTag: true`, so rewriting
 * it carries its height forward as `H`.
 *
 * `holds` is what the bag's plaintext holds of the claimable kinds
 * (bagContents of its entries), which `money` is read against.
 */
export function bagSettingsOf(ev: NostrEvent, height: number, holds: Pick<BagContents, 'cashu' | 'nft'>): BagSettings {
  const h = heightHint(ev)
  const hint = parseHint(ev.tags, h ?? height)
  const said = readBagContents(ev.tags)
  // The money switch (money or NFTs) in either form: since it is its own
  // switch (arkinox, 2026-11-15), a cashu or nft row says the hider turned
  // it on, so a rewrite that is not a hide (a DELETE, a broadcast) keeps
  // saying it, as a bag already out keeps its hints until you hide into it
  // again. A hide sends it as the deploy bar shows it
  // (store/deployHintPrefs.ts asShown), so turning contents off no longer
  // leaves money said (review of #378).
  //
  // ON only where the bag already says every claimable kind it holds, so
  // that such a rewrite never says one it did not: a bag written before NFTs
  // joined the switch (owner ruling 2026-11-16) counted its NFTs with the
  // contents and may hold a token it kept quiet, and one that said only that
  // money is inside never said its NFTs. Such a bag reads OFF, and a
  // rewrite drops the row rather than add one.
  const money = (said.money || said.nft) && (said.money || holds.cashu === 0) && (said.nft || holds.nft === 0)
  return { heightTag: h !== null, hint: hint ? hint.heights : null, riddle: ev.content.slice(0, MAX_RIDDLE_LENGTH), contents: said.counts !== null, money }
}

/**
 * How many cashu tokens and NFT claim links a decrypted bag's list holds, for
 * bagSettingsOf. A list another client wrote that cannot be counted reads as
 * holding both, so the money switch reads ON only where both are said.
 */
export function claimableHeld(entries: readonly unknown[]): Pick<BagContents, 'cashu' | 'nft'> {
  try {
    const c = bagContents(entries.filter(isEntryShaped))
    return { cashu: c.cashu, nft: c.nft }
  } catch {
    return { cashu: 1, nft: 1 }
  }
}

/** Where a bag's region is, for a hint's base: any point inside the region will do (lib/hint.ts). */
export interface BagPlace { at: Position; plane: Plane }

/**
 * Wrap a BAG of signed inner events into one region envelope template.
 *
 * Spec §8.6: the envelope is keyed by `d = lookup_id`, so there is one per
 * (author, region, height). kind 33330 is addressable, so republishing it with
 * more items in the bag replaces the old one — which is how a region
 * accumulates content without a tag per item. The caller signs and publishes.
 * `createdAt` must exceed the previous bag's, so the relay keeps the newer.
 *
 * `settings` are the bag's public face (BagSettings above). The height goes
 * out as `H` (HEIGHT_TAG) unless the hider turned it off, and never as `h`;
 * chat envelopes (23330) are written here too, so they carry `H` as well.
 * A hint needs `place`, a point in the region, because the hint names the
 * aligned base of its box; it writes the `hint` tag and its sector tags
 * (lib/hint.ts), and a hint smaller than the region could not contain it,
 * so one whose heights are below `height` is refused here rather than
 * published as a claim no reader would accept. The riddle is the `content`,
 * trimmed and capped at MAX_RIDDLE_LENGTH.
 *
 * No NIP-70 `-` (protected) tag: it is only accepted from the authenticated
 * author on relays that support it, is refused outright on ones that do not,
 * and buys little anyway — the location encryption is the real gate, and anyone
 * who can decrypt can re-sign identical content as themselves regardless.
 */
export async function bagTemplate(inners: readonly (BagEntry | ChatRumor)[], regionKey: Uint8Array, lookupId: string, height: number, createdAt: number, kind: number = HIDDEN_KIND, settings: BagSettings = DEFAULT_BAG_SETTINGS, place?: BagPlace, held?: ReadonlyMap<string, Pick<Rumor, 'kind' | 'content' | 'tags'>>, cardsInChests?: ReadonlyMap<string, number>): Promise<EventTemplate> {
  return bagTemplateAround(inners, await encryptForRegion(regionKey, JSON.stringify(inners)), lookupId, height, createdAt, kind, settings, place, held, cardsInChests)
}

/**
 * bagTemplate around a ciphertext already made: everything but the
 * encryption. lib/bagFit.ts passes a stand-in of the ciphertext's exact length
 * to measure a bag without sealing it, since the length follows the
 * plaintext's (sealedLength).
 */
export function bagTemplateAround(inners: readonly (BagEntry | ChatRumor)[], ciphertext: string, lookupId: string, height: number, createdAt: number, kind: number = HIDDEN_KIND, settings: BagSettings = DEFAULT_BAG_SETTINGS, place?: BagPlace, held?: ReadonlyMap<string, Pick<Rumor, 'kind' | 'content' | 'tags'>>, cardsInChests?: ReadonlyMap<string, number>): EventTemplate {
  const tags: string[][] = [['d', lookupId], ['encrypted', ALGO, ciphertext], ['version', '2']]
  if (settings.heightTag) tags.push([HEIGHT_TAG, String(height)])
  if (settings.hint) {
    if (!place) throw new Error('A hint needs the place it points to.')
    if (!hintFits(settings.hint, height)) throw new Error(`A hint box of heights ${settings.hint.join(', ')} cannot contain a height ${height} region.`)
    tags.push(...hintTags(place.at, place.plane, settings.hint))
  }
  tags.push(...bagContentsTags(inners, settings, held, cardsInChests))
  return { kind, created_at: createdAt, content: settings.riddle.trim().slice(0, MAX_RIDDLE_LENGTH), tags }
}

function tag(ev: Pick<NostrEvent, 'tags'>, name: string): string | undefined {
  return ev.tags.find((t) => t[0] === name)?.[1]
}

/** The ciphertext out of an envelope, or null if it is not one. */
export function ciphertextOf(ev: NostrEvent): string | null {
  if (ev.kind !== HIDDEN_KIND && ev.kind !== CHAT_BAG_KIND) return null
  const enc = ev.tags.find((t) => t[0] === 'encrypted')
  if (!enc || enc[1] !== ALGO || !enc[2]) return null
  return enc[2]
}

/**
 * The bag's height tag (spec §8.6), or null when it states no height. The tag
 * is optional: a hider may keep the height to themselves (arkinox,
 * 2026-10-01), and a reader that opened the bag knows the height anyway,
 * because it is the height of the key it derived (unbag's `height`).
 *
 * The tag is `H` since 2026-10-21. It was `h`, which NIP-29 reads on an event
 * of any kind as the group the event is posted to, so a NIP-29 relay refused
 * bags and chat envelopes or filed them into a group. The rule (spec §8.6):
 * an event that carries any `H` tag is read by `H` alone, and its `h` tags
 * are ignored; an event without `H` is read by a legacy `h`. The tag read
 * MUST appear exactly once with a canonical decimal value; more than one, or
 * a malformed value, and the bag states no height (it is not invalid).
 */
export function heightHint(ev: Pick<NostrEvent, 'tags'>): number | null {
  const name = ev.tags.some((t) => t[0] === HEIGHT_TAG) ? HEIGHT_TAG : LEGACY_HEIGHT_TAG
  const found = ev.tags.filter((t) => t[0] === name)
  if (found.length !== 1) return null
  const h = found[0][1]
  if (h === undefined || !/^(0|[1-9][0-9]*)$/.test(h)) return null
  return Number(h)
}

/** What every item of one bag shares: its region's height and its public settings. */
interface BagFacts { height: number; bag: BagSettings; room?: { doorId: string } }

/** One inner event of a bag -> a Hidden, or null if it does not verify. `keyHex` is the key that opened the bag. */
function fromInner(inner: Rumor, outer: NostrEvent, keyHex: string, facts: BagFacts, heightKnown = true, origin?: RegionOrigin): Hidden | null {
  // By the same key that wrapped it, and signed, or a message sealed as a
  // rumor (innerAuthentic).
  // A DNA carried for the seeds planted from it (DECK-0008 §8.1, Public or
  // hidden): the bag is where a reader looks for it first (§8.2). One of
  // another author's is placed unchanged, signed by them, so it is not held
  // to the bag's signer; the resolver checks its id and signature itself.
  if (inner && typeof inner === 'object' && inner.kind === DNA_KIND) { noteBagDna(inner as NostrEvent); return null }
  if (!innerAuthentic(inner, outer.pubkey)) return null

  const coordHex = tag(inner, 'C')
  if (!coordHex) return null
  const { x, y, z, plane } = coordToXyz(hexToCoord(coordHex))
  const base = {
    eventId: inner.id,
    inner,
    keyHex,
    bagId: outer.id,
    bagAt: outer.created_at,
    lookupId: tag(outer, 'd') ?? '',
    author: outer.pubkey,
    at: { x, y, z },
    plane,
    ...facts,
    createdAt: inner.created_at,
  }

  // A door must stand where it was found (DECK-0004 §3.7.1): no higher than
  // its bag, and inside a room lower than the room. One that breaks either is
  // dropped, never read as a chest.
  // A bag of no known height has no bound to hold it to; the same for its place.
  if (inner.kind === CHEST_KIND && isDoor(inner.tags)) {
    if (heightKnown && doorRefusal(inner.tags, facts.height, facts.room ? facts.height : null)) return null
    if (heightKnown && origin) {
      const s = BigInt(facts.height)
      if ((x >> s) !== (origin.at.x >> s) || (y >> s) !== (origin.at.y >> s) || (z >> s) !== (origin.at.z >> s)) return null
    }
  } else if (inner.kind === CHEST_KIND && doorRefusal(inner.tags, facts.height, null)) return null
  // innerAuthentic held it to the bag's signer, so that is whose it is.
  const body = readItem(inner, outer.pubkey)
  return body ? { ...base, ...body } : null
}

/**
 * Decrypt a region envelope and return every item in its bag, verified.
 *
 * Empty covers every way it fails to open for you: not an envelope, the wrong
 * region key, or a bag that is not an array. Each item that does not verify is
 * dropped, not the whole bag.
 *
 * `height` is the height of the region `regionKey` was derived for, when the
 * caller knows it, as every scan does. It is the truth about the bag's region
 * (the key opened it), so it wins over the bag's height tag, and it is what
 * keeps a bag whose hider left the height off (arkinox, 2026-10-01) from
 * reading as a single gibson. Without it the height tag is used (heightHint),
 * and 0 when there is none.
 */
/**
 * What opening a bag found, by bag id: how many entries it held and how many
 * this client could read. A bag whose entries were all dropped (an unknown
 * kind, a failed verification, a reference that could not be fetched) was
 * still opened, and the reader is told so rather than shown nothing, as spec
 * §7.6 asks. An opaque payload (not a list of entries) is noted the same way.
 * Session-local, like the scan that fills it; a wrong key is not an opening
 * and leaves no reading.
 */
export interface BagReading {
  entries: number
  readable: number
  opaque: boolean
  /** References past MAX_REFERENCES_PER_BAG, not fetched: more is in the bag than was read (spec §7.6 Reading, rule 8). */
  skipped?: number
  /** Sealed entries found and refused (spec §7.6 Reading, rules 1 and 4): another signer's, a nested one, a door. */
  refused?: number
  /** Auroras held (DECK-0010 §8.8): readable, counted in `readable`, but seen in the room's sky rather than as items. */
  auroras?: number
  /** What stands placed in the bag and is read where it is, never taken (PlacedEntry): its Region Marker. Absent: none. */
  placed?: PlacedEntry[]
}

/**
 * A kind of thing a bag holds that is read where it stands rather than taken: a Region Marker (DECK-0010 §8.19).
 * A gravity well would be one more kind here, its icon one more line in hud/ItemIcon.tsx itemIconOf.
 */
export type PlacedKind = 'marker'

/** One placed thing as the bag panels show it: its kind, its entry id, its name, the height it names and its plane. */
export interface PlacedEntry {
  kind: PlacedKind
  id: string
  owner: string
  title: string
  /** The height of the region it names (a Marker's tier: 5, 8, 12 or 16 for its room's, 20, 24 or 30 for a sign in a Grid). */
  tier: number
  plane: Plane
}

/** Whether two readings say the same placed things, so an edited Marker's new name is a new reading. */
const samePlaced = (a: readonly PlacedEntry[] = [], b: readonly PlacedEntry[] = []): boolean =>
  a.length === b.length && a.every((p, i) => p.id === b[i].id && p.title === b[i].title && p.tier === b[i].tier)
const readings = new Map<string, BagReading>()
const readingListeners = new Set<() => void>()
let readingsVersion = 0
export function bagReading(bagId: string): BagReading | undefined { return readings.get(bagId) }
/** Rises whenever a reading changes, for hooks that subscribe. */
export function bagReadingsVersion(): number { return readingsVersion }
export function onBagReadings(listener: () => void): () => void {
  readingListeners.add(listener)
  return () => { readingListeners.delete(listener) }
}
function noteReading(bagId: string, reading: BagReading): void {
  const prev = readings.get(bagId)
  if (prev && prev.entries === reading.entries && prev.readable === reading.readable && prev.opaque === reading.opaque && (prev.skipped ?? 0) === (reading.skipped ?? 0) && (prev.refused ?? 0) === (reading.refused ?? 0) && (prev.auroras ?? 0) === (reading.auroras ?? 0) && samePlaced(prev.placed, reading.placed)) return
  readings.set(bagId, reading)
  readingsVersion++
  for (const listener of readingListeners) listener()
}

/**
 * A bag that does not open with its key: no ciphertext, one that does not
 * decrypt, or a decryption that is not a list of entries. A corrupt bag, or
 * a hostile one under someone's lookup id. It is not an empty bag: read as
 * one, the newest version of a bag stood for "holds nothing", and every find
 * read from an older version went with it, a room behind a door in it too
 * (RESCAN ALL, lib/bagVersions.ts staleFinds). So unbag throws it, and a
 * scan leaves what it already holds from that address as it was.
 */
export class BagUnreadable extends Error {
  constructor(readonly bagId: string) {
    super('This bag does not open with its key.')
    this.name = 'BagUnreadable'
  }
}

/**
 * A bag there is no room for in its place now (lib/placeRoom.ts): not opened,
 * so not current, and a scan leaves what it already holds from that address
 * as it was, as with BagUnreadable.
 */
export class BagLeftOut extends Error {
  constructor(readonly bagId: string) {
    super('There is no room for this bag now.')
    this.name = 'BagLeftOut'
  }
}

/** What an opening says of itself (unbag `seen`), and how it is to be read. */
export interface Opening {
  /** How many of the bag's entries are references (0 when it does not open). */
  references: number
  /** How it is read when others are read with it (lib/placeRoom.ts openInTurn). */
  turn?: Turn
  /** What each reference asked about came to, by name: the event it opened from, or null; the entries that place it (entryKey); and whether another look asks for it again (`ask`), or a newer version is waiting for room. */
  events?: Map<string, { ref: Reference; ev: NostrEvent | null; keys: readonly string[]; ask: boolean }>
  /** What the referenced events come to together, in characters. */
  size?: number
  /** Placements left out for want of room. */
  left?: number
  /** Some of those only for its author's share (lib/placeRoom.ts Turn heldBack): a second turn may take them in. */
  heldBack?: boolean
  /** The most that landed for it at once (lib/arrivals.ts): relays may hold larger, older versions of what it refers to. */
  landed?: number
  /** The referenced events taken in, by the entry that places each (entryKey), all of one name the same event: what is worth keeping to open the bag again without a relay. */
  taken?: Record<string, NostrEvent>
}

/**
 * `seen`, when given, is told what lib/foundCache.ts asks before keeping an
 * opening: which references the bag holds and what each opened from, since
 * one may open differently next time (a newer version of the object, or one
 * fetched that could not be before).
 *
 * Opens each entry once, with a limit on the total (lib/placeRoom.ts): one an
 * entry already open names is always placed.
 *
 * Throws BagUnreadable for a bag that does not open with `regionKey`, and
 * BagLeftOut for one there is no room for.
 */
export async function unbag(outer: NostrEvent, regionKey: Uint8Array, resolve?: ResolveReference, origin?: RegionOrigin, height?: number, seen?: Opening, room?: { doorId: string }): Promise<Hidden[]> {
  const taken = roomFor(outer, origin, height ?? heightHint(outer) ?? undefined, seen?.turn, room !== undefined)
  let items: Hidden[]
  try {
    items = await openBag(outer, regionKey, taken, resolve, origin, height, seen, room)
    // Nothing of it to show, for want of room alone.
    if (items.length === 0 && taken.left > 0) throw new BagLeftOut(outer.id)
  } catch (e) {
    if (e instanceof BagLeftOut) taken.refuse()
    else taken.fail()
    throw e
  }
  taken.standing(items.map((h) => { const ref = h.ref ?? h.sealedRef; return { name: ref ? refName(ref) : null, at: h.at, ...reachOfFind(h) } }))
  taken.keep()
  return items
}

async function openBag(outer: NostrEvent, regionKey: Uint8Array, taken: BagRoom, resolve?: ResolveReference, origin?: RegionOrigin, height?: number, seen?: Opening, room?: { doorId: string }): Promise<Hidden[]> {
  const ct = ciphertextOf(outer)
  if (!ct) throw new BagUnreadable(outer.id)
  if (!taken.takeBag(ct.length)) throw new BagLeftOut(outer.id)
  const json = await decryptForRegion(regionKey, ct)
  if (!json) throw new BagUnreadable(outer.id)
  let entries: unknown
  try { entries = JSON.parse(json) } catch { entries = null }
  if (!Array.isArray(entries)) { noteReading(outer.id, { entries: 0, readable: 0, opaque: true }); throw new BagUnreadable(outer.id) }
  if (seen) seen.references = entries.filter(isReference).length
  const keyHex = bytesToHex(regionKey)
  const regionHeight = height ?? heightHint(outer) ?? 0
  const facts: BagFacts = { height: regionHeight, bag: bagSettingsOf(outer, regionHeight, claimableHeld(entries)), ...(room ? { room } : {}) }
  const heightKnown = height !== undefined || heightHint(outer) !== null
  // The signed entries this bag's signer placed inline, checked ahead in the
  // kept worker (lib/sigCheck.ts precheck): each that holds is then compared
  // by innerAuthentic below, not checked with Schnorr on the main thread, and
  // one that does not is checked and refused there as before.
  await precheck(entries.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e) && ((e as Rumor).pubkey === outer.pubkey || (e as Rumor).kind === DNA_KIND)))
  const out: (Hidden | null)[] = entries.map((entry) => (Array.isArray(entry) ? null : fromInner(entry as Rumor, outer, keyHex, facts, heightKnown, origin)))
  const refs = entries.map((e, i) => [e, i] as const).filter(([e]) => isReference(e))
  const fetched = refs.slice(0, MAX_REFERENCES_PER_BAG)
  const skipped = resolve ? refs.length - fetched.length : 0
  const tally: { refused: number; auroras?: unknown[] } = { refused: 0, auroras: [] }
  // What stands in the bag itself is there now, and need not wait for what it
  // refers to. Not from a bag that says it holds money: whether it does is
  // known once its sealed entries are open (below).
  if (resolve && fetched.length > 0 && seen?.turn?.inline && !facts.bag.money) {
    const inline = firstOfEach(out.filter((h): h is Hidden => h !== null))
    if (inline.length > 0) seen.turn.inline(inline)
  }
  // Each reference is asked for once, ASKED_AT_ONCE under way, so a batching
  // resolver (lib/references.ts) fetches a bag's sealed entries in a few
  // queries; they are then opened a few at a time. An entry that cannot be
  // fetched or opened is a missing entry, dropped like an item that fails to
  // verify; one past the cap is not fetched at all, and the reading says how many.
  if (resolve) {
    const asked = await fetchOnce(fetched.map(([ref]) => ref as Reference), outer.pubkey, resolve, taken, seen, tally)
    const once: OpenedOnce = { sealed: new Set(), texts: new Map() }
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < fetched.length) {
        const [ref, i] = fetched[next++]
        const target = asked.get(refName(ref as Reference))
        if (!target) continue
        out[i] = await fromReference(ref as Reference, outer, regionKey, keyHex, target, facts, once, origin, heightKnown, tally).catch(() => null)
      }
    }
    await Promise.all(Array.from({ length: Math.min(REFERENCE_CONCURRENCY, fetched.length) }, worker))
  }
  const items = firstOfEach(out.filter((h): h is Hidden => h !== null))
  // The money switch read again now that the sealed entries are open: one
  // holding a token or a claim link the bag never said reads it OFF
  // (bagSettingsOf). In place, since every item shares these facts.
  if (facts.bag.money) {
    const before = claimableHeld(entries)
    const opened = claimableHeld(out.filter((h): h is Hidden => h !== null).map((h) => h.inner))
    facts.bag.money = bagSettingsOf(outer, regionHeight, { cashu: Math.max(before.cashu, opened.cashu), nft: Math.max(before.nft, opened.nft) }).money
  }
  // An Aurora (DECK-0010 §8.8) is read, not shown as an item: it colours the room's sky (store/useAuroras.ts). Each
  // entry that passes the reader's checks (§8.8.7) is readable, a picked-up one too; the bag holds a live Aurora only
  // when one of them stands (not `status out`), and only that is said as an Aurora.
  const { readable: auroraRead, live } = auroraReading([...entries.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e) && (e as Rumor).kind === AURORA_KIND), ...(tally.auroras ?? [])], outer, heightKnown ? regionHeight : null, origin)
  // A gravity well (DECK-0010 §8.12) is read the same way, not shown as an item: it pulls the walker (store/useGravityWells.ts).
  const wellRead = wellReading(entries.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e) && (e as Rumor).kind === WELL_KIND), outer, heightKnown ? regionHeight : null, origin)
  // A Region Marker (DECK-0010 §8.19) the same: read, named in the bag panels (PlacedEntry), never taken.
  const marker = markerReading(entries.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e) && (e as Rumor).kind === MARKER_KIND), outer, heightKnown ? regionHeight : null, origin)
  const placed: PlacedEntry[] = marker.standing.map((m) => ({ kind: 'marker' as const, id: m.id, owner: m.owner, title: m.title, tier: m.tier, plane: m.plane }))
  noteReading(outer.id, { entries: entries.length, readable: items.length + auroraRead + wellRead + marker.readable, opaque: false, ...(live > 0 ? { auroras: live } : {}), ...(placed.length > 0 ? { placed } : {}), ...(skipped > 0 ? { skipped } : {}), ...(tally.refused > 0 ? { refused: tally.refused } : {}) })
  return items
}

/** How many of a bag's references are asked for at once: four full questions (lib/references.ts REFERENCE_BATCH, REFERENCE_CHUNKS_AT_ONCE). */
export const ASKED_AT_ONCE = 400
/** How many must have come before more are asked for, so each question is a full one. */
const ASKED_TOGETHER = 100

/**
 * The events a bag's references name, by refName, each asked for once, what
 * stands nearest you first, until there is no more room (lib/placeRoom.ts).
 * No more is asked for than should fit, and what arrives for it is held to
 * twice the room there is (lib/arrivals.ts). What is open in this place
 * already for another bag is placed whatever the room.
 */
async function fetchOnce(refs: readonly Reference[], signer: string, resolve: ResolveReference, taken: BagRoom, seen: Opening | undefined, tally: { refused: number }): Promise<Map<string, NostrEvent>> {
  const placements = new Map<string, { name: string; ref: Reference; n: number; far: bigint; keys: string[] }>()
  const here = standingAt()
  for (const ref of refs) {
    if (foreignSealed(ref, signer)) { tally.refused++; continue }
    const name = refName(ref)
    const far = farFrom(ref, here)
    const was = placements.get(name)
    if (!was) placements.set(name, { name, ref, n: 1, far, keys: [entryKey(ref)] })
    else { was.n++; was.keys.push(entryKey(ref)); if (far < was.far) was.far = far }
  }
  const near = [...placements.values()].sort((a, b) => (a.far < b.far ? -1 : a.far > b.far ? 1 : 0))
  // What you wrote yourself in a bag of yours takes no room: all of it, and first.
  const yours = near.filter((w) => taken.isYours(authorOf(w.ref)))
  const all = yours.length > 0 ? [...yours, ...near.filter((w) => !taken.isYours(authorOf(w.ref)))] : near
  // What landed for it when it was read before.
  const landed = Math.max(seen?.landed ?? 0, taken.landedBefore)
  taken.naming(all.map((w) => w.name))
  const events = new Map<string, NostrEvent>()
  if (seen) { seen.events = new Map(); seen.size = 0; seen.taken = {} }
  /** What came for one of them: taken in when it fits. `cut`: nothing came because no more was asked for. */
  const take = (w: (typeof all)[number], came: NostrEvent | null, cut = false): boolean => {
    const known = taken.known(w.name)
    // Only what its author signed is ever the newest: a copy that fails changes nothing.
    let ev = came && !genuine(came) ? known : came
    const saved = ev ? taken.saved(w.keys) : null
    if (ev && saved && saved.id !== ev.id && genuine(saved)) ev = newerOf(ev, saved)
    if (!ev && !(cut && known)) { seen?.events?.set(w.name, { ref: w.ref, ev: null, keys: w.keys, ask: true }); return true }
    // Of the version that came and the one open here, the newer; and where that has no room, the one open here.
    let use = ev && known ? newerOf(ev, known) : (ev ?? known)!
    let ask = !!ev
    if (!taken.take(w.name, sizeOf(use), use.pubkey)) {
      if (!known || use === known || !taken.take(w.name, sizeOf(known), known.pubkey)) { taken.leaveOut(w.name, w.n); return false }
      use = known
      ask = false
    }
    // Asked for again once there is room (lib/placeRoom.ts wantsAgain), not at every look.
    if (!ask) taken.leaveOut(w.name, w.n)
    taken.opened(w.name, use)
    taken.takePlaced(w.name, w.n)
    events.set(w.name, use)
    if (seen) {
      seen.events?.set(w.name, { ref: w.ref, ev: use, keys: w.keys, ask })
      seen.size = (seen.size ?? 0) + sizeOf(use)
      for (const k of w.keys) seen.taken![k] = use
    }
    return true
  }
  const later: typeof all = []
  /** Ask for the `from`th to the `to`th, and take them in in that order; what there is no room for goes to `later`. */
  const read = async (from: number, to: number, arrivals: Arrivals | null): Promise<void> => {
    const came = new Map<number, NostrEvent | null>()
    let asked = from
    let landed = from
    let chars = 0
    let sized = 0
    let full = false
    let wake = (): void => {}
    const ask = (): void => {
      const under = asked - landed
      const free = ASKED_AT_ONCE - under
      if (full || arrivals?.spent || asked === to || (under > 0 && free < ASKED_TOGETHER)) return
      // All at once to begin with, for a slow connection: `arrivals` ends it when there is no more room. Then as many as
      // should fit, going by those that came; at least one, since the next may be smaller than most.
      const fits = arrivals && sized ? Math.ceil(taken.could() / (chars / sized)) - under : free
      const until = Math.min(to, asked + Math.min(free, Math.max(under === 0 ? 1 : 0, fits)))
      for (; asked < until; asked++) {
        const i = asked
        void resolve(all[i].ref, arrivals ?? undefined).catch(() => null).then((ev) => {
          came.set(i, ev)
          landed++
          if (ev) { chars += sizeOf(ev); sized++ }
          ask()
          wake()
        })
      }
    }
    for (let i = from; i < to; i++) {
      ask()
      if (i >= asked) { later.push(...all.slice(i, to)); return }
      while (!came.has(i)) await new Promise<void>((done) => { wake = done })
      const ev = came.get(i) ?? null
      came.delete(i)
      // Cut off with the rest: not missing, only more than there is room for. A known limit of nearest first: this one may be nearer than some that had landed.
      // One that is open here already is asked for again below: this may not be its newest version.
      if (arrivals?.spent && (!ev || taken.has(all[i].name))) { later.push(all[i]); continue }
      taken.passing(i)
      if (!take(all[i], ev)) { full = true; arrivals?.end() }
    }
  }
  await read(0, yours.length, null)
  const arrivals = new Arrivals(Math.max(EDIT_CHARS, 2 * taken.could(), landed ? likeBefore(0, landed) : 0))
  await read(yours.length, all.length, arrivals)
  // No more room: only what another bag holds here already, which takes none.
  const open = later.filter((w) => taken.has(w.name))
  for (const w of later) if (!taken.has(w.name)) taken.leaveOut(w.name, w.n)
  const again = new Arrivals(likeBefore(open.reduce((n, w) => n + taken.sizeHeld(w.name), 0), landed))
  for (let i = 0; i < open.length; i += ASKED_AT_ONCE) {
    const some = open.slice(i, i + ASKED_AT_ONCE)
    const got = await Promise.all(some.map((w) => resolve(w.ref, again).catch(() => null)))
    for (const [k, w] of some.entries()) {
      taken.passing(all.length)
      take(w, got[k], again.spent)
    }
  }
  taken.landed = Math.max(landed, arrivals.landed, again.landed)
  if (seen) { seen.left = taken.left; seen.landed = taken.landed }
  return events
}

/** What was `size` in all, and may have landed as `landed` with what older versions relays hold, asked for again: as much, and an edit's worth more. */
export function likeBefore(size: number, landed = 0): number { return Math.min(2 * PLACE_CHARS, Math.max(size, landed) + EDIT_CHARS) }

/** Whether an event's signature holds; one of no shape at all does not. */
export function genuine(ev: NostrEvent): boolean { try { return verifyOnce(ev) } catch { return false } }

/** Of two versions of one object, the newer; dated alike, the one a relay keeps (NIP-01: the lower id). */
export function newerOf(a: NostrEvent, b: NostrEvent): NostrEvent { return a.created_at !== b.created_at ? (a.created_at > b.created_at ? a : b) : a.id <= b.id ? a : b }

/** Who wrote what a reference names, when it says so: an `e` reference does not. */
function authorOf(ref: Reference): string | null { return ref[0] === 'a' ? ref[1].split(':')[1] ?? null : null }

const FAR = 1n << 90n
/** How far a reference's point is from where you stand, by the sum over its axes; one in the other plane, or with no point, last. */
function farFrom(ref: Reference, here: { position: Position; plane: number } | null): bigint {
  if (!here || !ref[3]) return FAR
  try {
    const p = coordToXyz(hexToCoord(ref[3]))
    const off = (a: bigint, b: bigint): bigint => (a > b ? a - b : b - a)
    return off(p.x, here.position.x) + off(p.y, here.position.y) + off(p.z, here.position.z) + (p.plane === here.plane ? 0n : FAR)
  } catch { return FAR }
}

/** What one opening of a bag shares between its entries: the sealed entries opened, and the referenced messages. */
interface OpenedOnce { sealed: Set<string>; texts: Map<string, Promise<string | null>> }

/**
 * A bag's Aurora entries (DECK-0010 §8.8) as the sky's reader takes them: how many pass its checks (§8.8.7: the
 * bag's author's, signed, well formed, in the room, not dated ahead), and whether one of them stands (0 or 1: one
 * per owner, and a bag has one owner). Only a height-12 bag holds an Aurora (when its height is known); the room is the bag's own when its place
 * is known, else the one the entry names.
 */
function auroraReading(found: readonly unknown[], outer: NostrEvent, height: number | null, origin?: RegionOrigin): { readable: number; live: number } {
  if (found.length === 0 || (height !== null && height !== AURORA_HEIGHT)) return { readable: 0, live: 0 }
  const nowS = Math.floor(Date.now() / 1000)
  const read: Aurora[] = []
  for (const e of found) {
    const c = (e as Rumor).tags?.find?.((t) => t[0] === 'C')?.[1]
    let roomBase = origin ? roomBaseOf(origin.at) : null
    if (!roomBase && typeof c === 'string') { try { const p = coordToXyz(hexToCoord(c)); roomBase = roomBaseOf({ x: p.x, y: p.y, z: p.z }) } catch { roomBase = null } }
    if (!roomBase) continue
    const a = readAuroraEntry(e, { bagPubkey: outer.pubkey, bagCreatedAt: outer.created_at, roomBase, nowS, verify: verifyOnce })
    if (a) read.push(a)
  }
  return { readable: read.length, live: oneStanding(read) ? 1 : 0 }
}

/**
 * A bag's Region Marker entries (DECK-0010 §8.19.7): how many pass the reader's checks, standing or picked up, and the
 * owner's one standing Marker among them (a bag has one owner). Only a height-12 bag holds one, when its height is known.
 */
function markerReading(found: readonly unknown[], outer: NostrEvent, height: number | null, origin?: RegionOrigin): { readable: number; standing: Marker[] } {
  // A bag of a sealed tier's room holds that tier's Marker; a Grid's holds its Marker and the owner's signs of the public
  // tiers (DECK-0010 §8.19.4, §8.19.12.4). A bag of another height holds none.
  if (found.length === 0 || (height !== null && !(SEALED_TIERS as readonly number[]).includes(height))) return { readable: 0, standing: [] }
  const nowS = Math.floor(Date.now() / 1000)
  const read: Marker[] = []
  for (const e of found) {
    // The room's height: the bag's when known, else the one its tier tag says (a sign's room is the Grid).
    const t = entryTier(e)
    const roomHeight = height ?? (isPublicTier(t) ? SIGN_ROOM_HEIGHT : t)
    if (!(SEALED_TIERS as readonly number[]).includes(roomHeight)) continue
    const c = (e as Rumor).tags?.find?.((tg) => tg[0] === 'C')?.[1]
    let roomBase = origin ? roomBaseAt(origin.at, roomHeight) : null
    if (!roomBase && typeof c === 'string') { try { const p = coordToXyz(hexToCoord(c)); roomBase = roomBaseAt({ x: p.x, y: p.y, z: p.z }, roomHeight) } catch { roomBase = null } }
    const m = roomBase ? readMarkerEntry(e, { bagPubkey: outer.pubkey, bagCreatedAt: outer.created_at, roomBase, roomHeight, nowS, verify: verifyOnce }) : null
    if (m) read.push(m)
  }
  // One standing per tier, smallest first.
  const standing = MARKER_TIERS.map((tier) => oneStandingMarker(read, tier)).filter((m): m is Marker => m !== null)
  return { readable: read.length, standing }
}

/** How many of a bag's gravity well entries pass the reader's checks (DECK-0010 §8.12.8), standing or picked up. */
function wellReading(found: readonly unknown[], outer: NostrEvent, height: number | null, origin?: RegionOrigin): number {
  if (found.length === 0 || (height !== null && height !== WELL_HEIGHT)) return 0
  const nowS = Math.floor(Date.now() / 1000)
  let n = 0
  for (const e of found) {
    const c = (e as Rumor).tags?.find?.((t) => t[0] === 'C')?.[1]
    let roomBase = origin ? roomBaseOf(origin.at) : null
    if (!roomBase && typeof c === 'string') { try { const p = coordToXyz(hexToCoord(c)); roomBase = roomBaseOf({ x: p.x, y: p.y, z: p.z }) } catch { roomBase = null } }
    if (roomBase && readWellEntry(e, { bagPubkey: outer.pubkey, bagCreatedAt: outer.created_at, roomBase, nowS, verify: verifyOnce })) n++
  }
  return n
}

/**
 * One item per identity, the first in the bag's list (spec §7.6 Reading,
 * rule 6): two entries that yield the same item id, or the same lineage id,
 * are one item, wherever each was stored (inline, or in a sealed entry). A
 * reference to an object (a LIVE LINK, a hidden object) is left as it always
 * was: one object placed at two points is two entries (entryKey).
 */
function firstOfEach(items: Hidden[]): Hidden[] {
  const seen = new Set<string>()
  return items.filter((h) => {
    if (h.ref) return true
    const lineage = itemLineage(h.inner)
    const keys = [h.eventId, ...(lineage && lineage !== h.eventId ? [lineage] : [])]
    if (keys.some((k) => seen.has(k))) return false
    for (const k of keys) seen.add(k)
    return true
  })
}

/** A reference to a sealed entry by a key other than the bag's: dropped without fetching (spec §7.6 Reading, rule 1). */
function foreignSealed(ref: Reference, signer: string): boolean {
  const parts = sealedRefParts(ref)
  return parts !== null && parts.pubkey !== signer
}

/**
 * The objects references have opened to, so a scan that finds the same signed
 * event does not decrypt and parse it again.
 *
 * A bag holding references is opened again at every scan, rightly: a reference
 * may name a newer version now (lib/foundCache.ts). But what comes back is nearly
 * always the same event, and a city is mostly references. Parsed again, each one
 * was a new model with new arrays, so ShardMesh, which keys its geometry on those
 * arrays, cut and uploaded it again too. An edit is a new event, so a new key.
 *
 * Bounded by the events' own size, sealed text included, least recently found
 * first out, at the same bound as opened bags (foundCache OPENED_KEPT_CHARS).
 * About 6 bytes of heap to a sealed character, so about 48 MB at most. Holds
 * plaintext, so it goes with the identity (forgetParsedObjects).
 */
export const PARSED_KEPT_CHARS = 8 * 1024 * 1024
let parsedBudget = PARSED_KEPT_CHARS
const parsedObjects = new Map<string, { shard: ShardModel; size: number }>()
let parsedChars = 0
/** The same objects past that bound, for as long as anything still holds them: one signed event is one model, however many entries place it. */
const liveObjects = new Map<string, WeakRef<ShardModel>>()
let livePruneAt = 1024
/** Objects being opened now, so entries that place the same one wait for it. */
const openingObjects = new Map<string, Promise<ShardModel | null>>()

function parsedObject(key: string): ShardModel | undefined {
  const hit = parsedObjects.get(key)
  if (!hit) return liveObjects.get(key)?.deref()
  // The most recently found goes last, so it is the last to go.
  parsedObjects.delete(key)
  parsedObjects.set(key, hit)
  return hit.shard
}

function keepParsed(key: string, shard: ShardModel, size: number): void {
  liveObjects.set(key, new WeakRef(shard))
  if (liveObjects.size > livePruneAt) {
    for (const [k, v] of liveObjects) if (!v.deref()) liveObjects.delete(k)
    livePruneAt = Math.max(1024, liveObjects.size * 2)
  }
  if (size > parsedBudget) return
  const was = parsedObjects.get(key)
  if (was) { parsedObjects.delete(key); parsedChars -= was.size }
  parsedObjects.set(key, { shard, size })
  parsedChars += size
  for (const [k, v] of parsedObjects) {
    if (parsedChars <= parsedBudget) break
    parsedObjects.delete(k)
    parsedChars -= v.size
  }
}

/** Forget every object parsed, and say how many there were: on a change of identity, and in tests, where `budget` sets the bound. */
export function forgetParsedObjects(budget: number = PARSED_KEPT_CHARS): number {
  const n = parsedObjects.size
  parsedObjects.clear()
  liveObjects.clear()
  openingObjects.clear()
  parsedChars = 0
  parsedBudget = budget
  return n
}

/**
 * One reference entry of a bag -> a Hidden, or null.
 *
 * The referenced event must verify, must be the one the reference names, and
 * must open with this bag's region key. It may be by another author: placing
 * someone else's object is a placement, attributed to the bag's author, while
 * the content stays that event's own (spec §7.6).
 */
async function fromReference(ref: Reference, outer: NostrEvent, regionKey: Uint8Array, keyHex: string, target: NostrEvent, facts: BagFacts, once: OpenedOnce, origin?: RegionOrigin, heightKnown = true, tally?: { refused: number; auroras?: unknown[] }): Promise<Hidden | null> {
  if (!verifyOnce(target)) return null
  if (ref[0] === 'e' && target.id !== ref[1]) return null
  if (ref[0] === 'a') {
    const [kind, pubkey, ...rest] = ref[1].split(':')
    if (String(target.kind) !== kind || target.pubkey !== pubkey || tag(target, 'd') !== rest.join(':')) return null
  }
  if (target.kind === SEALED_KIND) {
    // The same item each time, kept once (firstOfEach): opened for the first entry that names it.
    if (once.sealed.has(target.id)) return null
    once.sealed.add(target.id)
    return fromSealed(ref, target, outer, regionKey, keyHex, facts, origin, heightKnown, tally)
  }
  // The point is optional (spec §7.6): without one the entry is located no
  // more precisely than the region, and is drawn at the region's base.
  const coordHex = ref[3]
  if (!coordHex && !origin) return null
  // Sealed to this place (DECK-0003 §3.4), or another author's public object
  // placed by reference (§3.1, §3.2: a LIVE LINK from the Shard Feed), whose
  // payload is its content as published.
  const enc = target.tags.find((t) => t[0] === 'encrypted')
  if (enc ? enc[1] !== ALGO || !enc[2] : target.kind !== OBJECT_KIND) return null

  const { x, y, z, plane } = coordHex ? coordToXyz(hexToCoord(coordHex)) : { ...origin!.at, plane: origin!.plane }
  const base = {
    // A public object (a LIVE LINK, yours or another author's) is keyed by
    // the bag and the entry, which its author's edits do not change; a
    // sealed object of this place keeps its id, as shipped.
    eventId: enc ? target.id : linkKey(tag(outer, 'd') ?? '', ref),
    inner: target,
    keyHex,
    ref,
    bagId: outer.id,
    lookupId: tag(outer, 'd') ?? '',
    author: outer.pubkey,
    at: { x, y, z },
    plane,
    ...facts,
    createdAt: target.created_at,
  }
  if (target.kind === OBJECT_KIND) {
    // The same signed event under the same key opens to the same object; a public one needs no key.
    const parsedKey = `${target.id}:${target.sig}:${enc ? keyHex : ''}`
    const kept = parsedObject(parsedKey)
    if (kept) {
      // No new table this time, so a part still missing needs telling to ask again.
      if (kept.objects) signalRescan()
      return { ...base, type: 'shard', shard: kept }
    }
    let run = openingObjects.get(parsedKey)
    if (!run) {
      run = openObject(target, enc?.[2], regionKey, parsedKey).finally(() => { if (openingObjects.get(parsedKey) === run) openingObjects.delete(parsedKey) })
      openingObjects.set(parsedKey, run)
    }
    const shard = await run
    return shard && { ...base, type: 'shard', shard }
  }
  if (target.kind === MESSAGE_KIND) {
    let text = once.texts.get(target.id)
    if (!text) { text = decryptForRegion(regionKey, enc![2]); once.texts.set(target.id, text) }
    const plain = await text
    if (!plain) return null
    return { ...base, type: 'message', text: plain.slice(0, MAX_MESSAGE_LENGTH) }
  }
  return null
}

/** The object a kind 33331 event holds, sealed to this place or public, or null; kept for the next entry that places it. */
async function openObject(target: NostrEvent, sealed: string | undefined, regionKey: Uint8Array, parsedKey: string): Promise<ShardModel | null> {
  const plain = sealed ? await decryptForRegion(regionKey, sealed) : target.content
  if (plain === null) return null
  let raw: unknown
  try { raw = JSON.parse(plain) } catch { return null }
  const shard = fromPayload(raw, target.id)
  if (!shard) return null
  const own = keepOwnTable(shard, target.pubkey)
  // Sealed, its size is in the tag: the content is only a short public preview.
  keepParsed(parsedKey, own, (sealed?.length ?? 0) + target.content.length)
  return own
}

/**
 * A sealed entry (kind 33335) -> the item it holds, read exactly as if it
 * stood inline in the bag that names it (spec §7.6 Sealed entries, Reading):
 * signed by the bag's signer, and saying nothing of where it is, or dropped;
 * emptied, or not opening with this bag's key (the region key, or the room key
 * of a room bag), a missing entry; a payload that is not one event, is itself
 * a sealed entry, or is a door, refused. Then the item goes through fromInner
 * as an inline item does: its signature, or a rumor of the bag's signer that
 * the bag vouches for, its own `C` for its place, its own id for its identity.
 * The reference's coordinate is only for a reader that could not fetch it.
 */
async function fromSealed(ref: Reference, target: NostrEvent, outer: NostrEvent, regionKey: Uint8Array, keyHex: string, facts: BagFacts, origin: RegionOrigin | undefined, heightKnown: boolean, tally?: { refused: number; auroras?: unknown[] }): Promise<Hidden | null> {
  const why = sealedEventRefusal(target, outer.pubkey)
  if (why === 'signer') { if (tally) tally.refused++; return null }
  if (why) return null
  const plain = await openSealed(target, regionKey)
  if (plain === null) return null
  const payload = sealedPayload(plain)
  if (!payload.item) { if (tally) tally.refused++; return null }
  const item = payload.item as Rumor
  const read = fromInner(item, outer, keyHex, facts, heightKnown, origin)
  // A sealed Aurora: read for the sky, not an item here (unbag counts it readable).
  if (!read && item.kind === AURORA_KIND && tally) (tally.auroras ??= []).push(item)
  if (!read) return null
  rememberSealed(sealedAddress(target.pubkey, tag(target, 'd') ?? ''), payload.item, target)
  return { ...read, sealedRef: ref, sealedEvent: target }
}

/**
 * The items of a bag's own sealed entries, learned for a rewrite of it: each
 * `a` reference to a sealed entry of `signer`'s, fetched (batched), checked
 * and opened with the bag's key as a reader does (fromSealed), its item kept
 * by address (lib/sealed.ts rememberSealed) for counting it (§7.7) and for
 * matching a row of yours against it. Answers the item by the reference's
 * entryKey. A reference that does not resolve or open is left unknown, and
 * the rewrite carries it forward as it is.
 */
export async function learnSealed(entries: readonly BagEntry[], signer: string, key: Uint8Array, resolve: ResolveReference): Promise<Map<string, { item: Rumor; event: NostrEvent }>> {
  const own = entries.filter((e): e is Reference => isReference(e) && sealedRefParts(e)?.pubkey === signer).slice(0, MAX_REFERENCES_PER_BAG)
  const asked = own.map((ref) => resolve(ref).catch(() => null))
  const out = new Map<string, { item: Rumor; event: NostrEvent }>()
  await Promise.all(own.map(async (ref, i) => {
    const ev = await asked[i]
    if (!ev || ev.kind !== SEALED_KIND || ev.pubkey !== signer || tag(ev, 'd') !== sealedRefParts(ref)?.d || !verifyOnce(ev) || sealedEventRefusal(ev, signer)) return
    const plain = await openSealed(ev, key)
    const payload = plain === null ? null : sealedPayload(plain)
    if (!payload?.item || !innerAuthentic(payload.item, signer)) return
    rememberSealed(ref[1], payload.item, ev)
    out.set(entryKey(ref), { item: payload.item as Rumor, event: ev })
  }))
  return out
}

/**
 * The chat lines in an ephemeral envelope: every inner that is a CHAT_KIND,
 * is said by the key that signed the envelope, and whose id is its own hash.
 * A line is a rumor (chatRumor) and carries no signature; a line from an
 * older client that does carry one must verify (accepted both ways while
 * clients catch up). A `sig` that is the empty string is no signature
 * (DECK-0005 §3.2 rule 5, spec §7.6 Rumors), so that line is read as a
 * rumor. Anything else in the bag is not chat and is left where it is.
 */
export async function chatInners(outer: NostrEvent, regionKey: Uint8Array): Promise<ChatRumor[]> {
  if (outer.kind !== CHAT_BAG_KIND) return []
  const ct = ciphertextOf(outer)
  if (!ct) return []
  const json = await decryptForRegion(regionKey, ct)
  if (!json) return []
  let arr: unknown
  try { arr = JSON.parse(json) } catch { return [] }
  if (!Array.isArray(arr)) return []
  return arr.filter((e): e is ChatRumor => isChatLine(e, outer.pubkey))
}

/** One sealed chat line, checked as chatInners describes. */
function isChatLine(e: unknown, speaker: string): boolean {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return false
  const ev = e as ChatRumor
  if (ev.kind !== CHAT_KIND || ev.pubkey !== speaker) return false
  if (typeof ev.content !== 'string' || ev.content.length === 0) return false
  if (typeof ev.created_at !== 'number' || !Array.isArray(ev.tags) || typeof ev.id !== 'string') return false
  try {
    if (getEventHash({ kind: ev.kind, created_at: ev.created_at, tags: ev.tags, content: ev.content, pubkey: ev.pubkey }) !== ev.id) return false
  } catch { return false }
  // No `sig`, or an empty one, is unsigned (DECK-0005 §3.2 rule 5), as innerAuthentic has it.
  if (ev.sig === undefined || ev.sig === '') return true
  try { return verifyOnce(ev as NostrEvent) } catch { return false }
}

/**
 * Every entry currently in one of your own envelopes, for rewriting it,
 * carried forward as it is: inline items (whether or not this client could
 * render them, signed or not, since another client writing with the same key
 * may leave items this one does not know) and every well-formed reference.
 * A rewrite that kept only what this client understands would silently drop
 * the rest, which is exactly what happened to references before.
 */
export async function bagEntries(outer: NostrEvent, regionKey: Uint8Array): Promise<BagEntry[]> {
  const ct = ciphertextOf(outer)
  if (!ct) return []
  const json = await decryptForRegion(regionKey, ct)
  if (!json) return []
  try {
    const arr = JSON.parse(json)
    if (!Array.isArray(arr)) return []
    return arr.filter(isEntryShaped)
  } catch { return [] }
}

/** The inner events currently in an envelope's bag that are authentic for its signer (innerAuthentic), whether or not this client can read them. */
export async function bagInners(outer: NostrEvent, regionKey: Uint8Array): Promise<Rumor[]> {
  const ct = ciphertextOf(outer)
  if (!ct) return []
  const json = await decryptForRegion(regionKey, ct)
  if (!json) return []
  try {
    const arr = JSON.parse(json)
    return Array.isArray(arr) ? (arr as Rumor[]).filter((e) => innerAuthentic(e, outer.pubkey)) : []
  } catch { return [] }
}
