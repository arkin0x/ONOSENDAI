/**
 * worldDeploy.ts - the tutorial dungeon's world, built for the game key: pure,
 * it sends nothing anywhere. Used only by the generator
 * (__tests__/tutorialDungeon.gen.test.ts) and its tests, never by the app.
 *
 * buildDungeon is the world with a real key item and door (owner, 2026-11-13,
 * ruled A; games-dungeon/DESIGN.md, "The key and the gate as Cyberspace
 * primitives"). Four events, published in this order:
 *
 * 1. the key's model: a PUBLIC kind 33331 object, the gold key, which the key
 *    item wears by address (DECK-0004 §2.5: a model is a public object);
 * 2. the key bag: a kind 33330 sealed to the small region around the top
 *    platform (tutorialGame.ts KEY_BAG), holding the key item, inline and
 *    signed by the game key. The world bag never names it: it is found as any
 *    bag is, by its region's lookup id;
 * 3. the room bag: the gate door's room (DECK-0004 §3.7.2), the region of
 *    height 5 that is the way out, sealed with the room key, holding the
 *    finish tile, inline and signed;
 * 4. the world bag, LAST, so no reader finds a gate before its key and its
 *    room exist: the entry point inline first (DECK-0002 §2.2), the door inline
 *    (spec §7.6: a door stays inline), sealed to the key item, wearing the
 *    hall gate as its looks, and the rest of the dungeon.
 *
 * The key bag and the world bag carry the sector hint (spec §7.7), as a new bag
 * ONOSENDAI hides does by default; the room bag carries no hint, no sector tag and no
 * height, as DECK-0004 §3.7.2 requires of every room bag.
 *
 * The rest of the dungeon is the pieces that stay in the world bag, each the
 * game key's hidden object of 2026-11-13 at the address it was published
 * under (objectD), placed by a WRAPPER (cornerWrapper): a shard signed by the
 * game key, at the piece's coordinate, placing the object half a gibson back
 * toward its gibson's centre on every axis (ONOSENDAI #988, cyberspace #133: a
 * shard's origin is drawn at its gibson's corner, no longer its centre, so the
 * dungeon stands and walks exactly where it did). The pieces written inline, the door's two
 * looks and the room's finish tile, carry the same half gibson in their own
 * points (cornerShifted). Two forms: `references`, the owner's world, names
 * the objects published 2026-11-13, so none is published again; `inline`, the
 * DEV fixture, writes its own copies of those objects too, sealed the same
 * way under the DEV key, so the fixture holds the whole world and plays it the
 * way the owner's world plays.
 *
 * The door and the key item are signed inside their bags, so the bags are
 * sealed over those signatures: building needs the game key's signer, and the
 * bags' own templates come out unsigned, to be signed as they are.
 *
 * unsignedWorld is the world published 2026-11-13 (LEGACY: game-only key and
 * gate), kept for the tests that publish it under a throwaway key and check
 * this client still plays it.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { fromPayload, neededExtent, ticksOf, toPayload, vertexAt, TICKS_PER_UNIT, type ShardModel } from 'sno-core/shards'
import { bagTemplate, newBagSettings, chestInnerTemplate, chestItemOf, CHEST_KIND, innerAuthentic, keyInnerTemplate, keyItemOf, KEY_KIND, objectTemplateOf, OBJECT_KIND, rumorOf, shardInnerTemplate, SHARD_KIND, HIDDEN_KIND, type BagEntry, type KeyItem, type Reference, type Rumor } from '../hidden'
import { BAG_SAFE_BYTES, signedBytes } from '../bagSize'
import { bytesToHex, hexToBytes, positionHex, type EventTemplate, type NostrEvent } from '../events'
import { forgeKey, sealEntries } from '../chests'
import { doorSecretWithKey, newDoorSecret, regionBase, roomEntries, roomKey, roomLookupId, ROOM_BAG_SETTINGS } from '../doors'
import { lookTags } from '../looks'
import { withAuthoredConstrain } from '../walkConstrain'
import { publicObjectTemplate } from '../published'
import { regionKeyAt } from '../shardCrypto'
import { DOOR_AT, GATE_AT, GATE_DOOR_HEIGHT, KEY_BAG, TUTORIAL_DEV_PUBKEY, TUTORIAL_DUNGEON_LAYOUT, TUTORIAL_ENTRY } from './tutorialGame'
import { bagList, ENTRY_TAG, worldKey } from './world'
import type { GameDef } from './types'
import type { Position } from '../space'

/** An event as nak signs it: everything but `id` and `sig`. */
export type UnsignedEvent = EventTemplate & { pubkey: string }

/** One file of the deploy folder: its name (the order to publish in) and its event. */
export interface WorldFile {
  name: string
  event: UnsignedEvent
}

const utf8 = new TextEncoder()

/** The pieces of the dungeon by name (TUTORIAL_DUNGEON_LAYOUT's, and `entry`), each its shard. */
export type Pieces = Readonly<Record<string, ShardModel>>

/**
 * The pieces, read from the published-form bag of the 2026-11-13 dungeon (the
 * v1 DEV fixture: the entry marker, then TUTORIAL_DUNGEON_LAYOUT in order,
 * each an inline shard signed by `signer`), so every build is made of the
 * very payloads every test has played.
 */
export async function piecesOf(v1Bag: NostrEvent, signer: string, game: Pick<GameDef, 'region'>): Promise<Pieces> {
  const list = await bagList(v1Bag, worldKey(game).key)
  if (!list || list.length !== TUTORIAL_DUNGEON_LAYOUT.length + 1) throw new Error('the v1 bag is not the 2026-11-13 dungeon')
  const names = ['entry', ...TUTORIAL_DUNGEON_LAYOUT.map((l) => l.piece)]
  const out: Record<string, ShardModel> = {}
  for (const [i, e] of list.entries()) {
    const item = e as Rumor
    if (!item || Array.isArray(item) || item.kind !== SHARD_KIND || !innerAuthentic(item, signer)) throw new Error(`v1 entry ${i} is not a shard signed by ${signer}`)
    const shard = fromPayload(JSON.parse(item.content), `tutorial-${names[i]}`)
    if (!shard) throw new Error(`v1 entry ${i} is not a shard`)
    out[names[i]] ??= shard
  }
  return out
}

/** The `d` of the key's public model: fixed, so a rebuild replaces it (DECK-0003 §3.1). */
export const KEY_MODEL_D = 'tutorial-dungeon-key'
/**
 * The key item as it is named and described (DECK-0004 §2.1). "Tutorial
 * Dungeon Key", so it has a fairly benign namespace among all items (owner,
 * 2026-11-14); it was "Dungeon Key" when the world went up that day, and the
 * published key item was renamed with rebuiltKeyBag, keeping its secret.
 */
export const KEY_NAME = 'Tutorial Dungeon Key'
export const KEY_ABOUT = 'Opens the gate of the tutorial dungeon.'
/**
 * The door as it is named, and what it says it asks for (DECK-0004 §3.1).
 * The door published 2026-11-14 still said "The Dungeon Key" after the key's
 * rename, because that text is signed inside the world bag and changing it
 * alone would have shut the gate on every run in progress. The world bag for
 * origins at a gibson's corner (ONOSENDAI #988) is a new door and a new world
 * bag anyway, so it says the key's name now.
 */
export const GATE_NAME = 'Dungeon Gate'
export const GATE_REQUIRES = `The ${KEY_NAME}`

/** The pieces the world bag carries in the world with a door: all but the key's look, the gate's two looks (now the door's) and the finish tile (now in the room). */
export const MOVED_PIECES: ReadonlySet<string> = new Set(['key', 'gate-closed', 'gate-open', 'finish'])

/** Where the finish tile stands: its place in the layout. */
export const FINISH_AT: Position = TUTORIAL_DUNGEON_LAYOUT.find((l) => l.piece === 'finish')!.at

/**
 * Half a gibson in a unit-0 model's ticks: how far a piece's origin now stands
 * from where it stood (ONOSENDAI #988, cyberspace #133). A shard's origin was
 * drawn at its gibson's centre (x + 1/2, y + 1/2, z + 1/2) and is now drawn at
 * (x, y, z + 1) (space.ts shardOriginPoint), so a piece placed back by that
 * half gibson on every axis stands exactly where it stood and every walk
 * through the dungeon is as it was.
 */
export const HALF_GIBSON_TICKS = TICKS_PER_UNIT / 2

/** The fields of a piece's `extra` that hold no place (WALK's setting), so cornerShifted may leave them as they are. */
const STILL_FIELDS: ReadonlySet<string> = new Set(['constrain'])

/**
 * The offset that puts a piece back at its gibson's centre: half a gibson up
 * each of its own axes in DECK-0003's frame (+Z is Cyberspace's -Z), so from
 * (x, y, z + 1) back to (x + 1/2, y + 1/2, z + 1/2). On the wire, 60 ticks on
 * each axis. Written here in sno-core's model frame, which is the wire's with
 * Z negated (sno-core Part, "as the vertices are"); toPayload turns it back.
 * Measured as well as reasoned: the dungeon's walls built this way match the
 * walls of the world as published, drawn from gibson centres, cell by cell
 * over the whole region on every axis.
 */
export const CORNER_OFFSET: readonly [number, number, number] = [HALF_GIBSON_TICKS, HALF_GIBSON_TICKS, -HALF_GIBSON_TICKS]

/**
 * A piece moved in its own frame by CORNER_OFFSET, so it stands where it
 * stood when origins were drawn at a gibson's centre, and `dz` whole gibsons
 * back along its own Z on top of that, for a look whose door stands `dz` from
 * where the piece stood (a unit-0 model unit is one gibson). For a
 * piece written inline (the door's looks, the room's finish tile), whose own
 * points can move; a piece published on its own is placed by a wrapper
 * instead (cornerWrapper), so its object stays as published.
 */
export function cornerShifted(shard: ShardModel, dz = 0): ShardModel {
  if (shard.unit !== 0 || !Number.isInteger(dz)) throw new Error('a corner shift of a unit-0 piece by whole gibsons only')
  if (shard.parts?.length) throw new Error(`${shard.name} carries placements, which this shift does not move`)
  const moving = Object.keys(shard.extra ?? {}).filter((k) => !STILL_FIELDS.has(k))
  if (moving.length) throw new Error(`${shard.name} carries ${moving.join(', ')}, which this shift does not move`)
  const off: [number, number, number] = [CORNER_OFFSET[0], CORNER_OFFSET[1], CORNER_OFFSET[2] - dz * TICKS_PER_UNIT]
  const vertices = shard.vertices.map((v) => {
    const t = ticksOf(v)
    const { p: _p, t: _t, ...rest } = v
    return { ...rest, ...vertexAt([t[0] + off[0], t[1] + off[1], t[2] + off[2]], v.c) }
  })
  return { ...shard, vertices, extent: Math.max(shard.extent, neededExtent({ vertices })) }
}

/**
 * The wrapper that places a published piece back at its gibson's centre
 * (CORNER_OFFSET): a shard of no points of its own and one placement, by
 * address, of the game key's hidden object (a sealed part, DECK-0003 §1.10
 * with §3.4: sealed with the world bag's key, which a reader who opened the
 * bag holds), with the game's relay hint when it has one, as the references it
 * replaces had. Unit 0, as every piece; unturned, at its own size. The
 * piece's object is not touched.
 */
export function cornerWrapper(piece: ShardModel, address: string, relay = ''): ShardModel {
  if (piece.unit !== 0) throw new Error('a corner wrapper of a unit-0 piece only')
  const parts = [{ ref: 0, at: [...CORNER_OFFSET] as [number, number, number], turn: [0, 0, 0] as [number, number, number], step: 0 }]
  return {
    id: `corner:${address}`, name: piece.name, unit: 0, extent: Math.max(piece.extent + 1, neededExtent({ vertices: [], parts })), mode: piece.mode,
    vertices: [], faces: [], up: false, spin: 0, updatedAt: 0,
    refs: [relay ? ['a', address, relay] : ['a', address]],
    parts,
  }
}

/** Signs one event as the game key: the generator's, holding the key's secret (lib/signers.ts is the app's only raw-key signer). */
export type SignAsGame = (template: EventTemplate) => NostrEvent

/** What a build made: its files in publish order (unsigned), and what is sealed inside them, for checks. */
export interface DungeonBuild {
  files: WorldFile[]
  /** The key item, signed, as sealed in the key bag. */
  keyItem: NostrEvent
  /** The door, signed, as stored in the world bag. */
  door: NostrEvent
  /** The door's secret (DECK-0004 §3.7.1). */
  doorSecret: string
}

/**
 * The world with a real key item and door (see the top of this file), for
 * the game key, every inner event signed by `sign` (the game key's signer, the
 * caller's), dated `createdAt`. `secrets` fixes the
 * key item's secret and the door secret, for tests; otherwise both are fresh
 * from the platform's secure source, as every key item and door is.
 */
export async function buildDungeon(game: Pick<GameDef, 'pubkey' | 'relayHint' | 'region'>, signAs: SignAsGame, pieces: Pieces, createdAt: number, form: 'references' | 'inline', secrets: { key?: string; door?: string } = {}): Promise<DungeonBuild> {
  const pk = game.pubkey
  const sign = (t: EventTemplate): NostrEvent => {
    const e = signAs(t)
    if (e.pubkey !== pk) throw new Error('the signer is not the game key')
    return e
  }
  if (form === 'references' && pk === TUTORIAL_DEV_PUBKEY) throw new Error('the DEV key\'s world is the bundled fixture; it is never published')
  const piece = (name: string): ShardModel => {
    const p = pieces[name]
    if (!p) throw new Error(`no piece ${name}`)
    return p
  }
  const { plane, height } = game.region
  const files: WorldFile[] = []
  const file = (name: string, t: EventTemplate): void => { files.push({ name, event: { ...t, pubkey: pk } }) }

  // 1. The key's model, public (DECK-0004 §2.5).
  const model = publicObjectTemplate({ ...piece('key'), id: KEY_MODEL_D }, createdAt)
  file(`01-key-model-${OBJECT_KIND}.json`, model)
  const address = `${OBJECT_KIND}:${pk}:${KEY_MODEL_D}`

  // 2. The key item, signed, in the key bag sealed to its small region (DECK-0004 §2, spec §7.6).
  const forged = forgeKey(KEY_NAME, KEY_ABOUT)
  const secretHex = secrets.key ?? forged.secretHex
  const key: KeyItem = { ...forged, secretHex, itemPubkey: getPublicKey(hexToBytes(secretHex)), model: { address, ...(game.relayHint ? { relay: game.relayHint } : {}) }, animation: ['bob', 'spin-y'] }
  const keyItem = sign(keyInnerTemplate(key, KEY_BAG.at, plane, createdAt))
  const kb = regionKeyAt(regionBase(KEY_BAG.at, KEY_BAG.height), KEY_BAG.height, 8)
  // With the sector hint, as a new bag ONOSENDAI hides has by default (owner, 2026-11-13 and 2026-11-14; spec §7.7).
  file(`02-key-bag-${HIDDEN_KIND}.json`, await bagTemplate([keyItem as unknown as BagEntry], kb.key, kb.lookupId, KEY_BAG.height, createdAt, HIDDEN_KIND, newBagSettings(KEY_BAG.height), { at: KEY_BAG.at, plane }))

  // 3. The door, sealed to the key item, and its room holding the finish tile (DECK-0004 §3.7).
  const doorSecret = secrets.door ?? newDoorSecret()
  const sealed = sealEntries(roomEntries(doorSecret) as BagEntry[], key.itemPubkey)
  // At DOOR_AT, its looks shifted back by the same gibson, so the gate stands where it stood (tutorialGame.ts DOOR_AT),
  // and back to their gibson's centre, as every piece, for origins at a gibson's corner (cornerShifted).
  const dz = Number(DOOR_AT.z - GATE_AT.z)
  const look = lookTags(cornerShifted(piece('gate-closed'), dz), cornerShifted(piece('gate-open'), dz))
  const door = sign(chestInnerTemplate({ name: GATE_NAME, lockPubkey: key.itemPubkey, senderPubkey: sealed.senderPubkey, requires: GATE_REQUIRES, payload: sealed.payload, look, door: GATE_DOOR_HEIGHT }, DOOR_AT, plane, createdAt))
  const location = regionKeyAt(regionBase(DOOR_AT, GATE_DOOR_HEIGHT), GATE_DOOR_HEIGHT, 8).key
  const rk = roomKey(location, hexToBytes(doorSecret))
  const finish = sign(shardInnerTemplate(cornerShifted(piece('finish')), FINISH_AT, plane, createdAt))
  file(`03-room-bag-${HIDDEN_KIND}.json`, await bagTemplate([finish as unknown as BagEntry], rk, roomLookupId(rk), GATE_DOOR_HEIGHT, createdAt, HIDDEN_KIND, ROOM_BAG_SETTINGS))

  // 4. The world bag, last: the entry point inline and first (DECK-0002 §2.2: the first with the tag counts), the door inline, the rest.
  const { key: wk, lookupId } = worldKey(game)
  // The entry marker as the game key's rumor (vouched for by the bag, spec §7.6 Rumors): it marks the entry point and
  // is not drawn; its star is drawn as the other pieces are.
  const markerTemplate = shardInnerTemplate(piece('entry'), TUTORIAL_ENTRY, plane, createdAt)
  const entry = rumorOf({ kind: SHARD_KIND, created_at: createdAt, tags: [...markerTemplate.tags, [ENTRY_TAG]], content: markerTemplate.content }, pk)
  // The pieces that stay in the world bag, each at its place of 2026-11-13 (`v1`, the `d` of its object there): the entry's star, then the rest.
  const kept = [{ piece: 'entry', at: TUTORIAL_ENTRY, v1: 0 }, ...TUTORIAL_DUNGEON_LAYOUT.map((l, i) => ({ piece: l.piece, at: l.at, v1: i + 1 })).filter((l) => !MOVED_PIECES.has(l.piece))]
  const addressOf = (v1: number): string => `${OBJECT_KIND}:${pk}:${objectD(game, v1)}`
  if (form === 'inline') {
    // The fixture's own objects, as the 2026-11-13 world published the game key's: each piece a hidden object sealed
    // with the world bag's key, at the `d` of its place. The owner's world names the ones published that day.
    for (const l of kept) {
      const object = await objectTemplateOf(JSON.stringify(toPayload(withAuthoredConstrain(piece(l.piece)))), wk, objectD(game, l.v1), createdAt)
      file(`04-object-${String(l.v1 + 1).padStart(2, '0')}-${l.piece}-${OBJECT_KIND}.json`, object)
    }
  }
  // Each piece by a wrapper (cornerWrapper), signed by the game key, placing its object back at its gibson's centre,
  // so it stands where it stood when origins were drawn there (ONOSENDAI #988).
  const wrappers = kept.map((l, i) => sign(shardInnerTemplate(cornerWrapper(piece(l.piece), addressOf(l.v1), game.relayHint), l.at, plane, createdAt + 1 + i)))
  const entries = [entry, door, ...wrappers].map((e) => e as unknown as BagEntry)
  // With the sector hint (owner, 2026-11-14), as the key bag. The room bag carries none: DECK-0004 §3.7.2 forbids it.
  const bag = await bagTemplate(entries, wk, lookupId, height, createdAt, HIDDEN_KIND, newBagSettings(height), { at: game.region.base, plane })
  if (signedBytes(bag) > BAG_SAFE_BYTES) throw new Error(`the world bag is ${signedBytes(bag)} bytes, over ${BAG_SAFE_BYTES}`)
  file(`99-world-bag-${HIDDEN_KIND}.json`, bag)
  return { files, keyItem, door, doorSecret }
}

/** What rebuiltKeyBag made: the new key bag (unsigned), and the key item sealed in it, signed. */
export interface RebuiltKeyBag {
  file: WorldFile
  keyItem: NostrEvent
  /** The key item it replaces, as it was sealed in the published bag. */
  was: NostrEvent
}

/**
 * The published key bag `published`, with its key item written again as
 * buildDungeon writes it today: titled KEY_NAME, described as KEY_ABOUT, at
 * KEY_BAG.at. NOTHING else changes: the same secret (so the same item public
 * key, the door's lock: the door, its secret, its room and the world bag are
 * untouched), the same model, motions and date on the item; the same `d`,
 * height, hint and sector tags on the bag, which is newer (`createdAt`, after
 * the published one's), so it replaces it at its address. The key item is
 * signed again by `signAs` (the game key: its title and place are under its
 * signature) and the bag sealed again with the region key.
 *
 * Used twice so far: the rename to "Tutorial Dungeon Key" (owner, 2026-11-14;
 * DEPLOY-v2.1.md) and the key raised off the platform it sank into
 * (tutorialGame.ts KEY_ITEM_AT; DEPLOY-v2.2.md). Throws unless the published
 * bag is the game key's key bag holding exactly one key item signed by the
 * game key, which differs from today's build only in its title, description
 * or place, and differs in at least one.
 */
export async function rebuiltKeyBag(game: Pick<GameDef, 'pubkey' | 'region'>, signAs: SignAsGame, published: NostrEvent, createdAt: number): Promise<RebuiltKeyBag> {
  const pk = game.pubkey
  const { plane } = game.region
  const kb = regionKeyAt(regionBase(KEY_BAG.at, KEY_BAG.height), KEY_BAG.height, 8)
  if (published.pubkey !== pk || published.kind !== HIDDEN_KIND || !verifyEvent(published) || published.tags.find((t) => t[0] === 'd')?.[1] !== kb.lookupId) throw new Error('that is not the game key\'s key bag')
  if (!(createdAt > published.created_at)) throw new Error('the rebuilt bag must be newer than the published one')
  const list = await bagList(published, kb.key)
  if (!list || list.length !== 1) throw new Error('the key bag does not open to exactly one entry')
  const was = list[0] as NostrEvent
  if (!was || Array.isArray(was) || was.kind !== KEY_KIND || !innerAuthentic(was, pk)) throw new Error('the key bag\'s entry is not a key item signed by the game key')
  const old = keyItemOf(was)
  if (!old) throw new Error('the key bag\'s key item does not read')
  // The published item's own tags and date, with only its title, description and place as today's build has them.
  const place = positionHex(KEY_BAG.at, plane)
  const template: EventTemplate = { kind: KEY_KIND, created_at: was.created_at, content: KEY_ABOUT, tags: was.tags.map((t) => t[0] === 'title' ? ['title', KEY_NAME] : t[0] === 'C' ? ['C', place] : [...t]) }
  // Exactly what buildDungeon writes for this item today, so no tag was kept that a fresh build would not write.
  const fresh = keyInnerTemplate({ ...old, name: KEY_NAME, about: KEY_ABOUT }, KEY_BAG.at, plane, was.created_at)
  if (JSON.stringify(fresh) !== JSON.stringify(template)) throw new Error('the published key item is not one this builder would write: rewrite it by hand')
  if (JSON.stringify([was.content, was.tags]) === JSON.stringify([template.content, template.tags])) throw new Error('the published key item is already as this builder writes it')
  const keyItem = signAs(template)
  if (keyItem.pubkey !== pk || !innerAuthentic(keyItem, pk)) throw new Error('the signer is not the game key')
  const now = keyItemOf(keyItem)
  if (!now || now.secretHex !== old.secretHex || now.itemPubkey !== old.itemPubkey || now.name !== KEY_NAME) throw new Error('the rebuilt key item is not the same key')
  const bag = await bagTemplate([keyItem as unknown as BagEntry], kb.key, kb.lookupId, KEY_BAG.height, createdAt, HIDDEN_KIND, newBagSettings(KEY_BAG.height), { at: KEY_BAG.at, plane })
  // Every tag of the bag but its ciphertext as published: the same address, height, hint and sector.
  const outside = (tags: string[][]): string => JSON.stringify(tags.filter((t) => t[0] !== 'encrypted'))
  if (outside(bag.tags) !== outside(published.tags) || bag.content !== published.content) throw new Error('the rebuilt bag\'s outside differs from the published one\'s')
  return { file: { name: `02-key-bag-${HIDDEN_KIND}.json`, event: { ...bag, pubkey: pk } }, keyItem, was }
}

/** The published world with a door, as rebuildForCorner reads it: its three bags as on the relay, signed. */
export interface PublishedDungeon {
  /** The world bag (99-world-bag), holding the entry, the door and the pieces. */
  world: NostrEvent
  /** The key bag (02-key-bag), holding the key item: read for its secret, never rebuilt here. */
  keyBag: NostrEvent
  /** The room bag (03-room-bag), behind the door. */
  room: NostrEvent
}

/** What rebuildForCorner made: the two events that change, in publish order (unsigned), and the full build, for checks. */
export interface CornerRebuild {
  files: WorldFile[]
  build: DungeonBuild
  /** The door it replaces, as it was stored in the published world bag. */
  was: NostrEvent
}

/**
 * The owner's world rebuilt for origins at a gibson's corner (ONOSENDAI #988):
 * buildDungeon's `references` form, KEEPING the published key item's secret
 * and the published door's secret, so the key every player holds still opens
 * the door, and the room is at the same address under the same key. Two
 * events change, newer than the published ones at the same addresses:
 *
 * 1. the room bag: the finish tile moved back to its gibson's centre (its points;
 *    cornerShifted). Same `d`, same room key.
 * 2. the world bag: the same entry; the door re-signed with its looks moved the
 *    same way (and saying the key's name, GATE_REQUIRES), the same lock and the
 *    same secret; each piece placed by its wrapper (cornerWrapper) of the object
 *    published 2026-11-13, in place of its reference. Same `d`, height and hint.
 *
 * Unchanged and not rebuilt: the key bag and the key's public model (the key's
 * model is drawn centred on its item point, DECK-0004 §2.5, not at a shard
 * origin), and the eleven piece objects. Throws unless the published bags are
 * the game key's, verify, sit at the addresses this build writes, and the
 * rebuilt door and room are sealed exactly as the published ones are.
 */
export async function rebuildForCorner(game: Pick<GameDef, 'pubkey' | 'relayHint' | 'region'>, signAs: SignAsGame, pieces: Pieces, published: PublishedDungeon, createdAt: number): Promise<CornerRebuild> {
  const pk = game.pubkey
  for (const [name, e] of Object.entries(published)) {
    if (e.pubkey !== pk || e.kind !== HIDDEN_KIND || !verifyEvent(e)) throw new Error(`the published ${name} bag is not the game key's`)
    if (!(createdAt > e.created_at)) throw new Error(`the rebuild must be newer than the published ${name} bag`)
  }
  const dOf = (e: { tags: string[][] }): string | undefined => e.tags.find((t) => t[0] === 'd')?.[1]
  // The key item's secret, from the published key bag.
  const kb = regionKeyAt(regionBase(KEY_BAG.at, KEY_BAG.height), KEY_BAG.height, 8)
  if (dOf(published.keyBag) !== kb.lookupId) throw new Error('that is not the game key\'s key bag')
  const keyList = await bagList(published.keyBag, kb.key)
  const keyEntry = keyList?.length === 1 ? (keyList[0] as NostrEvent) : null
  const heldKey = keyEntry && !Array.isArray(keyEntry) && keyEntry.kind === KEY_KIND && innerAuthentic(keyEntry, pk) ? keyItemOf(keyEntry) : null
  if (!heldKey) throw new Error('the key bag does not hold one key item signed by the game key')
  // The door and its secret, from the published world bag.
  const { key: wk, lookupId } = worldKey(game)
  if (dOf(published.world) !== lookupId) throw new Error('that is not the game key\'s world bag')
  const worldList = (await bagList(published.world, wk)) ?? []
  const doors = worldList.filter((e): e is NostrEvent => !!e && !Array.isArray(e) && (e as NostrEvent).kind === CHEST_KIND && innerAuthentic(e as NostrEvent, pk) && chestItemOf(e as NostrEvent)?.door !== undefined)
  if (doors.length !== 1) throw new Error(`the world bag holds ${doors.length} doors, not one`)
  const was = doors[0]
  const wasChest = chestItemOf(was)!
  if (wasChest.lockPubkey !== heldKey.itemPubkey) throw new Error('the published door is not locked to the published key item')
  const doorSecret = doorSecretWithKey(wasChest, heldKey.secretHex)
  if (!doorSecret) throw new Error('the published key item does not open the published door')

  const build = await buildDungeon(game, signAs, pieces, createdAt, 'references', { key: heldKey.secretHex, door: doorSecret })
  const room = build.files.find((f) => f.name.startsWith('03-room-bag'))!
  const world = build.files.find((f) => f.name.startsWith('99-world-bag'))!
  // The same addresses, so each replaces the published one (spec §7.6: a bag is addressable; only the newest counts).
  if (dOf(room.event) !== dOf(published.room)) throw new Error('the rebuilt room bag is not at the published room\'s address')
  if (dOf(world.event) !== lookupId) throw new Error('the rebuilt world bag is not at the world\'s address')
  // The rebuilt door: the same lock, the same secret, the same place and height.
  const now = chestItemOf(build.door)!
  if (build.keyItem.tags.find((t) => t[0] === 'item')?.[1] !== heldKey.itemPubkey || now.lockPubkey !== heldKey.itemPubkey) throw new Error('the rebuilt door is not locked to the published key item')
  if (doorSecretWithKey(now, heldKey.secretHex) !== doorSecret) throw new Error('the rebuilt door does not hold the published door\'s secret')
  if (now.door !== wasChest.door || was.tags.find((t) => t[0] === 'C')?.[1] !== build.door.tags.find((t) => t[0] === 'C')?.[1]) throw new Error('the rebuilt door does not stand where the published one does')
  // The outside of each bag as published, but its ciphertext and its date.
  const outside = (tags: string[][]): string => JSON.stringify(tags.filter((t) => t[0] !== 'encrypted'))
  if (outside(room.event.tags) !== outside(published.room.tags)) throw new Error('the rebuilt room bag\'s outside differs from the published one\'s')
  if (outside(world.event.tags) !== outside(published.world.tags)) throw new Error('the rebuilt world bag\'s outside differs from the published one\'s')
  return { files: [room, world], build, was }
}

/** The `d` of the object at place `i`: fixed, so a rebuild replaces it (32 hex, as placement ids are). */
export function objectD(game: Pick<GameDef, 'pubkey'>, i: number): string {
  return bytesToHex(sha256(utf8.encode(`ONOSENDAI tutorial dungeon object ${game.pubkey} ${i}`))).slice(0, 32)
}

/** A file-name word for a shard: its payload's name, lowercase letters, digits and dashes. */
function nameOf(content: string, i: number): string {
  let name = ''
  try { name = String((JSON.parse(content) as { name?: unknown }).name ?? '') } catch { /* unnamed */ }
  const word = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
  return word || `shard-${i}`
}

/**
 * LEGACY: the world published 2026-11-13 (game-only key and gate) for
 * `game`, built from the v1 DEV fixture's bag `source` (signed by
 * `sourceSigner`), dated `createdAt`: the objects in fixture order, then the
 * bag, every event unsigned (one signature each). Refuses the DEV key itself.
 * Its objects' addresses are the ones buildDungeon's `references` form names.
 */
export async function unsignedWorld(game: Pick<GameDef, 'pubkey' | 'relayHint' | 'region'>, source: NostrEvent, sourceSigner: string, createdAt: number): Promise<WorldFile[]> {
  if (!/^[0-9a-f]{64}$/.test(game.pubkey)) throw new Error('the game key is 64 lowercase hex')
  if (game.pubkey === TUTORIAL_DEV_PUBKEY) throw new Error('the DEV key\'s world is the bundled fixture; it is never published')
  const { key, lookupId } = worldKey(game)
  const list = await bagList(source, key)
  if (!list) throw new Error('the fixture bag does not open with the region key')
  const items = list.map((e, i) => {
    const item = e as Rumor
    if (!item || Array.isArray(item) || item.kind !== SHARD_KIND || !innerAuthentic(item, sourceSigner)) throw new Error(`fixture entry ${i} is not a shard signed by the fixture's key`)
    const at = item.tags.find((t) => t[0] === 'C')?.[1]
    if (!at) throw new Error(`fixture entry ${i} has no C`)
    return { item, at }
  })
  const files: WorldFile[] = []
  const refs: Reference[] = []
  for (const [i, { item, at }] of items.entries()) {
    const d = objectD(game, i)
    const object = await objectTemplateOf(item.content, key, d, createdAt)
    files.push({ name: `${String(i + 1).padStart(2, '0')}-${nameOf(item.content, i)}-${OBJECT_KIND}.json`, event: { ...object, pubkey: game.pubkey } })
    refs.push(['a', `${OBJECT_KIND}:${game.pubkey}:${d}`, game.relayHint, at])
  }
  // The entry point, inline and first (the first item with the tag counts, DECK-0002 §2.2): the fixture's marker, as the game key's rumor.
  const marker = items.find(({ item }) => item.tags.some((t) => t[0] === ENTRY_TAG))
  if (!marker) throw new Error('the fixture marks no entry point')
  const entry = rumorOf({ kind: marker.item.kind, created_at: createdAt, tags: marker.item.tags, content: marker.item.content }, game.pubkey)
  const entries: BagEntry[] = [entry, ...refs]
  const bag = await bagTemplate(entries, key, lookupId, game.region.height, createdAt, HIDDEN_KIND)
  if (signedBytes(bag) > BAG_SAFE_BYTES) throw new Error(`the bag is ${signedBytes(bag)} bytes, over ${BAG_SAFE_BYTES}`)
  files.push({ name: `99-bag-${HIDDEN_KIND}.json`, event: { ...bag, pubkey: game.pubkey } })
  return files
}
