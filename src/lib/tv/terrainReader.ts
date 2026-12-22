/**
 * terrainReader.ts: Cyberspace TV's reader of TERRAIN's blocks, as of a
 * moment on the tape.
 *
 * Kept apart from the viewer's own TERRAIN session (store/terrainShare.ts):
 * TV reads the chunks round the avatar on screen, not round you, and as of
 * the tape's time, not now. What it reads:
 *
 * - The block layers (kind 33339, DECK-0009 §5) of each chunk asked for,
 *   from the canonical relay, read ahead of the shot as TV's bag scan is
 *   (store/useTvTerrain.ts asks for the chunk of every beat, then the 26
 *   round it and the ring beyond for the borders). Once read, a chunk is
 *   kept for the run: per-chunk caching.
 * - Each layer checked by §6 (lib/terrain/layerReader.ts): authentic, its
 *   tags and limits, a builder key valid for its author (§4.4, from the
 *   author's movement actions), it opens with the chunk's region key, and
 *   its plaintext well formed.
 * - The chunk's region key derived here from the chunk's own corner (any
 *   reader can: the h5 region of a public coordinate), into a cache of this
 *   reader's own (regionKey), dropped with the reader when TV ends. Never
 *   the keyring: nothing here holds a key where RESCAN ALL or the Secrets
 *   list would find it (review of #390). A reader that has ended (end())
 *   stops where it is: no further question to a relay, no key derived.
 * - A layer published while its author's chain was in a no-broadcast
 *   stretch (spec §8.13: the tutorial) is skipped: any of the author's
 *   movement actions fetched for it carries the tag, those in the
 *   NB_LOOKBACK_S before its publish to NB_SKEW_S after it, for clocks
 *   that differ (asked once per author for a batch of
 *   chunks), or failing any there, the newest few at or before it. Layers
 *   are signed by builder keys and never carry the tag themselves (one that
 *   does is skipped too). A read that cannot tell, or finds no action at all,
 *   leaves the layer out and the chunk is read again later: TV never shows
 *   what may be a tutorial's. The limit: a layer published long after a
 *   tutorial (past the look-back, with untagged actions between) shows,
 *   with whatever cells of the tutorial it still carries.
 *
 * As of tape time (asOf). A layer is replaceable, one per builder key per
 * chunk, so the relay keeps only each one's newest version: its changed
 * cells, when it was last published (created_at) and when its plane was
 * first surveyed (`surveyed`). So, at tape time t:
 *
 * - a layer published at or before t is that author's blocks exactly as they
 *   stood at t (it has not changed since), and counts whole;
 * - a layer published after t says nothing certain about its cells at t (an
 *   older version, now gone, may have stood then): its cells are left out,
 *   kept as `later` for the ghost and the burst a later change animates
 *   (owner, 2026-11-28: ghost unpublished edits until the burst), and only
 *   its surveys dated at or before t count, so the ground it surveyed shows;
 * - the Stack (§7, lib/terrain/blockLayer.ts resolveStack) is then the one
 *   every reader uses, from nobody's seat: no viewer rank and no follows, so
 *   TV shows everyone the same blocks (only a home owner ranks first inside
 *   their home). Muted authors are left out, as TV leaves their moves out.
 *
 * The ground (generateChunk, in the blocks worker) is asked through the
 * deps and cached here, as are the stacked blocks, by what went into them
 * (ChunkAsOf `signature`); what the drawn set needs is never let go (pin).
 *
 * Watching only: nothing here makes a signature, publishes or stores anything.
 */

import type { Filter } from 'nostr-tools/filter'
import { regionKeyAt } from '../shardCrypto'
import { noBroadcast } from '../noBroadcast'
import { ACTION_KIND, type NostrEvent } from '../events'
import { CELLS, chunkKey, type ChunkBase } from '../terrain/coords'
import {
  LAYER_KIND, LAYER_MAX_BYTES, baseRevision, countedLayers, freeTextWithinBounds, inHome, layerShape, resolveStack, serializedBytes, surveysOf,
  type StackLayer, type StackView,
} from '../terrain/blockLayer'
import { readLayer, type KeyStatus } from '../terrain/layerReader'
import { layerFirstUse } from '../terrain/builderStatus'
import { OPEN_GROUND, type BaseGround, type GroundRevision } from '../terrain/groundRevision'

/** What the reader talks to: the canonical relay, the builder keys' status, the ground, and whom the viewer blocked. */
export interface TvTerrainDeps {
  /** Read from the canonical relay alone; throws when it could not be heard (never taken for "none"). */
  query: (filter: Filter) => Promise<NostrEvent[]>
  /**
   * What an author's movement actions say of some of their builder keys
   * (lib/terrain/builderStatus.ts), with where each was in use (`hints`: the
   * earliest layer this reader has seen it sign, unix s), so the naming is
   * looked for there first.
   */
  keyStatus: (author: string, keys: string[], hints?: ReadonlyMap<string, number>) => Promise<Map<string, KeyStatus>>
  /** A chunk's generated ground at a revision (the blocks worker's generateChunk). */
  ground: (base: ChunkBase, revision: GroundRevision) => Promise<Uint8Array>
  verify: (ev: NostrEvent) => boolean
  /** Authors left off TV (store/useMutes). */
  muted: () => ReadonlySet<string>
  /** Milliseconds. */
  now: () => number
}

/** Lookup ids asked for in one question. */
export const TV_READ_BATCH = 25
/** The relay sends at most this many events for one filter: an answer this long may be cut off, and is asked again in halves. */
export const TV_RELAY_CAP = 500
/** A chunk whose read failed, or left a layer undecided, is read again after this long (ms). */
export const TV_READ_AGAIN_MS = 20_000
/**
 * A chunk a layer landed in whose read again failed is asked for again after
 * this long, then after twice as long each time, REREAD_MOST_MS at most (ms).
 * One pause for the whole reader when the relay did not answer, however many
 * chunks wait; a chunk's own when only something about its layers is not
 * known yet, so that it holds up no other.
 */
export const REREAD_FIRST_MS = 12_000
export const REREAD_MOST_MS = 5 * 60_000
/**
 * Once the relay is reachable again (relayBack) the pauses end: asked for
 * within this long, at random (ms), and like that once each BACK_EVERY_MS at most.
 */
export const BACK_SPREAD_MS = 3_000
export const BACK_EVERY_MS = 60_000
/** How many times a chunk whose layers cannot all be decided is asked for again, until there is news of it (Due). */
export const UNDECIDED_TRIES = 6
/** The pause after `times` failures running: up to a quarter shorter, at random. */
export function rereadPause(times: number, random: () => number = Math.random): number {
  return Math.round(Math.min(REREAD_MOST_MS, REREAD_FIRST_MS * 2 ** (times - 1)) * (1 - random() / 4))
}
/** Chunks kept read, the least lately used let go first (never one pinned: the drawn set and its neighbours). */
export const TV_CHUNKS_KEPT = 1024
/**
 * Bytes of decoded layers kept across those chunks: each decoded plane is
 * 128 KB of values (a value per cell) plus its list of changed cells (8
 * bytes each), and a layer may hold both planes, so a busy layer can be
 * 0.75 MB. The stream runs all day: past this, the least lately used
 * chunks go (never a pinned one).
 */
export const TV_LAYER_BYTES_KEPT = 64 * 1024 * 1024
/** Stacked chunks kept (32 KB each), and grounds (32 KB each). */
export const TV_BLOCKS_KEPT = 256
export const TV_GROUNDS_KEPT = 256
/** Failed reads remembered (for TV_READ_AGAIN_MS), and layers' no-broadcast verdicts kept. */
export const TV_FAILED_KEPT = 4096
export const TV_VERDICTS_KEPT = 4096
/** How long a builder key's status is trusted (ms); an unknown one is asked again sooner. */
export const TV_STATUS_FRESH_MS = 10 * 60_000
export const TV_UNKNOWN_FRESH_MS = 30_000
/** How far before a layer's publish its author's movement actions are looked through for the no-broadcast tag (s). */
export const NB_LOOKBACK_S = 15 * 60
/**
 * And how far after it (s): clocks differ between a builder's devices and
 * the relay, so a tagged action dated just after a layer's publish hides
 * the layer too.
 */
export const NB_SKEW_S = 2 * 60
/** Builder keys whose first use (the hint keyStatus looks from) one reader keeps. */
export const TV_FIRST_USE_KEPT = 4096
/** Layers opened for their survey dates in one batch at most (noteFirstUse). */
export const TV_FIRST_USE_OPENS = 16
/** Pages of an author's actions read for one no-broadcast window, at most (TV_RELAY_CAP each). */
export const NB_WINDOW_PAGES = 4
/** The longest span (s) of layers whose windows are merged into one question: a building session. */
export const NB_GROUP_MAX_S = 30 * 60
/** Region keys kept by one reader: one a chunk, 32 bytes and a lookup id. */
export const TV_KEYS_KEPT = 512

/**
 * How much one reader keeps and asks at once. TV's own (TV_READER_LIMITS)
 * are the caps above, with no bound on questions out. A far focus's reader
 * (store/useTvTerrain.ts startFarTerrain) keeps less on a phone, asks at most
 * a few batches at a time, and drops a queued batch's chunks that are no
 * longer drawn (the focus moved on) before it asks for them.
 */
export interface TvReaderLimits {
  chunks: number
  layerBytes: number
  blocks: number
  grounds: number
  keys: number
  /** Batches of TV_READ_BATCH asked at once at most; the rest wait their turn. */
  batchesInFlight: number
  /** A waiting batch asks only for its chunks still pinned (drawn, or read by what is drawn) when its turn comes. */
  dropUnpinned: boolean
  /** A chunk whose first read failed, or left a layer undecided, is due again like one a layer landed in (readDue asks; TV has no such tick). */
  retryUnread: boolean
}
export const TV_READER_LIMITS: TvReaderLimits = {
  chunks: TV_CHUNKS_KEPT, layerBytes: TV_LAYER_BYTES_KEPT, blocks: TV_BLOCKS_KEPT, grounds: TV_GROUNDS_KEPT, keys: TV_KEYS_KEPT,
  batchesInFlight: Infinity, dropUnpinned: false, retryUnread: false,
}
/** A far focus's batches out at once, at most (review of #1257: the owner, do not overload the relay). */
export const FAR_BATCHES_IN_FLIGHT = 3
/** A far focus's reader: TV's caps, halved on a phone; FAR_BATCHES_IN_FLIGHT; and what is no longer drawn never asked for. */
export function farReaderLimits(phone: boolean): TvReaderLimits {
  const t = TV_READER_LIMITS
  const k = phone ? 0.5 : 1
  return {
    chunks: t.chunks * k, layerBytes: t.layerBytes * k, blocks: t.blocks * k, grounds: t.grounds * k, keys: t.keys * k,
    batchesInFlight: FAR_BATCHES_IN_FLIGHT, dropUnpinned: true, retryUnread: true,
  }
}

/** The chunk's region key as anyone derives it from its corner (DECK-0009 §2.2, the same for both planes). No cache. */
export function chunkRegionKeyOf(base: Pick<ChunkBase, 'x' | 'y' | 'z'>): { key: Uint8Array; lookupId: string } {
  const rk = regionKeyAt({ x: base.x, y: base.y, z: base.z }, 5, 5)
  return { key: rk.key, lookupId: rk.lookupId }
}

// ---------------------------------------------------------------------------------------------------------------
// As of tape time.

/** The Stack as TV reads it (§7): nobody's seat, so the same for every viewer; a home owner first inside their home. */
export function tvStackView(base: ChunkBase): StackView {
  return { me: null, follows: new Set(), home: (author) => inHome(author, base) }
}

/**
 * A layer published after tape time `t`, as the Stack may count it at `t`:
 * its surveys of `plane` dated at or before `t`, and none of its cells (they
 * are not known as of `t`). Null when nothing of it counts then. Its date
 * and co-builders are left out too, so it never counts as its author's
 * newest list (§8) over a layer that counts whole.
 */
export function surveyOnly(l: StackLayer, plane: 0 | 1, t: number): StackLayer | null {
  const planes = l.planes.filter((p) => p.plane === plane && p.survey && p.surveyed <= t).map((p) => ({ ...p, changed: [] }))
  return planes.length ? { ...l, createdAt: -1, cobuilders: [], planes } : null
}

/**
 * Split a chunk's counted layers at tape time `t` (see the header): those
 * that count whole, those published later, and the list the Stack reads
 * (the first, plus the later ones' surveys up to `t`).
 */
export function layersAsOf(layers: readonly StackLayer[], plane: 0 | 1, t: number): { counted: StackLayer[]; later: StackLayer[]; stack: StackLayer[] } {
  const counted = layers.filter((l) => l.createdAt <= t)
  const later = layers.filter((l) => l.createdAt > t)
  const stack: StackLayer[] = [...counted]
  for (const l of later) { const s = surveyOnly(l, plane, t); if (s) stack.push(s) }
  return { counted, later, stack }
}

/** What a chunk shows as of a tape time. */
export interface ChunkAsOf {
  base: ChunkBase
  key: string
  /** The layers that count whole: published at or before tape time. */
  layers: StackLayer[]
  /** Layers published after tape time: their cells are a ghost until then (a later change draws it). */
  later: StackLayer[]
  /** The list the Stack reads. */
  stack: StackLayer[]
  /** A counted survey at or before tape time (§7.5): the ground shows. */
  surveyed: boolean
  /** The base revision (§7.5): open ground (0) where a develop comes first (§3.10a), its cells empty. */
  baseRevision: BaseGround | null
  /** Some counted layer changed a cell of this plane: drawn even where nothing surveys it. */
  cells: boolean
  /** What went into the blocks: the same signature, the same blocks (and mesh). */
  signature: string
}

/**
 * A chunk to read again: how many times running its layers could not all be
 * decided, and from when it may be asked for (ms). `news`: a layer landed in
 * it just now, so it waits for nothing. Past UNDECIDED_TRIES it is not asked
 * for until there is news of it, it is drawn anew (pin) or the relay is back.
 * `hurried`: its pause was cut short by news of another chunk, once a pause.
 */
interface Due {
  base: ChunkBase
  undecided: number
  from: number
  news: boolean
  hurried: boolean
}

interface ChunkRead {
  /** Every layer that counts by §6, at any time; mutes and tape time are applied as asked. */
  layers: StackLayer[]
  /** Their decoded size (TV_LAYER_BYTES_KEPT). */
  bytes: number
  /** When read (ms), and whether something was left undecided (read again after TV_READ_AGAIN_MS). */
  at: number
  /** Until when (ms) every layer that landed in it is known: when its read was asked, or since then as long as it was listened to (heard). */
  known: number
  partial: boolean
  /** Whether a layer that came could not be decided (partial, but not for a cut-off answer alone). */
  undecided: boolean
}

const xyzKey = (b: Pick<ChunkBase, 'x' | 'y' | 'z'>): string => `${b.x.toString(16)}:${b.y.toString(16)}:${b.z.toString(16)}`

/** The decoded size of some layers: each plane's values and its changed cells. */
export function layerBytes(layers: readonly StackLayer[]): number {
  let n = 0
  for (const l of layers) for (const p of l.planes) n += p.values.byteLength + 8 * p.changed.length
  return n
}

/**
 * What a chunk shows after a read that left something open: what counted in
 * the read before stays, unless its builder key's newer layer counts now or
 * is decided not to (`refused`). `listed`: the builder keys whose layers the
 * chunk's list named, when that list came in complete: one no longer in it
 * goes. Null when the list may be cut off, and then nothing goes for that.
 */
export function keepShown(had: readonly StackLayer[], got: readonly StackLayer[], refused: ReadonlySet<string>, listed: ReadonlySet<string> | null): StackLayer[] {
  const by = new Map(had.filter((l) => !refused.has(l.builder) && (!listed || listed.has(l.builder))).map((l) => [l.builder, l]))
  for (const l of got) { const was = by.get(l.builder); if (!was || l.createdAt >= was.createdAt) by.set(l.builder, l) }
  return [...by.values()]
}

/**
 * Whether an answer may be cut off: it filled the limit asked, or the relay's
 * own cap (the canonical relay's max_limit is 500, and a filter with no limit
 * or a larger one gets 500 at most: checked 2026-11-28).
 */
export function cutOff(got: readonly unknown[], limit?: number): boolean {
  return got.length >= Math.min(limit ?? TV_RELAY_CAP, TV_RELAY_CAP)
}

/** Thrown inside a reader that has ended: whatever it was doing stops there. */
class ReaderEnded extends Error {
  constructor() { super('TV terrain reader ended') }
}

/** Put a key last in a Map's order (lately used). */
function touch<K, V>(m: Map<K, V>, k: K, v: V): void {
  m.delete(k)
  m.set(k, v)
}

/** Let the oldest entries go past `cap`, never one `keep` says to keep. */
function trim<K, V>(m: Map<K, V>, cap: number, keep: (k: K, v: V) => boolean = () => false, gone: (v: V) => void = () => {}): void {
  if (m.size <= cap) return
  for (const [k, v] of m) {
    if (m.size <= cap) break
    if (keep(k, v)) continue
    m.delete(k)
    gone(v)
  }
}

/**
 * One reader a TV run. `prepare` reads chunks (each once, kept); `asOf` and
 * `blocksAsOf` answer from what was read. `end` drops it all, its region
 * keys too, and stops anything still under way.
 */
export class TvTerrainReader {
  /** Bumped whenever a chunk read lands: what was worked out from the reads may have changed. */
  version = 0
  private ended = false
  private keys = new Map<string, { key: Uint8Array; lookupId: string }>()
  private chunks = new Map<string, ChunkRead>()
  private bytesHeld = 0
  /** Chunks never let go (by xyz): the drawn set and what its meshes and light read. */
  private pinned = new Set<string>()
  private failedAt = new Map<string, number>()
  /** Chunks a layer landed in since they were read (readAgain): read again, whatever was read before; until one read of it is whole. */
  private due = new Map<string, Due>()
  /** How many times running the relay did not answer for them, and when any may be asked for next (rereadPause). */
  private rereads = { failed: 0, from: 0 }
  /** When the relay was last found reachable again, and the last time given out for that (soon). */
  private backAt = -Infinity
  private soonAt = -Infinity
  /** A question from readDue is out. */
  private askingDue = false
  /** Whether a chunk due may be asked for again now. */
  private mayAsk(d: Due, now: number): boolean {
    return d.undecided <= UNDECIDED_TRIES && !this.before(this.rereads.from, now) && !this.before(d.from, now)
  }
  /** Whether it is still before `from`. Never longer than the longest pause, should the clock be set back. */
  private before(from: number, now: number): boolean { return now < from && from - now <= REREAD_MOST_MS }
  private inFlight = new Map<string, Promise<void>>()
  private statuses = new Map<string, { s: KeyStatus; at: number }>()
  /** The earliest `created_at` among the layers each builder key signed, as read (the hint keyStatus looks from). */
  private firstUse = new Map<string, number>()
  /** The `created_at` of the layer opened for each key's first use (noteFirstUse). */
  private firstUseOpened = new Map<string, number>()
  /** Layers by event id: shown (true) or in a no-broadcast stretch (false). */
  private broadcastable = new Map<string, boolean>()
  private blocks = new Map<string, { xyz: string; p: Promise<Uint8Array | null> }>()
  /** Grounds asked for, by chunk and revision: each made once (in the blocks worker) and kept. */
  private grounds = new Map<string, { xyz: string; p: Promise<Uint8Array> }>()
  /** Batches being asked now, and those waiting their turn (TvReaderLimits batchesInFlight). */
  private batchesOut = 0
  private batchesPeak = 0
  private turns: (() => void)[] = []

  constructor(private deps: TvTerrainDeps, readonly limits: TvReaderLimits = TV_READER_LIMITS) {}

  /** Batches being asked now, and the most there have been at once (tests). */
  batchesInFlight(): { now: number; peak: number } {
    return { now: this.batchesOut, peak: this.batchesPeak }
  }

  /** Wait for a turn to ask (at most batchesInFlight out at once). */
  private async turn(): Promise<void> {
    if (this.batchesOut < this.limits.batchesInFlight) this.batchesOut++
    else await new Promise<void>((go) => this.turns.push(go))
    this.batchesPeak = Math.max(this.batchesPeak, this.batchesOut)
  }

  /** A batch is done: its turn goes to the next waiting, if any. */
  private turnDone(): void {
    const next = this.turns.shift()
    if (next) next()
    else this.batchesOut--
  }

  /** TV ended: everything let go, the region keys too; nothing more is asked of a relay. */
  end(): void {
    this.ended = true
    // Those waiting their turn go now (each with a turn of its own, given back as it ends) and find the reader ended: nothing more is asked.
    const waiting = this.turns
    this.turns = []
    for (const go of waiting) { this.batchesOut++; go() }
    this.keys.clear()
    this.chunks.clear()
    this.bytesHeld = 0
    this.pinned.clear()
    this.failedAt.clear()
    this.due.clear()
    this.inFlight.clear()
    this.statuses.clear()
    this.firstUse.clear()
    this.firstUseOpened.clear()
    this.broadcastable.clear()
    this.blocks.clear()
    this.grounds.clear()
  }

  /** Whether end() was called. */
  get isEnded(): boolean {
    return this.ended
  }

  private alive(): void {
    if (this.ended) throw new ReaderEnded()
  }

  /** A chunk's region key, kept by this reader alone (never the keyring), until it ends. */
  regionKey(base: Pick<ChunkBase, 'x' | 'y' | 'z'>): { key: Uint8Array; lookupId: string } {
    this.alive()
    const k = xyzKey(base)
    let v = this.keys.get(k)
    if (!v) {
      v = chunkRegionKeyOf(base)
      this.keys.set(k, v)
      trim(this.keys, this.limits.keys)
    }
    return v
  }

  /** How many region keys this reader holds (tests). */
  keysHeld(): number {
    return this.keys.size
  }

  /** The chunks never to let go while they are drawn (by corner; either plane). */
  pin(bases: Iterable<Pick<ChunkBase, 'x' | 'y' | 'z'>>): void {
    const was = this.pinned
    this.pinned = new Set([...bases].map(xyzKey))
    // One given up on (UNDECIDED_TRIES) and drawn anew starts over.
    for (const [k, d] of this.due) if (d.undecided > UNDECIDED_TRIES && this.pinned.has(k) && !was.has(k)) { d.undecided = 0; d.from = 0 }
  }

  /** A question to the relay, unless the reader ended (before or while it was out). */
  private async ask(f: Filter): Promise<NostrEvent[]> {
    this.alive()
    const got = await this.deps.query(f)
    this.alive()
    return got
  }

  /** Until when (ms) what landed in this chunk is known, or null while it is not read. */
  knownTo(base: Pick<ChunkBase, 'x' | 'y' | 'z'>): number | null {
    return this.chunks.get(xyzKey(base))?.known ?? null
  }

  /** The relay was heard now on these chunks: what landed in them until now is read, or due (owe, readAgain). */
  heard(bases: readonly ChunkBase[], now: number): void {
    for (const b of bases) { const c = this.chunks.get(xyzKey(b)); if (c) c.known = Math.max(c.known, now) }
  }

  /** A layer landed in these chunks: read again when they are drawn (readDue). One due already keeps its pause and its tries. */
  owe(bases: readonly ChunkBase[], from = 0): void {
    for (const b of bases) if (!this.due.has(xyzKey(b))) this.due.set(xyzKey(b), { base: b, undecided: 0, from, news: false, hurried: false })
  }

  /** Whether this layer counts in what was read of its chunk. */
  counts(base: Pick<ChunkBase, 'x' | 'y' | 'z'>, layerId: string): boolean {
    return this.chunks.get(xyzKey(base))?.layers.some((l) => l.id === layerId) ?? false
  }

  /** Whether a chunk (either plane) has been read. */
  has(base: Pick<ChunkBase, 'x' | 'y' | 'z'>): boolean {
    return this.chunks.has(xyzKey(base))
  }

  /** Read the chunks not read yet (or in which a layer landed); resolves once all of them have been tried. Never throws. */
  async prepare(bases: readonly ChunkBase[]): Promise<void> {
    await this.readChunks(bases, false)
  }

  /** `prepare`; `retry`: those due after a read that failed too, once their pause is over (readDue alone asks for them). */
  private async readChunks(bases: readonly ChunkBase[], retry: boolean): Promise<void> {
    if (this.ended) return
    const now = this.deps.now()
    const want = new Map<string, ChunkBase>()
    const waits: Promise<void>[] = []
    /** Those of them due, or due should this read fail (retryUnread), and what was read of them before. */
    const again = new Map<string, { due: Due; had: ChunkRead | undefined }>()
    for (const b of bases) {
      const k = xyzKey(b)
      if (want.has(k)) continue
      const busy = this.inFlight.get(k)
      if (busy) { waits.push(busy); continue }
      const had = this.chunks.get(k)
      const due = this.due.get(k)
      if (due && !due.news && !(retry && this.mayAsk(due, now))) continue
      if (had && !due && !(had.partial && now - had.at >= TV_READ_AGAIN_MS)) continue
      const failed = this.failedAt.get(k)
      if (!due && failed !== undefined && now - failed < TV_READ_AGAIN_MS) continue
      if (due || this.limits.retryUnread) again.set(k, { due: due ?? { base: b, undecided: 0, from: 0, news: false, hurried: false }, had })
      this.due.delete(k)
      want.set(k, b)
    }
    const list = [...want.values()]
    for (let i = 0; i < list.length; i += TV_READ_BATCH) {
      const batch = list.slice(i, i + TV_READ_BATCH)
      let failed = false
      const job = this.askBatch(batch).then((answered) => {
        // The relay answers: nothing waits for it any more.
        if (answered) this.rereads = { failed: 0, from: 0 }
      }, () => {
        if (this.ended) return
        failed = true
        const at = this.deps.now()
        for (const b of batch) touch(this.failedAt, xyzKey(b), at)
        trim(this.failedAt, TV_FAILED_KEPT)
      }).finally(() => {
        for (const b of batch) this.inFlight.delete(xyzKey(b))
        this.settleDue(batch, again, failed, now)
      })
      for (const b of batch) this.inFlight.set(xyzKey(b), job)
      waits.push(job)
    }
    await Promise.all(waits)
  }

  /** A moment just ahead, for the first question to a relay that is back (BACK_SPREAD_MS, BACK_EVERY_MS). */
  private soon(now: number): number {
    // One further ahead than it can be is from a clock since set back.
    const last = this.soonAt > now + BACK_EVERY_MS + BACK_SPREAD_MS ? -Infinity : this.soonAt
    return Math.max(now, last + BACK_EVERY_MS) + Math.round(Math.random() * BACK_SPREAD_MS)
  }

  /**
   * The relay is reachable again after it was not (the live subscription is
   * open again: store/useTvTerrain.ts farTerrainTick): what waits out a pause
   * is asked for in a moment (readDue), all of it together, and what was
   * given up on too. `missed`: the chunks a layer landed in meanwhile, as
   * the relay tells it now; they are asked for with the others.
   */
  relayBack(missed: readonly ChunkBase[] = []): void {
    if (this.ended) return
    this.backAt = this.deps.now()
    this.endPauses(this.backAt, missed)
  }

  private endPauses(now: number, missed: readonly ChunkBase[] = []): void {
    const at = this.soon(now)
    let used = missed.length > 0
    // One due already keeps its count of tries, and is brought forward below.
    this.owe(missed, at)
    if (this.before(this.rereads.from, now) && at < this.rereads.from) { this.rereads = { failed: Math.min(this.rereads.failed, 2), from: at }; used = true }
    for (const d of this.due.values()) {
      const givenUp = d.undecided > UNDECIDED_TRIES
      if (!givenUp && !(this.before(d.from, now) && at < d.from)) continue
      if (givenUp) d.undecided = 0
      d.from = at
      used = true
    }
    if (used) this.soonAt = at
  }

  /**
   * After a batch: which of its chunks that were due are due still. One not
   * read waits with all the others for the relay (rereads); one read, but
   * with a layer left undecided, waits a pause of its own. `asked`: when.
   */
  private settleDue(batch: ChunkBase[], again: ReadonlyMap<string, { due: Due; had: ChunkRead | undefined }>, failed: boolean, asked: number): void {
    if (this.ended) return
    const now = this.deps.now()
    // The same luck for the whole batch: chunks that wait alike are asked for in one question again.
    const luck = Math.random()
    let unread = false
    let open = false
    let news = false
    for (const b of batch) {
      const k = xyzKey(b)
      const was = again.get(k)
      if (!was) continue
      const got = this.chunks.get(k)
      const read = got !== undefined && got !== was.had
      if (!read) unread = true
      else if (got.undecided) open = true
      else if (was.due.news) news = true
      // A layer landed in it meanwhile (readAgain): due already.
      if (this.due.has(k)) continue
      if (!read) {
        // One let go of meanwhile is read anew when it is wanted again.
        if (got || this.pinned.has(k)) this.due.set(k, { ...was.due, from: 0, news: false })
      } else if (got.undecided) {
        const undecided = was.due.undecided + 1
        this.due.set(k, { base: b, undecided, from: now + rereadPause(undecided, () => luck), news: false, hurried: was.due.hurried && was.due.from === 0 })
      }
    }
    // Two batches that failed together are one failure.
    if (failed && unread && !this.before(this.rereads.from, now)) this.rereads = { failed: this.rereads.failed + 1, from: now + rereadPause(this.rereads.failed + 1, () => luck) }
    // News read whole: no chunk waits on (each still has its tries, and the pause after one asked early is its own).
    if (news) for (const d of this.due.values()) if (!d.hurried) { d.from = 0; d.hurried = true }
    // Asked before the relay came back, and lost after: that says nothing of the relay now.
    if ((failed && unread || open) && asked < this.backAt) this.endPauses(now)
  }

  /**
   * Ask again for the chunks still due after a read of them failed, once
   * their pause is over, and only those drawn now (pin): one batch at a time
   * until the relay answers, then as many as may be out. `skip`: those
   * somebody else draws, unless not read at all yet (what is drawn beside
   * them needs them). Cheap: from the far focus's tick.
   */
  readDue(skip?: (key: string) => boolean): void {
    if (this.ended || this.askingDue || this.due.size === 0) return
    const now = this.deps.now()
    if (this.before(this.rereads.from, now)) return
    const most = this.rereads.failed > 0 ? TV_READ_BATCH : TV_READ_BATCH * Math.min(this.limits.batchesInFlight, FAR_BATCHES_IN_FLIGHT)
    const list: ChunkBase[] = []
    for (const [k, d] of this.due) {
      if (list.length === most) break
      if (!this.pinned.has(k)) {
        if (!this.chunks.has(k)) this.due.delete(k)
      } else if (this.mayAsk(d, now) && !this.inFlight.has(k) && !(this.chunks.has(k) && skip?.(chunkKey(d.base)))) list.push(d.base)
    }
    if (list.length === 0) return
    // What was not known about a builder key last time is asked again too, not remembered.
    for (const [k, v] of this.statuses) if (v.s === 'unknown') this.statuses.delete(k)
    this.askingDue = true
    void this.readChunks(list, true).finally(() => { this.askingDue = false })
  }

  /**
   * Read these chunks again now, whatever was read before (a layer landed in
   * one: store/useTvTerrain.ts farTerrainTick). What was read stays
   * drawn until the new read is in; a read already under way is let finish
   * first, as it may have missed the layer. News waits for no pause: only
   * asking again after a read that failed does (readDue).
   */
  async readAgain(bases: readonly ChunkBase[]): Promise<void> {
    if (this.ended) return
    for (const b of bases) this.due.set(xyzKey(b), { base: b, undecided: 0, from: 0, news: true, hurried: false })
    const busy = bases.map((b) => this.inFlight.get(xyzKey(b))).filter((p): p is Promise<void> => p !== undefined)
    if (busy.length) await Promise.all(busy)
    await this.prepare(bases)
  }

  /**
   * One batch, in its turn (batchesInFlight). With dropUnpinned, its chunks
   * no longer pinned by then (the focus moved on while it waited) are not
   * asked for: unread, and asked for again if they are wanted again. Whether
   * anything was asked and answered.
   */
  private async askBatch(batch: ChunkBase[]): Promise<boolean> {
    await this.turn()
    try {
      this.alive()
      const still = this.limits.dropUnpinned ? batch.filter((b) => this.pinned.has(xyzKey(b))) : batch
      if (still.length) await this.readBatch(still)
      return still.length > 0
    } finally {
      this.turnDone()
    }
  }

  private async readBatch(bases: ChunkBase[]): Promise<void> {
    const byLookup = new Map<string, ChunkBase>()
    for (const b of bases) byLookup.set(this.regionKey(b).lookupId, b)
    const layerAsk = { kinds: [LAYER_KIND], '#d': [...byLookup.keys()], limit: TV_RELAY_CAP }
    // What lands from here on may not be in the answer, however long the rest of this read takes.
    const known = this.deps.now()
    const events = await this.ask(layerAsk)
    // Possibly cut off at the limit: asked again in halves, down to one chunk, which is then kept as partial.
    const cut = cutOff(events, layerAsk.limit)
    if (cut && bases.length > 1) {
      const half = Math.ceil(bases.length / 2)
      await this.readBatch(bases.slice(0, half))
      await this.readBatch(bases.slice(half))
      return
    }
    // The newest per builder key per chunk (the relay keeps one; another may send an older copy).
    const seen = new Map<string, Map<string, NostrEvent>>()
    for (const ev of events) {
      const shape = layerShape(ev)
      if (!shape || !byLookup.has(shape.lookupId)) continue
      const list = seen.get(shape.lookupId) ?? new Map<string, NostrEvent>()
      const was = list.get(ev.pubkey)
      if (!was || ev.created_at > was.created_at || (ev.created_at === was.created_at && ev.id < was.id)) list.set(ev.pubkey, ev)
      seen.set(shape.lookupId, list)
    }
    // The cheap checks of §6 first (authentic, tags, limits), before any lookup: a flood of forged layers costs none.
    const d = this.deps
    const cheap = new Map<string, NostrEvent[]>()
    for (const [lookupId, list] of seen) cheap.set(lookupId, [...list.values()].filter((ev) => d.verify(ev) && serializedBytes(ev) <= LAYER_MAX_BYTES && freeTextWithinBounds(ev)))
    // Each key's earliest layer here, for its first use (noteFirstUse): one opened a key at most, and few a batch.
    const earliest = new Map<string, { ev: NostrEvent; base: ChunkBase }>()
    for (const [lookupId, list] of cheap) for (const ev of list) {
      const was = earliest.get(ev.pubkey)
      if (!was || ev.created_at < was.ev.created_at) earliest.set(ev.pubkey, { ev, base: byLookup.get(lookupId)! })
    }
    let opens = 0
    for (const { ev, base } of earliest.values()) if (await this.noteFirstUse(ev, base, opens < TV_FIRST_USE_OPENS)) opens++
    this.alive()
    trim(this.firstUse, TV_FIRST_USE_KEPT)
    trim(this.firstUseOpened, TV_FIRST_USE_KEPT)
    // The no-broadcast verdicts of the whole batch, asked once per author.
    await this.judgeBroadcast([...cheap.values()].flat())
    for (const [lookupId, base] of byLookup) {
      const got = await this.stackChunk(base, lookupId, cheap.get(lookupId) ?? [])
      const { partial } = got
      this.alive()
      const k = xyzKey(base)
      const had = this.chunks.get(k)
      const layers = had && (partial || cut) ? keepShown(had.layers, got.layers, got.refused, cut ? null : new Set((cheap.get(lookupId) ?? []).map((ev) => ev.pubkey))) : got.layers
      this.bytesHeld -= had?.bytes ?? 0
      const bytes = layerBytes(layers)
      touch(this.chunks, k, { layers, bytes, at: d.now(), known, partial: partial || cut, undecided: partial })
      this.bytesHeld += bytes
      this.failedAt.delete(k)
      this.evictChunks(k)
    }
    this.version++
  }

  /**
   * The earliest time a layer says its builder key was in use, kept as the
   * key's hint (TvTerrainDeps keyStatus): its own `created_at`, or a plane's
   * first survey (`surveyed`), which is earlier. A layer keeps only its
   * newest version, so its `created_at` can be days after the key was named,
   * thousands of the author's actions later; a survey's date stays where the
   * build began. Opened only for a key whose status is not known yet, and
   * only its earliest layer, TV_FIRST_USE_OPENS a batch at most: a flood of
   * layers under throwaway keys opens a few, never all. A
   * date is only where to look: the key counts only on a naming the author
   * signed (lib/terrain/builderStatus.ts).
   */
  private async noteFirstUse(ev: NostrEvent, base: ChunkBase, mayOpen: boolean): Promise<boolean> {
    let at = ev.created_at
    const author = layerShape(ev)?.author
    const st = author ? this.statuses.get(`${author}|${ev.pubkey}`) : undefined
    // Opened once a key, unless an earlier layer of it comes: a key past this batch's opens is opened in a later one.
    const openedAt = this.firstUseOpened.get(ev.pubkey)
    const open = mayOpen && (!st || st.s === 'unknown') && (openedAt === undefined || ev.created_at < openedAt)
    if (open) {
      touch(this.firstUseOpened, ev.pubkey, ev.created_at)
      at = await layerFirstUse(ev, this.regionKey(base).key)
    }
    const was = this.firstUse.get(ev.pubkey)
    if (was === undefined || at < was) touch(this.firstUse, ev.pubkey, at)
    return open
  }

  /** Let the least lately used chunks go past the caps, never a pinned one or the one just read. */
  private evictChunks(justRead: string): void {
    for (const [k, c] of this.chunks) {
      if (this.chunks.size <= this.limits.chunks && this.bytesHeld <= this.limits.layerBytes) break
      if (k === justRead || this.pinned.has(k)) continue
      this.chunks.delete(k)
      this.due.delete(k)
      this.bytesHeld -= c.bytes
    }
  }

  /** A chunk's layers that count by §6, those in no-broadcast stretches left out (judgeBroadcast has judged them). */
  private async stackChunk(base: ChunkBase, lookupId: string, list: NostrEvent[]): Promise<{ layers: StackLayer[]; partial: boolean; refused: Set<string> }> {
    const d = this.deps
    let partial = false
    /** The builder keys whose layer is decided, and does not count. */
    const refused = new Set<string>()
    const shown: NostrEvent[] = []
    for (const ev of list) {
      const ok = noBroadcast(ev) ? false : this.broadcastable.get(ev.id)
      if (ok === undefined) partial = true
      else if (ok) shown.push(ev)
      else refused.add(ev.pubkey)
    }
    const byAuthor = new Map<string, string[]>()
    for (const ev of shown) { const a = layerShape(ev)!.author; byAuthor.set(a, [...(byAuthor.get(a) ?? []), ev.pubkey]) }
    const status = new Map<string, KeyStatus>()
    for (const [author, ks] of byAuthor) for (const [k, st] of await this.statusesOf(author, ks)) status.set(`${author}|${k}`, st)
    this.alive()
    const { key } = this.regionKey(base)
    const layers: StackLayer[] = []
    for (const ev of shown) {
      const r = await readLayer(ev, {
        verify: d.verify, key, lookupId,
        ground: (plane, rev) => this.groundOf({ ...base, plane }, rev),
        keyStatus: async (author, builder) => status.get(`${author}|${builder}`) ?? 'unknown',
      }).catch(() => null)
      this.alive()
      if (r === null || r.status === 'pending') partial = true
      else if (r.status === 'counted') layers.push(r.layer)
      else refused.add(ev.pubkey)
    }
    return { layers, partial, refused }
  }

  /**
   * Judge whether layers may be shown on TV (spec §8.13: not published during
   * the tutorial), into `broadcastable`. A layer is hidden when ANY movement
   * action of its author in its window carries the tag: the NB_LOOKBACK_S
   * before its publish to NB_SKEW_S after it (clocks differ, so a tagged
   * action dated just after the publish hides it too).
   *
   * Per author, the windows that overlap are merged (a building session's
   * layers, NB_GROUP_MAX_S at most) and asked as one, paged back while an
   * answer fills the relay's limit (windowOf): a busy walker's 17 minutes
   * ran past 500 actions (701 for the owner on 2026-12-01), and one cut-off
   * answer used to leave the layer undecided for good, asked again every
   * read. A merged window that cannot be read whole is asked layer by
   * layer; one that still cannot leaves its layer undecided. A layer with no
   * action in its window (a long build held still) is judged by the newest
   * few before its publish. No action at all, or no answer, leaves it
   * undecided (left out, the chunk read again later).
   */
  private async judgeBroadcast(events: NostrEvent[]): Promise<void> {
    const byAuthor = new Map<string, NostrEvent[]>()
    for (const ev of events) {
      if (noBroadcast(ev) || this.broadcastable.has(ev.id)) continue
      const a = layerShape(ev)!.author
      byAuthor.set(a, [...(byAuthor.get(a) ?? []), ev])
    }
    const own = (author: string, moves: NostrEvent[]): NostrEvent[] => moves.filter((m) => m.kind === ACTION_KIND && m.pubkey === author && this.deps.verify(m))
    const decide = (ev: NostrEvent, fetched: NostrEvent[]): void => {
      if (fetched.length === 0) return
      touch(this.broadcastable, ev.id, !fetched.some(noBroadcast))
      trim(this.broadcastable, TV_VERDICTS_KEPT)
    }
    /** An answer, or null when the relay could not be heard (the reader ending is not swallowed). */
    const tryAsk = async (f: Filter): Promise<NostrEvent[] | null> => {
      try { return await this.ask(f) } catch (e) {
        if (e instanceof ReaderEnded) throw e
        return null
      }
    }
    /**
     * Every action of `author` from `since` to `until`, paged back
     * NB_WINDOW_PAGES at most; 'dense' when there is more than that (or a
     * whole page from one second), 'trouble' when the relay did not answer.
     */
    const windowOf = async (author: string, since: number, until: number): Promise<NostrEvent[] | 'dense' | 'trouble'> => {
      const seen = new Map<string, NostrEvent>()
      let top = until
      for (let page = 0; page < NB_WINDOW_PAGES; page++) {
        const f = { kinds: [ACTION_KIND], authors: [author], since, until: top, limit: TV_RELAY_CAP }
        const got = await tryAsk(f)
        if (got === null) return 'trouble'
        let fresh = 0
        for (const e of got) if (!seen.has(e.id)) { seen.set(e.id, e); fresh++ }
        if (!cutOff(got, f.limit)) return own(author, [...seen.values()])
        // A whole page from one second: no filter reaches past it.
        if (fresh === 0) return 'dense'
        // `until` keeps its own second: what was left of it comes in the next page.
        top = Math.min(...got.map((e) => e.created_at))
      }
      return 'dense'
    }
    const inWindow = (ev: NostrEvent) => (m: NostrEvent): boolean => m.created_at <= ev.created_at + NB_SKEW_S && m.created_at >= ev.created_at - NB_LOOKBACK_S
    const judge = async (author: string, ev: NostrEvent, moves: NostrEvent[]): Promise<void> => {
      const near = moves.filter(inWindow(ev))
      if (near.length) { decide(ev, near); return }
      const last = await tryAsk({ kinds: [ACTION_KIND], authors: [author], until: ev.created_at + NB_SKEW_S, limit: 5 })
      if (last) decide(ev, own(author, last).filter((m) => m.created_at <= ev.created_at + NB_SKEW_S))
    }
    for (const [author, layers] of byAuthor) {
      const groups: NostrEvent[][] = []
      for (const ev of [...layers].sort((a, b) => a.created_at - b.created_at)) {
        const g = groups[groups.length - 1]
        const overlaps = g && ev.created_at - NB_LOOKBACK_S <= g[g.length - 1].created_at + NB_SKEW_S && ev.created_at - g[0].created_at <= NB_GROUP_MAX_S
        if (overlaps) g.push(ev)
        else groups.push([ev])
      }
      // A relay that did not answer is not asked again for this author's other layers: they stay undecided, read again later.
      groups: for (const g of groups) {
        const moves = await windowOf(author, g[0].created_at - NB_LOOKBACK_S, g[g.length - 1].created_at + NB_SKEW_S)
        if (moves === 'trouble') break
        if (moves !== 'dense') { for (const ev of g) await judge(author, ev, moves); continue }
        if (g.length === 1) continue
        // The merged window had too many actions to read whole: each layer's own, read whole or not at all.
        for (const ev of g) {
          const own1 = await windowOf(author, ev.created_at - NB_LOOKBACK_S, ev.created_at + NB_SKEW_S)
          if (own1 === 'trouble') break groups
          if (own1 !== 'dense') await judge(author, ev, own1)
        }
      }
    }
  }

  /** Builder keys' status, kept a while per key; a read that fails knows nothing yet. */
  private async statusesOf(author: string, keys: string[]): Promise<Map<string, KeyStatus>> {
    const out = new Map<string, KeyStatus>()
    const now = this.deps.now()
    const ask: string[] = []
    for (const k of new Set(keys)) {
      const have = this.statuses.get(`${author}|${k}`)
      if (have && now - have.at < (have.s === 'unknown' ? TV_UNKNOWN_FRESH_MS : TV_STATUS_FRESH_MS)) out.set(k, have.s)
      else ask.push(k)
    }
    if (ask.length) {
      this.alive()
      let got: Map<string, KeyStatus>
      const hints = new Map<string, number>()
      for (const k of ask) { const t = this.firstUse.get(k); if (t !== undefined) hints.set(k, t) }
      try { got = await this.deps.keyStatus(author, ask, hints) } catch { got = new Map() }
      this.alive()
      for (const k of ask) {
        const st = got.get(k) ?? 'unknown'
        out.set(k, st)
        this.statuses.set(`${author}|${k}`, { s: st, at: now })
      }
      trim(this.statuses, 2000)
    }
    return out
  }

  /** What a chunk shows at tape time `t` (seconds), or null while it is not read. */
  asOf(base: ChunkBase, t: number): ChunkAsOf | null {
    const xk = xyzKey(base)
    const read = this.chunks.get(xk)
    if (!read) return null
    // Lately used: the last to be let go.
    touch(this.chunks, xk, read)
    const plane = base.plane as 0 | 1
    const view = tvStackView(base)
    // §7.1 against the real clock (a layer dated past it is not counted yet), mutes removed, at most 64 authors.
    const live = countedLayers(read.layers, view, this.deps.muted(), Math.floor(this.deps.now() / 1000))
    const { counted, later, stack } = layersAsOf(live, plane, t)
    const rev = baseRevision(surveysOf(stack, plane, view))
    const cells = counted.some((l) => l.planes.some((p) => p.plane === plane && p.changed.length > 0))
    const ids = (ls: StackLayer[]): string => ls.map((l) => l.id).sort().join(',')
    const key = chunkKey(base)
    const surveyedBy = stack.filter((l) => l.createdAt === -1)
    return { base, key, layers: counted, later, stack, surveyed: rev !== null, baseRevision: rev, cells, signature: `${key}|${rev ?? '-'}|${ids(counted)}|${ids(surveyedBy)}` }
  }

  /** Whether a chunk has a counted survey at or before `t`; null while it is not read. */
  surveyedAsOf(base: ChunkBase, t: number): boolean | null {
    const a = this.asOf(base, t)
    return a ? a.surveyed : null
  }

  /**
   * A chunk's blocks at tape time `t` by the Stack: the ground at the base
   * revision where it is surveyed, open space where not, each changed cell
   * its winner's. Null for a chunk not read yet, or with nothing in it then.
   * Cached by signature (never letting go a pinned chunk's).
   */
  blocksAsOf(base: ChunkBase, t: number): Promise<Uint8Array | null> {
    const a = this.asOf(base, t)
    if (!a || (!a.surveyed && !a.cells) || this.ended) return Promise.resolve(null)
    const had = this.blocks.get(a.signature)
    if (had) { touch(this.blocks, a.signature, had); return had.p }
    const made = this.compose(a)
    const xyz = xyzKey(base)
    const entry = { xyz, p: made }
    this.blocks.set(a.signature, entry)
    made.catch(() => { if (this.blocks.get(a.signature) === entry) this.blocks.delete(a.signature) })
    // Pinned chunks keep only their newest stacking: an older one of the same chunk (before a layer's publish on tape) may go.
    const newest = new Map<string, string>()
    for (const [k, v] of this.blocks) newest.set(v.xyz, k)
    trim(this.blocks, this.limits.blocks, (k, v) => this.pinned.has(v.xyz) && newest.get(v.xyz) === k)
    return made
  }

  /** A chunk's ground at a revision, made once and kept (TV_GROUNDS_KEPT, never a pinned chunk's); a failed one is asked again next time. */
  private groundOf(base: ChunkBase, revision: GroundRevision): Promise<Uint8Array> {
    if (this.ended) return Promise.reject(new ReaderEnded())
    const k = `${chunkKey(base)}|${revision}`
    const had = this.grounds.get(k)
    if (had) { touch(this.grounds, k, had); return had.p }
    const made = this.deps.ground(base, revision)
    const entry = { xyz: xyzKey(base), p: made }
    this.grounds.set(k, entry)
    made.catch(() => { if (this.grounds.get(k) === entry) this.grounds.delete(k) })
    trim(this.grounds, this.limits.grounds, (_k, v) => this.pinned.has(v.xyz))
    return made
  }

  private async compose(a: ChunkAsOf): Promise<Uint8Array> {
    const plane = a.base.plane as 0 | 1
    const r = resolveStack(a.stack, plane, tvStackView(a.base))
    // Open ground (§3.10a) makes no ground: every cell nobody changed is empty.
    const ground = a.baseRevision !== null && a.baseRevision !== OPEN_GROUND ? await this.groundOf(a.base, a.baseRevision) : null
    const out = new Uint8Array(CELLS)
    for (let c = 0; c < CELLS; c++) {
      const v = r.values[c]
      out[c] = v >= 0 ? Math.min(v, 255) : ground ? ground[c] : 0
    }
    return out
  }
}
