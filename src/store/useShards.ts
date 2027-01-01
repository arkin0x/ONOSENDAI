/**
 * useShards.ts — hiding things at a location, and everything visible in the world.
 *
 * A hidden thing is a shard or a text message: a signed inner event, kept in a
 * region BAG — one location-encrypted kind:33330 envelope per (author, region,
 * height), holding every item that author hid there. Deploying reads the bag,
 * appends the new item, and rewrites it (spec §8.6: keyed by d=lookup_id, and
 * addressable, so the newer bag replaces the old). One envelope, many items, no
 * per-item tags. Height is the discovery radius (spec §7.3): 0 is a single
 * gibson; higher hides it across a wider aligned cube that costs more to find.
 *
 * A bag also says three things in public, chosen in the deploy bar: whether
 * it carries its height (`H`), a sector hint, and a riddle (lib/hidden.ts
 * BagSettings). They belong to the bag, so deploying into a region that
 * already holds your bag starts from that bag's settings and every rewrite
 * carries them forward (arkinox, 2026-10-01).
 *
 * `mine` is what this identity deployed, placed from this device or found by a
 * scan after another device placed it, kept with each item's signed inner
 * event so a bag can be rebuilt without the relay; `discovered` is what a scan
 * turned up near you and could decrypt and verify.
 *
 * Two more item kinds hide the same way (Keys and Chests B1): a key, a keypair
 * the hider forges, and a chest, contents sealed to a key's or a person's
 * public key (lib/chests.ts). A chest's contents are signed here one by one
 * and sealed before the region key is computed; a key hidden, alone or inside
 * a chest, goes into the hider's own inventory at once (store/useInventory.ts).
 * A key a scan reads is found, and held once it is taken (takeFound,
 * arkinox, 2026-10-26: "i want to TAKE them"). A shard inside a
 * chest may be aimed first (startDeployIntoChest, arkinox 2026-10-10): signed
 * through the deploy bar where it should stand when the chest opens, and
 * sealed as it is.
 */

import { beginSelect, confirmSelect, draftDestination, holdsNoPortal, leadsToItself, pasteRefused, placesPortal, portalDraftKey, selectEndpoint, selectWaits, usePortalDraft, type PortalSelecting } from './portalDraft'
import { readPortalTag, withPortalTag, type PortalTo } from '../lib/portal'
import { findCashuToken } from '../lib/cashu'
import { TOUR_BUILDS_NOTHING, tourBuildsNothing } from './tourBuilds'
import { ownAuroraEntry, ownAuroraIn } from './auroraOwn'
import { ownMarkerEntry, ownMarkerIn, ownMarkerKey } from './markerOwn'
import { mergeOwnWells, ownWellEntries, ownWellsIn, setOwnWells, withOwnWells } from './wellOwn'
import { WELL_HEIGHT, WELL_KIND } from '../lib/gravityWell/wellRules'
import { AURORA_HEIGHT, AURORA_KIND, oneAuroraEntry } from '../lib/aurora/auroraEntry'
import { MARKER_HEIGHT, MARKER_KIND, oneMarkerEntry } from '../lib/marker/markerEntry'

/**
 * Every publish this store makes, the tour's refusal under it (store/tourBuilds.ts): /demo publishes nothing, take-downs
 * included. Each action that signs and sends outside deploy refuses first, in words; this catches any path that does not.
 */
function publishMany(...args: Parameters<typeof relayPublishMany>): ReturnType<typeof relayPublishMany> {
  if (tourBuildsNothing()) return Promise.reject(new Error(TOUR_BUILDS_NOTHING))
  return relayPublishMany(...args)
}
import { hasNftLink } from '../lib/nftLink'
import { clampUnit, normalizeStored, toPayload } from 'sno-core/shards'
import { forOlderReaders } from './olderReaders'
import { parseAddress } from 'sno-core/parts'
import { snapOffered, wrapSpin } from '../lib/pose'
import { create } from 'zustand'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from './useCyberspace'
import { publishMany as relayPublishMany, query, queryChecked, queryEach, readRelaySet, relaySet } from '../lib/relay'
import { forgetRegionAsks, freshRescan, noteRescan } from '../lib/regionAsks'
import { forgetReference, resolveReference, resolveReferenceSure, UNSURE_MISS_MS } from '../lib/references'
import { heardDeletions, unbagRemembered } from '../lib/foundCache'
import { openInTurn } from '../lib/placeRoom'
import { bagAddressOf, bagsToOpen, retractedAt, staleFinds, withContents } from '../lib/bagVersions'
import { itemTargetOf, type ItemTarget } from '../lib/comments'
import { bytesToHex, hexToBytes, positionHex, type EventTemplate, type NostrEvent } from '../lib/events'
import { getEventHash } from 'nostr-tools/pure'
import { attributed } from '../lib/client'
import { regionKeyOffThread } from '../lib/regionKeyOffThread'
import { WRONG_KEY, keyFitsLookup, wrongKeyMessage } from '../lib/regionKeyCheck'
import { signedTableOnly } from '../lib/carried'
import { deployCeiling, deployRoute, localKeyCeiling, needsAsk, regionKeyQuote } from '../lib/deployPlan'
import { useSecrets } from './useSecrets'
import {
  BagUnreadable,
  DEFAULT_BAG_SETTINGS,
  HIDDEN_KIND,
  bagEntries,
  bagSettingsOf,
  claimableHeld,
  newBagSettings,
  resolveBagSettings,
  type BagSettings,
  bagInners,
  bagTemplate,
  entryKey,
  linkKey,
  objectTemplate,
  objectTemplateOf,
  OBJECT_KIND,
  dOf,
  editedTemplate,
  movedTemplate,
  itemLineage,
  referenceTo,
  wantsReference,
  REFERENCE_THRESHOLD_BYTES,
  REGION_KEY_DERIVATION,
  type BagEntry,
  type Reference,
  type Rumor,
  chestInnerTemplate, hasMoreLocks, TWO_LOCKS,
  chestItemOf,
  hasMelodyTag,
  keyInnerTemplate,
  messageInnerTemplate,
  rumorOf,
  messagePreview,
  shardInnerTemplate,
  shardRefusal,
  unbag,
  type ChestItem,
  type Hidden,
  type HiddenType,
  type KeyItem,
  MESSAGE_KIND,
  CHEST_KIND,
  KEY_KIND,
  keyItemOf,
  isReference,
  learnSealed,
  BLUEPRINT_KIND,
  blueprintInnerTemplate,
  type BlueprintItem,
} from '../lib/hidden'
import { BLUEPRINT_RELAY_READY, readRecord } from '../lib/blueprint/format'
import type { BlueprintCard } from '../lib/blueprint/blueprintDb'
import { noteMining } from './miningStats'
import { useBlueprints } from './useBlueprints'
import { batchBlueprintUnlocks } from './blueprintUnlock'
import { dnaTextRefusal, draftPrice, seedWorkHolds, type SeedDraft } from '../lib/seeds/plant'
import { MineCancelled } from '../lib/avatarWorker'
import { cancelMining, isMining, plantedTemplate, seedDraftName } from './plantSeed'
import { dnaResolver } from '../lib/seeds/seedSources'
import { seedSnapOffered } from '../lib/seeds/orientation'
import { seedItemOf } from '../lib/seeds/seedItem'
import { SEALED_KIND, freshSealedD, isSealedRef, refOf, rememberSealed, utf8Bytes, retractSealed, sealedChanges, sealedEventOf, sealedItemOf, sealedRefParts, sealedTemplate, sendBagWithSealed, type OutgoingSealed } from '../lib/sealed'
import { loadLedger, retractionTemplate, type Ledger } from '../lib/published'
import { sealedAsPiece } from '../lib/partForm'
import { audioInnerTemplate, deployFadeEnd, fadeAt, sphereTags, type AudioItem } from '../lib/audioItem'
import { resealCopy } from '../lib/audioFile'
import { movableIntoRoom, openWithSecret, openWithSigner, openerFor, placeOf as eventPlace, plaintextWithSecret, readContents, resealWithout, rhythmWithSecret, revealedIn, sealEntries, sealedInside, sealerOf, sealsLooksFor, type ChestEntry, type OpeningKey } from '../lib/chests'
import { carryOpened, openedByHand, openedVersion, restoreOpened } from './useOpenedChests'
import { carryClosed, closeArriving, closedByMe, closedDoorIds, closedSignature, closedVersion } from './closedDoors'
import { hiderKeys, madeKeys, openingKeys, placeOf, type HeldItem, type HeldPlace, type InChest } from '../lib/inventory'
import { lookupLock, startKeyring } from './useKeyring'
import { keptMelody, melodyKeys } from './melodyKept'
import { lockStays, makeMelodyLock, melodySealing, melodyWords, tuneStays, type Tune } from './melodySeal'
import { lockOfHex } from '../lib/locks'
import type { MelodyAsk } from '../lib/melody/format'
import { isRhythm, rhythmEntry } from '../lib/melody/rhythm'
import { useInventory } from './useInventory'
import { useShardFolders } from './useShardFolders'
import { creditOf, useWorkshop } from './useWorkshop'
import { deletionFilters, isDeleted, type Credit, type FeedObject } from 'sno-core/feed'
import { BAG_SAFE_BYTES, bagSizeRefusal, signedBytes } from '../lib/bagSize'
import { addsEntries, bagBytes, heldBy, planUnderCap, referenceFor, sealFor, withReferences, type FitCandidate } from '../lib/bagFit'
import { ROOM_BAG_SETTINGS, inRoom, innermostRoomAt, newDoorSecret, roomDoorAt, roomEntries, roomKey, roomKeyOf, roomLookupId, roomOf, type OwnDoor } from '../lib/doors'
import { commitDoorSecret, doorSecret, keepDoorSecret } from './doorSecrets'
import { onSite } from './onSite'
import { entriesIn, isListed, noteStored, onHiddenChange, reloadLocalView, saveRows, saveRowsResult, UNCLAIMED, type SaveResult, type SaveTrouble } from './hiddenStorage'
import { builtInLook, builtInLookTags, doorHeightOf, drawnLookPayload, isDoor, isUnreadLook, keptInChest, lookOf, lookTags, lookTagsOf, posedLook, posedWrapper, setSealedLookFetch, wireLook, wireOpenLook, type LookName, type LookPose } from '../lib/looks'
import { CHEST_LOOK_NOT_SENT_MOVE, inlineKeyLook, keyLookTag, KEY_LOOK_NOT_BROADCAST, KEY_LOOK_NOT_FETCHED, KEY_LOOK_NOT_SENT, KEY_LOOK_NOT_SENT_MOVE, openSealedLookPayload, sealKeyLook, sealLookTags, sealedLookAddresses, sealedLookLimit } from '../lib/sealedLooks'
import { dropPiece, forgetPieceKeys, notePieceKey, primePiece, notePieceKeys, pieceAddresses, setLocalPieces } from '../lib/pieceKeys'
import { carryPiecesInline, openOnePiece, pieceRefusal, planPieces, planPiecesNow, sealedPiecesOf, type PlannedPiece } from '../lib/pieces'
import { useCeremony } from './useCeremony'
import { useToast } from './useToast'
import type { ShardModel } from 'sno-core/shards'
import type { Plane } from 'cyberspace-core'
import { shardDeployPoint, type Position } from '../lib/space'
import { buildAt, buildCursorOf, buildPlane, buildStepOf } from '../lib/buildCursor'
import type { NearbyReturn } from '../lib/nearbyReturn'
import { turnForDeploy, type Turns } from '../lib/turn'
import { originIsCorner } from '../lib/shardOrigin'
import { SECTOR_HINT, alignedBase, hintFits, type HintHeights } from '../lib/hint'
import { hidesThing, type Muted } from '../lib/muteList'
import { useMutes } from './useMutes'
import { asShown, hintPrefsOf, loadHintPrefs, saveHintPrefs, withHintPrefs } from './deployHintPrefs'
import { CONSTRAIN_DEFAULT, authoredConstrain, authoredConstrainOf, withAuthoredConstrain, withConstrain, type Constrain } from '../lib/walkConstrain'
import { hideWholeRefusal } from '../lib/shardFullness'
import { kvGet, kvSet } from '../lib/kvStore'
import { useWellSpot } from './wellTakes'

/** A workshop model's WALK setting as it publishes, by id; the default for one that never chose or is not there (DECK-0003 §1.12). */
function constrainOfId(shardId: string): Constrain {
  const m = useWorkshop.getState().shards.find((s) => s.id === shardId)
  return m ? authoredConstrainOf(m) : CONSTRAIN_DEFAULT
}

/** The WALK setting a signed shard carries in its payload as it publishes; the default when it carries none or cannot be read. */
function constrainOfSigned(ev: Pick<NostrEvent, 'content'>): Constrain {
  try { return authoredConstrain((JSON.parse(ev.content) as { constrain?: unknown }).constrain) } catch { return CONSTRAIN_DEFAULT }
}

/** One item this device hid. Its identity is its inner event id. */
export interface MyDeployment {
  /** The item's stable identity: its signed inner event id. */
  eventId: string
  /**
   * The inner event, so the region bag can be rebuilt from here: signed, or
   * for a message a rumor with no `sig` (lib/hidden.ts rumorOf). For a shard
   * hidden by reference it is the signed kind 33331 object, which is what
   * `broadcast` republishes beside the bag.
   */
  inner: Rumor
  /** Set when the item is hidden by reference: the entry the bag carries instead of `inner` (spec §7.6). */
  ref?: Reference
  /**
   * Set when the item stands in a sealed entry (kind 33335, spec §7.6 Sealed
   * entries): the `a` reference its bag carries instead of `inner`, and the
   * signed sealed entry, kept so BROADCAST can put it out again and a rewrite
   * that stops naming it can retract it. `inner` is still the item itself,
   * with its own id, lineage and place: everything about the row is as if it
   * stood inline, except where its bag stores it. Never with `ref`.
   */
  sealedRef?: Reference
  sealedEvent?: NostrEvent
  /**
   * The lineage of an inline shard that went by reference because its bag
   * could not hold it inline (lib/bagFit.ts): the first version's id its
   * comments and reactions name (lib/hidden.ts itemLineage). The object has
   * an address of its own, which comments made from now name; this keeps the
   * earlier ones under it too (owner ruling, 2026-10-16: comments survive
   * EDIT). Only on this device's row: the reference says nothing of it.
   */
  lineage?: string
  /** The envelope currently holding it; changes when the bag is rewritten. */
  bagId: string
  /**
   * The created_at of the version of its bag that last held it, as written
   * here or read from the relays: only a newer version that no longer holds
   * it says it is gone (pruneGoneRows). The bag clock runs ahead of the wall
   * clock after quick hides (nextBagAt), so `createdAt` cannot say this.
   * Absent on rows from before it was kept: such a row is never marked gone.
   */
  bagAt?: number
  /**
   * GONE FROM ITS BAG: a version of its bag newer than the one that last held
   * it (this created_at) no longer holds it. Moved or removed from another
   * device, or dropped by another device's stale rewrite: the two cannot be
   * told apart, so it is kept, never written back into its bag (where a stale
   * device would bring a moved copy back), and its owner chooses: HIDE AGAIN
   * or FORGET (arkinox's ruling, review 3 of #595). A later version that
   * holds it again clears it. Never on a door, which goes as it always did.
   */
  goneFrom?: number
  type: HiddenType
  shard?: ShardModel
  text?: string
  key?: KeyItem
  chest?: ChestItem
  audio?: AudioItem
  /** A blueprint card (DECK-0010 §7): the creator's record it carries. */
  blueprint?: BlueprintItem
  at: { x: string; y: string; z: string }
  plane: Plane
  height: number
  lookupId: string
  keyHex: string
  relays: string[]
  createdAt: number
  published: boolean
  /**
   * The settings of the bag this item is in, as last written from here or
   * read from the relay: the same for every item in the region. Absent on a
   * deployment saved before bags had settings, which is DEFAULT_BAG_SETTINGS,
   * exactly what those bags carried.
   */
  bag?: BagSettings
  /**
   * A reference shard whose failed EDIT could not be put back: the old object
   * signed again, which the relays must take before the old place opens again.
   * Published first by the next EDIT, DELETE or BROADCAST of this row
   * (review of #369).
   */
  putBack?: NostrEvent
  /**
   * For a chest: what it holds, as sealed (signed events and rumors), kept
   * on the device that sealed it, so EDIT and ADD can seal it again without
   * the key it is locked to. Never published. Absent on a chest from before,
   * or claimed from another device: EDIT and ADD then open it first.
   */
  sealed?: BagEntry[]
  /**
   * Set when it is hidden in a room (DECK-0004 §3.7.4): the door whose room
   * it stands in. `lookupId` and `keyHex` are then the room bag's and the room
   * key, `height` the room's, and `bag` ROOM_BAG_SETTINGS.
   */
  room?: { doorId: string }
  /**
   * A door of a rotation (§3.7.7) that no relay took: what the rotation still owes.
   * The rooms to retract, which stay until every door has left them, and the door
   * this one replaced, which must not go back in a bag beside it. EDIT rotates again.
   */
  rotating?: Array<{ lookupId: string; bagId: string | null; doorId: string }>
  /**
   * For a chest or a door hidden while LOCAL: its sealed looks (DECK-0004 §3.6),
   * each its own kind 33331 hidden object sealed with this row's bag key, as
   * signed here and sent nowhere yet. Kept so BROADCAST puts them out before the
   * bag that names the chest, as it does a shard hidden by reference, and so
   * this device draws them meanwhile (fetchLookObject). Absent once LIVE, on a
   * chest whose looks ride in its tags, and on one learned from the relays.
   */
  lookObjects?: NostrEvent[]
  /**
   * A split build's SEALED PIECES (lib/pieces.ts): the addresses of the hidden
   * objects this shard places that were sealed for it with this row's bag key,
   * at any depth. What a DELETE retracts once no bag names the shard (checked
   * against the relays first: only a hidden object that opens with this key is
   * ever taken down). Absent on a shard that places none, and on a row learned
   * from the relays, whose pieces are found from its refs.
   */
  pieces?: string[]
  /**
   * The pieces as signed here and sent nowhere yet (a hide while LOCAL): BROADCAST
   * puts them out before the bag that names the shard, and this device draws
   * them meanwhile (lib/pieceKeys.ts setLocalPieces). Absent once LIVE.
   */
  pieceObjects?: NostrEvent[]
}

/** Something placed in the world, ready to draw. */
export interface WorldItem {
  key: string
  type: HiddenType
  at: Position
  plane: Plane
  height: number
  mine: boolean
  author?: string
  shard?: ShardModel
  text?: string
  /** The key item, for a key (`key` above is the world item's own id). */
  keyItem?: KeyItem
  chest?: ChestItem
  /** Hidden audio (DECK-0007): its file, key and how it is heard. */
  audio?: AudioItem
  /** A blueprint card (DECK-0010 §7): the creator's record. Its placer ("left here by") is `author`. */
  blueprint?: BlueprintItem
  createdAt?: number
  /** The bag's lookup id, for anything addressed to the bag (comments). */
  lookupId?: string
  /** The bag's event id, for the inventory's record of where a thing was found. */
  bagId?: string
  /** The key that opened its bag, which seals its comments: the region key, or in a room the room key (lib/comments CommentSubject). */
  bagKeyHex?: string
  /** For an item hidden by reference: the event comments answer (lib/comments ItemTarget). */
  target?: ItemTarget
  /**
   * What comments and reactions name an inline item by: its first version's
   * id, which EDIT carries forward (lib/hidden.ts itemLineage). Absent for an
   * item hidden by reference, whose object's address does that.
   */
  lineage?: string
  /** The chest this was revealed from, when it came out of one: its hider takes it out with removeFromChest, not DELETE. */
  chestId?: string
  /**
   * The event itself: the inner item, or for a LIVE LINK the public object
   * (the modal's event data). A message's is a rumor with no `sig`, and the
   * event data shows none (EventData eventJson).
   */
  event?: NostrEvent
}

/**
 * Whether the mute list hides a thing in the world: by the bag's signer, the
 * object a LIVE LINK places, or the author a chest's entry claims, or by its
 * own id or the lineage a moved item keeps. Never one of yours.
 */
/**
 * A refusal deploy() asks first, set from outside this store (store/mainPlace.ts: MAIN looking back along your chain
 * comes back to the latest and sends nothing). True when it took the press, so nothing is signed or sent.
 */
let deployHeld: (() => boolean) | null = null
/** Set the refusal deploy() asks first (deployHeld). */
export function holdDeployWhen(held: (() => boolean) | null): void {
  deployHeld = held
}

/**
 * A placement deploy() hands to somewhere else first, set from outside this store (store/wellShardTurn.ts: a shard
 * lined up while the cross is on a gravity well's surface, `?wellbuild=1`, goes into the well's cell, kept on this
 * device). True when it took the press, so nothing is signed or sent.
 */
let deployTaken: (() => boolean) | null = null
/** Set where deploy() hands a placement first (deployTaken). */
export function takeDeployWhen(take: (() => boolean) | null): void {
  deployTaken = take
}

export function worldItemHidden(w: Pick<WorldItem, 'mine' | 'author' | 'event' | 'target' | 'key' | 'lineage'>, muted: Muted, me: string): boolean {
  return hidesThing(muted, muteSubject(w), me)
}

/** What the mute list is asked about a world item: who holds and made it, and every id it goes by. Kept with its sound, so a mute stops it (useHiddenAudio). */
export function muteSubject(w: Pick<WorldItem, 'mine' | 'author' | 'event' | 'target' | 'key' | 'lineage'>): { authors: (string | undefined)[]; ids: (string | undefined)[]; mine: boolean } {
  return { authors: [w.author, w.event?.pubkey, w.target?.pubkey], ids: [w.key, w.lineage, w.event?.id], mine: w.mine }
}

/** The same for a find as the scan keeps it (`discovered`), for the lists that read those directly. */
export function findHidden(h: Pick<Hidden, 'author' | 'inner' | 'ref' | 'eventId'>, muted: Muted, me: string): boolean {
  return hidesThing(muted, { authors: [h.author, h.inner?.pubkey], ids: [h.eventId, lineageOf(h.inner, h.ref).lineage, h.inner?.id] }, me)
}

/** Why a LIVE LINK was not hidden: its author protected it (NIP-70), so only they may republish it. */
export const LINK_PROTECTED = 'Protected by its author: it can only be placed as a copy.'
/** Why a LIVE LINK was not hidden: its author deleted it (NIP-09). */
export const LINK_DELETED = 'Its author deleted this object.'

/** An event its author protected (NIP-70, the `-` tag): only they may republish it. */
export function isProtected(o: { event: { tags: string[][] } }): boolean {
  return o.event.tags.some((t) => t[0] === '-')
}

/** Whether the object's author deleted it, as the relays you use answer (NIP-09; one tag filter per read). */
async function authorDeleted(o: { pubkey: string; address: string; id: string; createdAt: number }): Promise<boolean> {
  try {
    const found = (await Promise.all(deletionFilters([o]).map((f) => query({ ...f })))).flat()
    return isDeleted(o, found)
  } catch {
    return false
  }
}

/**
 * A chest's sealed look (DECK-0004 §3.6), fetched: one of your own signed here
 * first (a row's lookObjects: a chest hidden while LOCAL has sent nothing yet),
 * else as a bag's references are, batched, from your relays only, a hint
 * honoured only when it is one of them.
 */
async function fetchLookObject(ref: string[]): Promise<NostrEvent | null> {
  for (const d of useShards.getState().mine) {
    for (const o of d.lookObjects ?? []) if (`${o.kind}:${o.pubkey}:${o.tags.find((t) => t[0] === 'd')?.[1] ?? ''}` === ref[1]) return o
  }
  return resolveReference(ref)
}
setSealedLookFetch(fetchLookObject)

/** The address a sealed look (or any addressable object) answers to: kind:pubkey:d. */
const lookAddressOf = (o: NostrEvent): string => `${o.kind}:${o.pubkey}:${o.tags.find((t) => t[0] === 'd')?.[1] ?? ''}`

/**
 * A sealed look of `owner`'s that one of your rows still carries (signed while LOCAL, never sent), by address, as
 * fetchLookObject finds it first: what a MOVE or a PLACE from ITEMS into the same bag must carry onto its new row, or
 * the only copy is lost and the bag names what no relay has (review of #1325).
 */
function ownLookObject(address: string, owner: string): NostrEvent | null {
  for (const d of useShards.getState().mine) {
    for (const o of d.lookObjects ?? []) if (o.pubkey === owner && lookAddressOf(o) === address) return o
  }
  return null
}

/** Sealed looks sent this page (by event id): a LIVE bag write and BROADCAST send each once. */
const looksSent = new Set<string>()

/** The words when a LIVE write of a bag cannot send a sealed look one of its LOCAL rows names. */
const LOCAL_LOOK_NOT_SENT = 'No relay took a model this bag names. Nothing was sent. Try again when one is reachable.'

/**
 * Your workshop's shard at an address of yours, as a hide seals it (OPAQUE where
 * its author never chose, DECK-0003 §1.12), or undefined: not yours, not here,
 * empty, published under your key and unedited (a link), or published under another key (store/localObjects.ts localObject, the
 * same rules; read here so the store does not load the drawing code).
 */
function workshopPiece(address: string, me: string, ledger: Ledger): Record<string, unknown> | undefined {
  const a = parseAddress(address)
  if (!a || a.kind !== OBJECT_KIND || a.pubkey !== me) return undefined
  const s = useWorkshop.getState().shards.find((x) => x.id === a.d)
  // Published under your key and unedited since, it stays a plain link to the
  // public object, which every finder fetches (owner, 2026-11-22); edited since,
  // the public one is stale and the hide seals the workshop's. The rule the
  // workshop's LINK and SEALED marks show (lib/partForm.ts sealedAsPiece).
  if (!s || !sealedAsPiece(s, ledger, me)) return undefined
  return toPayload(withAuthoredConstrain(s)) as unknown as Record<string, unknown>
}

/**
 * A shard as a chest carries it: the pieces it places from your workshop inside
 * it, in its objects table (lib/pieces.ts carriedInline), sealed with the chest.
 * What the composer measures and what PUT IN CHEST and SEAL write.
 */
export function chestModelOf(model: ShardModel, me: string | null | undefined): ShardModel {
  if (!me) return model
  const ledger = loadLedger()
  return carryPiecesInline(model, me, (address) => workshopPiece(address, me, ledger))
}

/**
 * A blueprint's prize as SEAL writes it: carried as a chest carries it
 * (chestModelOf), and how many pieces under your key it still places that it
 * neither carries nor you published (no workshop shard to carry, no public
 * object to fetch). A finder gets the rest; the tool says so and seals anyway.
 * A ref with a relay hint is a live link, and anyone else's object is theirs:
 * neither is counted.
 */
export function prizeModelOf(model: ShardModel, me: string | null | undefined): { model: ShardModel; missing: number } {
  const carried = chestModelOf(model, me)
  if (!me) return { model: carried, missing: 0 }
  const ledger = loadLedger()
  const table = (carried.objects ?? {}) as Record<string, unknown>
  const holders: unknown[] = [carried.refs, ...Object.values(table).map((p) => (p && typeof p === 'object' ? (p as { refs?: unknown }).refs : undefined))]
  const gone = new Set<string>()
  for (const refs of holders) {
    if (!Array.isArray(refs)) continue
    for (const r of refs) {
      if (!Array.isArray(r) || r[0] !== 'a' || typeof r[1] !== 'string' || (typeof r[2] === 'string' && r[2].length > 0)) continue
      if (Object.prototype.hasOwnProperty.call(table, r[1])) continue
      const a = parseAddress(r[1])
      if (a && a.kind === OBJECT_KIND && a.pubkey === me && ledger[a.d]?.pubkey !== me) gone.add(r[1])
    }
  }
  return { model: carried, missing: gone.size }
}

/**
 * Why a shard cannot go in a chest as it carries its pieces, or null: the
 * format refuses it, or, carried inline, it is too large for one event (a
 * split build exists because its whole was too big for one).
 */
export function chestShardRefusal(carried: ShardModel, template: EventTemplate): string | null {
  const refusal = shardRefusal(carried)
  if (refusal) return refusal
  const bytes = signedBytes(template)
  return bytes > BAG_SAFE_BYTES ? `${carried.name} is too big to carry inside a chest with its parts (${bytes.toLocaleString('en-US')} of ${BAG_SAFE_BYTES.toLocaleString('en-US')} bytes). Hide it on its own instead.` : null
}

/** A piece of a split build signed here and not sent yet (a row's pieceObjects), by its address. */
function unsentPiece(address: string): NostrEvent | undefined {
  for (const d of useShards.getState().mine) {
    for (const o of d.pieceObjects ?? []) if (`${o.kind}:${o.pubkey}:${o.tags.find((t) => t[0] === 'd')?.[1] ?? ''}` === address) return o
  }
  return undefined
}
setLocalPieces(unsentPiece)

/**
 * A hidden object of yours by its address: one signed here and not sent yet (a
 * chest's look or a split build's piece), else from your relays, as a bag's
 * references are. What a move opens pieces with, and a DELETE checks first.
 */
async function fetchHiddenObject(ref: string[]): Promise<NostrEvent | null> {
  return unsentPiece(ref[1]) ?? fetchLookObject(ref)
}

/**
 * Put a signed event on your relays, each on its own, and answer with the
 * first that took it, as soon as one does: a silent relay is not waited on.
 * Null when none takes it.
 */
function republish(event: NostrEvent): Promise<string | null> {
  const urls = relaySet()
  if (urls.length === 0) return Promise.resolve(null)
  return new Promise((resolve) => {
    let left = urls.length
    let done = false
    for (const url of urls) {
      void publishMany([url], event).then((r) => r.ok, () => false).then((ok) => {
        left -= 1
        if (ok && !done) { done = true; resolve(url) } else if (left === 0 && !done) resolve(null)
      })
    }
  })
}

/**
 * Copy on pick (arkinox's ruling, 2026-10-08): the author's object is put on
 * your relays the moment LIVE LINK is picked, not when the bag goes out, so
 * the object and the bag do not reach a watching relay seconds apart and
 * pair the object with the bag. One background copy per event, remembered:
 * the deploy takes its relay as the hint and does not copy again. Only while
 * LIVE: LOCAL sends nothing, and BROADCAST copies with the bag as before.
 */
interface LinkCopy { hint: string | null; deleted: boolean }
const linkCopies = new Map<string, Promise<LinkCopy>>()

/** The background copy of a LIVE LINK object to your relays: refused if its author deleted it, else the first relay that took it. */
function copyForLink(o: FeedObject): Promise<LinkCopy> {
  const held = linkCopies.get(o.id)
  if (held) return held
  const copy = (async (): Promise<LinkCopy> => {
    if (await authorDeleted(o)) return { hint: null, deleted: true }
    return { hint: await republish(o.event as NostrEvent), deleted: false }
  })()
  linkCopies.set(o.id, copy)
  // A copy that no relay took is not remembered: the deploy tries again.
  void copy.then((c) => { if (!c.hint && !c.deleted && linkCopies.get(o.id) === copy) linkCopies.delete(o.id) })
  return copy
}

/** Forget the remembered copies (for tests). */
export function forgetLinkCopies(): void {
  linkCopies.clear()
}

/** Why a LIVE LINK was not hidden: the author's object could not be put where finders look. */
export const LINK_REFUSED = "LIVE LINK needs the author's object on one of your relays, and none took it. Place it as a copy instead."

/**
 * A shard aimed from the chest composer (arkinox, 2026-10-10: "When I hid a
 * shard in the chest I never got to position it"): its inner event, signed
 * through the deploy bar at the place, size and pose it should have when the
 * chest opens, and the unit it went out at, for the composer's row. The seal
 * takes the event as it is instead of signing the model at the chest.
 */
export interface AimedShard {
  signed: NostrEvent
  unit: number
}

/** What the composer puts in a chest: signed at COMMIT, then sealed (B1 §3.1). */
export type ChestContent =
  | { kind: 'message'; text: string }
  /** One of your workshop models, carried inline; aimed, it is already signed where it should stand. */
  | { kind: 'shard'; shardId: string; aimed?: AimedShard }
  /**
   * An item (a keypair): one forged here with the full forge (FORGE NEW), or
   * with `copy`, one from your ITEMS that you made (FROM MY ITEMS; arkinox,
   * 2026-11-09: "id like to customize the items I place"). A copy is the
   * same key, sealed as PLACE from ITEMS places it (copyTemplateAt): its
   * keypair, secret and every tag. Neither is held until it is taken out
   * (arkinox, 2026-11-06).
   */
  /** `keyHex`: for a copy from ITEMS, the key of the bag it stood in, which opens its sealed look to carry it inline (lib/sealedLooks.ts inlineKeyLook). */
  | { kind: 'key'; key: KeyItem; copy?: NostrEvent; keyHex?: string; copyLooks?: NostrEvent[] }
  /** Hidden audio, its file already encrypted and uploaded (AudioCompose): sealed in at the chest's place. */
  | { kind: 'audio'; audio: AudioItem }
  /**
   * A blueprint card (DECK-0010 §7.3): a copy of a blueprint you hold, its
   * creator's record unchanged, signed by you at the chest's place. A chest
   * that holds one stays on this device until blueprints go live
   * (BLUEPRINT_RELAY_READY).
   */
  | { kind: 'blueprint'; card: BlueprintCard }
  /**
   * Something already sealed in a chest of yours, kept as it is when EDIT or
   * ADD seals the chest again (its event, signed or a rumor, untouched), with
   * the words its row shows.
   */
  | { kind: 'sealed'; entry: BagEntry; label: string; type: HiddenType }

/** What a chest is sealed to, and how the composer named it. */
export interface ChestLock {
  pubkey: string
  /** For the bar and the ghost: the key's name, or "a person". */
  label: string
  /** A region's, a room's or a melody's lock (DECK-0004 §3.8), not an item's or a person's; absent for those. */
  kind?: 'region' | 'room' | 'melody'
  /** How REGION picked it, so the composer comes back to the same choice. */
  region?: RegionChoice
  /** Which room key ROOM picked: its room bag's `d`. */
  room?: { lookupId: string }
  /**
   * MELODY's new tune. Its lock is made with the place it is sealed at, which
   * is known only then, so `pubkey` is empty until the seal makes it (readyLock).
   * Absent on a melody lock that stands already and is kept as it is.
   */
  melody?: Tune
}

/** A region lock as the LOCK block picked it: around the chest, around you, or a key from your keyring, and its height. */
export interface RegionChoice {
  from: 'chest' | 'me' | 'keyring'
  height: number
  lookupId?: string
}

/**
 * A chest as the composer hands it over, before anything is sealed. The lock
 * is null only while drafting: a shard can be aimed before the lock is
 * chosen, and the composer comes back to the draft as it was. PLACE CHEST
 * needs the lock (startDeployChest).
 */
export interface ChestDraft {
  name: string
  lock: ChestLock | null
  requires: string
  contents: ChestContent[]
}

/**
 * The model a chest or a door wears, chosen on the hide bar's model row
 * (chest and door design, D2, D3): a built-in, one of your workshop models
 * carried inline as a copy (MINE), or an object from the Shard Feed placed
 * by a one-part wrapper that follows its author's edits (FEED; DECK-0004
 * §3.6, "a look whose only content is one part placing it").
 */
export type LookChoice =
  | { from: 'builtin'; name: LookName }
  | { from: 'mine'; shardId: string }
  | { from: 'feed'; object: FeedObject }
  /** The look a hidden chest already wears, kept by MOVE: posed again from where it stands. `stood` is its tags as they were, and the pose they were in: while that is not changed, they are what goes out. */
  | { from: 'model'; closed: ShardModel; open: ShardModel | null; stood?: { tags: string[][]; unit: number; constrain: LookPose['constrain'] } }
  /** A look this client will not read (over MAX_LOOK_BYTES, or failing the format), kept by MOVE exactly as it is, never swapped for a built-in. */
  | { from: 'kept'; tags: string[][] }

/** What a chest wears when nothing else is chosen. */
export const DEFAULT_CHEST_LOOK: LookChoice = { from: 'builtin', name: 'treasure' }
/** What a door wears when nothing else is chosen (D2). */
export const DEFAULT_DOOR_LOOK: LookChoice = { from: 'builtin', name: 'door' }

/**
 * A feed object as a look: a model with no geometry of its own and one part
 * placing the object by its address at its origin, so it can be turned and
 * scaled and still follows its author's edits (§3.6). Scaled by the part's
 * step, since a placed object is drawn at its own unit plus the step
 * (DECK-0003 §1.10).
 */
export function feedWrapper(object: FeedObject, unit: number = object.shard.unit): ShardModel {
  const relay = object.seen?.[0]
  return {
    id: `look:${object.address}`, name: object.shard.name, unit, extent: object.shard.extent, mode: 'solid',
    vertices: [], faces: [], up: false, spin: 0, updatedAt: 0,
    refs: [relay ? ['a', object.address, relay] : ['a', object.address]],
    parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: unit - object.shard.unit }],
    // The look is drawn from where the object says it is drawn from (DECK-0003 §1.21): a placed part ignores its own field,
    // so the wrapper carries it.
    ...(originIsCorner(object.shard) ? { extra: { origin: 'corner' } } : {}),
  }
}

/** The closed model a choice wears, unposed: what the ghost shows and SCALE starts from. Null when a MINE model is gone. */
export function lookModelOf(choice: LookChoice): ShardModel | null {
  if (choice.from === 'builtin') return builtInLook(choice.name).closed
  if (choice.from === 'feed') return feedWrapper(choice.object)
  if (choice.from === 'model') return choice.closed
  if (choice.from === 'kept') return null
  return useWorkshop.getState().shards.find((s) => s.id === choice.shardId) ?? null
}

/**
 * A choice as its `look` tags, posed by the hide bar: a built-in closed and
 * open, a MINE model or a FEED wrapper closed alone (§3.6: with no open look
 * an opened chest keeps its closed look, an opened door is not drawn).
 * A MINE model, or a look MOVE keeps, may be larger than a tag carries: the
 * deploy seals it as its own event once the bag's key is known (lib/sealedLooks.ts
 * sealLookTags). Throws with lib/looks.ts lookRefusal's words when a look is over
 * the size limit, and when a MINE model is no longer in the workshop.
 */
export function lookTagsFor(choice: LookChoice, pose: LookPose): string[][] {
  if (choice.from === 'builtin') return builtInLookTags(choice.name, pose)
  if (choice.from === 'feed') return lookTags(posedWrapper(feedWrapper(choice.object, pose.unit), pose), null)
  if (choice.from === 'kept') return choice.tags.map((t) => [...t])
  // A custom look over what a tag carries goes as a sealed look (lib/sealedLooks.ts), up to the size limit of its own event.
  // The open look turns as the closed one does, by the closed one's origin (lib/looks.ts lookCorner).
  // Moved as it stood: its own tags, not this client's rewriting of them, which would lose what a newer one put inside.
  if (choice.from === 'model' && choice.stood && pose.unit === choice.stood.unit && pose.constrain === choice.stood.constrain && pose.turn.every((q) => q === 0)) return choice.stood.tags.map((t) => [...t])
  if (choice.from === 'model') return lookTags(wireLook(choice.closed, pose), choice.open ? wireOpenLook(choice.open, pose, originIsCorner(choice.closed)) : null, sealedLookLimit())
  const model = useWorkshop.getState().shards.find((s) => s.id === choice.shardId)
  if (!model) throw new Error('That model is no longer in your workshop.')
  return lookTags(posedLook(model, pose), null, sealedLookLimit())
}

/** Whether any shard in the draft has been aimed: the chest's height then follows them (DeployBar). */
export function hasAimed(draft: Pick<ChestDraft, 'contents'>): boolean {
  return draft.contents.some((c) => c.kind === 'shard' && !!c.aimed)
}

/** The aimed shards of a draft, by their index in the contents. */
export function aimedOf(draft: Pick<ChestDraft, 'contents'>): Array<{ index: number; aimed: AimedShard }> {
  const out: Array<{ index: number; aimed: AimedShard }> = []
  draft.contents.forEach((c, index) => { if (c.kind === 'shard' && c.aimed) out.push({ index, aimed: c.aimed }) })
  return out
}

/** What a deploy is placing, before it lands. */
export type DeployPending =
  /**
   * One of your models (`shardId`), or an object from the Shard Feed
   * (`object`, with `shardId` its address). From the feed it goes out as a
   * credited copy, or with LIVE LINK by reference to the author's object.
   * With `intoChest` it is a model aimed from the chest composer: the deploy
   * signs it where it stands and hands the chest back with it inside, and
   * hides nothing (no key, no bag, no relay). The chest rides along so CANCEL
   * and BUILD mode ending both have it to give back.
   *
   * With `edit` it is a shard already hidden from here (`eventId`, among
   * `mine`), being moved: the deploy hides it at the cursor and takes the old
   * one out of its bag, and the new one keeps the old one's identity
   * (lib/hidden.ts itemLineage), so its comments and reactions stay with it
   * (arkinox, 2026-10-16). `shardId` is then that event id.
   *
   * `from` 'workshop': DEPLOY on the bench started it, and CANCEL goes back
   * to the bench (arkinox, 2026-10-16), not to BUILD mode.
   */
  | { type: 'shard'; shardId: string; object?: FeedObject; intoChest?: { draft: ChestDraft; contentIndex: number }; edit?: { eventId: string }; from?: 'workshop' }
  /**
   * With `move` (here and on a key and hidden audio) it is one already
   * hidden from here (`eventId`, among `mine`), being moved (MOVE on its
   * card or its DEPLOYED row): the same item at a new place, every tag and
   * its content as they were, carrying its first version's id as `d`
   * (lib/hidden.ts movedTemplate), so its reactions, mutes, once-triggers
   * and notifications follow it as an EDIT's do.
   */
  /**
   * `cashu`: lined up from HIDE CASHU (hud/CashuCompose.tsx), so a placement stood down hands its text back to that
   * composer's draft (useBuilder `cashuDraft`), not MESSAGE's. It is never published: the event is built from `text`
   * alone, so it is the message MESSAGE would publish for the same text.
   */
  | { type: 'message'; text: string; move?: { eventId: string }; copy?: NostrEvent; cashu?: true }
  /**
   * A key forged in the composer: the keypair is made there, so its public key can be shown and sealed to before it is hidden.
   *
   * With `copy` (here and on a message) it is PLACE on an ITEMS row of your
   * own make (arkinox, 2026-11-06: "place the same item again easily once its
   * in my inventory ... just a new instance"): a new instance of that event at
   * the build cursor, its kind, content and every tag as they were, newer,
   * with no lineage (copyTemplateAt). A key's copy is the same key: its
   * keypair and secret, as HIDE AGAIN's is.
   */
  /** `copyKeyHex`: for PLACE from ITEMS, the key of the bag the copy stood in, which opens its sealed look to seal it again here. */
  | { type: 'key'; key: KeyItem; move?: { eventId: string }; copy?: NostrEvent; copyKeyHex?: string; copyLooks?: NostrEvent[] }
  /**
   * A chest (chest and door design, R18: "placed first, then filled with
   * ADD"). `look`: what it wears (the hide bar's model row); absent, the
   * built-in TREASURE. SEAL A CHEST lines it up empty on the hide bar; PLACE
   * CHEST fixes where it lands (`spot`) and the chest modal fills it, then
   * seals and hides it there. With `move` it is a chest already hidden from
   * here, being moved (MOVE on its card): the same sealed chest, at a new
   * place, wearing its look posed again.
   *
   * With `door` it is a door (chest and door design, 4.2): placed the same
   * way, and sealed around one secret for its room rather than contents.
   */
  | ({ type: 'chest'; look?: LookChoice; spot?: { at: Position; plane: Plane }; move?: { eventId: string }; door?: true } & ChestDraft)
  /**
   * Hidden audio (DECK-0007): the file is encrypted and on Blossom already
   * (AudioCompose); the item is sealed as a rumor. With `reseal` it is PLACE
   * AGAIN's copy: the deploy seals the file again under a fresh key and
   * uploads it before it hides the item, so no two placements share a key.
   * `server` is the Blossom server the hider picked for the first upload,
   * where a copy goes too: a server may answer with a URL on another host.
   */
  | { type: 'audio'; audio: AudioItem; reseal?: true; server?: string; move?: { eventId: string } }
  /**
   * A seed (DECK-0008): one planting of a DNA at the build cursor. Its work
   * is mined at COMMIT, once its place, its time and its planted block are
   * fixed (lib/seeds/plant.ts), and its DNA goes to the relays first when it
   * is not there yet (free). `dna` is the signed DNA once there is one.
   */
  | { type: 'seed'; seed: SeedDraft }
  /**
   * A blueprint card (DECK-0010 §7.3, §7.5): a copy of a blueprint you hold,
   * made or found, left at the build cursor. The card is signed by you and
   * carries its creator's record unchanged, so the creator keeps the credit
   * and you are "left here by". Until blueprints go live it is placed LOCAL
   * only (BLUEPRINT_RELAY_READY, cardsStayLocal).
   */
  | { type: 'blueprint'; card: BlueprintCard }

/**
 * Whether a placement carries a blueprint card while cards stay on this
 * device (BLUEPRINT_RELAY_READY false): a card, or a chest with one inside.
 * Such a placement is written LOCAL even when the app is LIVE.
 */
export function cardsStayLocal(pending: DeployPending | null): boolean {
  if (BLUEPRINT_RELAY_READY || !pending) return false
  if (pending.type === 'blueprint') return true
  return pending.type === 'chest' && pending.contents.some((c) => c.kind === 'blueprint' || (c.kind === 'sealed' && c.type === 'blueprint'))
}

/** What the deploy bar says while a card stays on this device (cardsStayLocal). */
export const CARDS_LOCAL_NOTE = 'Kept on this device until blueprints go live.'

/** Why a card, or a chest holding one, cannot go where your things are already on the relays (until blueprints go live). */
export const CARDS_LIVE_BAG = 'You have things here on the relays, and blueprint cards stay on this device until blueprints go live. Leave it somewhere else.'

/** The same, in LOCAL once blueprints are live: the card would stay here while the bag it joins is on the relays. */
export const CARDS_LOCAL_BAG = 'You have things here on the relays. Switch to LIVE to leave it here, or leave it somewhere else.'

/** Whether a deploy places a blueprint card: a card, or a new chest holding one. */
export function carriesCard(pending: DeployPending | null): boolean {
  if (!pending) return false
  if (pending.type === 'blueprint') return true
  return pending.type === 'chest' && pending.contents.some((c) => c.kind === 'blueprint' || (c.kind === 'sealed' && c.type === 'blueprint'))
}

/**
 * Whether a bag of yours is on the relays: any of its rows (other than
 * `except`, one leaving it in this write) published and not gone.
 */
export function bagOnRelays(rows: readonly MyDeployment[], lookupId: string, except?: string): boolean {
  return rows.some((d) => d.lookupId === lookupId && d.eventId !== except && d.goneFrom === undefined && d.published)
}

/** A card's name as a bar or a chest row says it: its record's title. */
export function cardTitle(card: Pick<BlueprintCard, 'record'>): string {
  return readRecord(card.record)?.title ?? 'blueprint'
}

/**
 * Whether a deployment can be moved with EDIT: a shard of yours, inline or
 * hidden by reference as your own sealed object. A LIVE LINK names someone's
 * public object, which is not yours to reseal, and a key, a message or a chest
 * is not a shard.
 */
export function editable(d: Pick<MyDeployment, 'type' | 'shard' | 'ref' | 'inner'>, me: string): boolean {
  if (d.type !== 'shard' || !d.shard || d.inner.pubkey !== me) return false
  if (!d.ref) return true
  return d.inner.kind === OBJECT_KIND && d.inner.tags.some((t) => t[0] === 'encrypted') && dOf(d.inner) !== ''
}

/**
 * Whether MOVE can take a deployment of yours somewhere else (arkinox,
 * 2026-11-02: "need to be able to move placed items"): a shard by EDIT
 * (editable), a chest or a door by its own MOVE (a door only where this
 * device knows its secret, as its other actions need), and a key item, a
 * message or hidden audio carried inline and written by you. Something
 * revealed from a chest is part of that chest, not a bag entry, and never
 * has a row of its own here.
 */
export function movable(d: Pick<MyDeployment, 'type' | 'shard' | 'ref' | 'inner' | 'chest' | 'eventId' | 'key' | 'text' | 'audio' | 'goneFrom'>, me: string): boolean {
  if (!me || d.inner?.pubkey !== me || d.goneFrom !== undefined) return false
  if (d.type === 'shard') return editable(d, me)
  if (d.type === 'chest') return !!d.chest && (d.chest.door === undefined || !!doorSecret(me, d.eventId))
  if (d.ref) return false
  return d.type === 'key' ? !!d.key : d.type === 'message' ? d.text !== undefined : d.type === 'audio' ? !!d.audio : false
}

/** The deployment a pending MOVE of a key item, a message or hidden audio is moving, or null. */
export function itemMovingId(pending: DeployPending | null): string | null {
  return pending && (pending.type === 'key' || pending.type === 'message' || pending.type === 'audio') ? pending.move?.eventId ?? null : null
}

/**
 * Your shards a deploy placed, by the ref the lists file them under (hud
 * ShardFolders): a model, the models in a chest, or your own object from the
 * feed. A deploy that went through moves them to the top of every list of
 * your shards, inside their folders, as an edit does (arkinox, 2026-10-23).
 * An aim into a chest places nothing until the chest is hidden, and a move
 * (EDIT) is of a deployment, not of a model.
 */
export function deployedRefs(pending: DeployPending, me: string): string[] {
  if (pending.type === 'chest') return pending.contents.flatMap((c) => (c.kind === 'shard' ? [c.shardId] : []))
  if (pending.type !== 'shard' || pending.intoChest || pending.edit) return []
  if (pending.object) return pending.object.pubkey === me ? [pending.object.d] : []
  return [pending.shardId]
}

/** The event id of the deployment a pending EDIT is moving, or null. */
export function editingId(pending: DeployPending | null): string | null {
  return pending?.type === 'shard' ? pending.edit?.eventId ?? null : null
}

/** The deployment a pending deploy moves: a shard's EDIT, or a chest's MOVE. */
export function movingId(pending: DeployPending | null): string | null {
  return editingId(pending) ?? itemMovingId(pending) ?? (pending?.type === 'chest' ? pending.move?.eventId ?? null : null)
}

/** Whether a chest is still being placed on the hide bar: SEAL A CHEST's first step, before PLACE CHEST (R18). */
export function placingChest(pending: DeployPending | null): boolean {
  return pending?.type === 'chest' && !pending.spot && !pending.move
}

/** Whether a placed chest is being filled in its modal: the hide bar steps aside for it. */
export function fillingChest(pending: DeployPending | null): boolean {
  return pending?.type === 'chest' && !!pending.spot && !pending.move
}

/** Your doors as a placement asks about them: every door row signed by you, with its secret when this device knows it. */
export function ownDoors(mine: readonly MyDeployment[], me: string): OwnDoor[] {
  return mine.flatMap((d) => (d.type === 'chest' && d.chest?.door !== undefined && d.inner.pubkey === me
    ? [{ eventId: d.eventId, name: d.chest.name, at: positionOf(d), plane: d.plane, height: d.chest.door, secret: doorSecret(me, d.eventId) }]
    : []))
}

/** What refuses CONVERT TO DOOR, short enough for the card: how many things could not stand in the room. */
export function cantMove(n: number): string {
  return `${n} CAN'T MOVE`
}

/** A door's own height: what the ROOM HEIGHT row chose, never above the height it is hidden at; the hidden height until then. */
export function effectiveDoorHeight(chosen: number | null, hideHeight: number): number {
  return chosen === null ? hideHeight : Math.min(chosen, hideHeight)
}

/**
 * How deep a door is (R6, §3.7.6): 1 at the top level, one more for each room
 * it stands in. What its red cube's line count says.
 */
export function doorDepth(mine: readonly MyDeployment[], door: Pick<MyDeployment, 'eventId' | 'room'>): number {
  let depth = 1
  const seen = new Set([door.eventId])
  let at = door.room?.doorId
  while (at && !seen.has(at)) {
    seen.add(at)
    depth++
    at = mine.find((m) => m.eventId === at)?.room?.doorId
  }
  return depth
}

/** What stands behind a door of yours: the rows of its room, whichever of its doors they name. */
export function behindDoor(mine: readonly MyDeployment[], door: MyDeployment): MyDeployment[] {
  const ids = new Set([door.eventId, ...doorsBeside(mine, door).map((d) => d.eventId)])
  return mine.filter((m) => !!m.room && ids.has(m.room.doorId))
}

/** Everything behind a door, what stands behind the doors behind it included: what DELETE's count says (R12). */
export function behindDoorDeep(mine: readonly MyDeployment[], door: MyDeployment): MyDeployment[] {
  const out: MyDeployment[] = []
  const seen = new Set<string>([door.eventId])
  const walk = (d: MyDeployment): void => {
    for (const r of behindDoor(mine, d)) {
      if (seen.has(r.eventId)) continue
      seen.add(r.eventId)
      out.push(r)
      if (r.chest?.door !== undefined) walk(r)
    }
  }
  walk(door)
  return out
}

/** The other doors of your room (§3.7.5): the same signer, height and region. */
export function doorsBeside(mine: readonly MyDeployment[], door: MyDeployment): MyDeployment[] {
  const h = door.chest?.door
  if (h === undefined) return []
  const room = roomOf(positionOf(door), door.plane, h)
  return mine.filter((m) => m.eventId !== door.eventId && m.chest?.door === h && m.inner.pubkey === door.inner.pubkey && roomOf(positionOf(m), m.plane, h) === room)
}

/**
 * What you already hid in a door's room and did not seal behind it (R3), at
 * any height (arkinox, 2026-11-09: the list was "missing a lot of shards"; it
 * kept only what stood at the room's own height). Every placement of yours
 * whose point is inside the room's cube, in its plane: an ordinary one, or one
 * in a room this door stands in (the room around it), which SEAL moves one room
 * deeper. Never a door, never what is behind another door here.
 */
export function hereInRoom(mine: readonly MyDeployment[], door: MyDeployment): MyDeployment[] {
  const h = door.chest?.door
  if (h === undefined) return []
  const at = positionOf(door)
  // The rooms around this door, by every door each has (§3.7.5: a room of two doors files its rows under either).
  const around = new Set<string>()
  for (let id = door.room?.doorId; id && !around.has(id);) {
    const outer = mine.find((m) => m.eventId === id)
    around.add(id)
    if (!outer) break
    for (const d of doorsBeside(mine, outer)) around.add(d.eventId)
    id = outer.room?.doorId
  }
  // Never a row gone from its bag, or one whose old version waits to go back: neither stands where the row says.
  return mine.filter((m) => (!m.room || around.has(m.room.doorId)) && inItsBag(m) && !m.putBack && m.eventId !== door.eventId && m.chest?.door === undefined && m.plane === door.plane && inRoom(at, h, positionOf(m)))
}

/**
 * Where a placement left OUTSIDE a room goes when it would be at the room's
 * own height, inside the room's region, which is the public bag beside the
 * door (DECK-0004 §3.7.4; owner ruling 2026-11-30): one height up, or one
 * down at `ceiling` (the device's limit for a tap, discovery's reach for the
 * automatic height), or null when neither can be.
 */
export function outsideHeight(roomHeight: number, ceiling: number): number | null {
  if (roomHeight + 1 <= ceiling) return roomHeight + 1
  if (roomHeight - 1 >= 0) return roomHeight - 1
  return null
}

/** The height the hide bar's HEIGHT was set to: the one a room's height is used in place of while the placement joins that room. */
export function chosenHeight(s: Pick<ShardsState, 'deployHeight' | 'deployRoomSnap'>): number {
  return s.deployRoomSnap?.chosen ?? s.deployHeight
}

/**
 * The height of the room of a door being placed. Joining a room of yours, it
 * is what ROOM HEIGHT set, or else the height that was chosen to hide it at,
 * never the room's own (that would make it a second door of that room, R5).
 * Otherwise effectiveDoorHeight, as it always was.
 */
export function placedDoorHeight(s: Pick<ShardsState, 'deployHeight' | 'deployDoorHeight' | 'deployRoomSnap'>): number {
  return s.deployRoomSnap ? Math.min(s.deployDoorHeight ?? s.deployRoomSnap.chosen, s.deployHeight) : effectiveDoorHeight(s.deployDoorHeight, s.deployHeight)
}

/**
 * The rooms of yours this identity has CLOSEd, as roomOf says them: a door of
 * the room closed here (under the lock it has now), or the room standing behind
 * a closed door (closedRoomTest). Nothing joins one of these on its own.
 */
export function closedRooms(mine: readonly MyDeployment[], me: string): Set<string> {
  const out = new Set<string>()
  if (closedDoorIds(me).size === 0) return out
  const shut = closedRoomTest({ mine: [...mine], discovered: {} }, me)
  if (!shut) return out
  for (const d of mine) {
    const h = d.chest?.door
    if (h === undefined || d.inner.pubkey !== me) continue
    if (closedByMe(me, d.eventId, d.chest?.lockPubkey) || shut(d.eventId)) out.add(roomOf(positionOf(d), d.plane, h))
  }
  return out
}

/**
 * The room of yours a placement joins on its own, whatever height was chosen
 * (arkinox, 2026-11-09): the innermost whose cube holds the point and not left
 * out with the X. Every new placement of every kind; never an aim into a chest.
 * A MOVE or EDIT of something already placed keeps its own bag and height
 * unless SEAL IN ROOM asked (`deploySealMove`, review of #633); a door being
 * moved never, since it stays in its own room at its own height (R7). A room
 * you CLOSEd never takes anything on its own (review of #633). A door being
 * placed joins only a room higher than its own (§3.7.6 MUST); in any other it
 * is left out, at the chosen height, where one of the room's height is a
 * second door of that room (R5).
 */
export function autoRoomFor(s: Pick<ShardsState, 'mine' | 'pending' | 'deployLeaveOut' | 'deployDoorHeight' | 'deployHeight' | 'deployRoomSnap' | 'deploySealMove'>, me: string, at: Position, plane: number): OwnDoor | null {
  const p = s.pending
  if (!p || (p.type === 'shard' && p.intoChest)) return null
  if (p.type === 'chest' && p.move && s.mine.find((d) => d.eventId === p.move?.eventId)?.chest?.door !== undefined) return null
  if (movingId(p) !== null && !s.deploySealMove) return null
  const own = p.type === 'chest' && p.door && !p.move ? s.deployDoorHeight ?? chosenHeight(s) : null
  const left = new Set(s.deployLeaveOut)
  const closed = closedRooms(s.mine, me)
  return innermostRoomAt(ownDoors(s.mine, me), at, plane, (d) => {
    const room = roomOf(d.at, d.plane, d.height)
    return !left.has(room) && !closed.has(room) && (own === null || own < d.height)
  })
}

/**
 * The door a placement seals to, or null (chest and door design, R1, R2,
 * 4.3): yours, its room holding the point, hidden at exactly its height, and
 * not left out with the X. A door at the same height in the same room joins
 * the room rather than entering it (R5). An aim into a chest hides nothing.
 * The height is the room's whenever the point is in one (autoRoomFor).
 */
export function sealingDoor(s: Pick<ShardsState, 'mine' | 'pending' | 'deployLeaveOut' | 'deployDoorHeight'> & Partial<Pick<ShardsState, 'deployRoomSnap' | 'deploySealMove'>>, me: string, at: Position, plane: number, height: number): OwnDoor | null {
  const p = s.pending
  if (!p || (p.type === 'shard' && p.intoChest)) return null
  if (p.type === 'chest' && p.move) {
    // A door moves only inside its own room (R7), so it stays in the bag that
    // holds it: the outer room when it is nested, an ordinary bag when not.
    const moved = s.mine.find((d) => d.eventId === p.move?.eventId)
    if (moved?.chest?.door !== undefined) return moved.room ? ownDoors(s.mine, me).find((d) => d.eventId === moved.room?.doorId) ?? null : null
  }
  // A door of the room's own height joins that room (R5); a lower one goes
  // into it like anything else (R6, §3.7.6), its own room a smaller cube inside.
  if (p.type === 'chest' && p.door && !p.move && placedDoorHeight({ deployHeight: height, deployDoorHeight: s.deployDoorHeight, deployRoomSnap: s.deployRoomSnap ?? null }) === height) return null
  const d = roomDoorAt(ownDoors(s.mine, me), at, plane, height)
  if (!d || s.deployLeaveOut.includes(roomOf(d.at, d.plane, d.height))) return null
  // A MOVE or EDIT keeps its own bag (review of #633): the room it already stands in, or none, unless SEAL IN ROOM.
  const moving = movingId(p)
  if (moving !== null && !s.deploySealMove) {
    const was = s.mine.find((m) => m.eventId === moving)?.room?.doorId
    const door = s.mine.find((m) => m.eventId === d.eventId)
    return was && door && (was === door.eventId || doorsBeside(s.mine, door).some((b) => b.eventId === was)) ? d : null
  }
  return d
}

/**
 * Whether a placement of this lines the same thing up again (arkinox,
 * 2026-10-23: "after I place something, I'd actually like build to default
 * to that same object so I can place another one"). Each type says so here,
 * and a new type must too: the switch is exhaustive, so the compiler asks.
 *
 * - A shard repeats: a model, or a feed object as a copy or a LIVE LINK.
 *   What must be unique per placement is made fresh by every deploy (its
 *   signature and created_at, a large shard's object address, the region
 *   key and bag).
 * - A move (EDIT) does not: it moves one deployment, which then stands
 *   where it was put. Nor does an aim into a chest: it signs into the chest,
 *   which goes back to its composer.
 * - A message repeats, unless a cashu token is written in it: a bearer token
 *   hidden twice is the same money in two places, and only one finder
 *   could ever redeem it.
 * - A key does not: the item is its keypair, made once in the composer, and
 *   a second copy would hide the same secret twice, opening the same chests.
 * - A chest does not: its contents are signed and sealed once, and may hold
 *   keys forged inside, shards aimed at their own points, or cashu.
 * - Hidden audio repeats, each copy under its own key: againOf marks it
 *   `reseal`, and the deploy encrypts the file again with a fresh key and
 *   uploads that ciphertext (lib/audioFile resealCopy). A fresh item over
 *   the same key would let a finder of one placement read, by its hash and
 *   key, that another placement is the same sound.
 */
export function repeatable(pending: DeployPending): boolean {
  switch (pending.type) {
    case 'shard': return !pending.intoChest && !pending.edit
    // A coin or a nonfungible.cash claim link is a bearer thing: a copy would copy it (review of #615).
    case 'message': return !pending.move && findCashuToken(pending.text) === null && !hasNftLink(pending.text)
    case 'key': return false
    case 'chest': return false
    case 'audio': return !pending.move
    // Another planting of the same DNA: its own work, mined again.
    case 'seed': return true
    // Another copy of a public record: a card is no bearer thing (DECK-0010 §7.4).
    case 'blueprint': return true
    default: {
      const unknown: never = pending
      return unknown
    }
  }
}

/**
 * The same thing, lined up again after a placement. Only what the first
 * deploy began with is dropped: `from` 'workshop', since CANCEL on a copy
 * stands down where a placement leaves you (BUILD mode), not on the bench.
 */
function againOf(pending: DeployPending): DeployPending {
  // Its file is sealed again under a fresh key when the copy is placed (repeatable).
  if (pending.type === 'audio') return { type: 'audio', audio: pending.audio, reseal: true, ...(pending.server ? { server: pending.server } : {}) }
  if (pending.type !== 'shard') return { ...pending }
  return { type: 'shard', shardId: pending.shardId, ...(pending.object ? { object: pending.object } : {}) }
}

/**
 * Where and how a placement lands, as one string: its point, plane and
 * height, and the size, turns, pose and link it went out with. A copy whose
 * string is the last one's would land exactly on top of it, identical: a
 * second press, or Space held, rather than a placement.
 */
export function spotOf(at: Position, plane: Plane, s: Pick<DeploySettings, 'deployHeight' | 'deployUnit' | 'deployUp' | 'deploySpin' | 'deployTurn' | 'deployLink'>): string {
  return [plane, at.x, at.y, at.z, s.deployHeight, s.deployUnit, s.deployTurn.join('.'), s.deployUp ? s.deploySpin : 'flat', s.deployLink ? 'link' : 'copy'].join(':')
}

/**
 * The placement settings the deploy bar holds for the thing itself, kept
 * whole from one placement to the next. The bag controls are not among
 * them: they are the bag's, seeded from the bag under the cursor
 * (seedDeployBag), so a riddle never follows into another bag.
 */
export type DeploySettings = Pick<ShardsState, 'deployHeight' | 'deployHeightAuto' | 'deployUnit' | 'deployUp' | 'deploySpin' | 'deployTurn' | 'deployFollow' | 'deployLink'>

/** The last placement BUILD mode can line up again, with everything it went out with. */
export interface PlacedLast {
  /** What is lined up again: the very object `pending` holds while it is. */
  pending: DeployPending
  settings: DeploySettings
  /** The build STEP it was placed at (useCyberspace `buildStep`), null for the zoom. */
  step: number | null
  /** Where and how it landed (spotOf), so an identical copy on top of it is refused. */
  spot: string
  /** How many of it have been placed in a row. */
  count: number
}

/**
 * Only a copy is lined up: the last placement again (`placedLast`), not
 * hiding. It is no work of yours to lose, so leaving BUILD mode, EDIT and
 * the mode ending under it stand it down quietly rather than waiting on it
 * or keeping it as a draft.
 */
export function copyLinedUp(s: { pending: DeployPending | null; placedLast: PlacedLast | null; deployStatus: DeployStatus }): boolean {
  return s.pending !== null && s.pending === s.placedLast?.pending && s.deployStatus !== 'working'
}

/**
 * Whether what is lined up is drawn from its gibson's low corner (DECK-0003
 * §1.21): a shard whose payload says "corner", or a chest or door whose look
 * does (a built-in look never does). It is then hidden where it fills the
 * cursor's cube (lib/space.ts cornerDeployPoint), as its ghost shows.
 *
 * A Shard Feed object, copied or LIVE LINKed, is read from the payload its
 * author published (pendingShard: `pending.object.shard`), which a LIVE LINK
 * republishes as it is: the snap is the published origin's (review of #988,
 * L4). An author who later flips the field moves every LIVE LINK of it half a
 * gibson, as any edit of theirs moves what it draws; the item's coordinate
 * stays where it was hidden, and nothing here can know of a later version.
 */
export function pendingCorner(s: Pick<ShardsState, 'pending' | 'pendingShard'>): boolean {
  const p = s.pending
  if (p?.type === 'shard') return originIsCorner(s.pendingShard())
  // Only a custom look, by its closed model, as the scene reads a placed one (lib/looks.ts lookCorner; review of #988, L1).
  if (p?.type === 'chest' && p.look) return p.look.from !== 'builtin' && originIsCorner(lookModelOf(p.look))
  return false
}

/** A copy lined up on the very spot, and with the very settings, the last one went out at: placing it is refused. */
export function atLastSpot(s: Pick<ShardsState, 'pending' | 'placedLast' | 'deployHeight' | 'deployUnit' | 'deployUp' | 'deploySpin' | 'deployTurn' | 'deployLink'>, cs: ReturnType<typeof useCyberspace.getState>): boolean {
  if (s.pending === null || s.placedLast?.pending !== s.pending) return false
  // A gravity well taking the placement (`?wellbuild=1`, store/wellTakes.ts): its cell is the spot.
  const well = useWellSpot.getState().spot
  if (well !== null) return s.placedLast.spot === well
  const { position, plane } = buildCursorOf(cs)
  const corner = pendingCorner(useShards.getState())
  return s.placedLast.spot === spotOf(shardDeployPoint(position, buildStepOf(cs), s.deployHeight, corner), plane, s)
}

/** The name of what PLACE AGAIN would line up, or null when there is nothing to place again (a model since deleted). */
export function againName(s: { placedLast: PlacedLast | null }): string | null {
  const p = s.placedLast?.pending
  if (!p) return null
  if (p.type === 'message') return messagePreview(p.text)
  if (p.type !== 'shard') return pendingName(p, null)
  if (p.object) return p.object.shard.name || 'shard'
  return useWorkshop.getState().shards.find((m) => m.id === p.shardId)?.name ?? null
}

/** againName, current with the workshop too, so a model renamed or deleted since shows at once. */
export function useAgainName(): string | null {
  useWorkshop((w) => w.shards)
  return useShards(againName)
}

/** The `lineage` field of an inline item, as a spread: nothing for a reference. */
/**
 * The event a reference entry names, as the signed event it always is: an
 * object hidden by reference, or a LIVE LINK's public object, is published
 * on its own, so it was signed here or verified with its signature when it
 * was read (lib/hidden.ts fromReference). Only an item carried inline, a
 * message, is ever a rumor. For a row with `ref` only.
 */
function referenced(inner: Rumor): NostrEvent {
  return inner as NostrEvent
}

function lineageOf(inner: Rumor | undefined, ref: Reference | undefined): { lineage?: string } {
  const l = ref ? null : itemLineage(inner)
  return l ? { lineage: l } : {}
}

/**
 * The lineage a row of yours answers to, as a spread: the one it kept when it
 * went by reference to fit its bag (MyDeployment `lineage`), else its own as
 * an inline item. What a row takes with it when it goes by reference.
 */
function keptLineage(d: Pick<MyDeployment, 'inner' | 'ref' | 'lineage'>): { lineage?: string } {
  return d.lineage ? { lineage: d.lineage } : lineageOf(d.inner, d.ref)
}

/** Why an EDIT stopped: the shard it moves is no longer among your deployments here. */
export const EDIT_GONE = 'That shard is no longer among what this device hid, so there is nothing to move.'
/** A move of a split build whose piece no relay answered for: it stays where it is (lib/pieces.ts). */
export const PIECE_NOT_FETCHED = "Part of this shard could not be found on your relays, so it was not moved. Try again when a relay answers. If you deleted something it places, place it again first."
/**
 * Your rows after a scan claimed `claimed` among them: of an item carried
 * inline that a scan read in more than one version (its hider moved it,
 * with MOVE or EDIT, from another device; lib/hidden.ts itemLineage), only
 * the newest. Only where the scan claimed one of them: rows this device
 * already had are left as they are, so a move made here whose old copy
 * could not be taken down still lists that copy, to DELETE.
 */
export function newestOfMoved(rows: MyDeployment[], claimed: readonly MyDeployment[]): MyDeployment[] {
  const lineage = (d: MyDeployment): string | null => (d.ref ? null : itemLineage(d.inner))
  const touched = new Set(claimed.map(lineage).filter((l): l is string => l !== null))
  if (touched.size === 0) return rows
  const newest = new Map<string, number>()
  for (const d of rows) {
    const l = lineage(d)
    if (l && touched.has(l)) newest.set(l, Math.max(newest.get(l) ?? 0, d.inner.created_at))
  }
  return rows.filter((d) => {
    const l = lineage(d)
    return !l || !touched.has(l) || d.inner.created_at >= (newest.get(l) ?? 0)
  })
}

/**
 * The world with one copy of each moved item (MOVE, EDIT): a version read
 * from a bag that some relay still holds as it was before the move is the
 * same item, by the same hider and lineage (lib/hidden.ts itemLineage), and
 * only the newest version is drawn. Never one of this device's own rows,
 * which its hider must still be able to reach to DELETE, and never what
 * stands in a chest, which goes with its chest.
 */
export function oneVersionEach(items: WorldItem[]): WorldItem[] {
  const keyOf = (w: WorldItem): string | null => (w.lineage && w.author && !w.chestId ? `${w.author}:${w.lineage}` : null)
  const newest = new Map<string, number>()
  for (const w of items) {
    const k = keyOf(w)
    if (k) newest.set(k, Math.max(newest.get(k) ?? 0, w.event?.created_at ?? 0))
  }
  return items.filter((w) => {
    const k = keyOf(w)
    return w.mine || !k || (w.event?.created_at ?? 0) >= (newest.get(k) ?? 0)
  })
}

/** Whether a row is still in its bag as far as this device knows: not marked GONE FROM ITS BAG (MyDeployment `goneFrom`). */
export function inItsBag(d: Pick<MyDeployment, 'goneFrom'>): boolean {
  return d.goneFrom === undefined
}

/**
 * Why a chest that opens to a melody stays where it is: its lock was made with
 * the key of its region and height, so anywhere else the same melody opens
 * nothing. It moves with a new lock (relockMelody), which takes its notes:
 * without them on this device it stays.
 */
export const MELODY_STAYS = 'This chest opens to a melody that only works where it stands, so it moves only inside its own region, at its own height.'
/** The same where several things move at once: which of them it is, by name. */
export function melodyStaysNamed(rows: readonly Pick<MyDeployment, 'chest'>[]): string {
  const names = rows.map((r) => `"${r.chest?.name || 'chest'}"`).join(', ')
  return rows.length === 1
    ? `${names} opens to a melody that only works where it stands, so it moves only inside its own region, at its own height.`
    : `${names} open to melodies that only work where they stand, so they move only inside their own region, at their own height.`
}
/** Whether moving a row to `at`, `height` would leave a melody lock behind (MELODY_STAYS). */
function melodyLeftBehind(d: MyDeployment, at: Position, height: number): boolean {
  if (d.type !== 'chest' || !hasMelodyTag(d.inner)) return false
  // The plane is no part of a region's key (spec §4.7), so only the place and the height count.
  return regionOf(positionOf(d), 0, d.height) !== regionOf(at, 0, height)
}

/**
 * Whether a chest or door of yours opens to a melody no relay has been told
 * of, while those are off, or to the preview's test tune (melodySeal.ts
 * lockStays): then it stays on this device, and keeps the bag it is in here
 * with it.
 */
export function melodyHeld(d: Pick<MyDeployment, 'type' | 'inner' | 'published'>): boolean {
  return d.type === 'chest' && !d.published && hasMelodyTag(d.inner) && lockStays(d.inner.pubkey, chestItemOf(d.inner)?.lockPubkey ?? '')
}

/** Whether a bag of yours stays on this device for a melody lock in it (melodyHeld). */
export function melodyKeepsLocal(rows: readonly MyDeployment[], lookupId: string): boolean {
  return rows.some((d) => d.lookupId === lookupId && inItsBag(d) && melodyHeld(d))
}

/** Whether what is lined up stays on this device, LIVE or not, for its melody: a new lock, or a chest moved with one (melodyHeld). */
export function melodyStaysLocal(pending: DeployPending | null, mine: readonly MyDeployment[]): boolean {
  if (pending?.type !== 'chest') return false
  const moved = pending.move ? mine.find((d) => d.eventId === pending.move!.eventId) : undefined
  return moved ? melodyHeld(moved) : !!pending.lock?.melody && tuneStays(pending.lock.melody.notes)
}

/**
 * Why `coming` cannot join a bag of yours, or null: one bag is wholly on the
 * relays or wholly here, so a melody lock that stays here never joins one that
 * is out there, and nothing bound for the relays joins a melody lock.
 */
function melodyApart(rows: readonly MyDeployment[], lookupId: string, coming: { held: boolean; out: boolean }, leaving: ReadonlySet<string> = new Set()): string | null {
  const there = rows.filter((d) => d.lookupId === lookupId && !leaving.has(d.eventId) && inItsBag(d))
  if (coming.held) return coming.out || there.some((d) => d.published) ? melodyWords().liveBag : null
  return coming.out && there.some(melodyHeld) ? melodyWords().keepsBag : null
}

/** Whether it can be given a new lock for the same melody: yours, its only lock, its notes kept here, where one can be made. */
function relockable(d: MyDeployment): boolean {
  return melodySealing() && !!d.chest && !hasMoreLocks(d.inner) && !!keptMelody(d.inner.pubkey, d.chest.lockPubkey)?.notes
}

/** Why a MOVE stopped: what it moves is no longer among your deployments here. */
export const MOVE_GONE = 'That is no longer among what this device hid, so there is nothing to move.'
/**
 * Whether HIDE AGAIN can hide a fresh copy of a row gone from its bag: one
 * carried inline (a reference names an object of its own: place it again
 * from the workshop or the feed), and in a room only while its door is here
 * (never a room bag no door names, §3.7.8).
 */
export function againHideable(d: Pick<MyDeployment, 'ref' | 'room'>, mine: readonly Pick<MyDeployment, 'eventId'>[]): boolean {
  return !d.ref && (!d.room || mine.some((m) => m.eventId === d.room?.doorId))
}

/**
 * HIDE AGAIN's fresh copy: the same item where it was, its kind, content and
 * tags, without the lineage `d` (a placement of its own, not a version of
 * anything), newer than the one it copies.
 */
export function freshCopyTemplate(previous: Pick<NostrEvent, 'kind' | 'content' | 'tags'>, createdAt: number): EventTemplate {
  return { kind: previous.kind, created_at: createdAt, content: previous.content, tags: previous.tags.filter((t) => !(t[0] === 'd' && /^[0-9a-f]{64}$/.test(t[1] ?? ''))).map((t) => [...t]) }
}

/** A key whose secret a step would drop: its name, the key, its event, and where an archived row of it says it was. */
export interface LostKey {
  name: string
  key: KeyItem
  event: NostrEvent
  place: HeldPlace | null
  /** The row being dropped is this key itself, not a chest it was forged into. */
  self: boolean
}

/** A step refused because it would drop the last copy of a key something of yours is sealed to. */
export interface KeyLoss {
  why: string
  keys: LostKey[]
}

/** Where a deployment row stands, as ITEMS keeps a place. */
function rowPlace(d: Pick<MyDeployment, 'lookupId' | 'bagId' | 'at' | 'plane' | 'height'>): HeldPlace {
  return { lookupId: d.lookupId, bagId: d.bagId, at: d.at, plane: d.plane, height: d.height }
}

/** The keys a deployment row of yours keeps the secret of: its own key, and each key forged inside it (its sealed contents). */
export function keysOfRow(d: MyDeployment, me: string): LostKey[] {
  const place = rowPlace(d)
  const own = d.key ? [{ name: d.key.name, key: d.key, event: d.inner as NostrEvent, place, self: true }] : []
  const inside: LostKey[] = []
  for (const e of d.sealed ?? []) {
    const ev = e as Partial<NostrEvent>
    if (typeof ev.id !== 'string' || ev.pubkey !== me || ev.kind !== KEY_KIND || !Array.isArray(ev.tags) || typeof ev.content !== 'string') continue
    const key = keyItemOf(ev as NostrEvent)
    if (key) inside.push({ name: key.name, key, event: ev as NostrEvent, place, self: false })
  }
  return [...own, ...inside]
}

/**
 * Which of these keys a step would drop for good, and why it is refused
 * (review of #614). Hiding no longer holds a key, so a key's only copy can be
 * its deployment row, or the sealed contents of a chest of yours it was
 * forged into. Dropping that while a chest or door of yours is sealed to it
 * would leave them unopenable. Refused when a candidate is kept nowhere after
 * the step (`mineAfter` rows and chests, ITEMS archived rows included, or
 * `alsoKept`) and something in `mineAfter` is sealed to it. ARCHIVE keeps it
 * (arkinox, 2026-11-06), and the step may then go ahead.
 */
export function keysLost(candidates: readonly LostKey[], mineAfter: readonly MyDeployment[], items: Record<string, HeldItem>, me: string, alsoKept: ReadonlySet<string> = new Set()): KeyLoss | null {
  const kept = new Set(alsoKept)
  for (const it of Object.values(items)) if (it.key) kept.add(it.key.itemPubkey)
  for (const k of madeKeys(mineAfter, me)) kept.add(k.key.itemPubkey)
  const lost: LostKey[] = []
  const lines: string[] = []
  let opened = 0
  for (const c of candidates) {
    const pk = c.key.itemPubkey
    if (kept.has(pk)) continue
    kept.add(pk)
    const opens = mineAfter.filter((m) => m.chest?.lockPubkey === pk && m.inner.pubkey === me)
    if (opens.length === 0) continue
    lost.push(c)
    opened += opens.length
    const names = opens.map((m) => `${m.chest!.door !== undefined ? 'door' : 'chest'} “${m.chest!.name}”`)
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    lines.push(`${c.self ? 'This key' : `The key “${c.name}” inside it`} opens ${list}.`)
  }
  if (lost.length === 0) return null
  return { why: `${lines.join(' ')} Delete or reseal ${opened === 1 ? 'that' : 'those'} first.`, keys: lost }
}

/** DELETE or FORGET of a deployment row of yours: its own key and the keys forged inside it (keysLost). */
export function rowLoss(d: MyDeployment, mine: readonly MyDeployment[], items: Record<string, HeldItem>, me: string): KeyLoss | null {
  return keysLost(keysOfRow(d, me), mine.filter((m) => m.eventId !== d.eventId), items, me)
}

/** rowLoss, in words, or null when the row may go. */
export function keyStillNeeded(d: MyDeployment, mine: readonly MyDeployment[], items: Record<string, HeldItem>, me: string): string | null {
  return rowLoss(d, mine, items, me)?.why ?? null
}

/** DELETE of an ITEMS row: keysLost for a key's row, null for anything else. */
export function itemStillNeeded(item: Pick<HeldItem, 'id' | 'type' | 'key' | 'name' | 'event' | 'place'>, mine: readonly MyDeployment[], items: Record<string, HeldItem>, me: string): string | null {
  if (item.type !== 'key' || !item.key) return null
  const rest = { ...items }
  delete rest[item.id]
  return keysLost([{ name: item.name, key: item.key, event: item.event, place: item.place, self: true }], mine, rest, me)?.why ?? null
}

/**
 * PLACE from ITEMS: freshCopyTemplate of an item, standing at a new place
 * (its `C` the build cursor's), every other tag as it was.
 */
export function copyTemplateAt(previous: Pick<NostrEvent, 'kind' | 'content' | 'tags'>, at: Position, plane: Plane, createdAt: number): EventTemplate {
  const t = freshCopyTemplate(previous, createdAt)
  return { ...t, tags: [['C', positionHex(at, plane)], ...t.tags.filter((tag) => tag[0] !== 'C')] }
}

/** Why PLACE is not on an ITEMS row, in words, or null when it is. */
export const PLACE_NOT_YOURS = 'Only what you made can be placed again.'
export const PLACE_COIN = 'A coin is money: placing it again would copy it.'
export const PLACE_NFT = 'A claim link is whoever holds it: placing it again would copy it.'
export const PLACE_KIND = 'Only an item, a message or a sound can be placed again from ITEMS.'

/**
 * What PLACE on an ITEMS row lines up (arkinox, 2026-11-06), or why not. Only
 * what the signed-in identity made itself: its event is theirs and its
 * author a fact (`verified`); something found or taken from someone else has
 * no PLACE (owner ruling). A key and a message are copied whole
 * (copyTemplateAt), a key keeping its keypair; a sound as PLACE AGAIN copies
 * it, its file sealed again under a fresh key (`reseal`). A message holding a
 * coin or a nonfungible.cash claim link is refused, as PLACE AGAIN refuses it
 * (repeatable), both being bearer things. So are a
 * chest, a door and a model: a chest's contents and a door's room are not
 * copied, and a model goes out from the workshop (MOVE TO WORKSHOP).
 */
export function placeCopyOf(item: Pick<HeldItem, 'type' | 'event' | 'verified' | 'key' | 'text' | 'audio'> & Partial<Pick<HeldItem, 'place'>>, me: string): DeployPending | string {
  if (!me || item.event?.pubkey !== me || !item.verified) return PLACE_NOT_YOURS
  if (item.type === 'key' && item.key) return { type: 'key', key: item.key, copy: item.event, ...(item.place?.keyHex ? { copyKeyHex: item.place.keyHex } : {}), ...(item.place?.lookObjects?.length ? { copyLooks: item.place.lookObjects } : {}) }
  if (item.type === 'message' && item.text !== undefined) return findCashuToken(item.text) !== null ? PLACE_COIN : hasNftLink(item.text) ? PLACE_NFT : { type: 'message', text: item.text, copy: item.event }
  if (item.type === 'audio' && item.audio) return { type: 'audio', audio: item.audio, reseal: true }
  return PLACE_KIND
}

/**
 * FROM MY ITEMS in the chest composer (arkinox, 2026-11-09): an ITEMS row as
 * a chest content, or why not. The same rule as PLACE from ITEMS
 * (placeCopyOf: only what you made; arkinox, 2026-11-06: "Only items I
 * made"), and only an item (a keypair), the same key with all its settings.
 * Not a row filed away under ARCHIVED.
 */
export function chestCopyOf(item: Pick<HeldItem, 'type' | 'event' | 'verified' | 'key' | 'text' | 'audio' | 'archived'> & Partial<Pick<HeldItem, 'place'>>, me: string): Extract<ChestContent, { kind: 'key' }> | string {
  if (item.archived) return PLACE_ARCHIVED
  const p = placeCopyOf(item, me)
  if (typeof p === 'string') return p
  return p.type === 'key' && p.copy ? { kind: 'key', key: p.key, copy: p.copy, ...(p.copyKeyHex ? { keyHex: p.copyKeyHex } : {}), ...(p.copyLooks ? { copyLooks: p.copyLooks } : {}) } : PLACE_ITEM_ONLY
}

/** Why FROM MY ITEMS leaves a row out, beyond placeCopyOf's reasons. */
export const PLACE_ARCHIVED = 'An archived item stays filed away. Unarchive it first.'
export const PLACE_ITEM_ONLY = 'Only an item goes in from ITEMS. A message or a sound has its own button.'

/** What FROM MY ITEMS lists: each ITEMS row chestCopyOf takes, newest first. */
export function chestCopiesOf(items: Record<string, HeldItem>, me: string): Array<{ item: HeldItem; content: Extract<ChestContent, { kind: 'key' }> }> {
  const out: Array<{ item: HeldItem; content: Extract<ChestContent, { kind: 'key' }> }> = []
  for (const item of Object.values(items)) {
    const content = chestCopyOf(item, me)
    if (typeof content !== 'string') out.push({ item, content })
  }
  return out.sort((a, b) => b.item.at - a.item.at)
}

/** A chest's item as the event template it is signed from: a copy as PLACE from ITEMS copies it, else the forged item's own. */
export function chestKeyTemplate(c: Extract<ChestContent, { kind: 'key' }>, at: Position, plane: Plane, createdAt: number): EventTemplate {
  return c.copy ? copyTemplateAt(c.copy, at, plane, createdAt) : keyInnerTemplate(c.key, at, plane, createdAt)
}

/** Whether a deploy is PLACE from ITEMS of a key or a message: a copy, never a composer's draft. */
export function placingCopy(pending: DeployPending | null): boolean {
  return !!pending && (pending.type === 'key' || pending.type === 'message') && !!pending.copy
}

/**
 * What a gone row's HIDE AGAIN asks first: a key item, a chest, or a message
 * carrying a cashu token may already stand somewhere else (another device may
 * have moved it), and a second copy duplicates a key or a token.
 */
export function hideAgainAsks(d: Pick<MyDeployment, 'type' | 'text'>): boolean {
  return d.type === 'key' || d.type === 'chest' || (d.type === 'message' && findCashuToken(d.text ?? '') !== null)
}

/** Why HIDE AGAIN does nothing for a row hidden by reference. */
export const HIDE_AGAIN_REF = 'This one names an object of its own. Place it again from your workshop or the feed.'
/** Why HIDE AGAIN does nothing for a row whose door is gone. */
export const HIDE_AGAIN_NO_DOOR = 'Its door is gone, so its room is too.'

/** A new lock on one door of a room seals every door of it again, one with more than one lock among them. */
const ROOM_TWO_LOCKS = 'A door of this room has more than one lock, and this app can only seal it to one. Nothing was changed.'

/** Why HIDE AGAIN waits: a hide is still going out, and two rewrites at once could drop one. */
export const HIDE_AGAIN_BUSY = 'A hide is still going out. Try again when it lands.'
/** SEAL refused while a hide or another bag rewrite is going out (holdBags). */
export const SEAL_BUSY = 'Something is still going out. SEAL again when it lands.'
/** Why BROADCAST waits: a hide, HIDE AGAIN or another BROADCAST is rewriting a bag now (review of #595). */
export const BROADCAST_BUSY = 'A hide is still going out. BROADCAST again when it lands.'

/** Why a MOVE stopped: its bag on the relays no longer holds it (review of #595). */
export const MOVE_STALE = 'Moved or removed from another device since this one saw it. Find it where it stands now.'
/** Why a MOVE stopped: no relay answered whether its bag still holds it. */
export const MOVE_UNANSWERED = 'No relay answered, so this cannot tell whether it was moved from another device. Nothing was moved. Try again when one is reachable.'

/** What a moved thing is called where a move says what happened to it. */
function movedNoun(type: HiddenType): string {
  return type === 'key' ? 'item' : type === 'audio' ? 'sound' : type
}

/** Why an EDIT stopped: the shard was moved or changed since this device last saw it. */
export const EDIT_STALE = 'This shard was moved or changed from another device since this one saw it. Find it where it stands now and edit it there.'
/** Why an EDIT stopped, or what a failed move left: its old version is not back on any relay yet. */
export const PUT_BACK_PENDING = 'No relay took the moved shard, and none has taken its old version back yet, so its old place may not open until one does. EDIT, DELETE or BROADCAST it again to put it back.'

/** Waits before each retry of putting a failed move's old version back. */
const PUT_BACK_RETRY_MS = [400, 1200]

/** Why an EDIT stopped: no relay answered whether the shard is still as this device saw it. */
export const EDIT_UNANSWERED = 'No relay answered, so this cannot tell whether the shard was moved from another device. Try again when one is reachable.'

/** The name a pending deploy goes by in the bar and the ghost. */
export function pendingName(pending: DeployPending, shard: ShardModel | null): string {
  switch (pending.type) {
    case 'message': return messagePreview(pending.text)
    case 'key': return pending.key.name
    case 'chest': return pending.name
    case 'audio': return pending.audio.title
    case 'seed': return seedDraftName(pending.seed)
    case 'blueprint': return cardTitle(pending.card)
    default: return shard?.name ?? 'shard'
  }
}

/** Whether a pending deploy has nothing in it to hide. */
export function pendingEmpty(pending: DeployPending, shard: ShardModel | null): boolean {
  switch (pending.type) {
    case 'message': return pending.text.trim().length === 0
    case 'key': return pending.key.name.trim().length === 0
    // Being placed or moved, a chest is not empty: its contents come after (R18), or are already sealed.
    // A door holds no contents of its own: only its name is asked for.
    case 'chest': return !!pending.spot && !pending.move && (pending.name.trim().length === 0 || (!pending.door && pending.contents.length === 0))
    case 'audio': return !pending.audio.url
    case 'seed': return dnaTextRefusal(pending.seed.text) !== null
    case 'blueprint': return readRecord(pending.card.record) === null
    default: return !shard || (shard.vertices.length === 0 && (shard.parts?.length ?? 0) === 0)
  }
}

/**
 * A region as one string: plane, height and aligned base. Two placements are in
 * the same bag exactly when these agree (spec §7.6: one bag per author, region
 * and height), and it costs no key to compute, so the deploy bar can ask it of
 * every cursor move.
 */
export function regionOf(at: Position, plane: Plane, height: number): string {
  return `${plane}:${height}:${alignedBase(at.x, height)}:${alignedBase(at.y, height)}:${alignedBase(at.z, height)}`
}

/** Your bag in a region, as this device knows it: its settings and how many of your things it holds. */
export interface OwnBag { region: string; settings: BagSettings; count: number; /** A cashu token or an NFT claim link is written in one of its messages (claimableText). */ claimable: boolean }

/**
 * Your bag in this region, from `mine`, or null when this device knows of none.
 * The settings are the newest item's: every rewrite stamps them on every item
 * in the region, so they agree, and the newest is the latest word if not.
 */
export function ownBagIn(mine: MyDeployment[], region: string): OwnBag | null {
  // What is behind a door is in a room bag, whose settings are no one's to choose.
  const items = mine.filter((d) => !d.room && regionOf(positionOf(d), d.plane, d.height) === region)
  if (items.length === 0) return null
  const newest = items.reduce((a, b) => (b.createdAt > a.createdAt ? b : a))
  return { region, settings: { ...DEFAULT_BAG_SETTINGS, ...(newest.bag ?? {}) }, count: items.length, claimable: holdsClaimable(items.map((d) => d.inner)) }
}

/**
 * Whether a message's text holds something claimable: a cashu token or an
 * NFT claim link, which whoever reads it can redeem (spec §7.7 Claimable
 * kinds). Both are said in public only with PUBLISH THAT MONEY OR NFTS ARE
 * INSIDE on (owner ruling 2026-11-16: NFTs hidden by default, as money is).
 */
export function claimableText(text: string | null | undefined): boolean {
  return typeof text === 'string' && (findCashuToken(text) !== null || hasNftLink(text))
}

/**
 * Whether the deploy bar shows PUBLISH THAT MONEY OR NFTS ARE INSIDE: the
 * message being hidden holds a cashu token or an NFT claim link, or your bag
 * in the region does as far as this device knows (ownBagIn). The deploy
 * reads the same answer, and a bag goes out saying them only when the row
 * was there to see and was ON (arkinox, 2026-11-15: "money off by default";
 * owner ruling 2026-11-16: NFTs the same way), so a switch saved ON for one
 * bag never speaks for another whose tokens and links this device does not list.
 */
export function moneyRowShown(pending: Pick<NonNullable<ShardsState['pending']>, 'type'> & { text?: string } | null, bag: Pick<OwnBag, 'claimable'> | null): boolean {
  return (pending?.type === 'message' && claimableText(pending.text)) || (bag?.claimable ?? false)
}

/**
 * The bag settings for a write that ADDS a cashu token or an NFT claim link
 * without the deploy bar (HIDE AGAIN, a room's entries moving out to an
 * ordinary bag): they stay said only while this device's saved switch is ON
 * as well, so such a write never says money or NFTs the player would have
 * seen OFF, and never turns the switch on. A write that adds neither keeps
 * what the bag says until you hide into it again (deployHintPrefs.ts).
 */
export function moneyAsSaved(settings: BagSettings, addsClaimable: boolean): BagSettings {
  return addsClaimable && settings.money && !loadHintPrefs().money ? { ...settings, money: false } : settings
}

/** Whether any of these items is a message holding a cashu token or an NFT claim link. */
function holdsClaimable(items: readonly Pick<NostrEvent, 'kind' | 'content'>[]): boolean {
  return items.some((e) => e.kind === MESSAGE_KIND && claimableText(e.content))
}

/** Why a portal that would go by reference is refused (DECK-0003 §3.6: its tag stays sealed). */
export const PORTAL_INLINE_ONLY = 'A portal is hidden inline and this bag cannot hold it inline. Place it in another region or at another height.'

/** Why a portal too big to go inline anywhere is refused, before any key is worked out or bought. */
export const PORTAL_TOO_BIG = 'A portal is hidden inline, and this one is too big to go inline in any bag. Make it smaller, or move part of it into its own shard. Nothing was sent.'

/** Why CONFIRM stops when the build view could not go back to the portal's plane. */
export const PORTAL_PLANE_BACK = 'Could not go back to the plane the portal is aimed in. Nothing was hidden.'

/**
 * Whether a shard placed as it stands would go by reference (DECK-0003 §3.2):
 * a large one, or a move of one hidden that way. A LIVE LINK is always a reference of its own kind.
 */
export function goesByReference(shard: ShardModel, was: { ref?: unknown } | undefined): boolean {
  return was ? !!was.ref : wantsReference(shard)
}

/**
 * Whether a portal's SELECT is under way (store/portalDraft.ts). False while
 * the stores are still loading: portalDraft and this module import each other,
 * and the cursor and identity subscriptions can run before it is in.
 */
function selectingNow(): boolean {
  try {
    return !!usePortalDraft.getState().selecting
  } catch {
    return false
  }
}

/**
 * The model a shard deploy sends, of the one it lines up (pendingShard): a copy
 * from the Shard Feed carries only what you signed (lib/carried.ts
 * signedTableOnly), as the deploy writes it; a LIVE LINK, an EDIT and your
 * own builds go as they are. What SELECT and the portal size check measure.
 */
export function sentModel(model: ShardModel | null, pending: DeployPending | null, link: boolean, me: string | null): ShardModel | null {
  if (!model || pending?.type !== 'shard' || !pending.object || pending.edit || link) return model
  return signedTableOnly(model, me)
}

/**
 * Put back what SELECT held (store/portalDraft.ts): the build view's plane,
 * the build cursor and its STEP, and the height, as when HIDE was pressed.
 * False, with nothing changed, when the plane could not be switched back.
 */
export function putBackSelect(held: PortalSelecting): boolean {
  const cs = useCyberspace.getState()
  // Over MAIN the build cursor is the aim (store/mainPlace.ts): it goes back, and the walker, which the camera rides,
  // stays where you are; nor is MAIN's plane switched under you.
  if (cs.placeAim !== null) {
    useCyberspace.setState({ placeAim: { ...held.cursor }, buildStep: held.buildStep })
    useShards.setState({ deployHeight: held.height, deployHeightAuto: held.heightAuto })
    return true
  }
  if (buildPlane(cs) !== held.plane) cs.setPlane(held.plane)
  if (buildPlane(useCyberspace.getState()) !== held.plane) return false
  useCyberspace.setState({ cursor: { ...held.cursor }, buildStep: held.buildStep })
  useShards.setState({ deployHeight: held.height, deployHeightAuto: held.heightAuto })
  return true
}

/** How long the upload of PLACE AGAIN's fresh audio copy waits on the signer: a person reads the prompt. */
const AUDIO_SIGN_PATIENCE_MS = 60_000

/**
 * The shard a deploy hides: the model at the deploy bar's size, pose, turns and
 * WALK setting. The pose goes out only where there is ground to stand on:
 * dataspace, at SNAP_MIN_HEIGHT and above (lib/pose.ts). Linked, it is drawn
 * from the author's event as they publish it: nothing of this deploy's size or
 * pose can travel with a reference. The same object when nothing changed, so an
 * untouched deploy stays untouched.
 */
export function posedForDeploy(model: ShardModel, link: boolean, bar: Pick<ShardsState, 'deployUp' | 'deploySpin' | 'deployTurn' | 'deployUnit' | 'deployConstrain'>, plane: Plane, height: number): ShardModel {
  if (link) return model
  const up = bar.deployUp && snapOffered(plane, height)
  const spin = up ? wrapSpin(bar.deploySpin) : 0
  // The TURN row turns this copy by quarter turns (lib/turn.ts); the workshop's model is never touched.
  // A "corner" shard stays in the cursor's cell after the turn (lib/turn.ts turnForDeploy; DECK-0003 §1.21), as its ghost shows.
  const turned = turnForDeploy(model, bar.deployTurn, originIsCorner(model))
  const shard = turned === model && model.unit === bar.deployUnit && model.up === up && model.spin === spin ? model : { ...turned, unit: bar.deployUnit, up, spin }
  // The WALK setting goes out like the size (DECK-0003 §1.12).
  return withConstrain(shard, bar.deployConstrain)
}

/** What the deploy bar shows of the bag a shard goes into (deployBagMeter). */
export interface BagMeter {
  /** The bag's size once the shard is in it, in bytes, in the form it would go out in. */
  bytes: number
  /** Whether the shard goes by reference: large by itself, or because the bag would not hold it inline. */
  byReference: boolean
  /** Whether it goes by reference only because the bag is full (lib/bagFit.ts). */
  fitted: boolean
  /** The refusal the deploy would give, or null when it fits. */
  refusal: string | null
  /**
   * Why the shard itself cannot be hidden whole, or null: going by reference it
   * is one sealed object, and that object would pass what one may be
   * (lib/shardFullness.ts hideWholeRefusal). The deploy refuses it before
   * anything is signed; the bar says so first.
   */
  objectRefusal: string | null
}

/**
 * A shard's inline entry as a deploy would write it, for measuring: its
 * payload, its client tag and canonical id, at a stand-in point (every point
 * is the same length of hex, so its size is the size anywhere). Built once
 * per posed shard: the payload and the hash are the costly part, and neither
 * depends on where the cursor is.
 */
export function plannedShard(shard: ShardModel, owner: string): NostrEvent {
  return plannedItem(shardInnerTemplate(shard, { x: 0n, y: 0n, z: 0n }, 0, Math.floor(Date.now() / 1000)), owner, false)
}

/**
 * Your rows in the bag a placement goes into: a room's behind `door`, else the
 * region's (`region`, as regionOf names it). `edit` is the row an EDIT
 * replaces, left out. Changes only when the target bag does.
 */
export function bagRowsFor(mine: readonly MyDeployment[], o: { region: string; door: OwnDoor | null; edit?: MyDeployment }): MyDeployment[] {
  const door = o.door
  const doorIds = door ? new Set(mine.filter((m) => m.chest?.door === door.height && roomOf(positionOf(m), m.plane, door.height) === roomOf(door.at, door.plane, door.height)).map((m) => m.eventId)) : null
  return mine.filter((m) => inItsBag(m) && m.eventId !== o.edit?.eventId && (doorIds ? !!m.room && doorIds.has(m.room.doorId) : !m.room && regionOf(positionOf(m), m.plane, m.height) === o.region))
}

/**
 * The bag a shard is going into, as this device knows it (`rows`, bagRowsFor),
 * with the shard (`planned`, plannedShard) in it in the form it would go out
 * in: by reference when it is large or when the bag would not hold it inline,
 * the same decision deploy makes (lib/bagFit.ts). An estimate: the relays'
 * copy, which deploy reads first, may hold entries this device has no row
 * for. `edit` is the row an EDIT replaces: one by reference stays so.
 */
export function deployBagMeter(rows: readonly MyDeployment[], planned: NostrEvent, o: { height: number; settings: BagSettings; owner: string; room: boolean; place: { at: Position; plane: Plane }; edit?: MyDeployment }): BagMeter {
  const before = rows.map(entryOf)
  const settings = o.room ? ROOM_BAG_SETTINGS : o.settings
  const lookupId = rows[0]?.lookupId ?? '0'.repeat(64)
  const hint = widestHint()
  const at = planned.tags.find((t) => t[0] === 'C')?.[1] ?? ''
  // Large by itself: its payload (the content) past the threshold, as wantsReference measures it.
  const large = o.edit ? !!o.edit.ref : new TextEncoder().encode(planned.content).length > REFERENCE_THRESHOLD_BYTES
  // What a full bag moves out into sealed entries, as signBag would (lib/bagFit.ts sealFor): the entries standing in it.
  const standing = new Set(before.flatMap((e) => (isReference(e) ? [] : [e.id])))
  const seals = before.flatMap((e, i) => (isReference(e) ? [] : sealFor(e, o.owner, i.toString(16).padStart(32, '0'), sealHint(), standing) ?? []))
  const held = heldBy(seals)
  const measureHeld = (es: readonly BagEntry[]): number => bagBytes(es, lookupId, o.height, settings, o.place, undefined, held)
  // A placement adds an entry: past the cap it is refused even when sealing shrank the bag. An EDIT puts the shard in its old
  // row's place and adds nothing, as signBag counts it (lib/bagFit.ts addsEntries, planUnderCap).
  const adds = !o.edit
  // The bag an EDIT rewrites still holds the old row: the growth rule compares with it in, as signBag does.
  const replaced = o.edit ? [...before, entryOf(o.edit)] : before
  const measured = (es: readonly BagEntry[]) => ({ bytes: measureHeld(es), written: es })
  if (large) {
    const es = mergeEntries(before, [['a', `${OBJECT_KIND}:${o.owner}:${'0'.repeat(32)}`, hint, at]])
    const fit = planUnderCap(es, seals, measured, replaced, adds)
    // A MOVE of an object already hidden is not held to it, as the deploy does not hold it.
    const objectRefusal = o.edit ? null : hideWholeRefusal(new TextEncoder().encode(planned.content).length)
    return { bytes: measureHeld(withReferences(es, fit.convert)), byReference: true, fitted: false, refusal: fit.refusal, objectRefusal }
  }
  const es = mergeEntries(before, [planned])
  const candidate = referenceFor(planned, o.owner, '0'.repeat(32), hint)
  const plan = planUnderCap(es, [...(candidate ? [candidate] : []), ...seals], measured, replaced, adds)
  const written = withReferences(es, plan.convert)
  const byReference = !!candidate && plan.convert.has(candidate.key)
  // Inline, or by reference only because the bag is full: under the reference threshold, so far under one object's limit.
  return { bytes: measureHeld(written), byReference, fitted: byReference, refusal: plan.refusal, objectRefusal: null }
}

/** The realistic ceiling for interactive scanning (spec §7.3 says 0..16). */
export const SCAN_MAX_HEIGHT = 12

export type DeployStatus = 'idle' | 'working' | 'done' | 'error'

interface ShardsState {
  pending: DeployPending | null
  /**
   * A chest handed back by a shard aimed into it (startDeployIntoChest): the
   * draft with the shard signed in when PUT IN CHEST ended the deploy, and as
   * it was when CANCEL did. useBuilder moves it into `itemDraft`, which is the
   * one place the chest composer restores from, the moment it is set. Not
   * written to `itemDraft` from here because useBuilder imports this store.
   */
  chestBack: ChestDraft | null
  /** The handed-back chest, taken: useBuilder owns it from here. */
  takeChestBack: () => ChestDraft | null
  /**
   * The workshop model a deploy from the bench was canceled on: useBuilder
   * ends BUILD mode and reopens the workshop on it, the moment it is set.
   */
  workshopBack: string | null
  /** The model to reopen, taken: useBuilder does the reopening. */
  takeWorkshopBack: () => string | null
  deployHeight: number
  /**
   * The height follows the model: the smallest region that holds all of it
   * (lib/deployFit), refitted as the cursor, zoom, scale or turn change, until
   * the + or - is pressed (arkinox, 2026-10-01).
   */
  deployHeightAuto: boolean
  /**
   * The size this deployment goes out at: one model unit is 2^deployUnit
   * gibsons, exactly as `unit` means on the shard itself. Seeded from the
   * shard's own unit when the deploy starts, so a deploy that never touches
   * the control places the shard at the size the workshop built it.
   * Meaningless for a message, which has no size.
   */
  deployUnit: number
  /**
   * Stand this deployment on the Earth: its bottom to the ground at the place
   * it is hidden, its +Z facing `deploySpin` (lib/pose.ts). Offered in
   * dataspace at SNAP_MIN_HEIGHT and above, and written into the payload only
   * when it is offered, so a shard can never claim to stand where there is no
   * ground under it.
   */
  deployUp: boolean
  /** The compass bearing the standing shard's +Z faces: whole degrees 0..359, clockwise from north. */
  deploySpin: number
  /** Quarter turns on X, Y and Z for this deployment only (lib/turn.ts); the model keeps its own. */
  deployTurn: Turns
  /**
   * Whether a walker can cross this deployment in WALK (DECK-0003 §1.12,
   * lib/walkConstrain.ts). Seeded from the shard's own setting when the
   * deploy or EDIT starts, and written into what is hidden, like SCALE; the
   * workshop's model keeps its own. A LIVE LINK is its author's, so it is
   * theirs too.
   */
  deployConstrain: Constrain
  setDeployConstrain: (c: Constrain) => void
  /** One more quarter turn about an axis (0 X, 1 Y, 2 Z), wrapping at four. */
  turnDeploy: (axis: 0 | 1 | 2) => void
  resetDeployTurn: () => void
  /**
   * The camera owns the spin: while this is on, orbiting turns the shard so
   * its +Z faces the way you are looking, which is how the bench presents it.
   * A preview control, never written to the wire; what lands is `deploySpin`
   * wherever it was left.
   */
  deployFollow: boolean
  /**
   * LIVE LINK, for an object from the Shard Feed: place it by reference to
   * the author's object (an `a` entry, spec §7.6), so it follows their edits,
   * instead of a copy that stays exactly as placed (ruling B1: copy by
   * default). Size, turns and the snap are the author's then, not this deploy's.
   */
  deployLink: boolean
  /**
   * The bag settings the deploy bar shows and the deploy writes: `H`, the
   * hint, the riddle (lib/hidden.ts BagSettings). The three hint switches
   * (`H`, the sector hint, the contents) start as this device's player last
   * set them, all ON until they touch one (deployHintPrefs.ts, arkinox
   * 2026-11-15), and so does the money switch, OFF until they touch it
   * ("money off by default"); the riddle starts at your existing bag's when
   * the cursor's region holds one (seedDeployBag) and empty when it does not.
   */
  deployBag: BagSettings
  /**
   * The hint a height too large for it took off the bag (heightPatch), put
   * back when the height fits it again: the sector hint, ON in your saved
   * switches but off above height 30, is on again at 30 or lower. Cleared
   * whenever you set the hint yourself (setDeployBag), so an OFF you chose
   * stays off.
   */
  deployHintHeld: HintHeights | null
  /**
   * The bag the controls were seeded from: its region and the settings it had
   * then, or null when they start from the defaults. deploy() compares what
   * you chose with this to tell a change you made from a value you never
   * touched, so a riddle written from another device since is carried
   * forward rather than overwritten (resolveBagSettings). The three hint
   * switches and the money switch always go out as shown (deployHintPrefs.ts
   * asShown).
   */
  deployBagFrom: OwnBag | null
  /** Change some of the bag settings. */
  setDeployBag: (patch: Partial<BagSettings>) => void
  /**
   * Start the controls at this bag's riddle, with the hint and money
   * switches as you last set them, when the region under the cursor changes
   * to one that holds your bag, or back at a new bag's when it moves from one
   * that did to one that does not. Moving between regions with no bag keeps
   * what you set.
   */
  seedDeployBag: (bag: OwnBag | null) => void
  deployStatus: DeployStatus
  /**
   * The last placement that repeats (`repeatable`). A placement lines it up
   * again at once, with every setting as it went out and the STEP kept, so
   * the next copy is one move and one press away (arkinox, 2026-10-23:
   * "Maintain the scale and other settings from the previous placement so we
   * don't have to readjust every time"). useBuilder stands the copy down
   * where BUILD mode ends with the placement, and forgets this when the mode
   * turns on or off. After a CANCEL it stays, for PLACE AGAIN.
   */
  placedLast: PlacedLast | null
  /**
   * PLACE AGAIN: line the last placement up again, with its settings and
   * STEP. False, and nothing changes, while a deploy is up or hiding, or
   * when there is nothing to place again (againName).
   */
  placeAgain: () => boolean
  /** What the deploy is doing right now, for the button: computing, buying, publishing. */
  deployNote: string | null
  /** A seed's work being mined (DECK-0008 §7): the one stage of a hide CANCEL may still stop. */
  deployMining: boolean
  /** A HOSAKA purchase waiting for a yes: the price and the wait. Null when not asking. */
  deployAsk: { sats: number | null; seconds: number | null } | null
  deployError: string | null
  mine: MyDeployment[]
  discovered: Record<string, Hidden>
  /**
   * Only these authors' things are in the world while set: the /demo tour's
   * district steps (DemoScene.curated). Null everywhere else, which is the
   * whole world as always.
   */
  curated: readonly string[] | null
  setCurated: (authors: readonly string[] | null) => void
  deleted: Record<string, true>
  /** Bags taken down from here, by `author:lookupId`: what the public LOOT list matches on. */
  deletedBags: Record<string, true>
  scanning: boolean
  /** The region whose bag is being sent to the relays right now, by lookup id. */
  broadcasting: string | null
  /** Why the last broadcast failed, for the row that asked for it. */
  broadcastError: string | null
  /**
   * The region whose broadcast that was, by lookup id: the item card says
   * why its own LIVE did not go, and never another bag's reason (review of
   * #403: the switch moved onto the card, where the Shards panel's note is
   * out of sight).
   */
  broadcastFailed: string | null
  /** A world item clicked open, by its inner event id. */
  selectedSecret: string | null
  /** Whether the Nearby Loot list is on screen: what is decrypted where you stand. */
  nearbyOpen: boolean
  setNearbyOpen: (open: boolean) => void
  /** What VIEW on a Nearby Loot row will return to (lib/nearbyReturn.ts); null when nothing is pending. */
  nearbyReturn: NearbyReturn | null
  setNearbyReturn: (r: NearbyReturn | null) => void

  /** Place a workshop model; `from` 'workshop' when the bench's DEPLOY did it, so CANCEL goes back there. */
  startDeployShard: (shardId: string, from?: 'workshop') => void
  /** Move a shard you hid (EDIT): the deploy starts at its place, height, size and pose. */
  startEditShard: (eventId: string) => void
  /** `from` 'cashu': lined up by HIDE CASHU, whose draft it goes back to if it is stood down. */
  startDeployMessage: (text: string, from?: 'cashu') => void
  /** Hide a key the composer forged (B1 §3.1). */
  startDeployKey: (key: KeyItem) => void
  /** Leave a card of a blueprint you hold at the build cursor (DECK-0010 §7.3, §7.5). LOCAL only until blueprints go live. */
  startDeployBlueprint: (card: BlueprintCard) => void
  /** SEED: plant a DNA at the build cursor (DECK-0008). Its work is mined at COMMIT. */
  startDeploySeed: (seed: SeedDraft) => void
  /** Hide audio the composer encrypted and uploaded (DECK-0007). */
  startDeployAudio: (audio: AudioItem, opts?: { server?: string; reseal?: boolean }) => void
  /** The FADE stepper: the pending audio's full-volume sphere (a one-shot's trigger zone), in gibsons; undefined for the default, half the way to the wall. */
  setDeployFade: (fade: number | undefined) => void
  /** The silent sphere's radius in gibsons for the audio being placed (DECK-0007 `fade-end`); undefined: the inner sphere plus one step. */
  setDeployFadeEnd: (fadeEnd: number | undefined) => void
  /**
   * Hidden audio's play settings, set on the deploy bar's START, REPEAT and
   * WALK ONLY cards (owner ruling 2026-11-30: out of the compose modal, so
   * they can be tried with the spheres on screen): AUTOPLAY, LOOP, the
   * one-shot's EVERY ENTRY and WALK ONLY, edited in place as FADE is.
   */
  setDeployAudioPlay: (patch: Partial<Pick<AudioItem, 'autoplay' | 'loop' | 'retrigger' | 'walkOnly'>>) => void
  /** Hide a chest as the composer drafted it; its contents are signed (the aimed ones already are) and sealed when it is hidden. */
  startDeployChest: (draft: ChestDraft & { lock: ChestLock }) => void
  /** The hide bar's model row: what the chest being hidden wears. SCALE and WALK start from that model's own. */
  setDeployLook: (look: LookChoice) => void
  /** The rooms the door-name chip's X left this one placement out of (R2), as lib/doors roomOf says them: one X for each room, the innermost first. */
  deployLeaveOut: string[]
  /** Leave this placement out of one more room; null asks every room again. */
  setDeployLeaveOut: (room: string | null) => void
  /**
   * The deploy bar's ROOM card on OUTSIDE (owner ruling 2026-11-30): this one
   * placement left out of the room `room` (its roomOf key), and, when that
   * leaves it at the room's own height, one height above it, so it never
   * lands in the public bag beside the door inside the room's region
   * (DECK-0004 §3.7.4). setDeployLeaveOut alone keeps the height as it was.
   */
  chooseRoomOutside: (room: string, roomHeight: number) => void
  /**
   * The placement joining a room of yours on its own (autoRoomFor): that room,
   * and the height chosen before the room's took its place, which comes back
   * when the cursor leaves the room or the X leaves it out. Null when none.
   */
  deployRoomSnap: { room: string; chosen: number; kept: { up: boolean; follow: boolean; hint: BagSettings['hint'] } } | null
  /** IN ROOM on the ROOM card for a MOVE or EDIT (once SEAL IN ROOM): the thing moved joins the room under it, as a new placement would. Off until asked; every new deploy starts it off. */
  deploySealMove: boolean
  setDeploySealMove: (on: boolean) => void
  /** Join the room under the placement, or leave it, as autoRoomFor says now. Called on every change it depends on; safe to call again. */
  syncRoomSnap: () => void
  /** A door being placed: the height of its own room, when the ROOM HEIGHT row set it; else the height it is hidden at. */
  deployDoorHeight: number | null
  setDeployDoorHeight: (h: number | null) => void
  /** ADD on a door: the height the next placement starts at, the door's (4.8). */
  deployInto: number | null
  /** SEAL A DOOR (4.2): a door on the hide bar to place first. */
  startPlaceDoor: () => void
  /** The door whose SEAL is going out now, or null: its rows wait, and no other SEAL starts (sealIntoRoom). */
  sealingRoom: string | null
  /** DOOR: seal what you already hid in its room, at any height, into it (R3): a rewrite of both bags for each bag they leave, each at the room's height after. A refusal in words, or null. */
  sealIntoRoom: (doorId: string, eventIds: string[]) => Promise<string | null>
  /** EDIT on a door of yours: name and label, and a new lock, which rotates the room key (R10). A refusal in words, or null. */
  resealDoor: (eventId: string, draft: Pick<ChestDraft, 'name' | 'requires'> & { lock: ChestLock }) => Promise<string | null>
  /** DELETE on a door of yours (R12): one of several goes alone; the last moves what is behind it out, or with `contents` deletes it. A refusal in words, or null. */
  deleteDoor: (eventId: string, contents: boolean) => Promise<string | null>
  /** CONVERT TO DOOR on a chest of yours (R13): a door where it stood, the same lock, what it holds in the new room. A refusal in words, or null. */
  convertToDoor: (eventId: string) => Promise<string | null>
  /**
   * An Aurora's entry written into your bag of its room (DECK-0010 §8.8.4): the bag at height 12 whose `d` is the
   * room's lookup id, sealed with the room's key, every other entry carried forward and any older Aurora entry of
   * yours replaced by this one (never a second). LIVE publishes; LOCAL keeps it here. Never a deletion. Resolves to
   * whether a relay took it, or throws in words.
   */
  writeAurora: (entry: NostrEvent, key: Uint8Array, lookupId: string, place: { at: Position; plane: Plane }) => Promise<{ published: boolean; reason?: string }>
  /**
   * Write your bag of room `lookupId` carrying your gravity wells' entries as this device holds them (store/wellOwn.ts;
   * DECK-0010 §8.12.4). `at`: the created_at of the bag signed, when it went out (§8.12.6 counts a writer's minute from it).
   */
  writeWells: (key: Uint8Array, lookupId: string, place: { at: Position; plane: Plane }) => Promise<{ published: boolean; reason?: string; at?: number }>
  /**
   * A Region Marker's entry written into your bag of its room (DECK-0010 §8.19.4), as writeAurora writes an Aurora's:
   * the same height 12 bag, every other entry carried forward, any older Marker entry of yours replaced by this one.
   */
  /**
   * A Region Marker entry of yours written into your bag of its room (DECK-0010 §8.19.4): the bag at `height` (the
   * entry's tier for a sealed tier; 12, the Grid's, for a public tier's sign), every other entry carried forward and
   * your one entry of that tier replaced. Whether a relay took it, or why not.
   */
  writeMarker: (entry: NostrEvent, key: Uint8Array, lookupId: string, place: { at: Position; plane: Plane }, height?: number) => Promise<{ published: boolean; reason?: string }>
  /** SEAL A CHEST (R18): an empty chest on the hide bar to place first; a draft BUILD kept comes back filled. */
  startPlaceChest: (draft?: ChestDraft | null) => void
  /** PLACE CHEST: where it lands is fixed at the build cursor, and the chest modal fills it. */
  placeChest: () => void
  /** MOVE in the chest modal before it is sealed (or closing it): back to the hide bar, the draft kept. */
  unplaceChest: (draft?: ChestDraft) => void
  /** The chest modal's draft, kept on the chest being placed as it is typed, so closing the modal loses nothing. */
  keepChestDraft: (draft: ChestDraft) => void
  /** SEAL & PUBLISH in the chest modal: the draft sealed and hidden where it was placed. */
  sealPlacedChest: (draft: ChestDraft) => Promise<void>
  /** MOVE on a chest of yours: the hide bar, the chest and its look as they are, anywhere. */
  startMoveChest: (eventId: string) => void
  /**
   * MOVE on a key item, a message or hidden audio of yours (movable): the
   * hide bar with it lined up as it stands, at its own height and with its
   * bag's settings, so PLACE where it is changes nothing but its version.
   */
  startMoveItem: (eventId: string) => void
  /**
   * PLACE on an ITEMS row: line up a new instance of it at the build cursor
   * (placeCopyOf), which brings BUILD mode up. Null when lined up; why not,
   * in words, otherwise. A copy lined up again after a placement stands down
   * first; any other deploy lined up refuses.
   */
  placeFromItems: (id: string) => string | null
  /**
   * HIDE AGAIN on a row GONE FROM ITS BAG: a fresh copy (new id, no lineage)
   * hidden in its bag at its place, in the marked row's stead. Resolves to
   * null when it went out, else why not (and the row stays marked).
   */
  hideAgain: (eventId: string) => Promise<string | null>
  /**
   * FORGET on a row GONE FROM ITS BAG: this device's record of it goes.
   * Nothing is published. Refused, in words, for the last copy of a key
   * something of yours is sealed to (keyStillNeeded); null otherwise.
   */
  forgetRow: (eventId: string) => string | null
  /**
   * The keys the last refused step would have dropped (keysLost), for the
   * ARCHIVE it offers beside its words; null otherwise.
   */
  lostKeys: LostKey[] | null
  /** ARCHIVE on a refused step: an archived ITEMS row for each key it would have dropped, so the step can then go ahead. */
  archiveLost: () => void
  /** What a chest of yours holds, as sealed: kept from sealing, else opened with what opens it; a refusal in words otherwise. */
  chestEntries: (eventId: string) => Promise<BagEntry[] | string>
  /** EDIT and ADD on a chest of yours: sealed again with this draft (name, lock, label, contents) where it stands. A refusal in words, or null. */
  resealChest: (eventId: string, draft: ChestDraft & { lock: ChestLock }) => Promise<string | null>
  /**
   * Aim one shard of a chest draft through the deploy bar (arkinox,
   * 2026-10-10): the content at `contentIndex` is lined up as a shard deploy
   * that signs instead of hiding, and the whole draft rides with it. Nothing
   * happens for a content that is not a shard.
   */
  startDeployIntoChest: (draft: ChestDraft, contentIndex: number) => void
  setDeployHeight: (h: number) => void
  /** Set the size this deployment goes out at, inside the same bounds the workshop uses. */
  setDeployUnit: (unit: number) => void
  /** Stand it up, or lay it back on cyberspace axes as it was built. */
  setDeployUp: (up: boolean) => void
  /** Aim the standing shard: a compass bearing, wrapped into 0..359. */
  setDeploySpin: (spin: number) => void
  /** Hand the spin to the camera, or take it back. */
  setDeployFollow: (follow: boolean) => void
  setDeployLink: (link: boolean) => void
  /** Line up an object from the Shard Feed at the build cursor, as a copy. */
  startDeployObject: (object: FeedObject) => void
  /** The highest height the deploy bar offers: this machine's, or HOSAKA's when cloud compute is on. */
  deployCeiling: () => number
  /** Answer the ask: yes goes to HOSAKA, no keeps the shard pending. */
  confirmDeploy: () => void
  declineDeploy: () => void
  /**
   * Drop the lined-up deploy. Not once it is hiding: the key is being
   * computed and the bag sealed, and it finishes where it was placed, so a
   * CANCEL then would only pretend (found in review, 2026-10-07).
   */
  /**
   * Stand the deploy down. `asked` is CANCEL (or Escape) itself, as opposed to
   * BUILD mode ending under it: only then does a deploy from the workshop go
   * back to the workshop. `workshop` sends it back to the workshop on that
   * model in the same write (DONE on a copy, hud/stash.ts donePlacing, whose
   * copy no longer says where it came from).
   */
  cancelDeploy: (asked?: boolean, workshop?: string) => void
  /**
   * What is lined up went somewhere other than the world (`spot` names where: a gravity well's cell in the
   * `?wellbuild=1` sandbox, store/wellShardTurn.ts), nothing signed or sent: the cards go on exactly as after a
   * placement (lined up again, the count, DONE).
   */
  placedElsewhere: (spot: string) => void
  /** Hide the pending thing at the cursor. `confirmed` is the yes to a HOSAKA ask: the price it was for, when it had one. */
  deploy: (confirmed?: boolean | number) => Promise<void>
  /**
   * Take one item out of its bag. `keepObject`: a shard hidden by reference
   * whose object has just been resealed under the same `d` by an EDIT, so the
   * object is the moved shard's now and must not be retracted.
   */
  deleteInstance: (eventId: string, opts?: { keepObject?: boolean }) => Promise<void>
  /**
   * The bag addresses of this identity's own published doors in these
   * regions: a scan asks about their deletions even when no relay sent a bag,
   * because a bag retracted whole from another device sends nothing.
   */
  ownDoorAddresses: (lookupIds: Iterable<string>) => string[]
  /**
   * The bag addresses a scan of these regions asks about deletions of, even
   * when no relay sent the bag: those of your own published rows there, doors
   * or not, and those of the finds on screen read from a bag there. A relay
   * that honoured a retraction sends no bag at all, only the deletion, so
   * asking only about the bags it sent missed exactly that case: another
   * device of the hider, or a scene that had the find (or reopened it from the
   * found cache), kept drawing it, a split build as placeholder cubes once its
   * pieces went with the bag (arkinox, 2026-12-18).
   */
  scanAddresses: (lookupIds: Iterable<string>) => string[]
  /**
   * After a scan: a row of yours whose bag its author (you, from another
   * device) retracted, with no newer bag standing, is gone from it: a door
   * goes (§3.7.8), as publishing there already finds (gatherInners), and any
   * other row is kept, marked GONE FROM ITS BAG (pruneGoneRows), so it is no
   * longer drawn and DEPLOYED still lists it. `bags` are the bags the scan
   * opened (lib/bagVersions.ts), `deletions` the ones it was told of.
   */
  honorRetractions: (lookupIds: Iterable<string>, bags: readonly NostrEvent[], deletions: readonly NostrEvent[]) => void
  /**
   * Before a scan files what it opened: the finds on screen read from an
   * older version of a bag it opened, or from a bag its author deleted, go
   * (lib/bagVersions.ts staleFinds). The newer version files again whatever
   * it still holds (`refiled`, what the scan read), and a chest or a door it
   * still holds keeps what is in it.
   */
  dropStale: (bags: readonly NostrEvent[], deletions: readonly NostrEvent[], refiled: readonly Hidden[]) => void
  /** Take these finds off the screen, with what came out of the chests and stood behind the doors among them. */
  dropFinds: (which: (h: Hidden) => boolean) => void
  /**
   * Take one content out of a chest of yours that this device opened: the
   * chest is sealed again without it and the bag rewritten with the new chest
   * in the old one's place. Resolves to null when done, else the sentence
   * that says why not (not your chest, no key to open it, already gone).
   */
  removeFromChest: (eventId: string) => Promise<string | null>
  /** Send a region's bag to the relays now: what LOCAL deferred. */
  broadcast: (lookupId: string) => Promise<boolean>
  /**
   * Ask the relay what is hidden in one region you hold the key to, and open
   * it. The region's height comes from the held key or your own deployment
   * there, because a bag need not carry `H` (spec §8.6). Resolves to how
   * many items it opened, or -1 when the relays could not be read (the
   * canonical relay refused or was not heard from, and no other relay's bag
   * opened anything).
   */
  /**
   * `reuseFresh`: for the asks a hop makes on its own (the region it crossed, the LOOT profile's destination cubes),
   * a question about the same region still running, or answered whole by every relay in the last few minutes, is
   * reused instead of asked again, resolving to 0 for the latter (lib/regionAsks.ts RESCAN_FRESH_MS). Anything a
   * person asks for asks the relays every time.
   */
  rescan: (lookupId: string, keyHex: string, opts?: { reuseFresh?: boolean }) => Promise<number>
  selectSecret: (eventId: string | null) => void
  /** File what a scan opened. A find this identity wrote joins `mine` as well, whichever device placed it. */
  /**
   * Add finds. Nothing found opens or is held: OPEN opens a chest, TAKE
   * holds (takeFound); only a chest opened by hand before is opened again
   * (store/useOpenedChests). `watched`: found by Cyberspace TV, not in play,
   * so not even that, and its keys, once taken, are held as watched
   * (review of #390).
   */
  addDiscovered: (items: Hidden[], how?: { watched?: boolean }) => void
  /**
   * TAKE on found items, by event id (arkinox, 2026-10-26: "i want to TAKE
   * them"): every keypair item among them that is still found here goes into
   * ITEMS, once. One only Cyberspace TV showed is held as watched, so it
   * opens nothing by itself, as before. Only what is where you are (store/onSite.ts).
   * Returns what was new.
   */
  takeFound: (eventIds: string[]) => HeldItem[]
  /**
   * The items among these that earn the reveal and the toast: never opened on
   * this device before, not this identity's own, not deleted. The scan and a
   * rescan both ask here, so "new" means one thing everywhere.
   */
  freshOf: (items: Hidden[]) => Hidden[]
  setScanning: (scanning: boolean) => void
  /**
   * Prove the round trip a stranger would make: derive the key from the
   * coordinate (discoveryKeyOf), require it to be the key and lookup id this
   * device sealed the bag with, ask the relays, open what comes back.
   * `wrongKey`: the derived key or lookup id is not the stored one, so the bag
   * is sealed where no stranger looks (a wrong key bought from HOSAKA, say);
   * the relay is not asked. `underived`: the derivation itself failed (the
   * region worker crashed or ran out of time), so nothing was compared and the
   * relay was not asked either. A row GONE FROM ITS BAG is not compared, and
   * the relay says it is missing. `refused` means the bag came back and this item is
   * in it, but the format refuses it, so no client can show it; the fix is in
   * the workshop, not on the relay. `unread`: no relay's bag held it, and the
   * canonical relay refused (no AUTH) or was not heard from, so nothing is
   * known either way. Where this device cannot derive the key (above its
   * ceiling, or a room without its door secret) the stored key is used, and
   * `key` says so.
   */
  testDiscovery: (eventId: string) => Promise<DiscoveryResult>
  pendingShard: () => ShardModel | null
  worldItems: () => WorldItem[]
  /**
   * What the world draws: worldItems, less what stays in an opened chest
   * and floats out of it as loot instead (lib/looks.ts keptInChest).
   */
  drawnItems: () => WorldItem[]
  /**
   * What hidden audio is heard from (scene/HiddenAudio): every audio item in
   * worldItems, one that stays in an opened chest included, so audio sealed
   * in a chest autoplays at the chest once it is opened, as it did before
   * the chest ceremony (#533). drawnItems leaves such an item out of what is
   * drawn, never out of what is heard; its card and ITEMS still play it.
   */
  heardAudio: () => WorldItem[]
  /** The clicked item, mine or discovered, as one shape. */
  secretByEvent: (eventId: string) => WorldItem | null
}

/** The store's list until followIdentity has read the identity's own. */
const NOT_READ_YET: MyDeployment[] = []
/**
 * Event ids this device has ever opened, newest last. `discovered` is memory
 * only and starts empty on every load, so without this the first scan after a
 * reload revealed everything it opened again, with the decode and the toast,
 * as if it had never been found (arkinox, 2026-09-25). Ids only: the items
 * themselves are refetched from the relay as they always were.
 */
const SEEN_KEY = 'onosendai:seen'
/** Enough for years of finds; the oldest fall off past it. */
const SEEN_MAX = 5000

function loadSeen(): Set<string> {
  try {
    const list = JSON.parse(kvGet(SEEN_KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [])
  } catch { return new Set() }
}
const seen = loadSeen()

/**
 * Finds that came in play this session (a scan, a chest opened, the found
 * cache's played bags), by event id, for one identity: switching identity
 * starts it over, so what another identity found in play never makes a find
 * TV showed this one a played key (review of #519). A find not among them
 * was only shown by Cyberspace TV, and TAKE holds it as watched (takeFound).
 */
const played = { owner: '', ids: new Set<string>() }
function playedFinds(owner: string): Set<string> {
  if (played.owner !== owner) { played.owner = owner; played.ids = new Set() }
  return played.ids
}

function remember(ids: string[]): void {
  let added = false
  for (const id of ids) if (!seen.has(id)) { seen.add(id); added = true }
  if (!added) return
  const list = [...seen].slice(-SEEN_MAX)
  if (list.length < seen.size) { seen.clear(); for (const id of list) seen.add(id) }
  try { kvSet(SEEN_KEY, JSON.stringify(list)) } catch { /* quota or private mode */ }
}
const DELETED_KEY = 'onosendai:deployments-deleted'
/** Bags this identity has taken down, by `author:lookupId`, which is a loot row's own key. */
const DELETED_BAGS_KEY = 'onosendai:bags-deleted'

/**
 * A row whose shard cannot be drawn. It stays stored and is never listed: drawing
 * one throws during render, and placing a fractional unit throws above the boundary.
 */
function unreadable(d: MyDeployment): boolean {
  if (!d?.shard) return false
  try {
    const s = normalizeStored(d.shard)
    return !Array.isArray(s.vertices) || !Array.isArray(s.faces) || clampUnit(s.unit) !== s.unit
  } catch { return true }
}

/** A stored row as the app reads it. Only for a row that is not unreadable. */
function normalizedRow(d: MyDeployment): MyDeployment {
  if (d.shard) return { ...d, shard: normalizeStored(d.shard) }
  if (!d.chest) return d
  // A chest's look is stored once, in its inner event (storedRow). What its lock asks for is read from there
  // too, never from the row: a tab of an older build may have signed it again since.
  const read = chestItemOf(d.inner)
  const { melody: _was, ...chest } = d.chest
  void _was
  const look = chest.look ?? read?.look
  return { ...d, chest: { ...chest, ...(look ? { look } : {}), ...(read?.melody ? { melody: read.melody } : {}) } }
}

function loadMine(owner: string): MyDeployment[] {
  const out: MyDeployment[] = []
  for (const { row, sig } of entriesIn(owner)) {
    if (!isListed(row) || unreadable(row)) continue
    const d = normalizedRow(row)
    noteStored(d, sig, owner)
    out.push(d)
  }
  return out
}

/**
 * A row as stored. A chest's look is in its inner event already, and a built-in's
 * is some 20 KB a side: kept twice it was 39,800 bytes a row. It comes back from
 * the inner event on load (normalizedRow).
 */
function storedRow(row: MyDeployment): string {
  // A shard past 64 units is stored so an older tab reads it the same (olderReaders.ts).
  const d = row.shard ? { ...row, shard: forOlderReaders(row.shard) } : row
  if (!d.chest?.look) return JSON.stringify(d)
  const { look: _inInner, ...chest } = d.chest
  void _inInner
  return JSON.stringify({ ...d, chest })
}

export function storedMine(mine: readonly MyDeployment[]): string {
  return `[${mine.map(storedRow).join(',')}]`
}

export const BAG_NOT_READ = 'No relay answered, so this bag could not be read. Nothing was changed. Try again when one answers.'
const SWITCHED = 'You switched identity while this was on its way, so it was not sent.'

/**
 * Where a placement refused because the identity switched while it was on its way goes: back to the identity that
 * lined it up (useBuilder files it as that identity's draft), never to the one signed in now. useBuilder registers
 * this: it imports this store, so this store cannot import it.
 */
let handBackOnSwitch: ((owner: string, pending: DeployPending) => void) | null = null
export function onSwitchHandBack(fn: (owner: string, pending: DeployPending) => void): void { handBackOnSwitch = fn }
/** The room's newest bag does not open with its key (lib/hidden.ts BagUnreadable): its rows are left as they are. */
const ROOM_UNREADABLE = 'The room behind this door does not open with its key. Nothing has changed.'
/** The deploy bar's note while a hide waits for a HIDE AGAIN or BROADCAST to land (holdBags). */
const BAG_WAIT_NOTE = 'Waiting for a bag already going out'
/** The hide waiting on the bag lock, if one is: CANCEL may end it, since it has signed nothing yet. */
let deployWaiting: DeployPending | null = null

/**
 * Chests sealed here that hold blueprint cards, by their sealed payload, and
 * how many (sealChest). A chest's payload is the same through every reseal of
 * its event that keeps its contents, and the chest's own row keeps what it
 * sealed (MyDeployment `sealed`) for after a reload.
 */
const cardPayloads = new Map<string, number>()

/** For tests: forget what this session knows of chests' cards, as a reload does. */
export function forgetCardMemory(): void {
  cardPayloads.clear()
}
/** Bags signed here that carry a blueprint card while cards stay on this device: never sent to a relay (signBag, publishBag, sendBag). */
const cardBags = new WeakSet<NostrEvent>()
/** Bags signed here that hold a melody lock of yours while those stay on this device (melodyHeld): never sent to a relay either, whatever wrote them. */
const melodyBags = new WeakSet<NostrEvent>()
/** Why a signed bag is never sent, or null. */
const keptHere = (bag: NostrEvent): string | null => (cardBags.has(bag) ? CARDS_LOCAL_NOTE : melodyBags.has(bag) ? melodyWords().note : null)

/** How many blueprint cards a list of entries carries inline. */
function cardsAmong(entries: readonly BagEntry[] | undefined): number {
  let n = 0
  for (const e of entries ?? []) if (!isReference(e) && e.kind === BLUEPRINT_KIND) n++
  return n
}

/**
 * Whether a bag of yours stays on this device because it carries a blueprint
 * card (BLUEPRINT_RELAY_READY false): a card of yours in it, or a chest of
 * yours in it that holds one, by this device's rows. `except` is a row
 * leaving the bag in this very write (DELETE): once the last card is out, the
 * bag goes LIVE again as before.
 */
function cardsKeepLocal(rows: readonly MyDeployment[], lookupId: string, except?: string): boolean {
  if (BLUEPRINT_RELAY_READY) return false
  return rows.some((d) => d.lookupId === lookupId && d.eventId !== except && d.goneFrom === undefined && (d.type === 'blueprint' || (d.type === 'chest' && cardsAmong(d.sealed) > 0)))
}

/**
 * The blueprint cards a bag of yours carries (DECK-0010 §7.6): whether it
 * carries any, inline, in a sealed entry, or inside one of its chests, and
 * how many each chest holds, by the chest's event id, for its `contents`
 * count. A chest's contents are known from its payload (cardPayloads) or from
 * its row (`sealed`). A chest of yours in this bag that held a card keeps the
 * bag LOCAL even when its new event is not known yet (a reseal while taking
 * something out of it).
 */
export function cardsInBag(entries: readonly BagEntry[], rows: readonly MyDeployment[], lookupId: string): { held: boolean; inChests: Map<string, number> } {
  const inChests = new Map<string, number>()
  let held = false
  for (const e of entries) {
    // A sealed entry (spec §7.6 overflow) is read as the item it carries: a card, or a chest that may hold one.
    const item = isReference(e) ? sealedItemOf(e) : e
    if (!item) continue
    if (item.kind === BLUEPRINT_KIND) { held = true; continue }
    if (item.kind !== CHEST_KIND) continue
    // Matched by its payload as well as its id: a moved chest is a new item carrying the same sealed contents.
    const n = cardPayloads.get(item.content) ?? cardsAmong(rows.find((d) => d.eventId === item.id || d.chest?.payload === item.content)?.sealed)
    if (n > 0) { inChests.set(item.id, n); held = true }
  }
  if (!held && rows.some((d) => d.lookupId === lookupId && d.type === 'chest' && cardsAmong(d.sealed) > 0)) held = true
  return { held, inChests }
}

/** What this list leaves out but must stay stored: rows no list shows. */
const notShown = (d: MyDeployment | null): boolean => !isListed(d) || unreadable(d)

/** What a scan brings back, said after every reason a record was not kept. */
const SCAN_BRINGS_IT_BACK = 'If it went LIVE, a scan where you hid it brings it back.'
/**
 * Why the record of what you hid was not kept, in plain words (hiddenStorage
 * SaveTrouble). "No room" only when the browser said so: the owner was told his
 * phone had no room while it used 327 MB of 2 GB (2026-11-22).
 */
export const NOT_SAVED_WHY: Record<SaveTrouble, string> = {
  full: `This device has no room left for the record of what you hid. ${SCAN_BRINGS_IT_BACK}`,
  fallback: `Storage did not open when this page loaded, and the small backup used instead is full. Reload the page to try storage again. ${SCAN_BRINGS_IT_BACK}`,
  slow: `This device's storage did not answer in time, so the record of what you hid is not kept yet. This page tries again with your next change. ${SCAN_BRINGS_IT_BACK}`,
  refused: `The browser would not keep the record of what you hid. This page tries again with your next change. ${SCAN_BRINGS_IT_BACK}`,
}

/**
 * A save that did not land, told once it is known not to: a write that was only
 * slow and then landed says nothing. What you hid is on the relays if it went
 * LIVE, but this device forgets it on a reload: say so, rather than lose your
 * own record in silence. It shows whatever is open.
 */
async function sayNotSaved(r: SaveResult, owner: string): Promise<void> {
  let trouble = r.trouble ?? 'refused'
  if (r.late) {
    const late = await r.late
    if (late === null) return
    // Up to a minute later: not over another identity's screen.
    if (useCyberspace.getState().identity.pubkey !== owner) return
    trouble = late
  }
  useToast.getState().show({ label: 'NOT SAVED ON THIS DEVICE', meta: NOT_SAVED_WHY[trouble], mark: 'build' })
}

/** Whether the list reached disk. Only what changed is written. When it did not, a toast says why (sayNotSaved). */
function saveMine(mine: MyDeployment[], owner = useCyberspace.getState().identity.pubkey): Promise<boolean> {
  return saveRowsResult(owner, sealedStateOf(mine), storedRow, notShown).then((r) => {
    if (!r.ok) void sayNotSaved(r, owner)
    return r.ok
  })
}

/** One identity's rows: the store's while it is the one signed in, its own stored ones once it is not. */
function rowsOf(owner: string): MyDeployment[] {
  return useCyberspace.getState().identity.pubkey === owner ? useShards.getState().mine : loadMine(owner)
}

/** Write one identity's rows where rowsOf reads them, so work a switch landed during never touches the next identity's list. */
function commitRows(owner: string, rows: MyDeployment[]): Promise<boolean> {
  const next = sealedStateOf(rows)
  if (useCyberspace.getState().identity.pubkey === owner) useShards.setState({ mine: next })
  return saveMine(next, owner)
}

/** These rows with the sealed state this session knows (withSealedState): the same array when nothing changes. */
function sealedStateOf(rows: MyDeployment[]): MyDeployment[] {
  if (sealedByItem.size === 0) return rows
  let changed = false
  const out = rows.map((d) => { const n = withSealedState(d); if (n !== d) changed = true; return n })
  return changed ? out : rows
}

/** The unclaimed rows that could be claimed: a reference with what opens its bag, not deleted here. */
function claimableRows(): MyDeployment[] {
  const deleted = loadDeleted()
  return entriesIn(UNCLAIMED).flatMap((e) => (e.row?.ref && e.row.inner && e.row.keyHex && e.row.lookupId && !deleted[e.row.eventId] ? [e.row] : []))
}

/**
 * Move to this identity the unclaimed rows its own bags name. The bag's signature
 * says who placed what it names, and only the row's own key opens it. A row no
 * relay can vouch for yet stays unclaimed and is asked about on the next load.
 * It asks for all of this identity's bags and looks here, so the relays never
 * learn that another identity's lookup ids are on this device.
 */
async function claimUnclaimed(owner: string): Promise<void> {
  const rows = claimableRows().filter((d) => !unreadable(d))
  if (rows.length === 0) return
  const bags = await query({ kinds: [HIDDEN_KIND], authors: [owner] })
  const claimed: MyDeployment[] = []
  for (const d of rows) {
    for (const bag of bags) {
      if (bag.pubkey !== owner || bag.tags.find((t) => t[0] === 'd')?.[1] !== d.lookupId) continue
      const entries = await bagEntries(bag, hexToBytes(d.keyHex)).catch(() => [])
      if (entries.some((e) => standsFor(e, d))) { claimed.push(d); break }
    }
  }
  if (claimed.length === 0) return
  const have = new Set(rowsOf(owner).map((d) => d.eventId))
  const added = claimed.filter((d) => !have.has(d.eventId)).map(normalizedRow)
  // Committed to the owner first, and taken off the unclaimed only once that reached disk.
  if (!await commitRows(owner, [...rowsOf(owner), ...added])) return
  const gone = new Set(claimed.map((d) => d.eventId))
  const left = entriesIn(UNCLAIMED).flatMap((e) => (e.row && !gone.has(e.row.eventId) ? [e.row] : []))
  await saveRows(UNCLAIMED, left, JSON.stringify, (d) => d === null)
}

function loadDeleted(): Record<string, true> {
  try {
    const raw = kvGet(DELETED_KEY)
    if (!raw) return {}
    const list = JSON.parse(raw)
    const out: Record<string, true> = {}
    if (Array.isArray(list)) for (const id of list) if (typeof id === 'string') out[id] = true
    return out
  } catch { return {} }
}

function saveDeleted(deleted: Record<string, true>): void {
  try { kvSet(DELETED_KEY, JSON.stringify(Object.keys(deleted))) } catch { /* quota or private mode */ }
}

/**
 * The bags this identity has taken down.
 *
 * `deleted` above is keyed by the event id of the thing inside a bag, which
 * is the right key for the Stash and for a scan. The public LOOT list is a
 * list of bags, keyed by author and lookup id, and it never asked the Stash
 * anything, so a bag taken down still appeared there. This is the key that
 * list can match, and it lives on disk because that list survives a reload.
 */
export function loadDeletedBags(): Record<string, true> {
  try {
    const raw = localStorage.getItem(DELETED_BAGS_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    const out: Record<string, true> = {}
    if (Array.isArray(list)) for (const k of list) if (typeof k === 'string') out[k] = true
    return out
  } catch {
    return {}
  }
}

function saveDeletedBags(bags: Record<string, true>): void {
  try { localStorage.setItem(DELETED_BAGS_KEY, JSON.stringify(Object.keys(bags))) } catch { /* quota or private mode */ }
}

/**
 * How TEST DISCOVERY gets the key of a bag of yours. `derived`: from the
 * coordinate, as a stranger would (in a room, the room key from the derived
 * region key and the door secret, DECK-0004 §3.7.2), always off the main
 * thread. `stored`: the key this device sealed it with, because this device
 * cannot derive the region key at its height (`height`, above localKeyCeiling)
 * or holds no secret for its door (`door`). Decided without deriving anything,
 * so a card may ask it while it renders.
 */
export type DiscoveryKey = { via: 'derived' } | { via: 'stored'; why: 'height' | 'door'; height: number }

/** What TEST DISCOVERY found, and with which key (DiscoveryKey). */
export interface DiscoveryResult {
  outcome: 'found' | 'missing' | 'refused' | 'unread' | 'wrongKey' | 'underived'
  key: DiscoveryKey
}

/** Which key TEST DISCOVERY will use for a bag of yours (DiscoveryKey): a comparison, never a derivation. */
export function discoveryKeyOf(item: Pick<MyDeployment, 'height' | 'room'>, me: string): DiscoveryKey {
  if (item.height > localKeyCeiling()) return { via: 'stored', why: 'height', height: item.height }
  if (item.room && !doorSecret(me, item.room.doorId)) return { via: 'stored', why: 'door', height: item.height }
  return { via: 'derived' }
}

export function positionOf(d: { at: { x: string; y: string; z: string } }): Position {
  return { x: BigInt(d.at.x), y: BigInt(d.at.y), z: BigInt(d.at.z) }
}

/** The reverse: a position as the decimal strings a deployment keeps. */
/** The relays that took an event, as publishMany says (normalized), or `asked` when it did not say which. */
function tookOf(r: { ok: boolean; accepted?: string[] }, asked: string[] = relaySet()): string[] {
  return r.ok ? r.accepted ?? asked : []
}

function storedAt(p: Position): { x: string; y: string; z: string } {
  return { x: p.x.toString(), y: p.y.toString(), z: p.z.toString() }
}

/** What a deployment contributes to its region's bag: the reference if it has one (an object's, or a sealed entry's), else the inner event. */
function entryOf(d: Pick<MyDeployment, 'inner' | 'ref' | 'sealedRef'>): BagEntry {
  return d.ref ?? d.sealedRef ?? d.inner
}

/**
 * Every key an entry answers to: its entryKey, and for a reference to a sealed
 * entry whose item is known (read, or kept when sealed: lib/sealed.ts), that
 * item's id too. The same item inline and sealed is one entry.
 */
function entryKeys(e: BagEntry): string[] {
  const item = isReference(e) && isSealedRef(e) ? sealedItemOf(e) : undefined
  return item ? [entryKey(e), item.id] : [entryKey(e)]
}

/** Every key these entries answer to (entryKeys). */
function heldKeys(entries: readonly BagEntry[]): Set<string> {
  return new Set(entries.flatMap(entryKeys))
}

/** Whether a write of `written` puts more items into the bag than it takes out (lib/bagFit.ts addsEntries), by entryKeys. */
function addsTo(written: readonly BagEntry[], before: readonly BagEntry[]): boolean {
  return addsEntries(written, before, entryKeys)
}

/** Whether a set of entry keys (heldKeys) holds this row: by its entry, or, for an item carried inline or sealed, by the item's id. */
function rowHeld(held: ReadonlySet<string>, d: Pick<MyDeployment, 'inner' | 'ref' | 'sealedRef'>): boolean {
  return held.has(entryKey(entryOf(d))) || (!d.ref && held.has(d.inner.id))
}

/**
 * Whether an entry of a bag stands for this row: its very entry, or its item
 * inline or in a sealed entry. A row this device has not yet seen sealed (or
 * unsealed) from another device still finds its entry, so a move or DELETE
 * takes out the one the bag holds, never leaving it behind.
 */
function standsFor(e: BagEntry, d: Pick<MyDeployment, 'inner' | 'ref' | 'sealedRef'>): boolean {
  if (entryKey(e) === entryKey(entryOf(d))) return true
  if (d.ref) return false
  return isReference(e) ? sealedItemOf(e)?.id === d.inner.id : e.id === d.inner.id
}

/** Union of bag entries by identity (event id, the reference's target, or the item a sealed entry holds), order preserved. */
function mergeEntries(a: BagEntry[], b: BagEntry[]): BagEntry[] {
  const seen = heldKeys(a)
  const out = a.slice()
  for (const e of b) {
    const ks = entryKeys(e)
    if (ks.some((k) => seen.has(k))) continue
    for (const k of ks) seen.add(k)
    out.push(e)
  }
  return out
}

/**
 * Where this session sealed an item of yours, by the item's id: which bag, the
 * reference, and the signed sealed entry (store signBag). A row written after
 * its bag was signed (a hide whose item went out sealed) takes it on when it is
 * committed (withSealedState), so every path that records a row records it
 * sealed without knowing it was.
 */
const sealedByItem = new Map<string, { lookupId: string; ref: Reference; event: NostrEvent }>()

/**
 * The plane of every room bag this session derived the lookup id of, by that
 * lookup id. A room is in its door's plane and holds no other (DECK-0004
 * §3.7.2, One plane), while an ordinary bag holds a region and its twin
 * (spec §7.6 Planes): gatherInners reads this to drop, from a room bag's
 * rewrite, an entry whose C is in the other plane, as invalid.
 */
const roomPlanes = new Map<string, Plane>()

/** A room's lookup id (DECK-0004 §3.7.2), recorded with its door's plane (roomPlanes). */
function roomLookupIn(key: Uint8Array, plane: Plane): string {
  const lookupId = roomLookupId(key)
  roomPlanes.set(lookupId, plane)
  return lookupId
}

/** The plane a bag entry names: an item's C, a reference's coordinate; null when it names none. */
function planeOfEntry(e: BagEntry): Plane | null {
  if (isReference(e)) {
    const c = e[3]
    return typeof c === 'string' && /^[0-9a-f]{64}$/.test(c) ? (parseInt(c[63], 16) & 1) as Plane : null
  }
  return eventPlace(e)?.plane ?? null
}

/** A bag's entries as a rewrite starts from them (gatherInners): the relays' and this device's, its settings, and the relays' newest version alone. */
interface Gathered {
  entries: BagEntry[]
  settings: BagSettings | null
  /** The relays' newest version of the bag, as read; [] when a relay answered with none; null when none was read (LOCAL, or no relay answered). */
  relay: BagEntry[] | null
}

/** The relays' newest version beside the entries gatherInners answered (gathered): signBag looks its `before` up here. */
const relayBagOf = new WeakMap<BagEntry[], BagEntry[]>()

/**
 * Fresh sealed entries that went out for a bag whose fate is not known (a
 * timeout: lib/sealed.ts SendResult `unsettled`), by owner and bag, until the
 * next write of that bag settles them: one it names stays, one it does not is
 * retracted once it is out. Session-local: a reload before then leaves them
 * on the relays, still sealed under the bag's key, which only that key opens.
 */
const unsettledSealed = new Map<string, Map<string, { ref: Reference; event: NostrEvent }>>()
const unsettledKey = (owner: string, lookupId: string): string => `${owner}:${lookupId}`

/** Forget what this session sealed (sealedByItem, unsettledSealed): on a change of identity, and in tests. */
export function forgetSealedState(): void {
  sealedByItem.clear()
  unsettledSealed.clear()
  // The keys a split build's pieces open with were this identity's bags' keys.
  forgetPieceKeys()
  notedPieces = new WeakSet()
  // The finds held now are the last identity's until the scan clears them: their keys are not noted again.
  try { stalePieceFinds = useShards.getState().discovered } catch { stalePieceFinds = null }
}

/** The finds of the identity signed out, until they are replaced: never noted for the one signed in. */
let stalePieceFinds: Record<string, Hidden> | null = null

/** Rows and finds whose pieces' keys are noted already (notePiecesOf): a list changes often, its items seldom. */
let notedPieces = new WeakSet<object>()

/**
 * Note, for every shard this device holds with its bag's key (your rows, and
 * what a scan found), the key its sealed pieces open with (lib/pieceKeys.ts):
 * a split build then draws whole wherever it is drawn. Only addresses under the
 * shard's own signer, the pubkey that counts (DECK-0003 §1.10).
 */
function notePiecesOf(s: Pick<ShardsState, 'mine' | 'discovered'>): void {
  for (const d of s.mine) {
    if (notedPieces.has(d)) continue
    notedPieces.add(d)
    if (d.shard && d.keyHex) notePieceKeys(d.shard, d.inner?.pubkey, d.keyHex)
  }
  if (s.discovered === stalePieceFinds) return
  stalePieceFinds = null
  for (const h of Object.values(s.discovered)) {
    if (notedPieces.has(h)) continue
    notedPieces.add(h)
    if (h.shard && h.keyHex) notePieceKeys(h.shard, h.inner?.pubkey ?? h.author, h.keyHex)
  }
}

/** A row with the sealed entry this session put its item in, or without one its bag no longer has it in. */
function withSealedState(d: MyDeployment): MyDeployment {
  if (d.ref) return d
  const s = sealedByItem.get(d.inner?.id ?? '')
  if (!s || s.lookupId !== d.lookupId) return d
  if (d.sealedRef && entryKey(d.sealedRef) === entryKey(s.ref) && d.sealedEvent?.id === s.event.id) return d
  return { ...d, sealedRef: s.ref, sealedEvent: s.event }
}

/**
 * An inline item as it will be written, before anything is signed, to measure
 * its bag: its own canonical id, and a signature's length of stand-in (a
 * rumor carries none). The id is the one signing gives it, so what is measured
 * is keyed as what is written.
 */
function plannedItem(template: EventTemplate, owner: string, asRumor: boolean): NostrEvent {
  if (asRumor) return rumorOf(template, owner) as NostrEvent
  // Every signer adds ONOSENDAI's client tag (lib/client.ts): measured and hashed with it, as it is signed.
  const signed = attributed(template)
  return { ...signed, pubkey: owner, id: getEventHash({ ...signed, pubkey: owner }), sig: '0'.repeat(128) }
}

/**
 * The relay hint a reference is measured with before its object goes out: the
 * longest URL it could name. The object's reference names the relay that took
 * it (republish), never a longer one, so a bag measured this way still fits.
 */
function widestHint(): string {
  return relaySet().reduce((a, b) => (b.length > a.length ? b : a), '')
}

/**
 * The relay hint a sealed entry's reference carries: none, the empty string,
 * which spec §7.6 References allows ("It MAY be the empty string"). The bag is
 * signed before anything is sent, so a hint must be chosen before any relay
 * has answered; naming one made that relay the one that had to take every
 * sealed entry, and a single relay that refused kind 33335 stopped every
 * write to a full bag (review of #645, B1). With no hint, any of your relays
 * that takes the entry will do (lib/sealed.ts sendBagWithSealed), and the bag
 * goes only to those that took them all. A reader loses nothing: ONOSENDAI,
 * as the spec asks, looks first on the relays where it found the bag, and
 * never dials a hinted relay it does not already use.
 */
function sealHint(): string {
  return ''
}

/** A fresh `d` for one placement of an object: 16 random bytes, derived from nothing (DECK-0003 §3.4). */
function placementId(): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(16)))
}

/**
 * A per-region clock so each rewrite of a bag is strictly newer than the last,
 * which is what makes the relay keep the new one (addressable replacement takes
 * the greatest created_at). Session-local; seeded from what is already on disk,
 * and moved past the relay's newest bag (gatherInners).
 *
 * It follows the relay's newest bag wherever that is, even past this device's
 * clock: a bag dated older than the one the relays hold is dropped by some
 * relays without a word and refused by others, and either way the hide is lost
 * (review of #599). It moves past this device's clock only by what the relays
 * hold or by one second a rewrite, never by a guess. Only a bag the relays
 * hold dated more than BAG_CLOCK_REFUSE_S ahead of this device's clock stops
 * it, in words: a rewrite newer than that would be refused for its date.
 */
export const BAG_CLOCK_REFUSE_S = 24 * 60 * 60
export const BAG_CLOCK_AHEAD = 'A bag from another of your devices is dated more than a day ahead. Nothing was sent. Fix that device\u2019s clock, then try again.'
const bagClock = new Map<string, number>()
export function nextBagAt(lookupId: string): number {
  const now = Math.floor(Date.now() / 1000)
  const at = Math.max(now, (bagClock.get(lookupId) ?? 0) + 1)
  if (at > now + BAG_CLOCK_REFUSE_S) throw new Error(BAG_CLOCK_AHEAD)
  bagClock.set(lookupId, at)
  return at
}

/** Note a bag the relays hold, so the next rewrite here is newer than it (nextBagAt). */
export function noteBagAt(lookupId: string, createdAt: number): void {
  bagClock.set(lookupId, Math.max(bagClock.get(lookupId) ?? 0, createdAt))
}

/** True while the deploy lined up is edited in place: still the same deploy, so its STEP stays (the subscription at the bottom). */
let editingPending = false

/** Whether the change being written is the cards editing what is lined up (a new object, the same deploy): for subscribers. */
export function pendingEdited(): boolean {
  return editingPending
}

// Set when the store is made (quietBags); declared first, as the store sets it while it is made.
let bagsQuietNow: () => Promise<void> = async () => {}

/**
 * Until no placement, SEAL or bag rewrite of this device is running (quietBags): what a
 * room fetched in the background, a reopening after a scan too (store/rooms reopenRoom),
 * waits for before it is filed, so it never lands in the middle of a write.
 */
export function bagsQuiet(): Promise<void> { return bagsQuietNow() }

export const useShards = create<ShardsState>((set, get) => {
  const cyber = () => useCyberspace.getState()

  /** The bag addresses of this identity's own published rows in these regions, doors or not (scanAddresses, honorRetractions). */
  function ownRowAddresses(lookupIds: ReadonlySet<string>): string[] {
    const me = cyber().identity.pubkey
    const ids = new Set(get().mine.filter((d) => lookupIds.has(d.lookupId) && d.inner.pubkey === me && d.published).map((d) => d.lookupId))
    return [...ids].map((id) => `${HIDDEN_KIND}:${me}:${id}`)
  }

  /** One region asked now, its bags opened and filed (rescan): how many items it opened (-1: the relays could not be read), and whether every relay answered. */
  async function rescanNow(lookupId: string, keyHex: string): Promise<{ found: number; whole: boolean }> {
    set({ scanning: true })
    try {
      // The canonical relay refused (no AUTH) or was not heard from: that is
      // not "nothing there". What another relay sent is opened, as before;
      // with nothing opened it reads FAILED, not NONE, and nothing is dropped.
      const asked = await queryChecked({ kinds: [HIDDEN_KIND], '#d': [lookupId] })
      // Newer than any question a discovery scan shares about this region: one sharing an older answer would
      // open the bag as it was and file it again over what is filed below (lib/regionAsks.ts).
      forgetRegionAsks([lookupId])
      if (asked.trouble && asked.events.length === 0) return { found: -1, whole: false }
      // One version per bag, the newest, none its author deleted (lib/bagVersions.ts).
      const { bags: events, deletions } = await bagsToOpen(asked.events, query, get().scanAddresses([lookupId]))
      // The region's height, so a bag without `H` reads at its true size: a
      // held cube's height, or your own deployment's. A box key (one height
      // per axis) is not a cube and says nothing here; `H` then decides.
      const held = useSecrets.getState().keys[lookupId]
      const cube = held && (!held.heights || (held.heights.x === held.heights.y && held.heights.y === held.heights.z)) ? held.height : undefined
      const height = cube ?? get().mine.find((d) => d.lookupId === lookupId)?.height
      // A bag that does not open with this key is not current: what an older
      // version of it gave stays, and the rest still open (lib/hidden.ts BagUnreadable).
      const opened = await openInTurn(events, (ev) => ({ author: ev.pubkey, height: height ?? 0 }), (ev, turn) => unbagRemembered(ev, hexToBytes(keyHex), resolveReference, undefined, height, turn).catch(() => null))
      const found = opened.flatMap((items) => items ?? [])
      const read = events.filter((_, i) => opened[i] !== null)
      // What this scan opened for the first time gets the ceremony: the
      // decode in the scene and the chip that says how many.
      const fresh = get().freshOf(found)
      // What is gone from the bag is known only from the canonical relay's answer.
      if (!asked.trouble) get().dropStale(read, deletions, found)
      if (found.length > 0) get().addDiscovered(found)
      get().honorRetractions([lookupId], events, deletions)
      if (fresh.length > 0) useCeremony.getState().mark(fresh)
      // Whole: no relay refused or went unheard, so a hop may take this as the region's answer for a while.
      return { found: asked.trouble && found.length === 0 ? -1 : found.length, whole: !asked.trouble && asked.whole === true }
    } catch {
      return { found: -1, whole: false }
    } finally {
      set({ scanning: false })
    }
  }


  /**
   * Take down an object hidden by reference (NIP-09), once no bag names it. The same deletion RETRACT sends for a public object (lib/published.ts).
   * Only ever signed by the object's own author: after a switch, the identity signed in
   * now would publish a deletion naming the last one's object, which no relay honors and
   * which ties the two keys together in public (review of #597).
   */
  async function retractObject(object: NostrEvent, relays: string[] = relaySet()): Promise<void> {
    if (cyber().identity.pubkey !== object.pubkey) throw new Error(SWITCHED)
    const d = object.tags.find((t) => t[0] === 'd')?.[1] ?? ''
    const del = await cyber().signEvent(retractionTemplate(object.pubkey, d, object.id, Math.floor(Date.now() / 1000), 'hidden object removed'))
    await publishMany(relays, del)
  }

  /**
   * Take down sealed looks (DECK-0004 §3.6) by address, once no bag of yours
   * names the chest that named them: NIP-09 by address, as a removed hidden
   * object is taken down, so the preview does not sit on the relays for good.
   * Never one another row of yours still names (a chest moved and its old row
   * not yet gone), and only one that is a sealed look: the event at the address
   * is fetched first and must be the owner's encrypted hidden object, since a
   * FEED look of your own published object has the same shape and its object is
   * public, placed elsewhere too, and never this client's to take down. Every
   * signature is the owner's, checked before each one (review: a switch midway
   * would tie two identities together in public).
   */
  async function retractSealedLooks(addresses: readonly string[], owner: string, relays: string[] = relaySet(), exceptRow?: string): Promise<void> {
    const named = new Set(rowsOf(owner).filter((d) => d.eventId !== exceptRow && d.chest?.look).flatMap((d) => sealedLookAddresses(d.chest!.look, owner)))
    for (const address of addresses) {
      if (named.has(address) || !address.startsWith(`${OBJECT_KIND}:${owner}:`)) continue
      const d = address.slice(`${OBJECT_KIND}:${owner}:`.length)
      try {
        const ev = await fetchLookObject(['a', address, ''])
        const enc = ev?.tags.find((t) => t[0] === 'encrypted')
        if (!ev || ev.pubkey !== owner || dOf(ev) !== d || !enc || enc[3] !== REGION_KEY_DERIVATION) continue
        if (cyber().identity.pubkey !== owner) return
        const del = await cyber().signEvent(retractionTemplate(owner, d, ev.id, Math.floor(Date.now() / 1000), 'hidden object removed'))
        await publishMany(relays, del)
      } catch { /* best effort, as a removed shard's object */ }
      forgetReference(['a', address, ''])
    }
  }

  /**
   * Take down a split build's sealed pieces (lib/pieces.ts) by address, once no
   * bag of yours names the shard that placed them: NIP-09, as a removed hidden
   * object is. Each address is fetched and opened with the row's own bag key
   * first, at any depth: only a hidden object of the owner's that opens with it
   * is ever taken down, so a public object of yours placed by a live link never
   * is. Never one another row of yours still names. Every signature is the
   * owner's, checked before each one.
   */
  async function retractPieces(item: MyDeployment, owner: string, relays: string[]): Promise<void> {
    if (!item.shard) return
    const found = await sealedPiecesOf(item.shard, owner, item.keyHex, fetchHiddenObject).catch(() => null)
    if (!found) return
    const named = new Set(rowsOf(owner).filter((d) => d.eventId !== item.eventId).flatMap((d) => [...(d.pieces ?? []), ...(d.shard ? pieceAddresses(d.shard, owner) : [])]))
    // What a named piece places is named too, at any depth (a row learned from the relays lists only its top).
    for (let grew = true; grew;) {
      grew = false
      for (const p of found.pieces) {
        if (!named.has(p.address)) continue
        for (const a of pieceAddresses(p.payload, owner)) if (!named.has(a)) { named.add(a); grew = true }
      }
    }
    for (const p of found.pieces) {
      if (named.has(p.address)) continue
      if (cyber().identity.pubkey !== owner) return
      try {
        const del = await cyber().signEvent(retractionTemplate(owner, dOf(p.event), p.event.id, Math.floor(Date.now() / 1000), 'hidden object removed'))
        await publishMany(relays, del)
      } catch { /* best effort, as a removed shard's object */ }
      dropPiece(p.address)
      forgetReference(['a', p.address, ''])
    }
  }

  /**
   * Whether the event at an object's address is still this very version, as
   * the relays answer: false when they hold a newer one (the shard was moved
   * by EDIT, here or from another device, and resealed under the same `d`),
   * and false when no relay answers, since a retraction by address would
   * delete whatever the address holds now (review of #369). Nothing seen
   * at all is this version, unchallenged.
   */
  async function addressStillThis(object: NostrEvent): Promise<'this' | 'newer' | 'silent'> {
    try {
      const answers = (await queryEach({ kinds: [object.kind], authors: [object.pubkey], '#d': [dOf(object)] }, undefined, { written: true })).filter((a) => a.outcome === 'answered')
      if (answers.length === 0) return 'silent'
      return answers.some((a) => a.events.some((e) => e.id !== object.id && e.created_at >= object.created_at)) ? 'newer' : 'this'
    } catch {
      return 'silent'
    }
  }

  /** Publish a signed event, retried after each of PUT_BACK_RETRY_MS while no relay takes it. */
  async function publishRetried(event: NostrEvent): Promise<boolean> {
    for (let i = 0; ; i++) {
      const ok = await publishMany(relaySet(), event).then((r) => r.ok, () => false)
      if (ok || i >= PUT_BACK_RETRY_MS.length) return ok
      await new Promise((r) => setTimeout(r, PUT_BACK_RETRY_MS[i]))
    }
  }

  /**
   * The row now holds `back`, which the relays hold: its version of the
   * shard, keyed by its id as a scan keys a sealed object, so a later EDIT
   * or DELETE does not read it as moved from another device.
   */
  function rekeyTo(eventId: string, back: NostrEvent, owner = cyber().identity.pubkey): MyDeployment | null {
    let row: MyDeployment | null = null
    // The rows of whoever the move was made as: a switch while the old version went back leaves the next identity's alone (#559 follow-up).
    const mine = rowsOf(owner).map((d) => {
      if (d.eventId !== eventId) return d
      const { putBack: _done, ...rest } = d
      row = { ...rest, eventId: back.id, inner: back }
      return row
    })
    void commitRows(owner, mine)
    if (cyber().identity.pubkey !== owner) return row
    // An EDIT lined up on this row follows it, in place, so the bar's MOVE
    // still finds the shard and deploy's own pending checks still hold.
    const pending = get().pending
    if (pending?.type === 'shard' && pending.edit?.eventId === eventId) {
      pending.edit.eventId = back.id
      pending.shardId = back.id
    }
    const discovered = { ...get().discovered }
    delete discovered[eventId]
    // The item card open on this row follows it to its new id, so PUBLISH
    // (broadcast puts a failed move back first) does not close the card it
    // was tapped on (arkinox, 2026-10-20: the wire record folded into it).
    set({ discovered, selectedSecret: get().selectedSecret === eventId ? back.id : get().selectedSecret })
    return row
  }

  /** A row whose old version no relay took back keeps it to put back (MyDeployment `putBack`), in its owner's rows. */
  function keepPutBack(eventId: string, back: NostrEvent, owner: string): void {
    void commitRows(owner, rowsOf(owner).map((d) => (d.eventId === eventId ? { ...d, putBack: back } : d)))
  }

  /** Put a failed move's old version back now (MyDeployment `putBack`): the row as it stands after, or null while no relay takes it. */
  async function putBackNow(eventId: string, owner = cyber().identity.pubkey): Promise<MyDeployment | null> {
    const d = rowsOf(owner).find((m) => m.eventId === eventId)
    if (!d?.putBack) return d ?? null
    if (!(await publishRetried(d.putBack))) return null
    return rekeyTo(eventId, d.putBack, owner)
  }

  /**
   * Build and publish the region bag, with its settings; `place` is any point in the region, for a hint's base.
   *
   * Never with a chest's contents beside it (arkinox, 2026-10-20: "I saw my
   * shards encrypted in my chest appear visibly ... chest contents should
   * not be shown on TV"). An entry that is sealed inside a chest in this
   * bag is left out, whichever rewrite brought it (a hide, DELETE, a move,
   * BROADCAST, taking something out of the chest): as a plain entry it is
   * sealed to the region alone, and anyone with the region key reads it,
   * every viewer of Cyberspace TV among them. The hider's own scans used to
   * claim a chest's contents as deployments (claimOwn), so this also mends
   * a record or a relay copy written that way, and a row that names
   * something left out goes from the record. What is inside is known from
   * the keys held here and the keys this identity made, held or not
   * (lib/inventory.ts hiderKeys; lib/chests.ts sealedInside), and from what this
   * session revealed out of those chests; a chest nothing here opens adds
   * nothing to leave out.
   *
   * `before` is the bag as it stood before this rewrite (gatherInners), for
   * a rewrite that takes a chest out: DELETE of the chest, or taking
   * something out of it, which puts a new chest in the old one's place.
   * What was sealed in the old chest stays out of the bag too (review of
   * #407): otherwise a bag written the old way would keep it beside the new
   * chest, or carry it loose with no chest at all.
   */
  async function publishBag(inners: BagEntry[], key: Uint8Array, lookupId: string, height: number, live: boolean, settings: BagSettings, place: { at: Position; plane: Plane }, beforeSend?: () => Promise<void>, before: BagEntry[] = [], owner = cyber().identity.pubkey): Promise<{ event: NostrEvent; published: boolean; reason?: string }> {
    const event = await signBag(inners, key, lookupId, height, settings, place, before, owner)
    try {
      // Anything that must go out only once the bag is signed (an EDIT's
      // resealed object): a signer that refuses the bag stops it here.
      if (beforeSend) await beforeSend()
      // A bag that carries a blueprint card stays on this device until blueprints go live (cardsInBag), and one with a melody lock until those do.
      if (!live || keptHere(event)) {
        // LOCAL: the signed bag is the record, so what it sealed is the rows' now.
        settleSealed(event, true)
        const why = live ? keptHere(event) : null
        return { event, published: false, ...(why ? { reason: why } : {}) }
      }
      const result = await sendBag(event)
      return { event, published: result.ok, ...(result.reason ? { reason: result.reason } : {}) }
    } finally {
      // Whatever happened, nothing it sealed waits to be recorded any more.
      bagSealed.delete(event)
    }
  }

  /**
   * What signBag sealed for a bag it signed: the sealed entries that must go
   * out before it (newly sealed, and any it names that the relays' newest
   * version did not), the sealed entries of yours the bag before it named and
   * it does not, to retract once it is out (spec §7.6 Writing, Retracting),
   * and the rows' sealed state, recorded only once the bag has gone out, or
   * stands as the LOCAL record (settleSealed).
   */
  const bagSealed = new WeakMap<NostrEvent, { sealed: OutgoingSealed[]; dropped: Reference[]; owner: string; lookupId: string; seals: { item: string; ref: Reference; event: NostrEvent }[]; settles: string[] }>()

  /**
   * What signBag sealed for this bag becomes the rows' (sealedByItem, then
   * the rows of that bag), when `ok`: the bag went out, or is the LOCAL
   * record. Otherwise nothing is recorded, so no row names a sealed entry
   * that no bag on a relay names. Either way it is forgotten.
   */
  function settleSealed(event: NostrEvent, ok: boolean): void {
    const pending = bagSealed.get(event)
    bagSealed.delete(event)
    if (!pending || !ok || pending.seals.length === 0) return
    for (const x of pending.seals) sealedByItem.set(x.item, { lookupId: pending.lookupId, ref: x.ref, event: x.event })
    const rows = rowsOf(pending.owner)
    const mine = sealedStateOf(rows)
    if (mine !== rows) void commitRows(pending.owner, mine)
  }

  /**
   * Send a signed bag (sendBagWithSealed): its sealed entries first, to the
   * relays that will take them; the bag only to the relays that took every
   * one; then the sealed entries it no longer names, retracted on the relays
   * that took it. A bag with none of either goes as it always did. What it
   * sealed is recorded only when it went out (settleSealed); fresh entries
   * whose bag may have been stored after all (a timeout) wait for the next
   * write of that bag (unsettledSealed).
   */
  /**
   * The sealed looks (a key's, a chest's) the bag's own LOCAL rows carry, hidden while LOCAL and never sent, sent before
   * a LIVE write of the bag: each once a page (looksSent). False when no relay took one.
   */
  async function sendLocalLooks(event: NostrEvent): Promise<boolean> {
    // The bag's own author's rows, never the identity in use now: a write finishing after a switch is still theirs.
    const author = event.pubkey
    const lookupId = dOf(event)
    for (const d of rowsOf(author)) {
      if (d.lookupId !== lookupId || d.published || !d.lookObjects?.length || !inItsBag(d)) continue
      for (const o of d.lookObjects) {
        if (o.pubkey !== author || looksSent.has(o.id)) continue
        if (!(await republish(o))) return false
        looksSent.add(o.id)
      }
    }
    return true
  }

  async function sendBag(event: NostrEvent, relays: string[] = relaySet()): Promise<{ ok: boolean; reason?: string }> {
    // Never a bag that carries a blueprint card, until blueprints go live (cardsInBag): it stays as the LOCAL record.
    const kept = keptHere(event)
    if (kept) { settleSealed(event, false); return { ok: false, reason: kept } }
    // The bag marks every row it holds published: the sealed looks its LOCAL rows carry go out first, as BROADCAST
    // sends them, or a row would stand published naming what no relay has (review of #1325).
    if (!(await sendLocalLooks(event))) { settleSealed(event, false); return { ok: false, reason: LOCAL_LOOK_NOT_SENT } }
    const extra = bagSealed.get(event)
    try {
      if (!extra || (extra.sealed.length === 0 && extra.dropped.length === 0)) {
        const plain = await publishMany(relays, event)
        settleSealed(event, plain.ok)
        return plain
      }
      const result = await sendBagWithSealed(relays, event, extra.sealed, extra.dropped, {
        publish: publishMany,
        retract: async (ref, on) => {
          const known = unsettledSealed.get(unsettledKey(extra.owner, extra.lookupId))?.get(ref[1])?.event
          await retractSealedRef(ref, extra.owner, on, known)
        },
      })
      const key = unsettledKey(extra.owner, extra.lookupId)
      if (result.ok) {
        // The bag that went out settled every unsettled entry it was written over: named, it stays; not, it was retracted just now.
        const waiting = unsettledSealed.get(key)
        if (waiting) {
          for (const address of extra.settles) waiting.delete(address)
          if (waiting.size === 0) unsettledSealed.delete(key)
        }
      } else if (result.unsettled && result.unsettled.length > 0) {
        const waiting = unsettledSealed.get(key) ?? new Map<string, { ref: Reference; event: NostrEvent }>()
        for (const s of result.unsettled) { const ref = refOf(s) as Reference; waiting.set(ref[1], { ref, event: s.event }) }
        unsettledSealed.set(key, waiting)
      }
      settleSealed(event, result.ok)
      return result
    } finally {
      bagSealed.delete(event)
    }
  }

  /**
   * Retract a sealed entry of `owner`'s that no bag names now: emptied, then
   * deleted (lib/sealed.ts retractSealed), on `relays`: the ones that took the
   * bag that stopped naming it. Only ever signed by its own author: after a
   * switch it is left, as retractObject leaves an object.
   */
  async function retractSealedRef(ref: Reference, owner: string, relays: string[] = relaySet(), knownEvent?: NostrEvent): Promise<void> {
    const cs = cyber()
    if (cs.identity.pubkey !== owner || sealedRefParts(ref)?.pubkey !== owner) return
    const address = ref[1]
    const known = knownEvent ?? sealedEventOf(ref) ?? [...sealedByItem.values()].find((s) => s.ref[1] === address)?.event ?? rowsOf(owner).find((d) => d.sealedRef?.[1] === address)?.sealedEvent
    await retractSealed(ref, {
      me: owner,
      sign: (t) => { if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED); return cs.signEvent(t) },
      publish: publishMany,
      fetch: (pubkey, d) => query({ kinds: [SEALED_KIND], authors: [pubkey], '#d': [d] }),
      relays,
      ...(known ? { known } : {}),
    })
    forgetReference(ref)
  }

  /**
   * Retract every sealed entry of `owner`'s among these entries, once per
   * address, after the bag that named them was deleted (spec §7.6
   * Retracting), on the relays that took the deletion. Best effort.
   */
  async function retractSealedAmong(entries: readonly BagEntry[], owner: string, relays: string[] = relaySet()): Promise<void> {
    const done = new Set<string>()
    for (const e of entries) {
      if (!isReference(e) || sealedRefParts(e)?.pubkey !== owner || done.has(e[1])) continue
      done.add(e[1])
      await retractSealedRef(e, owner, relays).catch(() => undefined)
    }
  }

  /** What signBag writes of `inners`: all of them but what a chest in the bag (or the bag before) seals inside, and that set. */
  function bagWritten(inners: BagEntry[], before: BagEntry[], owner: string): { entries: BagEntry[]; inside: Set<string> } {
    const looked = [...inners, ...before]
    const inside = sealedInside(looked, [...hiderKeys(useInventory.getState().items, get().mine, owner), ...melodyKeys(owner)])
    const chests = new Set(looked.filter((e): e is NostrEvent => !isReference(e) && e.kind === CHEST_KIND).map((e) => e.id))
    for (const h of Object.values(get().discovered)) if (h.chestId && chests.has(h.chestId)) inside.add(h.eventId)
    return { entries: inside.size > 0 ? inners.filter((e) => !inside.has(entryKey(e))) : inners, inside }
  }

  /**
   * Which of `fresh` (entries this write is writing) go by reference so the bag
   * of `inners` fits (lib/bagFit.ts), measured as signBag measures and with
   * nothing signed; `refusal` is signBag's words when even that does not fit,
   * and the caller refuses with them before signing anything. `forced` are
   * candidates a caller already chose (sealRows, for every bag at once), in
   * their reference form from the start.
   */
  function fitByReference(inners: BagEntry[], fresh: BagEntry[], lookupId: string, height: number, settings: BagSettings, place: { at: Position; plane: Plane }, before: BagEntry[], owner: string, forced: ReadonlySet<string> = new Set(), seal: ReadonlySet<string> = new Set()): { refs: Map<string, FitCandidate>; refusal: string | null } {
    const hint = widestHint()
    // A fresh shard goes as a 33331 object; anything else, a shard already
    // standing in the bag included, may go as a sealed entry (lib/bagFit.ts
    // sealFor). What signBag will seal is planned again there, on the bag as
    // signed: here it only decides which shards become objects, and whether
    // the bag can be made to fit at all.
    const objects = fresh.flatMap((e) => (isReference(e) || seal.has(e.id) ? [] : referenceFor(e, owner, placementId(), hint) ?? []))
    const standing = new Set(before.flatMap((e) => (isReference(e) ? [] : [e.id])))
    const objectKeys = new Set(objects.map((c) => c.key))
    const seals = inners.flatMap((e) => (isReference(e) || objectKeys.has(e.id) ? [] : sealFor(e, owner, placementId(), sealHint(), standing, seal.has(e.id)) ?? []))
    const chosen = new Map([...objects, ...seals].filter((c) => forced.has(c.key) || seal.has(c.key)).map((c) => [c.key, c] as const))
    const held = heldBy(seals)
    const measure = (es: readonly BagEntry[]) => {
      const written = bagWritten([...es], before, owner).entries
      return { bytes: bagBytes(written, lookupId, height, settings, place, undefined, held), written }
    }
    const adds = addsTo(bagWritten(inners, before, owner).entries, before)
    const plan = planUnderCap(withReferences(inners, chosen), [...objects, ...seals].filter((c) => !chosen.has(c.key)), measure, before, adds)
    const all = new Map([...chosen, ...plan.convert])
    return { refs: new Map([...all].filter(([, c]) => c.form === 'object')), refusal: plan.refusal }
  }

  /**
   * An inline shard of `owner`'s that a bag cannot hold inline, signed as the
   * kind 33331 object its reference names (lib/hidden.ts objectTemplateOf):
   * its own payload, sealed with the bag's key, under the candidate's `d`.
   */
  async function objectFor(entry: NostrEvent, c: FitCandidate, key: Uint8Array, createdAt: number, owner: string): Promise<NostrEvent> {
    const template = await objectTemplateOf(entry.content, key, c.d, createdAt)
    if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
    return cyber().signEvent(template)
  }

  /**
   * The bag signed, and nothing sent: publishBag's first half, for what must sign
   * everything before anything goes out. Every bag write passes here, so here is
   * where one too large is refused, in words, before the signer is asked: past
   * what the canonical relay takes (lib/bagSize.ts) and larger than the bag it
   * replaces (`before`, which every caller reads first). A write that shrinks a
   * bag already past it (a DELETE, a REMOVE, a move out of it) still goes.
   */
  async function signBag(inners: BagEntry[], key: Uint8Array, lookupId: string, height: number, settings: BagSettings, place: { at: Position; plane: Plane }, before: BagEntry[] = [], owner = cyber().identity.pubkey, seal: ReadonlySet<string> = new Set()): Promise<NostrEvent> {
    // This work began under another identity: it must not be signed by, or touch the list of, the one signed in now.
    if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
    const { entries: written, inside } = bagWritten(inners, before, owner)
    if (written.length < inners.length) {
      const mine = get().mine.filter((d) => !(d.lookupId === lookupId && inside.has(entryKey(entryOf(d)))))
      if (mine.length < get().mine.length) { set({ mine }); saveMine(mine) }
    }
    // Spec §7.6 Size: a bag that would pass the cap moves entries out into
    // sealed entries, the largest first, until it fits (lib/bagFit.ts sealFor:
    // never a door, a fresh shard goes as an object before this). `seal` are
    // items that go sealed whatever the size: a sealed entry moving to another
    // bag is sealed again there, under that bag's key and a fresh `d`, never
    // carried inline nor re-sealed at its old address (spec §7.6 The key,
    // DECK-0004 §3.7.7).
    const standing = new Set(before.flatMap((e) => (isReference(e) ? [] : [e.id])))
    const hint = sealHint()
    const candidates = written.flatMap((e) => (isReference(e) ? [] : sealFor(e, owner, freshSealedD(), hint, standing, seal.has(e.id)) ?? []))
    const forced = new Map(candidates.filter((c) => seal.has(c.key)).map((c) => [c.key, c] as const))
    const held = heldBy(candidates)
    // Under the cap whenever moving entries out can do it; past it, a write that adds an entry is refused (lib/bagFit.ts planUnderCap).
    const adds = addsTo(written, before)
    const measure = (es: readonly BagEntry[]) => ({ bytes: bagBytes(es, lookupId, height, settings, place, undefined, held), written: es })
    const plan = planUnderCap(withReferences(written, forced), candidates.filter((c) => !forced.has(c.key)), measure, before, adds)
    const chosen = plan.refusal ? forced : new Map([...forced, ...plan.convert])
    const entries = withReferences(written, chosen)
    const createdAt = nextBagAt(lookupId)
    // Blueprint cards it carries: counted as `blueprint`, chests included (DECK-0010 §7.6), and kept off the relays until the go.
    const cards = cardsInBag(written, rowsOf(owner), lookupId)
    const template = await bagTemplate(entries, key, lookupId, height, createdAt, HIDDEN_KIND, settings, place, heldBy(chosen.values()), cards.inChests)
    // Larger than before, by what is sealed inside: the bag's size follows its plaintext. Past the cap, nothing may be added either.
    const tooBig = bagSizeRefusal(signedBytes(template))
    if (tooBig && (adds || utf8Bytes(JSON.stringify(entries)) > utf8Bytes(JSON.stringify(before)))) throw new Error(tooBig)
    // Each sealed entry is signed before the bag, so a signer that refuses one
    // stops the write with nothing signed that names it. Nothing is recorded
    // in the rows yet: that waits until the bag has gone out (settleSealed).
    const sealedNow: OutgoingSealed[] = []
    const seals: { item: string; ref: Reference; event: NostrEvent }[] = []
    for (const c of chosen.values()) {
      const t = await sealedTemplate(c.item!, key, c.d, Math.floor(Date.now() / 1000))
      if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
      const event = await cyber().signEvent(t)
      sealedNow.push({ event, hint: c.ref[2], fresh: true })
      rememberSealed(c.ref[1], c.item as Parameters<typeof rememberSealed>[1], event)
      seals.push({ item: c.key, ref: c.ref, event })
      forgetReference(c.ref)
    }
    if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
    const bag = await cyber().signEvent(template)
    if (cards.held && !BLUEPRINT_RELAY_READY) cardBags.add(bag)
    // The last word on a melody lock, whatever path signed this: one no relay row of yours has keeps the bag here.
    const hidden = rowsOf(owner)
    const melodyIn = (e: BagEntry): boolean => {
      if (isReference(e)) return hidden.some((d) => melodyHeld(d) && standsFor(e, d))
      if (e.kind !== CHEST_KIND || e.pubkey !== owner || !hasMelodyTag(e)) return false
      const lock = chestItemOf(e as NostrEvent)?.lockPubkey ?? ''
      return lockStays(owner, lock) && !hidden.some((d) => d.published && d.chest?.lockPubkey === lock)
    }
    if (written.some(melodyIn)) melodyBags.add(bag)
    // What goes out first is what the bag names and no relay may have: the
    // entries just sealed, and any the relays' newest version of this bag did
    // not name (one sealed while LOCAL). Compared with what the relays hold
    // (gatherInners, relayBagOf), never with `before`, which holds this
    // device's rows too (review of #645, B2); by address throughout.
    const fresh = new Set(seals.map((x) => x.ref[1]))
    const { carry, dropped: droppedRefs } = sealedChanges(entries, before, relayBagOf.get(before) ?? null, owner, fresh)
    const carried: OutgoingSealed[] = carry.flatMap((e) => {
      const event = sealedEventOf(e) ?? [...sealedByItem.values()].find((x) => x.ref[1] === e[1])?.event ?? rowsOf(owner).find((d) => d.sealedRef?.[1] === e[1])?.sealedEvent ?? unsettledSealed.get(unsettledKey(owner, lookupId))?.get(e[1])?.event
      return event ? [{ event, hint: e[2] ?? '' }] : []
    })
    // Fresh entries a send that timed out left behind (unsettledSealed): this
    // bag settles each, keeping what it names and retracting what it does not.
    const named = new Set(entries.filter(isReference).map((e) => e[1]))
    const waiting = [...(unsettledSealed.get(unsettledKey(owner, lookupId))?.values() ?? [])]
    const dropped = [...droppedRefs as Reference[], ...waiting.filter((w) => !named.has(w.ref[1]) && !droppedRefs.some((e) => e[1] === w.ref[1])).map((w) => w.ref)]
    bagSealed.set(bag, { sealed: [...sealedNow, ...carried], dropped, owner, lookupId, seals, settles: waiting.map((w) => w.ref[1]) })
    return bag
  }

  /**
   * The author's current bag entries for a region: relay (authoritative) +
   * local. Entries, not just events: a reference in the relay's copy must
   * survive the rewrite even when this device never saw it.
   *
   * `settings` are the bag's current settings, from the relay's copy when there
   * is one (another device may have changed its riddle or hint since), else
   * from this device's own items in the region, else null for a region with no
   * bag yet. Every rewrite starts from these, so none drops a riddle or hint.
   */
  async function gatherInners(lookupId: string, key: Uint8Array, live: boolean, height: number, owner = cyber().identity.pubkey): Promise<Gathered> {
    // Whose bag this is, fixed now: the rows read, pruned and returned are this
    // identity's throughout. One signed in while the relays answer has rows of its
    // own at the same lookup id (a region's is the same whoever hides there), and
    // they are never pruned, marked or saved from here (review of #597).
    if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
    const ownRows = (): MyDeployment[] => rowsOf(owner).filter((d) => d.lookupId === lookupId)
    const items = ownRows()
    // Your Aurora's entry here (DECK-0010 §8.8.4, store/auroraOwn.ts): every rewrite carries it, never a second one,
    // the newest written winning over an older copy (a relay's, before your latest change reached it).
    const aurora = ownAuroraEntry(owner, lookupId)
    // Your gravity wells' entries here (DECK-0010 §8.12.4, store/wellOwn.ts): every one carried, none ever removed, this
    // device's merged with the relay's (each well's newest version), so none another device of yours wrote is dropped.
    // Your Region Marker's entry here (DECK-0010 §8.19.4, store/markerOwn.ts): carried as the Aurora's is, one per owner.
    // A Grid bag also carries your signs of the public tiers (§8.19.12.4), one entry per tier, each kept apart.
    const markers = [ownMarkerEntry(owner, lookupId), ...[20, 24, 30].map((t) => ownMarkerEntry(owner, ownMarkerKey(lookupId, t)))].filter((e): e is NostrEvent => e !== null)
    const withMarker = (es: BagEntry[]): BagEntry[] => oneMarkerEntry(markers.length ? mergeEntries(es, markers) : es, owner)
    const withAurora = (es: BagEntry[]): BagEntry[] => withMarker(withOwnWells(oneAuroraEntry(aurora ? mergeEntries(es, [aurora]) : es, owner), owner, ownWellsIn(owner, lookupId)))
    // A row gone from its bag is never written back into it (goneFrom).
    const local = withAurora(items.filter(inItsBag).map(entryOf))
    const localSettings = items.length > 0 ? items.reduce((a, b) => (b.createdAt > a.createdAt ? b : a)).bag ?? DEFAULT_BAG_SETTINGS : null
    if (!live) return gathered(local, localSettings, null)
    /** After every wait on the relays: a switch meanwhile stops the rewrite here, before anything is pruned. */
    const still = (): void => { if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED) }
    let relay: BagEntry[] = []
    let settings = localSettings
    /** The relays' copy whose settings these are, read again against everything the rewrite holds (below). */
    let settingsFrom: NostrEvent | null = null
    let heard = false
    try {
      const answers = await queryEach({ kinds: [HIDDEN_KIND], authors: [owner], '#d': [lookupId] }, undefined, { written: true })
      still()
      const events = answers.flatMap((a) => a.events)
      heard = answers.some((a) => a.outcome === 'answered')
      const newest = events.sort((a, b) => b.created_at - a.created_at)[0]
      // The next rewrite must be newer than the relay's copy, or the relay keeps
      // that one: another device's clock may run ahead of this one's.
      if (newest) noteBagAt(lookupId, newest.created_at)
      // A bag retracted from another device, with a door of yours in it: that door is gone (§3.7.8).
      // A bag written in the same second as a retraction is the newer word.
      const retractedAt = await bagRetractedAt(lookupId, items, owner)
      still()
      if (retractedAt > (newest?.created_at ?? 0)) {
        pruneGoneRows(lookupId, new Set(), retractedAt, undefined, owner)
        return gathered(withAurora(ownRows().filter(inItsBag).map(entryOf)), localSettings, [])
      }
      // What a rotation that did not finish replaced stays out, whichever write comes first.
      const replaced = new Set(items.flatMap((d) => d.rotating ?? []).map((o) => o.doorId))
      // A room bag holds its door's plane only (roomPlanes): an entry in the other plane is dropped, as invalid.
      const roomPlane = roomPlanes.get(lookupId)
      relay = (newest ? await bagEntries(newest, key) : []).filter((e) => (isReference(e) || !replaced.has(e.id)) && (roomPlane === undefined || [null, roomPlane].includes(planeOfEntry(e))))
      still()
      // The bag's own sealed entries, opened: what each holds is what the
      // rewrite counts (§7.7) and what a row of yours is matched against when
      // its item went sealed, or came back inline, from another device.
      if (relay.some((e) => isReference(e) && sealedRefParts(e)?.pubkey === owner)) {
        const learned = await learnSealed(relay, owner, key, resolveReference)
        still()
        reconcileSealed(lookupId, relay, learned, owner)
      }
      // A relay copy that does not open with this key is not this bag.
      if (newest && relay.length > 0) {
        settings = bagSettingsOf(newest, height, claimableHeld(relay))
        settingsFrom = newest
        // A row the relays' newer bag no longer holds was changed from another
        // device: its old self does not go back in beside the new one (§3.7.5;
        // a moved item, review of #595).
        pruneGoneRows(lookupId, heldKeys(relay), newest.created_at, undefined, owner)
      }
    } catch (err) {
      if (err instanceof Error && err.message === SWITCHED) throw err
      relay = []
      heard = false
    }
    // No relay answered, and a published bag here may name a row this device
    // cannot list yet. Writing from the list alone would drop that row from the
    // bag for good, or delete the whole bag as empty. A relay that answers with
    // nothing is an answer: there is no bag to lose.
    if (relay.length === 0 && !heard && claimableRows().some((d) => d.lookupId === lookupId && d.published)) throw new Error(BAG_NOT_READ)
    // The same for a published Aurora of yours here: the bag may hold what another device hid.
    if (relay.length === 0 && !heard && ownAuroraIn(owner, lookupId)?.published) throw new Error(BAG_NOT_READ)
    if (relay.length === 0 && !heard && ownWellsIn(owner, lookupId)?.published) throw new Error(BAG_NOT_READ)
    if (relay.length === 0 && !heard && ownMarkerIn(owner, lookupId)?.published) throw new Error(BAG_NOT_READ)
    const entries = withAurora(mergeEntries(relay, ownRows().filter(inItsBag).map(entryOf)))
    // The money switch (money or NFTs) read against everything the rewrite
    // will hold, this device's rows that only it lists included: a row of
    // yours with a token or a claim link the relays' copy never said is not
    // said by a rewrite that is not a hide (bagSettingsOf; review of the NFT hint).
    if (settingsFrom && settings) settings = { ...settings, money: bagSettingsOf(settingsFrom, height, claimableHeld(entries)).money }
    return gathered(entries, settings, heard ? relay : null)
  }

  /**
   * What gatherInners answers, and the relays' newest version of the bag kept
   * beside its entries (relayBagOf), so signBag, handed those entries as
   * `before` by every caller, can tell what a relay already holds from what
   * only this device's rows hold.
   */
  function gathered(entries: BagEntry[], settings: BagSettings | null, relay: BagEntry[] | null): Gathered {
    if (relay) relayBagOf.set(entries, relay)
    return { entries, settings, relay }
  }

  /**
   * Rows of yours in this bag follow where the relays' newest version keeps
   * their item: in a sealed entry (the reference and the event take their
   * place in the row), or inline again (they leave it). Moved or sealed from
   * another device, the row still names the entry the bag holds.
   */
  function reconcileSealed(lookupId: string, relay: readonly BagEntry[], learned: ReadonlyMap<string, { item: Rumor; event: NostrEvent }>, owner: string): void {
    const inline = new Set(relay.flatMap((e) => (isReference(e) ? [] : [e.id])))
    const byItem = new Map<string, { ref: Reference; event: NostrEvent }>()
    for (const e of relay) {
      const l = isReference(e) ? learned.get(entryKey(e)) : undefined
      if (l && isReference(e) && !byItem.has(l.item.id)) byItem.set(l.item.id, { ref: e, event: l.event })
    }
    let changed = false
    const rows = rowsOf(owner).map((d) => {
      if (d.lookupId !== lookupId || d.ref) return d
      const s = byItem.get(d.inner.id)
      if (s) {
        sealedByItem.set(d.inner.id, { lookupId, ref: s.ref, event: s.event })
        if (d.sealedRef && entryKey(d.sealedRef) === entryKey(s.ref) && d.sealedEvent?.id === s.event.id) return d
        changed = true
        return { ...d, sealedRef: s.ref, sealedEvent: s.event }
      }
      if (inline.has(d.inner.id) && d.sealedRef) {
        sealedByItem.delete(d.inner.id)
        changed = true
        const { sealedRef: _ref, sealedEvent: _event, ...rest } = d
        void _ref
        void _event
        return rest
      }
      return d
    })
    if (changed) void commitRows(owner, rows)
  }

  /** When this bag's address was last retracted, 0 if never. Asked only of a bag holding a door of yours, the one row a retraction can leave standing here. */
  async function bagRetractedAt(lookupId: string, items: readonly MyDeployment[], owner: string): Promise<number> {
    if (!items.some((d) => d.chest?.door !== undefined && d.published)) return 0
    const address = `${HIDDEN_KIND}:${owner}:${lookupId}`
    const deletions = await query({ kinds: [5], authors: [owner], '#a': [address] })
    return deletions.filter((e) => e.pubkey === owner && e.tags.some((t) => t[0] === 'a' && t[1] === address)).reduce((at, e) => Math.max(at, e.created_at), 0)
  }

  /**
   * Whether a door of yours stands in this room that this device has no row for:
   * one sealed from another device and not scanned here yet. A second door here
   * would choose a second secret, and §3.7.5 asks for one. A finder holding one key
   * would see both doors open and reach only the room of the key they hold, until
   * they hold the other (store/rooms openDoorNow). One read and one derivation per
   * door sealed. It sees a door in the place's ordinary bag; one hidden inside another
   * room, LOCAL, or past what can be derived here, it cannot.
   */
  async function unseenDoorHere(at: Position, plane: Plane, height: number): Promise<boolean> {
    const cs = cyber()
    if (!cs.live || height > MAX_COMPUTE_HEIGHT) return false
    const me = cs.identity.pubkey
    const here = await regionKeyOffThread(at, height, MAX_COMPUTE_HEIGHT)
    const seen = await gatherInners(here.lookupId, here.key, true, height, me)
    const known = new Set(ownDoors(get().mine, me).map((d) => d.eventId))
    return seen.entries.some((e) => !isReference(e) && e.kind === CHEST_KIND && e.pubkey === me && !known.has(e.id) && doorHeightOf(e.tags) === height && eventPlace(e)?.plane === plane)
  }

  /**
   * What a version of a bag read just now says of your rows in it. A row it
   * holds knows that version held it (`bagAt`), and loses a GONE FROM ITS
   * BAG mark that version is newer than. For what it no longer holds, `held`
   * must be its WHOLE entry list (or empty, for a bag its author retracted
   * at `bagAt`): a door row goes (another device rotated, renamed or removed
   * it), and any other row is kept and marked `goneFrom` (moved or removed
   * elsewhere, or dropped by a stale rewrite; never lost). Only when that
   * version is NEWER than the one that last held the row, so
   * a relay's older copy never takes away what was hidden here, however far
   * the bag clock ran ahead of the wall clock; only a published row; never
   * one with a move to put back or a rotation under way, nor one from before
   * `bagAt` was kept (but a door, by its own time, as doors always were). Read before every rewrite (gatherInners), so a device
   * that missed a move never writes the old copy back into the bag, where no
   * device would list it any more (review of #595). `doorsOnly`: what a scan
   * reads, which may be only some of a bag's entries (TV's fresh finds, a
   * reference that could not be fetched), says nothing of what it lacks but
   * doors.
   */
  function pruneGoneRows(lookupId: string, held: ReadonlySet<string>, bagAt: number, opts?: { doorsOnly?: boolean }, owner = cyber().identity.pubkey): void {
    let changed = false
    const mine = rowsOf(owner).flatMap((d) => {
      if (d.lookupId !== lookupId) return [d]
      const door = d.chest?.door !== undefined
      // Held: that version knows it, and one newer than the version that lacked it clears the mark.
      // A scan (doorsOnly) touches no other row it finds, unless to clear its mark.
      if (rowHeld(held, d)) {
        if (opts?.doorsOnly && !door && d.goneFrom === undefined) return [d]
        const clears = d.goneFrom !== undefined && bagAt > d.goneFrom
        if (!clears && d.bagAt !== undefined && d.bagAt >= bagAt) return [d]
        changed = true
        const { goneFrom: _was, ...rest } = d
        void _was
        return [{ ...(clears ? rest : d), bagAt: Math.max(bagAt, d.bagAt ?? 0) }]
      }
      if (opts?.doorsOnly && !door) return [d]
      // A door row from before `bagAt` was kept goes by its old rule, its own time.
      const last = d.bagAt ?? (door ? d.createdAt : undefined)
      if (!d.published || d.putBack || d.rotating || last === undefined || last >= bagAt) return [d]
      if (!door && d.goneFrom !== undefined && d.goneFrom >= bagAt) return [d]
      changed = true
      // A door goes, as doors always did; anything else is kept, marked.
      return door ? [] : [{ ...d, goneFrom: bagAt }]
    })
    if (!changed) return
    // The rows of whoever's bag was read, wherever rowsOf found them.
    void commitRows(owner, mine)
  }

  /**
   * A find this identity wrote is a deployment, whichever device placed it.
   *
   * `mine` lives in this device's localStorage and was written only at deploy
   * time, so a bag hidden from the phone and opened by a scan on the desktop
   * went into `discovered` and no further: the Stash's DEPLOYED list stayed
   * empty there. The author is proven (unbag verified the inner signature
   * against the envelope's pubkey), and the find carries the inner event and
   * the key that opened it, which is everything a row needs to be rescanned,
   * broadcast or deleted from here. The relays are the set the scan asked.
   * What is already listed or deleted here stays as it is.
   */
  function claimOwn(items: Hidden[]): void {
    const me = cyber().identity.pubkey
    // A bag read just now says what it holds: a door of yours no longer in it was changed elsewhere.
    // Only doors: a scan's finds may be some of a bag's entries, not all (pruneGoneRows).
    const read = new Map<string, { at: number; held: Set<string> }>()
    for (const h of items) {
      if (h.chestId || h.author !== me || !h.inner || h.bagAt === undefined) continue
      const r = read.get(h.lookupId) ?? { at: h.bagAt, held: new Set<string>() }
      r.held.add(entryKey(h.ref ?? h.inner))
      read.set(h.lookupId, r)
    }
    for (const [lookupId, r] of read) pruneGoneRows(lookupId, r.held, r.at, { doorsOnly: true })
    const { mine, deleted } = get()
    const have = new Set(mine.map((d) => d.eventId))
    const own: MyDeployment[] = []
    // A LIVE LINK whose author published a newer version: the same row, its
    // stored copy refreshed, never a second row (review of #233).
    let refreshed = false
    const updated = mine.map((d) => {
      const h = items.find((x) => x.eventId === d.eventId && x.inner && d.ref && x.inner.id !== d.inner.id && x.inner.created_at > d.inner.created_at)
      if (!h || !h.inner) return d
      refreshed = true
      return { ...d, inner: h.inner, shard: h.shard ?? d.shard }
    }).map((d) => {
      // A row whose item a find read from a sealed entry, newer than the one the row names: the bag carries that one now.
      const h = d.ref ? undefined : items.find((x) => x.eventId === d.eventId && x.sealedRef && x.sealedEvent && x.lookupId === d.lookupId && (!d.sealedEvent || x.sealedEvent.created_at > d.sealedEvent.created_at || (d.sealedRef && entryKey(x.sealedRef) !== entryKey(d.sealedRef) && (x.bagAt ?? 0) >= (d.bagAt ?? 0))))
      if (!h) return d
      refreshed = true
      return { ...d, sealedRef: h.sealedRef, sealedEvent: h.sealedEvent }
    }).map((d) => {
      // A row read from a room follows that room: another device renamed its door or
      // rotated it, and a row left naming the old one counts as behind no door.
      const h = items.find((x) => x.eventId === d.eventId && x.room && x.keyHex)
      if (!h?.room || (d.room?.doorId === h.room.doorId && d.lookupId === h.lookupId)) return d
      refreshed = true
      return { ...d, room: h.room, lookupId: h.lookupId, keyHex: h.keyHex!, bagId: h.bagId, ...(h.bagAt !== undefined ? { bagAt: h.bagAt } : {}), height: h.height, bag: h.bag, published: true }
    })
    for (const h of items) {
      // What came out of a chest is the chest's, not an entry of the bag:
      // claimed, it was written into the bag beside the chest at the next
      // rewrite, readable by anyone with the region key (arkinox,
      // 2026-10-20: "chest contents should not be shown on TV").
      if (h.chestId) continue
      if (h.author !== me || !h.inner || !h.keyHex || have.has(h.eventId) || deleted[h.eventId]) continue
      have.add(h.eventId)
      own.push({
        eventId: h.eventId, inner: h.inner, ref: h.ref, bagId: h.bagId, ...(h.bagAt !== undefined ? { bagAt: h.bagAt } : {}), type: h.type, shard: h.shard, text: h.text, key: h.key, chest: h.chest, audio: h.audio, ...(h.blueprint ? { blueprint: h.blueprint } : {}),
        at: storedAt(h.at), plane: h.plane, height: h.height, lookupId: h.lookupId, keyHex: h.keyHex,
        relays: relaySet(), createdAt: h.createdAt, published: true, bag: h.bag, ...(h.room ? { room: h.room } : {}),
        // Read from a sealed entry: the row carries its reference, as the bag does.
        ...(h.sealedRef && h.sealedEvent ? { sealedRef: h.sealedRef, sealedEvent: h.sealedEvent } : {}),
      })
    }
    if (own.length === 0 && !refreshed) return
    // A reference resealed by a rotation has a new event id and the same address: the new row is it.
    const resealed = own.filter((o) => o.room && o.ref)
    const kept = [...updated.filter((d) => !d.room || !d.ref || !resealed.some((o) => o.inner.kind === d.inner.kind && dOf(o.inner) === dOf(d.inner) && o.inner.created_at > d.inner.created_at)), ...own]
    // An item of yours moved from another device (MOVE, EDIT) is read as a
    // new event under the same lineage: one row per item (newestOfMoved).
    const next = newestOfMoved(kept, own)
    set({ mine: next })
    saveMine(next)
  }

  /**
   * Whether the relays' newest version of a row's bag still holds it: 'gone'
   * when it does not (moved or removed from another device), or when its
   * author deleted the bag since; 'silent' when no relay answered.
   */
  async function stillInItsBag(d: MyDeployment): Promise<'this' | 'gone' | 'silent'> {
    const me = cyber().identity.pubkey
    let answers: Awaited<ReturnType<typeof queryEach>>
    try { answers = await queryEach({ kinds: [HIDDEN_KIND], authors: [me], '#d': [d.lookupId] }, undefined, { written: true }) } catch { return 'silent' }
    if (!answers.some((a) => a.outcome === 'answered')) return 'silent'
    const newest = answers.flatMap((a) => a.events).filter((e) => e.pubkey === me).sort((a, b) => b.created_at - a.created_at)[0]
    if (!newest) return 'gone'
    const address = `${HIDDEN_KIND}:${me}:${d.lookupId}`
    const deletions = await query({ kinds: [5], authors: [me], '#a': [address] }).catch(() => [] as NostrEvent[])
    if (retractedAt(address, deletions) >= newest.created_at) return 'gone'
    const entries = await bagEntries(newest, hexToBytes(d.keyHex)).catch(() => [] as BagEntry[])
    // Its item may stand in a sealed entry now, sealed from another device: opened, it is matched by its id.
    if (!d.ref && entries.some((e) => isReference(e) && sealedRefParts(e)?.pubkey === me)) await learnSealed(entries, me, hexToBytes(d.keyHex), resolveReference).catch(() => undefined)
    return entries.some((e) => standsFor(e, d)) ? 'this' : 'gone'
  }

  /** A look's own size and WALK setting, where SCALE and WALK start when it is picked. */
  function lookStart(look: LookChoice): { deployUnit: number; deployConstrain: Constrain } {
    const model = lookModelOf(look)
    return { deployUnit: model?.unit ?? 0, deployConstrain: model ? authoredConstrainOf(model) : CONSTRAIN_DEFAULT }
  }

  /** Edit the deploy lined up in place: a new object, the same deploy (`editingPending`). */
  const edit = (patch: Partial<ShardsState>): void => {
    editingPending = true
    try { set(patch) } finally { editingPending = false }
  }

  /** Whether the snap is offered for what is lined up: a seed in dataspace at any height (orientation.ts seedSnapOffered), anything else at 27 and up. */
  const snapHere = (height: number): boolean => (get().pending?.type === 'seed' ? seedSnapOffered(buildPlane(cyber())) : snapOffered(buildPlane(cyber()), height))
  /**
   * What a new height changes on the hide bar. Below the snap's height there
   * is no snap: the control goes away, and so does what it was set to, rather
   * than lying in wait. A hint smaller than the region cannot contain it (spec
   * §7.7): the sector hint goes off above height 30 the way the snap goes off
   * below its own height. Unlike the snap it is held (`deployHintHeld`) and
   * comes back on at 30 or lower while your saved switch has it ON
   * (deployHintPrefs.ts). Only an OFF you chose stays off: it is never held.
   */
  const heightPatch = (height: number): Partial<ShardsState> => {
    const offered = snapHere(height)
    const { deployBag: bag, deployHintHeld: held } = get()
    const hintGone = bag.hint !== null && !hintFits(bag.hint, height)
    const hintBack = bag.hint === null && held !== null && hintFits(held, height)
    const hint = hintGone ? { deployBag: { ...bag, hint: null }, deployHintHeld: bag.hint } : hintBack ? { deployBag: { ...bag, hint: held }, deployHintHeld: null } : {}
    return { deployHeight: height, deployAsk: null, ...(offered ? {} : { deployUp: false, deployFollow: false }), ...hint }
  }

  /** Out of a room: the height chosen, and the pose and hint a room's height had dropped, where that height offers them again. */
  const leaveRoom = (snap: NonNullable<ShardsState['deployRoomSnap']>): Partial<ShardsState> => {
    const patch: Partial<ShardsState> = { deployRoomSnap: null, ...heightPatch(snap.chosen) }
    const s = get()
    if (snap.kept.up && !s.deployUp && snapHere(snap.chosen)) Object.assign(patch, { deployUp: true, deployFollow: snap.kept.follow })
    const bag = patch.deployBag ?? s.deployBag
    if (snap.kept.hint && !bag.hint && hintFits(snap.kept.hint, snap.chosen)) Object.assign(patch, { deployBag: { ...bag, hint: snap.kept.hint }, deployHintHeld: null })
    return patch
  }

  /**
   * The controls for a bag with these `settings` at `height`: the three hint
   * switches as this device's player last set them (deployHintPrefs.ts; all
   * ON until they touch one, arkinox 2026-11-15; money OFF until they touch
   * it), the riddle the bag's own. The sector hint ON where a sector is too small for
   * the region is held, to come back on lower down.
   */
  const bagStart = (settings: BagSettings, height: number): Pick<ShardsState, 'deployBag' | 'deployHintHeld'> => {
    const { bag, held } = withHintPrefs(settings, height)
    return { deployBag: bag, deployHintHeld: held ? SECTOR_HINT : null }
  }
  /** A new bag's controls at `height` (newBagSettings, then the saved switches). */
  const freshBag = (height: number): Pick<ShardsState, 'deployBag' | 'deployHintHeld'> => bagStart(newBagSettings(height), height)

  /**
   * The same fresh-deploy state every start shares, at the height the bar
   * stands at, but never past SCAN_MAX_HEIGHT: a height above it carried from
   * the last deploy (a + by hand, an EDIT or MOVE of an item hidden there) is
   * not this deploy's choice, and a bag there is found by no scan, not even on
   * the hider's other devices (owner, 2026-11-14; lib/shallowBag.ts
   * autoHeightMax). A MOVE or EDIT sets its own item's height after this.
   */
  const freshDeploy = (): Partial<ShardsState> => {
    const height = Math.min(get().deployHeight, SCAN_MAX_HEIGHT)
    return {
      deployHeight: height,
      deployLink: false, deployHeightAuto: false, deployUnit: 0, deployUp: false, deploySpin: 0, deployTurn: [0, 0, 0] as Turns, deployFollow: false, deployConstrain: CONSTRAIN_DEFAULT,
      ...freshBag(height), deployBagFrom: null, deployStatus: 'idle' as const, deployError: null,
      // A seed still mining for the deploy this replaces stops itself (plantSeed `current`); nothing of it stays on this bar.
      deployNote: null, deployMining: false,
    }
  }

  /**
   * A chest's contents, signed one by one by this identity and sealed to the
   * lock (lib/chests.ts). Signing is here and not in the composer because the
   * contents carry the place they are hidden at, which is only known now, and
   * because a signer may be remote and slow, which the bar shows as work.
   * Returns the chest item for the inner template and the keys forged inside,
   * each with its signed event, for the inventory.
   */
  async function sealChest(draft: ChestDraft, at: Position, plane: Plane, createdAt: number, owner = cyber().identity.pubkey, was?: ChestItem): Promise<{ chest: ChestItem; forged: Array<{ event: NostrEvent; key: KeyItem }>; entries: BagEntry[] }> {
    const cs = cyber()
    /** Before each signature: one signed in since never signs the chest's contents (review of #599). */
    const signAsOwner = (t: EventTemplate): Promise<NostrEvent> => {
      if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
      return cs.signEvent(t)
    }
    if (!draft.lock) throw new Error('The chest has no lock.')
    const signed: BagEntry[] = []
    const forged: Array<{ event: NostrEvent; key: KeyItem }> = []
    for (const c of draft.contents) {
      if (c.kind === 'sealed') {
        // Already in the chest: kept exactly as it was sealed (EDIT, ADD).
        signed.push(c.entry)
      } else if (c.kind === 'message') {
        const text = c.text.trim()
        if (!text) continue
        // A rumor, never signed, in a chest as in a bag: the chest's
        // signature vouches for it (lib/chests.ts readContents).
        signed.push(rumorOf(messageInnerTemplate(text, at, plane, createdAt), cs.identity.pubkey))
      } else if (c.kind === 'shard') {
        // Aimed, it was signed where it should stand (startDeployIntoChest),
        // at its own size and pose: that event goes in as it is, so long as
        // this identity signed it (a draft outlives an identity switch).
        // Unaimed, the model is signed here, at the chest, as it always was.
        if (c.aimed) {
          if (c.aimed.signed.pubkey !== cs.identity.pubkey) throw new Error('A shard in this chest was aimed by another identity. AIM it again from the composer.')
          signed.push(c.aimed.signed)
          continue
        }
        const model = useWorkshop.getState().shards.find((s) => s.id === c.shardId)
        if (!model) throw new Error('A model in this chest is no longer in your workshop.')
        // A split build's pieces from your workshop go inside it, in its table: the chest seals them with it (lib/pieces.ts carriedInline).
        const carried = chestModelOf(model, owner)
        const template = shardInnerTemplate(carried, at, plane, createdAt, creditOf(model))
        const refusal = chestShardRefusal(carried, template)
        if (refusal) throw new Error(refusal)
        signed.push(await signAsOwner(template))
      } else if (c.kind === 'audio') {
        // A rumor, as in a bag (DECK-0007 §3): the chest's signature vouches for it.
        signed.push(rumorOf(audioInnerTemplate(c.audio, at, plane, createdAt), cs.identity.pubkey))
      } else if (c.kind === 'blueprint') {
        // A card signed by you at the chest's place, the creator's record unchanged (DECK-0010 §7.3, §7.5).
        if (!readRecord(c.card.record)) throw new Error('A blueprint in this chest could not be read. Take it out and add it again.')
        signed.push(await signAsOwner(blueprintInnerTemplate(c.card.record, at, plane, createdAt)))
      } else {
        // A copy from ITEMS is the same key as this identity made it: one made by another (a draft outlives a switch) is not signed again as yours.
        if (c.copy && c.copy.pubkey !== cs.identity.pubkey) throw new Error('An item in this chest was made by another identity. Take it out and add it again.')
        // Its look rides in its tag inside a chest, a sealed one opened and carried inline (DECK-0004 §2.5).
        // The ITEMS copy's own unsent look first (HeldPlace lookObjects): its row may be gone (review of #1325).
        const event = await signAsOwner(await inlineKeyLook(chestKeyTemplate(c, at, plane, createdAt), owner, c.keyHex, (address, keyHex) => openSealedLookPayload(address, keyHex, async (ref) => c.copyLooks?.find((o) => lookAddressOf(o) === ref[1]) ?? fetchLookObject(ref))))
        signed.push(event)
        forged.push({ event, key: c.key })
      }
    }
    if (signed.length === 0) throw new Error('The chest is empty.')
    const sealed = sealEntries(signed, draft.lock.pubkey, rhythmFor(owner, draft.lock.pubkey, was))
    // A chest that holds a card is known by its payload, so every bag that carries it stays LOCAL (holdsCards).
    const cards = signed.filter((e) => !isReference(e) && e.kind === BLUEPRINT_KIND).length
    if (cards > 0) cardPayloads.set(sealed.payload, cards)
    return { chest: { name: draft.name.trim(), lockPubkey: draft.lock.pubkey, senderPubkey: sealed.senderPubkey, requires: draft.requires.trim(), payload: sealed.payload }, forged, entries: signed }
  }

  /** The key a melody lock at a chest's or a door's place is made with (DECK-0004 §3.8.7): its region's, at its bag's height; behind a door, never the room's. */
  async function locationKeyOf(d: MyDeployment): Promise<Uint8Array> {
    return d.room ? (await regionKeyOffThread(positionOf(d), d.height, MAX_COMPUTE_HEIGHT)).key : hexToBytes(d.keyHex)
  }

  /**
   * The time between a melody lock's notes, for whatever is sealed to it (lib/melody/rhythm.ts); none for any other lock.
   * As this device kept it, else as `was`, sealed to the same lock before, has it inside, else even steps.
   */
  function rhythmFor(owner: string, lockPubkey: string, was?: ChestItem): readonly unknown[] | undefined {
    const kept = keptMelody(owner, lockPubkey)
    const count = kept?.notes?.length ?? (was?.lockPubkey === lockPubkey ? was.melody?.count : undefined)
    return kept && count ? rhythmEntry(count, kept.gaps ?? (was?.lockPubkey === lockPubkey ? rhythmOf(was, kept.key) : null)) : undefined
  }
  /** What a melody's key finds of its rhythm inside a chest or door. */
  const rhythmOf = (chest: ChestItem, keyHex: string): number[] | null => { const lock = lockOfHex(keyHex); return lock ? rhythmWithSecret(chest, lock.secretHex) : null }

  /** A draft's lock as it is sealed to: a new melody's is made now, at its place, and kept on this device first; any other is what it was. */
  async function readyLock(lock: ChestLock, location: () => Promise<Uint8Array>, owner: string): Promise<{ lock: ChestLock; melody?: MelodyAsk }> {
    if (!lock.melody) return { lock }
    const melody = await makeMelodyLock(lock.melody, await location(), owner)
    return { lock: { ...lock, pubkey: melody.lock }, melody }
  }

  /**
   * A chest of yours that opens to a melody, leaving its region or height: the
   * same notes with the new place's key and a fresh salt, and what it holds
   * sealed to that. Nothing is signed here.
   */
  async function relockMelody(d: MyDeployment, locationKey: Uint8Array, owner: string): Promise<{ chest: ChestItem; sealed: BagEntry[] }> {
    const kept = d.chest ? keptMelody(owner, d.chest.lockPubkey) : null
    if (!d.chest || d.chest.door !== undefined || !kept?.notes) throw new Error(MELODY_STAYS)
    const inside = await get().chestEntries(d.eventId)
    if (typeof inside === 'string') throw new Error(inside)
    const melody = await makeMelodyLock({ notes: kept.notes, gaps: kept.gaps ?? rhythmOf(d.chest, kept.key) ?? [] }, locationKey, owner)
    const sealed = sealEntries(inside, melody.lock, rhythmFor(owner, melody.lock))
    const cards = cardsAmong(inside)
    if (cards > 0) cardPayloads.set(sealed.payload, cards)
    return { chest: { ...d.chest, lockPubkey: melody.lock, senderPubkey: sealed.senderPubkey, payload: sealed.payload, melody }, sealed: inside }
  }

  /** What a chest or door signed again asks for: a melody tag an older tab dropped comes back from the kept melody. */
  function withKeptMelody(next: ChestItem, before: Pick<NostrEvent, 'tags'>, owner: string): ChestItem {
    if (next.melody?.lock === next.lockPubkey || hasMelodyTag(before) || !melodySealing()) return next
    const kept = keptMelody(owner, next.lockPubkey)
    return kept?.notes ? { ...next, melody: { count: kept.notes.length, salt: kept.salt, lock: next.lockPubkey } } : next
  }

  /**
   * A chest of yours, signed again as `next` where it stands, in its old
   * one's place in the bag, and the bag published as it was (LIVE or LOCAL).
   * The deployment, its record among the finds and everything revealed from
   * it follow the new id, and the region's items the new envelope. `sealed`
   * is what it now holds, kept on this device (MyDeployment `sealed`).
   * REMOVE FROM CHEST, EDIT and ADD all end here.
   */
  async function replaceChest(chest: MyDeployment, wanted: ChestItem, sealed?: BagEntry[], onSigned?: (innerId: string) => Promise<void>, owner = cyber().identity.pubkey): Promise<MyDeployment> {
    const cs = cyber()
    // Begun as another identity (a switch while its signer opened the chest): not signed as this one.
    if (cs.identity.pubkey !== owner) throw new Error(SWITCHED)
    const me = owner
    const at = positionOf(chest)
    const createdAt = Math.max(Math.floor(Date.now() / 1000), chest.createdAt + 1)
    const inner = await cs.signEvent(chestInnerTemplate(withKeptMelody(wanted, chest.inner, me), at, chest.plane, createdAt, chest.inner))
    // What its lock asks for is what was signed: kept from before, or its new one.
    const asks = chestItemOf(inner)?.melody
    const { melody: _wanted, ...rest } = wanted
    void _wanted
    const next: ChestItem = { ...rest, ...(asks ? { melody: asks } : {}) }
    // Its id is known now, and nothing has gone out: what must reach disk first does.
    if (onSigned) await onSigned(inner.id)
    const key = hexToBytes(chest.keyHex)
    const wasPublic = rowsOf(me).some((d) => d.lookupId === chest.lookupId && d.published)
    // The bag as it really is (gatherInners, as deleteInstance explains),
    // with the new chest in the old one's place; a bag that somehow lacked
    // the chest gets it added rather than lost.
    const gathered = await gatherInners(chest.lookupId, key, wasPublic, chest.height, me)
    const entries = gathered.entries.some((e) => standsFor(e, chest))
      ? gathered.entries.map((e) => (standsFor(e, chest) ? inner : e))
      : [...gathered.entries, inner]
    const settings = gathered.settings ?? chest.bag ?? DEFAULT_BAG_SETTINGS
    // A card sealed in it, or beside it, keeps the bag on this device until blueprints go live (cardsKeepLocal); once
    // they are live, a chest with a card goes LIVE like any other (review of #943: an EDIT had flipped it to LOCAL).
    const sendLive = wasPublic && !(cardPayloads.has(next.payload) && !BLUEPRINT_RELAY_READY) && !cardsKeepLocal(rowsOf(me).filter((d) => d.eventId !== chest.eventId), chest.lookupId)
    const { event, published } = await publishBag(entries, key, chest.lookupId, chest.height, sendLive, settings, { at, plane: chest.plane }, undefined, gathered.entries, me)
    // Before anything here changes: the relays still hold the chest as it was.
    if (sendLive && !published) throw new Error('No relay took the new bag. The chest stays as it was.')
    let row: MyDeployment = chest
    const mine = rowsOf(me).map((d) => {
      if (d.eventId === chest.eventId) {
        row = { ...d, eventId: inner.id, inner, chest: next, createdAt, bagId: event.id, bagAt: event.created_at, published, bag: settings, ...(sealed ? { sealed } : {}) }
        if (!sealed) delete row.sealed
        return row
      }
      return d.lookupId === chest.lookupId ? { ...d, bagId: event.id, bagAt: event.created_at, published, bag: settings } : d
    })
    const discovered: Record<string, Hidden> = {}
    for (const h of Object.values(get().discovered)) {
      if (h.eventId === chest.eventId) { discovered[inner.id] = { ...h, eventId: inner.id, inner, chest: next, createdAt, bagId: event.id }; continue }
      if (h.chestId === chest.eventId) { discovered[h.eventId] = { ...h, chestId: inner.id, bagId: event.id }; continue }
      discovered[h.eventId] = h.author === me && h.lookupId === chest.lookupId ? { ...h, bagId: event.id } : h
    }
    // Seen already: the next scan finds the rewritten chest without a ceremony.
    remember([inner.id])
    if (cyber().identity.pubkey === me) set({ discovered, selectedSecret: get().selectedSecret === chest.eventId ? inner.id : get().selectedSecret })
    await commitRows(me, mine)
    return row
  }

  /** What stands behind a door follows it to its new id: a door is a new inner event whenever it is signed again. */
  /**
   * A room of yours you just put something into, by your own tap (a placement SEALED
   * IN ROOM, SEAL, CONVERT TO DOOR), opened if it is not open here, as OPEN opens it,
   * and fetched as OPEN fetches it, so what you put there shows, and what another
   * device put there comes too (owner, 2026-12-18; unopenedOwnRooms). Nothing if the
   * identity changed meanwhile, the room is open already, or its secret is not known.
   */
  async function openRoomAsTap(doorId: string, owner: string): Promise<void> {
    if (cyber().identity.pubkey !== owner || !unopenedOwnRooms(get().mine, owner).has(doorId)) return
    const secret = doorSecret(owner, doorId)
    if (!secret) return
    try {
      const m = await import('./rooms')
      if (cyber().identity.pubkey !== owner) return
      const door = m.doorAsFound(doorId)
      if (!door) return
      m.openDoorNow(door, secret)
      // Fetched as OPEN fetches it, so another device's entries come too. Filed only between writes
      // (quietBags): a late answer never lands in the middle of a placement, a SEAL or a rewrite. Waited
      // for up to ROOM_FILL_WAIT_MS, so the button that opened it is not held by a slow relay; what you
      // placed shows from your own rows meanwhile, and the rest comes when the relay answers.
      const filled = m.fillRoom(door, secret, undefined, { before: quietBags }).catch(() => null)
      await Promise.race([filled, new Promise((r) => setTimeout(r, roomFillWaitMs))])
    } catch { /* OPEN on its card still opens it */ }
  }

  /** Until no placement, SEAL or bag rewrite of this device is running: what a room fetched in the background waits for before it is filed. */
  async function quietBags(): Promise<void> {
    for (let i = 0; i < 600 && (get().deployStatus === 'working' || bagWork || get().sealingRoom); i++) {
      await (bagWork ?? new Promise((r) => setTimeout(r, 100))).catch(() => undefined)
    }
  }
  bagsQuietNow = quietBags

  function retargetRoom(from: string, to: string, owner = cyber().identity.pubkey): void {
    const rows = rowsOf(owner)
    if (from === to) return
    // Its OPEN and its CLOSE follow it too, before what stands behind it is renamed: kept by the door's id,
    // they would stay with the old one, and the room would show again though you closed it (owner, 2026-12-18).
    const lock = (rows.find((d) => d.eventId === to) ?? get().mine.find((d) => d.eventId === to))?.chest?.lockPubkey
    if (lock) {
      carryOpened(owner, from, to, lock)
      void carryClosed(owner, from, to, lock)
    }
    if (!rows.some((d) => d.room?.doorId === from)) return
    void commitRows(owner, rows.map((d) => (d.room?.doorId === from ? { ...d, room: { doorId: to } } : d)))
  }

  /** The location key of a door's room: its bag's when that bag is of its height and not itself a room bag, else computed (§3.7.3). */
  async function doorLocation(d: MyDeployment): Promise<{ key: Uint8Array; lookupId: string; height: number }> {
    const height = d.chest?.door
    if (height === undefined) throw new Error('This is not a door.')
    if (!d.room && d.height === height) return { key: hexToBytes(d.keyHex), lookupId: d.lookupId, height }
    const rk = await regionKeyOffThread(positionOf(d), height, MAX_COMPUTE_HEIGHT)
    return { key: rk.key, lookupId: rk.lookupId, height }
  }

  /**
   * A room's bag key and lookup id this device already holds, with no key work
   * and nothing bought (review of #633): a row behind any of the room's doors
   * carries them, else a door of it hidden in the place's bag at the room's own
   * height carries the region key the room key is made from (§3.7.2). Null when
   * neither, or while the room's key is being rotated.
   */
  function heldRoomBag(doorId: string, secretHex: string): { key: Uint8Array; lookupId: string } | null {
    const door = get().mine.find((m) => m.eventId === doorId)
    const h = door?.chest?.door
    if (!door || h === undefined) return null
    const doors = doorRowsOfRoom(door)
    if (doors.some((d) => d.rotating)) return null
    const ids = new Set(doors.map((d) => d.eventId))
    const behind = get().mine.find((m) => !!m.room && ids.has(m.room.doorId) && inItsBag(m) && !m.putBack)
    if (behind) { roomPlanes.set(behind.lookupId, door.plane); return { key: hexToBytes(behind.keyHex), lookupId: behind.lookupId } }
    const plain = doors.find((d) => !d.room && d.height === h)
    if (!plain) return null
    const key = roomKey(hexToBytes(plain.keyHex), hexToBytes(secretHex))
    return { key, lookupId: roomLookupIn(key, door.plane) }
  }

  /** A room's bag: held here (heldRoomBag), or made from its region's key (doorLocation). */
  async function roomBagOf(door: MyDeployment, secretHex: string): Promise<{ key: Uint8Array; lookupId: string; height: number }> {
    const height = door.chest?.door
    if (height === undefined) throw new Error('This is not a door.')
    const held = heldRoomBag(door.eventId, secretHex)
    if (held) return { ...held, height }
    const place = await doorLocation(door)
    const key = roomKey(place.key, hexToBytes(secretHex))
    return { key, lookupId: roomLookupIn(key, door.plane), height: place.height }
  }

  /** Your door rows of one room, this one included (§3.7.5), among `rows` (the signed-in identity's unless named). */
  function doorRowsOfRoom(d: MyDeployment, rows: readonly MyDeployment[] = get().mine): MyDeployment[] {
    const h = d.chest?.door
    if (h === undefined) return [d]
    const room = roomOf(positionOf(d), d.plane, h)
    return rows.filter((m) => m.chest?.door === h && m.inner.pubkey === d.inner.pubkey && roomOf(positionOf(m), m.plane, h) === room)
  }

  /**
   * What is behind a door, as rows. While LIVE the relays are asked first, each on
   * its own, and whatever they hold is read into rows: a rewrite goes by rows, so
   * anything without one would be lost by it. Refuses, in words, when no relay
   * answered, or when the bag holds anything that could not be read (a reference
   * that cannot be fetched, or past the most a bag reads, MAX_REFERENCES_PER_BAG).
   *
   * The rows are `owner`'s, the identity the door's work began as: a switch while
   * the relays answer never refiles the next identity's rows, and stops here,
   * in words, before anything is read into rows (review of #597).
   */
  async function syncRoomRows(d: MyDeployment, secretHex: string, live: boolean, owner: string, seen?: { entries: BagEntry[] }): Promise<MyDeployment[] | string> {
    if (cyber().identity.pubkey !== owner) return SWITCHED
    const place = await doorLocation(d)
    const key = roomKey(place.key, hexToBytes(secretHex))
    const lookupId = roomLookupIn(key, d.plane)
    // Whichever door a row names: one replaced from another device leaves them naming it (pruneGoneRows).
    // In the room's own bag is what makes them this room's.
    const rows = (): MyDeployment[] => {
      const own = rowsOf(owner)
      const doors = new Set(doorRowsOfRoom(d, own).map((x) => x.eventId))
      const held = own.filter((m) => m.room && (doors.has(m.room.doorId) || m.lookupId === lookupId))
      if (held.some((m) => !doors.has(m.room!.doorId))) {
        const mine = own.map((m) => (m.room && m.lookupId === lookupId && !doors.has(m.room.doorId) ? { ...m, room: { doorId: d.eventId } } : m))
        void commitRows(owner, mine)
        return mine.filter((m) => m.room && (doors.has(m.room.doorId) || m.lookupId === lookupId) && inItsBag(m))
      }
      // A row gone from the room's bag (goneFrom) stays behind as it is: never
      // staged into a rotated or renamed room's new bag, nor out with a door's
      // contents (review 4 of #595).
      return held.filter(inItsBag)
    }
    if (!live) return rows()
    const asked = await queryEach({ kinds: [HIDDEN_KIND], authors: [d.inner.pubkey], '#d': [lookupId] }, undefined, { written: true })
    if (cyber().identity.pubkey !== owner) return SWITCHED
    const answers = asked.filter((a) => a.outcome === 'answered')
    if (answers.length === 0) return 'No relay answered, so this cannot tell what is behind the door. Nothing has changed. Try again when one is reachable.'
    // Both callers destroy what they do not see, and the relay that said nothing may hold the newest bag.
    if (answers.length < asked.length) {
      // Named, so the person knows which one to wait for, or to take out of their list.
      const quiet = asked.filter((a) => a.outcome !== 'answered').map((a) => a.url)
      const one = quiet.length === 1
      return `${quiet.join(' and ')} did not answer, and ${one ? 'it' : 'they'} may hold what is behind the door. Nothing has changed. Try again when ${one ? 'it answers' : 'they answer'}.`
    }
    const newest = answers.flatMap((a) => a.events).filter((e) => e.pubkey === d.inner.pubkey).sort((a, b) => b.created_at - a.created_at)[0]
    if (!newest) return rows()
    const { doorAsFound } = await import('./rooms')
    const found = doorAsFound(d.eventId)
    const h = BigInt(place.height)
    const at = positionOf(d)
    let read: Hidden[]
    try {
      read = await unbag(newest, key, resolveReference, { at: { x: (at.x >> h) << h, y: (at.y >> h) << h, z: (at.z >> h) << h }, plane: d.plane }, place.height, undefined, { doorId: found?.eventId ?? d.eventId })
    } catch (err) {
      // Read as empty, the rewrite after this would drop all of it.
      if (err instanceof BagUnreadable) return ROOM_UNREADABLE
      throw err
    }
    if (cyber().identity.pubkey !== owner) return SWITCHED
    // A room is in its door's plane (DECK-0004 §3.7.2, One plane): an entry in
    // the other plane is no find, and a rewrite drops it as invalid, so it is
    // counted as read below, never as one that blocks the rewrite.
    const otherPlane = read.filter((h) => h.plane !== d.plane)
    read = read.filter((h) => h.plane === d.plane)
    get().addDiscovered(read)
    // Filed under this door: what the relay names by any door of the room is one room.
    // A row's item may stand in a sealed entry: its id answers for it (entryKeys, read just now by unbag).
    const held = new Set(rows().flatMap((r) => [entryKey(entryOf(r)), ...(r.ref ? [] : [r.inner.id])]))
    // Deleted here and still on a relay, because none took the rewrite: read, and gone.
    const { deleted } = get()
    for (const h of read) if (deleted[h.eventId] && (h.ref ?? h.inner)) { held.add(entryKey((h.ref ?? h.inner)!)); if (h.sealedRef) held.add(entryKey(h.sealedRef)) }
    for (const h of otherPlane) if (h.ref ?? h.inner) { held.add(entryKey((h.ref ?? h.inner)!)); if (h.sealedRef) held.add(entryKey(h.sealedRef)) }
    const standing = await bagEntries(newest, key)
    // The room bag as the relays hold it, for a caller that retracts what it named (resealDoor).
    if (seen) seen.entries = standing
    const unread = standing.filter((e) => !entryKeys(e).some((k) => held.has(k))).length
    if (cyber().identity.pubkey !== owner) return SWITCHED
    if (unread > 0) return `${unread} behind this door could not be read here. Nothing has changed. Try again when they can be.`
    return rows()
  }

  /**
   * NIP-09 of a bag no door or row names any more, signed: by its address, and its last event when known.
   * Only by `owner`, the identity whose bag it is: never by one signed in since (retractObject).
   */
  async function bagRetraction(lookupId: string, bagId: string | null, owner: string): Promise<NostrEvent> {
    const cs = cyber()
    if (cs.identity.pubkey !== owner) throw new Error(SWITCHED)
    // On the bag's own clock: quick rewrites run it ahead of the wall's, and a relay keeps a bag newer than its deletion.
    return cs.signEvent({ kind: 5, created_at: nextBagAt(lookupId), content: 'hidden content removed', tags: [['a', `${HIDDEN_KIND}:${owner}:${lookupId}`], ...(bagId ? [['e', bagId]] : []), ['k', String(HIDDEN_KIND)]] })
  }

  /** Retract a bag, best effort: whether a relay took the retraction. */
  async function retractBag(lookupId: string, bagId: string | null, owner: string): Promise<boolean> {
    const del = await bagRetraction(lookupId, bagId, owner)
    try { return (await publishMany(relaySet(), del)).ok } catch { return false }
  }

  /** Where a move is going. */
  interface MoveTarget { key: Uint8Array; lookupId: string; height: number; room?: { doorId: string } }

  /** A move with everything signed and nothing sent (stageMove). */
  interface StagedMove {
    /** Whose move: its rows go on this identity's list, whoever is signed in by then. */
    owner: string
    rows: MyDeployment[]
    moved: MyDeployment[]
    /**
     * Each resealed object, and the old one signed again a second newer, to put
     * back if the move does not land. An inline shard that goes by reference to
     * fit the target (lib/bagFit.ts) is a new object with nothing to put back
     * (`back` absent): if the move does not land, it is retracted. Its
     * reference names `hint`, chosen before the bag is signed, so the move
     * goes only once that relay holds it.
     */
    objects: Array<{ rowId: string; next: NostrEvent; back?: NostrEvent; hint?: string }>
    /**
     * Each sealed look (DECK-0004 §3.6) of a moving chest, sealed again under
     * the target's key as a new hidden object at a fresh address (the chest is
     * signed again naming it): sent before the bag, taken back if the move does
     * not land. `lookDropped`: the old addresses, retracted once no bag names
     * them (retractDroppedLooks).
     */
    looks: Array<{ next: NostrEvent }>
    /**
     * Each sealed piece of a moving split build (lib/pieces.ts), sealed again
     * under the target's key at a fresh address (its shard names the new one):
     * sent before the bag, taken back if the move does not land. The old
     * addresses join `lookDropped`, retracted the same way once no bag names them.
     */
    pieces: Array<{ next: NostrEvent }>
    lookDropped: string[]
    /** Chests signed again for their sealed looks, old id to new: what is kept by a chest's id follows (finishMove). */
    renamed: Array<[string, string]>
    to: MoveTarget
    settings: BagSettings
    bag: NostrEvent
    targetLive: boolean
    /**
     * The source without them, or its retraction when nothing is left, unless
     * the caller keeps it for last. `sealed` are the sealed entries of yours a
     * retracted source named, retracted after it (spec §7.6 Retracting).
     */
    source: { bag?: NostrEvent; retraction?: NostrEvent; settings?: BagSettings; sealed?: Reference[] } | null
  }

  /**
   * Rows of one bag moving into another: SEAL (R3) into a room, a last door's room
   * out into the place's ordinary bag, a rotation into the new room bag. This part
   * signs everything and sends nothing, so a signer that refuses leaves everything
   * as it was. A large shard of your own is sealed again under the target's key at
   * the same address, with the old version signed again to put back; a LIVE LINK
   * names a public object and only moves.
   */
  async function stageMove(rows: MyDeployment[], to: MoveTarget, keepSource: boolean, owner: string, byReference: ReadonlySet<string> = new Set()): Promise<StagedMove> {
    const cs = cyber()
    // Begun as `owner`, after awaits of the caller's own: never staged from, or signed as, one signed in since.
    if (cs.identity.pubkey !== owner) throw new Error(SWITCHED)
    const me = owner
    const staying = rows.filter((r) => melodyLeftBehind(r, positionOf(r), to.height) && !relockable(r))
    if (staying.length > 0) throw new Error(melodyStaysNamed(staying))
    const src = rows[0]
    const srcKey = hexToBytes(src.keyHex)
    const sourceLive = get().mine.some((d) => d.lookupId === src.lookupId && d.published)
    // A LIVE door's bag stays LIVE when a LOCAL room's entries come into it.
    const targetLive = sourceLive || get().mine.some((d) => d.lookupId === to.lookupId && d.published)
    const apart = melodyApart(get().mine, to.lookupId, { held: rows.some(melodyHeld), out: targetLive }, new Set(rows.map((r) => r.eventId)))
    if (apart) throw new Error(apart)
    const now = Math.floor(Date.now() / 1000)
    // The target as it stands, and whether what comes into it fits: an inline
    // shard of yours goes by reference when the target would not hold it
    // inline (lib/bagFit.ts), the largest first; refused in words when even
    // that does not fit, before anything is signed. A resealed object keeps
    // its reference entry (the same address), so it is measured as it is.
    const target = await gatherInners(to.lookupId, to.key, targetLive, to.height, me)
    const settings = to.room ? ROOM_BAG_SETTINGS : moneyAsSaved(target.settings ?? DEFAULT_BAG_SETTINGS, holdsClaimable(rows.map((r) => r.inner)))
    const place = { at: positionOf(src), plane: src.plane }
    // An item in a sealed entry goes sealed again into the target, under the
    // target's key and a fresh `d` (spec §7.6 The key: a sealed entry belongs
    // to exactly one bag; DECK-0004 §3.7.7, never re-sealed at its old
    // address). It comes as the item, which signBag seals; the old sealed
    // entry is retracted once the source no longer names it.
    // A chest's sealed looks follow it into the target's key (DECK-0004 §3.6,
    // Moving a sealed look): opened with the source's key and sealed again as
    // new hidden objects under fresh addresses, never by replacing the old
    // ones (§3.7.7: whoever a rotation shuts out would see the replacement
    // arrive), and the chest is signed again naming them. Done first, so what
    // follows plans the chest as it goes. One that cannot be opened stops the
    // move, in words: carried as it is, it would never open in the target. A
    // FEED look of your own published object moves as it is.
    const looks: StagedMove['looks'] = []
    const lookDropped: string[] = []
    const renamed: Array<[string, string]> = []
    const resealLooks = async (r: MyDeployment): Promise<MyDeployment> => {
      if (r.type === 'key') return resealKeyLook(r)
      if (r.type !== 'chest' || !r.chest?.look || r.inner.pubkey !== me || src.keyHex.toLowerCase() === bytesToHex(to.key)) return r
      if (sealedLookAddresses(r.chest.look, me).length === 0) return r
      const guarded = (t: EventTemplate): Promise<NostrEvent> => { if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED); return cs.signEvent(t) }
      const sealedLook = await sealLookTags(r.chest.look, {
        key: to.key, owner: me, createdAt: now, newD: placementId, sign: guarded,
        // Sent with the move, before its bag (sendMove), to every relay of yours: the first named as the hint.
        send: async () => relaySet()[0] ?? '',
        fromKeyHex: src.keyHex, open: (address, keyHex) => openSealedLookPayload(address, keyHex, fetchLookObject),
      })
      if (sealedLook.objects.length === 0) return r
      // A door's secret is kept by its id: one this device does not hold could not follow the door to its new id, and its room would be lost.
      const secret = r.chest.door !== undefined ? doorSecret(me, r.eventId) : null
      if (r.chest.door !== undefined && !secret) throw new Error('A door in this room wears its own model, and this device does not hold its secret, so it cannot move with it. Open that door first.')
      const chest: ChestItem = { ...r.chest, look: sealedLook.tags }
      const inner = await guarded(chestInnerTemplate(chest, positionOf(r), r.plane, Math.max(now, r.inner.created_at + 1), r.inner))
      // Kept under the new id before anything goes out, as a moved door's is (deploy).
      if (secret) await commitDoorSecret(me, inner.id, secret)
      for (const next of sealedLook.objects) looks.push({ next })
      lookDropped.push(...sealedLook.dropped)
      renamed.push([r.eventId, inner.id])
      const named = sealedLookAddresses(sealedLook.tags, me)
      const kept = (r.lookObjects ?? []).filter((o) => named.includes(`${o.kind}:${o.pubkey}:${dOf(o)}`))
      const { lookObjects: _was, ...rest } = r
      void _was
      // Kept on the row only while the target is LOCAL, for BROADCAST to send.
      return { ...rest, eventId: inner.id, inner, chest, ...(targetLive ? {} : { lookObjects: [...sealedLook.objects, ...kept] }) }
    }
    // A key's sealed look follows it the same way (DECK-0004 §2.5): opened with
    // the source's key, sealed again under the target's at a fresh address,
    // and the key signed again naming it, as a move of it writes it.
    const resealKeyLook = async (r: MyDeployment): Promise<MyDeployment> => {
      if (!r.key?.look || r.inner.pubkey !== me || src.keyHex.toLowerCase() === bytesToHex(to.key)) return r
      const tag = keyLookTag(r.inner.tags)
      if (!tag || sealedLookAddresses([tag], me).length === 0) return r
      const guarded = (t: EventTemplate): Promise<NostrEvent> => { if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED); return cs.signEvent(t) }
      const before = movedTemplate(r.inner, positionOf(r), r.plane, Math.max(now, r.inner.created_at + 1))
      const sealed = await sealKeyLook(before, {
        key: to.key, owner: me, createdAt: now, newD: placementId, sign: guarded,
        send: async () => relaySet()[0] ?? '',
        fromKeyHex: src.keyHex, open: (address, keyHex) => openSealedLookPayload(address, keyHex, fetchLookObject),
      })
      if (sealed.objects.length === 0) return r
      const inner = await guarded(sealed.template)
      const key = keyItemOf(inner)
      if (!key) return r
      for (const next of sealed.objects) looks.push({ next })
      // The old sealed look is not retracted: a copy of the key in ITEMS still names it.
      renamed.push([r.eventId, inner.id])
      const { lookObjects: _was, ...rest } = r
      void _was
      return { ...rest, eventId: inner.id, inner, key, ...(targetLive ? {} : { lookObjects: [...sealed.objects] }) }
    }
    // A split build's pieces follow it into the target's key the same way
    // (lib/pieces.ts): opened with the source's key, sealed again at fresh
    // addresses, and its shard signed again naming them (a shard by reference
    // is sealed again below, from the shard as it now names them). A piece
    // that cannot be fetched stops the move, in words.
    const pieces: StagedMove['pieces'] = []
    const resealPieces = async (r: MyDeployment): Promise<MyDeployment> => {
      if (r.type !== 'shard' || !r.shard || r.inner.pubkey !== me || src.keyHex.toLowerCase() === bytesToHex(to.key)) return r
      // A LIVE LINK names a public object: nothing of it is sealed.
      if (r.ref && !r.inner.tags.some((t) => t[0] === 'encrypted')) return r
      if (pieceAddresses(r.shard, me).length === 0) return r
      const guarded = (t: EventTemplate): Promise<NostrEvent> => { if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED); return cs.signEvent(t) }
      const plan = await planPieces(r.shard, me, async (address) => {
        const got = await openOnePiece(address, src.keyHex, fetchHiddenObject)
        if (got === 'missing' && (!r.pieces || r.pieces.includes(address))) throw new Error(PIECE_NOT_FETCHED)
        return typeof got === 'string' ? undefined : got.payload
      }, placementId, false)
      if (plan.pieces.length === 0) return r
      const signed: NostrEvent[] = []
      for (const p of plan.pieces) signed.push(await guarded(await objectTemplateOf(p.payload, to.key, p.d, now)))
      for (const p of plan.pieces) {
        notePieceKey(p.address, bytesToHex(to.key))
        primePiece(p.address, JSON.parse(p.payload) as unknown)
      }
      for (const next of signed) pieces.push({ next })
      lookDropped.push(...plan.pieces.map((p) => p.from))
      const shard = plan.parent
      const { pieceObjects: _was, ...rest } = r
      void _was
      // Kept on the row only while the target is LOCAL, for BROADCAST to send.
      const kept = { shard, pieces: plan.pieces.map((p) => p.address), ...(targetLive ? {} : { pieceObjects: signed }) }
      if (r.ref) return { ...rest, ...kept }
      const inner = await guarded(editedTemplate(shardInnerTemplate(shard, positionOf(r), r.plane, Math.max(now, r.inner.created_at + 1)), r.inner))
      renamed.push([r.eventId, inner.id])
      return { ...rest, ...kept, eventId: inner.id, inner }
    }
    // A chest that opens to a melody, into a bag of another height: a new lock
    // for the same notes, made with that height's key (relockMelody).
    let location: Promise<Uint8Array> | null = null
    const relockRow = async (r: MyDeployment): Promise<MyDeployment> => {
      if (!melodyLeftBehind(r, positionOf(r), to.height)) return r
      location ??= to.room ? regionKeyOffThread(positionOf(src), to.height, MAX_COMPUTE_HEIGHT).then((rk) => rk.key) : Promise.resolve(to.key)
      const { chest, sealed } = await relockMelody(r, await location, me)
      if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
      const inner = await cs.signEvent(chestInnerTemplate(chest, positionOf(r), r.plane, Math.max(now, r.inner.created_at + 1), r.inner))
      renamed.push([r.eventId, inner.id])
      return { ...r, eventId: inner.id, inner, chest, sealed }
    }
    const moving: MyDeployment[] = []
    // Relocked first: chestEntries reads the row by the id it has now.
    for (const row of rows) moving.push(await resealPieces(await resealLooks(await relockRow(row))))
    const reseal = new Set(moving.filter((r) => r.sealedRef && !r.ref).map((r) => r.inner.id))
    const coming = moving.map((r) => (reseal.has(r.inner.id) ? r.inner : entryOf(r)))
    const fit = fitByReference(mergeEntries(target.entries, coming), coming, to.lookupId, to.height, settings, place, target.entries, me, byReference, reseal)
    if (fit.refusal) throw new Error(fit.refusal)
    const moved: MyDeployment[] = []
    const objects: StagedMove['objects'] = []
    for (const r of moving) {
      if (reseal.has(r.inner.id)) {
        const { sealedRef: _ref, sealedEvent: _event, ...item } = r
        void _ref
        void _event
        moved.push(item)
        continue
      }
      // A candidate is an inline shard (lib/bagFit.ts referenceFor): its content is the object's payload.
      const fitted = r.ref ? undefined : fit.refs.get(entryKey(entryOf(r)))
      if (fitted) {
        const next = await objectFor(r.inner as NostrEvent, fitted, to.key, Math.max(now, r.inner.created_at + 1), owner)
        objects.push({ rowId: r.eventId, next, hint: fitted.ref[2] })
        moved.push({ ...r, eventId: next.id, inner: next, ref: fitted.ref, ...keptLineage(r) })
      } else if (r.ref && r.shard && r.inner.pubkey === me && r.inner.kind === OBJECT_KIND && r.inner.tags.some((t) => t[0] === 'encrypted')) {
        const at = Math.max(now, r.inner.created_at + 1)
        // Before each signature, as each follows a wait: one signed in since is never asked (review of #599).
        const template = await objectTemplate(r.shard, to.key, dOf(r.inner), at)
        if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
        const next = await cs.signEvent(template)
        if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
        const back = await cs.signEvent({ kind: r.inner.kind, created_at: at + 1, content: r.inner.content, tags: r.inner.tags })
        const ref = referenceTo(next, positionOf(r), r.plane, relaySet()[0] ?? '')
        objects.push({ rowId: r.eventId, next, back })
        moved.push({ ...r, eventId: next.id, inner: next, ref })
      } else moved.push(r)
    }
    const bag = await signBag(mergeEntries(target.entries, moved.map(entryOf)), to.key, to.lookupId, to.height, settings, place, target.entries, me, reseal)
    let source: StagedMove['source'] = null
    if (!keepSource) {
      const was = await gatherInners(src.lookupId, srcKey, sourceLive, src.height, me)
      const left = was.entries.filter((e) => !rows.some((r) => standsFor(e, r)))
      const kept = was.settings ?? src.bag ?? DEFAULT_BAG_SETTINGS
      if (left.length > 0) source = { bag: await signBag(left, srcKey, src.lookupId, src.height, kept, place, was.entries, me), settings: kept }
      else source = sourceLive ? { retraction: await bagRetraction(src.lookupId, src.bagId, me), sealed: was.entries.filter((e): e is Reference => isReference(e) && sealedRefParts(e)?.pubkey === me) } : {}
    }
    return { owner: me, rows, moved, objects, looks, pieces, lookDropped, renamed, to, settings, bag, targetLive, source }
  }

  /**
   * The signed move's objects and new bag, out: a bag never names what no relay has.
   * If any relay step fails, the old versions go back and nothing has moved. A row
   * whose old version no relay took keeps it to put back (MyDeployment `putBack`).
   */
  async function sendMove(stage: StagedMove): Promise<void> {
    // LOCAL: the signed bag is the record, so what it sealed is the rows' now.
    if (!stage.targetLive) { settleSealed(stage.bag, true); return }
    const sent: StagedMove['objects'] = []
    const sentLooks: StagedMove['looks'] = []
    const fail = async (words: string): Promise<never> => {
      await undoObjects(sent, stage.owner)
      // A new sealed look or piece no bag names: taken back. The old one was never touched.
      await undoLooks(sentLooks)
      throw new Error(words)
    }
    for (const l of stage.looks) {
      const ok = await publishMany(relaySet(), l.next).then((r) => r.ok, () => false)
      if (!ok) await fail("No relay took a chest's model being moved. Nothing has moved.")
      sentLooks.push(l)
    }
    for (const l of stage.pieces) {
      const ok = await publishMany(relaySet(), l.next).then((r) => r.ok, () => false)
      if (!ok) await fail('No relay took a piece of a shard being moved. Nothing has moved.')
      sentLooks.push(l)
    }
    for (const o of stage.objects) {
      // A new object must be on the relay its reference names: a finder looks there.
      const ok = o.hint
        ? await publishMany([o.hint], o.next).then((r) => r.ok, () => false)
        : await publishMany(relaySet(), o.next).then((r) => r.ok, () => false)
      if (!ok) await fail('No relay took a shard being moved. Nothing has moved.')
      sent.push(o)
      const rest = o.hint ? relaySet().filter((u) => u !== o.hint) : []
      if (rest.length > 0) void publishMany(rest, o.next).catch(() => undefined)
    }
    const out = await sendBag(stage.bag).catch(() => ({ ok: false as const, reason: '' }))
    if (!out.ok) await fail(out.reason === LOCAL_LOOK_NOT_SENT ? LOCAL_LOOK_NOT_SENT : 'No relay took the new bag. Nothing has moved.')
  }

  /** New sealed looks of a move that did not land: no bag names them, so they are taken back. */
  async function undoLooks(sent: StagedMove['looks']): Promise<void> {
    for (const l of sent) await retractObject(l.next).catch(() => undefined)
  }

  /** A landed move's old sealed looks, retracted now that no bag of yours names the chest that named them, on `relays` (those that took the old bag's rewrite or retraction). */
  async function retractDroppedLooks(stage: StagedMove, relays: string[] = relaySet()): Promise<void> {
    if (stage.lookDropped.length > 0 && stage.targetLive && relays.length > 0) await retractSealedLooks(stage.lookDropped, stage.owner, relays)
  }

  /** The old versions of what went out, back: the row follows (rekeyTo), or keeps it to put back. */
  async function undoObjects(sent: StagedMove['objects'], owner: string): Promise<void> {
    for (const o of sent) {
      // A new object no bag names now: taken back, as a hide that failed takes its object back.
      if (!o.back) { await retractObject(o.next).catch(() => undefined); continue }
      if (await publishRetried(o.back)) rekeyTo(o.rowId, o.back, owner)
      else keepPutBack(o.rowId, o.back, owner)
    }
  }

  /** A sent move's rows, and its source without them. Says so, in words, if no relay took the source: what moved has moved, and the old bag still names it until it is sent again. */
  async function finishMove(stage: StagedMove): Promise<void> {
    const src = stage.rows[0]
    const before = rowsOf(stage.owner)
    let sourcePublished = false
    if (stage.source?.bag) {
      if (before.some((d) => d.lookupId === src.lookupId && d.published)) sourcePublished = await sendBag(stage.source.bag).then((r) => r.ok, () => false)
      else settleSealed(stage.source.bag, true)
    }
    // Where the old bag no longer names what moved: the relays that took its rewrite, or its retraction.
    let unnamedOn: string[] = []
    if (stage.source?.retraction) {
      const out = await publishMany(relaySet(), stage.source.retraction).catch(() => ({ ok: false as const, reason: '' }))
      // The bag is deleted: so is every sealed entry it named, on the relays that took the deletion.
      if (out.ok && stage.source.sealed) await retractSealedAmong(stage.source.sealed, stage.owner, tookOf(out))
      if (out.ok) unnamedOn = tookOf(out)
    }
    const leaving = new Set(stage.rows.map((r) => r.eventId))
    const keyHex = bytesToHex(stage.to.key)
    const fresh = stage.moved.map((r): MyDeployment => {
      const { room: _was, putBack: _done, ...rest } = r
      void _was
      void _done
      return { ...rest, ...(stage.to.room ? { room: stage.to.room } : {}), lookupId: stage.to.lookupId, keyHex, height: stage.to.height, bagId: stage.bag.id, bagAt: stage.bag.created_at, published: stage.targetLive, bag: stage.settings }
    })
    const wasLive = before.some((d) => d.lookupId === src.lookupId && d.published)
    const mine = [
      ...rowsOf(stage.owner).filter((d) => !leaving.has(d.eventId)).map((d) => {
        if (d.lookupId === stage.to.lookupId) return { ...d, bagId: stage.bag.id, bagAt: stage.bag.created_at, published: stage.targetLive, bag: stage.settings }
        return d.lookupId === src.lookupId && stage.source?.bag ? { ...d, bagId: stage.source.bag.id, bagAt: stage.source.bag.created_at, published: sourcePublished } : d
      }),
      ...fresh,
    ]
    // The row is what speaks for it now; a find of the old place would draw it twice.
    const discovered = { ...get().discovered }
    for (const id of leaving) delete discovered[id]
    if (cyber().identity.pubkey === stage.owner) set({ discovered })
    await commitRows(stage.owner, mine)
    for (const o of stage.objects) forgetReference(fresh.find((f) => f.inner.id === o.next.id)?.ref ?? [])
    // What is kept by a re-signed chest's id follows it: a door's room (its secret already did, stageMove), and its open card.
    for (const [from, to] of stage.renamed) {
      retargetRoom(from, to, stage.owner)
      if (cyber().identity.pubkey === stage.owner && get().selectedSecret === from) set({ selectedSecret: to })
    }
    // The source no longer names the moved chests: their old sealed looks go, only
    // where it no longer does. A kept source (a rotation's old room) still names
    // them until its own retraction.
    if (stage.source?.bag && (sourcePublished || !wasLive)) unnamedOn = relaySet()
    if (unnamedOn.length > 0) await retractDroppedLooks(stage, unnamedOn)
    if (stage.source?.bag && wasLive && !sourcePublished) throw new Error('It moved, but no relay took the old bag without it. Send that bag again, or the old place still names it.')
  }

  /**
   * SEAL (R3): rows of yours in a room's cube, moved into its bag. One move for
   * each bag they come out of, since HERE lists every height (hereInRoom) and
   * each height is a bag of its own; one at a time, each reading the room bag
   * the one before wrote. The room bag as it will end is measured first, and
   * refused in words before anything is signed when it would pass what the
   * canonical relay takes (lib/bagSize.ts). A move that fails after others
   * went says how many did: never "nothing has moved".
   */
  async function sealRows(door: MyDeployment, secret: string, rows: MyDeployment[], me: string): Promise<string | null> {
    let moved = 0
    let stale = 0
    try {
      const room = await roomBagOf(door, secret)
      // Asked of every bag they come from at once, before the first of them moves.
      const staying = rows.filter((r) => melodyLeftBehind(r, positionOf(r), room.height) && !relockable(r))
      if (staying.length > 0) return melodyStaysNamed(staying)
      const apart = melodyApart(get().mine, room.lookupId, { held: rows.some(melodyHeld), out: rows.some((r) => r.published) }, new Set(rows.map((r) => r.eventId)))
      if (apart) return apart
      const to: MoveTarget = { key: room.key, lookupId: room.lookupId, height: room.height, room: { doorId: door.eventId } }
      const live = rows.some((r) => r.published) || get().mine.some((m) => m.lookupId === room.lookupId && m.published)
      const target = await gatherInners(room.lookupId, room.key, live, room.height, me)
      // The inline shards that go by reference so the room holds them all,
      // chosen once for every bag they come from (lib/bagFit.ts): each move
      // below takes them in that form, so the first never leaves too little
      // room for the last.
      const coming = rows.map(entryOf)
      const fit = fitByReference(mergeEntries(target.entries, coming), coming, room.lookupId, room.height, ROOM_BAG_SETTINGS, { at: positionOf(door), plane: door.plane }, target.entries, me)
      if (fit.refusal) return fit.refusal
      const byReference = new Set(fit.refs.keys())
      const bags = new Map<string, MyDeployment[]>()
      for (const r of rows) bags.set(r.lookupId, [...(bags.get(r.lookupId) ?? []), r])
      for (const group of bags.values()) {
        const done = await moveEntries(group, to, me, byReference)
        moved += done.moved
        stale += done.stale
      }
      return stale > 0 ? `${moved} OF ${rows.length} MOVED. ${stale} ${stale === 1 ? 'WAS' : 'WERE'} MOVED OR DELETED ON ANOTHER DEVICE.` : null
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      if (moved === 0) return why
      return `${moved} OF ${rows.length} MOVED. ${why.replace(/\s*Nothing has moved\.?/i, '').trim()}`
    }
  }

  /**
   * All of a move: sign everything, send the new, finish with the old. The bag
   * they come out of is read first: a row it no longer holds (moved or deleted
   * from another device, gatherInners marks it) is left out, before anything is
   * signed, so the move never brings it back (as MOVE_STALE refuses one). How many
   * moved, and how many were left out for that.
   */
  async function moveEntries(rows: MyDeployment[], to: MoveTarget, owner: string, byReference?: ReadonlySet<string>): Promise<{ moved: number; stale: number }> {
    if (rows.length === 0) return { moved: 0, stale: 0 }
    const src = rows[0]
    const sourceLive = get().mine.some((d) => d.lookupId === src.lookupId && d.published)
    const was = await gatherInners(src.lookupId, hexToBytes(src.keyHex), sourceLive, src.height, owner)
    const held = heldKeys(was.entries)
    const fresh = rows.filter((r) => rowHeld(held, r))
    if (fresh.length > 0) {
      const stage = await stageMove(fresh, to, false, owner, byReference)
      await sendMove(stage)
      await finishMove(stage)
    }
    return { moved: fresh.length, stale: rows.length - fresh.length }
  }

  /**
   * A HIDE AGAIN or BROADCAST rewriting a bag now, or null. Each reads the bag,
   * then writes it with what it read, and so does a hide: two at once at the
   * same bag and the later write drops what the earlier one added (a door
   * sealed in that window, then pruned as gone by the door rule). Neither
   * starts while a hide is working, nor while the other runs, and a hide that
   * starts meanwhile waits for it before it reads anything (review of #595).
   */
  let bagWork: Promise<unknown> | null = null
  function holdBags<T>(work: () => Promise<T>): Promise<T> {
    const running = work()
    bagWork = running
    const free = (): void => { if (bagWork === running) bagWork = null }
    running.then(free, free)
    return running
  }

  /** HIDE AGAIN's copy of a row gone from its bag (hideAgain), as `owner`, under the bag lock. */
  async function hideCopy(d: MyDeployment, owner: string): Promise<string | null> {
    const cs = cyber()
    const eventId = d.eventId
    // A FRESH copy where it was: a new id and no lineage `d`, so it is a
    // placement of its own, listed and deletable on every device, and never
    // read as the old version of something moved elsewhere (arkinox's
    // ruling, review 4 of #595). Hidden audio is sealed again under a fresh
    // key, as PLACE AGAIN's copy is, so no two placements share one.
    const at = positionOf(d)
    const now = Math.floor(Date.now() / 1000)
    // Every signature here is the hider's, and each comes after a wait: the
    // file fetched, opened and sealed again before its upload is signed, the
    // bag read before the copy is signed. A switch meanwhile had the identity
    // signed in since sign the upload, and the copy, of the one that began
    // it (identity-switch audit, 2026-11-19). Stopped instead, as PLACE stops.
    const signAsOwner = (t: EventTemplate, patienceMs?: number): Promise<NostrEvent> => {
      if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED)
      return cs.signEvent(t, patienceMs)
    }
    try {
      let audio = d.audio
      let template: EventTemplate
      if (d.type === 'audio' && d.audio) {
        audio = { ...d.audio, ...(await resealCopy(d.audio, (t) => signAsOwner(t, AUDIO_SIGN_PATIENCE_MS))) }
        template = audioInnerTemplate(audio, at, d.plane, Math.max(now, d.inner.created_at + 1))
      } else template = freshCopyTemplate(d.inner, Math.max(now, d.inner.created_at + 1))
      const rumor = d.type === 'message' || d.type === 'audio'
      const key = hexToBytes(d.keyHex)
      const existing = await gatherInners(d.lookupId, key, true, d.height, owner)
      const settings = d.room ? ROOM_BAG_SETTINGS : moneyAsSaved(existing.settings ?? d.bag ?? DEFAULT_BAG_SETTINGS, holdsClaimable([template]))
      // Whether the copy fits inline, before it is signed: a shard goes by
      // reference when the bag would not hold it inline (lib/bagFit.ts), and
      // a bag that cannot hold it either way refuses it now, in words.
      const planned = plannedItem(template, owner, rumor)
      const fit = fitByReference(mergeEntries(existing.entries, [planned]), [planned], d.lookupId, d.height, settings, { at, plane: d.plane }, existing.entries, owner)
      if (fit.refusal) return fit.refusal
      const fitted = fit.refs.get(planned.id)
      // A message and hidden audio are rumors, never signed (spec §7.6). A
      // shard that goes by reference is signed only as its object.
      let inner = rumor ? rumorOf(template, owner) as NostrEvent : fitted ? planned : await signAsOwner(template)
      let ref: Reference | undefined
      if (fitted) {
        // The object first: a bag never names what no relay has.
        inner = await objectFor(planned, fitted, key, template.created_at, owner)
        const took = await republish(inner)
        if (!took) return 'No relay took the shard. Try again when one is reachable.'
        ref = [fitted.ref[0], fitted.ref[1], took, ...fitted.ref.slice(3)]
        forgetReference(ref)
      }
      const sent = await publishBag(mergeEntries(existing.entries, [ref ?? inner]), key, d.lookupId, d.height, true, settings, { at, plane: d.plane }, undefined, existing.entries, owner)
        .catch(async (err: unknown) => { if (ref) await retractObject(inner).catch(() => undefined); throw err })
      const { event, published } = sent
      if (!published) {
        if (ref) await retractObject(inner).catch(() => undefined)
        return keptHere(event) ? keptHere(event) : sent.reason === LOCAL_LOOK_NOT_SENT ? LOCAL_LOOK_NOT_SENT : 'No relay took the bag. Try again when one is reachable.'
      }
      const { goneFrom: _was, ...rest } = d
      void _was
      const fresh: MyDeployment = { ...rest, eventId: inner.id, inner, ...(ref ? { ref } : {}), ...(audio ? { audio } : {}), createdAt: now, bagId: event.id, bagAt: event.created_at, published: true, bag: settings }
      // The fresh copy takes the marked row's place; the old id is done with here.
      await commitRows(owner, rowsOf(owner).map((m) => (m.eventId === eventId ? fresh : m.lookupId === d.lookupId && inItsBag(m) ? { ...m, bagId: event.id, bagAt: event.created_at, published: true, bag: settings } : m)))
      const deleted = { ...get().deleted, [eventId]: true as const }
      set({ deleted })
      saveDeleted(deleted)
      // A key you hold is held as this copy, in the place of the version
      // before: one ITEMS row per keypair (review of #595); one you never
      // picked up stays not held (arkinox, 2026-11-06). In the items of the
      // identity that hid it, whoever is signed in by now (review of #599).
      // Its bag's key goes with it, so a sealed look on the new copy opens from ITEMS (HeldPlace keyHex).
      if (d.key) void useInventory.getState().holdAgain(inner, d.key, { lookupId: d.lookupId, bagId: event.id, at: d.at, plane: d.plane, height: d.height, keyHex: d.keyHex }, owner)
      return null
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  }

  async function broadcastBag(lookupId: string): Promise<boolean> {
    if (get().broadcasting) return false
    // Asked for by this identity: its rows only, and nothing sent as the next
    // one if they switch on the way (#559 follow-up).
    const owner = cyber().identity.pubkey
    const switched = (): boolean => {
      if (cyber().identity.pubkey === owner) return false
      set({ broadcasting: null, broadcastError: SWITCHED, broadcastFailed: lookupId })
      return true
    }
    // A bag holding a blueprint card (or a chest with one) sends nothing at all until blueprints go live: not its
    // sealed entries, looks or objects either, which would carry the card or name what stays here.
    if (!BLUEPRINT_RELAY_READY && cardsKeepLocal(rowsOf(owner), lookupId)) { set({ broadcastError: CARDS_LOCAL_NOTE, broadcastFailed: lookupId }); return false }
    // Nor one with a melody lock, or a door whose room holds one, until those do.
    const doors = new Set(rowsOf(owner).filter((d) => d.lookupId === lookupId && d.chest?.door !== undefined).map((d) => d.eventId))
    if ([lookupId, ...rowsOf(owner).flatMap((d) => (d.room && doors.has(d.room.doorId) ? [d.lookupId] : []))].some((id) => melodyKeepsLocal(rowsOf(owner), id))) { set({ broadcastError: melodyWords().note, broadcastFailed: lookupId }); return false }
    for (const d of rowsOf(owner).filter((m) => m.lookupId === lookupId && m.putBack)) {
      if (!(await putBackNow(d.eventId, owner))) { set({ broadcastError: PUT_BACK_PENDING, broadcastFailed: lookupId }); return false }
    }
    if (switched()) return false
    const items = rowsOf(owner).filter((d) => d.lookupId === lookupId)
    if (items.length === 0) return false
    // A door must never go out before its room: it would open onto nothing.
    const doorIds = new Set(items.filter((d) => d.chest?.door !== undefined).map((d) => d.eventId))
    const rooms = new Set(rowsOf(owner).filter((d) => d.room && doorIds.has(d.room.doorId) && !d.published).map((d) => d.lookupId))
    for (const room of rooms) if (switched() || !(await broadcastBag(room))) return false
    if (switched()) return false
    set({ broadcasting: lookupId, broadcastError: null, broadcastFailed: null })
    try {
      const key = hexToBytes(items[0].keyHex)
      const existing = await gatherInners(lookupId, key, true, items[0].height, owner)
      // Objects hidden by reference go out before the bag that names them,
      // and so do the authors' objects a LIVE LINK names: a finder looks
      // them up on the relays the bag goes to.
      const me = owner
      const hinted = new Map<string, Reference>()
      const rehinted = new Map<string, Reference>()
      // A sealed entry goes out before the bag that names it too (spec §7.6
      // Writing), and its reference names a relay that took it.
      for (const d of items) {
        if (d.ref || !d.sealedRef || !d.sealedEvent || d.sealedEvent.pubkey !== me) continue
        const took = await republish(d.sealedEvent)
        if (!took) {
          set({ broadcasting: null, broadcastError: 'No relay took an entry this bag names. Try again when one is reachable.', broadcastFailed: lookupId })
          return false
        }
        // An empty hint stays empty (sealHint); one an older build wrote names a relay that took it now.
        if (d.sealedRef[2] && d.sealedRef[2] !== took) rehinted.set(d.eventId, [d.sealedRef[0], d.sealedRef[1], took, ...d.sealedRef.slice(3)])
      }
      // A chest's sealed looks (DECK-0004 §3.6) go out before the bag that
      // names the chest, as a shard hidden by reference does: a finder fetches
      // them from the relays the bag goes to.
      for (const d of items) {
        for (const object of d.lookObjects ?? []) {
          if (object.pubkey !== me) continue
          const took = await republish(object)
          if (took) looksSent.add(object.id)
          if (!took) {
            set({ broadcasting: null, broadcastError: d.type === 'key' ? KEY_LOOK_NOT_BROADCAST : "No relay took a chest's model this bag names. Try again when one is reachable.", broadcastFailed: lookupId })
            return false
          }
        }
      }
      // A split build's pieces (lib/pieces.ts) go out before the bag that names their parent too.
      for (const d of items) {
        for (const object of d.pieceObjects ?? []) {
          if (object.pubkey !== me) continue
          if (!(await republish(object))) {
            set({ broadcasting: null, broadcastError: 'No relay took a piece of a shard this bag names. Try again when one is reachable.', broadcastFailed: lookupId })
            return false
          }
        }
      }
      // A seed planted while LOCAL kept its DNA here: it goes out before the
      // bag, or no finder could grow the seed (DECK-0008 §8.2). A DNA this
      // device does not have was on the relays already.
      const sentDnas = new Set<string>()
      for (const d of items) {
        const seed = d.type === 'seed' && d.inner ? seedItemOf(d.inner) : null
        const dnaId = seed?.dnaId
        // Each DNA once; one another author planted from is theirs to publish, and was public when planted.
        if (!dnaId || sentDnas.has(dnaId)) continue
        sentDnas.add(dnaId)
        const v = await dnaResolver.resolve(dnaId)
        if (v.state === 'ok' && v.author !== owner) continue
        if (v.state !== 'ok' && v.state !== 'mixed') continue
        const took = await republish(v.event)
        if (!took) {
          set({ broadcasting: null, broadcastError: 'No relay took the DNA a seed in this bag plants. Try again when one is reachable.', broadcastFailed: lookupId })
          return false
        }
      }
      for (const d of items) {
        if (!d.ref) continue
        const foreign = d.inner.pubkey !== me
        if (foreign && (isProtected({ event: d.inner }) || await authorDeleted({ pubkey: d.inner.pubkey, address: d.ref[1], id: d.inner.id, createdAt: d.inner.created_at }))) {
          set({ broadcasting: null, broadcastError: isProtected({ event: d.inner }) ? LINK_PROTECTED : LINK_DELETED, broadcastFailed: lookupId })
          return false
        }
        // A bag naming an object no relay holds would be a permanent hole
        // for everyone, carried forward by every later rewrite. Stop here.
        const took = await republish(referenced(d.inner))
        if (!took) {
          set({ broadcasting: null, broadcastError: 'No relay took a shard this bag names. Try again when one is reachable.', broadcastFailed: lookupId })
          return false
        }
        // A LIVE LINK hidden while LOCAL named your first relay; now it names one that took the object.
        if (d.ref[0] === 'a' && d.ref[2] !== took) hinted.set(d.eventId, [d.ref[0], d.ref[1], took, ...d.ref.slice(3)] as Reference)
      }
      if (hinted.size > 0 || rehinted.size > 0) void commitRows(owner, rowsOf(owner).map((d) => (hinted.has(d.eventId) ? { ...d, ref: hinted.get(d.eventId) } : rehinted.has(d.eventId) ? { ...d, sealedRef: rehinted.get(d.eventId) } : d)))
      for (const [id, ref] of rehinted) { const x = sealedByItem.get(id); if (x) sealedByItem.set(id, { ...x, ref }) }
      // Not what the read above found gone from this bag (goneFrom): never written back.
      const gone = new Set(rowsOf(owner).filter((d) => !inItsBag(d)).map((d) => d.eventId))
      const fresh = items.filter((d) => !gone.has(d.eventId)).map((d) => (hinted.has(d.eventId) ? { ...d, ref: hinted.get(d.eventId) } : rehinted.has(d.eventId) ? { ...d, sealedRef: rehinted.get(d.eventId) } : d))
      // The re-hinted entries replace the bag's older ones for the same placement.
      const keep = existing.entries.filter((e) => !fresh.some((d) => (d.ref && entryKey(e) === entryKey(d.ref)) || (d.sealedRef && entryKey(e) === entryKey(d.sealedRef))))
      const allInners = mergeEntries(keep, fresh.map(entryOf))
      const settings = existing.settings ?? DEFAULT_BAG_SETTINGS
      const { event, published } = await publishBag(allInners, key, lookupId, items[0].height, true, settings, { at: positionOf(items[0]), plane: items[0].plane }, undefined, existing.entries, owner)
      if (!published) {
        set({ broadcasting: null, broadcastError: keptHere(event) ?? 'No relay took the bag. Try again when one is reachable.', broadcastFailed: lookupId })
        return false
      }
      const relays = relaySet()
      set({ broadcasting: null })
      void commitRows(owner, rowsOf(owner).map((d) => (d.lookupId === lookupId ? { ...d, bagId: event.id, bagAt: event.created_at, published: true, relays, bag: settings } : d)))
      return true
    } catch (err) {
      set({ broadcasting: null, broadcastError: err instanceof Error ? err.message : String(err), broadcastFailed: lookupId })
      return false
    }
  }

  return {
    pending: null,
    chestBack: null,
    workshopBack: null,
    takeWorkshopBack: () => {
      const id = get().workshopBack
      if (id !== null) set({ workshopBack: null })
      return id
    },
    takeChestBack: () => {
      const draft = get().chestBack
      if (draft) set({ chestBack: null })
      return draft
    },
    deployHeight: 0,
    deployHeightAuto: false,
    deployUnit: 0,
    deployUp: false,
    deploySpin: 0,
    deployTurn: [0, 0, 0],
    deployFollow: false,
    deployConstrain: CONSTRAIN_DEFAULT,
    deployLink: false,
    ...freshBag(0),
    deployBagFrom: null,
    deployStatus: 'idle',
    placedLast: null,
    placeAgain: () => {
      const s = get()
      const last = s.placedLast
      if (!last || s.pending || s.deployStatus === 'working' || againName(s) === null) return false
      // The bag controls start as a new bag's, with your saved hint switches,
      // and take the riddle of your bag under the cursor, as for any new deploy.
      set({ pending: last.pending, ...last.settings, deployTurn: [...last.settings.deployTurn] as Turns, ...freshBag(last.settings.deployHeight), deployBagFrom: null, deployStatus: 'idle', deployError: null, deployNote: null, deployAsk: null })
      cyber().setBuildStep(last.step)
      return true
    },
    deployNote: null,
    deployMining: false,
    deployAsk: null,
    deployError: null,
    deployLeaveOut: [],
    setDeployLeaveOut: (room) => set({ deployLeaveOut: room === null ? [] : get().deployLeaveOut.includes(room) ? get().deployLeaveOut : [...get().deployLeaveOut, room] }),
    chooseRoomOutside: (room, roomHeight) => {
      // Left out, the room lets go of the height at once (syncRoomSnap, on this store's own change).
      get().setDeployLeaveOut(room)
      if (get().deployHeight !== roomHeight) return
      // One up, or one down at the device's limit; neither, and the status line says so (DeployBar).
      const off = outsideHeight(roomHeight, get().deployCeiling())
      if (off === null) return
      set({ deployHeightAuto: false })
      get().setDeployHeight(off)
    },
    deployRoomSnap: null,
    deploySealMove: false,
    setDeploySealMove: (on) => set({ deploySealMove: on }),
    sealingRoom: null,
    deployInto: null,
    deployDoorHeight: null,
    setDeployDoorHeight: (h) => set({ deployDoorHeight: h }),
    // Filled in by followIdentity below, once useCyberspace has loaded.
    mine: NOT_READ_YET,
    discovered: {},
    curated: null,
    deleted: loadDeleted(),
    deletedBags: loadDeletedBags(),
    scanning: false,
    broadcasting: null,
    broadcastError: null,
    broadcastFailed: null,
    selectedSecret: null,
    nearbyOpen: false,
    nearbyReturn: null,
    setNearbyOpen: (open) => set({ nearbyOpen: open }),
    setNearbyReturn: (r) => set({ nearbyReturn: r }),

    // A new deploy starts at the shard's own size, so the last deploy's choice
    // never carries silently into this one. Placing the same thing again is
    // `placedLast`'s, which carries everything on purpose.
    // A look copy (useWorkshop untouchedLookCopy) put to use here is stored now: the deploy reads it back by id.
    startDeployShard: (shardId, from) => { useWorkshop.getState().keepCopy(shardId); set({
      pending: { type: 'shard', shardId, ...(from ? { from } : {}) },
      deployLink: false,
      deployHeightAuto: true,
      deployUnit: useWorkshop.getState().shards.find((s) => s.id === shardId)?.unit ?? 0,
      // The shard's own WALK setting, as its own size.
      deployConstrain: constrainOfId(shardId),
      // Flat, aimed north, the camera not driving: the last deploy's pose no
      // more carries into this one than its size does.
      deployUp: false,
      deploySpin: 0,
      deployTurn: [0, 0, 0],
      deployFollow: false,
      // The bag settings start fresh too; the deploy bar seeds them from your
      // bag in the region under the cursor, if there is one.
      ...freshBag(get().deployHeight),
      deployBagFrom: null,
      deployStatus: 'idle',
      deployError: null,
    }) },
    // A move starts exactly as the shard stands: its height (held, not
    // fitted, so the shard stays in its bag and keeps its comments unless
    // you change it), its size, its pose and its bag's riddle, with the hint
    // switches as you last set them.
    startEditShard: (eventId) => {
      const d = get().mine.find((m) => m.eventId === eventId)
      if (!d?.shard || !editable(d, cyber().identity.pubkey) || get().deployStatus === 'working') return
      set({
        pending: { type: 'shard', shardId: eventId, edit: { eventId } },
        deployLink: false,
        deployHeight: d.height,
        // Its own height, chosen: a room it lands in stands in for it until it leaves.
        deployRoomSnap: null,
        deployHeightAuto: false,
        deployUnit: d.shard.unit,
        deployConstrain: authoredConstrainOf(d.shard),
        deployUp: d.shard.up ?? false,
        deploySpin: d.shard.spin ?? 0,
        deployTurn: [0, 0, 0],
        deployFollow: false,
        ...bagStart({ ...DEFAULT_BAG_SETTINGS, ...(d.bag ?? {}) }, d.height),
        deployBagFrom: ownBagIn(get().mine, regionOf(positionOf(d), d.plane, d.height)),
        deployStatus: 'idle',
        deployError: null,
        deployNote: null,
        deployAsk: null,
      })
    },
    startDeployObject: (object) => set({
      pending: { type: 'shard', shardId: object.address, object },
      // A copy, as B1 rules; LIVE LINK is the deploy bar's choice.
      deployLink: false,
      deployHeightAuto: true,
      deployUnit: object.shard.unit,
      deployConstrain: authoredConstrainOf(object.shard),
      // The pose its author published goes with the copy (DECK-0003 §1.7);
      // the height decides whether the snap is offered (setDeployHeight).
      deployUp: object.shard.up ?? false,
      deploySpin: object.shard.spin ?? 0,
      deployTurn: [0, 0, 0],
      deployFollow: false,
      ...freshBag(get().deployHeight),
      deployBagFrom: null,
      deployStatus: 'idle',
      deployError: null,
    }),
    startDeployMessage: (text, from) => set({ pending: from === 'cashu' ? { type: 'message', text, cashu: true } : { type: 'message', text }, ...freshDeploy() }),
    startDeployKey: (key) => set({ pending: { type: 'key', key }, ...freshDeploy() }),
    startDeployBlueprint: (card) => set({ pending: { type: 'blueprint', card }, ...freshDeploy() }),
    // Its height fits the largest bloom its scale allows (DeployBar seedReach), until + or - is pressed.
    startDeploySeed: (seed) => set({ pending: { type: 'seed', seed }, ...freshDeploy(), deployHeightAuto: true }),
    setDeployFade: (fade) => {
      const p = get().pending
      if (p?.type !== 'audio') return
      const { fade: _drop, ...rest } = p.audio
      void _drop
      edit({ pending: { ...p, audio: fade === undefined ? rest : { ...rest, fade } } })
    },
    setDeployAudioPlay: (patch) => {
      const p = get().pending
      if (p?.type !== 'audio' || get().deployStatus === 'working') return
      // One setting at a time: nothing here moves another (the bar disables a choice that cannot go with the rest).
      edit({ pending: { ...p, audio: { ...p.audio, ...patch } } })
    },
    setDeployFadeEnd: (fadeEnd) => {
      const p = get().pending
      if (p?.type !== 'audio') return
      const { fadeEnd: _drop, ...rest } = p.audio
      void _drop
      edit({ pending: { ...p, audio: fadeEnd === undefined ? rest : { ...rest, fadeEnd } } })
    },
    startDeployAudio: (audio, opts) => set({ pending: { type: 'audio', audio, ...(opts?.reseal ? { reseal: true as const } : {}), ...(opts?.server ? { server: opts.server } : {}) }, ...freshDeploy() }),
    // With shards aimed inside, the height starts at the fit that holds them
    // all (DeployBar, lib/deployFit.ts fitHeightAll) and follows the cursor
    // until + or - is pressed, as a shard's own height does.
    // A chest wears TREASURE until the model row picks another, at the
    // model's own size and WALK setting, as a shard starts.
    startDeployChest: (draft) => set({ pending: { type: 'chest', ...draft, look: DEFAULT_CHEST_LOOK }, ...freshDeploy(), ...lookStart(DEFAULT_CHEST_LOOK), deployHeightAuto: true }),

    writeAurora: async (entry, key, lookupId, place) => {
      const cs = cyber()
      const owner = cs.identity.pubkey
      // The tour builds nothing (store/tourBuilds.ts).
      if (tourBuildsNothing()) throw new Error(TOUR_BUILDS_NOTHING)
      if (entry.kind !== AURORA_KIND || entry.pubkey !== owner) throw new Error('That Aurora is not yours.')
      const live = cs.live
      const was = await gatherInners(lookupId, key, live, AURORA_HEIGHT, owner)
      // Every other entry carried forward; your one Aurora entry this one (§8.8.4: re-used, never a second, never removed).
      const entries = [...was.entries.filter((e) => isReference(e) || !(e.kind === AURORA_KIND && e.pubkey === owner)), entry]
      // The bag's own settings as they stand; a new bag the plain default, with no hint: an Aurora adds no public tag (§8.8.4).
      const settings = was.settings ?? DEFAULT_BAG_SETTINGS
      const { event, published } = await publishBag(entries, key, lookupId, AURORA_HEIGHT, live, settings, place, undefined, was.entries, owner)
      // Your rows in that bag are in the bag just written.
      if (published) {
        const rows = rowsOf(owner)
        if (rows.some((m) => m.lookupId === lookupId && inItsBag(m))) await commitRows(owner, rows.map((m) => (m.lookupId === lookupId && inItsBag(m) ? { ...m, bagId: event.id, bagAt: event.created_at, published: true, bag: settings } : m)))
      }
      if (!live) return { published: false }
      return published ? { published: true } : { published: false, reason: keptHere(event) ?? 'No relay took the bag. Try again when one is reachable.' }
    },
    writeMarker: async (entry, key, lookupId, place, height = MARKER_HEIGHT) => {
      const cs = cyber()
      const owner = cs.identity.pubkey
      if (tourBuildsNothing()) throw new Error(TOUR_BUILDS_NOTHING)
      if (entry.kind !== MARKER_KIND || entry.pubkey !== owner) throw new Error('That Region Marker is not yours.')
      const live = cs.live
      const was = await gatherInners(lookupId, key, live, height, owner)
      // Every other entry carried forward; your one Marker entry of this tier this one (§8.19.4, §8.19.12.4: one entry
      // per tier in a bag, re-used, never a second, never removed). A Grid bag keeps your Grid Marker and your signs apart.
      const tierOf = (e: { tags: string[][] }): string => e.tags.find((t) => t[0] === 'tier')?.[1] ?? '12'
      const tier = tierOf(entry)
      const entries = [...was.entries.filter((e) => isReference(e) || !(e.kind === MARKER_KIND && e.pubkey === owner && tierOf(e) === tier)), entry]
      // A Marker adds no public tag to the bag (§8.19.4).
      const settings = was.settings ?? DEFAULT_BAG_SETTINGS
      const { event, published } = await publishBag(entries, key, lookupId, height, live, settings, place, undefined, was.entries, owner)
      if (published) {
        const rows = rowsOf(owner)
        if (rows.some((m) => m.lookupId === lookupId && inItsBag(m))) await commitRows(owner, rows.map((m) => (m.lookupId === lookupId && inItsBag(m) ? { ...m, bagId: event.id, bagAt: event.created_at, published: true, bag: settings } : m)))
      }
      if (!live) return { published: false }
      return published ? { published: true } : { published: false, reason: keptHere(event) ?? 'No relay took the bag. Try again when one is reachable.' }
    },
    writeWells: async (key, lookupId, place) => {
      const cs = cyber()
      const owner = cs.identity.pubkey
      if (tourBuildsNothing()) throw new Error(TOUR_BUILDS_NOTHING)
      const wells = ownWellEntries(owner, lookupId)
      if (wells.length === 0 || wells.some((e) => e.kind !== WELL_KIND || e.pubkey !== owner)) throw new Error('That gravity well is not yours.')
      const live = cs.live
      // Every entry carried forward, your wells this device's merged with the relay's newest (gatherInners,
      // store/wellOwn.ts withOwnWells): a well another device of yours placed or changed is never dropped (§8.12.9).
      const was = await gatherInners(lookupId, key, live, WELL_HEIGHT, owner)
      const entries = was.entries
      // A well adds no public tag (§8.12.4): the bag's own settings as they stand, a new bag the plain default.
      const settings = was.settings ?? DEFAULT_BAG_SETTINGS
      const { event, published } = await publishBag(entries, key, lookupId, WELL_HEIGHT, live, settings, place, undefined, was.entries, owner)
      // This device knows what it wrote: every well of yours in the bag, the other devices' included.
      const row = ownWellsIn(owner, lookupId)
      const mine = entries.filter((e): e is NostrEvent => !isReference(e) && e.kind === WELL_KIND && e.pubkey === owner)
      if (row) {
        const kept = mergeOwnWells(row.entries, mine, row.gone)
        const ids = new Set(kept.map((e) => e.id))
        setOwnWells(owner, lookupId, { ...row, entries: kept, pending: row.pending.filter((id) => ids.has(id)) })
      }
      if (published) {
        const rows = rowsOf(owner)
        if (rows.some((m) => m.lookupId === lookupId && inItsBag(m))) await commitRows(owner, rows.map((m) => (m.lookupId === lookupId && inItsBag(m) ? { ...m, bagId: event.id, bagAt: event.created_at, published: true, bag: settings } : m)))
      }
      if (!live) return { published: false, at: event.created_at }
      return published ? { published: true, at: event.created_at } : { published: false, reason: keptHere(event) ?? 'No relay took the bag. Try again when one is reachable.' }
    },
    startPlaceChest: (draft) => {
      if (get().deployStatus === 'working') return
      const d: ChestDraft = draft ?? { name: '', lock: null, requires: '', contents: [] }
      set({ pending: { type: 'chest', name: d.name, lock: d.lock, requires: d.requires, contents: d.contents, look: DEFAULT_CHEST_LOOK }, ...freshDeploy(), ...lookStart(DEFAULT_CHEST_LOOK), deployHeightAuto: true, deployNote: null, deployAsk: null })
    },
    startPlaceDoor: () => {
      if (get().deployStatus === 'working') return
      set({ pending: { type: 'chest', door: true, name: '', lock: null, requires: '', contents: [], look: DEFAULT_DOOR_LOOK }, ...freshDeploy(), ...lookStart(DEFAULT_DOOR_LOOK), deployHeightAuto: true, deployDoorHeight: null, deployNote: null, deployAsk: null })
    },
    placeChest: () => {
      const p = get().pending
      if (!placingChest(p) || p?.type !== 'chest') return
      // At the height of the room it joins, if it joins one (syncRoomSnap).
      get().syncRoomSnap()
      // Where it lands, fixed now: the deploy point of the build cursor at the bar's height (deploy, below).
      const { position, plane } = buildCursorOf(cyber())
      // A custom look that says "corner" lands where it fills the cursor's cube, as a corner shard does (pendingCorner).
      edit({ pending: { ...p, spot: { at: shardDeployPoint(position, buildStepOf(cyber()), get().deployHeight, pendingCorner(get())), plane } }, deployError: null })
    },
    unplaceChest: (draft) => {
      const p = get().pending
      if (p?.type !== 'chest' || !p.spot || get().deployStatus === 'working') return
      const { spot: _was, ...rest } = p
      void _was
      edit({ pending: { ...rest, ...(draft ?? {}) }, deployError: null, deployAsk: null })
    },
    keepChestDraft: (draft) => {
      const p = get().pending
      // Not while it is being sealed: the deploy knows what it is finishing by
      // this very object, and a new one would leave it working for good.
      if (p?.type !== 'chest' || !p.spot || p.move || get().deployStatus === 'working') return
      edit({ pending: { ...p, ...draft } })
    },
    sealPlacedChest: async (draft) => {
      const p = get().pending
      if (p?.type !== 'chest' || !p.spot || get().deployStatus === 'working') return
      edit({ pending: { ...p, ...draft } })
      await get().deploy()
    },
    startMoveChest: (eventId) => {
      const d = get().mine.find((m) => m.eventId === eventId)
      if (!d?.chest || d.type !== 'chest' || d.inner.pubkey !== cyber().identity.pubkey || get().deployStatus === 'working') return
      // Its look as it stands, posed again from there: a chest from before
      // looks goes out wearing the built-in it was drawn as.
      const worn = lookOf({ type: 'chest', event: d.inner, bagKeyHex: d.keyHex })
      const door = d.chest.door !== undefined
      // A look this client will not read goes as it is, raw: reading it as "no look" would swap it for the built-in.
      // So does a sealed look not opened yet (DECK-0004 §3.6): the deploy opens it then, and seals it again for a new bag.
      const own = lookTagsOf(d.chest.look, d.inner.pubkey, d.keyHex)
      const unread = !!d.chest.look && (!!own.pending || (!own.closed && d.chest.look.some((t) => t.length === 2)) || (!own.open && d.chest.look.some((t) => t.length === 3 && t[2] === 'open')))
      const look: LookChoice = unread ? { from: 'kept', tags: d.chest.look! } : d.chest.look && worn ? { from: 'model', closed: worn.closed, open: worn.open, stood: { tags: d.chest.look, unit: worn.closed.unit, constrain: authoredConstrainOf(worn.closed) } } : door ? DEFAULT_DOOR_LOOK : DEFAULT_CHEST_LOOK
      const model = lookModelOf(look)
      set({
        pending: { type: 'chest', name: d.chest.name, lock: { pubkey: d.chest.lockPubkey, label: d.chest.requires || 'its lock' }, requires: d.chest.requires, contents: [], look, move: { eventId }, ...(door ? { door: true as const } : {}) },
        ...freshDeploy(),
        deployHeight: d.height,
        // Its own height, chosen: a room it lands in stands in for it until it leaves.
        deployRoomSnap: null,
        deployHeightAuto: false,
        deployUnit: model?.unit ?? 0,
        deployConstrain: model ? authoredConstrainOf(model) : CONSTRAIN_DEFAULT,
        ...bagStart({ ...DEFAULT_BAG_SETTINGS, ...(d.bag ?? {}) }, d.height),
        deployBagFrom: ownBagIn(get().mine, regionOf(positionOf(d), d.plane, d.height)),
        deployNote: null,
        deployAsk: null,
      })
    },
    startMoveItem: (eventId) => {
      const d = get().mine.find((m) => m.eventId === eventId)
      if (!d || d.type === 'shard' || d.type === 'chest' || !movable(d, cyber().identity.pubkey) || get().deployStatus === 'working') return
      const move = { eventId }
      const pending: DeployPending | null = d.type === 'key' && d.key ? { type: 'key', key: d.key, move }
        : d.type === 'message' && d.text !== undefined ? { type: 'message', text: d.text, move }
          : d.type === 'audio' && d.audio ? { type: 'audio', audio: d.audio, move }
            : null
      if (!pending) return
      set({
        pending,
        ...freshDeploy(),
        deployHeight: d.height,
        // Its own height, chosen: a room it lands in stands in for it until it leaves.
        deployRoomSnap: null,
        ...bagStart({ ...DEFAULT_BAG_SETTINGS, ...(d.bag ?? {}) }, d.height),
        deployBagFrom: ownBagIn(get().mine, regionOf(positionOf(d), d.plane, d.height)),
        deployNote: null,
        deployAsk: null,
      })
    },
    placeFromItems: (id) => {
      const item = useInventory.getState().items[id]
      if (!item) return 'That is no longer in your ITEMS.'
      const pending = placeCopyOf(item, cyber().identity.pubkey)
      if (typeof pending === 'string') return pending
      if (copyLinedUp(get())) get().cancelDeploy()
      if (get().pending || get().deployStatus === 'working') return 'Finish or cancel what is lined up first.'
      set({ pending, ...freshDeploy(), deployNote: null, deployAsk: null })
      return null
    },
    hideAgain: async (eventId) => {
      if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
      const cs = cyber()
      const owner = cs.identity.pubkey
      const d = rowsOf(owner).find((m) => m.eventId === eventId)
      if (!d || d.goneFrom === undefined) return null
      if (!againHideable(d, rowsOf(owner))) return d.ref ? HIDE_AGAIN_REF : HIDE_AGAIN_NO_DOOR
      // One bag rewrite at a time beside a hide: PLACE waits for this one (holdBags).
      if (get().deployStatus === 'working' || bagWork) return HIDE_AGAIN_BUSY
      return holdBags(() => hideCopy(d, owner))
    },
    forgetRow: (eventId) => {
      const owner = cyber().identity.pubkey
      const d = rowsOf(owner).find((m) => m.eventId === eventId && m.goneFrom !== undefined)
      if (!d) return null
      const loss = rowLoss(d, rowsOf(owner), useInventory.getState().items, owner)
      set({ lostKeys: loss?.keys ?? null })
      if (loss) return loss.why
      void commitRows(owner, rowsOf(owner).filter((m) => m.eventId !== eventId))
      return null
    },
    lostKeys: null,
    archiveLost: () => {
      for (const k of get().lostKeys ?? []) useInventory.getState().archiveMade(k.event, k.key, k.place)
      set({ lostKeys: null })
    },
    chestEntries: async (eventId) => {
      const d = get().mine.find((m) => m.eventId === eventId)
      if (!d?.chest) return 'Only the chest’s hider can change what is inside it, from the device that hid it.'
      if (d.sealed) return d.sealed
      const cs = cyber()
      const opener = openerFor(d.chest, hiderKeys(useInventory.getState().items, get().mine, cs.identity.pubkey), cs.identity.pubkey, lookupLock)
      if (!opener) return d.chest.melody ? 'This device does not have its melody. Play it open here first.' : 'Opening the chest needs the key it is sealed to, which this device does not hold.'
      try {
        return opener.by === 'key' ? openWithSecret(d.chest, opener.key.secretHex) : await openWithSigner(d.chest, cs.decryptSealed)
      } catch (err) {
        return `The chest did not open: ${err instanceof Error ? err.message : String(err)}`
      }
    },
    resealChest: async (eventId, draft) => {
      if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
      const d = get().mine.find((m) => m.eventId === eventId)
      if (!d?.chest || d.inner.pubkey !== cyber().identity.pubkey) return 'Only the chest’s hider can change it.'
      if (hasMoreLocks(d.inner)) return TWO_LOCKS
      if (!draft.name.trim()) return 'Name the chest.'
      if (draft.contents.length === 0) return 'Put something in it first.'
      // A reseal replaces everything inside. Nothing kept in the draft, and nothing
      // kept on this device: unless this device can read what is there, that
      // would wipe it for good.
      if (!d.sealed && !draft.contents.some((c) => c.kind === 'sealed')) {
        const inside = await get().chestEntries(eventId)
        if (typeof inside === 'string') return inside
      }
      // An EDIT or ADD that leaves out the last copy of a key forged inside it,
      // while something of yours is sealed to that key, is refused (keysLost),
      // with ARCHIVE offered. What was inside is the kept copy, else what opens.
      const before = d.sealed ?? (await get().chestEntries(eventId))
      if (Array.isArray(before)) {
        const keptSealed = draft.contents.flatMap((c) => (c.kind === 'sealed' ? [c.entry] : []))
        const forged = new Set(draft.contents.flatMap((c) => (c.kind === 'key' ? [c.key.itemPubkey] : [])))
        const me = cyber().identity.pubkey
        const loss = keysLost(keysOfRow({ ...d, key: undefined, sealed: before }, me), get().mine.map((m) => (m.eventId === eventId ? { ...m, sealed: keptSealed } : m)), useInventory.getState().items, me, forged)
        set({ lostKeys: loss?.keys ?? null })
        if (loss) return loss.why
      }
      if (draft.lock.melody && d.published && tuneStays(draft.lock.melody.notes)) return melodyWords().notOnRelays
      try {
        const createdAt = Math.floor(Date.now() / 1000)
        const ready = await readyLock(draft.lock, () => locationKeyOf(d), d.inner.pubkey)
        const sealed = await sealChest({ ...draft, lock: ready.lock }, positionOf(d), d.plane, createdAt, d.inner.pubkey, d.chest)
        // Its look, and everything else it carried, stay as they were.
        await replaceChest(d, { ...sealed.chest, ...(d.chest.look ? { look: d.chest.look } : {}), ...(ready.melody ? { melody: ready.melody } : {}) }, sealed.entries)
        // A key forged inside it is not held until it is taken out (arkinox, 2026-11-06).
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
    sealIntoRoom: async (doorId, eventIds) => {
      if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
      const cs = cyber()
      const me = cs.identity.pubkey
      const door = get().mine.find((d) => d.eventId === doorId)
      const secret = door ? doorSecret(me, doorId) : null
      if (!door || !secret) return 'Sealing into a room needs its door secret. Open the door first.'
      const rows = hereInRoom(get().mine, door).filter((d) => eventIds.includes(d.eventId))
      if (rows.length === 0) return 'Nothing here to seal.'
      // One bag rewrite at a time beside a hide or another SEAL (holdBags), as HIDE AGAIN.
      if (get().deployStatus === 'working' || bagWork || get().sealingRoom) return SEAL_BUSY
      set({ sealingRoom: doorId })
      let out: string | null
      try {
        out = await holdBags(() => sealRows(door, secret, rows, me))
      } finally {
        if (get().sealingRoom === doorId) set({ sealingRoom: null })
      }
      // SEAL is your tap: the room opens, so what you just sealed into it shows (openRoomAsTap). After
      // the SEAL has let go, so the room's fetch is filed as soon as it comes, not after a wait for it.
      if (get().mine.some((m) => m.room?.doorId === doorId)) await openRoomAsTap(doorId, me)
      return out
    },
    resealDoor: async (eventId, draft) => {
      if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
      const cs = cyber()
      const me = cs.identity.pubkey
      const d = get().mine.find((m) => m.eventId === eventId)
      if (!d?.chest || d.chest.door === undefined || d.inner.pubkey !== me) return 'Only the door\u2019s hider can change it.'
      if (hasMoreLocks(d.inner)) return TWO_LOCKS
      if (!draft.name.trim()) return 'Name the door.'
      const named = { ...d.chest, name: draft.name.trim(), requires: draft.requires.trim() }
      try {
        // The same lock: the same seal, a new name and label. Nothing behind it changes.
        if (draft.lock.pubkey === d.chest.lockPubkey && !doorRowsOfRoom(d).some((x) => x.rotating)) {
          const secret = doorSecret(me, eventId)
          const row = await replaceChest(d, named, undefined, secret ? (id) => commitDoorSecret(me, id, secret) : undefined)
          retargetRoom(eventId, row.eventId, me)
          return null
        }
        // A new lock rotates the room key (R10, §3.7.7). In the spec's order, so
        // nothing can be lost on the way: every door and bag is signed first, and
        // the new secret kept, before anything goes out; then the new room bag;
        // then the doors; and only when all of that has landed, the old bag goes.
        // Whoever opened it before keeps what they read, not what comes after.
        const secret = doorSecret(me, eventId)
        if (!secret) return 'Changing the lock needs the door secret. Open the door first.'
        const doorRows = doorRowsOfRoom(d)
        // Every door of the room is sealed again, so one of them with two locks refuses it for all, before anything is signed.
        if (doorRows.some((door) => hasMoreLocks(door.inner))) return ROOM_TWO_LOCKS
        if (draft.lock.melody && tuneStays(draft.lock.melody.notes) && doorRows.some((x) => x.published)) return melodyWords().notOnRelays
        // A rotation that did not finish is finished by this one: its rooms go too.
        const owed = doorRows.flatMap((door) => door.rotating ?? [])
        const live = owed.length > 0 || doorRows.some((door) => get().mine.some((m) => m.lookupId === door.lookupId && m.published))
        const oldRoom = { entries: [] as BagEntry[] }
        const synced = await syncRoomRows(d, secret, live, me, oldRoom)
        if (typeof synced === 'string') return synced
        const place = await doorLocation(d)
        const oldKey = roomKey(place.key, hexToBytes(secret))
        const oldLookup = roomLookupIn(oldKey, d.plane)
        const nextSecret = newDoorSecret()
        const nextKey = roomKey(place.key, hexToBytes(nextSecret))
        const nextLookup = roomLookupIn(nextKey, d.plane)
        const ready = await readyLock(draft.lock, () => locationKeyOf(d), me)
        const signed = new Map<string, { row: MyDeployment; next: ChestItem; inner: NostrEvent; createdAt: number }>()
        for (const door of doorRows) {
          const lockPubkey = door.eventId === eventId ? ready.lock.pubkey : door.chest!.lockPubkey
          const sealed = sealEntries(roomEntries(nextSecret) as BagEntry[], lockPubkey, rhythmFor(me, lockPubkey, door.chest))
          // Each door keeps its own melody; the edited one has its new lock's, or none.
          const { melody: asked, ...own } = door.eventId === eventId ? named : door.chest!
          const melody = asked?.lock === lockPubkey ? asked : door.eventId === eventId ? ready.melody : undefined
          const next: ChestItem = { ...own, lockPubkey, senderPubkey: sealed.senderPubkey, payload: sealed.payload, ...(melody ? { melody } : {}) }
          const createdAt = Math.max(Math.floor(Date.now() / 1000), door.createdAt + 1)
          // Before each door's signature: a switch during the last one stops it here (review of #599).
          if (cyber().identity.pubkey !== me) throw new Error(SWITCHED)
          signed.set(door.eventId, { row: door, next, createdAt, inner: await cs.signEvent(chestInnerTemplate(next, positionOf(door), door.plane, createdAt, door.inner)) })
        }
        const editedId = signed.get(eventId)!.inner.id
        // The old room's sealed entries, to retract once the old room bag is
        // (§3.7.7 step 4: "the events it referenced"): every one of yours the
        // relays' newest old room bag names, which syncRoomRows read, an item
        // deleted on this device but still named there among them; and those
        // the rows name, for what never reached a relay.
        const oldSealed: Reference[] = [...oldRoom.entries, ...synced.flatMap((r) => (r.sealedRef && !r.ref ? [r.sealedRef] : []))].filter((e): e is Reference => isReference(e) && sealedRefParts(e)?.pubkey === me)
        const stage = synced.length > 0 ? await stageMove(synced, { key: nextKey, lookupId: nextLookup, height: place.height, room: { doorId: editedId } }, true, me) : null
        const bags = new Map<string, { event: NostrEvent; settings: BagSettings; publicly: boolean }>()
        for (const lookupId of new Set(doorRows.map((door) => door.lookupId))) {
          const first = doorRows.find((door) => door.lookupId === lookupId)!
          const publicly = doorRows.some((door) => door.lookupId === lookupId && door.rotating) || get().mine.some((m) => m.lookupId === lookupId && m.published)
          const key = hexToBytes(first.keyHex)
          const gathered = await gatherInners(lookupId, key, publicly, first.height, me)
          const swap = new Map(doorRows.filter((door) => door.lookupId === lookupId).map((door) => [entryKey(entryOf(door)), signed.get(door.eventId)!.inner as BagEntry]))
          const entries = [...gathered.entries.map((e) => swap.get(entryKey(e)) ?? e), ...[...swap].filter(([k]) => !gathered.entries.some((e) => entryKey(e) === k)).map(([, v]) => v)]
          const settings = gathered.settings ?? first.bag ?? DEFAULT_BAG_SETTINGS
          bags.set(lookupId, { publicly, settings, event: await signBag(entries, key, lookupId, first.height, settings, { at: positionOf(first), plane: first.plane }, gathered.entries, me) })
        }
        const oldBagId = synced[0]?.bagId ?? null
        const retractions: NostrEvent[] = []
        if (live) for (const [lookupId, bagId] of new Map([...owed.map((o) => [o.lookupId, o.bagId] as const), [oldLookup, oldBagId] as const])) retractions.push(await bagRetraction(lookupId, bagId, me))
        // Everything is signed. From here a failure is a relay's. The new secret is
        // kept before anything goes out, under the doors it will open.
        // If this device cannot keep it, nothing goes out.
        for (const { inner } of signed.values()) await commitDoorSecret(me, inner.id, nextSecret)
        if (stage) await sendMove(stage)
        let landed = 0
        const out = new Set<string>()
        for (const [lookupId, bag] of bags) {
          if (!bag.publicly) { settleSealed(bag.event, true); landed++; out.add(lookupId); continue }
          const ok = await sendBag(bag.event).then((r) => r.ok, () => false)
          if (ok) { landed++; out.add(lookupId) }
          else if (landed === 0) {
            // No door has moved: the old one stands, and its room comes back as it was.
            if (stage) {
              await undoObjects(stage.objects, stage.owner)
              await undoLooks(stage.looks)
              await retractBag(nextLookup, stage.bag.id, stage.owner)
            }
            return 'No relay took the door. Nothing has changed.'
          } else break
        }
        // The rows follow what went out.
        const doorMine = rowsOf(me).map((m): MyDeployment => {
          const was = signed.get(m.eventId)
          const bag = bags.get(m.lookupId)
          if (was && bag) {
            const { sealed: _gone, rotating: _done, ...rest } = m
            void _gone
            void _done
            const sent = out.has(m.lookupId)
            return { ...rest, eventId: was.inner.id, inner: was.inner, chest: was.next, createdAt: was.createdAt, bagId: bag.event.id, bagAt: bag.event.created_at, published: bag.publicly && sent, bag: bag.settings, ...(sent ? {} : { rotating: [...owed, { lookupId: oldLookup, bagId: oldBagId, doorId: m.eventId }] }) }
          }
          return bag ? { ...m, bagId: bag.event.id, bagAt: bag.event.created_at, published: bag.publicly && out.has(m.lookupId), bag: bag.settings } : m
        })
        await commitRows(me, doorMine)
        const discovered = { ...get().discovered }
        for (const [old, was] of signed) {
          const h = discovered[old]
          if (h) { delete discovered[old]; discovered[was.inner.id] = { ...h, eventId: was.inner.id, inner: was.inner, chest: was.next, createdAt: was.createdAt, bagId: bags.get(was.row.lookupId)?.event.id ?? h.bagId } }
        }
        set({ discovered, selectedSecret: signed.get(get().selectedSecret ?? '')?.inner.id ?? get().selectedSecret })
        remember([...signed.values()].map((v) => v.inner.id))
        if (stage) await finishMove(stage)
        for (const [old, was] of signed) retargetRoom(old, was.inner.id, me)
        if (landed < bags.size) return 'One of this room\u2019s doors did not go out, and still names the old room. Nothing behind it is lost: EDIT it again when a relay is reachable.'
        // Last, and only now: the old room bag (§3.7.7 step 4), then the sealed
        // entries it named, emptied first (spec §7.6 Retracting). What moved
        // was sealed again under the new key with a fresh `d` (stageMove), so
        // nothing ties the new room to the old addresses.
        const tookRetraction = new Set<string>()
        for (const retraction of retractions) for (const url of tookOf(await publishMany(relaySet(), retraction).catch(() => ({ ok: false as const, reason: '' })))) tookRetraction.add(url)
        if (live && tookRetraction.size > 0) await retractSealedAmong(oldSealed, me, [...tookRetraction])
        // And the old room's chests' sealed looks, sealed again under the new key at fresh addresses (stageMove).
        if (stage && live && tookRetraction.size > 0) await retractDroppedLooks(stage, [...tookRetraction])
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
    deleteDoor: async (eventId, contents) => {
      if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
      const me = cyber().identity.pubkey
      const d = get().mine.find((m) => m.eventId === eventId)
      if (!d?.chest || d.chest.door === undefined || d.inner.pubkey !== me) return 'Only the door\u2019s hider can remove it.'
      try {
        // One of several: only this door goes. The room stays while any other
        // door opens it (§3.7.8), and what stood behind this door now stands
        // behind that one.
        const others = doorRowsOfRoom(d).filter((m) => m.eventId !== eventId)
        if (others.length > 0) {
          await get().deleteInstance(eventId)
          // On the list of the identity that removed it, whoever is signed in by now.
          retargetRoom(eventId, others[0].eventId, me)
          // What this device knew of the room it still knows, by the door that stands.
          const known = doorSecret(me, eventId)
          if (known && !doorSecret(me, others[0].eventId)) keepDoorSecret(me, others[0].eventId, known)
          return null
        }
        const secret = doorSecret(me, eventId)
        // Without the secret the door goes and its room bag stays, readable
        // only by whoever kept the secret (§3.7.8, 4.11).
        if (!secret) { await get().deleteInstance(eventId); return null }
        const live = get().mine.some((m) => (m.lookupId === d.lookupId || m.room?.doorId === eventId) && m.published)
        const rows = await syncRoomRows(d, secret, live, me)
        if (typeof rows === 'string') return rows
        const place = await doorLocation(d)
        const key = roomKey(place.key, hexToBytes(secret))
        // A door behind this one goes the same way, room and all (§3.7.8: never a room bag no door names).
        if (contents) {
          for (const r of rows) {
            if (r.chest?.door !== undefined) {
              const why = await get().deleteDoor(r.eventId, true)
              if (why) return why
            } else await get().deleteInstance(r.eventId)
          }
        }
        else await moveEntries(rows, { key: place.key, lookupId: place.lookupId, height: place.height }, me)
        // Never a room bag no door names (§3.7.8).
        if (live || rows.some((r) => r.published)) await retractBag(roomLookupId(key), null, me)
        await get().deleteInstance(eventId)
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
    convertToDoor: async (eventId) => {
      if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
      const cs = cyber()
      const me = cs.identity.pubkey
      const d = get().mine.find((m) => m.eventId === eventId)
      if (!d?.chest || d.type !== 'chest' || d.chest.door !== undefined || d.inner.pubkey !== me) return 'Only the chest\u2019s hider can convert it.'
      if (hasMoreLocks(d.inner)) return TWO_LOCKS
      if (d.height < 1) return 'A door locks a region: this chest is hidden at height 0, so MOVE it higher first.'
      if (d.room) return 'This chest stands in a room: MOVE it out of the room first.'
      // CONVERT never loses anything: every thing in the chest, as it is, unfiltered.
      let list: unknown[]
      if (d.sealed) list = d.sealed
      else {
        const opener = openerFor(d.chest, hiderKeys(useInventory.getState().items, get().mine, me), me, lookupLock)
        if (!opener) return 'Opening the chest needs the key it is sealed to, which this device does not hold.'
        try {
          const parsed = JSON.parse(opener.by === 'key' ? plaintextWithSecret(d.chest, opener.key.secretHex) : await cs.decryptSealed(d.chest.senderPubkey, d.chest.payload)) as unknown
          if (!Array.isArray(parsed)) return 'This chest holds something this client cannot read.'
          list = parsed
        } catch (err) {
          return `The chest did not open: ${err instanceof Error ? err.message : String(err)}`
        }
      }
      // Anything that could not stand in the room refuses the whole conversion:
      // the chest stays exactly as it was, and nothing has been signed or sent.
      const here = positionOf(d)
      // Its melody's rhythm is no thing: it is sealed into the door again (rhythmFor).
      const { movable, blocked } = movableIntoRoom(list.filter((e) => !isRhythm(e)), me, here, d.plane, d.height)
      if (blocked > 0) return cantMove(blocked)
      // One secret per room (§3.7.5): a door of yours already in this room hands
      // this one its secret, and what the chest held joins that room.
      const standing = ownDoors(get().mine, me).filter((o) => roomOf(o.at, o.plane, o.height) === roomOf(here, d.plane, d.height))
      if (standing.some((o) => !o.secret) || (await unseenDoorHere(here, d.plane, d.height))) return 'A door of yours already stands in this room. Open it first, and this one joins it.'
      const secret = standing[0]?.secret ?? newDoorSecret()
      const key = roomKey(hexToBytes(d.keyHex), hexToBytes(secret))
      const lookupId = roomLookupIn(key, d.plane)
      let inside = movable.map((e): BagEntry => { const { sig, ...rumor } = e.event; return sig ? e.event : rumor })
      const live = get().mine.some((m) => m.lookupId === d.lookupId && m.published)
      let bagId = ''
      let published = false
      let before: BagEntry[] = []
      // A shard from the chest that went by reference to fit the room (lib/bagFit.ts): its object, by the chest entry's id.
      const objects = new Map<string, { object: NostrEvent; ref: Reference }>()
      // The objects that went out: only these are ever taken back, and only while LIVE.
      const sentObjects: NostrEvent[] = []
      // The chest stands, so what was copied comes out: a bag this write made goes
      // (§3.7.8), and a room already there goes back to what it held.
      // The objects of shards that went by reference go once no bag names them:
      // never while a room bag that could not be put back, or retracted, still does.
      const takeBack = async (): Promise<void> => {
        const dropObjects = async (): Promise<void> => { if (live) for (const o of sentObjects) await retractObject(o).catch(() => undefined) }
        if (!published) { await dropObjects(); return }
        if (before.length === 0) { if (await retractBag(lookupId, bagId, me)) await dropObjects(); return }
        const back = await publishBag(before, key, lookupId, d.height, live, ROOM_BAG_SETTINGS, { at: here, plane: d.plane }, undefined, before, me).catch(() => null)
        if (!back?.published) return
        await commitRows(me, rowsOf(me).map((m) => (m.lookupId === lookupId ? { ...m, bagId: back.event.id, bagAt: back.event.created_at } : m)))
        await dropObjects()
      }
      try {
        if (inside.length > 0) {
          const room = await gatherInners(lookupId, key, live, d.height, me)
          before = room.entries
          // A shard of yours from the chest goes by reference when the room
          // would not hold it inline, the largest first; refused in words when
          // even that does not fit, before anything is signed.
          const fit = fitByReference(mergeEntries(room.entries, inside), inside, lookupId, d.height, ROOM_BAG_SETTINGS, { at: here, plane: d.plane }, room.entries, me)
          if (fit.refusal) return fit.refusal
          for (const e of inside) {
            const c = isReference(e) ? undefined : fit.refs.get(e.id)
            if (c) objects.set(c.key, { object: await objectFor(e as NostrEvent, c, key, Math.max(Math.floor(Date.now() / 1000), (e as NostrEvent).created_at), me), ref: c.ref })
          }
          // The objects first: a bag never names what no relay has. Each
          // reference names the relay that took its object (republish).
          if (live) {
            for (const [id, o] of objects) {
              const took = await republish(o.object)
              if (!took) {
                await takeBack()
                return 'No relay took a shard from the chest. The chest stays as it was.'
              }
              sentObjects.push(o.object)
              objects.set(id, { object: o.object, ref: [o.ref[0], o.ref[1], took, ...o.ref.slice(3)] })
            }
          }
          inside = inside.map((e) => (isReference(e) ? e : objects.get(e.id)?.ref ?? e))
          const written = await publishBag(mergeEntries(room.entries, inside), key, lookupId, d.height, live, ROOM_BAG_SETTINGS, { at: here, plane: d.plane }, undefined, room.entries, me)
            .catch(async (err: unknown) => { await takeBack(); throw err })
          bagId = written.event.id
          published = written.published
          if (live && !published) {
            await takeBack()
            return 'No relay took the room. The chest stays as it was.'
          }
          // Every entry must have reached the room bag, read back from what was
          // written: the bag writer leaves out what a chest beside it holds.
          const reached = new Set((await bagEntries(written.event, key)).map(entryKey))
          const missing = inside.filter((e) => !reached.has(entryKey(e))).length
          if (missing > 0) {
            await takeBack()
            return cantMove(missing)
          }
        }
        const sealed = sealEntries(roomEntries(secret) as BagEntry[], d.chest.lockPubkey, rhythmFor(me, d.chest.lockPubkey, d.chest))
        const look = builtInLookTags('door', { unit: 0, turn: [0, 0, 0], constrain: 'all' })
        // Only now does the chest go, in one rewrite with the door in its place.
        let row: MyDeployment
        try {
          row = await replaceChest(d, { ...d.chest, senderPubkey: sealed.senderPubkey, payload: sealed.payload, look, door: d.height }, undefined, (id) => commitDoorSecret(me, id, secret))
        } catch (err) {
          await takeBack()
          throw err
        }
        const keyHex = bytesToHex(key)
        const rows = movable.map((e): MyDeployment => {
          const p = eventPlace(e.event)!
          const { sig, ...rumor } = e.event
          const o = objects.get(e.id)
          if (o) return { eventId: o.object.id, inner: o.object, ref: o.ref, ...keptLineage({ inner: e.event }), type: e.body.type, shard: e.body.shard, bagId, at: storedAt(p.at), plane: d.plane, height: d.height, lookupId, keyHex, relays: relaySet(), createdAt: e.event.created_at, published, bag: ROOM_BAG_SETTINGS, room: { doorId: row.eventId } }
          return { eventId: e.id, inner: sig ? e.event : rumor, type: e.body.type, shard: e.body.shard, text: e.body.text, key: e.body.key, chest: e.body.chest, audio: e.body.audio, bagId, at: storedAt(p.at), plane: d.plane, height: d.height, lookupId, keyHex, relays: relaySet(), createdAt: e.event.created_at, published, bag: ROOM_BAG_SETTINGS, room: { doorId: row.eventId } }
        })
        // Any room bag's other rows name its newest envelope; the door's bag is this write's own.
        await commitRows(me, [...rowsOf(me).map((m) => (m.lookupId === lookupId && bagId ? { ...m, bagId, published } : m)), ...rows])
        // CONVERT TO DOOR is your tap: the new room opens, so what the chest held shows where it stands (openRoomAsTap).
        await openRoomAsTap(row.eventId, me)
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
    setDeployLook: (look) => {
      const p = get().pending
      if (p?.type !== 'chest' || get().deployStatus === 'working') return
      edit({ pending: { ...p, look }, ...lookStart(look), deployTurn: [0, 0, 0], deployAsk: null, deployError: null })
    },
    startDeployIntoChest: (draft, contentIndex) => {
      const c = draft.contents[contentIndex]
      if (c?.kind !== 'shard') return
      set({
        pending: { type: 'shard', shardId: c.shardId, intoChest: { draft, contentIndex } },
        deployLink: false,
        deployHeightAuto: true,
        // A re-aim starts at the size it was aimed at; a first aim at the model's own.
        deployUnit: c.aimed?.unit ?? useWorkshop.getState().shards.find((s) => s.id === c.shardId)?.unit ?? 0,
        deployConstrain: c.aimed ? constrainOfSigned(c.aimed.signed) : constrainOfId(c.shardId),
        deployUp: false,
        deploySpin: 0,
        deployTurn: [0, 0, 0],
        deployFollow: false,
        ...freshBag(get().deployHeight),
        deployBagFrom: null,
        deployStatus: 'idle',
        deployError: null,
      })
    },
    // Setting the hint yourself is the choice: nothing held comes back over it.
    // A hand flip of a hint switch is kept for every later hide (deployHintPrefs.ts).
    setDeployBag: (patch) => {
      saveHintPrefs(hintPrefsOf(patch))
      set({ deployBag: { ...get().deployBag, ...patch }, ...('hint' in patch ? { deployHintHeld: null } : {}) })
    },
    seedDeployBag: (bag) => {
      // SELECT under way: the cursor is out picking a portal's endpoint, and the
      // portal still goes into the bag it was held in. Another bag's riddle and
      // switches never come in on the way, and edits made before HIDE stay
      // (review of #1013, round 3).
      if (selectingNow()) return
      const from = get().deployBagFrom
      if ((bag?.region ?? null) === (from?.region ?? null)) return
      // Leaving your bag's region for one with no bag: back to the defaults,
      // so that bag's riddle never follows the cursor into a new bag.
      // Your bag's riddle, with the hint switches as you last set them.
      set({ ...(bag ? bagStart(bag.settings, get().deployHeight) : freshBag(get().deployHeight)), deployBagFrom: bag })
    },
    // Buryable up to the compute ceiling (past that the region derivation
    // throws); discovery only auto-scans to SCAN_MAX_HEIGHT, which the DeployBar
    // warns about.
    setDeployHeight: (h) => {
      const height = Math.max(0, Math.min(get().deployCeiling(), Math.round(h)))
      // Joining a room, the room's height stands: this is the height chosen,
      // which comes back when the placement leaves the room (syncRoomSnap).
      const snap = get().deployRoomSnap
      if (snap) {
        if (snap.chosen !== height) set({ deployRoomSnap: { ...snap, chosen: height } })
        return
      }
      set(heightPatch(height))
    },
    syncRoomSnap: () => {
      const s = get()
      // Hiding, the height is the one it went out at, whatever the cursor does.
      if (s.deployStatus === 'working') return
      // SELECT under way: the cursor is out picking a portal's endpoint, and the
      // portal still goes where HIDE held it. A room of yours crossed on the way
      // changes neither its height nor its pose and hint (review of #1013, round 4).
      if (selectingNow()) return
      const snap = s.deployRoomSnap
      if (!s.pending) {
        if (snap) set(leaveRoom(snap))
        return
      }
      const cs = cyber()
      // A chest placed first (R18) stands where PLACE CHEST put it. Otherwise
      // the build cursor: the deploy point at any height up to a room's is in
      // the same cube of that height as the cursor (space.ts deployPoint).
      const spot = s.pending.type === 'chest' ? s.pending.spot : undefined
      const room = autoRoomFor(s, cs.identity.pubkey, spot?.at ?? buildCursorOf(cs).position, spot?.plane ?? buildPlane(cs))
      if (room) {
        const key = roomOf(room.at, room.plane, room.height)
        if (snap?.room === key && s.deployHeight === room.height) return
        // The pose and the hint as they stood before any room: a low room drops them (heightPatch), leaving brings them back.
        const kept = snap?.kept ?? { up: s.deployUp, follow: s.deployFollow, hint: s.deployBag.hint }
        set({ deployRoomSnap: { room: key, chosen: snap?.chosen ?? s.deployHeight, kept }, ...heightPatch(room.height) })
      } else if (snap) set(leaveRoom(snap))
    },
    setDeployUnit: (unit) => set({ deployUnit: clampUnit(unit) }),
    setDeployConstrain: (c) => set({ deployConstrain: c }),
    setDeployUp: (up) => set({ deployUp: up, ...(up ? {} : { deployFollow: false }) }),
    setDeploySpin: (spin) => set({ deploySpin: wrapSpin(spin) }),
    setDeployFollow: (follow) => set({ deployFollow: follow }),
    // Linked, it is the author's object as they publish it: their size, no
    // turns, no snap. Back to a copy, the bar's own controls apply again.
    setDeployLink: (link) => {
      const object = get().pending?.type === 'shard' ? (get().pending as { object?: FeedObject }).object : undefined
      if (!object) return
      // Protected by its author (NIP-70): only they may republish it, which a
      // LIVE LINK must do, so it goes out only as a copy.
      if (link && isProtected(object)) return
      set(link
        ? { deployLink: true, deployUnit: object.shard.unit, deployTurn: [0, 0, 0], deployUp: false, deployFollow: false, deploySpin: 0, deployConstrain: authoredConstrainOf(object.shard), deployAsk: null }
        : { deployLink: false })
      // Copy on pick, while LIVE only (copyForLink).
      if (link && cyber().live) void copyForLink(object)
    },
    turnDeploy: (axis) => { const t = [...get().deployTurn] as Turns; t[axis] = (t[axis] + 1) % 4; set({ deployTurn: t }) },
    resetDeployTurn: () => set({ deployTurn: [0, 0, 0] }),
    deployCeiling: () => {
      const cs = cyber()
      return deployCeiling({ localMax: localKeyCeiling(), cloudMode: cs.cloudPrefs.mode, cloudCap: cs.cloud.limits?.max_hop_height ?? null })
    },
    placedElsewhere: (spot) => {
      const s = get()
      const pending = s.pending
      if (pending === null || s.deployStatus === 'working') return
      const again = repeatable(pending) ? againOf(pending) : null
      const placedLast: PlacedLast | null = again
        ? {
          pending: again,
          settings: { deployHeight: s.deployHeight, deployHeightAuto: s.deployHeightAuto, deployUnit: s.deployUnit, deployUp: s.deployUp, deploySpin: s.deploySpin, deployTurn: [...s.deployTurn] as Turns, deployFollow: s.deployFollow, deployLink: s.deployLink },
          step: cyber().buildStep, spot, count: s.placedLast?.pending === pending ? s.placedLast.count + 1 : 1,
        }
        : null
      set({ deployStatus: 'done', pending: again, deployNote: null, deployAsk: null, placedLast })
    },
    cancelDeploy: (asked = false, workshop) => {
      // Working, it is not stopped, except while it waits on the bag lock having signed nothing (review of #599).
      // Or while it mines a seed's work, which has signed nothing yet either (DECK-0008 §7).
      const mining = isMining(get().pending)
      if (get().deployStatus === 'working' && !(deployWaiting !== null && deployWaiting === get().pending) && !mining) return
      deployWaiting = null
      if (mining) cancelMining()
      // A shard being aimed into a chest gives the chest back as it was: the
      // composer reopens with the draft intact and that shard as before.
      const { pending } = get()
      const chestBack = pending?.type === 'shard' && pending.intoChest ? pending.intoChest.draft : null
      // From the workshop, CANCEL goes back to the workshop (useBuilder).
      const workshopBack = workshop ?? (asked && pending?.type === 'shard' && pending.from === 'workshop' ? pending.shardId : null)
      set({ pending: null, deployStatus: 'idle', deployError: null, deployNote: null, deployMining: false, deployAsk: null, chestBack, ...(workshopBack ? { workshopBack } : {}) })
    },
    // The yes is for the price that was asked: the key is bought at no more.
    confirmDeploy: () => { const sats = get().deployAsk?.sats; set({ deployAsk: null }); void get().deploy(typeof sats === 'number' ? sats : true) },
    declineDeploy: () => set({ deployAsk: null }),

    deploy: async (confirmed = false) => {
      // Held from outside (deployHeld): MAIN's history comes back to the latest, and nothing is signed or sent.
      if (deployHeld?.()) return
      // Taken elsewhere (deployTaken): a shard into a gravity well's cell in the sandbox.
      if (deployTaken?.()) return
      // The tour builds nothing (store/tourBuilds.ts): nothing is signed or sent while it runs.
      if (tourBuildsNothing()) { if (get().pending) get().cancelDeploy(); return }
      // The room under the placement, joined now, whatever the subscriptions saw last.
      // During SELECT the cursor is at the endpoint, not the portal: CONFIRM below puts it back first.
      if (!selectingNow()) get().syncRoomSnap()
      // SELECT under way (store/portalDraft.ts): this press is CONFIRM, whichever
      // control made it (HIDE, Space, the pad's PLACE). The endpoint is set, the
      // cursor, plane and height go back to where the portal was aimed, and the
      // portal is hidden where HIDE held it. Nothing is signed before this.
      if (usePortalDraft.getState().selecting && get().pending && get().deployStatus !== 'working') {
        const held = usePortalDraft.getState().selecting!
        const cs = cyber()
        // A portal never leads to itself: CONFIRM waits for the cursor to move off it.
        if (leadsToItself(cs, held)) return
        const end = selectEndpoint(cs)
        if (!putBackSelect(held)) { set({ deployStatus: 'error', deployError: PORTAL_PLANE_BACK }); return }
        confirmSelect(end.point, end.plane)
        usePortalDraft.setState({ spot: { at: { ...held.at }, plane: held.plane } })
        // Back where the portal was held: the room there, as HIDE saw it.
        get().syncRoomSnap()
      }
      const { pending, deployHeight, deployUnit, deployUp, deploySpin, deployTurn, deployConstrain, deployBag, deployBagFrom, deployLink } = get()
      // What PLACE AGAIN starts from: the height chosen, which a room's stands in for while it holds the placement.
      const chosen = chosenHeight(get())
      if (!pending) return
      // One hide at a time. Space (or a second tap) while the key is being
      // computed and the bag sealed used to start a second deploy of the same
      // thing: two signatures, and the item in the bag twice (found in
      // review, 2026-10-07).
      if (get().deployStatus === 'working') return
      // Each press starts clean: the last refusal goes, so the same refusal again is said again (store/deployToast.ts, review of #1010).
      if (get().deployError !== null) set({ deployStatus: 'idle', deployError: null })
      const cs = cyber()
      // A portal on SELECT (store/portalDraft.ts): HIDE holds it where it is
      // aimed and the cursor goes on to pick its endpoint; CONFIRM comes back here.
      // Never for a LIVE LINK: the author's object goes by reference, and no tag of yours goes with it.
      // Measured as the deploy sends it: a feed copy carries only what you signed (sentModel).
      const sending = pending.type === 'shard' ? sentModel(get().pendingShard(), pending, deployLink, cs.identity.pubkey || null) : null
      const portalGoes = pending.type === 'shard' && !pending.intoChest && !(pending.object && deployLink)
      // PASTE holding text that is not a coordinate: nothing goes until it is fixed (the status line says NOT A COORDINATE).
      // Only where the portal's tag is written: a LIVE LINK or a shard into a chest has no PORTAL card, and goes.
      if (portalGoes && pasteRefused(portalDraftKey(pending)) && placesPortal(sending)) return
      if (portalGoes && pending.type === 'shard' && selectWaits(portalDraftKey(pending), sending)) {
        // One too big to go inline anywhere is refused now, not after its endpoint is picked (PORTAL_TOO_BIG, below).
        const editRow = pending.edit ? get().mine.find((d) => d.eventId === pending.edit?.eventId) : undefined
        const model = sending
        if (model && goesByReference(posedForDeploy(model, false, { deployUp, deploySpin, deployTurn, deployUnit, deployConstrain }, buildCursorOf(cs).plane, deployHeight), editRow)) {
          set({ deployStatus: 'error', deployError: PORTAL_TOO_BIG })
          return
        }
        // A copy lined up again on the very spot of the last one waits for a move
        // (PLACED HERE, below), before SELECT, not silently after its endpoint is picked.
        if (atLastSpot(get(), cs)) return
        const built = buildCursorOf(cs)
        // The build cursor as it stands (lib/buildCursor.ts buildAt): over MAIN that is the aim, never the walker, which
        // SELECT's putting back would otherwise snap home from wherever you walked (review of #1135).
        // A "corner" portal is held where it fills the cursor's cube, where its ghost shows it and CONFIRM hides it (DECK-0003 §1.21).
        beginSelect({ at: shardDeployPoint(built.position, buildStepOf(cs), deployHeight, pendingCorner(get())), plane: built.plane, cursor: { ...buildAt(cs) }, buildStep: cs.buildStep, height: deployHeight, heightAuto: get().deployHeightAuto })
        return
      }
      // The center of the build cursor's cell at the zoom you are building in
      // (or of the region, for a bag smaller than a cell), where the ghost
      // showed it: lib/space.ts deployPoint (arkinox, 2026-10-01). At 2^0 that
      // is the cursor's own coordinate, as it always was. A deploy happens in
      // BUILD mode (useBuilder), so the cursor is the build cursor and the
      // plane is the one the build view shows (lib/buildCursor.ts).
      // The cell is the build STEP's when one finer than the zoom is set
      // (lib/buildCursor.ts buildStepOf, arkinox 2026-10-08).
      // A chest placed first (R18) lands where PLACE CHEST fixed it, whatever
      // the cursor did while its modal was filled.
      // A portal CONFIRMed lands where HIDE held it, whatever a zoom did to the
      // cursor while its endpoint was picked (portalDraft `spot`).
      const built = buildCursorOf(cs)
      const portalHeld = usePortalDraft.getState()
      const spotted = pending.type === 'chest' ? pending.spot : pending.type === 'shard' && portalHeld.spot && portalHeld.key === portalDraftKey(pending) ? portalHeld.spot : undefined
      const plane: Plane = spotted?.plane ?? built.plane
      // A "corner" shard is hidden where it fills the cursor's cube (lib/space.ts cornerDeployPoint; DECK-0003 §1.21), where its ghost showed it.
      const at: Position = spotted?.at ?? shardDeployPoint(built.position, buildStepOf(cs), deployHeight, pendingCorner(get()))
      // A copy lined up again lands nowhere new until something changes: the
      // place, or how it goes out. Exactly on top of the last one it would be
      // a second, identical item, which is a second press or a held Space.
      const spot = spotOf(at, plane, { deployHeight, deployUnit, deployUp, deploySpin, deployTurn, deployLink })
      const last = get().placedLast
      if (last && last.pending === pending && last.spot === spot) return
      const createdAt = Math.floor(Date.now() / 1000)
      if (deployBag.hint && !hintFits(deployBag.hint, deployHeight)) {
        set({ deployStatus: 'error', deployError: `A sector hint cannot contain a height ${deployHeight} region: a sector is 2^30 on a side. Turn the hint off or hide lower.` })
        return
      }

      // A shard aimed into a chest is signed, not hidden: no key is computed
      // for it, so no route and no HOSAKA ask (its height is only the cell
      // its point is centered in, as for any shard).
      const intoChest = pending.type === 'shard' ? pending.intoChest : undefined
      // EDIT: the deployment being moved. It must still be here to move.
      const editId = editingId(pending)
      let was = editId ? get().mine.find((d) => d.eventId === editId) : undefined
      if (editId && (!was?.shard || !editable(was, cs.identity.pubkey))) {
        set({ deployStatus: 'error', deployError: EDIT_GONE })
        return
      }
      // MOVE of a chest of yours: the same sealed chest, at the new place.
      const movedChest = pending.type === 'chest' && pending.move ? get().mine.find((d) => d.eventId === pending.move?.eventId && d.type === 'chest') : undefined
      if (pending.type === 'chest' && pending.move && (!movedChest?.chest || movedChest.inner.pubkey !== cs.identity.pubkey)) {
        set({ deployStatus: 'error', deployError: 'That chest is no longer among what this device hid, so there is nothing to move.' })
        return
      }
      // MOVE of a key item, a message or hidden audio of yours: the same item at the new place.
      const itemMoveId = itemMovingId(pending)
      const movedItem = itemMoveId ? get().mine.find((d) => d.eventId === itemMoveId) : undefined
      if (itemMoveId && (!movedItem || movedItem.type !== pending.type || !movable(movedItem, cs.identity.pubkey))) {
        set({ deployStatus: 'error', deployError: movedItem && !inItsBag(movedItem) ? MOVE_STALE : MOVE_GONE })
        return
      }
      // Newer than the version it replaces even within the same second, so
      // whichever reader holds both knows which one stands (worldOf).
      const movedAt = movedItem ? Math.max(createdAt, movedItem.inner.created_at + 1) : createdAt
      // A door moves only inside its own room (R7), and keeps its height.
      const movedDoorHeight = movedChest?.chest?.door
      if (movedChest && movedDoorHeight !== undefined && (deployHeight !== movedChest.height || !inRoom(positionOf(movedChest), movedDoorHeight, at) || plane !== movedChest.plane)) {
        set({ deployStatus: 'error', deployError: 'A door moves only inside its own room, at its own height.' })
        return
      }
      const relocks = !!movedChest && melodyLeftBehind(movedChest, at, deployHeight)
      if (movedChest && relocks && !relockable(movedChest)) {
        set({ deployStatus: 'error', deployError: MELODY_STAYS })
        return
      }
      // A door locks a region: a height of at least 1 (§3.7.1).
      const doorHeight = placedDoorHeight(get())
      if (pending.type === 'chest' && pending.door && !pending.move && doorHeight < 1) {
        set({ deployStatus: 'error', deployError: 'A door locks a region: hide it at height 1 or more.' })
        return
      }
      // Which door's room this lands in, at exactly that door's height (R1). X left it out (R2).
      const into = sealingDoor(get(), cs.identity.pubkey, at, plane, deployHeight)
      if (into && !into.secret) {
        set({ deployStatus: 'error', deployError: `${into.name} is here, and this device does not know its secret. OPEN it first, or tap SEALED IN ROOM on the ROOM card to leave it outside.` })
        return
      }
      // The room's key as this device already holds it: no key work, nothing bought (review of #633).
      const heldRoom = into?.secret && !intoChest ? heldRoomBag(into.eventId, into.secret) : null
      // An earlier move of it that could not be put back is put back first.
      if (was?.putBack) {
        // Working from here, so a second tap waits as for any hide.
        set({ deployStatus: 'working', deployError: null, deployNote: 'Putting the old version back' })
        const back = await putBackNow(was.eventId, cs.identity.pubkey)
        if (!back) {
          set({ deployStatus: 'error', deployNote: null, deployError: PUT_BACK_PENDING })
          return
        }
        set({ deployStatus: 'idle', deployNote: null })
        was = back
      }

      // A move of something the relays hold is checked against them first: a
      // device that missed a move made elsewhere would otherwise hide a second
      // live copy of it (a cashu token at two places). Refused, in words, when
      // its bag no longer holds it, or when no relay answers (review of #595).
      const checked = movedItem ?? (was && !was.ref ? was : undefined)
      if (checked?.goneFrom !== undefined) {
        set({ deployStatus: 'error', deployNote: null, deployError: MOVE_STALE })
        return
      }
      if (checked?.published) {
        set({ deployStatus: 'working', deployError: null, deployNote: 'Checking it is still where it was' })
        const still = await stillInItsBag(checked)
        if (still !== 'this') {
          set({ deployStatus: 'error', deployNote: null, deployError: still === 'gone' ? MOVE_STALE : MOVE_UNANSWERED })
          return
        }
        set({ deployStatus: 'idle', deployNote: null })
      }

      // Where the key comes from. Above this machine's ceiling it is HOSAKA's,
      // priced from its region key ladder (lib/deployPlan.ts regionKeyLadder),
      // and the Cloud compute panel's mode says whether to ask first.
      const inputs = { localMax: localKeyCeiling(), cloudMode: cs.cloudPrefs.mode, cloudCap: cs.cloud.limits?.max_hop_height ?? null }
      const route = deployRoute(deployHeight, inputs)
      if (route === 'cloud' && !intoChest && !heldRoom) {
        if (cs.cloudPrefs.mode === 'off' || deployHeight > deployCeiling(inputs)) {
          set({ deployStatus: 'error', deployError: `Height ${deployHeight} is past what this machine computes, and cloud compute is off.` })
          return
        }
        // HOSAKA's price list, asked for again when it is old: this hide is priced from the list there is, the next from it.
        void cs.refreshCloudPrices?.()
        const quote = regionKeyQuote(deployHeight, cs.cloud.provider)
        if (confirmed === false && needsAsk(cs.cloudPrefs.mode, quote?.sats ?? null, cs.cloudPrefs.autoMaxSats)) {
          set({ deployAsk: { sats: quote?.sats ?? null, seconds: quote?.seconds ?? null }, deployError: null })
          return
        }
      }

      let shard: ShardModel | undefined
      let text: string | undefined
      let key: KeyItem | undefined
      let chest: ChestItem | undefined
      let audio: AudioItem | undefined
      let blueprint: BlueprintItem | undefined
      // Keys forged inside a chest, held by the hider once the chest is hidden.
      // What a chest holds, as sealed, kept on this device (MyDeployment `sealed`).
      let sealedInside: BagEntry[] | undefined
      // A door's secret, kept on this device from the moment it is sealed (4.11).
      let doorSecretHex: string | null = null
      // A chest's sealed looks (DECK-0004 §3.6): signed for this hide, the ones a
      // relay took already (taken back if the hide does not land), and the ones a
      // moved chest's old look sealed that the new one no longer names.
      let lookObjects: NostrEvent[] = []
      const lookSent: NostrEvent[] = []
      let lookDropped: string[] = []
      // A split build's sealed pieces (lib/pieces.ts): planned for this hide, the
      // ones a relay took already (taken back if the hide does not land), kept on
      // the row while LOCAL for BROADCAST to send, and the addresses the row names.
      let pieces: PlannedPiece[] = []
      const pieceSent: NostrEvent[] = []
      let pieceObjects: NostrEvent[] = []
      let pieceAddrs: string[] = []
      let innerTemplate: EventTemplate | undefined
      // A portal's placement carries its tag on the inline item (DECK-0003 §3.6):
      // what the PORTAL row chose (null for NONE), or undefined when it is not this deploy's.
      let portalChoice: PortalTo | null | undefined
      const placePortal = (t: EventTemplate): EventTemplate => (portalChoice === undefined ? t : { ...t, tags: withPortalTag(t.tags as string[][], portalChoice) })
      // From the Shard Feed: the author's object, by reference (LIVE LINK) or
      // as a copy that credits it (DECK-0003 §3.2; ruling B1).
      const object = pending.type === 'shard' ? pending.object : undefined
      const link = !!object && deployLink
      if (pending.type === 'shard') {
        // A copy of a feed object is yours once hidden: what it carries comes
        // with it only when you signed it, and then only your keys
        // (lib/carried.ts signedTableOnly), never its publisher's.
        const model = was ? was.shard : object ? (link ? object.shard : signedTableOnly(object.shard, cs.identity.pubkey || null)) : useWorkshop.getState().shards.find((s) => s.id === pending.shardId)
        // An object of parts alone is an object (DECK-0003 §1.9 rule 13).
        if (!model || (model.vertices.length === 0 && (model.parts?.length ?? 0) === 0)) return
        // The deploy carries its own size. A unit the deploy bar changed makes
        // a copy rather than writing back to the bench, so the same shard can
        // be placed twice at two sizes and the workshop's model is untouched
        // either time; the payload `toPayload` builds takes the unit from here.
        // The pose goes out with the size, and only where there is ground to
        // stand on: dataspace, at SNAP_MIN_HEIGHT and above (lib/pose.ts).
        shard = posedForDeploy(model, link, { deployUp, deploySpin, deployTurn, deployUnit, deployConstrain }, plane, deployHeight)
        // The same round trip every reader makes, before the seal: an item the
        // format refuses would deploy, show for its author from this device,
        // and open as nothing for everyone else (a 516-vertex floor, 2026-09-24).
        const refusal = shardRefusal(shard)
        if (refusal) {
          set({ deployStatus: 'error', deployError: refusal })
          return
        }
        // A copy names what it copies: a feed object its author's address, a
        // remixed model the original it was remixed from (sno-core creditTags).
        // A move keeps every tag the old version carried, its credit among
        // them, and its identity (lib/hidden.ts editedTemplate).
        const credit: Credit | undefined = was ? undefined : object ? { address: object.address, relay: object.seen?.[0] } : creditOf(model)
        innerTemplate = shardInnerTemplate(shard, at, plane, createdAt, credit)
        if (was) innerTemplate = editedTemplate(innerTemplate, was.inner)
        // A split build (lib/pieces.ts): each piece it places from your workshop
        // goes as its own sealed hidden object, signed on its own, and the
        // parent names those objects. Measured now, before any key is worked
        // out: a piece too big to hide, or past what a remote signer's relay
        // carries, is refused in words, and nothing is signed. A move keeps its pieces (below).
        if (!was && !object && !intoChest && cs.identity.pubkey) {
          const me = cs.identity.pubkey
          const ledger = loadLedger()
          const plan = planPiecesNow(shard, me, (address) => workshopPiece(address, me, ledger), placementId)
          if (plan.pieces.length > 0) {
            const remote = cs.signerKind === 'nip46'
            shard = plan.parent
            innerTemplate = shardInnerTemplate(shard, at, plane, createdAt, credit)
            // Each piece is held to one event's size, and for a remote signer to
            // what its relay carries, as every request is (#865).
            const tooBig = plan.pieces.map((p) => pieceRefusal(p, remote)).find((r) => r !== null) ?? null
            if (tooBig) {
              set({ deployStatus: 'error', deployError: tooBig })
              return
            }
            pieces = plan.pieces
            pieceAddrs = plan.pieces.map((p) => p.address)
          }
        }
        // PUT IN CHEST: its pieces go inside it, in its table, sealed with the chest (lib/pieces.ts carriedInline).
        if (intoChest && !was && !object && cs.identity.pubkey) {
          const carried = chestModelOf(shard, cs.identity.pubkey)
          if (carried !== shard) {
            shard = carried
            innerTemplate = shardInnerTemplate(shard, at, plane, createdAt, credit)
            const tooBig = chestShardRefusal(shard, innerTemplate)
            if (tooBig) { set({ deployStatus: 'error', deployError: tooBig }); return }
          }
        }
        // Moved, it names the pieces it named (sealed again below when the key changes).
        if (was?.pieces) pieceAddrs = [...was.pieces]
        // A build holding a portal surface: where it leads is the item's own
        // `portal` tag (DECK-0003 §3.6), sealed in the bag; NONE writes none,
        // and an EDIT's old tag goes with it.
        // A LIVE LINK writes none: its object is the author's, by reference.
        // A move of a build that no longer holds a portal drops the tag it carried.
        if (!intoChest && !link && innerTemplate && placesPortal(model) && usePortalDraft.getState().key === portalDraftKey(pending)) portalChoice = draftDestination()
        else if (was && innerTemplate && readPortalTag(innerTemplate.tags) && holdsNoPortal(model)) portalChoice = null
        if (portalChoice !== undefined && innerTemplate) innerTemplate = placePortal(innerTemplate)
        // A portal goes inline, its destination sealed: one too big for that
        // is refused now, before any key is worked out or bought. One that
        // only this bag cannot hold inline is refused once the bag is read (below).
        if (!link && innerTemplate && readPortalTag(innerTemplate.tags) && goesByReference(shard, was)) {
          set({ deployStatus: 'error', deployError: PORTAL_TOO_BIG })
          return
        }
        // Hidden by reference, the shard is one sealed object of its own, held to
        // one event of BAG_SAFE_BYTES as signed, as every hidden object is: one
        // past it is refused here, in words, before any key is worked out or
        // anything signed (lib/shardFullness.ts, the SHARD sheet's bar measures
        // the same). A split build's parent is measured as it goes out; its
        // pieces were measured above. A MOVE of an object already hidden is left
        // as it was: its size is not new, and splitting is not what a move does.
        if (!link && !intoChest && !was && wantsReference(shard)) {
          const tooBig = hideWholeRefusal(new TextEncoder().encode(JSON.stringify(toPayload(withAuthoredConstrain(shard)))).length)
          if (tooBig) { set({ deployStatus: 'error', deployError: tooBig }); return }
        }
      } else if (pending.type === 'key') {
        if (!pending.key.name.trim()) return
        // Moved, it is the very item it was: its keypair, name and every tag.
        key = movedItem?.key ?? { ...pending.key, name: pending.key.name.trim(), about: pending.key.about.trim() }
        innerTemplate = movedItem ? movedTemplate(movedItem.inner, at, plane, movedAt) : pending.copy ? copyTemplateAt(pending.copy, at, plane, createdAt) : keyInnerTemplate(key, at, plane, createdAt)
      } else if (pending.type === 'chest') {
        // Signed and sealed inside the try below: the contents are signed by
        // the identity, which may be a remote signer, and the bar shows it.
        // A moved chest is sealed already.
        if (!movedChest && (!pending.name.trim() || (!pending.door && pending.contents.length === 0) || !pending.lock)) return
      } else if (pending.type === 'audio') {
        if (!pending.audio.url) return
        // The sphere is set at the ghost, whole gibsons, held at its cap (owner, 2026-12-03: fadeCap), wherever it lands.
        const fade = fadeAt(pending.audio.fade, deployHeight)
        // The silent sphere may reach past the region (owner, 2026-11-29), up to its cap (owner, 2026-12-03: fadeEndCap); one not past the inner sphere is left out, as a reader would read it.
        const fadeEnd = deployFadeEnd(pending.audio.fadeEnd, fade, at, deployHeight, buildStepOf(cs))
        const { fade: _old, fadeEnd: _oldEnd, ...rest } = pending.audio
        void _old
        void _oldEnd
        audio = { ...rest, ...(fade !== undefined ? { fade } : {}), ...(fadeEnd !== undefined ? { fadeEnd } : {}), title: pending.audio.title.trim() || 'audio', about: pending.audio.about.trim() }
        // A copy's template waits for its fresh key, inside the try below.
        // Moved, it is the same file under the same key; only its sphere is
        // set again, for the room it has at the new place.
        if (movedItem) innerTemplate = movedTemplate(movedItem.inner, at, plane, movedAt, { names: ['fade', 'fade-end'], tags: sphereTags(audio) })
        else if (!pending.reseal) innerTemplate = audioInnerTemplate(audio, at, plane, createdAt)
      } else if (pending.type === 'seed') {
        // Its template is made, and its work mined, inside the try below, once its key is in hand.
        if (dnaTextRefusal(pending.seed.text) !== null || draftPrice(pending.seed) === null) return
      } else if (pending.type === 'blueprint') {
        // A copy of the creator's record, unchanged, in a card signed by you (DECK-0010 §7.5).
        const view = readRecord(pending.card.record)
        if (!view) { set({ deployStatus: 'error', deployError: 'This blueprint could not be read.' }); return }
        blueprint = { record: pending.card.record, title: view.title }
        innerTemplate = blueprintInnerTemplate(pending.card.record, at, plane, createdAt)
      } else {
        text = movedItem?.text ?? pending.text.trim()
        if (!text.trim()) return
        innerTemplate = movedItem ? movedTemplate(movedItem.inner, at, plane, movedAt) : pending.copy ? copyTemplateAt(pending.copy, at, plane, createdAt) : messageInnerTemplate(text, at, plane, createdAt)
      }

      // PUT IN CHEST: the shard's inner event, built above exactly as a hide
      // would build it (its `C` the deploy point, its size, turns and pose in
      // the payload), signed and written into the chest draft at its index,
      // and the chest handed back to its composer (`chestBack`). Nothing is
      // hidden and nothing is published: the chest's own hide seals it.
      if (intoChest && shard && innerTemplate) {
        set({ deployStatus: 'working', deployError: null, deployAsk: null, deployNote: 'Signing for the chest' })
        try {
          const signed = await cs.signEvent(innerTemplate)
          const aimed: AimedShard = { signed, unit: shard.unit }
          const contents = intoChest.draft.contents.map((c, i) => (i === intoChest.contentIndex && c.kind === 'shard' ? { ...c, aimed } : c))
          const draft: ChestDraft = { ...intoChest.draft, contents }
          if (get().pending === pending) set({ pending: null, deployStatus: 'done', deployNote: null, chestBack: draft })
          else set({ chestBack: draft })
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err)
          if (get().pending === pending) set({ deployStatus: 'error', deployNote: null, deployError: reason })
        }
        return
      }

      set({ deployStatus: 'working', deployError: null, deployAsk: null })
      // Whose hide this is, fixed now. Every signature and publish below is
      // this identity's, or nothing: after any wait (the bag lock, a key
      // computed, a signer), one signed in since stops it here in words, so
      // its signer never sees a request of this one's (review of #599).
      const owner = cs.identity.pubkey
      const still = (): void => { if (cyber().identity.pubkey !== owner) throw new Error(SWITCHED) }
      const signAsOwner = (t: EventTemplate, patienceMs?: number): Promise<NostrEvent> => { still(); return cs.signEvent(t, patienceMs) }
      try {
        // A HIDE AGAIN or BROADCAST rewriting a bag: this waits for it before
        // reading any bag, so neither write drops what the other added. While
        // this one works, neither starts (holdBags). CANCEL works while it waits.
        if (bagWork) {
          set({ deployNote: BAG_WAIT_NOTE })
          deployWaiting = pending
          try {
            while (bagWork) await bagWork.catch(() => undefined)
          } finally {
            if (deployWaiting === pending) deployWaiting = null
          }
          // Cancelled while it waited: nothing was signed, and the bar is someone else's now.
          if (get().pending !== pending) return
          set({ deployNote: null })
        }
        still()
        /**
         * The chest or door itself, sealed. `location` gives the key of the region it is hidden in, which only a
         * melody's lock is made with: such a chest waits until that key is worked out, below.
         */
        const byMelody = pending.type === 'chest' && (relocks || (!movedChest && !!pending.lock?.melody))
        const sealTheChest = async (location: () => Promise<Uint8Array>): Promise<void> => {
          if (pending.type !== 'chest') return
          set({ deployNote: pending.door ? 'Sealing the door' : 'Signing and sealing the chest' })
          // What it wears, posed by the bar (DECK-0004 §3.6), before anything is sealed.
          const look = lookTagsFor(pending.look ?? DEFAULT_CHEST_LOOK, { unit: deployUnit, turn: deployTurn, constrain: deployConstrain })
          // Whatever a moved one wears now, a kind of look only a newer client reads stays (isUnreadLook).
          const unread = look.some(isUnreadLook) ? [] : (movedChest?.chest?.look ?? []).filter(isUnreadLook).map((t) => [...t])
          if (movedChest?.chest && relocks) {
            // Out of its region or height: the same melody, a new lock made there, what it holds sealed to that.
            const again = await relockMelody(movedChest, await location(), owner)
            chest = { ...again.chest, look: [...look, ...unread] }
            sealedInside = again.sealed
          } else if (movedChest?.chest) {
            // Moved: its seal and what it holds are untouched; only its place and look change.
            chest = { ...movedChest.chest, look: [...look, ...unread] }
            sealedInside = movedChest.sealed
          } else if (pending.door) {
            // One secret per room (§3.7.5): a door of yours already in this
            // room hands this one its secret, and this one joins the room
            // (R5). One this device has no secret for cannot be joined here:
            // two secrets would be two rooms at one height, which the spec
            // forbids, so it is opened first.
            const room = roomOf(at, plane, doorHeight)
            const standing = ownDoors(get().mine, cs.identity.pubkey).filter((d) => roomOf(d.at, d.plane, d.height) === room)
            // Every door of the room: one this device has no secret for may have rotated since, and a sibling's secret would be the old room's.
            if (standing.some((d) => !d.secret) || (await unseenDoorHere(at, plane, doorHeight))) throw new Error('A door of yours already stands in this room. Open it first, and this one joins it.')
            doorSecretHex = standing[0]?.secret ?? newDoorSecret()
            const { lock, melody } = await readyLock(pending.lock!, location, owner)
            const sealed = sealEntries(roomEntries(doorSecretHex) as BagEntry[], lock.pubkey, rhythmFor(owner, lock.pubkey))
            chest = { name: pending.name.trim(), lockPubkey: lock.pubkey, senderPubkey: sealed.senderPubkey, requires: pending.requires.trim(), payload: sealed.payload, look, door: doorHeight, ...(melody ? { melody } : {}) }
          } else {
            const { lock, melody } = await readyLock(pending.lock!, location, owner)
            const sealed = await sealChest({ ...pending, lock }, at, plane, createdAt, owner)
            chest = { ...sealed.chest, look, ...(melody ? { melody } : {}) }
            sealedInside = sealed.entries
          }
          innerTemplate = chestInnerTemplate(chest, at, plane, createdAt, movedChest?.inner)
        }
        if (!byMelody) await sealTheChest(() => Promise.reject(new Error('No key was worked out for this place.')))
        if (pending.type === 'audio' && pending.reseal && audio) {
          // PLACE AGAIN's copy: its own key, its own ciphertext (repeatable).
          set({ deployNote: 'Encrypting a fresh copy of the file' })
          audio = { ...audio, ...(await resealCopy(audio, (t) => signAsOwner(t, AUDIO_SIGN_PATIENCE_MS), pending.server)) }
          innerTemplate = audioInnerTemplate(audio, at, plane, createdAt)
        }
        let rk: { key: Uint8Array; lookupId: string }
        if (heldRoom) {
          rk = heldRoom
        } else if (route === 'cloud') {
          set({ deployNote: `HOSAKA has the 2^${deployHeight} key` })
          // HOSAKA's requests are signed too.
          still()
          // Hiding has no lookup id to compare against yet: the purchase checks
          // what it can (lib/regionKeyCheck.ts) and refuses a wrong key.
          // At the price said yes to: the ask's, else the ladder's the budget let through.
          const approvedSats = typeof confirmed === 'number' ? confirmed : regionKeyQuote(deployHeight, cs.cloud.provider)?.sats ?? null
          const held = await useSecrets.getState().buy(at, plane, deployHeight, undefined, approvedSats)
          if (!held) throw new Error(useSecrets.getState().buyError ?? 'HOSAKA could not compute the key.')
          // Never seal with a key whose lookup id is not its own (spec §7.2), whatever held it.
          if (!keyFitsLookup(held.keyHex, held.lookupId)) throw new Error(wrongKeyMessage('its lookup id is not the sha256 of its key'))
          rk = { key: hexToBytes(held.keyHex), lookupId: held.lookupId }
        } else {
          set({ deployNote: `Computing the 2^${deployHeight} key on this machine` })
          rk = await regionKeyOffThread(at, deployHeight, MAX_COMPUTE_HEIGHT)
        }
        const placeKey = rk.key
        // Into a door's room: the room key and lookup id in place of the
        // region's (DECK-0004 §3.7.2), everything else as for any bag, large
        // shards by reference sealed with the room key included.
        if (into?.secret && !heldRoom) {
          const key = roomKey(rk.key, hexToBytes(into.secret))
          rk = { key, lookupId: roomLookupIn(key, plane) }
        }
        // A melody lock stays on this device until those go live, so it is never put among things on the relays, nor
        // they beside it: said before anything is signed.
        const melodyStays = melodyStaysLocal(pending, rowsOf(owner))
        const apart = melodyApart(rowsOf(owner), rk.lookupId, { held: melodyStays, out: !melodyStays && (cs.live || !!(was?.published || movedChest?.published || movedItem?.published)) }, new Set([was, movedChest, movedItem].flatMap((d) => (d ? [d.eventId] : []))))
        if (apart) {
          set({ deployStatus: 'error', deployNote: null, deployError: apart })
          return
        }
        if (byMelody) {
          // A room's key held here already is not its region's.
          await sealTheChest(async () => (heldRoom ? (await regionKeyOffThread(at, deployHeight, MAX_COMPUTE_HEIGHT)).key : placeKey))
          still()
        }
        // A seed: its DNA on the relays first when it is not there yet (free;
        // LOCAL keeps it here), then the seed at the clock block, its work
        // mined in workers at its DNA's price (DECK-0008 §7, §8.2). After the
        // key, so a key that cannot be had wastes no work. CANCEL still stops
        // it while it mines: nothing is signed until the work is done, and a
        // deploy lined up in its place stops it too (plantSeed `current`).
        let seedPrice: number | null = null
        if (pending.type === 'seed') {
          seedPrice = draftPrice(pending.seed)
          const current = (): boolean => get().pending === pending
          // TURN, SNAP TO EARTH and FINE ROTATION, as the seed's tags write them (§5.7): turns in Cyberspace's axes, as the bar
          // turns a shard, so as they are; standing on Earth only in dataspace.
          const stand = { turn: [...deployTurn] as Turns, up: deployUp && seedSnapOffered(plane), spin: wrapSpin(deploySpin) }
          const planted = await plantedTemplate(pending, { at, plane, createdAt, owner, live: cs.live, sign: signAsOwner, current, stand, note: (n) => { if (current()) set({ deployNote: n }) }, mining: (on) => { if (current()) set({ deployMining: on }) } })
          if (!current()) return
          innerTemplate = planted
          still()
        }
        set({ deployNote: 'Sealing and publishing' })
        // A move of something already on the relays goes to the relays, LOCAL
        // or not, as a DELETE does: leaving the old version up while the new
        // one stays here would show it in two places, or in the old one only.
        // A blueprint card, or a chest holding one, stays on this device until
        // blueprints go live (BLUEPRINT_RELAY_READY), LIVE or not (cardsStayLocal).
        // A chest moved with a card inside counts too: its sealed contents travel with it to the new place.
        const movingCards = !!movedChest && (cardsAmong(movedChest.sealed) > 0 || (!!movedChest.chest && cardPayloads.has(movedChest.chest.payload)))
        const live = !melodyStays && !cardsStayLocal(pending) && !(movingCards && !BLUEPRINT_RELAY_READY) && !cardsKeepLocal(rowsOf(owner), rk.lookupId) && (cs.live || (was?.published ?? false) || (movedChest?.published ?? false) || (movedItem?.published ?? false))
        // A card, or a chest holding one, written into a bag of yours that is already on the relays without going to
        // the relays itself (LOCAL, or before blueprints went live) would leave that bag's relay copy behind for good:
        // every row in it would read as never sent, and a later DELETE would send nothing (review of #943,
        // 2026-11-27). Refused there, in words, before anything is signed.
        const placesCard = carriesCard(pending) || movingCards
        if (placesCard && !live && bagOnRelays(rowsOf(owner), rk.lookupId, movedChest?.eventId)) {
          set({ deployStatus: 'error', deployNote: null, deployError: BLUEPRINT_RELAY_READY ? CARDS_LOCAL_BAG : CARDS_LIVE_BAG })
          return
        }
        // A chest's look over what a tag carries goes as a sealed look (DECK-0004
        // §3.6): its own hidden object, sealed with this bag's key, sent first
        // so no bag names what no relay has, and named by a wrapper in the tag.
        // A moved chest's sealed look under another bag's key is sealed again
        // under this one. The chest is signed with the tags as they go out.
        if (pending.type === 'chest' && chest?.look) {
          set({ deployNote: 'Sealing its model' })
          const sealedLook = await sealLookTags(chest.look, {
            key: rk.key, owner, createdAt, newD: placementId, sign: (t) => signAsOwner(t),
            // A look this client will not read goes exactly as it is.
            sealLarge: pending.look?.from !== 'kept',
            // A chest past 65,535 bytes seals every look it draws itself, so the chest fits its event (DECK-0004 §3.2, Size).
            sealAll: sealsLooksFor(chest.payload),
            send: async (object) => {
              if (!live) return ''
              still()
              const took = await republish(object)
              if (!took) throw new Error(movedChest ? CHEST_LOOK_NOT_SENT_MOVE : 'No relay took the chest\'s model. Nothing was hidden.')
              lookSent.push(object)
              return took
            },
            // One no relay answers for goes as it is drawn here, if this app can write it back whole: the move need not wait for them.
            ...(movedChest ? { fromKeyHex: movedChest.keyHex, open: async (address: string, keyHex: string) => (await openSealedLookPayload(address, keyHex, fetchLookObject)) ?? drawnLookPayload(address, keyHex) } : {}),
          })
          const named = sealedLookAddresses(sealedLook.tags, owner)
          // Kept on the row only while LOCAL, for BROADCAST to send: LIVE, the relays have them.
          // A moved chest's own still named (one kept within its bag, never sent) come along too.
          const carried = (movedChest?.lookObjects ?? []).filter((o) => named.includes(`${o.kind}:${o.pubkey}:${dOf(o)}`))
          // LIVE now, a LOCAL chest's own go out first, or its bag would name what no relay has.
          if (live) {
            for (const o of carried) {
              still()
              if (!(await republish(o))) throw new Error(movedChest ? CHEST_LOOK_NOT_SENT_MOVE : 'No relay took the chest\'s model. Nothing was hidden.')
              looksSent.add(o.id)
            }
          }
          lookObjects = live ? [] : [...sealedLook.objects, ...carried]
          // What a moved chest's old look sealed and the new one no longer names: retracted once it stands.
          if (movedChest) lookDropped = sealedLookAddresses(movedChest.chest?.look, owner).filter((a) => !named.includes(a))
          chest = { ...chest, look: sealedLook.tags }
          innerTemplate = chestInnerTemplate(chest, at, plane, createdAt, movedChest?.inner)
          set({ deployNote: 'Sealing and publishing' })
        }
        // A key's look (DECK-0004 §2.5) goes as a chest's does: one over what a
        // tag carries is sealed as its own hidden object with this bag's key,
        // sent first, and named by a wrapper in its tag. One sealed under
        // another bag's key (a MOVE, or PLACE from ITEMS of a key found
        // elsewhere) is opened with that key and sealed again under this one,
        // signed by you, the key's signer. Never published in the clear.
        if (pending.type === 'key' && innerTemplate && keyLookTag(innerTemplate.tags)) {
          const fromKeyHex = movedItem?.keyHex ?? pending.copyKeyHex
          // A sealed look of yours held on this device and never sent, by address: on the ITEMS copy being placed
          // (TAKEN while LOCAL), the moved row, or any row of yours (review of #1325).
          const heldLook = (address: string): NostrEvent | null =>
            [...(pending.copyLooks ?? []), ...(movedItem?.lookObjects ?? [])].find((o) => o.pubkey === owner && lookAddressOf(o) === address) ?? ownLookObject(address, owner)
          const sealed = await sealKeyLook(innerTemplate, {
            key: rk.key, owner, createdAt, newD: placementId, sign: (t) => signAsOwner(t),
            send: async (object) => {
              if (!live) return ''
              still()
              const took = await republish(object)
              if (!took) throw new Error(movedItem ? KEY_LOOK_NOT_SENT_MOVE : KEY_LOOK_NOT_SENT)
              lookSent.push(object)
              return took
            },
            ...(fromKeyHex ? { fromKeyHex, open: (address: string, keyHex: string) => openSealedLookPayload(address, keyHex, async (ref) => heldLook(ref[1]) ?? fetchLookObject(ref)) } : {}),
            // PLACE from ITEMS of a key whose bag this device no longer knows the key of: its sealed look is refused, not carried.
            unknownSource: !!pending.copy && !fromKeyHex,
          })
          // A sealed look still named and kept on one of your rows (hidden while LOCAL, never sent: a MOVE, or a PLACE
          // from ITEMS, into the same bag seals nothing new) comes along, from whichever row holds it, as a moved
          // chest's does; or the only copy is lost and the bag names what no relay will ever have (review of #1325).
          const named = sealedLookAddresses([keyLookTag(sealed.template.tags) ?? []], owner)
          const carried: NostrEvent[] = []
          for (const a of named) {
            if (sealed.objects.some((s) => lookAddressOf(s) === a)) continue
            const o = heldLook(a)
            if (o) { carried.push(o); continue }
            // A published row's look went out with it: the relays have it.
            if (movedItem?.published) continue
            // Held nowhere here: the relays must have it, or the bag would name a look nobody holds. Never sent so.
            // Asked afresh after a miss the relays were unsure of, and a refusal forgets its answer, so "Try again"
            // asks again rather than reading back the miss for a minute (review of #1325).
            const ref: Reference = ['a', a, '']
            const ev = (await resolveReferenceSure(ref, UNSURE_MISS_MS).catch(() => ({ event: null }))).event
            if (!ev || lookAddressOf(ev) !== a) { forgetReference(ref); throw new Error(KEY_LOOK_NOT_FETCHED) }
          }
          // LIVE now, a LOCAL key's own goes out first, or its bag would name what no relay has.
          if (live) {
            for (const o of carried) {
              still()
              if (!(await republish(o))) throw new Error(movedItem ? KEY_LOOK_NOT_SENT_MOVE : KEY_LOOK_NOT_SENT)
              looksSent.add(o.id)
            }
          }
          if (sealed.objects.length > 0 || sealed.template !== innerTemplate) {
            set({ deployNote: 'Sealing its model' })
            innerTemplate = sealed.template
            // The row's key is the item as it goes out: its tag now names the sealed look.
            key = keyItemOf({ kind: KEY_KIND, content: innerTemplate.content, tags: innerTemplate.tags }) ?? key
            set({ deployNote: 'Sealing and publishing' })
          }
          // Kept on the row only while LOCAL, for BROADCAST to send: LIVE, the relays have them.
          if (!live) lookObjects = [...sealed.objects, ...carried]
        }
        // A split build moved into a bag with another key: every sealed piece
        // is opened with the old key and sealed again under this one, at a
        // fresh address, and the parent names the new ones (lib/pieces.ts). The
        // old pieces are retracted with the old row, once no bag names them.
        if (was && shard && pending.type === 'shard' && !link && was.keyHex.toLowerCase() !== bytesToHex(rk.key)) {
          const from = was
          set({ deployNote: 'Opening its pieces' })
          const plan = await planPieces(shard, owner, async (address) => {
            const got = await openOnePiece(address, from.keyHex, fetchHiddenObject)
            // A piece no relay answers for stops the move, whatever the row knows: carried
            // as it is, it would never open under the new key (owner, 2026-11-22).
            // An address the row knows is no piece (a live link) never stops it; a row learned from the relays knows none.
            if (got === 'missing' && (!from.pieces || from.pieces.includes(address))) throw new Error(PIECE_NOT_FETCHED)
            return typeof got === 'string' ? undefined : got.payload
          }, placementId, false)
          if (plan.pieces.length > 0) {
            shard = plan.parent
            // The PORTAL row's choice again: the old version's tags came back with editedTemplate.
            innerTemplate = placePortal(editedTemplate(shardInnerTemplate(shard, at, plane, createdAt), was.inner))
            pieces = plan.pieces
            pieceAddrs = plan.pieces.map((p) => p.address)
          }
        }
        // Each piece is signed before anything goes out, so a signer that
        // refuses one leaves nothing published; each goes out once the bag is
        // known to hold the parent (below), before the parent and its bag.
        let piecesToSend: NostrEvent[] = []
        if (pieces.length > 0) {
          set({ deployNote: pieces.length === 1 ? 'Sealing its piece' : `Sealing its ${pieces.length} pieces` })
          const keyHex = bytesToHex(rk.key)
          const signed: NostrEvent[] = []
          for (const p of pieces) signed.push(await signAsOwner(await objectTemplateOf(p.payload, rk.key, p.d, createdAt)))
          // This device draws them at once, from what it sealed; a finder opens them with the bag's key.
          // Never for an identity signed in during the last signature: nothing of this one's is kept for it.
          still()
          for (const p of pieces) {
            notePieceKey(p.address, keyHex)
            primePiece(p.address, JSON.parse(p.payload) as unknown)
          }
          piecesToSend = live ? signed : []
          pieceObjects = live ? [] : signed
          set({ deployNote: 'Sealing and publishing' })
        } else if (was?.pieceObjects?.length) {
          // Moved inside its bag while its pieces were never sent (hidden while
          // LOCAL): they go with it, kept here while LOCAL, sent now when LIVE.
          piecesToSend = live ? was.pieceObjects : []
          pieceObjects = live ? [] : [...was.pieceObjects]
        }
        // The bag as it stands, read before anything is signed: whether this
        // goes inline or by reference depends on what it already holds.
        const existing = await gatherInners(rk.lookupId, rk.key, live, deployHeight, owner)
        // A move inside its own bag replaces the old entry in the same rewrite.
        const replaced = was ?? movedChest ?? movedItem
        // Its entry as the bag holds it: inline, by reference, or in a sealed entry (standsFor).
        const gone = replaced && replaced.lookupId === rk.lookupId ? replaced : null
        const standing = gone ? existing.entries.filter((e) => !standsFor(e, gone)) : existing.entries
        // The riddle: what you changed in the deploy bar
        // wins; what you left as it was takes the bag's current value, which
        // may be newer than what the bar showed (resolveBagSettings). The
        // controls were seeded from this region's bag only if `deployBagFrom`
        // names this region.
        const region = regionOf(at, plane, deployHeight)
        const seeded = deployBagFrom?.region === region ? deployBagFrom.settings : newBagSettings(deployHeight)
        // The hint and money switches go out as the bar shows them (asShown):
        // money and NFTs OFF where the bar showed no such row (moneyRowShown).
        const shown = moneyRowShown(pending, ownBagIn(get().mine, region)) ? deployBag : { ...deployBag, money: false }
        const settingsOf = (current: BagSettings | null): BagSettings => (into ? ROOM_BAG_SETTINGS : asShown(resolveBagSettings(deployBag, seeded, current, deployHeight), shown, deployHeight))
        let settings: BagSettings = settingsOf(existing.settings)
        // A large shard is hidden by reference (spec §7.6, DECK-0003 §3.2): it
        // becomes its own kind 33331 object sealed with the same key, and the
        // bag carries only a tag naming it. A move of one reseals it under its own `d`.
        const large = pending.type === 'shard' && !!shard && !link && goesByReference(shard, was)
        let objectD = large ? (was?.ref ? dOf(was.inner) : placementId()) : ''
        // A shard small enough to go inline goes by reference too when the bag
        // would not hold it inline (lib/bagFit.ts). Measured here, before
        // anything is signed, as signBag measures; a bag that cannot hold it
        // either way refuses it now, in signBag's words, and nothing was signed.
        let fitted = false
        if (!link && innerTemplate) {
          const planned: BagEntry = large ? ['a', `${OBJECT_KIND}:${owner}:${objectD}`, widestHint(), positionHex(at, plane)] : plannedItem(innerTemplate, owner, pending.type === 'message' || pending.type === 'audio')
          const fit = fitByReference(mergeEntries(standing, [planned]), large ? [] : [planned], rk.lookupId, deployHeight, settings, { at, plane }, existing.entries, owner)
          if (fit.refusal) throw new Error(fit.refusal)
          const c = fit.refs.get(entryKey(planned))
          if (c && pending.type === 'shard') {
            fitted = true
            objectD = c.d
            set({ deployNote: 'This bag is full: storing it by reference' })
          }
        }
        // By reference the item would be a kind 33331 whose tags anyone reads:
        // a portal's destination stays sealed, so it goes inline or not at all.
        // One too big for that was refused before the key (PORTAL_TOO_BIG).
        if ((large || fitted) && innerTemplate && readPortalTag(innerTemplate.tags)) throw new Error(large ? PORTAL_TOO_BIG : PORTAL_INLINE_ONLY)
        // The object goes out first, so a published bag never names something
        // the relay does not have.
        let inner: NostrEvent
        let ref: Reference | undefined
        // EDIT of a reference shard: the old object signed again, for a failed move to put back.
        let rollback: NostrEvent | undefined
        let objectSent = false
        // The shard as its own kind 33331 object, and the reference the bag
        // carries: a large one, a move of one, or one the bag cannot hold inline.
        const sealObject = async (shard: ShardModel): Promise<NostrEvent> => {
          // A move reseals the same object under its own `d`, which replaces
          // it on the relays and keeps its address, the thing its comments
          // and reactions name (arkinox, 2026-10-16).
          // A row from before a move made elsewhere would reseal the old
          // model over the moved one: refused (review of #369).
          if (was?.ref && live) {
            const still = await addressStillThis(referenced(was.inner))
            if (still !== 'this') throw new Error(still === 'newer' ? EDIT_STALE : EDIT_UNANSWERED)
          }
          // Newer than the version it replaces even within the same second
          // (a retry right after a rollback), or relays would keep that one.
          const objectAt = was ? Math.max(createdAt, was.inner.created_at + 1) : createdAt
          // An inline shard moved into a bag that cannot hold it inline is a new
          // object under a fresh `d`, published first like any new one.
          const sealed = await signAsOwner(await objectTemplate(shard, rk.key, objectD, objectAt))
          inner = sealed
          let hint = relaySet()[0] ?? ''
          if (was?.ref && live) {
            // A move publishes nothing until everything is signed: the
            // object goes out after the bag is signed (publishBag's
            // beforeSend), and the old version, signed again a second newer,
            // is what goes back if the new bag reaches no relay, so a failed
            // move never leaves the old place unreadable (review of #369).
            // Only while live: LOCAL publishes nothing, so there is nothing to put back.
            rollback = await signAsOwner({ kind: was.inner.kind, created_at: objectAt + 1, content: was.inner.content, tags: was.inner.tags })
          } else if (live) {
            // The reference names the relay that took it, as BROADCAST's does:
            // a finder is pointed only at a relay that has the object.
            still()
            const took = await republish(inner)
            if (!took) throw new Error('No relay took the shard. Try again when one is reachable.')
            hint = took
          }
          ref = referenceTo(inner, at, plane, hint)
          forgetReference(ref)
          return sealed
        }
        // The pieces go out now: the bag holds the parent (checked above), and
        // nothing names them yet. A hide that fails from here takes them back.
        for (const ev of piecesToSend) {
          still()
          if (!(await republish(ev))) throw new Error('No relay took a piece of this shard. Nothing was hidden.')
          if (!was?.pieceObjects?.some((o) => o.id === ev.id)) pieceSent.push(ev)
        }
        if (link && object) {
          // LIVE LINK: the bag names the author's own object, signed by them;
          // nothing new is signed for the item. A finder looks it up on their
          // own relays, so it must be on a relay the bag goes to: the author's
          // signed event is put on yours first, and the hint names one of
          // them. If none takes it, LIVE LINK is refused rather than hiding a
          // reference nobody can follow (review of #233). While LOCAL the bag
          // goes nowhere yet, and BROADCAST puts the object out with it.
          inner = object.event as NostrEvent
          if (isProtected(object)) throw new Error(LINK_PROTECTED)
          let hint = relaySet()[0] ?? ''
          if (live) {
            // The copy made when LIVE LINK was picked, or one made now; never
            // of what its author deleted (NIP-09). One that no relay took is
            // tried once more here before the deploy is refused.
            still()
            let copy = await copyForLink(object)
            if (!copy.hint && !copy.deleted) { linkCopies.delete(object.id); copy = await copyForLink(object) }
            if (copy.deleted) throw new Error(LINK_DELETED)
            if (!copy.hint) throw new Error(LINK_REFUSED)
            hint = copy.hint
          }
          ref = referenceTo(inner, at, plane, hint)
        } else if (pending.type === 'shard' && shard && (large || fitted)) {
          inner = await sealObject(shard)
        } else {
          if (!innerTemplate) throw new Error('Nothing to hide.')
          // A message is sealed as a rumor and never goes to the signer: a
          // signed one lifted out of the bag would show anywhere as your own
          // public note (arkinox, 2026-10-20). Hidden audio is too, or a copy
          // would show as your own file post with the key to play it
          // (DECK-0007 §3). The bag's signature vouches for both.
          // Typed as the signed event the rest of this path carries; a rumor
          // only ever goes into the bag as its entry, never out on its own.
          inner = pending.type === 'message' || pending.type === 'audio' ? rumorOf(innerTemplate, owner) as NostrEvent : await signAsOwner(innerTemplate)
          // A signer that changed the seed (its time, its tags) changed its id, and its work with it.
          if (pending.type === 'seed' && seedPrice !== null && !seedWorkHolds(inner, seedPrice)) throw new Error('Your signer changed the seed, so its work no longer holds. Nothing was hidden.')
        }
        // A door's secret reaches disk before the door goes anywhere. Its id needs the
        // signature, and a signature sends nothing. If this device cannot keep it, nothing goes out.
        if (doorSecretHex) await commitDoorSecret(cs.identity.pubkey, inner.id, doorSecretHex)
        if (movedChest && movedDoorHeight !== undefined) {
          const secret = doorSecret(cs.identity.pubkey, movedChest.eventId)
          if (secret) await commitDoorSecret(cs.identity.pubkey, inner.id, secret)
        }
        let event: NostrEvent
        let published: boolean
        let bagReason: string | undefined
        try {
          // The bag again, just before it is signed: a signer that took its time,
          // or another device, may have changed it since it was read. Measured
          // with the entry as signed, so a plan made from a template never
          // passes a bag signBag would refuse: an inline shard that no longer
          // fits goes by reference now, and one that cannot fit either way is
          // refused, in words, before the bag is signed.
          const latest = live ? await gatherInners(rk.lookupId, rk.key, live, deployHeight, owner) : existing
          const now = gone ? latest.entries.filter((e) => !standsFor(e, gone)) : latest.entries
          settings = settingsOf(latest.settings)
          if (!link) {
            const entry: BagEntry = ref ?? inner
            const fit = fitByReference(mergeEntries(now, [entry]), ref ? [] : [entry], rk.lookupId, deployHeight, settings, { at, plane }, latest.entries, owner)
            if (fit.refusal) throw new Error(fit.refusal)
            const late = ref ? undefined : fit.refs.get(inner.id)
            if (late && pending.type === 'shard' && shard) {
              fitted = true
              objectD = late.d
              set({ deployNote: 'This bag is full: storing it by reference' })
              inner = await sealObject(shard)
            }
          }
          const allInners = mergeEntries(now, [ref ?? inner])
          const sendObject = was && rollback && live
            ? async () => {
              still()
              const sent = await publishMany(relaySet(), inner)
              if (!sent.ok) throw new Error('No relay took the moved shard. It stays where it was.')
              objectSent = true
            }
            : undefined
          ;({ event, published, reason: bagReason } = await publishBag(allInners, rk.key, rk.lookupId, deployHeight, live, settings, { at, plane }, sendObject, latest.entries, cs.identity.pubkey))
          // A look a LOCAL row of this bag names that no relay took: nothing was sent, in its own words.
          if (live && !published && bagReason === LOCAL_LOOK_NOT_SENT) throw new Error(LOCAL_LOOK_NOT_SENT)
          // A move whose new bag no relay took has not happened: the old
          // copy stays, and is never taken down (review of #369).
          if (was && live && !published) throw new Error('No relay took the moved shard. It stays where it was.')
          if (movedChest && live && !published) throw new Error('No relay took the moved chest. It stays where it was.')
          if (movedItem && live && !published) throw new Error(`No relay took the moved ${movedNoun(movedItem.type)}. It stays where it was.`)
          // A first seal: nothing has been recorded yet, so nothing claims to be hidden.
          // Its look rides in the bag every time, so the bag is what a relay may refuse for size.
          if (pending.type === 'chest' && live && !published) throw new Error(`No relay took the bag (${JSON.stringify(event).length.toLocaleString('en-US')} bytes). Nothing was hidden.`)
          // A card no relay took is not left: kept here only, it would leave the bag's relay copy behind (placesCard above).
          if (placesCard && live && !published) throw new Error('No relay took the bag with the blueprint card, so the card was not left here. Try again.')
          // The bag that names its sealed looks stands: they are its now, and never taken back for a later step.
          lookSent.length = 0
          // So does the bag naming the parent of its pieces.
          pieceSent.length = 0
        } catch (err) {
          // Put back, the row follows: the relays now hold the rollback, so it
          // is this device's version of the shard, keyed by its id as a scan
          // keys a sealed object, or every later EDIT and DELETE of it would
          // read as stale (review of #369).
          // If no relay takes it even after retries, the row keeps it to put
          // back on its next EDIT, DELETE or BROADCAST, and says so.
          if (objectSent && rollback && was) {
            const back = rollback
            if (await publishRetried(back)) rekeyTo(was.eventId, back, cs.identity.pubkey)
            else {
              keepPutBack(was.eventId, back, cs.identity.pubkey)
              throw new Error(PUT_BACK_PENDING)
            }
          }
          // The object went out but no bag names it: take it back rather than
          // leave a preview on the relay that nothing will ever clean up.
          // Only an object this deploy published; never the author's, for a LIVE LINK.
          // Never after a move: the object under that `d` is the only one.
          // A new object (a new placement, or an inline shard that went by
          // reference to fit) has nothing older under its `d`, and goes.
          if (ref && live && !link && !rollback) await retractObject(inner).catch(() => undefined)
          throw err
        }

        const item: MyDeployment = {
          // A LIVE LINK is keyed by its bag and entry (hidden.ts linkKey), as the scan keys it.
          eventId: link && ref ? linkKey(rk.lookupId, ref) : inner.id,
          inner,
          ref,
          bagId: event.id,
          bagAt: event.created_at,
          type: pending.type,
          shard,
          text,
          key,
          chest,
          audio,
          ...(blueprint ? { blueprint } : {}),
          at: storedAt(at),
          plane,
          height: deployHeight,
          lookupId: rk.lookupId,
          keyHex: bytesToHex(rk.key),
          relays: relaySet(),
          createdAt,
          published,
          bag: settings,
          ...(sealedInside ? { sealed: sealedInside } : {}),
          ...(lookObjects.length > 0 ? { lookObjects } : {}),
          ...(pieceAddrs.length > 0 ? { pieces: pieceAddrs } : {}),
          ...(pieceObjects.length > 0 ? { pieceObjects } : {}),
          ...(into ? { room: { doorId: into.eventId } } : {}),
          // An inline shard moved into the reference form keeps the lineage its
          // comments and reactions name (keptLineage); one already converted keeps it.
          ...(was && ref ? keptLineage(was) : {}),
        }
        // A key you hide is not held until you pick it up with TAKE, alone or
        // inside a chest (arkinox, 2026-11-06: "i want to pick it up for the
        // first time, not have it automatically"). Chests can still be sealed
        // to it: the composer lists the keys you made (lib/inventory.ts
        // sealableKeys). Moved, a key you hold says where it stands now
        // (relocate); one you never picked up stays not held.
        const place: HeldPlace = { lookupId: rk.lookupId, bagId: event.id, at: storedAt(at), plane, height: deployHeight }
        if (key && movedItem) useInventory.getState().relocate(itemLineage(movedItem.inner) ?? movedItem.eventId, place)
        // Every item now in this region's bag shares its new envelope, status and settings.
        // Onto the list of the identity that hid it, even if another has signed in meanwhile.
        const mine = [
          ...rowsOf(cs.identity.pubkey)
            // Moved inside its bag: the old version left with the rewrite above.
            .filter((d) => !(was && was.lookupId === rk.lookupId && d.eventId === was.eventId))
            .filter((d) => !(movedChest && movedChest.lookupId === rk.lookupId && d.eventId === movedChest.eventId))
            .filter((d) => !(movedItem && movedItem.lookupId === rk.lookupId && d.eventId === movedItem.eventId))
            .map((d) => (d.lookupId === rk.lookupId ? { ...d, bagId: event.id, bagAt: event.created_at, published, bag: settings } : d)),
          item,
        ]
        commitRows(cs.identity.pubkey, mine)
        // The row as kept: its lookup id must be sha256 of its key (spec
        // §7.2, rooms too), or a stranger looks where it is not. Checked on
        // what was stored, not on what was meant to be.
        const kept = rowsOf(cs.identity.pubkey).find((d) => d.eventId === item.eventId)
        if (kept && !keyFitsLookup(kept.keyHex, kept.lookupId)) {
          useToast.getState().show({ label: 'KEY CHECK FAILED', meta: `${route === 'cloud' ? `${WRONG_KEY}. ` : ''}The lookup id this was filed under is not the one its key gives, so strangers cannot find it. Tap it and TEST DISCOVERY.`, mark: 'build' })
        }
        // MINING: blueprint cards left in the world (a card here, or new cards in a new chest).
        const cardsLeft = pending.type === 'blueprint' ? 1 : pending.type === 'chest' && !movedChest ? pending.contents.filter((c) => c.kind === 'blueprint').length : 0
        for (let n = 0; n < cardsLeft; n++) noteMining({ type: 'blueprint', what: 'placed' }, cs.identity.pubkey)
        // Placed: first in your shard lists from now. Local, and never the
        // deploy's failure; not for an identity switched to meanwhile.
        if (cyber().identity.pubkey === cs.identity.pubkey) {
          try { useShardFolders.getState().markUsed(deployedRefs(pending, cs.identity.pubkey)) } catch (err) { console.warn(`[shards] could not reorder the shard lists: ${err instanceof Error ? err.message : String(err)}`) }
        }
        // Moved to another bag: the old one is taken out of its own bag, as
        // DELETE would, except that a resealed object is the moved shard's
        // now and stays. Before the deploy counts as done, so the old one
        // never lingers after the bar says it moved.
        let moveError: string | null = null
        if (was) {
          if (was.lookupId !== rk.lookupId) {
            set({ deployNote: 'Taking it from the old place' })
            try { await get().deleteInstance(was.eventId, { keepObject: !!was.ref }) } catch (err) { moveError = err instanceof Error ? err.message : String(err) }
          } else {
            const deleted = { ...get().deleted, [was.eventId]: true as const }
            const discovered = { ...get().discovered }
            delete discovered[was.eventId]
            set({ deleted, discovered })
            saveDeleted(deleted)
          }
        }
        // A moved key item, message or hidden audio leaves its old place as a
        // moved shard does: out of its old bag only now that the new one
        // stands, so a failure up to here has moved nothing and lost nothing.
        if (movedItem) {
          if (movedItem.lookupId !== rk.lookupId) {
            set({ deployNote: 'Taking it from the old place' })
            try { await get().deleteInstance(movedItem.eventId, {}) } catch (err) { moveError = err instanceof Error ? err.message : String(err) }
          } else {
            const deleted = { ...get().deleted, [movedItem.eventId]: true as const }
            const discovered = { ...get().discovered }
            delete discovered[movedItem.eventId]
            set({ deleted, discovered })
            saveDeleted(deleted)
          }
          if (get().selectedSecret === movedItem.eventId) set({ selectedSecret: null })
        }
        // Only this deploy is finished. One lined up since (a DEPLOY from the
        // workshop while this was hiding) is a deploy of its own, and stays.
        // What repeats is lined up again in the same set, every setting left
        // as it is, so nothing in between reads the deploy as over (useBuilder
        // stands it down where the mode ends with the placement).
        if (get().pending === pending) {
          // What is recorded is what this one went out with, read when it
          // started, as its spot was; the bar itself is left as it stands.
          // The bag controls are the bag's just written here, so moving into
          // a region with no bag of yours resets them (seedDeployBag).
          // Another identity since it set out: it lands, but nothing of the old identity is lined up again or kept
          // for AGAIN (review of #1147: an item's copy carries its forged keypair).
          const switched = cyber().identity.pubkey !== owner
          const again = !switched && repeatable(pending) ? againOf(pending) : null
          const s = get()
          const placedLast: PlacedLast | null = again
            ? {
              pending: again,
              settings: { deployHeight: chosen, deployHeightAuto: s.deployHeightAuto, deployUnit, deployUp, deploySpin, deployTurn: [...deployTurn] as Turns, deployFollow: s.deployFollow, deployLink },
              step: cs.buildStep, spot, count: s.placedLast?.pending === pending ? s.placedLast.count + 1 : 1,
            }
            : switched ? null : s.placedLast
          // A room's settings are the room's: left out of it, the next placement starts as any other.
          // Fresh controls name no bag, so the bar seeds them from your bag under the cursor, if any (seedDeployBag).
          const bag = again ? (into ? { ...freshBag(deployHeight), deployBagFrom: null } : { ...bagStart(settings, deployHeight), deployBagFrom: ownBagIn(s.mine, regionOf(at, plane, deployHeight)) }) : {}
          set({ deployStatus: 'done', pending: again, deployNote: null, deployAsk: null, placedLast, ...bag })
        }
        // Placed SEALED IN ROOM into a room of yours that is not open here: opened, as a tap of
        // yours, so what you just placed shows (owner, 2026-12-18; a room of yours shows nothing
        // until you open it, unopenedOwnRooms). A CLOSEd one opens again the same way, as OPEN does.
        // Only a new placement: a MOVE or EDIT of something already behind the door opens nothing.
        if (into && movingId(pending) === null) await openRoomAsTap(into.eventId, cs.identity.pubkey)
        // A moved door keeps its room: its secret, and what stands behind it, follow its new id.
        if (movedChest && movedDoorHeight !== undefined) {
          retargetRoom(movedChest.eventId, inner.id, cs.identity.pubkey)
        }
        // A moved chest leaves its old place the same way.
        if (movedChest) {
          if (movedChest.lookupId !== rk.lookupId) {
            try { await get().deleteInstance(movedChest.eventId) } catch (err) { moveError = err instanceof Error ? err.message : String(err) }
          } else {
            const deleted = { ...get().deleted, [movedChest.eventId]: true as const }
            set({ deleted })
            saveDeleted(deleted)
          }
          if (get().selectedSecret === movedChest.eventId) set({ selectedSecret: null })
        }
        if (moveError) useToast.getState().show({ label: 'MOVED, OLD COPY STAYED', meta: `It stands at the new place; the old one could not be taken down (${moveError}). Tap it and DELETE it.`, mark: 'build' })
        // A chest moved inside its own bag with its look sealed again: the old sealed
        // looks are named by no bag now (another bag's go with deleteInstance).
        if (movedChest && movedChest.lookupId === rk.lookupId && published && lookDropped.length > 0) {
          void retractSealedLooks(lookDropped, cs.identity.pubkey, relaySet(), movedChest.eventId)
        }
      } catch (err) {
        // A sealed look that went out for a hide that did not land: no bag names it, so it is taken back.
        for (const o of lookSent.splice(0)) await retractObject(o).catch(() => undefined)
        // And so is a piece of a split build.
        for (const o of pieceSent.splice(0)) await retractObject(o).catch(() => undefined)
        // CANCEL while a seed's work was mining: nothing was signed or placed, and nothing failed.
        if (err instanceof MineCancelled) return
        const reason = err instanceof Error ? err.message : String(err)
        // Refused because another identity is signed in now (review of #1147): the old identity's placement and its
        // error stand down, so the new identity never sees either; the placement goes back to whoever lined it up.
        if (cyber().identity.pubkey !== owner) {
          // Not through cancelDeploy: a chest it was aimed into would come back as the new identity's draft (chestBack).
          if (get().pending === pending) set({ pending: null, deployStatus: 'idle', deployNote: null, deployMining: false, deployError: null, deployAsk: null })
          handBackOnSwitch?.(owner, pending)
          return
        }
        // HOSAKA asked more for the key than the price said yes to: nothing was paid at it, and the new price is asked about.
        const again = useSecrets.getState().buyRepriced
        const reask = again && again.height === deployHeight && reason === useSecrets.getState().buyError ? { sats: again.sats, seconds: regionKeyQuote(again.height, cyber().cloud.provider)?.seconds ?? null } : null
        if (get().pending === pending) set({ deployStatus: 'error', deployNote: null, deployMining: false, deployError: reason, ...(reask ? { deployAsk: reask } : {}) })
        else useToast.getState().show({ label: 'AN EARLIER HIDE FAILED', meta: `${reason} Nothing from it was placed.`, mark: 'build' })
      }
    },

    /**
     * Send a region's bag to the relays, with everything this device has for it.
     *
     * A deploy made while LOCAL is signed and kept but never sent, and going
     * LIVE afterwards did nothing for it: the bag sat on the device with no way
     * out. This is that way out. It rebuilds the region's bag exactly as a
     * deploy does, from the relay's copy merged with every local item, so a
     * region half published from another device comes back whole rather than
     * being overwritten by this device's half.
     */
    /**
     * One bag, published now, whatever LOCAL says.
     *
     * LOCAL used to refuse this, which meant revealing one shard cost you the
     * privacy of everything else: you had to go LIVE, which drains the whole
     * movement chain onto the relay, and then remember to go back. A bag is
     * not part of that chain. It is a standalone envelope keyed to a region,
     * so sending one says nothing about where you have been, and asking for
     * it by name is a decision about that one thing.
     *
     * It only goes one way. A relay cannot unsee a bag, so there is no path
     * back from LIVE to LOCAL for something already sent.
     */
    broadcast: (lookupId) => {
      // One bag rewrite at a time beside a hide: PLACE waits for this one (holdBags).
      if (get().deployStatus === 'working' || bagWork) {
        set({ broadcastError: BROADCAST_BUSY, broadcastFailed: lookupId })
        return Promise.resolve(false)
      }
      return holdBags(() => broadcastBag(lookupId))
    },

    /**
     * One region, asked for by name. The discovery scan sweeps the cubes you
     * stand in; this asks about a region you hold the key to but are nowhere
     * near, which is what the Secrets list is for.
     */
    rescan: (lookupId, keyHex, opts) => {
      // Per identity and set of relays: another of either has asked nothing yet (lib/regionAsks.ts).
      // The relays a read asks (readRelaySet: the player's, and the former canonical relay while it is retired), as queryChecked does.
      const scope = `${cyber().identity?.pubkey ?? ''}|${readRelaySet().join(',')}`
      if (opts?.reuseFresh) {
        const fresh = freshRescan(scope, lookupId, keyHex, Date.now())
        if (fresh) return fresh
      }
      return noteRescan(scope, lookupId, keyHex, rescanNow(lookupId, keyHex))
    },

    ownDoorAddresses: (lookupIds) => {
      const me = cyber().identity.pubkey
      const wanted = new Set(lookupIds)
      const ids = new Set(get().mine.filter((d) => wanted.has(d.lookupId) && d.chest?.door !== undefined && d.inner.pubkey === me && d.published).map((d) => d.lookupId))
      return [...ids].map((id) => `${HIDDEN_KIND}:${me}:${id}`)
    },

    scanAddresses: (lookupIds) => {
      const wanted = new Set(lookupIds)
      const out = new Set(ownRowAddresses(wanted))
      for (const h of Object.values(get().discovered)) if (wanted.has(h.lookupId) && h.author) out.add(`${HIDDEN_KIND}:${h.author}:${h.lookupId}`)
      return [...out]
    },

    dropStale: (bags, deletions, refiled) => {
      const discovered = get().discovered
      const gone = staleFinds(discovered, bags, deletions, new Set(refiled.map((h) => h.eventId)))
      if (gone.length > 0) {
        const next = { ...discovered }
        for (const id of gone) delete next[id]
        set({ discovered: next })
      }
      // And out of storage (store/useFound.ts): a kept copy of a bag these confirm deleted would open again at the next load.
      heardDeletions(deletions)
    },

    dropFinds: (which) => {
      const discovered = get().discovered
      const gone = withContents(discovered, Object.values(discovered).filter(which).map((h) => h.eventId))
      if (gone.size === 0) return
      const next = { ...discovered }
      for (const id of gone) delete next[id]
      set({ discovered: next })
    },

    honorRetractions: (lookupIds, bags, deletions) => {
      const me = cyber().identity.pubkey
      const standing = new Set(bags.map(bagAddressOf))
      for (const address of ownRowAddresses(new Set(lookupIds))) {
        if (standing.has(address)) continue
        const at = retractedAt(address, deletions)
        if (at > 0 && address.split(':')[1] === me) pruneGoneRows(address.split(':')[2], new Set(), at)
      }
    },

    deleteInstance: async (eventId, opts) => {
      // The tour publishes nothing, take-downs included (store/tourBuilds.ts).
      if (tourBuildsNothing()) { useToast.getState().show({ label: 'NOT DELETED', meta: TOUR_BUILDS_NOTHING, mark: 'build' }); return }
      // A failed move's old version goes back first, so the retraction
      // below is judged against what the relays really hold.
      if (get().mine.find((d) => d.eventId === eventId)?.putBack) {
        const back = await putBackNow(eventId)
        if (back) eventId = back.eventId
      }
      const item = get().mine.find((d) => d.eventId === eventId)
      if (!item) return
      const cs = cyber()
      // The last copy of a key something of yours is sealed to stays, its own or one forged inside it (rowLoss); the card says why.
      const loss = rowLoss(item, get().mine, useInventory.getState().items, cs.identity.pubkey)
      set({ lostKeys: loss?.keys ?? null })
      if (loss) return
      const key = hexToBytes(item.keyHex)
      // Taking something down reaches the relay whenever the bag is already
      // there, LOCAL or not. LOCAL used to silence this, which meant a
      // published bag deleted while LOCAL was deleted only on this device and
      // stayed on the relay for good, with nothing on screen saying so.
      // Deleting is an explicit act on one bag, exactly as publishing one is,
      // and it tells the relay nothing it does not already hold.
      const wasPublic = get().mine.some((d) => d.lookupId === item.lookupId && d.published)

      // What is really in this bag, gathered the way publishing gathers it:
      // from the relay as well as from here (gatherInners, which only ever
      // reads this identity's own envelopes, so a bag never holds anyone
      // else's work). This device's own list is not the bag. Something hidden
      // in the same region from another device is in the bag and not in the
      // list, and going by the list alone both dropped it from a rewrite and,
      // when it was the only other thing, deleted the whole envelope as if
      // the bag were empty.
      // A move asks with opts, and takes the failure as its own to report. On its
      // own, DELETE closed its card first, so a toast is what is left to say so.
      const refused = (err: unknown): null => {
        if (opts) throw err
        useToast.getState().show({ label: 'NOT DELETED', meta: err instanceof Error ? err.message : String(err), mark: 'build' })
        return null
      }
      const gathered = await gatherInners(item.lookupId, key, wasPublic, item.height, cs.identity.pubkey).catch(refused)
      if (!gathered) return
      // Its entry as the bag holds it, inline, by reference or sealed (standsFor). A sealed one is retracted once the bag without it is out (sendBag).
      const left = gathered.entries.filter((e) => !standsFor(e, item))
      const me = cs.identity.pubkey

      // The change, not the list: another tab may add a row during the awaits below.
      let after = (rows: MyDeployment[]): MyDeployment[] => rows.filter((d) => d.eventId !== eventId)
      // Whether the relays now hold a bag that no longer names this item.
      let unnamed = false
      if (left.length > 0) {
        // Rewrite the region bag without this item; the newer bag replaces it,
        // with the bag's settings as they stand.
        const settings = gathered.settings ?? DEFAULT_BAG_SETTINGS
        const sent = await publishBag(left, key, item.lookupId, item.height, wasPublic && !cardsKeepLocal(rowsOf(cs.identity.pubkey), item.lookupId, eventId), settings, { at: positionOf(item), plane: item.plane }, undefined, gathered.entries, cs.identity.pubkey).catch(refused)
        if (!sent) return
        const { event, published } = sent
        unnamed = published
        after = (rows) => rows.filter((d) => d.eventId !== eventId).map((d) => (d.lookupId === item.lookupId ? { ...d, bagId: event.id, bagAt: event.created_at, published, bag: settings } : d))
      } else {
        // The last thing in the region: delete the envelope itself (NIP-09).
        if (wasPublic) {
          if (cyber().identity.pubkey !== me) { refused(new Error(SWITCHED)); return }
          let deletedAt: number
          try { deletedAt = nextBagAt(item.lookupId) } catch (err) { refused(err); return }
          const del = await cs.signEvent({
            kind: 5,
            created_at: deletedAt,
            content: 'hidden content removed',
            // kind 33330 is addressable, so the address is what a relay
            // replaces and what NIP-09 asks for; the event id goes too, for
            // relays that only match that.
            tags: [['a', `${HIDDEN_KIND}:${me}:${item.lookupId}`], ['e', item.bagId], ['k', String(HIDDEN_KIND)]],
          })
          let tookDel: string[] = []
          try { const r = await publishMany(item.relays ?? relaySet(), del); unnamed = r.ok; tookDel = tookOf(r, item.relays ?? relaySet()) } catch { /* best effort */ }
          // The bag is gone: so is any sealed entry it named (spec §7.6 Retracting), on the relays that took its deletion.
          if (unnamed) await retractSealedAmong(gathered.entries, me, tookDel)
        }
      }
      // A shard hidden by reference is also its own event. Once no bag names
      // it, take that down too (NIP-09), if it is ours to take down: it is
      // sealed, but its preview would otherwise sit on the relay for good.
      // Only once the relays hold a bag that no longer names it: retracting it
      // while the old bag still does would leave that bag with a hole.
      // Never by address while the address holds something newer: after an
      // EDIT the object under this `d` is the moved shard's (review of #369).
      const sharedHere = !!item.ref && get().mine.some((d) => d.eventId !== eventId && d.ref?.[1] === item.ref?.[1])
      if (item.ref && item.inner.pubkey === me && wasPublic && unnamed && !opts?.keepObject && !sharedHere && (await addressStillThis(referenced(item.inner))) === 'this') {
        try { await retractObject(referenced(item.inner), item.relays ?? relaySet()) } catch { /* best effort */ }
        forgetReference(item.ref)
      }
      // A chest's sealed looks (DECK-0004 §3.6) go the same way once no bag names the chest.
      if (item.type === 'chest' && item.inner.pubkey === me && wasPublic && unnamed) {
        const sealedLooks = sealedLookAddresses(item.chest?.look, me)
        if (sealedLooks.length > 0) await retractSealedLooks(sealedLooks, me, item.relays ?? relaySet(), eventId)
      }
      // So do a split build's sealed pieces (lib/pieces.ts), once no bag names the shard.
      if (item.type === 'shard' && item.shard && item.inner.pubkey === me && wasPublic && unnamed) {
        await retractPieces(item, me, item.relays ?? relaySet())
      }

      const deleted = { ...get().deleted, [eventId]: true as const }
      const discovered = { ...get().discovered }
      delete discovered[eventId]
      // The whole bag is gone only when nothing of ours is left in it. The
      // public list is a list of bags, so that is the grain it forgets at.
      const deletedBags = left.length > 0
        ? get().deletedBags
        : { ...get().deletedBags, [`${me}:${item.lookupId}`]: true as const }
      set({ deleted, deletedBags, discovered })
      void commitRows(me, after(rowsOf(me))); saveDeleted(deleted)
      if (left.length === 0) saveDeletedBags(deletedBags)
    },

    removeFromChest: async (eventId) => {
      if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
      // A thing revealed from a chest is not a bag entry but part of the
      // chest's sealed contents, so DELETE's rewrite of the bag's entries
      // could never reach it (arkinox, 2026-10-10: "delete just does
      // nothing"). Taking it out means opening the chest, sealing it again
      // without that content, and rewriting the bag with the new chest where
      // the old one was. Only the chest's hider can sign that, and only with
      // a key that opens the chest: a chest is sealed with a one-time sender
      // key, so even its hider has no other way in.
      const found = get().discovered[eventId]
      if (!found?.chestId) return 'This was not revealed from a chest.'
      const chest = get().mine.find((d) => d.eventId === found.chestId && d.type === 'chest')
      if (!chest?.chest) return 'Only the chest’s hider can change what is inside it, from the device that hid it.'
      if (hasMoreLocks(chest.inner)) return TWO_LOCKS
      const cs = cyber()
      const me = cs.identity.pubkey
      const opener = openerFor(chest.chest, hiderKeys(useInventory.getState().items, get().mine, me), me, lookupLock)
      if (!opener) return 'Opening the chest needs the key it is sealed to, which this device does not hold.'
      let raw: BagEntry[]
      try {
        raw = opener.by === 'key' ? openWithSecret(chest.chest, opener.key.secretHex) : await openWithSigner(chest.chest, cs.decryptSealed)
      } catch (err) {
        return `The chest did not open: ${err instanceof Error ? err.message : String(err)}`
      }
      const resealed = resealWithout(chest.chest, raw, eventId, rhythmFor(me, chest.chest.lockPubkey, chest.chest))
      if (!resealed) return 'That is no longer inside this chest.'
      // Taking out the last copy of a key something of yours is sealed to is refused (keysLost), with ARCHIVE offered.
      const leftIds = new Set(resealed.left.map(entryKey))
      const taken = raw.filter((e) => !leftIds.has(entryKey(e)))
      const loss = keysLost(keysOfRow({ ...chest, key: undefined, sealed: taken }, me), get().mine.map((m) => (m.eventId === chest.eventId ? { ...m, sealed: resealed.left } : m)), useInventory.getState().items, me)
      set({ lostKeys: loss?.keys ?? null })
      if (loss) return loss.why
      // As the identity that asked: a switch while its signer opened the chest refuses, rather than signing as the next one.
      await replaceChest(chest, resealed.chest, resealed.left, undefined, me)
      const deleted = { ...get().deleted, [eventId]: true as const }
      set({ deleted })
      saveDeleted(deleted)
      if (cyber().identity.pubkey === me) {
        const discovered = { ...get().discovered }
        delete discovered[eventId]
        set({ discovered, selectedSecret: get().selectedSecret === eventId ? null : get().selectedSecret })
      }
      return null
    },

    selectSecret: (eventId) => set({ selectedSecret: eventId }),

    addDiscovered: (items, how) => {
      const watched = how?.watched === true
      if (items.length === 0) return
      const { deleted } = get()
      const discovered = { ...get().discovered }
      let changed = false
      const me = cyber().identity.pubkey
      // What came out of this identity's own chests here, by id, with the
      // region it was in: none of it is claimed as a deployment of the bag,
      // whatever copy of it was seen first.
      const sealed = new Map<string, string>()
      /**
       * File one thing out of a chest opened by hand (OPEN, ItemRows
       * openChestHere, or the restore below). A plain copy, in the same
       * region and by the same hider, of what is sealed in the chest (a bag
       * written by a client that put a chest's contents beside it, publishBag)
       * is replaced by the chest's copy, so it is listed, deleted and taken
       * out as the chest's (removeFromChest), never as an entry of the bag.
       * Whether it was filed now, new or replacing a plain copy.
       */
      const fromChest = (r: Hidden): boolean => {
        if (r.author === me) sealed.set(r.eventId, r.lookupId)
        const held = discovered[r.eventId]
        const plain = !!held && !held.chestId && held.lookupId === r.lookupId && held.author === r.author
        if (held && !plain) return false
        discovered[r.eventId] = r
        changed = true
        return true
      }
      for (const h of items) {
        if (deleted[h.eventId]) continue
        if (h.chestId) { fromChest(h); continue }
        const held = discovered[h.eventId]
        // New, or a LIVE LINK whose author published a newer version: the
        // same find, refreshed, and no second ceremony (review of #233).
        const newer = !!held && !!h.inner && !!held.inner && h.inner.id !== held.inner.id && h.inner.created_at > held.inner.created_at
        if (!held || newer) { discovered[h.eventId] = h; changed = true }
      }
      // Nothing opens by itself (arkinox, 2026-10-26: "everything must be
      // opened or taken manually. that's the whole Zelda experience."): a
      // chest or a door found shows closed, with OPEN when you hold what
      // opens it, and opens only when OPEN is tapped. A scan, a TAKE, TV and
      // a reload open nothing new. The one exception is a chest this
      // identity already opened by hand on this device: after a reload the
      // scan opens it again, as it was, with an item still held
      // (store/useOpenedChests), and a chest inside it only if that one was
      // opened by hand too, under the lock each has now. A chest sealed to
      // this identity is not read here, since a scan never asks a signer: it
      // is drawn open, and its card reads it again when shown (hud/ItemRows
      // readAgain). Nothing TV showed is restored, and a key TV showed opens
      // nothing (review of #390).
      const keys: OpeningKey[] = openingKeys(useInventory.getState().items, true)
      startKeyring()
      // A door of a room this identity closed (§3.7.5, one room, one state) comes in closed,
      // before anything here asks whether it was opened by hand (store/closedDoors).
      if (!watched) void closeArriving(me, items)
      // A door closed with CLOSE is not opened by hand (store/useOpenedChests): never reopened here.
      const byHand = (h: Hidden): boolean => h.type === 'chest' && !!h.chest && openedByHand(me, h.eventId, h.chest.lockPubkey)
      // A door opened by hand opens its room again with the secret this
      // device kept (store/rooms.ts), quietly, after the scan; never one
      // found inside a chest (DECK-0004 §3.7.1).
      const reopen = watched ? [] : items.filter((h) => byHand(h) && !h.chestId && isDoor(h.inner?.tags))
      if (reopen.length > 0) void import('./rooms').then((m) => { for (const d of reopen) void m.reopenRoom(d) })
      const queue = watched ? [] : items.filter((h) => byHand(h) && !(isDoor(h.inner?.tags) && !h.chestId))
      const revealed: Hidden[] = []
      while (queue.length > 0) {
        const door = queue.shift()!
        // A key you carry opens it too (DECK-0004 §3.8), once its lock is derived: a later scan catches up.
        const opener = openerFor(door.chest!, keys, '', lookupLock)
        if (!opener || opener.by !== 'key') continue
        let contents: ChestEntry[]
        try { contents = readContents(openWithSecret(door.chest!, opener.key.secretHex), sealerOf(door)) } catch { continue }
        restoreOpened(me, door.eventId, contents)
        for (const r of revealedIn(door, contents)) {
          if (deleted[r.eventId]) continue
          if (!fromChest(r)) continue
          revealed.push(r)
          if (byHand(r)) queue.push(r)
        }
      }
      if (changed) set({ discovered })
      const all = [...items, ...revealed]
      remember(all.map((h) => h.eventId))
      // What this device once claimed out of a chest goes from the record:
      // it was never an entry of the bag (arkinox, 2026-10-20).
      const claimedOut = (x: { eventId: string; lookupId: string }): boolean => sealed.get(x.eventId) === x.lookupId
      if (get().mine.some(claimedOut)) {
        const mine = get().mine.filter((d) => !claimedOut(d))
        set({ mine })
        saveMine(mine)
      }
      // Watched finds open no chest, so what is sealed in one of this
      // identity's own chests cannot be told from a plain entry beside it.
      // So from TV (and TV's kept bags on a reload) nothing of this
      // identity's beside its own chest is claimed: a played scan claims
      // what really is a bag entry, and a leaked copy never comes back into
      // the record (review of #407). Nor is anything listed as a chest's.
      const ownChestBags = new Set(items.filter((h) => h.type === 'chest' && h.author === me).map((h) => h.bagId))
      const now = get().discovered
      claimOwn(all.filter((h) => !claimedOut(h) && !now[h.eventId]?.chestId && !(watched && h.type !== 'chest' && h.author === me && ownChestBags.has(h.bagId))))
      // Found is not held (arkinox, 2026-10-26: "I dont want items to
      // automatically be added to my inventory the moment i decrypt them
      // from a bag. i want to TAKE them"): a key waits for TAKE (takeFound).
      // One TV showed and that is now found in play is an ordinary key.
      if (!watched) {
        const playedIds = playedFinds(me)
        for (const h of all) playedIds.add(h.eventId)
        useInventory.getState().markPlayed(all)
      }
      // What a reload opened again was found before: no second ceremony.
    },

    takeFound: (asked) => {
      const { discovered } = get()
      const eventIds = asked.filter((id) => onSite(id, null))
      const me = cyber().identity.pubkey
      const muted = useMutes.getState().muted
      // What the mute list hides is neither listed nor taken (review of #464, S5).
      const finds = eventIds.map((id) => discovered[id]).filter((h): h is Hidden => !!h && h.type === 'key' && !findHidden(h, muted, me))
      // A blueprint card is copied into BLUEPRINTS, never ITEMS, and stays where it is for the next finder
      // (DECK-0010 §7.4): left here by its bag's or chest's signer.
      // Taken together, they are one NEW BLUEPRINT notice (store/blueprintUnlock.ts).
      const endBatch = batchBlueprintUnlocks()
      try {
        for (const id of eventIds) {
          const h = discovered[id]
          if (h?.type === 'blueprint' && h.blueprint && !findHidden(h, muted, me)) useBlueprints.getState().addFound(h.blueprint.record, h.author, { id, place: h })
        }
      } finally { endBatch() }
      const playedIds = playedFinds(me)
      const inPlay = finds.filter((h) => playedIds.has(h.eventId))
      const watchedOnly = finds.filter((h) => !playedIds.has(h.eventId))
      // One revealed from a chest is held as taken from it, the row its
      // chest's own TAKE writes (lib/inventory heldFromFind).
      const inChest = (h: Hidden): InChest | null => {
        if (!h.chestId) return null
        const chest = discovered[h.chestId] ?? get().mine.find((d) => d.eventId === h.chestId)
        const name = chest?.chest?.name ?? ''
        // The find's own author, as the chest that revealed it named it (chests.ts revealedIn): its card's thread (lib/commentSubjects).
        const place = chest ? { lookupId: chest.lookupId, bagId: chest.bagId, at: { x: chest.at.x.toString(), y: chest.at.y.toString(), z: chest.at.z.toString() }, plane: chest.plane, height: chest.height, author: h.author, ...(chest.keyHex ? { keyHex: chest.keyHex } : {}) } : placeOf(h)
        return { from: { chestId: h.chestId, chestName: name }, place }
      }
      const inv = useInventory.getState()
      const added = [...(inPlay.length > 0 ? inv.holdFinds(inPlay, false, inChest) : []), ...(watchedOnly.length > 0 ? inv.holdFinds(watchedOnly, true, inChest) : [])]
      // One of your own is no find: TAKE picks it up as forged, the first time
      // (hiding holds nothing, arkinox 2026-11-06) or after a DELETE from ITEMS.
      for (const id of eventIds) {
        const d = discovered[id] ? undefined : get().mine.find((x) => x.eventId === id)
        if (!d?.key || !d.inner || inv.has(id)) continue
        // A key hidden while LOCAL: its unsent sealed look comes along, so the held copy carries what it names (review of #1325).
        const looks = (d.lookObjects ?? []).filter((o) => o.pubkey === me)
        added.push(inv.holdForged(d.inner as NostrEvent, d.key, { lookupId: d.lookupId, bagId: d.bagId, at: d.at, plane: d.plane, height: d.height, author: me, ...(d.keyHex ? { keyHex: d.keyHex } : {}), ...(looks.length > 0 ? { lookObjects: looks } : {}) }))
      }
      // Taking an item opens nothing: the chest it opens waits for OPEN
      // (arkinox, 2026-10-26: "everything must be opened or taken manually").
      return added
    },

    freshOf: (items) => {
      const { discovered, deleted, mine } = get()
      const own = new Set(mine.map((d) => d.eventId))
      return items.filter((h) => !discovered[h.eventId] && !deleted[h.eventId] && !own.has(h.eventId) && !seen.has(h.eventId))
    },

    setScanning: (scanning) => set({ scanning }),

    testDiscovery: async (eventId) => {
      const item = get().mine.find((d) => d.eventId === eventId)
      const me = cyber().identity.pubkey
      const key: DiscoveryKey = item ? discoveryKeyOf(item, me) : { via: 'derived' }
      if (!item || !item.published) return { outcome: 'missing', key }
      // The key and lookup id this device sealed the bag with: the region key
      // at the coordinate (or, in a room, the room key). Never derived on the
      // main thread: near height 20 that froze the page.
      let rk = { key: hexToBytes(item.keyHex), lookupId: item.lookupId }
      // Up to this device's ceiling the key is derived again, as a stranger
      // would, and must be the stored one: a key HOSAKA got wrong (heights a
      // phone hands it) seals a bag nobody finds, and the stored key alone would
      // still find it and say FOUND (review of #622). Above the ceiling, and in
      // a room whose door secret this device lacks, the stored key is all
      // there is, and the result says so.
      // A row GONE FROM ITS BAG (goneFrom) is not compared: its door may have
      // been rekeyed since (retargetRoom), so a fresh key would differ for a
      // reason that is not a wrong key. The relay says where it is: missing.
      if (key.via === 'derived' && inItsBag(item)) {
        // A derivation that fails (its worker crashed, or ran out of time)
        // says so, never NOT FOUND: the relay was never asked.
        let derived: { key: Uint8Array; lookupId: string }
        try {
          const region = await regionKeyOffThread(positionOf(item), item.height, MAX_COMPUTE_HEIGHT)
          const secret = item.room ? doorSecret(me, item.room.doorId) : null
          const roomK = secret ? roomKey(region.key, hexToBytes(secret)) : null
          derived = roomK ? { key: roomK, lookupId: roomLookupId(roomK) } : region
        } catch {
          return { outcome: 'underived', key }
        }
        if (bytesToHex(derived.key) !== item.keyHex.toLowerCase() || derived.lookupId !== item.lookupId) return { outcome: 'wrongKey', key }
        rk = derived
      }
      // Any relay's bag answers it. Only a miss with the canonical relay in
      // trouble (no AUTH, not heard from) is unread rather than missing.
      const { events, trouble } = await queryChecked({ kinds: [HIDDEN_KIND], '#d': [rk.lookupId] })
      let refused = false
      for (const ev of events) {
        const h = BigInt(item.height)
        const p = positionOf(item)
        const items = await unbag(ev, rk.key, resolveReference, { at: { x: (p.x >> h) << h, y: (p.y >> h) << h, z: (p.z >> h) << h }, plane: item.plane }, item.height, undefined, item.room).catch(() => [])
        if (items.some((h) => h.eventId === eventId)) return { outcome: 'found', key }
        // The bag opened and this item is in it, signed, yet unbag dropped it:
        // the format refused it, and every other client will too.
        if (!refused) refused = (await bagInners(ev, rk.key)).some((e) => e.id === eventId)
      }
      return { outcome: refused ? 'refused' : trouble ? 'unread' : 'missing', key }
    },

    pendingShard: () => {
      const { pending } = get()
      if (pending?.type !== 'shard') return null
      if (pending.edit) return get().mine.find((d) => d.eventId === pending.edit?.eventId)?.shard ?? null
      return pending.object?.shard ?? useWorkshop.getState().shards.find((s) => s.id === pending.shardId) ?? null
    },

    setCurated: (authors) => { if (get().curated !== authors) set({ curated: authors }) },

    worldItems: () => {
      const state = get()
      const curated = state.curated
      // What the person's mute list hides (store/useMutes): never their own.
      const muted = useMutes.getState().muted
      const me = useCyberspace.getState().identity.pubkey
      // Your own rooms opened here count too: one you have not opened shows nothing (unopenedOwnRooms).
      const closed = `${closedSignature(me)}|${ownOpenSignature(state.mine, me)}`
      // Built once per change of what it is built from (worldMemo), not on every read.
      const was = worldMemo
      if (was && was.mine === state.mine && was.discovered === state.discovered && was.curated === curated && was.muted === muted && was.me === me && was.closed === closed) return was.out
      const shown = (w: WorldItem): boolean => !worldItemHidden(w, muted, me)
      const out = curated ? worldOf(state).filter((w) => w.author !== undefined && curated.includes(w.author) && shown(w)) : worldOf(state).filter(shown)
      worldMemo = { mine: state.mine, discovered: state.discovered, curated, muted, me, closed, out, drawn: null }
      return out
    },

    drawnItems: () => {
      const all = get().worldItems()
      const memo = worldMemo
      if (memo && memo.out === all && memo.drawn) return memo.drawn
      const { discovered, mine } = get()
      const parent = (chestId: string): { at: Position; tags?: readonly unknown[] } | undefined => {
        const h = discovered[chestId]
        if (h) return { at: h.at, tags: h.inner?.tags }
        const d = mine.find((x) => x.eventId === chestId)
        return d ? { at: positionOf(d), tags: d.inner?.tags } : undefined
      }
      const drawn = all.filter((w) => !keptInChest(w, w.chestId ? parent(w.chestId) : undefined))
      if (memo && memo.out === all) memo.drawn = drawn
      return drawn
    },

    heardAudio: () => get().worldItems().filter((w) => w.type === 'audio'),

    secretByEvent: (eventId) => get().worldItems().find((w) => w.key === eventId) ?? null,
  }

  /** Everything in the world, before any curation. */
  function worldOf(state: ShardsState): WorldItem[] {
    const out: WorldItem[] = []
    const seen = new Set<string>()
    const me = useCyberspace.getState().identity.pubkey
    const shut = closedRoomTest(state, me, { unopened: true })
    for (const d of state.mine) {
      seen.add(d.eventId)
      // Gone from its bag: not there to draw (DEPLOYED lists it, with HIDE AGAIN and FORGET).
      if (!inItsBag(d)) continue
      // In a room whose door you closed (CLOSE), or one of yours not opened here yet: not shown, until OPEN.
      if (shut?.(d.eventId)) continue
      out.push({ key: d.eventId, type: d.type, at: positionOf(d), plane: d.plane, height: d.height, mine: true, author: me, shard: d.shard, text: d.text, keyItem: d.key, chest: d.chest, audio: d.audio, ...(d.blueprint ? { blueprint: d.blueprint } : {}), createdAt: d.createdAt, lookupId: d.lookupId, bagId: d.bagId, bagKeyHex: d.keyHex, target: itemTargetOf(d.inner, d.ref), event: d.inner as NostrEvent, ...keptLineage(d) })
    }
    for (const h of Object.values(state.discovered)) {
      if (seen.has(h.eventId)) continue
      if (shut?.(h.eventId)) continue
      out.push({ key: h.eventId, type: h.type, at: h.at, plane: h.plane, height: h.height, mine: false, author: h.author, shard: h.shard, text: h.text, keyItem: h.key, chest: h.chest, audio: h.audio, ...(h.blueprint ? { blueprint: h.blueprint } : {}), createdAt: h.createdAt, lookupId: h.lookupId, bagId: h.bagId, ...(h.keyHex ? { bagKeyHex: h.keyHex } : {}), target: itemTargetOf(h.inner, h.ref), chestId: h.chestId, event: h.inner as NostrEvent | undefined, ...lineageOf(h.inner, h.ref) })
    }
    return oneVersionEach(out)
  }
})

/**
 * The world's items as last built (worldItems, drawnItems), with what they
 * were built from. WALK asks for the walls many times a frame (store/walkWalls.ts
 * wallItems, through every step, fall and stand), and each ask built the whole
 * world again: every hide and every find, its place parsed afresh, at a spot
 * of a thousand things a few milliseconds a time and megabytes of garbage a
 * second (arkinox, 2026-11-21: WALK stutters on his phone, the heap climbing
 * 12 MB a second). Kept until one of them changes: the store replaces
 * `mine`, `discovered` and `curated` whenever they change, the mute list is
 * replaced the same way, and the closed doors are compared by closedSignature.
 * Readers treat the lists as read-only, as they always could.
 */
let worldMemo: {
  mine: MyDeployment[]
  discovered: Record<string, Hidden>
  curated: readonly string[] | null
  muted: unknown
  me: string
  closed: string
  out: WorldItem[]
  drawn: WorldItem[] | null
} | null = null

/**
 * Your own doors (sealed by this identity) whose room is not open on this device:
 * no door of that room opened here by hand (OPEN), so nothing behind it is shown
 * (owner, 2026-12-18: "I created a room and it's always open by default when I
 * refresh my tab"; DECK-0004 §3.7.3: until its user opens a door, a reader shows
 * nothing of the room). One door of a room opened opens all of them (§3.7.5).
 * A room you just placed something into is opened for you (deploy: a tap of yours).
 */
export function unopenedOwnRooms(mine: readonly MyDeployment[], me: string): Set<string> {
  const doors = mine.filter((d) => d.type === 'chest' && d.chest?.door !== undefined && d.inner?.pubkey === me)
  if (doors.length === 0) return new Set()
  const room = (d: MyDeployment): string | null => roomKeyOf({ at: positionOf(d), plane: d.plane, inner: d.inner })
  const open = new Set(doors.filter((d) => openedByHand(me, d.eventId, d.chest!.lockPubkey)).map(room))
  return new Set(doors.filter((d) => !open.has(room(d))).map((d) => d.eventId))
}

/** How long a room opened as your tap is waited for before the button lets go (openRoomAsTap); the fetch goes on behind it. */
let roomFillWaitMs = 3000

/** For tests: how long openRoomAsTap waits for the room's fetch. */
export function setRoomFillWaitForTests(ms: number): void { roomFillWaitMs = ms }

let ownOpenMemo: { mine: readonly MyDeployment[]; me: string; at: string; out: string } | null = null

/**
 * Which of your own doors are opened here, as one string that changes when any of
 * them opens or closes (worldItems' memo). Read again only when `mine`, the identity,
 * an opening or a close changed: worldItems asks on every read, WALK many times a frame.
 */
export function ownOpenSignature(mine: readonly MyDeployment[], me: string): string {
  const at = `${openedVersion()}|${closedVersion()}`
  const was = ownOpenMemo
  if (was && was.mine === mine && was.me === me && was.at === at) return was.out
  let out = ''
  for (const d of mine) if (d.type === 'chest' && d.chest?.door !== undefined && d.inner?.pubkey === me && openedByHand(me, d.eventId, d.chest.lockPubkey)) out += `${d.eventId};`
  ownOpenMemo = { mine, me, at, out }
  return out
}

/**
 * Whether a thing stands in a room whose door this identity closed (CLOSE,
 * arkinox, 2026-11-01), or in a room inside one, or came out of a chest that
 * does: dissolved with the room, until OPEN. With `unopened`, a room of your own
 * not opened on this device is shut too (unopenedOwnRooms): what the world draws.
 * Null when no door is closed and no room of yours is shut, so the world is read
 * as it always was.
 */
export function closedRoomTest(state: Pick<ShardsState, 'mine' | 'discovered'>, me: string, how?: { unopened: true }): ((id: string) => boolean) | null {
  const closed = closedDoorIds(me)
  const unopened = how?.unopened ? unopenedOwnRooms(state.mine, me) : new Set<string>()
  if (closed.size === 0 && unopened.size === 0) return null
  const info = new Map<string, { room?: string; chestId?: string; lock?: string }>()
  for (const d of state.mine) info.set(d.eventId, { room: d.room?.doorId, lock: d.chest?.lockPubkey })
  for (const h of Object.values(state.discovered)) if (!info.has(h.eventId)) info.set(h.eventId, { room: h.room?.doorId, chestId: h.chestId, lock: h.chest?.lockPubkey })
  const known = new Map<string, boolean>()
  const shut = (id: string, depth = 0): boolean => {
    const was = known.get(id)
    if (was !== undefined) return was
    const t = info.get(id)
    let out = false
    if (t && depth < 64) {
      if (t.room) {
        const door = info.get(t.room)
        // Under the lock the door has now; a door not at hand, under any.
        out = (closed.has(t.room) && closedByMe(me, t.room, door?.lock)) || unopened.has(t.room) || shut(t.room, depth + 1)
      }
      if (!out && t.chestId) out = shut(t.chestId, depth + 1)
    }
    known.set(id, out)
    return out
  }
  return shut
}

// The build STEP belongs to one deploy: when it ends, hidden or canceled, or
// another is lined up in its place, the step goes back to the zoom, and the
// placement held by a zoom (useCyberspace `buildExact`) is let go. A
// placement lined up again (`placedLast`) keeps them, as it keeps every other
// setting, and so does the same deploy edited in place (a fade, a look, a
// chest's spot: `edit`), or a zoom's held placement would fall back to the
// STEP's cell (review of #676). So does a seed SEED measured at this very
// STEP and cursor: its hide height was found for them (plant.ts
// seedDraftHeight), and taking the step back to the zoom, and the cursor
// with it, would hide it at 12 at another spot (found by the tutorial's
// review, 2026-11-11).
useShards.subscribe((s, prev) => {
  const cs = useCyberspace.getState()
  const again = s.pending !== null && s.pending === s.placedLast?.pending
  const fit = s.pending?.type === 'seed' ? s.pending.seed.fit : undefined
  const measured = fit !== undefined && fit.step === buildStepOf(cs) && fit.cursor === positionHex(buildAt(cs), buildPlane(cs))
  if (s.pending === prev.pending || again || editingPending || measured) return
  if (cs.buildExact) useCyberspace.setState({ buildExact: false })
  if (cs.buildStep !== null || cs.buildSettle !== null) cs.setBuildStep(null)
})

/**
 * YOURS is the signed-in identity's list and nobody else's: read it now, and
 * again on every switch. A card open on the old identity's row closes with it.
 * useCyberspace reaches this file through lib/destinationKeys and useSecrets, so
 * it may not have finished loading while this one runs; then this tries again
 * as soon as the loading stops.
 */
function followIdentity(tries = 0): void {
  let me = ''
  try {
    me = useCyberspace.getState().identity.pubkey
    if (!me || !useCyberspace.subscribe) throw new Error('not loaded')
  } catch {
    // About ten seconds, for a slow load. A test that mocks useCyberspace away never has it.
    if (tries < 200) setTimeout(() => followIdentity(tries + 1), tries === 0 ? 0 : 50)
    return
  }
  const claim = (owner: string): void => {
    void claimUnclaimed(owner).catch((err) => console.warn(`[shards] could not claim hidden items: ${err instanceof Error ? err.message : String(err)}`))
  }
  if (useShards.getState().mine === NOT_READ_YET) useShards.setState({ mine: loadMine(me) })
  claim(me)
  useCyberspace.subscribe((s, prev) => {
    const owner = s.identity.pubkey
    if (owner === prev.identity.pubkey) return
    forgetSealedState()
    const { mine: left, selectedSecret } = useShards.getState()
    const mine = loadMine(owner)
    const closes = selectedSecret !== null && left.some((d) => d.eventId === selectedSecret) && !mine.some((d) => d.eventId === selectedSecret)
    useShards.setState(closes ? { mine, selectedSecret: null } : { mine })
    claim(owner)
    // What AGAIN would place, and the room a sealed door holds the next placement to, were the old identity's: an
    // item's copy carries its forged keypair, so the next identity could hide the old one's item (review of #1147).
    // Both go with a switch, a session on or not, MAIN or VIEW; a copy of it lined up stands down quietly first
    // (asked before placedLast goes, which is how a copy is told). A placement already on its way finishes.
    const sh = useShards.getState()
    if (copyLinedUp(sh)) sh.cancelDeploy()
    if (useShards.getState().placedLast !== null || useShards.getState().deployInto !== null) useShards.setState({ placedLast: null, deployInto: null })
  })
  // The room a placement joins follows the build cursor (syncRoomSnap).
  useCyberspace.subscribe((s, prev) => {
    if (s.cursor === prev.cursor && s.placeAim === prev.placeAim && s.plane === prev.plane && s.anchorPlane === prev.anchorPlane && s.focus === prev.focus && s.identity.pubkey === prev.identity.pubkey) return
    if (useShards.getState().pending) useShards.getState().syncRoomSnap()
  })
  // Stored rows changed under this list: the move finished, or another tab wrote.
  onHiddenChange(() => {
    useShards.setState({ mine: loadMine(useCyberspace.getState().identity.pubkey) })
  })
  // In local mode, the other tab's word is a storage event.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e: StorageEvent) => { if (e.key?.startsWith('onosendai:deployments')) reloadLocalView() })
  }
}
followIdentity()

// A split build's pieces open with the key of the bag its parent was read from.
useShards.subscribe((s, prev) => {
  if (s.mine !== prev.mine || s.discovered !== prev.discovered) notePiecesOf(s)
})
notePiecesOf(useShards.getState())

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __shards?: unknown }).__shards = useShards
}

// OUTSIDE on the ROOM card leaves one placement out (R2): whatever is
// lined up next asks again. A chest being placed and then filled is one placement,
// and so is anything edited in place (`edit`: a fade, a look, a chest's spot):
// a new FADE inside a room used to put the room back ON, and the room's height
// over the one chosen (owner, 2026-11-29).
useShards.subscribe((s, prev) => {
  if (s.pending === prev.pending || editingPending || (s.deployLeaveOut.length === 0 && !s.deploySealMove)) return
  // The copy lined up again after a placement keeps IN ROOM or OUTSIDE as it was (the deploy cards, owner 2026-11-30).
  if (s.pending !== null && s.pending === s.placedLast?.pending) return
  if (s.pending?.type === 'chest' && prev.pending?.type === 'chest') return
  useShards.setState({ deployLeaveOut: [], deploySealMove: false })
})

// The room a placement joins follows what it depends on here: what is lined
// up, your doors, the X, and ROOM HEIGHT. The cursor's side is followIdentity's.
useShards.subscribe((s, prev) => {
  if (s.pending === prev.pending && s.mine === prev.mine && s.deployHeight === prev.deployHeight && s.deploySealMove === prev.deploySealMove && s.deployLeaveOut === prev.deployLeaveOut && s.deployDoorHeight === prev.deployDoorHeight && s.deployRoomSnap === prev.deployRoomSnap && s.deployStatus === prev.deployStatus) return
  s.syncRoomSnap()
})

// The tour builds nothing (store/tourBuilds.ts): a deploy lined up while it runs, from wherever it came (the
// workshop's DEPLOY, the inventory's PLACE, a chest's AIM, SEED), stands down at once, before anything is signed.
useShards.subscribe((s) => {
  if (!tourBuildsNothing() || s.pending === null || s.deployStatus === 'working') return
  s.cancelDeploy()
})
