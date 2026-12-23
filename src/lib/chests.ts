/**
 * chests.ts: sealing a chest and opening one (Keys and Chests B1 §2.2).
 *
 * A chest is a bag item whose content is a list of entries, in exactly the
 * shape of a bag's plaintext (spec §7.6), sealed with NIP-44 v2 to a public
 * key instead of to a place. The key it is sealed to is either an item's
 * public key (a key item found somewhere else, lib/hidden.ts KeyItem) or a
 * person's pubkey, which is how a chest becomes a gift.
 *
 * The seal is the gift-wrap pattern: the sealer makes a fresh keypair, uses
 * it once as the NIP-44 sender, writes its public half into the chest's
 * `lock` tag beside the lock, and discards the secret. The conversation key
 * is getConversationKey(sender secret, lock public key) when sealing and
 * getConversationKey(item secret, sender public key) when opening, which is
 * the same key by the symmetry of ECDH. So a sealer can lock a chest to a key
 * whose secret they do not hold, and nobody, the sealer included, can open it
 * without the lock's secret. A person opens it with their own identity's
 * NIP-44 decrypt, given the sender's public key.
 *
 * No cryptography is written here: nostr-tools does the ECDH, the HKDF, the
 * ChaCha20 and the HMAC, and generates the keys. Past 65,535 bytes of
 * plaintext it writes and reads NIP-44's extended length prefix (two zero
 * bytes, then the length in four), so a chest up to the cap below seals and
 * opens with the same two calls. This file only decides what goes in, checks
 * the cap (CHEST_MAX_PLAINTEXT), and reads what comes out as entries. It is pure: the signer that proves a
 * person's identity is passed in as a function, and the HUD holds the keys.
 */

import { v2 as nip44 } from 'nostr-tools/nip44'
import { generateSecretKey, getEventHash, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { bytesToHex, hexToBytes, type EventTemplate, type NostrEvent } from './events'
import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import { fromPayload } from 'sno-core/shards'
import { doorRefusal, inRoom } from './doors'
import { CHEST_KIND, entryKey, innerAuthentic, isReference, readItem, sealedAsRumor, type BagEntry, type ChestItem, type Hidden, type ItemBody, type KeyItem } from './hidden'
import { rhythmIn, rhythmText } from './melody/rhythm'
import { reachGibsons, type FitPoint } from './deployFit'
import type { Position } from './space'
import type { CarriedKey } from './keyringLocks'
import { DNA_KIND } from './seeds/seedItem'

/** A new key item: a fresh keypair under a name (B1 §3.1). The secret is shown to nobody; the public key is what chests are sealed to. */
export function forgeKey(name: string, about = ''): KeyItem {
  const sk = generateSecretKey()
  return { name, about, itemPubkey: getPublicKey(sk), secretHex: bytesToHex(sk) }
}

/**
 * How many bytes a chest's contents will be once signed, before they are:
 * each template as the event it becomes, with the id, pubkey and signature
 * at their fixed lengths, so the composer's meter reads what the seal will
 * see, give or take nothing. A message and hidden audio go in as rumors,
 * with no signature (lib/hidden.ts RUMOR_KINDS).
 */
export function templateBytes(templates: EventTemplate[], pubkey: string): number {
  const events = templates.map((t) => ({ id: '0'.repeat(64), pubkey, created_at: t.created_at, kind: t.kind, tags: t.tags, content: t.content, ...(sealedAsRumor(t.kind) ? {} : { sig: '0'.repeat(128) }) }))
  return new TextEncoder().encode(JSON.stringify(events)).length
}

/**
 * The most a chest's list of entries may be, in UTF-8 bytes (DECK-0004 §3.2
 * step 2 and Size, cyberspace #117). Not NIP-44's limit: past 65,535 bytes
 * NIP-44 v2 uses its extended length prefix, which nostr-tools writes and
 * reads. The cap is the event that carries the chest. 131,072 bytes pad to
 * 131,072, seal to 174,860 characters of content, and a chest of that, alone
 * in a sealed entry, signs to about 234,900 bytes, under BAG_SAFE_BYTES
 * (lib/bagSize.ts). One byte more pads to 163,840, and its sealed entry would
 * be about 293,000 bytes.
 */
export const CHEST_MAX_PLAINTEXT = 131_072

/** NIP-44's payload for 65,535 bytes of plaintext, the most its two-byte length prefix carries, in base64 characters. */
const TWO_BYTE_PAYLOAD_CHARS = 87_472

/**
 * Whether a chest with this sealed payload carries its looks sealed, each as
 * its own hidden object (lib/sealedLooks.ts sealAll): past 65,535 bytes of
 * contents. A chest at the cap leaves about 3,900 bytes of its event for
 * tags, less than a look in its tag may be, and DECK-0004 §3.2 (Size) asks a
 * writer to seal the look of a chest near the cap whatever its size.
 */
export function sealsLooksFor(payload: string): boolean {
  return usesExtendedLength(payload)
}

/** Whether a chest's sealed payload carries NIP-44's extended length prefix: its contents passed 65,535 bytes. */
export function usesExtendedLength(payload: string): boolean {
  return payload.length > TWO_BYTE_PAYLOAD_CHARS
}

/**
 * What OPEN says when a person's own signer fails on a chest past 65,535
 * bytes. A signer with an older NIP-44 cannot read the extended length
 * prefix, and its error names a payload length; the chest is unreadable
 * through that signer, not broken (DECK-0004 §3.2, Older readers).
 */
export const BIG_CHEST_SIGNER_WORDS = 'Your signer could not open this chest. It is a big one, over 64 KB, and some signers cannot read that much.'

/** How many UTF-8 bytes a chest's list of entries is as NIP-44 will see it. */
export function plaintextBytes(entries: BagEntry[]): number {
  return new TextEncoder().encode(JSON.stringify(entries)).length
}

/** Why a list of this many bytes cannot be sealed, in words, or null when it fits. */
export function sizeRefusal(bytes: number): string | null {
  if (bytes <= CHEST_MAX_PLAINTEXT) return null
  return `Too large to seal: ${bytes.toLocaleString('en-US')} of ${CHEST_MAX_PLAINTEXT.toLocaleString('en-US')} bytes. Take something out.`
}

/** A sealed list: the payload for the chest's content, and the one-time sender's public key for its lock tag. */
export interface Sealed {
  payload: string
  senderPubkey: string
}

/**
 * Seal a list of entries to a public key with a one-time sender key. Throws
 * with sizeRefusal's words when the list is too large, before any key is
 * made, so the composer and the deploy refuse the same way. To a melody lock,
 * the time between its notes goes in with them (lib/melody/rhythm.ts).
 */
export function sealEntries(entries: BagEntry[], lockPubkey: string, rhythm?: readonly unknown[]): Sealed {
  const plaintext = rhythm ? rhythmText(entries, rhythm) : JSON.stringify(entries)
  const refusal = sizeRefusal(new TextEncoder().encode(plaintext).length)
  if (refusal) throw new Error(refusal)
  const senderSecret = generateSecretKey()
  const senderPubkey = getPublicKey(senderSecret)
  const payload = nip44.encrypt(plaintext, nip44.utils.getConversationKey(senderSecret, lockPubkey))
  // Used once; nothing ever needs it again, and nothing could do anything with it.
  senderSecret.fill(0)
  return { payload, senderPubkey }
}

/**
 * The entries a decrypted chest holds: the plaintext read in the shape of
 * §7.6's list of entries. Anything that is not a list is a chest this client
 * cannot read, and it says so rather than showing an empty chest; within the
 * list, an element that is neither an item nor a reference is skipped.
 */
export function parseChestPlaintext(plaintext: string): BagEntry[] {
  let parsed: unknown
  try { parsed = JSON.parse(plaintext) } catch { throw new Error('This chest holds something this client cannot read.') }
  if (!Array.isArray(parsed)) throw new Error('This chest holds something this client cannot read.')
  return parsed.filter((e): e is BagEntry => isReference(e) || (!!e && typeof e === 'object' && !Array.isArray(e) && typeof (e as NostrEvent).kind === 'number'))
}

/**
 * What a chest holds, split by whether it could stand in a room of `height`
 * holding `at` (CONVERT TO DOOR: it must never lose anything). `list` is the
 * plaintext's elements exactly as they are, unfiltered, so nothing is missed
 * by not being counted. A thing can move when a reader would keep it in the
 * room bag: this client reads it, its `C` lies in the room and its plane
 * (§3.7.2), it is authentic under the door's signer (spec §7.6, the bag's
 * rule, which is stricter than a chest's), and if it is a door, it is lower
 * than the room (§3.7.1).
 */
export function movableIntoRoom(list: readonly unknown[], signer: string, at: Position, plane: Plane, height: number): { movable: ChestEntry[]; blocked: number } {
  const movable = readContents(list as BagEntry[], signer).filter((e) => {
    const p = placeOf(e.event)
    if (!p || p.plane !== plane || !inRoom(at, height, p.at)) return false
    const { sig, ...unsigned } = e.event
    if (!innerAuthentic(sig ? e.event : unsigned, signer)) return false
    return e.event.kind !== CHEST_KIND || doorRefusal(e.event.tags, height, height) === null
  })
  return { movable, blocked: list.length - movable.length }
}

/** Open a chest with an item's secret, its plaintext as it is: the holder's half of the conversation key. Throws on the wrong key. */
export function plaintextWithSecret(chest: Pick<ChestItem, 'senderPubkey' | 'payload'>, secretHex: string): string {
  return nip44.decrypt(chest.payload, nip44.utils.getConversationKey(hexToBytes(secretHex), chest.senderPubkey))
}

/** Open a chest with an item's secret: the holder's half of the conversation key. Throws on the wrong key. */
export function openWithSecret(chest: Pick<ChestItem, 'senderPubkey' | 'payload'>, secretHex: string): BagEntry[] {
  return parseChestPlaintext(plaintextWithSecret(chest, secretHex))
}

/** The time between a melody's notes, from inside what its lock holds; null when it holds none, or this secret does not open it. */
export function rhythmWithSecret(chest: Pick<ChestItem, 'senderPubkey' | 'payload' | 'melody'>, secretHex: string): number[] | null {
  if (!chest.melody) return null
  try { return rhythmIn(JSON.parse(plaintextWithSecret(chest, secretHex)), chest.melody.count) } catch { return null }
}

/** What a person's identity offers: NIP-44 decrypt of a payload from a sender, as NIP-07 and NIP-46 both phrase it. */
export type Nip44Decrypt = (senderPubkey: string, payload: string) => Promise<string>

/** Open a chest sealed to a person with that person's signer. */
export async function openWithSigner(chest: Pick<ChestItem, 'senderPubkey' | 'payload'>, decrypt: Nip44Decrypt): Promise<BagEntry[]> {
  return parseChestPlaintext(await decrypt(chest.senderPubkey, chest.payload))
}

/** One thing inside an opened chest, readable. */
export interface ChestEntry {
  /** The content's event id, which is what the inventory files it under. */
  id: string
  /** The event as it sits in the chest; its pubkey is a claim unless `verified`. */
  event: NostrEvent
  /**
   * Its author is a fact, not a claim: it carried a signature that checked
   * out, or it is a rumor vouched for by the chest (readContents). Otherwise
   * spec §7.6 allows it, and its author is a claim.
   */
  verified: boolean
  body: ItemBody
}

const HEX_64 = /^[0-9a-f]{64}$/

/** Whether an entry has the fields an event is read by, each of its type; a chest's plaintext may hold anything. */
function wellFormed(ev: Partial<NostrEvent>): ev is NostrEvent {
  return typeof ev.kind === 'number' && typeof ev.content === 'string' && typeof ev.created_at === 'number'
    && typeof ev.pubkey === 'string' && HEX_64.test(ev.pubkey)
    && Array.isArray(ev.tags) && ev.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === 'string'))
}

/**
 * One entry of an opened chest, readable, or null: not well formed, signed
 * but failing to verify, or a kind this client does not read. Anything that
 * throws on the way (a signature that is not even hex) is null too, so one
 * malformed entry never blocks the chest. `sealer` as readContents says.
 */
function readEntry(e: BagEntry, sealer: string | undefined): ChestEntry | null {
  try {
    if (isReference(e) || !wellFormed(e as Partial<NostrEvent>)) return null
    const ev = e as NostrEvent
    // Unsigned is no `sig`, or an empty one (spec 7.6 Rumors), as the bag
    // reader has it (hidden.ts innerAuthentic).
    const signed = ev.sig !== undefined && ev.sig !== ''
    // The fields alone, as a plain copy: nostr-tools remembers a verification
    // on the object itself, and a copy made in memory would inherit it.
    const plain = { pubkey: ev.pubkey, created_at: ev.created_at, kind: ev.kind, tags: ev.tags, content: ev.content }
    if (signed && !verifyEvent({ ...plain, id: ev.id, sig: ev.sig })) return null
    // A DNA must be signed (DECK-0008 §8.1: its id and signature are its identity).
    if (!signed && ev.kind === DNA_KIND) return null
    // An unsigned entry's id is its hash, whatever it claims: a claimed id
    // could otherwise stand in for a real item's in the inventory.
    const hash = signed ? ev.id : getEventHash(plain)
    // A message or hidden audio sealed as a rumor, whose own id is that hash
    // and whose author sealed the chest: the chest's signature covers it, as
    // a bag's covers its messages. Only those kinds are ever written as
    // rumors (RUMOR_KINDS); any other unsigned kind stays a claim, as it
    // would be dropped from a bag.
    const vouched = !signed && sealedAsRumor(ev.kind) && sealer !== undefined && ev.pubkey === sealer && ev.id === hash
    // Whose carried pieces count: the signer of a signed entry, else the
    // chest's sealer, never the pubkey an unsigned entry claims (DECK-0003 §1.10).
    const body = readItem({ ...plain, id: hash }, signed ? ev.pubkey : sealer ?? null)
    return body ? { id: hash, event: { ...plain, id: hash, sig: signed ? ev.sig : '' }, verified: signed || vouched, body } : null
  } catch {
    return null
  }
}

/**
 * The readable contents of an opened chest. A signed item that fails to
 * verify is dropped, and only that item; a reference is skipped, because B1
 * produces none and following one is a relay query a chest should not make
 * on its own; a kind this client does not read, or an entry that is not an
 * event at all, is skipped as §7.6 says.
 *
 * An unsigned item is kept. Its author is a fact when it is a message
 * written as a rumor by the chest's own signer: `sealer` is the chest's pubkey, given only when the
 * chest itself was verified (signed, inside a bag whose signer it is, or
 * vouched for in its turn), and the rumor's `pubkey` is that key and its
 * `id` its hash. A message is sealed into a chest this way (arkinox,
 * 2026-10-20), so it keeps its author without carrying a signature a finder
 * could republish. Any other unsigned item's author is a claim (spec §7.6).
 */
export function readContents(entries: BagEntry[], sealer?: string): ChestEntry[] {
  const out: ChestEntry[] = []
  for (const e of entries) {
    const entry = readEntry(e, sealer)
    if (entry) out.push(entry)
  }
  return out
}

/**
 * Who vouches for the rumors inside a chest that has been found: the
 * chest's own author, when it is a fact (readContents `sealer`). A chest
 * read out of a bag was checked against the bag's signer (lib/hidden.ts
 * innerAuthentic); one revealed from inside another chest is a fact only
 * when that chest's reading said so (`claim` is absent).
 */
export function sealerOf(chest: Pick<Hidden, 'inner' | 'claim'>): string | undefined {
  return chest.inner && !chest.claim ? chest.inner.pubkey : undefined
}

/**
 * The sealer a chest's card opens it with (ItemRows ChestBlock): the one it
 * was given (the chest event's own pubkey, when that is a fact), else the
 * chest as this device found it (sealerOf), else as this device hid it (its
 * own deployment's inner event). Never the bag's author, which a chest
 * inside a chest need not share. Undefined: rumors inside read as claims.
 */
export function chestSealer(given: string | undefined, found: Pick<Hidden, 'inner' | 'claim'> | undefined, own: { pubkey: string } | undefined): string | undefined {
  if (given !== undefined) return given
  if (found) return sealerOf(found)
  return own?.pubkey
}

/**
 * Whether a pasted lock is a public key a chest can be sealed to: 64 hex
 * characters that name a point on the curve. NIP-44's own conversation key
 * says so by refusing anything else, asked with a throwaway secret.
 */
export function isLockPubkey(hex: string): boolean {
  if (!HEX_64.test(hex)) return false
  try {
    nip44.utils.getConversationKey(generateSecretKey(), hex)
    return true
  } catch {
    return false
  }
}

/** A key as the opener needs it: which inventory row it is, and its two halves. */
export interface OpeningKey {
  id: string
  itemPubkey: string
  secretHex: string
  /** A lock from your keyring (DECK-0004 §3.8): the region or room key it comes from, never an ITEMS row. */
  carried?: CarriedKey
}

/** Your keyring's key for a lock, if you carry one (store/useKeyring lookupLock): one map lookup, no relay. */
export type KeyringLookup = (lockPubkey: string) => OpeningKey | undefined

/** What opens a chest for this reader: a held key, the reader's own identity, or nothing. */
export type Opener = { by: 'key'; key: OpeningKey } | { by: 'self' } | null

/**
 * Which of the reader's keys opens this chest, or that the lock is the
 * reader's own pubkey, or null. A held key wins over the identity, because
 * opening with a key needs no signer. Then a key you carry whose lock it is
 * (`keyring`: a region or room key, DECK-0004 §3.8), opened the same way as
 * with an item.
 */
export function openerFor(chest: Pick<ChestItem, 'lockPubkey'>, keys: OpeningKey[], me: string, keyring?: KeyringLookup): Opener {
  const key = keys.find((k) => k.itemPubkey === chest.lockPubkey) ?? keyring?.(chest.lockPubkey)
  if (key) return { by: 'key', key }
  return chest.lockPubkey === me ? { by: 'self' } : null
}

/**
 * Everything sealed inside the chests among a bag's entries that these keys
 * open, by entry key (lib/hidden.ts entryKey), chests inside chests included
 * and a key found inside one used for the rest. A chest no key here opens
 * adds nothing.
 *
 * What it is for: a bag must never carry, as a plain entry beside a chest,
 * something that is sealed inside that chest (arkinox, 2026-10-20: "I saw my
 * shards encrypted in my chest appear visibly ... chest contents should not
 * be shown on TV"). A plain entry is sealed to the region alone, so anyone
 * with the region key reads it, TV's viewers among them. The hider's client
 * once put a chest's contents there itself (useShards claimOwn), so every
 * rewrite of a bag leaves out what this returns (useShards publishBag), which
 * also mends a bag that was written that way. An unsigned entry is counted
 * under its claimed id and its hash both, since either may be what a record
 * or a bag files it under. A reference inside a chest is not counted.
 */
export function sealedInside(entries: BagEntry[], keys: OpeningKey[]): Set<string> {
  const out = new Set<string>()
  const held = [...keys]
  const doors: ChestItem[] = []
  const read = (e: BagEntry): void => {
    if (isReference(e) || !e || typeof e !== 'object' || Array.isArray(e)) return
    try {
      const body = readItem(e as NostrEvent, null)
      if (body?.type === 'chest' && body.chest) doors.push(body.chest)
    } catch { /* not an item this client reads: no chest to look in */ }
  }
  for (const e of entries) read(e)
  const opened = new Set<ChestItem>()
  // Until a pass opens nothing new: a key inside a later chest may open an earlier one.
  for (let progress = true; progress;) {
    progress = false
    for (const door of doors) {
      if (opened.has(door)) continue
      const key = held.find((k) => k.itemPubkey === door.lockPubkey)
      if (!key) continue
      opened.add(door)
      progress = true
      let raw: BagEntry[]
      try { raw = openWithSecret(door, key.secretHex) } catch { continue }
      // Events only: a reference inside a chest is never followed (readContents),
      // and the same reference beside the chest names an object, not this chest's copy.
      for (const e of raw) {
        if (isReference(e)) continue
        const k = entryKey(e)
        if (typeof k === 'string') out.add(k)
        read(e)
      }
      for (const c of readContents(raw)) {
        out.add(c.id)
        if (c.body.type === 'key' && c.body.key) held.push({ id: c.id, itemPubkey: c.body.key.itemPubkey, secretHex: c.body.key.secretHex })
      }
    }
  }
  return out
}

/**
 * What a reader who cannot open a chest is told. The label is the hider's
 * own (`requires`), so it may say more; without one, only that an item is
 * needed, never which.
 */
export function requiresLabel(chest: Pick<ChestItem, 'requires'>): string {
  return chest.requires || 'an item you have not found'
}

const HEX64_RE = /^[0-9a-f]{64}$/

/**
 * Where an item says it stands: its `C` tag read as a point in a plane, or
 * null when it has none that parses. What a chest's contents stand at when
 * the chest opens (revealedIn), and what the chest's own height must hold
 * when it is placed (DeployBar, lib/deployFit.ts fitHeightAll).
 */
export function placeOf(event: Pick<NostrEvent, 'tags'>): { at: Position; plane: Plane } | null {
  const c = event.tags.find((t) => Array.isArray(t) && t[0] === 'C')?.[1]
  if (typeof c !== 'string' || !HEX64_RE.test(c)) return null
  try {
    const p = coordToXyz(hexToCoord(c))
    return { at: { x: p.x, y: p.y, z: p.z }, plane: p.plane }
  } catch {
    return null
  }
}

/**
 * A shard aimed into a chest (useShards ChestContent `aimed`), as the chest's
 * fit must hold it: its place, and the reach of the model it was signed with
 * at that model's unit, so it comes out whole and not clipped at the region's
 * edge. Null when the signed event carries no place; a payload the format
 * refuses counts as a point alone.
 */
export function aimedPoint(signed: NostrEvent): (FitPoint & { plane: Plane }) | null {
  const place = placeOf(signed)
  if (!place) return null
  let reach = 0n
  try {
    const model = fromPayload(JSON.parse(signed.content), signed.id)
    if (model) reach = reachGibsons(model, model.unit)
  } catch { /* not a shard payload: the point stands for it */ }
  return { ...place, reach }
}

/**
 * A chest's contents as finds in the world: the gate of Keys and Chests B1.
 * Each entry stands at its own `C` when it carries one inside the chest's
 * region, else where the chest stands; the chest's bag, lookup id, height and
 * hider carry over, so the scene draws a revealed room exactly as it draws a
 * found shard, and the record lists it under the same bag. What the world
 * draws of it is lib/looks keptInChest's to say: nothing, since a chest's
 * contents are taken, not placed (DECK-0004 §3.4).
 */
export function revealedIn(chest: Pick<Hidden, 'eventId' | 'bagId' | 'lookupId' | 'author' | 'at' | 'plane' | 'height' | 'bag' | 'keyHex'>, entries: ChestEntry[]): Hidden[] {
  const shift = BigInt(chest.height)
  const inRegion = (p: { x: bigint; y: bigint; z: bigint }): boolean =>
    (p.x >> shift) === (chest.at.x >> shift) && (p.y >> shift) === (chest.at.y >> shift) && (p.z >> shift) === (chest.at.z >> shift)
  const out: Hidden[] = []
  for (const e of entries) {
    let at = chest.at
    // A point that does not parse: the chest's place stands.
    const own = placeOf(e.event)
    if (own && own.plane === chest.plane && inRegion(own.at)) at = own.at
    out.push({
      eventId: e.id,
      inner: e.event,
      keyHex: chest.keyHex,
      bagId: chest.bagId,
      lookupId: chest.lookupId,
      author: chest.author,
      at,
      plane: chest.plane,
      height: chest.height,
      bag: chest.bag,
      createdAt: e.event.created_at,
      // The chest it came out of, so it can be taken out again (resealWithout).
      chestId: chest.eventId,
      ...(e.verified ? {} : { claim: true as const }),
      ...e.body,
    })
  }
  return out
}

/**
 * The chest sealed again without one of its contents, for its hider. `raw` is
 * what the chest holds as it opened (openWithSecret or openWithSigner, before
 * readContents drops what this client cannot read, so nothing unreadable is
 * lost in the rewrite); `id` is the content to take out, by its entry key.
 * A fresh one-time sender key seals it, as sealEntries always does, and the
 * lock stays, so the same key or person opens it as before. Null when nothing
 * inside has that id. An emptied chest is sealed as empty: it still stands
 * where it was hidden, and says so when opened.
 */
export function resealWithout(chest: ChestItem, raw: BagEntry[], id: string, rhythm?: readonly unknown[]): { chest: ChestItem; left: BagEntry[] } | null {
  const left = raw.filter((e) => entryKey(e) !== id)
  if (left.length === raw.length) return null
  const sealed = sealEntries(left, chest.lockPubkey, rhythm)
  return { chest: { ...chest, senderPubkey: sealed.senderPubkey, payload: sealed.payload }, left }
}
