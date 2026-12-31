/**
 * terrainShare.ts - TERRAIN's blocks shared with everyone (DECK-0009).
 *
 * WRITING. This device's changes to a chunk are published as its block
 * layer (kind 33339), signed by this device's builder key
 * (lib/terrain/builderKey.ts) so no signer is ever asked, sealed with the
 * chunk's region key, with only the DECK's public tags (lib/terrain/
 * blockLayer.ts), and the identity's Crew (co-builders) written into every
 * layer. Only to the canonical relay, wss://relay.onosendai.tech, and only:
 *
 * - while LIVE. LOCAL never publishes a layer, as LOCAL never publishes a
 *   move; what waits goes out on the next turn to LIVE (§5.7);
 * - once the movement action naming the builder key is on the canonical
 *   relay;
 * - at the DECK's moments (§5.7): when you leave the chunk by more than 4
 *   blocks, after 15 seconds without a change alone or 3 seconds with
 *   someone near, at 200 waiting changes alone or 50 with someone near, and
 *   when TERRAIN closes;
 * - paced for the relay (3 a second per connection for events replaceable
 *   by d, bags included): one layer per 500 ms, a rate-limit refusal tried
 *   again after a growing wait.
 *
 * Chunks built before sharing existed go out only when next changed (the
 * owner's ruling A). Retiring this device's key voids every layer it signed,
 * so once the new key is named this device publishes its blocks again under
 * it; changing the Crew publishes them again with the new list.
 *
 * The bag says where that stands: saved on this device, sharing, shared.
 *
 * READING. In every mode (HOP, WALK, TERRAIN), LIVE or LOCAL, while the scene
 * draws blocks (as shards are read while the app shows them), other builders' layers for the chunks round where you stand (the
 * ring the field draws, READ_RING) are read from the canonical relay, checked by §6.1
 * (lib/terrain/layerReader.ts: a retired or unnamed builder key drops its
 * layers), mutes removed, and stacked (§7, the Stack): each cell shows the
 * highest-ranked layer that changed it, else the surveyed ground. The home
 * owner inside their home first, then you (this device's own blocks), then
 * whom you follow, then everyone else, the newest first in each; a layer's
 * co-builders count at its author's rank in the cells the author changed.
 *
 * THE GROUND'S REVISION (DECK-0009 §3.10, §7.5). Each layer's surveyed plane
 * is read against the ground of the revision it names (2, 3, 4 or 5), and what a
 * cell nobody changed shows is the ground at the base revision: the first
 * counted survey by rank, then by its `surveyed` date. Every plane this
 * device writes names its chunk's own revision (the slot's) and the date
 * of its first survey, carried forward; a layer started from the author's
 * other keys (§5.6) names the author's own earliest claim among them.
 *
 * OPEN GROUND (DECK-0009 §3.10a, cyberspace #130). A plane with `ground` 0
 * is developed: it is read, ranked and dated as a survey, and where it comes
 * first the base is every cell empty. This release writes it too: a chunk
 * this device developed (store/useTerrain.ts develop) is published as a
 * diff over open ground, and the signing guard lets a NEW develop out only
 * with the develop action's grant (the device's develop record:
 * ShareHost.field developedAt). A develop an earlier build rewrote as a
 * survey of the same date is published again as the develop, its cells
 * explicit (§3.10a, "Shipping it"). A plane of this author's at a ground it
 * does not implement is carried unchanged when the twin plane is written,
 * and never rewritten: changes there are refused (planeLocked) and a publish
 * that would rebuild it holds (NEWER_NEEDED).
 */

import { NO_BROADCAST, holdingBroadcast, withNoBroadcast } from '../lib/noBroadcast'
import { swarmHeld } from '../lib/swarm/swarmGrant'
import { create } from 'zustand'
import { CELLS, chunkKey, chunkOf, parseChunkKey, type ChunkBase } from '../lib/terrain/coords'
import { ahead, fullOffsets } from '../terrain/ahead'
import { fieldRing } from '../terrain/fieldRing'
import { regionKeyAt, encryptForRegion } from '../lib/shardCrypto'
import { reachDistance } from '../lib/terrain/world'
import {
  LAYER_KIND, LAYER_MAX_BYTES, COBUILDERS_MAX, assertOpenGroundCarried, baseRevision, firstClaim, carriedPlane, changesOf, countedLayers, decodePlane, emptiedPlaintext, freeTextWithinBounds, groundsNeeded, inHome, layerShape, layerTags,
  nextPlaintext, parsePlaintext, planeGround, planeWritable, plaintextJson, plaintextWritable, resolveStack, serializedBytes, startFrom, surveyedToWrite, surveysOf, withinRank,
  type DecodedPlane, type DevelopGrant, type GroundAt, type LayerPlaintext, type PlaneChanges, type PlaneObject, type StackLayer, type StackView, type SurveyEntry,
} from '../lib/terrain/blockLayer'
import { OPEN_GROUND, isBaseGround, isGroundRevision, readSurveyed, type BaseGround, type GroundRevision } from '../lib/terrain/groundRevision'
import { readLayer, type KeyStatus } from '../lib/terrain/layerReader'
import { layerFirstUse, type KeyHints } from '../lib/terrain/builderStatus'
import { builderKnown, deviceKeys, ensureBuilderKey, namedKey, noteFound, noteNamedAt, noteRenameClear, noteVoidOnRelay, onBuilderChange, oweRename, readBuilder, renameCandidate, rereadBuilder, renameOwed, retireStored, waitingIds, builderRecord } from '../lib/terrain/builderKey'
import { NAMING_INDEX_TAG, onActionSigned } from '../lib/terrain/builderTags'
import { putMany, request } from '../lib/idb'
import { localSigner } from '../lib/signers'
import { isRateLimited } from '../lib/rateLimit'
import { META } from '../lib/terrain/terrainDb'
import { keepsTaken, KNEW_NOT, keptShare, mergeRow, noteEdit, owedList, owedRowKey, shareRowKey, type CellEdit, type KeptShare, type Owed, type Taken } from '../lib/terrain/chunkStore'
import type { CachedVerdict, ChunkWrite, LayerCacheLike, Verdict } from '../lib/terrain/layerCache'
import { chunkCacheRecord } from '../lib/terrain/chunkCacheStats'
import type { NostrEvent } from '../lib/events'
import type { Position } from '../lib/space'
import type { Filter } from 'nostr-tools/filter'

/** How far you leave a chunk, in blocks past its walls, before its waiting changes are published. */
export const LEAVE_BLOCKS = 4
/** Quiet before publishing, alone and with someone near (ms). */
export const IDLE_ALONE_MS = 15_000
export const IDLE_NEAR_MS = 3_000
/** Waiting changes that publish at once, alone and with someone near. */
export const BATCH_ALONE = 200
export const BATCH_NEAR = 50
/** How soon a publish that could not go is tried again (ms). */
export const RETRY_MS = 20_000
/** How often the layers round you are read again, in any mode (ms). */
export const READ_EVERY_MS = 12_000
/** How near someone must be, in gibsons, to count as building with you. */
export const NEAR_GIBSONS = 64
/** A fixed content for every layer: it says nothing about the place (§5.1). */
export const LAYER_CONTENT = ''
/** How long a builder key's status read from the relay is trusted (ms): a retirement since must count. */
export const STATUS_FRESH_MS = 60_000
/** How long a key whose status could not be read waits before it is asked again (ms). */
export const UNKNOWN_FRESH_MS = 30_000
/** Layers opened for their survey dates (a builder key's first use, firstUseHints) in one chunk's read at most, and for one key at most: a flood of layers under throwaway keys opens a few, never all. */
export const FIRST_USE_OPENS = 8
/**
 * How far before the last read a read for what changed asks (s, `since`): a writer's clock a little behind, a relay
 * that stores an event a while after it was made. Anything older still is found by the next full read (FULL_EVERY_S).
 */
export const SINCE_OVERLAP_S = 600
/**
 * How often a chunk's layers are read in full rather than for what changed (s). A full answer is the relay's whole
 * set: a kept layer it no longer holds (deleted, expired, or backdated past `since`) leaves, as on a fresh load.
 */
export const FULL_EVERY_S = 3600
/** The most events the canonical relay sends for one filter: an answer this long may have left some out, so it removes nothing and is read in full again. */
export const READ_CAP = 500
/** A builder key's verdict kept on the device draws its layers at once for this long after it was decided (ms); each is asked again of the relay as ever. */
export const VERDICT_MAX_AGE_MS = 30 * 24 * 3600_000
/** A verdict decided again the same is written again only this often (ms). */
export const VERDICT_REWRITE_MS = 10 * 60_000
/** A chunk's read and visit times are written again only this often when nothing else changed (s, ms). */
export const READ_REWRITE_S = 300
export const VISIT_REWRITE_MS = 10 * 60_000
/** How long a relay read waits for the device's copy (for its last read times) before it reads in full (ms). The draw from the copy waits as long as it takes. */
export const CACHE_LOAD_WAIT_MS = 1500
/** Lookup ids the session keeps times and loads for, at most (the oldest go first). */
export const SESSION_IDS_MAX = 4000

// ---------------------------------------------------------------------------------------------------------------
// What this module needs from the world, swapped out in tests.

export interface ShareDeps {
  /** LIVE for the identity on screen. */
  live: () => boolean
  /** The identity on screen. */
  me: () => string
  /** Publish to the canonical relay alone. */
  publish: (ev: NostrEvent) => Promise<{ ok: boolean; reason?: string }>
  /** Read from the canonical relay alone. */
  query: (filter: Filter) => Promise<NostrEvent[]>
  /**
   * What an author's movement actions say of some of their builder keys
   * (named, retired, unnamed; unknown when they cannot be read), with where
   * each was in use (`hints`, unix s: lib/terrain/builderStatus.ts
   * layerFirstUse), so a naming too far back for the pages is found. The
   * hints are a function, called only when the lookup looks near first use
   * (KeyHints). `skipped` is filled with the keys the lookup had no room to
   * look for there (KeyStatusMore `skipped`): asked again on the next read.
   */
  keyStatus: (author: string, keys: string[], hints?: KeyHints, skipped?: Set<string>) => Promise<Map<string, KeyStatus>>
  /** A chunk's ground at a revision (DECK-0009 §3.10). */
  ground: (base: ChunkBase, revision: GroundRevision) => Promise<Uint8Array>
  muted: () => ReadonlySet<string>
  /** Whom `me` follows, newest contact list. */
  follows: (me: string) => Promise<string[]>
  /** Someone is building near you now. */
  othersNear: () => boolean
  verify: (ev: NostrEvent) => boolean
  now: () => number
  /**
   * The device's copy of others' layers (lib/terrain/layerCache.ts), per identity: drawn from at once as chunks come
   * into the ring, written after each relay read. None (tests, a browser without IndexedDB): the relay alone, as before.
   */
  cache?: LayerCacheLike | null
  /** Those of `events` that are authentic, checked off the page where it can (lib/sigCheck.ts keepAuthentic); `verify` one by one when not given. */
  verifyMany?: (events: NostrEvent[]) => Promise<NostrEvent[]>
}

let deps: ShareDeps | null = null
let defaults: (() => ShareDeps) | null = null

/** The real deps' maker (store/terrainShareLive.ts registers it, so tests never load the network). */
export function setDefaultShareDeps(make: () => ShareDeps): void {
  defaults = make
}

/** For tests: replace what this module talks to (null puts the real one back). */
export function setShareDeps(next: Partial<ShareDeps> | null): void {
  deps = next === null ? null : { ...current(), ...next }
}

function current(): ShareDeps {
  if (deps) return deps
  if (!defaults) throw new Error('terrainShare has no deps')
  deps = defaults()
  return deps
}

// ---------------------------------------------------------------------------------------------------------------
// The field this shares: what store/useTerrain.ts hands over.

export interface ShareSlot {
  base: ChunkBase
  key: string
  /** The generated ground, once generated: the chunk's own revision's (yours where you surveyed; the base you are shown where not). */
  generated: Uint8Array | null
  /** The ground `generated` is (2 when not said): a revision, or open ground (0, every cell empty) where your claim is a develop. */
  revision?: BaseGround
  /** Your own blocks: the ground with your layer and log over it; null where you have not surveyed. */
  own?: Uint8Array | null
}

export interface ShareHost {
  /** The identity whose field is open, its plane and its db, or null. */
  field: () => {
    owner: string; plane: number; db: IDBDatabase | null; slot: (key: string) => ShareSlot | null; surveyed: (key: string) => boolean
    /** When this device first surveyed a chunk (Unix seconds), if it did: the date its view and its first layer there both name. */
    surveyedAt?: (key: string) => number | undefined
    /**
     * When this device developed a chunk (Unix seconds), if it did: its develop record, which only the develop action and a first claim on a
     * plot (§3.10a rule 2) write. The grant the signing guard needs for a new develop, and how a develop an earlier build rewrote is found.
     */
    developedAt?: (key: string) => number | undefined
    /** Done once what the device keeps is read, or storage turned out not to open (`db` null then). Never rejects. */
    ready?: Promise<void>
  } | null
  /** Where you stand: the walk's gibson, else your head. */
  head: () => Position
  /** Where a third-person camera looks, when far from you (terrain/lookCentre.ts), or null: others' layers round it are drawn from the device (drawLook). */
  look?: () => Position | null
  /** TERRAIN is open. */
  active: () => boolean
  /** Fold a chunk's log into its layer on the device (before it is published), other tabs' changes with it. Resolves to its count of changes as folded (chunkStore.ts KeptShare `n`), where it is stored. */
  fold: (key: string) => Promise<number | undefined | void>
  /**
   * Whether what this device keeps of a chunk is in its blocks here, read again if it was not: no layer goes out before,
   * or it would take the place of the one published with those blocks in it. 'newer': this build cannot read them.
   */
  read?: (key: string) => Promise<'yes' | 'no' | 'newer'>
  /** A chunk's drawn blocks changed: draw it again (and load it, when it is not). */
  redisplay: (key: string) => void
  /** Take these cells (cell to value) as your own in a chunk, kept on the device: another key's blocks a new key started from (§5.6). */
  adopt: (owner: string, key: string, cells: ReadonlyMap<number, number>) => Promise<void>
  /** Blocks mined earlier that turned out to be yours (settleOwed), into the bag: kind to count. */
  give?: (owner: string, blocks: ReadonlyMap<number, number>) => void
  /** The changes in a chunk that storage has not taken yet, in the order they were made. */
  unstored?: (key: string) => readonly CellEdit[]
  /**
   * Your blocks in a chunk move to another revision's ground, kept on the
   * device: a layer started from your other keys' layers (§5.6) named their
   * base revision. Cells you never changed take the new ground; `changed`
   * are the cells you changed, kept as they are.
   */
  rebase: (owner: string, key: string, revision: BaseGround, surveyed: number, changed: ReadonlySet<number>) => Promise<void>
}

let host: ShareHost | null = null

/** store/useTerrain.ts connects the field here. */
export function connectShareHost(h: ShareHost | null): void {
  host = h
}

// ---------------------------------------------------------------------------------------------------------------
// The bag's line, and the Crew.

export type ShareState = 'saved' | 'sharing' | 'shared'

export interface ShareView {
  state: ShareState
  /** Plain words for the bag. */
  words: string
  /** Your Crew: who can build on yours (pubkeys). */
  crew: string[]
  /** Builders whose layers you have read that list you: you build on theirs. */
  crewOf: string[]
  /**
   * The identity whose blocks wait on this device, LIVE, only because this
   * device's builder key is not named on the relay yet (no move carrying its
   * `builder` tag has landed); null otherwise. The CHAIN chip says so
   * (hud/ChainExplorer.tsx unpublishedOf; owner item 24, 2026-12-07).
   */
  unnamed: string | null
}

export const useShare = create<ShareView>(() => ({ state: 'saved', words: 'Saved on this device.', crew: [], crewOf: [], unnamed: null }))

// ---------------------------------------------------------------------------------------------------------------
// Per chunk, kept on the device beside its layer (the terrain database's meta store).

/**
 * What this device last published at a chunk's address: one layer holds
 * both twin planes (§2.2), so this is kept per address (the chunk's x, y,
 * z), shared by its two planes.
 */
export interface PublishedRow {
  /** The plaintext last published, or null before the first. */
  plaintext: string | null
  eventId: string | null
  /** The builder key that signed it. */
  builder: string | null
  createdAt: number
}

/** What waits in one chunk (one plane), with what was published at its address. */
export interface ShareRow extends PublishedRow {
  /** Changes made since it was published. */
  dirty: boolean
  /** Cells you set to their ground value over someone else's block or hole: written as changes (§5.4). */
  explicit: number[]
  /** Cells a new key took from your other keys' layers (§5.6) and you have not changed since: yours, as published. */
  carried: number[]
  /**
   * What this device took out of cells, as `[cell, value, Unix seconds]`: another device of yours may still say they hold
   * it, and that layer, written again before its device heard, gives none of them back (letGo). Forgotten once none says so.
   */
  taken: Taken[]
  /** What another device of yours was known to say of a cell when this one last changed it, as `[cell, value]`: a block it says beside that, this device wrote over unseen (letGo). */
  knew: Array<[cell: number, value: number]>
}

/** A chunk key without its plane: the address its layer and its twin's share. */
const addressOf = (key: string): string => key.slice(key.indexOf(':') + 1)
const rowKey = shareRowKey
const pubPrefix = (owner: string): string => `${owner}|layer|`
const pubKey = (owner: string, key: string): string => `${pubPrefix(owner)}${addressOf(key)}`
const crewKey = (owner: string): string => `${owner}|crew`
const emptyRow = (): ShareRow => ({ plaintext: null, eventId: null, builder: null, createdAt: 0, dirty: false, explicit: [], carried: [], taken: [], knew: [] })

/** Everyone else's counted layers in a chunk, and the Crew lists they carry. */
interface ChunkLayers {
  layers: StackLayer[]
}

/** What the Stack gave a chunk the last time it was drawn: which layer each cell shows, for the cursor's colour. */
interface ChunkView {
  layers: StackLayer[]
  from: Int32Array
  /** Each author's newest list here (§8). */
  lists: Map<string, readonly string[]>
  /** Whether the chunk is surveyed for you (§7.5): by your own layer, or someone else's counted one. */
  surveyed: boolean
  /** The revision of the ground it shows where nobody changed a cell (§7.5): open ground (0) where a develop comes first (§3.10a), or null when not surveyed. */
  baseRevision: BaseGround | null
}

interface Session {
  owner: string
  plane: number
  rows: Map<string, ShareRow>
  loading: Map<string, Promise<ShareRow>>
  /** Changes since the last publish, by chunk. */
  waiting: Map<string, number>
  others: Map<string, ChunkLayers>
  views: Map<string, ChunkView>
  /** The newest layer event per chunk lookup id and builder key. */
  seen: Map<string, Map<string, NostrEvent>>
  /** The key held at this identity's last change of keys; null before one is. */
  key: string | null
  crew: string[]
  /** A read of the Crew as kept, under way. */
  crewRead: Promise<void> | null
  /** The Crew as kept has been read. Until then `crew` holds only who was added since. */
  crewKept: boolean
  /** The count (CrewRow.v) of the list held here. */
  crewV: number
  /** Bumped by every Crew change and every retirement: a republish that began before one is not the last. */
  gen: number
  /** The Crew changed, or the key did: every published layer goes out again. */
  republish: boolean
  idle: ReturnType<typeof setTimeout> | null
  retry: ReturnType<typeof setTimeout> | null
  flushing: Promise<void> | null
  again: boolean
  failed: string | null
  readKey: string
  /** The chunk whose surroundings were last drawn from what this device kept (readNear). */
  drawnKey: string
  closed: boolean
  /** Its identity is being switched away from while it was LIVE: what waits goes out first, signed by its builder key (identityLeaving). */
  leaving: boolean
  /** Why each chunk's last publish held, until one goes out: the bag says it steadily, never "Sharing" between two retries. */
  held: Map<string, string>
  /**
   * Chunks changed while the tutorial held this identity's events from
   * broadcast: their next layer carries the tag too, even when it goes out
   * after the card is gone (a layer waits for 15 seconds idle, a retry, or
   * a newcomer's builder key to be named).
   */
  heldBack: Set<string>
  /** Chunks another tab of this device has changed and not shared yet, and when this one read that (Unix seconds). */
  unshared: Map<string, number>
  /** Chunks whose layers have been read from the relay at least once this session: DEVELOP waits for it (§3.10a rule 1). */
  read: Set<string>
  /**
   * Your other keys' claims per chunk, on this session's plane, read from their plaintexts whatever the ground (one set aside still
   * claims), with the key and event that made each; `ground` -1 for a layer of yours that could not be read yet (it may claim).
   */
  mineClaims: Map<string, MineClaim[]>
  /** Lookup ids asked of the device's copy this session (each once), and the read of each under way. */
  cacheLoads: Map<string, Promise<void>>
  /** Per lookup id: when the relay last answered for it (s), and in full (s). The next read asks only for what is newer (SINCE_OVERLAP_S). */
  readAt: Map<string, number>
  fullAt: Map<string, number>
  /** Per lookup id, when it was last in the ring round you (ms): the device's copy lets go of the longest ago first. */
  visited: Map<string, number>
  /** What the device's copy holds per lookup id, as last read or written: its event ids, and its times. */
  cached: Map<string, { ids: string; readAt: number; fullAt: number; visited: number }>
  /** Builder keys' verdicts as the device kept them, by `${author}|${key}`: for drawing at once only (cachedStatus). */
  verdicts: Map<string, CachedVerdict>
  /** Chunks stacked from a relay read this session: a draw from the device's copy never replaces one. */
  stacked: Set<string>
  /** Those of them where a layer of a key known to be yours could not be counted for now, the key not checked again yet: what your other devices say there is not known. */
  unsure: Set<string>
  /** When the relay was last asked for a chunk it answered for, this session (ms). */
  heardAt: Map<string, number>
  /** When each chunk came into the ring, until its blocks are first handed to the field (the diagnostics' time to first draw). */
  arrived: Map<string, number>
}

/** One of your other keys' claims at a chunk (Session.mineClaims). */
interface MineClaim {
  ground: number
  surveyed: number
  builder: string
  id: string
}

let session: Session | null = null
let reader: ReturnType<typeof setInterval> | null = null

/** How many scenes draw blocks now (scene/TerrainLayer.tsx): others' layers are read only while one does. */
let drawing = 0
let watchingTab = false

/** A scene that draws blocks came (true) or went (false): others' layers round you are read while one is there, in every mode. */
export function sceneDraws(on: boolean): void {
  drawing = Math.max(0, drawing + (on ? 1 : -1))
  if (on && !watchingTab && typeof document !== 'undefined') {
    watchingTab = true
    // Back to this tab (another identity's tab, another app): read at once, not at the next tick.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void readNear(true) })
  }
  if (on) void readNear(true)
  else if (drawing === 0 && reader) { clearInterval(reader); reader = null }
}

/** Others' layers round you read again every READ_EVERY_MS, in every mode, once anything has been read; and your builder tag asked after. */
function keepReading(): void {
  if (reader) return
  // Not while the tab is hidden: nothing is drawn; the first tick once it shows again reads.
  reader = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    if (sessionFor()) { void readNear(true); void confirmTags() }
  }, READ_EVERY_MS)
}
/**
 * Builder keys' status by `${author}|${key}`. `skip` marks a key the lookup had no room for: the read its lookup started
 * in, and when (ms); it is asked again on a later read once READ_EVERY_MS has passed (statusesOf).
 */
const statuses = new Map<string, { s: KeyStatus; at: number; skip?: { pass: number; at: number } }>()
/** The read of the chunks round you under way (readChunks), counted: a key a lookup had no room for waits for a later one. */
let readPass = 0
/**
 * Builder keys found valid this session, by `${author}|${key}`, asked first in every lookup: a lookup looks near first
 * use for the first keys while it has room, and throwaway keys claiming an author, however many layers they spread,
 * never go before a key the author named. Only the order: each is checked again as ever, and one found void leaves.
 * A key never named never enters (only a naming the author signed makes a key valid).
 */
const foundValid = new Set<string>()
/** Grounds asked for, by chunk key and revision, and the ones at hand (for a chunk drawn at once). */
const grounds = new Map<string, Promise<Uint8Array>>()
const groundsReady = new Map<string, Uint8Array>()
const keys = new Map<string, { key: Uint8Array; lookupId: string }>()
let followsOf: { me: string; list: string[] } | null = null

/** The follows as last read, the same object until they are read again (null before): a frame can ask whether they changed without allocating. */
export function followsSnapshot(): { me: string; list: string[] } | null {
  return followsOf
}

/** Whom `me` follows, as last read for the Stack (empty before the first read): blueprint prizes rank by it too (lib/blueprint/smashRun.ts). */
export function followsKnown(me: string): ReadonlySet<string> {
  return new Set(followsOf && followsOf.me === me ? followsOf.list : [])
}

function sessionFor(): Session | null {
  const f = host?.field()
  if (!f) return null
  if (!session || session.owner !== f.owner || session.plane !== f.plane) {
    if (session) closeSession(session)
    session = {
      owner: f.owner, plane: f.plane, rows: new Map(), loading: new Map(), waiting: new Map(), others: new Map(), views: new Map(), seen: new Map(),
      key: builderRecord(f.owner)?.current ?? null, crew: [], crewRead: null, crewKept: false, crewV: 0, gen: 0, republish: false, idle: null, retry: null, flushing: null, again: false, failed: null, readKey: '', drawnKey: '', closed: false, leaving: false,
      held: new Map(), heldBack: new Set(), unshared: new Map(), read: new Set(), mineClaims: new Map(),
      cacheLoads: new Map(), readAt: new Map(), fullAt: new Map(), visited: new Map(), cached: new Map(), verdicts: new Map(), stacked: new Set(), unsure: new Set(), heardAt: new Map(), arrived: new Map(),
    }
    // Another identity (or plane): its own Crew, read from the device, never the one before's.
    useShare.setState({ crew: [], crewOf: [], unnamed: null })
    void loadCrew(session)
  }
  return session
}

function closeSession(s: Session): void {
  s.closed = true
  if (s.crewKept) crewHeld.set(s.owner, { list: s.crew, v: s.crewV, republish: s.republish })
  if (s.idle) clearTimeout(s.idle)
  if (s.retry) clearTimeout(s.retry)
}

/** For tests: forget everything held. */
export function resetShare(): void {
  // The device's copy lets go of its database too: the next use opens whatever IndexedDB is there now (each test brings its own).
  deps?.cache?.forget?.()
  if (session) closeSession(session)
  session = null
  crewHeld.clear()
  crewUnsaved.clear()
  if (reader) clearInterval(reader)
  reader = null
  drawing = 0
  statuses.clear()
  renameCheckedAt.clear()
  if (reclearing) clearTimeout(reclearing)
  reclearing = null
  if (keyAgain) clearTimeout(keyAgain)
  keyAgain = null
  retiring = null
  foundValid.clear()
  grounds.clear()
  groundsReady.clear()
  planeMemo.clear()
  keys.clear()
  followsOf = null
  hinted.clear()
  lastRead = 0
  nextSendAt = 0
  useShare.setState({ state: 'saved', words: 'Saved on this device.', crew: [], crewOf: [], unnamed: null })
}

/** The chunk's h5 region key and lookup id (DECK-0009 §2.2), the same for both planes. */
export function chunkRegionKey(base: ChunkBase): { key: Uint8Array; lookupId: string } {
  const k = `${base.x}:${base.y}:${base.z}`
  let v = keys.get(k)
  // Kept at the end while used: the ones let go are those used longest ago.
  if (v) { keys.delete(k); keys.set(k, v) }
  if (!v) {
    const rk = regionKeyAt(base, 5, 5)
    v = { key: rk.key, lookupId: rk.lookupId }
    keys.set(k, v)
    // Room for the chunks round you and round the look centre (terrain/lookCentre.ts), up to 245 each with the field's
    // ring at its widest (terrain/fieldRing.ts), and the ones just passed: a key worked out again costs a hash.
    while (keys.size > 2048) keys.delete(keys.keys().next().value as string)
  }
  return v
}

/** How long (ms) the keys of chunks newly come to are worked out for before the rest waits for the next turn (warmKeys). */
const WARM_MS = 2
/**
 * The keys of these chunks worked out ahead of use, a few at a time while the field leans ahead (terrain/ahead.ts): each
 * new one is a hash, and flying comes to dozens at once, which was a frame lost at every chunk crossed. Else nothing:
 * whoever asks for a key first works it out, as ever.
 */
async function warmKeys(s: Session, bases: readonly ChunkBase[]): Promise<void> {
  if (!ahead.on) return
  let t0 = performance.now()
  for (const b of bases) {
    if (keys.has(`${b.x}:${b.y}:${b.z}`)) continue
    if (performance.now() - t0 >= WARM_MS) {
      await new Promise<void>((r) => setTimeout(r, 12))
      if (s.closed) return
      t0 = performance.now()
    }
    chunkRegionKey(b)
  }
}

const groundKey = (key: string, revision: GroundRevision): string => `${key}|${revision}`

/** A chunk's ground at a revision, made once and kept for a while. */
function groundOf(base: ChunkBase, revision: GroundRevision): Promise<Uint8Array> {
  const k = groundKey(chunkKey(base), revision)
  let g = grounds.get(k)
  if (!g) {
    const made = current().ground(base, revision)
    g = made
    grounds.set(k, made)
    made.then((v) => {
      if (grounds.get(k) !== made) return
      groundsReady.set(k, v)
      while (groundsReady.size > 64) groundsReady.delete(groundsReady.keys().next().value as string)
    }, () => grounds.delete(k))
    while (grounds.size > 64) { const old = grounds.keys().next().value as string; grounds.delete(old); groundsReady.delete(old) }
  }
  return g
}

/** The grounds these plaintexts' planes are read against, and `extra` ones, at hand together. */
async function groundsFor(base: ChunkBase, plaintexts: ReadonlyArray<LayerPlaintext | null>, extra: ReadonlyArray<[0 | 1, BaseGround]> = []): Promise<GroundAt> {
  const want = new Map<string, [0 | 1, GroundRevision]>()
  for (const p of plaintexts) if (p) for (const [plane, r] of groundsNeeded(p)) want.set(`${plane}|${r}`, [plane, r])
  // Open ground is made by nobody: every cell empty (§3.10a).
  for (const [plane, r] of extra) if (isGroundRevision(r)) want.set(`${plane}|${r}`, [plane, r])
  const got = new Map<string, Uint8Array>()
  for (const [k, [plane, r]] of want) got.set(k, await groundOf({ ...base, plane }, r))
  return (plane, r) => got.get(`${plane}|${r}`) ?? null
}

// ---------------------------------------------------------------------------------------------------------------
// The rows.

function db(): IDBDatabase | null {
  return host?.field()?.db ?? null
}

/** A chunk's row, read from the device once. `wait` false: changes kept in it do not wait to be published (prepareChunk). */
/** The two rows kept for a chunk: what waits (this plane's), and what was published at its address. */
async function readRow(d: IDBDatabase, owner: string, key: string): Promise<[KeptShare, PublishedRow]> {
  const store = d.transaction([META], 'readonly').objectStore(META)
  const [mine, pub] = await Promise.all([
    request(store.get(rowKey(owner, key))) as Promise<{ value?: unknown } | undefined>,
    request(store.get(pubKey(owner, key))) as Promise<{ value?: Partial<PublishedRow> } | undefined>,
  ])
  return [keptShare(mine?.value), pickPublished(pub?.value)]
}

/** What this tab holds of a kept share row: all but its count of changes. */
const shareOf = (v: unknown): Omit<KeptShare, 'n'> => { const { n: _, ...row } = keptShare(v); return row }

async function rowOf(s: Session, key: string, wait = true): Promise<ShareRow> {
  const have = s.rows.get(key)
  if (have) return have
  let p = s.loading.get(key)
  if (!p) {
    p = (async () => {
      const d = db()
      let row = emptyRow()
      if (d) {
        try {
          const store = d.transaction([META], 'readonly').objectStore(META)
          const [mine, pub] = await Promise.all([
            request(store.get(rowKey(s.owner, key))) as Promise<{ value?: Partial<ShareRow> } | undefined>,
            request(store.get(pubKey(s.owner, key))) as Promise<{ value?: Partial<PublishedRow> } | undefined>,
          ])
          row = { ...emptyRow(), ...shareOf(mine?.value), ...pickPublished(pub?.value) }
        } catch { /* a fresh row */ }
      }
      // Chunks built before sharing existed are not published on their own: the first change made in one shares it (ruling A).
      s.rows.set(key, row)
      if (wait && row.dirty && !s.waiting.has(key)) s.waiting.set(key, 1)
      return row
    })()
    s.loading.set(key, p)
  }
  return p
}

/**
 * A chunk's row with what this device last published at its address read
 * again from the device, right before a publish: another tab of this device
 * (an earlier or a later build) may have published there since this one read
 * it, and a publish built on the older version would undo that one. The
 * newer of the two is kept (by created_at).
 */
async function freshRow(s: Session, key: string): Promise<ShareRow> {
  const row = await rowOf(s, key)
  // Not read: what was published here is not known, and a version made without it would undo it.
  if (!(await rereadRow(key)) && db()) throw new Held('Sharing again soon.')
  return s.rows.get(key) ?? row
}

function pickPublished(v: Partial<PublishedRow> | undefined): PublishedRow {
  return { plaintext: v?.plaintext ?? null, eventId: v?.eventId ?? null, builder: v?.builder ?? null, createdAt: typeof v?.createdAt === 'number' ? v.createdAt : 0 }
}

/**
 * A chunk's row in this tab, and what this tab changed in it into the stored one: other tabs of this device write there
 * too (chunkStore.ts mergeRow). `published`: the chunk's count of changes a version that just went out was made from.
 * Resolves to the cells it noted as taken that no tab had noted yet.
 */
function saveRow(s: Session, key: string, row: ShareRow, published?: number): Promise<readonly number[]> {
  const was = s.rows.get(key) ?? emptyRow()
  s.rows.set(key, row)
  const d = db()
  if (!d || s.closed) return Promise.resolve([])
  return mergeRow(d, s.owner, key, was, row, { key: pubKey(s.owner, key), row: pickPublished(row) }, published).then((now) => {
    // Another tab of this device changed the chunk since this version took it, or sent a version beside this one: it goes out again.
    if (published === undefined || !now.share.dirty || s.closed) return now.took
    const have = s.rows.get(key)
    if (have) s.rows.set(key, { ...have, ...(now.pub ?? {}), dirty: true })
    if (!s.waiting.has(key)) s.waiting.set(key, 1)
    arm(s)
    return now.took
  }).catch(() => [])
}

/**
 * Read a chunk's row before it is drawn. `schedule` false (a chunk drawn only because the camera looks there,
 * terrain/lookCentre.ts): its changes kept from before do not wait to be published from here; they do once the chunks
 * round you reach it.
 */
export async function prepareChunk(key: string, schedule = true): Promise<void> {
  const s = sessionFor()
  if (!s) return
  const row = await rowOf(s, key, schedule)
  // Changes kept from before (another visit, or a chunk let go while they waited) wait again now it is here.
  if (schedule && row.dirty && !s.waiting.has(key)) { s.waiting.set(key, 1); arm(s); say(s) }
}

// ---------------------------------------------------------------------------------------------------------------
// The Crew: one list per identity, written into every layer this device publishes.

const HEX64 = /^[0-9a-f]{64}$/

/** Once the device's storage is open, or turned out not to open: a field made meanwhile (a hop far away) is waited for too. */
async function storageAnswered(): Promise<void> {
  for (let ready = host?.field()?.ready; ready;) {
    await ready
    const now = host?.field()?.ready
    if (now === ready) return
    ready = now
  }
}

/** The Crew as kept, read once storage is open. Not read (no storage, or the read failed): asked again the next time, never taken for an empty Crew. */
async function loadCrew(s: Session): Promise<void> {
  // Read, and storage open: nothing to wait for.
  if (s.crewKept && db()) return
  await storageAnswered()
  if (s.crewKept || s.closed) return
  s.crewRead ??= readCrew(s).finally(() => { s.crewRead = null })
  await s.crewRead
}

type CrewChange = [pubkey: string, added: boolean]

/**
 * The Crew's row as kept: its list (null when there is none), whether every layer still has to go out again, and its
 * count, one more at each write (0 for a row without one, which a build from before the count wrote).
 */
interface CrewRow { list: string[] | null; republish: boolean; v: number }
function crewRow(row: unknown): CrewRow {
  const v = (row as { value?: { list?: unknown; republish?: unknown; v?: unknown } } | undefined)?.value
  const list = Array.isArray(v?.list) ? (v!.list as unknown[]).filter((p): p is string => typeof p === 'string' && HEX64.test(p)).slice(0, COBUILDERS_MAX) : null
  return { list, republish: v?.republish === true, v: typeof v?.v === 'number' && v.v > 0 ? v.v : 0 }
}

/** The Crew this page last held, by identity, once read: what a field opened later in the same visit starts from. */
const crewHeld = new Map<string, { list: string[]; v: number; republish: boolean }>()

/**
 * Whom you added (true) or took off (false) here, not stored yet, by identity: done to the list as kept, never the whole
 * list written over it. A field opened later in the same visit goes on with it.
 */
const crewUnsaved = new Map<string, CrewChange[]>()
const unsavedOf = (s: Session): CrewChange[] => crewUnsaved.get(s.owner) ?? []

/**
 * Whether a row is a change of the Crew made in another tab since `held`: written by a build that reads before it writes,
 * after what is held. A row that is missing (storage cleared, a new database), or without a count, takes nobody off: the
 * list held stays, and is written back.
 */
function crewNewer(at: CrewRow, held: { v: number }): at is CrewRow & { list: string[] } {
  return at.list !== null && at.v > 0 && at.v >= held.v
}

/** A list with changes done to it: whoever is added comes last. */
function crewAfter(list: readonly string[], changes: readonly CrewChange[]): string[] {
  let out = [...list]
  for (const [p, added] of changes) {
    if (!added) out = out.filter((x) => x !== p)
    else if (!out.includes(p) && out.length < COBUILDERS_MAX) out.push(p)
  }
  return out
}

const sameCrew = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((p, i) => p === b[i])

/**
 * The list as kept, as another tab of this device may have left it, is this tab's. True when it is another: what went out
 * from here with the one before goes out again.
 */
function takeCrew(s: Session, list: string[]): boolean {
  if (sameCrew(list, s.crew)) return false
  s.crew = list
  s.republish = true
  s.gen++
  if (s === session) {
    useShare.setState({ crew: [...list] })
    redrawAll(s)
  }
  return true
}

async function readCrew(s: Session): Promise<void> {
  const d = db()
  if (!d) return
  try {
    const at = crewRow(await request(d.transaction([META], 'readonly').objectStore(META).get(crewKey(s.owner))))
    // The first read of a visit takes what is there; a later field's only what is newer than what this page held.
    const held = crewHeld.get(s.owner)
    const list = !held || crewNewer(at, held) ? at.list ?? [] : held.list
    // Whoever was added while it could not be read comes after those kept.
    const changes = unsavedOf(s)
    s.crew = crewAfter(list, changes)
    s.crewV = Math.max(at.v, held?.v ?? 0)
    // That what was sent goes out again may not have been stored either.
    s.republish = s.republish || at.republish || !!held?.republish || changes.length > 0
    s.crewKept = true
    if (changes.length || !sameCrew(s.crew, at.list ?? []) || s.republish !== at.republish) void saveCrew(s)
    else if (s === session) useShare.setState({ crew: [...s.crew] })
    // Drawn before it was read: your Crew's blocks among yours again.
    if (list.length && s === session) redrawAll(s)
  } catch { /* asked again the next time */ }
}

/** The Crew as kept, read again: another tab of this device may have changed it. A read that fails changes nothing, nor does a row that is no change (crewNewer): the list held is written back. */
async function rereadCrew(s: Session): Promise<void> {
  const d = db()
  if (!d || !s.crewKept || s.closed) return
  const gen = s.gen
  try {
    const at = crewRow(await request(d.transaction([META], 'readonly').objectStore(META).get(crewKey(s.owner))))
    if (s.gen !== gen || s.closed) return
    if (!crewNewer(at, { v: s.crewV })) { if (unsavedOf(s).length || !sameCrew(s.crew, at.list ?? [])) void saveCrew(s); return }
    s.crewV = at.v
    // And what was changed here and could not be stored is tried again.
    if (takeCrew(s, crewAfter(at.list, unsavedOf(s))) || unsavedOf(s).length) void saveCrew(s)
  } catch { /* as held */ }
}

/**
 * Store the Crew. In one step, so that tabs never write over each other's: the list as kept now is read, what was
 * changed here is done to it, and that is stored, and is this tab's from now on. `sent`: every layer went out with the
 * list held here, so nothing is owed any more, unless the list as kept is another by now.
 */
function saveCrew(s: Session, sent = false): Promise<void> {
  if (s === session) useShare.setState({ crew: [...s.crew] })
  const d = db()
  if (!d || !s.crewKept || s.closed) return Promise.resolve()
  return new Promise((resolve) => {
    try {
      const tx = d.transaction([META], 'readwrite')
      const store = tx.objectStore(META)
      const got = store.get(crewKey(s.owner))
      let done: readonly CrewChange[] = [], v = 0
      got.onsuccess = () => {
        const at = crewRow(got.result)
        done = [...unsavedOf(s)]
        const list = crewAfter(crewNewer(at, { v: s.crewV }) ? at.list : s.crew, done)
        takeCrew(s, list)
        v = Math.max(at.v, s.crewV) + 1
        store.put({ key: crewKey(s.owner), value: { list, republish: s.republish || (at.republish && !sent), v } })
      }
      // Counted only once stored: one that failed must not make this tab's list pass for newer than another's.
      tx.oncomplete = () => {
        s.crewV = Math.max(s.crewV, v)
        crewUnsaved.set(s.owner, unsavedOf(s).filter((c) => !done.includes(c)))
        resolve()
      }
      // Kept in memory, and tried again with the next change or before the next sharing (rereadCrew).
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch { resolve() }
  })
}

/** Add someone to your Crew: they can build on yours. Every layer you published goes out again with them in it. No signer is asked. */
export async function addCrew(pubkey: string): Promise<boolean> {
  const s = sessionFor()
  if (!s) return false
  await loadCrew(s)
  if (s.closed || !HEX64.test(pubkey) || pubkey === s.owner || s.crew.includes(pubkey) || s.crew.length >= COBUILDERS_MAX) return false
  changeCrew(s, [pubkey, true])
  return true
}

/** Take someone off your Crew: your layers go out again without them, and their edits drop back to their own rank. */
export async function removeCrew(pubkey: string): Promise<boolean> {
  const s = sessionFor()
  if (!s) return false
  await loadCrew(s)
  if (s.closed || !s.crew.includes(pubkey)) return false
  changeCrew(s, [pubkey, false])
  return true
}

function changeCrew(s: Session, change: CrewChange): void {
  crewUnsaved.set(s.owner, [...unsavedOf(s), change])
  s.crew = crewAfter(s.crew, [change])
  s.republish = true
  s.gen++
  void saveCrew(s)
  redrawAll(s)
  void flush('crew')
}

/** Whether someone is in your Crew. */
export function inCrew(pubkey: string): boolean {
  return useShare.getState().crew.includes(pubkey)
}

// ---------------------------------------------------------------------------------------------------------------
// Your view: the Stack, with this device's own blocks as your layer.

/** This device's own blocks as a layer of yours: the cells it changed (from its revision's ground, or explicitly at it), newest of all of yours. */
function ownLayer(me: string, own: Uint8Array, ground: Uint8Array, revision: BaseGround, surveyed: number, plane: 0 | 1, explicit: ReadonlySet<number>, cobuilders: readonly string[], createdAt: number): StackLayer {
  const values = Int32Array.from(own)
  const changed: number[] = []
  for (let c = 0; c < CELLS; c++) if (own[c] !== ground[c] || explicit.has(c)) changed.push(c)
  const pl: DecodedPlane = { plane, survey: true, ground: revision, surveyed, values, changed }
  return { id: '', author: me, builder: '', createdAt, cobuilders, planes: [pl] }
}

/**
 * What a chunk shows: the Stack over everyone's counted layers and this
 * device's own blocks (as yours), per cell the first candidate, else the
 * base: the ground at the base revision where the plane is surveyed (§7.5),
 * every cell empty where that is open ground (a develop came first,
 * §3.10a), open space where not surveyed. `ground` is the chunk's ground at
 * `revision` (your own blocks' revision where you hold any); `groundAt`
 * gives another revision's when the base is another, and `missing` names it
 * when it is not at hand yet (`ground` is drawn meanwhile). `ownLayer`, in
 * place of `own`, is your published layer as it is, for a plane of yours
 * this release does not rebuild (planeLocked). Also which layer each cell
 * shows.
 */
export function composeView(o: {
  ground: Uint8Array; revision?: BaseGround; groundAt?: (revision: GroundRevision) => Uint8Array | null; own: Uint8Array | null; ownSurveyed?: number
  explicit: ReadonlySet<number>; others: readonly StackLayer[]; plane: 0 | 1; view: StackView; myCrew: readonly string[]; mutes: ReadonlySet<string>; now: number; ownAt?: number
  ownLayer?: StackLayer | null
}): { blocks: Uint8Array; layers: StackLayer[]; from: Int32Array; surveyed: boolean; baseRevision: BaseGround | null; missing: GroundRevision | null } {
  const revision = o.revision ?? 2
  const counted = countedLayers(o.others, o.view, o.mutes, o.now)
  // Your own blocks count as yours, never held back by the clock or the cap; dated as published (now while changes wait), so a newer layer of another device of yours wins as §7.3 says.
  const ownAt = o.ownAt ?? o.now
  const layers = o.ownLayer ? [...counted, o.ownLayer]
    : o.own && o.view.me ? [...counted, ownLayer(o.view.me, o.own, o.ground, revision, o.ownSurveyed ?? ownAt, o.plane, o.explicit, o.myCrew, ownAt)] : counted
  const r = resolveStack(layers, o.plane, o.view)
  // Open ground: every cell nobody changed is empty, and no ground is made for it (§3.10a).
  const open = r.baseRevision === OPEN_GROUND
  const want: GroundRevision | null = r.baseRevision === null || r.baseRevision === OPEN_GROUND ? null : r.baseRevision
  const atBase = want === null || want === revision ? o.ground : o.groundAt?.(want) ?? null
  const base = atBase ?? o.ground
  const blocks = new Uint8Array(CELLS)
  for (let c = 0; c < CELLS; c++) {
    const v = r.values[c]
    blocks[c] = v >= 0 ? Math.min(v, 255) : r.surveyed && !open ? base[c] : 0
  }
  return { blocks, layers, from: r.from, surveyed: r.surveyed, baseRevision: r.baseRevision, missing: atBase ? null : want }
}

/** Whom a reader ranks where (§7): you, whom you follow, and who is home here. */
function stackView(me: string | null, base: ChunkBase): StackView {
  const follows = new Set(followsOf && followsOf.me === me ? followsOf.list : [])
  return { me, follows, home: (author) => inHome(author, base) }
}

/** Grounds being made for a chunk drawn before its base revision's ground was at hand: drawn again once it is. */
const awaitedGrounds = new Set<string>()

/**
 * The plane `surveyed` your own blocks stand at in the Stack: what your
 * published layer names for it, else when you surveyed it on this device,
 * else now.
 */
function ownSurveyedOf(s: Session, key: string, surveyedAt: number | undefined, now: number): number {
  return publishedPlaneOf(s, key)?.surveyed ?? surveyedAt ?? now
}

/**
 * What a session's published layer holds for a chunk's plane, read once per
 * version published (a layer can be 240 KB of text): the plaintext, the
 * plane object, and what it names when it surveys at a revision this client
 * makes (null for open ground or a ground set aside: publishedLockOf).
 */
const planeMemo = new Map<string, { text: string; createdAt: number; plain: LayerPlaintext | null; pl: PlaneObject | null; at: { revision: BaseGround; surveyed: number } | null }>()

function publishedOf(s: Session, key: string): { plain: LayerPlaintext | null; pl: PlaneObject | null; at: { revision: BaseGround; surveyed: number } | null } | null {
  const row = s.rows.get(key)
  if (!row?.plaintext) return null
  const k = `${s.owner}|${key}`
  const memo = planeMemo.get(k)
  if (memo && memo.text === row.plaintext && memo.createdAt === row.createdAt) return memo
  const plain = parsePlaintext(row.plaintext)
  const pl = plain?.planes.find((p) => p.plane === s.plane) ?? null
  const r = pl ? planeGround(pl) : null
  const at = pl && r !== null ? { revision: r, surveyed: readSurveyed(pl, row.createdAt) } : null
  const got = { text: row.plaintext, createdAt: row.createdAt, plain, pl, at }
  planeMemo.set(k, got)
  while (planeMemo.size > 160) planeMemo.delete(planeMemo.keys().next().value as string)
  return got
}

function publishedPlaneOf(s: Session, key: string): { revision: BaseGround; surveyed: number } | null {
  return publishedOf(s, key)?.at ?? null
}

/** Whether this device's published plane at a chunk is one this release may not rewrite (§3.10): at a ground it does not implement. */
function publishedLockOf(s: Session, key: string): boolean {
  const pl = publishedOf(s, key)?.pl
  return !!pl && !planeWritable(pl)
}

/**
 * Your published layer at a chunk as the Stack counts it, for a plane this
 * release does not rebuild (publishedLockOf): nothing for a plane at a
 * ground this client does not implement, which takes no part in the Stack
 * (§3.10).
 */
function lockedOwnLayer(s: Session, key: string): StackLayer | null {
  const got = publishedOf(s, key)
  const row = s.rows.get(key)
  if (!got?.pl || !got.plain || !row) return null
  const d = decodePlane(got.pl, null, row.createdAt)
  if (!d || d === 'aside') return null
  return { id: row.eventId ?? '', author: s.owner, builder: row.builder ?? '', createdAt: row.createdAt, cobuilders: got.plain.cobuilders, planes: [d] }
}

/**
 * The blocks a chunk shows you now (store/useTerrain.ts draws these):
 * `ground` is the chunk's ground at `revision` (your own blocks', where you
 * hold any), `surveyedAt` when you surveyed it here.
 */
export function viewOf(key: string, ground: Uint8Array, own: Uint8Array | null, revision: BaseGround = 2, surveyedAt?: number): Uint8Array {
  const s = sessionFor()
  const base = parseChunkKey(key)
  if (!s || !base) return own ? own.slice() : ground.slice()
  const d = current()
  const now = Math.floor(d.now() / 1000)
  // A plane of yours this release does not rebuild: your published layer as it is, never your blocks over a ground it does not name.
  const locked = publishedLockOf(s, key)
  const v = composeView({
    ground, revision, groundAt: (r) => groundsReady.get(groundKey(key, r)) ?? null, own: locked ? null : own, ownSurveyed: own && !locked ? ownSurveyedOf(s, key, surveyedAt, now) : undefined,
    ownLayer: locked ? lockedOwnLayer(s, key) : null,
    explicit: new Set(s.rows.get(key)?.explicit ?? []), others: s.others.get(key)?.layers ?? [], plane: s.plane as 0 | 1,
    view: stackView(d.me() || null, base), myCrew: s.crew, mutes: d.muted(), now,
    ownAt: (() => { const r = s.rows.get(key); return r && !r.dirty && r.createdAt ? Math.max(r.createdAt, s.unshared.get(key) ?? 0) : now })(),
  })
  // The base is another revision's ground, not made yet: drawn over this one meanwhile, and again once it is.
  if (v.missing !== null) {
    const gk = groundKey(key, v.missing)
    if (!awaitedGrounds.has(gk)) {
      awaitedGrounds.add(gk)
      void groundOf(base, v.missing).then(() => host?.redisplay(key), () => undefined).finally(() => awaitedGrounds.delete(gk))
    }
  }
  const newest = new Map<string, StackLayer>()
  for (const l of v.layers) { const n = newest.get(l.author); if (!n || withinRank(l, n) < 0) newest.set(l.author, l) }
  s.views.set(key, { layers: v.layers, from: v.from, lists: new Map([...newest].map(([a, l]) => [a, l.cobuilders])), surveyed: v.surveyed, baseRevision: v.baseRevision })
  while (s.views.size > 160) s.views.delete(s.views.keys().next().value as string)
  return v.blocks
}

/**
 * The base revision a chunk shows you (§7.5) as last drawn, your own blocks
 * counted: open ground (0) where a develop comes first (§3.10a); null when it
 * is not surveyed for you or not drawn yet.
 */
export function shownRevision(key: string): BaseGround | null {
  return sessionFor()?.views.get(key)?.baseRevision ?? null
}

/**
 * The counted surveys and develops of a chunk's plane in everyone else's
 * layers (§7.5, §3.10a), as far as has been read: inside a home, only a home
 * owner's.
 */
export function othersSurveys(key: string): SurveyEntry[] {
  const s = sessionFor()
  const base = parseChunkKey(key)
  const others = s?.others.get(key)?.layers
  if (!s || !base || !others?.length) return []
  const d = current()
  const view = stackView(d.me() || null, base)
  return surveysOf(countedLayers(others, view, d.muted(), Math.floor(d.now() / 1000)), s.plane as 0 | 1, view)
}

/**
 * The base revision of a chunk by everyone else's counted layers alone
 * (§7.5): the revision a first survey of yours there takes (§3.10), and the
 * ground a chunk you never surveyed is drawn over; open ground (0) where a
 * develop of theirs comes first (§3.10a), where a first claim of yours is a
 * develop (rule 2). Null when nobody else surveyed it, as far as has been
 * read.
 */
export function othersRevision(key: string): BaseGround | null {
  return baseRevision(othersSurveys(key))
}

/**
 * Whether your plane at a chunk is one this release must not change (§3.10):
 * your published layer there names a ground this client does not implement.
 * Your changes there are refused; a newer ONOSENDAI builds there.
 */
export function planeLocked(key: string): boolean {
  const s = sessionFor()
  return !!s && publishedLockOf(s, key)
}

/**
 * When the survey or develop that decides a chunk's base for you was made
 * (§7.5, §3.10a), in milliseconds, as last drawn, your own blocks counted:
 * for a plot, the develop that opened it. Null when not surveyed for you or
 * not drawn yet.
 */
export function baseClaimAt(key: string): number | null {
  const s = sessionFor()
  const v = s?.views.get(key)
  const base = parseChunkKey(key)
  if (!s || !v || !base) return null
  const first = firstClaim(surveysOf(v.layers, s.plane as 0 | 1, stackView(current().me() || null, base)))
  return first && first.surveyed > 0 ? first.surveyed * 1000 : null
}

/** Words for a change refused in a plane this release does not write (planeLocked, or a ground kept on this device it does not know). */
export const NEWER_NEEDED = 'Update ONOSENDAI to build here.'

/** What your published layer names for a chunk's plane, carried forward (§3.10): its revision and first survey's date; null before it surveyed there. */
export function publishedPlane(key: string): { revision: BaseGround; surveyed: number } | null {
  const s = sessionFor()
  return s ? publishedPlaneOf(s, key) : null
}

/**
 * Whether a cell of a chunk, as last drawn, shows the base (the ground at the
 * base revision) because no counted layer changed it, yours included. False
 * when the chunk has not been drawn.
 */
export function shownFromBase(key: string, cell: number): boolean {
  const v = sessionFor()?.views.get(key)
  return !!v && v.from[cell] < 0
}

/**
 * Which cells of a chunk, as last drawn, show the base: shownFromBase for the whole chunk at once (CLEAN SWEEP,
 * lib/feats/ground.ts groundLeft). Null when the chunk has not been drawn.
 */
export function baseShown(key: string): ((cell: number) => boolean) | null {
  const v = sessionFor()?.views.get(key)
  if (!v) return null
  const from = v.from
  return (cell) => from[cell] < 0
}

/**
 * Whether a chunk, as last read, holds a layer of yours from another device (or a key this device no longer uses):
 * what was dug there is partly that device's, which counts its own CLEAN SWEEP (store/useTerrain.ts noteSweptAlready).
 */
export function yourOthersHere(key: string): boolean {
  const s = sessionFor()
  return !!s && (s.others.get(key)?.layers ?? []).some((l) => l.author === s.owner)
}

/**
 * What your other devices' layers say of a chunk's cells, the newest that changed each: a value, or null where none
 * did. Only layers read from the relay and counted (stackChunk: signature checked, and their builder key named on this
 * identity's own signed chain), never one that only carries your name. `copyToo`: from the device's copy as well.
 */
function saidElsewhere(s: Session, key: string, copyToo = false): (cell: number) => number | null {
  const theirs = builderKnown(s.owner) && (copyToo || s.stacked.has(key)) ? (s.others.get(key)?.layers ?? []).filter((l) => l.author === s.owner).sort(withinRank) : []
  if (!theirs.length) return () => null
  const planes = theirs.map((l) => l.planes.find((p) => p.plane === s.plane)).filter((p): p is DecodedPlane => !!p)
  const sets = planes.map((p) => new Set(p.changed))
  return (cell) => { const i = sets.findIndex((x) => x.has(cell)); return i < 0 ? null : Math.min(planes[i].values[cell], 255) }
}

/**
 * Whether the block a cell shows, as last drawn, is one you placed on another device of yours: the layer it is drawn
 * from is yours, signed by a key that is not this device's (saidElsewhere). Someone else's block is theirs whichever
 * is on top, and while the relay has not been read here it is not known, so no.
 */
export function shownFromYourOtherDevice(key: string, cell: number): boolean {
  const s = sessionFor()
  return !!s && s.stacked.has(key) && drawnFromOther(s, key, cell)
}
function drawnFromOther(s: Session, key: string, cell: number): boolean {
  // Which keys are this device's is not known before its record is read: then no layer is told apart as another's.
  if (!builderKnown(s.owner)) return false
  const v = s.views.get(key)
  const l = v && v.from[cell] >= 0 ? v.layers[v.from[cell]] : null
  return !!l && l.author === s.owner && (s.others.get(key)?.layers.some((o) => o.id === l.id) ?? false)
}

/** The chunks something is owed in, read from the device once a session, and added to as it is stored (oweStored). */
const owedIn = new WeakMap<Session, Promise<Set<string>>>()
function owedChunks(s: Session): Promise<Set<string>> {
  let p = owedIn.get(s)
  if (!p) {
    const d = db(), from = owedRowKey(s.owner, '')
    // Storage has not opened: asked again once it has.
    if (!d) return Promise.resolve(new Set())
    p = request(d.transaction([META], 'readonly').objectStore(META).getAllKeys(IDBKeyRange.bound(from, `${from}~`))).then((ks) => new Set(ks.map((k) => String(k).slice(from.length))), () => new Set<string>())
    owedIn.set(s, p)
  }
  return p
}
/** Whether something is owed in a chunk as stored now, by any tab of this device. */
async function owesIn(s: Session, key: string): Promise<boolean> {
  const d = db()
  if (!d) return false
  return (await request(d.transaction([META], 'readonly').objectStore(META).getKey(owedRowKey(s.owner, key)))) !== undefined
}

/** Change what is owed in a chunk in one step, so two tabs of this device never both settle it. Returns what was owed before. */
async function changeOwed(s: Session, key: string, to: (was: Owed[]) => Owed[]): Promise<Owed[]> {
  const k = owedRowKey(s.owner, key), d = db()
  if (!d) return []
  return new Promise((done, fail) => {
    const tx = d.transaction([META], 'readwrite'), store = tx.objectStore(META)
    let was: Owed[] = []
    const got = store.get(k)
    got.onsuccess = () => {
      was = owedList((got.result as { value?: unknown } | undefined)?.value)
      const next = to(was)
      if (next.length) store.put({ key: k, value: next })
      else if (was.length) store.delete(k)
    }
    tx.oncomplete = () => done(was)
    tx.onerror = tx.onabort = () => fail(tx.error)
  })
}

/**
 * Whether a block being taken is one this device draws only from its copy of a layer of another device of yours, the
 * relay not having answered here yet: it is owed then, stored with the change itself (chunkStore.ts CellEdit `owe`),
 * and settled when the relay has (settleOwed).
 */
export function owesShown(key: string, cell: number): boolean {
  const s = sessionFor()
  return !!s && !!db() && !s.stacked.has(key) && drawnFromOther(s, key, cell)
}
/** What is owed in these chunks is stored: settled at once where the relay answered meanwhile. */
export async function oweStored(keys: readonly string[]): Promise<void> {
  const s = sessionFor()
  if (!s) return
  const chunks = await owedChunks(s)
  for (const key of keys) {
    chunks.add(key)
    if (s.stacked.has(key)) await settleOwed(s, key).catch(() => undefined)
  }
}

/**
 * The relay has answered, and every layer of yours here has its key checked: what was taken before that is given where your other device's layer still says the block,
 * else the cell's own block, as if never shown. Taken off the list first, so it is given once whatever happens. The
 * chunk is not published while something is owed in it (publishChunk), so your other device cannot let go of it before.
 */
async function settleOwed(s: Session, key: string): Promise<void> {
  const chunks = await owedChunks(s)
  if (!chunks.has(key) || !s.stacked.has(key) || s.unsure.has(key) || host?.field()?.owner !== s.owner || !host.give) return
  const owed = await changeOwed(s, key, () => [])
  chunks.delete(key)
  if (!owed.length) return
  if (s.closed || host?.field()?.owner !== s.owner) { await changeOwed(s, key, (was) => [...owed, ...was]); return }
  const said = saidElsewhere(s, key)
  const blocks = new Map<number, number>()
  for (const [cell, shown, instead] of owed) {
    const id = said(cell) === shown ? shown : instead
    if (id > 0) blocks.set(id, (blocks.get(id) ?? 0) + 1)
  }
  if (blocks.size) host.give?.(s.owner, blocks)
}

/** A block this device let go of because another device of yours says otherwise: its cell, the block, when (Unix seconds), and the layer that said so. */
type LetGo = [cell: number, block: number, at: number, layer: string]
/** Kept per chunk, the newest. */
const LET_GO_KEPT = 64
const letGoKey = (owner: string, key: string): string => `${owner}|letgo|${key}`

/** Keep a note on this device of what it let go of: read by nobody here, there to answer a player who asks where a block went. */
function noteLetGo(s: Session, key: string, blocks: readonly LetGo[]): void {
  const d = db()
  if (!d || !blocks.length) return
  try {
    const k = letGoKey(s.owner, key)
    const store = d.transaction([META], 'readwrite').objectStore(META)
    const got = store.get(k)
    got.onsuccess = () => {
      const was = (got.result as { value?: unknown } | undefined)?.value
      store.put({ key: k, value: [...(Array.isArray(was) ? was : []), ...blocks].slice(-LET_GO_KEPT) })
    }
  } catch { /* only a note */ }
}

/** How long what was taken is remembered whatever is read (seconds): a read under way may not hold your other device's last word yet. */
const TAKEN_KEPT_S = 30

/** Whether a cell this device changed is one it is about to let go of (letGo), a newer layer of another device of yours saying otherwise. */
export function aboutToLetGo(key: string, cell: number): boolean {
  const s = sessionFor()
  const row = s?.rows.get(key), slot = host?.field()?.slot(key)
  if (!s || !row?.plaintext || !slot?.own || !slot.generated || !drawnFromOther(s, key, cell)) return false
  const v = saidElsewhere(s, key, true)(cell), own = slot.own[cell]
  if (v === null || v === own || row.taken.some(([c, t]) => c === cell && t === v)) return false
  if (!(s.others.get(key)?.layers ?? []).some((l) => l.author === s.owner && l.createdAt > row.createdAt && l.planes.some((p) => p.plane === s.plane && p.changed.includes(cell)))) return false
  return publishedCells(s, key, slot.generated, slot.revision ?? 2)?.get(cell) === own
}

/**
 * The relay has answered for a chunk: this device and your others put together what each did there.
 * - A cell another changed after this one last published: what this device still holds in it, and has not changed since,
 *   it lets go, so nothing taken there can be taken again here, nor is written again.
 * - A block this device took out before it had heard that another says it too: said gone, so it does not stand again.
 * - A block another says stands where this device made a change of its own since it published, not knowing of it: a hole
 *   dug here is let go of, so the block stays; a block placed here stays, and the other comes into your bag.
 * - A cell it took stays taken while the other's layer only repeats itself (ShareRow.taken).
 */
function letGo(s: Session, key: string): Promise<void> {
  const p = (lettingGo.get(s)?.get(key) ?? Promise.resolve()).then(() => letGoNow(s, key))
  if (!lettingGo.has(s)) lettingGo.set(s, new Map())
  lettingGo.get(s)!.set(key, p.catch(() => undefined))
  return p
}
/** One at a time in a chunk: the next finds what this one left. */
const lettingGo = new WeakMap<Session, Map<string, Promise<void>>>()
interface ToSettle {
  /** Cells to let go of, with their ground, and the note of the blocks among them. */
  gone: Map<number, number>
  blocks: LetGo[]
  /** Cells to say gone. */
  say0: number[]
  /** Cells where a block placed here stays, with the other device's, which comes into your bag. */
  swapped: Map<number, number>
  /** What was taken here, as it is to be kept. */
  taken: Taken[]
  /** Whether a cell another device of yours says something of has a change storage has not taken yet: left alone until it has. */
  open: boolean
}
/** What letGo has to settle in a chunk as it stands at this moment, or null when it cannot be told. Changes nothing. */
function toSettle(s: Session, key: string): ToSettle | null {
  const row = s.rows.get(key), slot = host?.field()?.slot(key)
  if (s.closed || s.unsure.has(key) || !builderKnown(s.owner) || !row || !slot?.own || !slot.generated) return null
  const theirs = (s.others.get(key)?.layers ?? []).filter((l) => l.author === s.owner).sort(withinRank)
  const said = saidElsewhere(s, key), old = Math.floor(current().now() / 1000) - TAKEN_KEPT_S
  const taken = row.taken.filter(([c, v, at]) => said(c) === v || (at > old && said(c) === null))
  const kept = new Map(taken.map(([c, v]) => [c, v]))
  const explicit = new Set(row.explicit)
  const open = new Set((host?.unstored?.(key) ?? []).map((e) => e.cell))
  const lastSaid = (c: number): number => theirs.find((l) => l.planes.find((p) => p.plane === s.plane)?.changed.includes(c))?.createdAt ?? 0
  const say0 = taken.filter(([c, v, at]) => said(c) === v && slot.own![c] === slot.generated![c] && !explicit.has(c) && !open.has(c) && lastSaid(c) <= at).map(([c]) => c)
  const newer = theirs.filter((l) => l.createdAt > row.createdAt)
  const published = row.plaintext ? publishedCells(s, key, slot.generated, slot.revision ?? 2) : null
  const mine = newer.length ? published : null
  const gone = new Map<number, number>()
  const blocks: LetGo[] = []
  if (mine) for (const l of newer) for (const c of l.planes.find((p) => p.plane === s.plane)?.changed ?? []) {
    const v = said(c), own = slot.own[c]
    if (v === null || v === own || open.has(c) || kept.get(c) === v || (own === slot.generated[c] && !explicit.has(c))) continue
    if (mine.get(c) !== own) continue
    if (own > 0 && !gone.has(c)) blocks.push([c, own, Math.floor(current().now() / 1000), l.id.slice(0, 16)])
    gone.set(c, slot.generated[c])
  }
  const knew = new Map(row.knew)
  const swapped = new Map<number, number>()
  const now = Math.floor(current().now() / 1000)
  for (const l of theirs) for (const c of l.planes.find((p) => p.plane === s.plane)?.changed ?? []) {
    const v = said(c), own = slot.own[c]
    if (v === null || v <= 0 || v === own || open.has(c) || v === slot.generated[c] || gone.has(c) || kept.get(c) === v || knew.get(c) === v) continue
    if ((own === slot.generated[c] && !explicit.has(c)) || published?.get(c) === own) continue
    if (own <= 0 || own === slot.generated[c]) { gone.set(c, slot.generated[c]); continue }
    if (knew.has(KNEW_NOT[0])) continue
    swapped.set(c, v)
    kept.set(c, v)
    taken.push([c, v, now])
  }
  return { gone, blocks, say0, swapped, taken, open: [...open].some((c) => said(c) !== null) }
}
/** Whether anything is left to settle with your other devices in a chunk: it does not go out before that (publishChunk). */
function unsettled(s: Session, key: string): boolean {
  const t = toSettle(s, key)
  return !!t && (t.open || t.gone.size > 0 || t.say0.length > 0 || t.swapped.size > 0)
}

async function letGoNow(s: Session, key: string): Promise<void> {
  // Heard, but whether a layer signed as yours is yours is not known yet: nothing is settled or let go on that.
  if (s.unsure.has(key) || !builderKnown(s.owner)) return
  // Nor on blocks drawn without what this device keeps of them, or a bag not read yet.
  if ((await host?.read?.(key) ?? 'yes') !== 'yes' || s.closed) return
  await settleOwed(s, key).catch(() => undefined)
  if (!s.others.get(key)?.layers.some((l) => l.author === s.owner) && !s.rows.get(key)?.taken.length) return
  const row = await rowOf(s, key)
  const what = toSettle(s, key)
  if (!what) return
  const { gone, blocks, say0, swapped, taken } = what
  if (!gone.size && !say0.length && !swapped.size) {
    if (taken.length !== row.taken.length) saveRow(s, key, { ...row, taken })
    return
  }
  // Published again soon, so your other device sees that this one has heard.
  const took = saveRow(s, key, { ...row, dirty: true, explicit: [...row.explicit.filter((c) => !gone.has(c)), ...say0], carried: row.carried.filter((c) => !gone.has(c)), taken })
  noteLetGo(s, key, blocks)
  if (swapped.size) {
    // Another tab of this device may be putting them in the bag at this moment: only those it had not noted.
    const back = new Map<number, number>()
    for (const c of await took) { const v = swapped.get(c); if (v !== undefined) back.set(v, (back.get(v) ?? 0) + 1) }
    if (back.size) host?.give?.(s.owner, back)
  }
  // What is still in the log of changes goes into the chunk first, or it would be put back over what is let go.
  if (gone.size) { await host?.fold(key); await host?.adopt(s.owner, key, gone) }
  else host?.redisplay(key)
  if (s.closed) return
  if (!s.waiting.has(key)) s.waiting.set(key, 1)
  arm(s)
  say(s)
}

/** Whether a layer of another device of yours, newer than what this one published, says otherwise of a cell this one changed. */
function overruled(s: Session, key: string, own: Uint8Array, ground: Uint8Array, explicit: ReadonlySet<number>, publishedAt: number): boolean {
  const said = saidElsewhere(s, key)
  return (s.others.get(key)?.layers ?? []).some((l) => l.author === s.owner && l.createdAt >= publishedAt
    && (l.planes.find((p) => p.plane === s.plane)?.changed ?? []).some((c) => (own[c] !== ground[c] || explicit.has(c)) && said(c) !== own[c]))
}

/** The cells this device's published layer changed in a chunk's plane, and to what. */
function publishedCells(s: Session, key: string, ground: Uint8Array, revision: BaseGround): Map<number, number> | null {
  const got = publishedOf(s, key)
  if (!got?.plain) return null
  // Asked cell by cell while a charge goes off (aboutToLetGo): the last one is kept.
  if (cellsMemo?.plain === got.plain && cellsMemo.ground === ground && cellsMemo.plane === s.plane) return cellsMemo.cells
  const cells = changesOf(got.plain, (plane, r) => (plane === s.plane && r === revision ? ground : null), s.rows.get(key)?.createdAt ?? 0).get(s.plane as 0 | 1)?.cells ?? null
  cellsMemo = { plain: got.plain, ground, plane: s.plane, cells }
  return cells
}
let cellsMemo: { plain: LayerPlaintext; ground: Uint8Array; plane: number; cells: Map<number, number> | null } | null = null

/** The cells you set explicitly in a chunk (§5.4), as kept. */
export function explicitCells(key: string): ReadonlySet<number> {
  return new Set(sessionFor()?.rows.get(key)?.explicit ?? [])
}

/** Cells to keep as explicit changes in a chunk (§5.4): yours at a value that is now the ground's (store/useTerrain.ts rebase). */
export function addExplicit(key: string, cells: Iterable<number>): void {
  const s = sessionFor()
  const row = s?.rows.get(key)
  if (!s || !row) return
  saveRow(s, key, { ...row, explicit: [...new Set([...row.explicit, ...cells])] })
}

/**
 * Whether a chunk is surveyed for you (§7.5, as last drawn): by your own
 * layer, or a counted layer of someone else's. Where you hold no blocks of
 * your own it is someone else's: you may mine and place there at once, and
 * your first change surveys it for you too (store/useTerrain.ts).
 */
export function surveyedForYou(key: string): boolean {
  const s = sessionFor()
  if (!s?.views.get(key)?.surveyed) return false
  // Others' layers drawn from the device's copy alone are shown, never built on: your first change there would claim
  // the base they give (store/useTerrain.ts surveyShown), and a key retired since may be among them. Until the relay
  // has read the chunk it is as it was before anything was read: surveyed for you only by your own claim.
  return !shownFromCopy(key) || !!host?.field()?.surveyed(key)
}

/**
 * Whether others' layers in a chunk are drawn from the device's copy alone: the relay has not answered for it and
 * stacked it yet this session. Such a chunk is shown and never claimed from: SURVEY waits for the relay there
 * (store/useTerrain.ts surveyWaits), since a first survey takes its base from others' layers (othersSurveys) and a
 * key retired since may be among those kept. If the relay never answers it waits on, failing closed.
 */
export function shownFromCopy(key: string): boolean {
  const s = sessionFor()
  return !!s && s.others.has(key) && !s.stacked.has(key)
}

/**
 * When the chunk was first surveyed by anyone drawn for you, in milliseconds:
 * the earliest first-survey date (§5.4 readSurveyed) of the surveying planes
 * drawn there, on the plane you are on (never a layer's created_at, which is
 * its last publish). The survey card's date for a chunk someone else
 * surveyed. Null when no surveying plane is drawn there.
 */
export function firstSurveyedAt(key: string): number | null {
  const s = sessionFor()
  const layers = s?.views.get(key)?.layers ?? []
  let first = Infinity
  for (const l of layers) for (const p of l.planes) if (p.survey && p.plane === s!.plane && p.surveyed > 0 && p.surveyed < first) first = p.surveyed
  return Number.isFinite(first) ? first * 1000 : null
}

/** Chunks that others built in near you: loaded and drawn even where you never surveyed. */
/** How many times others' layers have come to or gone from a chunk (scene/ChunkFarCubes.tsx picks its boxes again on a change). */
let othersChanges = 0
export function othersVersion(): number {
  return othersChanges
}

export function sharedKeys(): ReadonlySet<string> {
  const s = sessionFor()
  return new Set(s ? [...s.others.keys()] : [])
}

function redrawAll(s: Session): void {
  for (const key of s.views.keys()) host?.redisplay(key)
}

// ---------------------------------------------------------------------------------------------------------------
// What the cursor points at (scene/TerrainLayer.tsx colours its outline by it).

/**
 * Whose block the cursor is on: `mine` (yours, or anything in your home),
 * `crew` (a builder who lists you: your edit counts with theirs), `other`
 * (someone else's: your edit shows for you and those who rank you higher),
 * `ground` (nobody built it).
 */
export type AimKind = 'mine' | 'crew' | 'other' | 'ground'

export interface Aim {
  kind: AimKind
  /** The builder whose block it is (for `crew` and `other`). */
  author: string | null
}

export const useAim = create<Aim>(() => ({ kind: 'ground', author: null }))

/** The outline colours: mint, mint, amber, white. Thin and plain; they never bloom. */
export const AIM_COLORS: Record<AimKind, string> = { mine: '#7cffc4', crew: '#7cffc4', other: '#ffb347', ground: '#ffffff' }

/** What a cell of a chunk is, for the cursor, from the chunk's last Stack (none known: ground). Notes it for the HUD. */
export function aimAt(key: string | null, cell: number): AimKind {
  const s = sessionFor()
  const me = s ? current().me() : ''
  let aim: Aim = { kind: 'ground', author: null }
  const v = s && key ? s.views.get(key) : undefined
  const base = key ? parseChunkKey(key) : null
  const home = !!base && !!me && inHome(me, base)
  const i = v ? v.from[cell] : -1
  if (v && i >= 0) {
    const author = v.layers[i].author
    // The builder's newest list here (§8): it lists you, so your edit counts with theirs.
    aim = author === me || home ? { kind: 'mine', author } : v.lists.get(author)?.includes(me) ? { kind: 'crew', author } : { kind: 'other', author }
  } else if (home) aim = { kind: 'mine', author: me }
  const was = useAim.getState()
  if (was.kind !== aim.kind || was.author !== aim.author) useAim.setState(aim)
  return aim.kind
}

/** Builders whose amber hint was shown, per identity (kept in IndexedDB): shown once per builder. */
const hinted = new Map<string, Set<string>>()
const hintKey = (owner: string): string => `${owner}|hinted`

/** Whether to show the one-line hint for someone else's build now: true the first time for each builder, ever, per identity. */
export async function hintOnce(author: string): Promise<boolean> {
  const s = sessionFor()
  if (!s) return false
  let set = hinted.get(s.owner)
  if (!set) {
    set = new Set<string>()
    const d = db()
    if (d) {
      try {
        const got = await request(d.transaction([META], 'readonly').objectStore(META).get(hintKey(s.owner))) as { value?: unknown } | undefined
        if (Array.isArray(got?.value)) for (const p of got!.value as unknown[]) if (typeof p === 'string') set.add(p)
      } catch { /* none */ }
    }
    hinted.set(s.owner, set)
  }
  if (set.has(author)) return false
  set.add(author)
  const d = db()
  if (d) void putMany(d, META, [{ key: hintKey(s.owner), value: [...set].slice(-500) }]).catch(() => undefined)
  return true
}

// ---------------------------------------------------------------------------------------------------------------
// The cadence.

function waitingTotal(s: Session): number {
  let n = 0
  for (const v of s.waiting.values()) n += v
  return n
}

function say(s: Session | null): void {
  if (!s) return
  const live = current().live()
  const waiting = waitingTotal(s) > 0 || s.republish
  const named = namedKey(s.owner) !== null
  const owed = builderRecord(s.owner)?.keys.some((k) => k.retire && k.retire.confirmed === null) ?? false
  let v: Pick<ShareView, 'state' | 'words'>
  if (!waiting) {
    const any = [...s.rows.values()].some((r) => r.eventId !== null)
    v = any && live ? { state: 'shared', words: owed ? 'Shared. Retiring the old key with your next move.' : 'Shared with everyone here.' } : { state: 'saved', words: live ? 'Saved on this device.' : 'Saved on this device. LOCAL keeps your blocks here.' }
  } else if (!live) {
    v = { state: 'saved', words: 'Saved on this device. LOCAL keeps your blocks here.' }
  } else if (!named) {
    v = { state: 'saved', words: 'Saved on this device. Shared after your next move.' }
  } else if (s.failed || heldWords(s)) {
    v = { state: 'saved', words: `Saved on this device. ${s.failed ?? heldWords(s)}` }
  } else {
    v = { state: 'sharing', words: 'Sharing your blocks.' }
  }
  // Blocks changed here wait for the builder key's naming alone (not a retirement's republish: what was shared still counts until then).
  // Only once this device's record is in hand with a key: before the database has answered, "not named" is not known yet.
  const unnamed = live && !named && waitingTotal(s) > 0 && !!builderRecord(s.owner)?.current ? s.owner : null
  const was = useShare.getState()
  if (was.state !== v.state || was.words !== v.words || was.unnamed !== unnamed) useShare.setState({ ...v, unnamed })
}

/** Why a chunk still waiting last held (Session.held), or null: the same words at every retry, never "Sharing" in between. */
function heldWords(s: Session): string | null {
  for (const [key, why] of s.held) if (s.waiting.get(key)) return why
  return null
}

function near(): boolean {
  try { return current().othersNear() } catch { return false }
}

function arm(s: Session): void {
  if (s.idle) clearTimeout(s.idle)
  s.idle = null
  if (waitingTotal(s) === 0 || !current().live()) return
  s.idle = setTimeout(() => { s.idle = null; void flush('idle') }, near() ? IDLE_NEAR_MS : IDLE_ALONE_MS)
}

/** One cell's change, as the field saw it: your own value before and after, what was shown before, and the ground. */
export interface CellChange {
  cell: number
  ownBefore: number
  ownAfter: number
  shownBefore: number
  ground: number
  /** What another device of yours says of the cell as it is changed (saidByYourOthers): a block, or null where none says anything. */
  theirs?: number | null
  /** What it took out of the cell (takenBy), as noted with it. */
  taken?: Taken | null
}

/** What a change took out of its cell, to be remembered (ShareRow.taken): a block of yours, or one another device of yours says is there. */
export function takenBy(c: CellChange): Taken | null {
  const out = c.shownBefore
  return out > 0 && c.ownAfter !== out && (c.theirs === out || (c.ownBefore === out && out !== c.ground)) ? [c.cell, out, Math.floor(current().now() / 1000)] : null
}

/** What your other devices say of a chunk's cells at this moment, for the changes about to be made there. */
export function saidByYourOthers(key: string): (cell: number) => number | null {
  const s = sessionFor()
  return s ? saidElsewhere(s, key, true) : () => null
}

/** When your other devices last said something of a cell (Unix seconds), 0 where none did. */
export function saidAtByYourOthers(key: string): (cell: number) => number {
  const s = sessionFor()
  const theirs = s && builderKnown(s.owner) ? (s.others.get(key)?.layers ?? []).filter((l) => l.author === s.owner).sort(withinRank) : []
  const sets = theirs.map((l) => new Set(l.planes.find((p) => p.plane === s!.plane)?.changed ?? []))
  return (cell) => theirs[sets.findIndex((x) => x.has(cell))]?.createdAt ?? 0
}

/**
 * Whether a cell is written as an explicit change at its ground value
 * (§5.4): yes when you set it to the ground over a block or a hole someone
 * else made there; no when you only took your own block away, and no once
 * your value differs from the ground (that is a change anyway). Your own block
 * taken away is said out loud where another device of yours says it stands:
 * silence would put it back.
 */
export function explicitAfter(was: boolean, c: CellChange): boolean {
  if (c.ownAfter !== c.ground) return false
  if (typeof c.theirs === 'number' && c.theirs !== c.ground) return true
  if (c.ownBefore !== c.ground) return false
  return was || c.shownBefore !== c.ground
}

/** A change was made to a chunk (a mine, a place, a survey). */
export function noteChange(key: string, change?: CellChange): void {
  noteChanges(key, [change])
}

/**
 * Several changes in one chunk at once (a smash clears thousands): counted
 * one by one as noteChange counts them, but kept with one row write and one
 * update. `stored`: the row is stored with the changes themselves (chunkStore.ts writeEdits).
 */
export function noteChanges(key: string, changes: ReadonlyArray<CellChange | undefined>, stored = false): void {
  const s = sessionFor()
  if (!s || !changes.length) return
  // Made while the tutorial holds this identity's events: the layer that carries it is held too, whenever it goes out.
  if (holdingBroadcast(s.owner)) s.heldBack.add(key)
  // What your other devices say of these cells, as it stands at this moment, where it was not asked with the change.
  const said = changes.some((c) => c && c.theirs === undefined) ? saidElsewhere(s, key, true) : () => null
  const note = (): void => {
    if (s.closed) return
    s.waiting.set(key, (s.waiting.get(key) ?? 0) + changes.length)
    const row = s.rows.get(key) ?? emptyRow()
    const set = new Set(row.explicit)
    const uncarried = new Set<number>()
    const taken = new Map(row.taken.map((t) => [t[0], t]))
    const knew = new Map(row.knew)
    let touched = false
    for (const change of changes) {
      if (!change) continue
      touched = true
      const theirs = change.theirs === undefined ? said(change.cell) : change.theirs
      if (explicitAfter(set.has(change.cell), { ...change, theirs })) set.add(change.cell)
      else set.delete(change.cell)
      if (theirs !== null) knew.set(change.cell, theirs)
      else knew.delete(change.cell)
      const took = change.taken === undefined ? takenBy({ ...change, theirs }) : change.taken
      if (took && !keepsTaken(taken.get(change.cell), took, theirs)) taken.set(change.cell, took)
      uncarried.add(change.cell)
    }
    const explicit = touched ? [...set] : row.explicit
    const carried = touched ? row.carried.filter((c) => !uncarried.has(c)) : row.carried
    const next: ShareRow = { ...row, dirty: true, explicit, carried, taken: touched ? [...taken.values()] : row.taken, knew: touched ? [...knew] : row.knew }
    // Stored with the changes themselves, all of it: a change refused leaves nothing behind.
    if (stored) s.rows.set(key, next)
    else saveRow(s, key, next)
    if ((s.waiting.get(key) ?? 0) >= (near() ? BATCH_NEAR : BATCH_ALONE)) void flush('batch', [key])
    else arm(s)
    say(s)
  }
  // At once where the row is read, so the next change finds this one's.
  if (s.rows.has(key)) note()
  else void rowOf(s, key).then(note)
}

/** The cells kept as explicit changes in a chunk (§5.4), or null while its row is not read (or nothing is shared here). */
export function explicitKnown(key: string): Set<number> | null {
  const row = sessionFor()?.rows.get(key)
  return row ? new Set(row.explicit) : null
}

/** You moved: a chunk left by more than LEAVE_BLOCKS publishes what waits, and the layers round you are read (any mode). */
export function noteMove(): void {
  const s = sessionFor()
  if (!s || !host) return
  const at = host.head()
  const here = { x: at.x, y: at.y, z: at.z, plane: s.plane }
  const left = [...s.waiting.keys()].filter((key) => {
    const sl = host!.field()?.slot(key)
    return !!sl && reachDistance(here, sl.base) > LEAVE_BLOCKS
  })
  if (left.length) void flush('left', left)
  void readNear()
}

/** How soon this device's builder key is read again when it could not be, and the longest wait between tries (ms). */
export const KEY_AGAIN_MS = 500
export const KEY_AGAIN_MAX_MS = 30_000
let keyAgain: ReturnType<typeof setTimeout> | null = null

/**
 * This device's builder key: the one kept, or a new one once what is kept has been read and holds none. A read or a
 * write that fails makes none; it is tried again, sooner first, while TERRAIN is open.
 */
async function ownKey(s: Session, wait = KEY_AGAIN_MS): Promise<void> {
  if (keyAgain) { clearTimeout(keyAgain); keyAgain = null }
  const known = builderKnown(s.owner)
  const made = known || await readBuilder(s.owner) ? ensureBuilderKey(s.owner) : null
  const had = builderRecord(s.owner)?.current
  const got = await made
  const now = sessionFor()
  // Another identity since: its own TERRAIN reads its own.
  if (!now || now.owner !== s.owner || !host?.active()) return
  if (!got) {
    if (keyAgain) clearTimeout(keyAgain)
    keyAgain = setTimeout(() => {
      keyAgain = null
      const at = sessionFor()
      if (at && at.owner === s.owner && host?.active()) void ownKey(at, Math.min(2 * wait, KEY_AGAIN_MAX_MS))
    }, wait)
    return
  }
  if (known && got.current === had) return
  // What TERRAIN's opening asks with the key in hand, now that it is.
  void Promise.all([confirmTags(), readNear(true)]).then(() => checkRename(now.owner))
  if (waitingTotal(now) > 0 || now.republish) arm(now)
  say(now)
}

/** TERRAIN opened: this device's builder key is made if it has none, the Crew read, and the layers round you read again. */
export async function terrainOpened(): Promise<void> {
  const s = sessionFor()
  if (!s) return
  // What this identity kept is read before TERRAIN opens (store/useTerrain.ts makeField), so a key is made only when there is none,
  // and is there for the first move made.
  // Never without the database: a key that cannot be kept would be named again on every visit, and its layers never updated.
  if (db()) void ownKey(s)
  await loadCrew(s)
  void loadFollows(s.owner)
  // After the first reads of the chunks round you: its questions (the key's namings with `b`, and retirements) would sit
  // ahead of them on the one socket (the relay answers a socket's questions in order).
  void Promise.all([confirmTags(), readNear(true)]).then(() => checkRename(s.owner))
  if (s.republish) void flush('crew')
  say(s)
}

async function loadFollows(me: string): Promise<void> {
  try {
    const list = await current().follows(me)
    followsOf = { me, list }
    const s = sessionFor()
    if (s) redrawAll(s)
  } catch { /* none known */ }
}

/** TERRAIN closed: everything waiting is published (while LIVE). Others' layers are still read: in every mode. */
export async function terrainClosed(): Promise<void> {
  const s = sessionFor()
  if (!s) return
  await flush('close')
}

/** The field is being let go (another identity, another plane, far away). */
export function fieldClosing(): void {
  if (session) closeSession(session)
  session = null
  // What waits stays on the device for that field's next visit; the chip no longer speaks for it.
  if (useShare.getState().unnamed !== null) useShare.setState({ unnamed: null })
}

/** LIVE again: what waited while LOCAL goes out. */
export function liveChanged(live: boolean): void {
  const s = sessionFor()
  if (!s) return
  if (live) { void flush('live'); void readNear(true) } else if (s.idle) { clearTimeout(s.idle); s.idle = null }
  say(s)
}

// ---------------------------------------------------------------------------------------------------------------
// The builder key's tags: confirmed on the canonical relay.

let confirming: Promise<void> | null = null

/** Ask the canonical relay which actions carrying an owed builder tag it holds. */
export function confirmTags(): Promise<void> {
  const s = sessionFor()
  // LOCAL tells the relay nothing, not even which of your moves it holds.
  if (!s || !current().live()) return Promise.resolve()
  if (confirming) return confirming
  const ids = waitingIds(s.owner)
  if (ids.length === 0) return Promise.resolve()
  confirming = (async () => {
    try {
      const got = await current().query({ ids, limit: ids.length })
      const found = new Set(got.filter((e) => e.pubkey === s.owner && ids.includes(e.id) && current().verify(e)).map((e) => e.id))
      if (noteFound(s.owner, found)) void flush('named')
    } catch { /* asked again later */ }
  })().finally(() => { confirming = null; say(sessionFor()) })
  return confirming
}

/** How often (ms) one identity's key is checked for a naming readers cannot find with one filter (checkRename): one `#b` question each time at most. */
export const RENAME_CHECK_MS = 60_000
/** The most of the key's namings with `b` asked for (checkRename): the newest, and a few more in case the newest are forged. */
export const NAMING_INDEX_LIMIT = 3
/** How long a flush waits for that check before it goes on (ms). */
export const RENAME_WAIT_MS = 8_000
/** While a naming again is owed, how often the relay is asked again whether the key was retired (ms): within RENAME_CLEAR_MS, so the tag stays free to go. */
export const RENAME_RECLEAR_MS = 20_000
const renameCheckedAt = new Map<string, number>()
let renameChecking: Promise<void> | null = null
let reclearing: ReturnType<typeof setTimeout> | null = null

/**
 * Whether the canonical relay holds a retirement of `pub` by `owner`: by name,
 * or by an `all` dated at or after its newest naming (`at`, unix s), whose id
 * it returns; null when it holds none. Two filters, never one mixing a key
 * with `all` (§4.3: the canonical relay refuses that). Throws when the relay
 * could not answer, and a caller then names nothing (fail closed).
 */
async function retiredOnRelay(owner: string, pub: string, at: number): Promise<string | null> {
  const d = current()
  const own = (e: NostrEvent): boolean => e.pubkey === owner && e.kind === 3333 && d.verify(e)
  const byName = await d.query({ kinds: [3333], authors: [owner], '#R': [pub] })
  const all = await d.query({ kinds: [3333], authors: [owner], '#R': ['all'] })
  const hit = [...byName, ...all].filter(own).find((e) => e.tags.some((t) => t[0] === 'builder-retire' && (t[1] === pub || (t[1] === 'all' && e.created_at >= at))))
  return hit?.id ?? null
}

/**
 * While a naming again is owed and no move carries it yet, the relay is asked
 * again every RENAME_RECLEAR_MS whether the key was retired, so the tag goes on
 * a move only within RENAME_CLEAR_MS of a clear answer (builderKey.ts owedTags).
 * Retired meanwhile (another device's RETIRE ALL): never named, nothing owed. No
 * answer: the tag waits. Stops when nothing is owed (carried, lapsed, the
 * identity gone).
 */
function keepClear(owner: string, pub: string, at: number): void {
  if (reclearing) clearTimeout(reclearing)
  reclearing = setTimeout(() => {
    reclearing = null
    void recheckRename(owner).then((owed) => {
      if (owed) keepClear(owner, pub, at)
      // Carried or lapsed: the layers it held go out (a lapsed one is decided afresh first, in the flush).
      else if (session?.owner === owner) void flush('renamed')
    })
  }, RENAME_RECLEAR_MS)
}

/**
 * One look at the relay for a retirement of the key whose naming again is owed
 * (keepClear's, exported for tests): clear, the tag may go on a move for
 * RENAME_CLEAR_MS more; retired (another device's RETIRE ALL since it was owed),
 * never named and nothing owed; no answer, nothing changes and the tag waits.
 * Whether a naming again is still owed after it.
 */
export async function recheckRename(owner: string): Promise<boolean> {
  const d = current()
  const k = renameOwed(owner, d.now())
  if (!k || !d.live() || d.me() !== owner) return false
  try {
    const id = await retiredOnRelay(owner, k.pub, k.namedAt ?? 0)
    if (id) noteVoidOnRelay(owner, k.pub, id)
    else noteRenameClear(owner, k.pub, d.now())
  } catch { /* no answer: the tag waits for the next clear one */ }
  return renameOwed(owner, d.now()) !== null
}

/**
 * Name this device's key again, on the next move, when the canonical relay
 * holds no naming of it that carries the `b` index tag (DECK-0009 §4.2,
 * "Naming again", cyberspace #142): every naming written before that tag, or
 * one no longer on the relay. Run after the first reads as TERRAIN opens, and
 * before layers go out, a check a minute at most; LIVE only (LOCAL tells the
 * relay nothing). Readers find a naming with `b` with one filter on every
 * chain of the author, a respawn's ended ones too (§4.2, §4.4), so a key that
 * has one is never named again for the moves since or for a derez: those
 * namings again (#1236, every 1,000 moves and after a derez) were for readers
 * that page back through the moves, and each one is another event in every
 * `#b` answer for the key (review of #1254). Before `b` the owner's phone key,
 * named once, lay 37,000 moves back when it built the Cyber City, so nobody
 * saw it (bug #67).
 * - One `#b` question for the key, the newest of its namings with `b`
 *   (NAMING_INDEX_LIMIT): an authentic one that names the key settles it.
 *   The tag rides the next move the player makes anyway, never an event of
 *   its own.
 * - Never a key retired on the relay: by name, or by an `all` dated at or
 *   after its newest naming (another device's RETIRE ALL). A naming after
 *   that `all` would bring a key the player meant to end back (§4.2, §4.4
 *   rule 3). Asked when the key is due, and again while the naming waits for
 *   a move (keepClear); a key found retired is marked so and never asked
 *   about again.
 * - Owed, it holds this device's layers until a move carries it, as the first
 *   naming does, so no layer goes out long before it. Any trouble names
 *   nothing, and leaves it for the next check.
 */
export function checkRename(owner: string): Promise<void> {
  if (renameChecking) return renameChecking
  renameChecking = (async () => {
    const d = current()
    if (!d.live() || d.me() !== owner) return
    const now = d.now()
    // Owed, with its looks again stopped (LOCAL, another identity on screen): started again, so the layers it holds are
    // not held with no tag free to go until it lapses.
    const owed = renameOwed(owner, now)
    if (owed) { if (!reclearing) keepClear(owner, owed.pub, owed.namedAt ?? 0); return }
    const k = renameCandidate(owner, now)
    if (!k || !k.named) return
    const last = renameCheckedAt.get(owner)
    if (last !== undefined && now - last < RENAME_CHECK_MS) return
    renameCheckedAt.set(owner, now)
    const own = (e: NostrEvent): boolean => e.pubkey === owner && e.kind === 3333 && d.verify(e)
    // A naming of it with `b` on the relay: readers find it with one filter, wherever it lies. Nothing to do.
    const indexed = (await d.query({ kinds: [3333], authors: [owner], '#b': [k.pub], limit: NAMING_INDEX_LIMIT }))
      .some((e) => own(e) && e.tags.some((t) => t[0] === 'builder' && t[1] === k.pub) && e.tags.some((t) => t[0] === NAMING_INDEX_TAG && t[1] === k.pub))
    if (indexed) return
    let at = k.namedAt
    if (at === undefined) {
      // Named before its date was kept (every key until #67): its naming read once, by id, for the retirement guard.
      const naming = (await d.query({ ids: [k.named], limit: 1 })).find((e) => e.id === k.named && own(e) && e.tags.some((t) => t[0] === 'builder' && t[1] === k.pub))
      // Not on the relay any more: any `all` of the identity's counts against it below.
      at = naming?.created_at ?? 0
      if (naming) noteNamedAt(owner, k.pub, naming.created_at)
    }
    const retired = await retiredOnRelay(owner, k.pub, at)
    if (retired) { noteVoidOnRelay(owner, k.pub, retired); return }
    if (oweRename(owner, k.pub, d.now())) keepClear(owner, k.pub, at)
  })().catch(() => { /* asked again at the next check */ }).finally(() => { renameChecking = null })
  return renameChecking
}

const asked = new Set<string>()
onActionSigned((ev) => {
  const s = sessionFor()
  if (!s || ev.pubkey !== s.owner) return
  if (!ev.tags.some((t) => t[0] === 'builder' || t[0] === 'builder-retire')) return
  if (asked.has(ev.id)) return
  asked.add(ev.id)
  if (asked.size > 256) asked.delete(asked.values().next().value as string)
  // A move goes out a moment after it is signed: ask after it has had time to land.
  for (const ms of [1_500, 4_000, 15_000, 45_000]) setTimeout(() => { void confirmTags() }, ms)
})
onBuilderChange((owner) => {
  const s = session
  if (s?.owner !== owner) return
  const key = builderRecord(owner)?.current ?? null
  // Retired in another tab of this device: what the old key signed stops counting, so this one sees to it too.
  if (s.key && key && key !== s.key) oweResend(s)
  s.key = key
  say(s)
})

/** Every layer this device published goes out again, under its key as it is now. */
function oweResend(s: Session): void {
  s.republish = true
  s.gen++
  // The Crew as kept is read first, so the republish flag is saved beside the list, never over it.
  void loadCrew(s).then(() => saveCrew(s))
}

/** How long RETIRE goes on reading a key that could not be read before it says so: the wait before each further try (ms). */
export const RETIRE_TRIES_MS = [250, 500, 1000, 2000]
let retiring: { owner: string; done: Promise<boolean> } | null = null

/**
 * The bag's RETIRE: this device's key retired (every layer it signed is void), a new one made; both ride on your next
 * move, and your blocks go out again under the new key. Waits until the key is read; one asked for while it waits is
 * the same one. False, with nothing changed, when it could not be read or stored.
 */
export function retireDeviceKey(): Promise<boolean> {
  const s = sessionFor()
  if (!s) return Promise.resolve(false)
  if (retiring?.owner === s.owner) return retiring.done
  const done = retireOwn(s.owner).catch(() => false).finally(() => { if (retiring?.done === done) retiring = null })
  retiring = { owner: s.owner, done }
  return done
}

async function retireOwn(owner: string): Promise<boolean> {
  await storageAnswered()
  for (const pause of [...RETIRE_TRIES_MS, null]) {
    if (await readBuilder(owner)) break
    if (pause === null || !db()) return false
    await wait(pause)
  }
  // Another identity's by now: never retired out of its sight.
  if (sessionFor()?.owner !== owner) return false
  if (!(await retireStored(owner))) return false
  const s = sessionFor()
  if (!s || s.owner !== owner) return true
  // Told of it as it was stored (onBuilderChange), unless its field opened meanwhile.
  if (!s.republish) oweResend(s)
  say(s)
  return true
}

// ---------------------------------------------------------------------------------------------------------------
// Publishing.

/** Whether a session's layers may go out now: its identity on screen and LIVE, or its identity being left while it was LIVE. */
function mayPublish(s: Session): boolean {
  return s.leaving || (current().live() && current().me() === s.owner)
}

/** How long a switch of identity waits for the identity left to publish what waited (ms); whatever is left goes out on its next visit. */
export const LEAVING_WAIT_MS = 8_000

/**
 * The identity on screen is switching away from `owner`, which was LIVE
 * (`wasLive`): what waits in its chunks is published now, before its field
 * is let go, signed by its own builder key (no signature of the identity
 * is needed), as DECK-0009 §5.7 says. Without this, changes made just before
 * a switch stayed on the device until that identity came back, and nobody
 * else saw them (2026-11-25). LOCAL leaves them on the device as ever.
 * Only chunks still held in the field go now; a chunk let go before the
 * switch goes out on that identity's next visit.
 */
export async function identityLeaving(owner: string, wasLive: boolean): Promise<void> {
  const s = session
  // Held on a preview that ever held the swarm grant (lib/swarm/swarmGrant.ts swarmHeld): nothing goes, as in LOCAL.
  if (!s || s.owner !== owner || !wasLive || s.closed || swarmHeld()) return
  if (waitingTotal(s) === 0 && !s.republish) return
  s.leaving = true
  // A flush already under way (TERRAIN closing on the switch) stopped at the identity check: this one starts after it.
  const go = (async () => { if (s.flushing) await s.flushing.catch(() => undefined); await flushSession(s, 'switch') })()
  await Promise.race([go, wait(LEAVING_WAIT_MS)])
}

/** Publish what waits in `only` (else every chunk), one chunk after another, and every layer again when the key or the Crew changed. */
export function flush(why: string, only?: string[]): Promise<void> {
  const s = sessionFor()
  if (!s) return Promise.resolve()
  return flushSession(s, why, only)
}

function flushSession(s: Session, why: string, only?: string[]): Promise<void> {
  if (s.flushing) { s.again = true; return s.flushing }
  s.flushing = (async () => {
    do {
      s.again = false
      if (!mayPublish(s) || s.closed) break
      // Every layer carries the Crew as kept: read before anything goes out.
      await loadCrew(s)
      // As kept now, and under the key as kept now: another tab of this device may have changed either.
      await rereadCrew(s)
      await rereadBuilder(s.owner)
      await confirmTags()
      // Before anything goes out: a naming again owed holds the layers until a move carries it (checkRename), so none is
      // published long before it. Waited for RENAME_WAIT_MS at most (a check a minute; most answer at once).
      await Promise.race([checkRename(s.owner), new Promise<void>((r) => setTimeout(r, RENAME_WAIT_MS))])
      const list = only ?? [...s.waiting.keys()]
      for (const key of list) {
        if (s.closed || !mayPublish(s)) break
        if (!s.waiting.get(key)) continue
        await publishChunk(s, key).then(() => { s.held.delete(key) }, (err) => { s.held.set(key, failWords(err)) })
      }
      if (s.republish && !s.closed && mayPublish(s)) await republishAll(s).catch((err) => { s.failed = failWords(err) })
      // Changed in another tab while this went out: it goes out again (the retry below).
      if (list.length) await rereadCrew(s)
      only = undefined
    } while (s.again && !s.closed)
  })().finally(() => {
    s.flushing = null
    if (!s.closed && !s.leaving && (waitingTotal(s) > 0 || s.republish) && current().live() && namedKey(s.owner)) {
      if (s.retry) clearTimeout(s.retry)
      s.retry = setTimeout(() => { s.retry = null; void flush('retry') }, RETRY_MS)
    }
    say(s)
  })
  void why
  return s.flushing
}

class Held extends Error {}

function failWords(err: unknown): string {
  if (err instanceof Held) return err.message
  return 'Sharing again soon.'
}

/**
 * Sign a plaintext as a layer: sealed, tagged, and checked against the size
 * guard and the free-text bounds. `from` are the layers it was built from
 * (the previous version, the author's other keys' layers): a developed
 * plane in it must be one of theirs, or a new version of a develop one of
 * them makes, or a new develop in `grants` (the develop action's own), or
 * nothing is signed; and a claim never changes (§3.10a rule 3,
 * assertOpenGroundCarried).
 */
/**
 * A layer's tags as it is signed: §5.1's, and the no-broadcast tag while the
 * tutorial holds its author's events from broadcast (lib/noBroadcast.ts,
 * spec §8.13; readers ignore a tag they do not know, and Cyberspace TV
 * never shows a tagged layer: lib/tv/terrainReader.ts, lib/tv/tape.ts).
 * The author, not the builder key whose signature it carries, is who the tutorial runs for.
 * `held`: changes in it were made while the tutorial held them (Session.heldBack), so it is tagged whenever it is signed.
 */
export function signedLayerTags(o: { lookupId: string; author: string; encrypted: string; held?: boolean }): string[][] {
  const tags = withNoBroadcast({ kind: LAYER_KIND, tags: layerTags(o) }, o.author).tags
  return o.held && !tags.some((t) => t[0] === NO_BROADCAST) ? [...tags, [NO_BROADCAST]] : tags
}

async function signLayer(o: { plaintext: LayerPlaintext; author: string; base: ChunkBase; sec: string; createdAt: number; from: ReadonlyArray<LayerPlaintext | null>; grants?: readonly DevelopGrant[]; held?: boolean }): Promise<NostrEvent> {
  try { assertOpenGroundCarried(o.plaintext, o.from, o.grants) } catch { throw new Held(NEWER_NEEDED) }
  const { key, lookupId } = chunkRegionKey(o.base)
  const encrypted = await encryptForRegion(key, plaintextJson(o.plaintext))
  const tags = signedLayerTags({ lookupId, author: o.author, encrypted, held: o.held })
  const sk = Uint8Array.from(o.sec.match(/../g)!.map((h) => parseInt(h, 16)))
  // Signed through lib/signers.ts like every key this app holds; a block layer carries no client tag (lib/client.ts, §5.1).
  const ev = await localSigner(sk).signEvent({ kind: LAYER_KIND, created_at: o.createdAt, tags, content: LAYER_CONTENT })
  if (serializedBytes(ev) > LAYER_MAX_BYTES) throw new Held('This chunk holds more than one layer can carry: undo some changes here.')
  if (!freeTextWithinBounds(ev)) throw new Held('Something here could not be written.')
  return ev
}

/** A chunk read from the relay this recently need not be read again before publishing there (ms); for a page out of sight, which may be gone any moment, longer. */
const HEARD_FRESH_MS = 2_000
const HEARD_HIDDEN_MS = 30_000

/**
 * Hear your other devices before publishing in a chunk. A layer says every cell this device ever changed there again,
 * with a new date, so one that has not heard what another built in the meantime would write over it with an old word.
 * What they say is put together with this device's first (letGo). Held while the relay does not answer, or one of
 * their keys is not checked yet.
 */
async function hearFirst(s: Session, key: string, base: ChunkBase): Promise<void> {
  const hidden = typeof document !== 'undefined' && document.hidden
  const at = s.heardAt.get(key)
  if (at === undefined || current().now() - at > (hidden ? HEARD_HIDDEN_MS : HEARD_FRESH_MS)) {
    // With whatever else waits to go out, so many chunks are one ask, not one each. A session being left reads nothing more.
    const waiting = [...s.waiting.keys()].filter((k) => k !== key && host?.field()?.slot(k)?.own).map((k) => parseChunkKey(k)).filter((b): b is ChunkBase => !!b)
    if (sessionFor() === s) try { await readChunks([base, ...waiting]) } catch { throw new Held('Sharing again soon.') }
  }
  if (s.closed) return
  if (!s.stacked.has(key)) throw new Held('Sharing again soon.')
  if (s.unsure.has(key)) throw new Held(HOLD_OTHER_KEYS)
  await letGo(s, key)
}

/** A chunk's row as stored now, into this tab's: another tab of this device changed the chunk. What this tab changed and has not stored yet is over it. False when it was not read. */
export async function rereadRow(key: string): Promise<boolean> {
  const s = sessionFor()
  const d = db()
  if (!s || !d || !s.rows.has(key)) return false
  try {
    const [mine, pub] = await readRow(d, s.owner, key)
    const have = s.rows.get(key)
    if (!have || s.closed) return false
    const now = { explicit: new Set(mine.explicit), carried: new Set(mine.carried), taken: new Map(mine.taken.map((t) => [t[0], t])), knew: new Map(mine.knew) }
    for (const e of host?.unstored?.(key) ?? []) noteEdit(e, now)
    // Whether it waits stays this tab's own: the tab that changed it shares it. Here it is drawn as of now (viewOf).
    if (mine.dirty) s.unshared.set(key, Math.floor(current().now() / 1000))
    else s.unshared.delete(key)
    s.rows.set(key, { ...have, ...(pub.createdAt > have.createdAt ? pub : {}), explicit: [...now.explicit], carried: [...now.carried], taken: [...now.taken.values()], knew: [...now.knew] })
    return true
  } catch { return false /* as this tab has it */ }
}

/**
 * Storage opened after all, and what the field changed meanwhile is in it (store/useTerrain.ts). The rows read before
 * that say nothing of what was kept: a chunk on screen reads its own again as it is built, any other the next time it
 * is asked for.
 */
export function fieldKept(onScreen: (key: string) => boolean): void {
  const s = sessionFor()
  if (!s) return
  for (const key of [...s.rows.keys()]) if (!onScreen(key)) { s.rows.delete(key); s.loading.delete(key) }
  // Which layers are this device's own was not known: your other devices are heard again before anything is settled on their word.
  s.stacked.clear()
  s.unsure.clear()
  s.heardAt.clear()
  owedIn.delete(s)
  if (host?.active()) void terrainOpened()
}

async function publishChunk(s: Session, key: string): Promise<void> {
  const d = current()
  const f = host?.field()
  const slot = f?.slot(key)
  // A chunk not held now: its row stays dirty on the device, and it waits again when it is loaded (prepareChunk).
  if (!f || !slot?.own || !slot.generated) { s.waiting.delete(key); return }
  const k = namedKey(s.owner)
  if (!k || !k.named) throw new Held('Shared after your next move.')
  // Every layer carries the Crew as kept: held until it is read.
  if (!s.crewKept) throw new Held('Sharing again soon.')
  // Named again on your next move (checkRename): until then, as before the first naming.
  if (renameOwed(s.owner, d.now())) throw new Held('Shared after your next move.')
  const read = await host?.read?.(key) ?? 'yes'
  if (read !== 'yes') throw new Held(read === 'newer' ? NEWER_NEEDED : 'Sharing again soon.')
  await hearFirst(s, key, slot.base)
  if (s.closed) return
  if (!f.slot(key)?.own) { s.waiting.delete(key); return }
  if (await owesIn(s, key)) throw new Held('Sharing again soon.')
  let folded = (await host!.fold(key)) ?? undefined
  // As kept now, not as this tab last read it: another tab of this device may have published here since.
  let row = await freshRow(s, key)
  // The fold may just have stored what letGo had to leave alone: settled now, never published over.
  if (unsettled(s, key)) {
    await letGo(s, key)
    folded = (await host!.fold(key)) ?? undefined
    row = await freshRow(s, key)
  }
  // A change over what another device of yours said when it was made, not stored yet, may still be refused.
  const settled = (): boolean => !unsettled(s, key) && !host?.unstored?.(key).some((e) => typeof e.noted?.theirs === 'number')
  if (!settled()) throw new Held('Sharing again soon.')
  const waitingAtStart = s.waiting.get(key) ?? 0
  const prev = row.plaintext ? parsePlaintext(row.plaintext) : null
  const explicit = new Set(row.explicit)
  let plain: LayerPlaintext | null
  let olds: OtherKey[] = []
  let newKey: { mine: Map<0 | 1, PlaneChanges>; groundAt: GroundAt } | null = null
  const plane = s.plane as 0 | 1
  const revision: BaseGround = slot.revision ?? 2
  // Newer than what your other devices are known to have said here, whatever their clocks read: this one had heard it.
  const heard = Math.max(0, ...(s.stacked.has(key) ? s.others.get(key)?.layers ?? [] : []).filter((l) => l.author === s.owner).map((l) => l.createdAt))
  const createdAt = Math.max(Math.floor(d.now() / 1000), row.createdAt + 1, heard + 1)
  // The plane names the chunk's own revision and its first survey's date, carried forward; a first survey's date is this version's (§5.4).
  // One date for your survey, in your own view and in the layer: when this device first surveyed it, never later than this version.
  const first = Math.min(createdAt, f.surveyedAt?.(key) ?? createdAt)
  const at = { revision, surveyed: surveyedToWrite(prev, plane, row.createdAt, first) }
  // A plane this release cannot write (at a ground it does not implement) is never rebuilt (§3.10, §3.10a rule 3).
  const was = prev?.planes.find((p) => p.plane === plane)
  if (was && !planeWritable(was)) throw new Held(NEWER_NEEDED)
  // This device's develop here, if it made one (§3.10a): the grant a new develop needs to be signed, and nothing else gives one.
  const developed = f.developedAt?.(key)
  const grants: DevelopGrant[] = revision === OPEN_GROUND && developed !== undefined ? [{ plane, surveyed: developed }] : []
  // An earlier build of this app, holding this key in another tab, rewrote the develop as a survey of the same date (cyberspace #130's Note):
  // the develop goes out again, every cell that survey changed written as an explicit value, so it stays a change over open ground.
  const restore = revision === OPEN_GROUND && developed !== undefined && !!was?.survey && isGroundRevision(was.ground) && readSurveyed(was, row.createdAt) === developed
  if (restore && prev) {
    const groundAt = await groundsFor(slot.base, [prev])
    for (const c of changesOf(prev, groundAt, row.createdAt).get(plane)?.cells.keys() ?? []) explicit.add(c)
    at.surveyed = developed
  }
  // The same key and the author's claim (§3.10a rule 3: the earliest among all of the author's keys). Your other keys' layers are asked
  // for, and waited on, only where open ground is involved (this plane, your published one, a restore, or another key's develop here);
  // a conflict already known from the layers read round you (another key's claim on this plane differs from or predates yours) is
  // settled from what was read, with no query and no wait; anything else publishes as before, never waiting on a key's status.
  let others: OtherKey[] = []
  let known: ClaimPart[] = []
  if (row.builder === k.pub) {
    const mineHere = (s.mineClaims.get(key) ?? []).filter((c) => c.ground >= 0)
    const zero = revision === OPEN_GROUND || (!!was?.survey && was.ground === OPEN_GROUND) || restore || mineHere.some((c) => c.ground === OPEN_GROUND)
    if (zero) {
      others = (await otherKeys(s, slot.base, k.pub)).filter((o) => o.valid)
      if (others.some((o) => !plaintextWritable(o.plaintext))) throw new Held(NEWER_NEEDED)
    } else {
      const wasClaim = was?.survey ? { ground: was.ground ?? 2, surveyed: readSurveyed(was, row.createdAt) } : null
      const conflict = mineHere.some((c) => !wasClaim || c.ground !== wasClaim.ground || c.surveyed < wasClaim.surveyed)
      if (conflict) known = mineHere.filter((c) => isBaseGround(c.ground)).map((c) => ({ revision: c.ground as BaseGround, surveyed: c.surveyed, builder: c.builder, id: c.id }))
    }
  }
  // The author's claim: when it is not the one this device holds (another tab of this key, or another device of yours, claimed first), your
  // blocks move onto it (host.rebase: the cells you changed kept, written as explicit values where they now equal its ground) and the
  // next version names it. A claim never changes; a layer that named another is published again naming the author's.
  const claimAt = row.builder === k.pub && !restore ? authorsClaim(was, row, k.pub, [...others.map((o) => partOf(o, plane)).filter((p): p is ClaimPart => !!p), ...known]) : null
  if (claimAt && claimAt.revision !== revision) {
    const changed = new Set<number>()
    for (let c = 0; c < CELLS; c++) if (slot.own[c] !== slot.generated[c] || explicit.has(c)) changed.add(c)
    await host!.rebase(s.owner, key, claimAt.revision, claimAt.surveyed, changed)
    if ((f.slot(key)?.revision ?? 2) !== claimAt.revision) throw new Held(CLAIM_MOVING)
    return publishChunk(s, key)
  }
  if (claimAt) at.surveyed = claimAt.surveyed
  const reclaim = restore || (!!was?.survey && claimAt !== null && (was.ground ?? 2) !== claimAt.revision)
  if (row.builder === k.pub) {
    // The same key: this plane as the device holds it, the twin carried (its ground kept as written), the Crew. Nothing changed: nothing to publish.
    plain = nextPlaintext(prev, plane, slot.own, slot.generated, at, s.crew, explicit, row.createdAt, reclaim)
    // Said already, but another device of yours wrote over it since without having heard: said again, newer, so it stands.
    if (!plain && prev && plaintextWritable(prev) && overruled(s, key, slot.own, slot.generated, explicit, row.createdAt)) plain = { planes: prev.planes.map((pl) => carriedPlane(pl, row.createdAt)), cobuilders: [...s.crew] }
  } else {
    // A new key at this chunk (§5.6): the author's other keys' layers here first, then this device's changes over them.
    // It holds until it can write every plane it starts from (§3.10): one at a ground this client does not implement is a later release's.
    if (prev && !plaintextWritable(prev)) throw new Held(NEWER_NEEDED)
    olds = await otherKeys(s, slot.base, k.pub)
    if (olds.some((o) => o.valid && !plaintextWritable(o.plaintext))) throw new Held(NEWER_NEEDED)
    const groundAt = await groundsFor(slot.base, [prev, ...olds.map((o) => o.plaintext)], [[plane, revision]])
    const mine = prev ? changesOf(prev, groundAt, row.createdAt) : new Map<0 | 1, PlaneChanges>()
    const here = new Map<number, number>()
    for (let c = 0; c < CELLS; c++) if (slot.own[c] !== slot.generated[c] || explicit.has(c)) here.set(c, slot.own[c])
    mine.set(plane, { survey: true, cells: here, revision, surveyed: at.surveyed })
    plain = startFrom(olds.filter((o) => o.valid).map((o) => ({ changes: changesOf(o.plaintext, groundAt, o.createdAt), createdAt: o.createdAt, builder: o.builder, id: o.id })), mine, groundAt, s.crew, { builder: k.pub, id: '' })
    newKey = { mine, groundAt }
  }
  if (plain) {
    // Your other device may have been heard meanwhile.
    if (!settled()) throw new Held('Sharing again soon.')
    const ev = await signLayer({ plaintext: plain, author: s.owner, base: slot.base, sec: k.sec, createdAt, from: [prev, ...olds.map((o) => o.plaintext), ...others.map((o) => o.plaintext)], grants, held: s.heldBack.has(key) })
    const res = await pacedPublish(ev, () => mayPublish(s) && !s.closed)
    if (!res.ok) throw new Held('Sharing again soon.')
    // A restored develop's explicit cells are kept, so the next version says them too.
    saveRow(s, key, { ...(s.rows.get(key) ?? row), plaintext: plaintextJson(plain), eventId: ev.id, builder: k.pub, createdAt, dirty: false, ...((s.waiting.get(key) ?? 0) > waitingAtStart ? {} : { knew: [] }), ...(restore ? { explicit: [...explicit] } : {}) }, folded)
    // The new layer named the base revision among your keys' layers (§5.6): your blocks here move to it, then take what the other keys held.
    if (newKey) await rebaseTo(s, key, plain, newKey.mine)
    // What the other keys held here is yours on this device now, in both planes, so the next version keeps it.
    if (newKey) await carryIn(s, slot.base, plain, newKey.mine, newKey.groundAt, createdAt)
    await emptyOlds(s, olds, slot.base, createdAt)
  } else {
    saveRow(s, key, { ...(s.rows.get(key) ?? row), dirty: false }, folded)
  }
  // Changes made while it went out still wait.
  const left = (s.waiting.get(key) ?? 0) - waitingAtStart
  if (left > 0) { s.waiting.set(key, left); saveRow(s, key, { ...s.rows.get(key)!, dirty: true }) } else { s.waiting.delete(key); s.heldBack.delete(key) }
  s.failed = null
}

/** Said while your blocks at a chunk are being moved onto your first claim there and it has not finished: tried again soon. */
export const CLAIM_MOVING = 'Moving your blocks to your first claim.'

/** One claim on a plane among the author's keys: its ground, its date, and the key and event that made it. */
interface ClaimPart {
  revision: BaseGround
  surveyed: number
  builder: string
  id: string
}

/** Another key's claim on a plane, from its layer read for §5.6, or null when it does not claim it at a ground this client reads. */
function partOf(o: OtherKey, plane: 0 | 1): ClaimPart | null {
  const pl = o.plaintext.planes.find((p) => p.plane === plane)
  const g = pl?.survey ? planeGround(pl) : null
  return pl && g !== null ? { revision: g, surveyed: readSurveyed(pl, o.createdAt), builder: o.builder, id: o.id } : null
}

/**
 * The author's claim on a plane (§3.10a rule 3, §5.6 step 2's order): the
 * earliest of this key's published claim (`was`, in a version of `row`) and
 * the other keys' claims (`others`), by `surveyed`, then builder key, then
 * event id. Null when none of them claims the plane.
 */
function authorsClaim(was: PlaneObject | undefined, row: PublishedRow, myKey: string, others: readonly ClaimPart[]): { revision: BaseGround; surveyed: number } | null {
  const parts: ClaimPart[] = [...others]
  const g = was?.survey ? planeGround(was) : null
  if (was && g !== null) parts.push({ revision: g, surveyed: readSurveyed(was, row.createdAt), builder: myKey, id: row.eventId ?? '' })
  parts.sort((a, b) => a.surveyed - b.surveyed || (a.builder < b.builder ? -1 : a.builder > b.builder ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return parts[0] ? { revision: parts[0].revision, surveyed: parts[0].surveyed } : null
}

/**
 * After a new key published a layer that started from the author's other
 * keys' layers (§5.6) and named a revision other than the one this device
 * holds the chunk at: this device's blocks there move to that revision
 * (host.rebase), the cells it changed kept as they are.
 */
async function rebaseTo(s: Session, key: string, plain: LayerPlaintext, mine: Map<0 | 1, PlaneChanges>): Promise<void> {
  const plane = s.plane as 0 | 1
  const pl = plain.planes.find((p) => p.plane === plane)
  // A revision, or open ground: the author's claim may be a develop another device of theirs made (§3.10a rule 3).
  const r = pl ? planeGround(pl) : null
  const was = mine.get(plane)
  if (!pl || r === null || !was || r === was.revision) return
  await host?.rebase(s.owner, key, r, readSurveyed(pl, Number.MAX_SAFE_INTEGER), new Set(was.cells.keys()))
}

/**
 * After a new key published a layer that started from the author's other
 * keys' layers (§5.6): the cells it took from them, in each plane, are this
 * device's own now. Kept as `carried` in each plane's row (applied to the
 * device's blocks whenever the chunk loads, until changed), and taken into
 * a loaded chunk at once.
 */
async function carryIn(s: Session, base: ChunkBase, plain: LayerPlaintext, mine: Map<0 | 1, PlaneChanges>, groundAt: GroundAt, createdAt: number): Promise<void> {
  for (const [plane, ch] of changesOf(plain, groundAt, createdAt)) {
    const own = mine.get(plane)?.cells
    const cells = new Map([...ch.cells].filter(([c]) => !own?.has(c)))
    if (cells.size === 0) continue
    const key = chunkKey({ ...base, plane })
    const row = s.rows.get(key) ?? (plane === s.plane ? await rowOf(s, key) : await storedRow(s, key))
    const g = isGroundRevision(ch.revision) ? groundAt(plane, ch.revision) : ch.survey && ch.revision === OPEN_GROUND ? new Uint8Array(CELLS) : null
    const explicit = new Set(row.explicit)
    if (g) for (const [c, v] of cells) if (v === g[c]) explicit.add(c)
    const next: ShareRow = { ...row, carried: [...new Set([...row.carried, ...cells.keys()])], explicit: [...explicit] }
    if (plane === s.plane) {
      saveRow(s, key, { ...(s.rows.get(key) ?? next), carried: next.carried, explicit: next.explicit })
      await host?.adopt(s.owner, key, cells)
    } else {
      const d = db()
      if (d) await mergeRow(d, s.owner, key, row, next, null).catch(() => undefined)
    }
  }
}

/** A plane row as kept on the device, for a chunk this session does not hold (the twin plane). */
async function storedRow(s: Session, key: string): Promise<ShareRow> {
  const d = db()
  if (!d) return emptyRow()
  try {
    const got = await request(d.transaction([META], 'readonly').objectStore(META).get(rowKey(s.owner, key))) as { value?: Partial<ShareRow> } | undefined
    return { ...emptyRow(), ...shareOf(got?.value) }
  } catch { return emptyRow() }
}

/** When a chunk loads: the cells carried in from your other keys (carryIn) become your own blocks, as last published. `ground` is the chunk's at `revision`. */
export function applyCarried(key: string, own: Uint8Array, ground: Uint8Array, revision: BaseGround = 2): void {
  const s = sessionFor()
  const row = s?.rows.get(key)
  if (!s || !row?.plaintext || row.carried.length === 0) return
  const p = parsePlaintext(row.plaintext)
  const ch = p ? changesOf(p, (plane, r) => (plane === s.plane && r === revision ? ground : null), row.createdAt).get(s.plane as 0 | 1) : undefined
  if (!ch) return
  for (const c of row.carried) { const v = ch.cells.get(c); if (v !== undefined) own[c] = Math.min(v, 255) }
}

/** Why a new key waits at a chunk: the words for the bag (§5.6). */
export const HOLD_OTHER_KEYS = 'Waiting to read what your other devices built here.'

/** Another builder key's layer of the author's at a chunk (§5.6): read, and whether its key is valid. */
interface OtherKey {
  builder: string
  id: string
  createdAt: number
  plaintext: LayerPlaintext
  valid: boolean
}

/**
 * The newest layer of each of the author's other keys at a chunk, from the
 * canonical relay (`#d` and `#p`), read by §6. Throws Held while one cannot
 * be read yet (the relay cannot be asked, or a key not checked yet), so the
 * new key holds its layer rather than publish one that would compete.
 */
async function otherKeys(s: Session, base: ChunkBase, myKey: string): Promise<OtherKey[]> {
  const d = current()
  const { key: rkey, lookupId } = chunkRegionKey(base)
  let events: NostrEvent[]
  try { events = await d.query({ kinds: [LAYER_KIND], '#d': [lookupId], '#p': [s.owner] }) } catch { throw new Held(HOLD_OTHER_KEYS) }
  const newest = new Map<string, NostrEvent>()
  for (const ev of events) {
    const shape = layerShape(ev)
    if (!shape || shape.author !== s.owner || shape.lookupId !== lookupId || ev.pubkey === myKey) continue
    const was = newest.get(ev.pubkey)
    if (!was || ev.created_at > was.created_at || (ev.created_at === was.created_at && ev.id < was.id)) newest.set(ev.pubkey, ev)
  }
  if (newest.size === 0) return []
  // With where each key was first used here, as a read asks (firstUseHints): asked without, a key named far back in a long history
  // was left unknown for ten minutes, his other device's builds hidden and this one's publishing held.
  const status = await statusesOf(s.owner, [...newest.keys()], firstUseHints(s.owner, [{ list: [...newest.values()], rkey, opens: { n: 0 } }]))
  const out: OtherKey[] = []
  for (const ev of newest.values()) {
    const st = status.get(ev.pubkey) ?? 'unknown'
    if (st === 'unknown') throw new Held(HOLD_OTHER_KEYS)
    const r = await readLayer(ev, { verify: d.verify, key: rkey, lookupId, ground: (plane, rev) => groundOf({ ...base, plane }, rev), keyStatus: async () => st }).catch(() => null)
    if (!r || r.status === 'pending') throw new Held(HOLD_OTHER_KEYS)
    if (r.status !== 'counted') continue
    out.push({ builder: ev.pubkey, id: ev.id, createdAt: ev.created_at, plaintext: r.plaintext, valid: st === 'valid' })
  }
  return out
}

/** With each old key this device still holds and is not retiring, a version of its layer here that changes no cell (§5.6). */
async function emptyOlds(s: Session, olds: OtherKey[], base: ChunkBase, createdAt: number): Promise<void> {
  for (const o of olds) {
    const held = deviceKeys(s.owner).find((r) => r.pub === o.builder && !r.retire)
    if (!held || !o.valid) continue
    // It keeps your Crew: the newest of your layers here may be this one (§8), and an empty list would drop every lift.
    const ev = await signLayer({ plaintext: emptiedPlaintext(o.plaintext, s.crew, o.createdAt), author: s.owner, base, sec: held.sec, createdAt, from: [o.plaintext] })
    await pacedPublish(ev, () => mayPublish(s) && !s.closed).catch(() => undefined)
  }
}

/**
 * Every layer this device published, again: under the current key when it
 * was signed by a retired one (a retired key voids its layers; §4.3), started
 * from the author's other keys' layers there (§5.6), and with the current
 * Crew when the list changed. From what this device kept of each, so a
 * chunk need not be loaded.
 */
async function republishAll(s: Session): Promise<void> {
  const k = namedKey(s.owner)
  const store = db()
  if (!k || !k.named || renameOwed(s.owner, current().now())) throw new Held('Shared after your next move.')
  if (!store) return
  if (!s.crewKept) throw new Held('Sharing again soon.')
  const gen = s.gen
  let failed: unknown = null
  const rows = await request(store.transaction([META], 'readonly').objectStore(META).getAll(IDBKeyRange.bound(pubPrefix(s.owner), `${pubPrefix(s.owner)}~`))) as Array<{ key: string; value?: Partial<PublishedRow> }>
  for (const r of rows) {
    if (s.closed || !mayPublish(s) || s.gen !== gen) return
    // One chunk that cannot go now never holds up the rest; it is tried again on the next pass.
    try { await republishRow(s, store, k, r) } catch (err) { failed = err }
  }
  if (failed) throw failed
  // Retired in another tab meanwhile: owed under the new key.
  await rereadBuilder(s.owner)
  if (s.gen === gen) { s.republish = false; await saveCrew(s, true) }
}

/** Whether another device of yours, in a layer newer than this one's, says otherwise of a cell this one's says. */
async function overtaken(s: Session, base: ChunkBase, myKey: string, prev: LayerPlaintext, publishedAt: number): Promise<boolean> {
  const newer = (await otherKeys(s, base, myKey)).filter((o) => o.valid && o.createdAt > publishedAt)
  if (!newer.length) return false
  const groundAt = await groundsFor(base, [prev, ...newer.map((o) => o.plaintext)])
  const mine = changesOf(prev, groundAt, publishedAt)
  return newer.some((o) => [...changesOf(o.plaintext, groundAt, o.createdAt)].some(([plane, ch]) => {
    const cells = mine.get(plane)?.cells
    return !!cells && [...ch.cells].some(([c, v]) => cells.has(c) && cells.get(c) !== v)
  }))
}

async function republishRow(s: Session, store: IDBDatabase, k: { pub: string; sec: string }, r: { key: string; value?: Partial<PublishedRow> }): Promise<void> {
  const d = current()
  const pub = pickPublished(r.value)
  const prev = pub.plaintext ? parsePlaintext(pub.plaintext) : null
  const at = parseChunkKey(`0:${r.key.slice(pubPrefix(s.owner).length)}`)
  if (!prev || !at) return
  if (pub.builder === k.pub && JSON.stringify(prev.cobuilders) === JSON.stringify(s.crew)) return
  // An old word of this device's, with a new date, would write over what another of yours has built there since: that
  // chunk waits, and goes out when you are next there, put together with theirs (hearFirst).
  if (await overtaken(s, at, k.pub, prev, pub.createdAt)) {
    for (const pl of prev.planes) {
      const key = chunkKey({ ...at, plane: pl.plane })
      const row = s.rows.get(key)
      if (row) { saveRow(s, key, { ...row, dirty: true }); if (!s.waiting.has(key)) s.waiting.set(key, 1) }
      else await mergeRow(store, s.owner, key, emptyRow(), { ...emptyRow(), dirty: true }, null)
    }
    arm(s)
    return
  }
  // The planes as published, each naming its revision and its first survey's date (§5.4), carried forward.
  let plain: LayerPlaintext = { planes: prev.planes.map((pl) => carriedPlane(pl, pub.createdAt)), cobuilders: [...s.crew] }
  let olds: OtherKey[] = []
  let newKey: { mine: Map<0 | 1, PlaneChanges>; groundAt: GroundAt } | null = null
  if (pub.builder !== k.pub) {
    // A new key holds until it can write every plane it starts from (§3.10, §3.10a): one that develops is carried by a later release.
    if (!plaintextWritable(prev)) throw new Held(NEWER_NEEDED)
    olds = await otherKeys(s, at, k.pub)
    if (olds.some((o) => o.valid && !plaintextWritable(o.plaintext))) throw new Held(NEWER_NEEDED)
    const groundAt = await groundsFor(at, [prev, ...olds.map((o) => o.plaintext)])
    const mine = changesOf(prev, groundAt, pub.createdAt)
    plain = startFrom(olds.filter((o) => o.valid).map((o) => ({ changes: changesOf(o.plaintext, groundAt, o.createdAt), createdAt: o.createdAt, builder: o.builder, id: o.id })), mine, groundAt, s.crew, { builder: k.pub, id: pub.eventId ?? '' })
    newKey = { mine, groundAt }
  }
  const createdAt = Math.max(Math.floor(d.now() / 1000), pub.createdAt + 1)
  const ev = await signLayer({ plaintext: plain, author: s.owner, base: at, sec: k.sec, createdAt, from: [prev, ...olds.map((o) => o.plaintext)] })
  const res = await pacedPublish(ev, () => mayPublish(s) && !s.closed)
  if (!res.ok) throw new Held('Sharing again soon.')
  const next: PublishedRow = { plaintext: plaintextJson(plain), eventId: ev.id, builder: k.pub, createdAt }
  await putMany(store, META, [{ key: r.key, value: next }]).catch(() => undefined)
  // Rows loaded this session see it too.
  for (const [key, row] of s.rows) if (pubKey(s.owner, key) === r.key) s.rows.set(key, { ...row, ...next })
  if (newKey) {
    const key = chunkKey({ ...at, plane: s.plane as 0 | 1 })
    if (host?.field()?.slot(key)?.own) await rebaseTo(s, key, plain, newKey.mine)
    await carryIn(s, at, plain, newKey.mine, newKey.groundAt, createdAt)
  }
  await emptyOlds(s, olds, at, createdAt)
}

/**
 * The canonical relay takes events replaceable by `d` at 3 a second per
 * connection (a burst of 8), and bags share that budget (cyberspace-relay
 * #50). Layers go out at most one per LAYER_GAP_MS, whoever sends them, and
 * a rate-limit refusal waits and tries again, longer each time, so a long
 * LOCAL-to-LIVE flush drains without tripping it or giving up.
 */
export const LAYER_GAP_MS = 500
export const RATE_BACKOFF_MS = 1_000
export const RATE_BACKOFF_MAX_MS = 16_000
export const RATE_TRIES = 6
let nextSendAt = 0
let sendQueue: Promise<unknown> = Promise.resolve()
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)))

/** Publish a layer, paced, retrying a rate-limit refusal with a growing wait; `still` is asked before every try (LOCAL never publishes). */
function pacedPublish(ev: NostrEvent, still: () => boolean): Promise<{ ok: boolean; reason?: string }> {
  const job = sendQueue.then(async () => {
    let backoff = RATE_BACKOFF_MS
    for (let i = 0; i < RATE_TRIES; i++) {
      await wait(nextSendAt - current().now())
      if (!still()) return { ok: false, reason: 'not sent: no longer LIVE' }
      nextSendAt = current().now() + LAYER_GAP_MS
      const res = await current().publish(ev).catch((err: unknown) => ({ ok: false, reason: String(err) }))
      if (res.ok || !isRateLimited(res.reason ?? '')) return res
      nextSendAt = current().now() + backoff
      backoff = Math.min(backoff * 2, RATE_BACKOFF_MAX_MS)
    }
    return { ok: false, reason: 'rate-limited' }
  })
  sendQueue = job.catch(() => undefined)
  return job
}

// ---------------------------------------------------------------------------------------------------------------
// Reading.

/** Chunks asked about in one filter. */
export const READ_BATCH = 25

/**
 * How many chunks out from yours others' layers are read from the relay: the
 * ring the field drew until 2026-12-09 (store/useTerrain.ts DRAW_RING). The
 * field holds more round you now (terrain/fieldRing.ts); past this ring what
 * it draws of others' layers comes from what this page holds or the device
 * kept (drawCached), never a read of the relay.
 */
export const READ_RING = 2

/**
 * The chunks round a place, in its plane, out to READ_RING on each axis (5 by
 * 5 by 5): the ones whose layers are read, in every mode, LIVE or LOCAL, as
 * shards are read wherever you stand (hooks/useDiscovery.ts). Another `ring`
 * goes that far across, and `rise` (the ring, unless given) that far up and down.
 */
export function chunksAround(at: Position, plane: number, ring = READ_RING, rise = ring): ChunkBase[] {
  const c = chunkOf(at.x, at.y, at.z, plane)
  const out: ChunkBase[] = []
  for (let dy = -rise; dy <= rise; dy++) for (let dz = -ring; dz <= ring; dz++) for (let dx = -ring; dx <= ring; dx++) {
    const b = { x: c.x + 32n * BigInt(dx), y: c.y + 32n * BigInt(dy), z: c.z + 32n * BigInt(dz), plane }
    if (b.x < 0n || b.y < 0n || b.z < 0n) continue
    out.push(b)
  }
  return out
}

/**
 * Builder keys' status, read from the relay at most once a minute per key; a
 * read that fails knows nothing yet. `hintsFor` gives where the keys were in
 * use (ShareDeps keyStatus `hints`), called by the lookup only when it looks
 * near first use, for the keys it reads for there. Asked with the keys found
 * valid before first (foundValid), then in `list`'s order: the lookup looks
 * near first use for the first keys while it has room.
 */
async function statusesOf(author: string, list: string[], hintsFor?: (keys: string[]) => Promise<Map<string, number>>): Promise<Map<string, KeyStatus>> {
  const out = new Map<string, KeyStatus>()
  const now = current().now()
  // The read this lookup starts in: one that ends during a later read holds its skipped keys from this one, not that.
  const pass = readPass
  const ask: string[] = []
  for (const k of new Set(list)) {
    const have = statuses.get(`${author}|${k}`)
    // A key the lookup had no room for waits for a later read and READ_EVERY_MS both: reads come every 2 s while you
    // move, and a lookup of a flooded author reads up to NEAR_PAGES_MAX pages of their moves.
    const fresh = have && now - have.at < STATUS_FRESH_MS && (!have.skip || have.skip.pass === pass || now - have.skip.at < READ_EVERY_MS)
    if (fresh) out.set(k, have.s)
    else ask.push(k)
  }
  // Keys found valid before first (foundValid), the rest in `list`'s order.
  const before = (k: string): number => (foundValid.has(`${author}|${k}`) ? 0 : 1)
  ask.sort((a, b) => before(a) - before(b))
  if (ask.length) {
    let got: Map<string, KeyStatus>
    const skipped = new Set<string>()
    try { got = await current().keyStatus(author, ask, hintsFor, skipped) } catch { got = new Map() }
    for (const k of ask) {
      const st = got.get(k) ?? 'unknown'
      out.set(k, st)
      if (st === 'valid') foundValid.add(`${author}|${k}`)
      if (st === 'void') foundValid.delete(`${author}|${k}`)
      // Unknown too (the relay did not answer, or the history is longer than the pages read), asked again after UNKNOWN_FRESH_MS, not on every read.
      // A key the lookup had no room for (other keys of the author took it, maybe throwaway keys claiming them) is asked again sooner:
      // on a later read, READ_EVERY_MS on, so the author's own key is not held back 30 s a time behind a flood of others.
      statuses.set(`${author}|${k}`, { s: st, at: st === 'unknown' ? now - STATUS_FRESH_MS + UNKNOWN_FRESH_MS : now, ...(st === 'unknown' && skipped.has(k) ? { skip: { pass, at: now } } : {}) })
    }
    while (foundValid.size > 2000) foundValid.delete(foundValid.values().next().value as string)
    while (statuses.size > 800) statuses.delete(statuses.keys().next().value as string)
  }
  return out
}

let reading: Promise<void> | null = null
/** At most one read of the chunks round you this often while you travel. */
export const READ_GAP_MS = 2_000
let lastRead = 0
let trailing: ReturnType<typeof setTimeout> | null = null
let readAgain = false

/**
 * Read the layers of the chunks round where you stand. `force` reads again
 * even when the chunks are the same. In every mode (HOP, WALK, TERRAIN) and
 * LIVE or LOCAL: blocks are part of cyberspace like shards, and reading is not
 * publishing (owner, 2026-11-25). It once ran only in TERRAIN while LIVE, and
 * only for the chunks within reach, so a visitor hopping or walking by saw
 * nothing.
 */
export function readNear(force = false): Promise<void> {
  const s = sessionFor()
  if (!s || !host || drawing === 0) return Promise.resolve()
  keepReading()
  const at = host.head()
  // The same chunks while you stay in the one you stand in: nothing to work out on every step.
  const c = chunkOf(at.x, at.y, at.z, s.plane)
  const rk = chunkKey(c)
  if (!force && rk === s.readKey) return reading ?? Promise.resolve()
  // The chunk you stand in first, then out from it: the ground under you is stacked and drawn first.
  const away = (b: ChunkBase): number => Math.max(
    Math.abs(Number((b.x - c.x) / 32n)),
    Math.abs(Number((b.y - c.y) / 32n)),
    Math.abs(Number((b.z - c.z) / 32n)),
  )
  const near = (): ChunkBase[] => chunksAround(at, s.plane).sort((a, b) => away(a) - away(b))
  // What this device kept of these chunks is drawn now, nearest first, before the relay is asked and whatever read is
  // under way: a read of the last ring (its key lookups can take a while) never holds back the chunks you came to.
  // Out to the field's whole ring across (terrain/fieldRing.ts), READ_RING up and down: the chunks past READ_RING are
  // drawn from the device alone. Up and down it stays as it was, which keeps the ids worked out on arriving (each a
  // region key) at 245 with a ring of three, not 343.
  // Once a chunk: while a read waits for its turn (READ_GAP_MS) this is asked again at every step.
  const drawn = !force && rk === s.drawnKey
  s.drawnKey = rk
  const ring = fieldRing(), bases = drawn ? null : near()
  if (bases) void drawCached(s, ahead.on ? [...bases, ...aheadBases(at, s.plane)] : ring > READ_RING ? chunksAround(at, s.plane, ring, READ_RING).sort((a, b) => away(a) - away(b)) : bases)
  const now = current().now()
  if (!force && now - lastRead < READ_GAP_MS) {
    trailing ??= setTimeout(() => { trailing = null; void readNear() }, READ_GAP_MS)
    return reading ?? Promise.resolve()
  }
  if (reading) { readAgain = true; return reading }
  lastRead = now
  s.readKey = rk
  reading = (async () => {
    const round = bases ?? near()
    try {
      if (ahead.on) await warmKeys(s, round)
      if (!s.closed) await readChunks(round)
    } catch { /* read again on the next move */ }
  })().finally(() => {
    reading = null
    if (readAgain) { readAgain = false; void readNear(true) }
  })
  return reading
}

/**
 * The chunks round the look centre that are not round you, nearest it first (terrain/lookCentre.ts): drawn from what
 * this device kept of them (drawLook), never asked of the relay.
 */
export function lookBases(look: Position | null, head: Position, plane: number): ChunkBase[] {
  if (!look) return []
  const hc = chunkOf(head.x, head.y, head.z, plane)
  const lc = chunkOf(look.x, look.y, look.z, plane)
  const apart = (b: ChunkBase, c: ChunkBase): number => Math.max(
    Math.abs(Number((b.x - c.x) / 32n)),
    Math.abs(Number((b.y - c.y) / 32n)),
    Math.abs(Number((b.z - c.z) / 32n)),
  )
  // The ring round the look centre is as wide as yours (and as shallow), and the chunks round you are drawn already (readNear).
  const ring = fieldRing()
  return chunksAround(look, plane, ring, READ_RING).filter((b) => apart(b, hc) > ring).sort((a, b) => apart(a, lc) - apart(b, lc))
}

/**
 * Others' layers in the chunks round the look centre (terrain/lookCentre.ts), from this device alone: what this page
 * already holds of them stays, and what the device kept of them (lib/terrain/layerCache.ts, with the builder-key
 * verdicts it kept) is drawn, nearest the look centre first. The relay is never asked for them (owner, 2026-12-03:
 * "chunks should load from memory, not relays ... or rather, from disk"): a chunk the device never kept shows only
 * what you built there over its generated ground, and others' builds come once the chunks round you reach it (readNear)
 * or a subscription already open brings them.
 */
export function drawLook(): Promise<void> {
  const s = sessionFor()
  if (!s || !host || drawing === 0) return Promise.resolve()
  const round = lookBases(host.look?.() ?? null, host.head(), s.plane)
  return round.length ? drawCached(s, round) : Promise.resolve()
}

/** The most chunks ahead drawn from the device at once (aheadBases). */
export const AHEAD_BASES_MAX = 256
/**
 * Others' layers in the chunks ahead that are drawn in full now (terrain/ahead.ts), past those round you: from this
 * device alone, as drawLook. Up and down only READ_RING, as round you.
 */
export function aheadBases(head: Position, plane: number): ChunkBase[] {
  if (!ahead.on) return []
  const c = chunkOf(head.x, head.y, head.z, plane), at = ahead.at.map(Math.floor)
  return fullOffsets().map((o) => o.map((v, i) => v - at[i]))
    .filter((d) => Math.abs(d[1]) <= READ_RING && Math.max(Math.abs(d[0]), Math.abs(d[2])) > READ_RING)
    // The first ranked only: the radius at the largest setting holds thousands of offsets, about as many as the even ring of three's.
    .slice(0, AHEAD_BASES_MAX)
    .map((d) => chunkOf(c.x + BigInt(32 * d[0]), c.y + BigInt(32 * d[1]), c.z + BigInt(32 * d[2]), plane))
}
export function drawAhead(): Promise<void> {
  const s = sessionFor()
  if (!s || !host || drawing === 0) return Promise.resolve()
  const bases = aheadBases(host.head(), s.plane)
  return bases.length ? drawCached(s, bases) : Promise.resolve()
}

/** One ask of the relay for layers: its lookup ids, and `since` for a read of what changed (none: in full). */
interface ReadBatch { ids: string[]; since?: number }

/**
 * The relay's asks for these lookup ids: in full for a chunk never read (or read in full longer than FULL_EVERY_S
 * ago), else only for what is newer than its last read (`since`, SINCE_OVERLAP_S before it), READ_BATCH at a time,
 * the chunks read at about the same time together.
 */
function readBatches(s: Session, ids: readonly string[], nowS: number): ReadBatch[] {
  const full: string[] = []
  const delta: string[] = []
  for (const id of ids) {
    const at = s.readAt.get(id)
    const whole = s.fullAt.get(id)
    if (at === undefined || whole === undefined || nowS - whole >= FULL_EVERY_S) full.push(id)
    else delta.push(id)
  }
  delta.sort((a, b) => s.readAt.get(a)! - s.readAt.get(b)!)
  const out: ReadBatch[] = []
  for (let i = 0; i < full.length; i += READ_BATCH) out.push({ ids: full.slice(i, i + READ_BATCH) })
  for (let i = 0; i < delta.length; i += READ_BATCH) {
    const ids2 = delta.slice(i, i + READ_BATCH)
    out.push({ ids: ids2, since: Math.max(0, s.readAt.get(ids2[0])! - SINCE_OVERLAP_S) })
  }
  return out
}

/** Whether `ev` is the version to keep over `was`: newer, and on a tie the lower id (NIP-01). */
const newerLayer = (ev: NostrEvent, was: NostrEvent | undefined): boolean => !was || ev.created_at > was.created_at || (ev.created_at === was.created_at && ev.id < was.id)

/** Read and stack the layers of these chunks (exported for tests). */
export async function readChunks(bases: ChunkBase[]): Promise<void> {
  const s = sessionFor()
  if (!s || bases.length === 0) return
  readPass++
  const d = current()
  const byLookup = new Map<string, ChunkBase>()
  for (const b of bases) byLookup.set(chunkRegionKey(b).lookupId, b)
  // What the device kept first (read once a session): a revisit asks the relay only for what changed since its last read.
  // Waited on for CACHE_LOAD_WAIT_MS at most: a database slow to answer, or one that never does (Safari can), leaves this
  // read to the relay in full, as before; the load still draws when it comes (drawCached).
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([loadCached(s, [...byLookup].map(([id, b]) => [id, b])), new Promise<void>((r) => { timer = setTimeout(r, CACHE_LOAD_WAIT_MS) })])
  clearTimeout(timer)
  if (s.closed) return
  // In batches: the relay sends at most 500 events for one filter, so a busy ring asked at once would lose its older layers.
  const askedAt = d.now(), startS = Math.floor(askedAt / 1000)
  const batches = readBatches(s, [...byLookup.keys()], startS)
  // A few batches at a time, not one after another (two waits for the relay, not five), and never more at once than
  // RELAY_AT_ONCE: the relay closes a client's oldest subscription past its cap, which may be one of the app's own.
  const events: NostrEvent[] = []
  const answers: Array<{ b: ReadBatch; ids: Set<string>; n: number }> = []
  await inParallel(batches, RELAY_AT_ONCE, async (b) => {
    const got = await d.query(b.since === undefined ? { kinds: [LAYER_KIND], '#d': b.ids } : { kinds: [LAYER_KIND], '#d': b.ids, since: b.since })
    events.push(...got)
    answers.push({ b, ids: new Set(got.map((e) => e.id)), n: got.length })
    chunkCacheRecord(b.since === undefined ? 'full' : 'delta', 1)
  })
  if (s.closed) return
  // A full answer within the relay's cap is the relay's whole set for its chunks: a layer kept from before that it no
  // longer holds (deleted there, or expired) leaves, as on a fresh load. One made within SINCE_OVERLAP_S stays: the
  // relay may not have stored it yet.
  for (const { b, ids, n } of answers) {
    if (b.since !== undefined || n >= READ_CAP) continue
    for (const id of b.ids) {
      const list = s.seen.get(id)
      if (!list) continue
      for (const [k, ev] of list) if (!ids.has(ev.id) && ev.created_at < startS - SINCE_OVERLAP_S) list.delete(k)
    }
  }
  for (const ev of events) {
    const shape = layerShape(ev)
    if (!shape || !byLookup.has(shape.lookupId)) continue
    const list = s.seen.get(shape.lookupId) ?? new Map<string, NostrEvent>()
    if (newerLayer(ev, list.get(ev.pubkey))) list.set(ev.pubkey, ev)
    s.seen.set(shape.lookupId, list)
  }
  // Read up to the moment the asks went out. An answer at the cap may have left out older ones: a read of what changed
  // asks from the same point again, a full one is read in full again.
  for (const { b, n } of answers) {
    for (const id of b.ids) {
      if (n >= READ_CAP && b.since !== undefined) continue
      s.readAt.set(id, startS)
      if (b.since === undefined && n < READ_CAP) s.fullAt.set(id, startS)
    }
  }
  // Every builder key here asked after together (each author's keys in one lookup, a few authors at a time), before
  // any chunk is stacked: a chunk three people built in never waits for three lookups one after another, nor the next
  // chunk for its own.
  // Each with where the key was first in use among all the chunks read (firstUseHints), as stackChunk asks: a status
  // asked here without it would be kept as unknown, and a naming found only near first use never found.
  // Each author's keys with the most layers here first (after keys found valid before, statusesOf): the lookup looks near
  // first use for the first keys while it has room (lib/terrain/builderStatus.ts NEAR_KEYS_MAX, NEAR_PAGES_MAX), so the
  // author's own key, which built the chunks, goes before throwaway keys with a layer or two claiming them. Throwaway
  // keys spread over more chunks than it can still go first; a key left out is asked again on a later read.
  const keysOf = new Map<string, Map<string, number>>()
  const reads: HintChunk[] = []
  for (const [lookupId, base] of byLookup) {
    const { list, byAuthor } = candidates(s, base, lookupId)
    reads.push({ list, rkey: chunkRegionKey(base).key, opens: { n: 0 } })
    for (const [author, ks] of byAuthor) {
      const counts = keysOf.get(author) ?? new Map<string, number>()
      for (const k of ks) counts.set(k, (counts.get(k) ?? 0) + 1)
      keysOf.set(author, counts)
    }
  }
  const mostFirst = (counts: Map<string, number>): string[] => [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)
  // A session closed meanwhile (another identity, a reset) asks nothing more: its lookups would only hold up the next one's.
  await inParallel([...keysOf], RELAY_AT_ONCE, ([author, counts]) => (s.closed ? Promise.resolve() : statusesOf(author, mostFirst(counts), firstUseHints(author, reads))))
  for (const [lookupId, base] of byLookup) {
    if (s.closed) return
    await stackChunk(s, base, lookupId)
    s.read.add(chunkKey(base))
    s.heardAt.set(chunkKey(base), askedAt)
  }
  updateCrewOf(s)
  keepCopy(s, [...byLookup.keys()])
}

// ---------------------------------------------------------------------------------------------------------------
// The device's copy of others' layers (lib/terrain/layerCache.ts).

/** The device's copy being written, one write after another (for tests: cacheSettled). */
let copying: Promise<void> = Promise.resolve()

/** For tests: the device's copy written as far as asked. */
export function cacheSettled(): Promise<void> {
  return copying
}

/** Those of `events` that are authentic (ShareDeps verifyMany). */
function authentic(events: NostrEvent[]): Promise<NostrEvent[]> {
  const d = current()
  if (events.length === 0) return Promise.resolve([])
  return d.verifyMany ? d.verifyMany(events).catch(() => []) : Promise.resolve(events.filter((ev) => d.verify(ev)))
}

/**
 * Read what the device kept of these chunks into the session, once a session each: their events (checked again
 * before they count: a kept row is trusted only as far as it is verified), the relay's last read of each (so the
 * next read asks only for what changed) and the verdicts kept for their builder keys. Resolves when every one asked
 * for is in, those another call is reading included.
 */
function loadCached(s: Session, chunks: ReadonlyArray<readonly [string, ChunkBase]>): Promise<void> {
  const d = current()
  const fresh: string[] = []
  for (const [id] of chunks) if (!s.cacheLoads.has(id)) fresh.push(id)
  if (fresh.length) {
    const cache = d.cache
    const p = !cache ? Promise.resolve() : (async () => {
      const t0 = performance.now()
      let got: Awaited<ReturnType<LayerCacheLike['load']>>
      try { got = await cache.load(s.owner, fresh) } catch { return }
      if (s.closed) return
      chunkCacheRecord('hit', got.chunks.size)
      chunkCacheRecord('miss', fresh.length - got.chunks.size)
      const good = new Set((await authentic([...got.chunks.values()].flatMap((c) => c.events))).map((ev) => ev.id))
      chunkCacheRecord('load', performance.now() - t0)
      if (s.closed) return
      for (const [id, c] of got.chunks) {
        // A relay read that answered for it while this load was under way decides: what it dropped stays dropped.
        if (s.readAt.has(id)) continue
        const list = s.seen.get(id) ?? new Map<string, NostrEvent>()
        const ids: string[] = []
        for (const ev of c.events) {
          if (!good.has(ev.id) || layerShape(ev)?.lookupId !== id) continue
          ids.push(ev.id)
          if (newerLayer(ev, list.get(ev.pubkey))) list.set(ev.pubkey, ev)
        }
        if (list.size) s.seen.set(id, list)
        // The relay's last read of it, unless this session read it since, and only when every row held up: a row thrown
        // out (or a check that could not run) leaves the chunk to be read in full, so nothing it held goes missing.
        if (ids.length === c.events.length) {
          if (c.readAt > 0) { s.readAt.set(id, c.readAt); if (c.fullAt > 0) s.fullAt.set(id, c.fullAt) }
          s.cached.set(id, { ids: ids.sort().join(','), readAt: c.readAt, fullAt: c.fullAt, visited: c.visited })
        }
      }
      for (const [k, v] of got.verdicts) { const was = s.verdicts.get(k); if (!was || was.at < v.at) s.verdicts.set(k, v) }
    })()
    for (const id of fresh) s.cacheLoads.set(id, p)
  }
  return Promise.all(chunks.map(([id]) => s.cacheLoads.get(id))).then(() => undefined)
}

/**
 * Draw what the device kept of these chunks, nearest first, at once: each with the builder-key verdicts the device
 * kept (cachedStatus), never asking the relay. The relay read that follows asks after every key again, as ever, and
 * takes the layers of one found void off the screen and out of the store. A chunk a relay read has stacked already
 * is left as that read drew it.
 */
async function drawCached(s: Session, bases: readonly ChunkBase[]): Promise<void> {
  if (ahead.on) {
    await warmKeys(s, bases)
    if (s.closed) return
  }
  const now = current().now()
  const pairs: Array<[string, ChunkBase]> = []
  for (const b of bases) {
    const id = chunkRegionKey(b).lookupId
    // Moved to the end: the session lets go of the ids met longest ago first.
    s.visited.delete(id)
    s.visited.set(id, now)
    if (s.cacheLoads.has(id)) continue
    pairs.push([id, b])
    const key = chunkKey(b)
    if (!s.others.has(key) && !s.arrived.has(key)) s.arrived.set(key, now)
  }
  // The diagnostics' arrivals, bounded: a chunk you passed before anything drew there is let go.
  while (s.arrived.size > 1000) s.arrived.delete(s.arrived.keys().next().value as string)
  // What the session holds per lookup id, bounded on a long trip (the oldest first; one let go is read again when met).
  for (const m of [s.visited, s.cacheLoads, s.readAt, s.fullAt, s.cached] as Array<Map<string, unknown>>) while (m.size > SESSION_IDS_MAX) m.delete(m.keys().next().value as string)
  if (pairs.length === 0 || !current().cache) return
  await loadCached(s, pairs)
  for (const [id, base] of pairs) {
    if (s.closed) return
    if (!s.seen.get(id)?.size || s.stacked.has(chunkKey(base))) continue
    await stackChunk(s, base, id, 'cache').catch(() => undefined)
  }
}

/** For tests: draw what the device kept of these chunks, as arriving at them does (readNear). */
export function drawCachedChunks(bases: ChunkBase[]): Promise<void> {
  const s = sessionFor()
  return s ? drawCached(s, bases) : Promise.resolve()
}

/**
 * A builder key's status for a draw from the device's copy: what this page found (a void found here always wins),
 * else the verdict the device kept, within VERDICT_MAX_AGE_MS; else unknown, and its layers wait for the relay.
 */
function cachedStatus(s: Session, author: string, key: string, now: number): KeyStatus {
  const here = statuses.get(`${author}|${key}`)
  if (here && here.s !== 'unknown') return here.s
  const kept = s.verdicts.get(`${author}|${key}`)
  return kept && now - kept.at < VERDICT_MAX_AGE_MS ? kept.status : 'unknown'
}

/**
 * Write what a relay read found to the device's copy: each chunk's layers whose signatures hold and whose key is not
 * void (the whole set, when it changed), its read and visit times (when they moved on enough to matter), the verdicts
 * decided for their keys, and every key found void, whose layers leave the copy in every chunk. Never awaited by a
 * read: a write that fails leaves the read as it was.
 */
function keepCopy(s: Session, ids: readonly string[]): void {
  const d = current()
  const cache = d.cache
  if (!cache || s.closed) return
  const now = d.now()
  // This device's own keys' layers are never kept here: their blocks are drawn from the device (candidates).
  const mine = new Set(deviceKeys(s.owner).map((k) => k.pub))
  const chunks: ChunkWrite[] = []
  const verdicts = new Map<string, { author: string; builder: string; status: Verdict; at: number }>()
  const voids = new Map<string, { author: string; builder: string; at: number }>()
  // A verdict is dated when the relay decided it (statusesOf), never when it is written: a status this page holds from
  // an earlier lookup (a key the last lookups had no room for) never pushes the 30 days on (cachedStatus).
  const due = (k: string, status: Verdict, at: number): boolean => {
    const was = s.verdicts.get(k)
    return !was || was.status !== status || at - was.at >= VERDICT_REWRITE_MS
  }
  for (const id of ids) {
    const readAt = s.readAt.get(id)
    if (readAt === undefined) continue
    const list: NostrEvent[] = []
    let voided = false
    for (const ev of s.seen.get(id)?.values() ?? []) {
      const shape = layerShape(ev)
      if (!shape || shape.lookupId !== id || mine.has(ev.pubkey)) continue
      const k = `${shape.author}|${ev.pubkey}`
      const st = statuses.get(k)
      if (st?.s === 'void') { voids.set(k, { author: shape.author, builder: ev.pubkey, at: st.at }); voided = true; continue }
      list.push(ev)
      if (st?.s === 'valid' && due(k, 'valid', st.at)) verdicts.set(k, { author: shape.author, builder: ev.pubkey, status: 'valid', at: st.at })
    }
    // Compared before any signature is looked at: a chunk read again unchanged costs nothing here.
    const idsNow = list.map((ev) => ev.id).sort().join(',')
    // A chunk holding a void key's layer is kept as never read in full: void may be a naming not found yet (a relay
    // that stored it late), and a layer left out here would never come back through a read of what changed. The next
    // session reads it in full once; this one still holds the event (s.seen), should the key turn out valid.
    const fullAt = voided ? 0 : s.fullAt.get(id) ?? 0
    const visited = s.visited.get(id) ?? now
    const had = s.cached.get(id)
    const changed = !had || had.ids !== idsNow
    if (!changed && readAt - had.readAt < READ_REWRITE_S && fullAt === had.fullAt && visited - had.visited < VISIT_REWRITE_MS) continue
    // A forged or malformed event is never written; neither is one past the DECK's limits (§6 checks 1 to 3).
    const events = changed ? list.filter((ev) => d.verify(ev) && serializedBytes(ev) <= LAYER_MAX_BYTES && freeTextWithinBounds(ev)) : undefined
    chunks.push({ lookupId: id, ...(events ? { events } : {}), readAt, fullAt, visited })
  }
  for (const [k, v] of voids) if (due(k, 'void', v.at)) verdicts.set(k, { ...v, status: 'void' })
  if (chunks.length === 0 && verdicts.size === 0) return
  // Taken as written now, so the next read does not write it all again while this write is under way; given back if
  // the write fails, or finds a chunk let go meanwhile, so the next read writes it whole.
  const was = new Map(chunks.map((c) => [c.lookupId, s.cached.get(c.lookupId)]))
  for (const c of chunks) {
    const ids2 = c.events ? c.events.map((ev) => ev.id).sort().join(',') : s.cached.get(c.lookupId)!.ids
    s.cached.set(c.lookupId, { ids: ids2, readAt: c.readAt, fullAt: c.fullAt, visited: c.visited })
  }
  const wasVerdicts = new Map([...verdicts.keys()].map((k) => [k, s.verdicts.get(k)]))
  const setNow = new Map<string, CachedVerdict>()
  for (const [k, v] of verdicts) { const nv = { status: v.status, at: v.at }; setNow.set(k, nv); s.verdicts.set(k, nv) }
  const giveBack = (ids2: Iterable<string>): void => { for (const id of ids2) { const w = was.get(id); if (s.cached.get(id) && w) s.cached.set(id, w); else s.cached.delete(id) } }
  const pulled = [...voids.keys()].filter((k) => verdicts.has(k)).length
  const owner = s.owner
  const w = { chunks, verdicts: [...verdicts.values()], voids: [...voids.values()].filter((v) => verdicts.has(`${v.author}|${v.builder}`)).map(({ author, builder }) => ({ author, builder })) }
  copying = copying.then(() => cache.save(owner, w)).then((r) => {
    // Pulled: the void keys' layers taken out of the device's copy (counted once per key a session, as its verdict is written).
    if (pulled) chunkCacheRecord('pulled', pulled)
    if (r?.missing.length) for (const id of r.missing) s.cached.delete(id)
  }, () => {
    giveBack(was.keys())
    for (const [k, v] of wasVerdicts) {
      const set = setNow.get(k)!
      // Changed since (a later read decided again): that stands.
      if (s.verdicts.get(k) !== set) continue
      // A void found this session stays void here (never an older 'valid' back over it), dated so the next read writes it again.
      if (set.status === 'void') s.verdicts.set(k, { status: 'void', at: set.at - VERDICT_REWRITE_MS })
      else if (v) s.verdicts.set(k, v)
      else s.verdicts.delete(k)
    }
  })
}

/**
 * How many asks of the relay a read has out at once (layer batches, then builder-key lookups): it used to be one.
 * The canonical relay keeps at most 10 subscriptions per client and closes the oldest past that, and the app holds
 * others of its own on the same connection.
 */
export const RELAY_AT_ONCE = 3

/** A chunk's layers being read, its region key, and how many of them have been opened for a first use. */
interface HintChunk { list: readonly NostrEvent[]; rkey: Uint8Array; opens: { n: number } }

/**
 * Where an author's builder keys were in use, for their status (ShareDeps keyStatus `hints`): the earliest of each
 * key's layers among `chunks` by created_at, and the earliest survey date among its layers opened with their chunk's
 * key (lib/terrain/builderStatus.ts layerFirstUse), oldest created_at first, FIRST_USE_OPENS a key at most. A layer
 * keeps only its newest version, so a chunk rebuilt yesterday has a late created_at and may still hold the key's
 * earliest survey: the nearest point to its naming. Each chunk opens at most FIRST_USE_OPENS, its dates past that read
 * from created_at: a flood of layers under throwaway keys opens a few, never all. Worked out only for the keys the
 * lookup asks for, when it looks near first use (statusesOf).
 */
function firstUseHints(author: string, chunks: readonly HintChunk[]): (keys: string[]) => Promise<Map<string, number>> {
  return async (ks) => {
    const out = new Map<string, number>()
    for (const k of ks) {
      const mine: Array<{ ev: NostrEvent; from: HintChunk }> = []
      for (const c of chunks) for (const ev of c.list) if (ev.pubkey === k && layerShape(ev)!.author === author) mine.push({ ev, from: c })
      if (mine.length === 0) continue
      mine.sort((a, b) => a.ev.created_at - b.ev.created_at)
      let at = mine[0].ev.created_at
      let opened = 0
      for (const { ev, from } of mine) {
        if (opened >= FIRST_USE_OPENS) break
        if (from.opens.n >= FIRST_USE_OPENS) continue
        from.opens.n++
        opened++
        at = Math.min(at, await layerFirstUse(ev, from.rkey))
      }
      out.set(k, at)
    }
    return out
  }
}

/** Run `f` over `items`, at most `n` at a time. */
async function inParallel<T>(items: readonly T[], n: number, f: (item: T) => Promise<unknown>): Promise<void> {
  let next = 0
  const lane = async (): Promise<void> => { while (next < items.length) await f(items[next++]) }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, lane))
}

/**
 * Whether a chunk's layers, everyone's and your other keys', have been read
 * from the relay this session (§3.10a rule 1: a writer reads them before it
 * offers DEVELOP, and holds the offer until it has).
 */
export function chunkRead(key: string): boolean {
  return sessionFor()?.read.has(key) ?? false
}

/**
 * Your claims on a chunk's plane as far as this device knows them (§3.10a
 * rules 1 and 3): what this device last published there, and your other
 * keys' layers read from the relay, whether or not this client can read the
 * plane (a ground it does not implement still claims). Each with its
 * `ground` and `surveyed`.
 */
export function authorClaims(key: string): Array<{ ground: number; surveyed: number }> {
  const s = sessionFor()
  if (!s) return []
  const out: Array<{ ground: number; surveyed: number }> = []
  const row = s.rows.get(key)
  const pl = publishedOf(s, key)?.pl
  if (pl?.survey && row) out.push({ ground: pl.ground ?? 2, surveyed: readSurveyed(pl, row.createdAt) })
  for (const c of s.mineClaims.get(key) ?? []) out.push({ ground: c.ground, surveyed: c.surveyed })
  return out
}

/**
 * Whether a counted layer at a chunk is by someone else whose home it is in
 * (§7.2): then only that home owner's claims count there, and a develop of
 * yours would count for nobody, so DEVELOP is not offered (§3.10a rule 1).
 */
export function homeOwnerHere(key: string): boolean {
  const s = sessionFor()
  const base = parseChunkKey(key)
  const others = s?.others.get(key)?.layers
  if (!s || !base || !others?.length) return false
  const d = current()
  const me = d.me() || null
  return countedLayers(others, stackView(me, base), d.muted(), Math.floor(d.now() / 1000)).some((l) => l.author !== me && l.author !== s.owner && inHome(l.author, base))
}

/**
 * Whose layer a cell shows, as the chunk was last drawn (the Stack's winner, §7): an author's pubkey, or null where it
 * shows the base (nobody changed it) or the chunk has not been drawn. Your own blocks show as yours (the identity).
 * The swarm pod asks it (store/useTerrain.ts strikeResists): someone else's block resists a missile.
 */
export function cellAuthor(key: string, cell: number): string | null {
  const v = sessionFor()?.views.get(key)
  if (!v) return null
  const i = v.from[cell]
  return i >= 0 ? v.layers[i]?.author ?? null : null
}

/**
 * Whether a chunk is in someone else's home (§7.2), as far as this device can tell: any author whose layers it has
 * read anywhere round you, other than those in `not` (you), whose 27-chunk home holds the chunk. The swarm pod's
 * griefing rule C asks it (lib/swarm/swarmRules.ts GRIEF_RULE). A home whose owner has never built near is unknown here,
 * and the strike lands as a standard take.
 */
export function othersHomeHere(key: string, not: readonly string[] = []): boolean {
  const s = sessionFor()
  const base = parseChunkKey(key)
  if (!s || !base) return false
  const seen = new Set<string>(not)
  for (const c of s.others.values()) for (const l of c.layers) {
    if (seen.has(l.author)) continue
    seen.add(l.author)
    if (inHome(l.author, base)) return true
  }
  return false
}

/**
 * Whether the develop this device made at a chunk (dated `developed`) was
 * published again as a survey of the same date by an earlier build of this
 * app (cyberspace #130's Note): the develop then goes out again
 * (publishChunk, restore).
 */
export function rewrittenDevelop(key: string, developed: number): boolean {
  const s = sessionFor()
  const pl = s ? publishedOf(s, key)?.pl : null
  const row = s?.rows.get(key)
  return !!pl && !!row && pl.survey && isGroundRevision(pl.ground) && readSurveyed(pl, row.createdAt) === developed
}

/**
 * The layers of a chunk that §6's cheap checks keep (authentic, tags, limits), mutes removed, no more authors than
 * the Stack can count, this device's own keys left out; and each author's builder keys among them, to ask after.
 */
function candidates(s: Session, base: ChunkBase, lookupId: string): { list: NostrEvent[]; allowed: Set<string>; byAuthor: Map<string, string[]> } {
  const d = current()
  const mine = new Set(deviceKeys(s.owner).map((k) => k.pub))
  const muted = d.muted()
  // The cheap checks of §6 first (authentic, tags, limits), mutes removed, and no more authors than the Stack can count,
  // before any author's movement actions are asked for: a flood of forged layers costs no lookups.
  const nowSec = Math.floor(d.now() / 1000)
  const list = [...(s.seen.get(lookupId)?.values() ?? [])]
    .filter((ev) => !mine.has(ev.pubkey) && d.verify(ev) && serializedBytes(ev) <= LAYER_MAX_BYTES && freeTextWithinBounds(ev))
    .filter((ev) => { const sh = layerShape(ev); return !!sh && !muted.has(sh.author) })
  const view = stackView(d.me() || null, base)
  const allowed = new Set(countedLayers(list.map((ev) => ({ author: layerShape(ev)!.author, createdAt: ev.created_at })), view, muted, nowSec).map((l) => l.author))
  const byAuthor = new Map<string, string[]>()
  for (const ev of list) {
    const shape = layerShape(ev)!
    if (!allowed.has(shape.author)) continue
    byAuthor.set(shape.author, [...(byAuthor.get(shape.author) ?? []), ev.pubkey])
  }
  return { list, allowed, byAuthor }
}

/** A layer as last read, counted: what it draws, and the claim it makes for your other keys (§3.10a rule 1). */
interface Decoded { layer: StackLayer; claim: MineClaim | null }

/**
 * Each chunk's layers as last read and counted, by event id. A layer event is the same every time it is read (its
 * id is the hash of all it says, and its chunk's key and grounds are fixed), so while its builder key stays valid it
 * reads the same: the read every READ_EVERY_MS, and on every chunk crossed, opens only what is new. Its key's
 * status is asked every time, so a retirement still voids it at once. Holds only what the chunk's view holds.
 */
const decodedOf = new WeakMap<Session, Map<string, Map<string, Decoded>>>()

/**
 * What this device last shared of a chunk, as the relay has it, where that is newer than what is kept: storage took
 * nothing as it went out. Without it the device would take what it said there for never said, and leave it standing on
 * the relay. Before anything there is settled (letGo).
 */
async function catchUpOwn(s: Session, base: ChunkBase, lookupId: string, rkey: Uint8Array): Promise<void> {
  const mine = builderKnown(s.owner) ? builderRecord(s.owner)?.current : null
  const sent = mine ? [...(s.seen.get(lookupId)?.values() ?? [])].filter((ev) => ev.pubkey === mine && layerShape(ev)?.author === s.owner) : []
  if (!sent.length) return
  const key = chunkKey(base), d = current()
  await rowOf(s, key, false)
  for (const ev of sent.sort((a, b) => b.created_at - a.created_at)) {
    const row = s.rows.get(key)
    // Sent by a key since replaced: the next version starts from that one, as ever (§5.6).
    if (s.closed || !row || ev.created_at <= row.createdAt || (row.builder !== null && row.builder !== mine)) return
    const r = await readLayer(ev, { verify: d.verify, key: rkey, lookupId, ground: (plane, rev) => groundOf({ ...base, plane }, rev), keyStatus: async () => 'valid' }).catch(() => null)
    const now = s.rows.get(key)
    if (r?.status !== 'counted' || !now || s.closed || ev.created_at <= now.createdAt) continue
    saveRow(s, key, { ...now, plaintext: plaintextJson(r.plaintext), eventId: ev.id, builder: ev.pubkey, createdAt: ev.created_at })
    return
  }
}

/**
 * Everyone else's valid layers in a chunk (§6), mutes removed; this device's own keys are left out (its blocks are
 * drawn from the device). `from` 'cache': a draw from the device's copy (drawCached), its keys' status as this page
 * or the device knows it (cachedStatus), never asked of the relay; left undone when a relay read has stacked the chunk
 * meanwhile, which decides.
 */
async function stackChunk(s: Session, base: ChunkBase, lookupId: string, from: 'relay' | 'cache' = 'relay'): Promise<void> {
  if (s.closed) return
  const d = current()
  const key = chunkKey(base)
  const { list, allowed, byAuthor } = candidates(s, base, lookupId)
  const { key: rkey } = chunkRegionKey(base)
  if (from === 'relay') await catchUpOwn(s, base, lookupId, rkey)
  const here: HintChunk[] = [{ list, rkey, opens: { n: 0 } }]
  const status = new Map<string, KeyStatus>()
  if (from === 'relay') for (const [author, ks] of byAuthor) for (const [k, st] of await statusesOf(author, ks, firstUseHints(author, here))) status.set(`${author}|${k}`, st)
  else { const now = d.now(); for (const [author, ks] of byAuthor) for (const k of ks) status.set(`${author}|${k}`, cachedStatus(s, author, k, now)) }
  const memo = decodedOf.get(s) ?? new Map<string, Map<string, Decoded>>()
  decodedOf.set(s, memo)
  const had = memo.get(key)
  const kept = new Map<string, Decoded>()
  const layers: StackLayer[] = []
  const claims: MineClaim[] = []
  let unsure = false
  for (const ev of list) {
    const shape = layerShape(ev)!
    if (!allowed.has(shape.author)) continue
    const st = status.get(`${shape.author}|${ev.pubkey}`) ?? 'unknown'
    // Only a key this device found to be yours before: a layer that merely carries your name holds nothing up.
    if (from === 'relay' && st === 'unknown' && shape.author === s.owner && cachedStatus(s, shape.author, ev.pubkey, d.now()) === 'valid') unsure = true
    const again = st === 'valid' ? had?.get(ev.id) : undefined
    // A key not known for now (the relay did not answer): its layer does not count this time, as ever, but what it
    // read is kept for when the key is known again.
    if (st === 'unknown' && had?.has(ev.id)) kept.set(ev.id, had.get(ev.id)!)
    if (again) {
      kept.set(ev.id, again)
      layers.push(again.layer)
      if (again.claim) claims.push(again.claim)
      continue
    }
    const r = await readLayer(ev, {
      verify: d.verify, key: rkey, lookupId,
      ground: (plane, rev) => groundOf({ ...base, plane }, rev),
      keyStatus: async () => st,
    }).catch(() => null)
    if (r?.status !== 'counted') {
      // One of your other keys' layers here that cannot be read yet (its key not checked, or it does not open): it may claim the plane,
      // so it counts as a claim for the offer rule, and DEVELOP is not offered (§3.10a rule 1, failing closed). A retired key's never does.
      if (shape.author === s.owner && !(r?.status === 'dropped' && r.why === 'builder key not valid')) claims.push({ ground: -1, surveyed: ev.created_at, builder: ev.pubkey, id: ev.id })
      continue
    }
    layers.push(r.layer)
    // Your other keys' claims here, from the plaintext: a plane this client sets aside still claims (§3.10a rule 1).
    const pl = shape.author === s.owner ? r.plaintext.planes.find((p) => p.plane === s.plane) : undefined
    const claim = pl?.survey ? { ground: pl.ground ?? 2, surveyed: readSurveyed(pl, ev.created_at), builder: ev.pubkey, id: ev.id } : null
    if (claim) claims.push(claim)
    kept.set(ev.id, { layer: r.layer, claim })
  }
  if (s.closed) return
  // A relay read stacked this chunk while the device's copy was being opened: it decides (a key it found void stays off).
  if (from === 'cache') {
    if (s.stacked.has(key)) return
    // A key this page found void since the statuses above were taken: that layer is not drawn, and the relay read redraws.
    if (layers.some((l) => statuses.get(`${l.author}|${l.builder}`)?.s === 'void')) return
  } else {
    s.stacked.add(key)
    if (unsure) s.unsure.add(key)
    else s.unsure.delete(key)
  }
  if (kept.size) memo.set(key, kept)
  else memo.delete(key)
  // Claims feed what you publish (§3.10a): only a relay read decides them, never the device's copy (a key retired since may be in it).
  if (from === 'relay') {
    if (claims.length) s.mineClaims.set(key, claims)
    else s.mineClaims.delete(key)
  }
  const before = s.others.get(key)
  const next: ChunkLayers = { layers }
  if (from === 'relay') setTimeout(() => void letGo(s, key).catch(() => undefined), 0)
  if (layers.length === 0) {
    // Nothing here to wait for (a draw from the device's copy with nothing counted still waits for the relay).
    if (from === 'relay') s.arrived.delete(key)
    if (before) { s.others.delete(key); othersChanges++; host?.redisplay(key) }
    return
  }
  if (before && sameLayers(before, next)) return
  s.others.set(key, next)
  if (!before) othersChanges++
  const came = s.arrived.get(key)
  if (came !== undefined) { s.arrived.delete(key); chunkCacheRecord(from === 'cache' ? 'first:cache' : 'first:relay', d.now() - came) }
  host?.redisplay(key)
}

function sameLayers(a: ChunkLayers, b: ChunkLayers): boolean {
  if (a.layers.length !== b.layers.length) return false
  const ids = new Set(a.layers.map((l) => l.id))
  return b.layers.every((l) => ids.has(l.id))
}

/** "You build on theirs": the authors whose newest layer you have read here lists you (§8). */
function updateCrewOf(s: Session): void {
  const me = current().me()
  const newest = new Map<string, StackLayer>()
  for (const c of s.others.values()) for (const l of c.layers) { const n = newest.get(l.author); if (!n || withinRank(l, n) < 0) newest.set(l.author, l) }
  const list = [...newest.values()].filter((l) => l.author !== me && l.cobuilders.includes(me)).map((l) => l.author).sort()
  const was = useShare.getState().crewOf
  if (was.length !== list.length || was.some((p, i) => p !== list[i])) useShare.setState({ crewOf: list })
}
