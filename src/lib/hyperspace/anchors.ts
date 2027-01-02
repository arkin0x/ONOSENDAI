/**
 * anchors.ts: the stop sync engine behind useHyperspace.
 *
 * The line is ~1M stops and grows by one every ten minutes. The primary
 * source is now the statically served header blobs (headerSync.ts): a worker
 * downloads, verifies and derives them off the main thread and hands back
 * flat columns, which covers everything up to the manifest's generation
 * height for ~50 MB instead of ~570 MB of relay events. The kind-321 relay
 * path remains for everything else: the tail beyond the blobs, any blob that
 * failed verification, and the whole line when the manifest is unreachable,
 * in which case this degrades to exactly the old behaviour.
 *
 * Relay-fetched stops are cached in IndexedDB alongside a 'covered' list of
 * height ranges, so a reload replays the cache and only fetches the
 * complement. The BUILT index is additionally persisted wholesale (meta key
 * 'indexSnapshot') once the pipeline is ready and occasionally from the tail:
 * replaying ~1M rows re-sorts the line for tens of seconds on every load,
 * while adopting the snapshot is one bulk read plus a byHeight rebuild, and
 * the row replay then only covers what arrived after the snapshot. A height the relay has no anchor for still counts as covered;
 * without that, a single genuinely missing block would be re-queried on every
 * load forever. Blob-verified heights are deliberately NOT persisted in
 * 'covered': the snapshot holds them (or, until one is stored, the Cache API's
 * raw blobs, which re-verify cheaply), and if the manifest ever vanishes those
 * heights must become the relay's job again.
 *
 * One big copy, not two (lineStore.ts): the raw blobs are cached only while no
 * snapshot is stored, and dropped once one is written and read back, or
 * adopted. On a preview host neither is kept; the line lives in memory.
 *
 * Rows the blobs supersede are pruned from IndexedDB after sync (and
 * subtracted from 'covered') so the stops store holds relay-sourced heights
 * only.
 *
 * The stop index is a module-level mutable singleton, the cameraPose
 * convention: bulk data React must never re-render on. Components watch
 * useHyperspace.indexVersion instead; while the bulk load churns the engine
 * bumps it at most once per 2.5 s, and once ready at most twice a second.
 * All bulk arrivals (blob columns, cache replay, relay batches) go through
 * the columnar index's pending queue and are folded into the sorted view by
 * an idle-scheduled incremental merge, never by a long main-thread stall;
 * only the one-block-per-ten-minutes tail takes the in-place insert path.
 *
 * The pure range and dedupe helpers are exported for anchors.test.ts; the
 * driver below them is the impure part.
 */

import { yieldTask } from '../hopStage'
import { query, queryChecked, subscribe } from '../relay'
import { stopFromAnchor, type Stop, type StopKind } from './stops'
import {
  adoptSnapshot,
  appendColumns,
  appendStops,
  createStopIndex,
  hasPending,
  insertRow,
  mergeAll,
  mergeStep,
  rowByHeight,
  serializeIndexSliced,
  type StopIndex,
} from './compactIndex'
import { fetchManifest, runHeaderSync, type HeadersManifest } from './headerSync'
import {
  deleteRange,
  getMeta,
  getRangePaged,
  openDb,
  putMany,
  putMeta,
  STOPS_STORE,
} from './idb'
import { bootSnapshotDue, copySliced, getSnapshot, putSnapshot, tailSnapshotDue } from './snapshotStore'
import { deleteSnapshotRecord, errorLine, verifySnapshotRecord } from './snapshotRecord'
import { dropHeaderCache, lineInMemory } from './lineStore'

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests)
// ---------------------------------------------------------------------------

/**
 * Insert a range into a sorted, merged list of inclusive [start, end] ranges,
 * fusing overlaps and adjacency ([0,4] + [5,9] is one covered stretch).
 * Returns a new array; the inputs are never mutated, because the caller may
 * hand the previous value to an in-flight IndexedDB write.
 */
export function mergeCovered(
  covered: Array<[number, number]>,
  range: [number, number],
): Array<[number, number]> {
  const all = [...covered, range].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out: Array<[number, number]> = []
  for (const [start, end] of all) {
    const last = out[out.length - 1]
    if (last && start <= last[1] + 1) {
      if (end > last[1]) last[1] = end
    } else {
      out.push([start, end])
    }
  }
  return out
}

/** Remove a range from a sorted, merged covered list; the pruning inverse of
 * mergeCovered, with the same never-mutate contract. */
export function subtractCovered(
  covered: Array<[number, number]>,
  range: [number, number],
): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const [start, end] of covered) {
    if (end < range[0] || start > range[1]) {
      out.push([start, end])
      continue
    }
    if (start < range[0]) out.push([start, range[0] - 1])
    if (end > range[1]) out.push([range[1] + 1, end])
  }
  return out
}

/**
 * The complement of the covered ranges within [0, tip]. Assumes covered is
 * sorted and merged, which mergeCovered maintains.
 */
export function missingRanges(
  covered: Array<[number, number]>,
  tip: number,
): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let cursor = 0
  for (const [start, end] of covered) {
    if (cursor > tip) break
    if (start > cursor) out.push([cursor, Math.min(start - 1, tip)])
    if (end + 1 > cursor) cursor = end + 1
  }
  if (cursor <= tip) out.push([cursor, tip])
  return out
}

/**
 * Flatten ranges into ascending height batches of at most `size`. A batch may
 * span disjoint ranges: the relay filter takes an explicit height list, so
 * there is no reason to waste a round trip on a short tail range.
 */
export function batchesOf(ranges: Array<[number, number]>, size: number): number[][] {
  const out: number[][] = []
  let current: number[] = []
  for (const [start, end] of ranges) {
    for (let h = start; h <= end; h++) {
      current.push(h)
      if (current.length === size) {
        out.push(current)
        current = []
      }
    }
  }
  if (current.length > 0) out.push(current)
  return out
}

/**
 * Where the IndexedDB row replay still has work to do: the complement of the
 * union of the snapshot's covered ranges and this session's verified blob
 * ranges, as [start, endOrNull] stretches with null for the open-ended tail.
 * Every IDB row inside coveredAtSnapshot is by construction already in the
 * adopted snapshot (rows are appended to the index when they arrive, and the
 * snapshot serialized the whole index), and blob heights were just appended
 * by the header phase, so replaying either would only burn IDB reads on rows
 * the height dedupe then drops. With no snapshot this reduces to the
 * blob-only complement, i.e. byte-for-byte the pre-snapshot behaviour; with
 * neither it is one unbounded stretch, the old full replay.
 */
export function replayStretches(
  coveredAtSnapshot: Array<[number, number]>,
  blobCovered: Array<[number, number]>,
): Array<[number, number | null]> {
  let union: Array<[number, number]> = []
  for (const range of coveredAtSnapshot) union = mergeCovered(union, range)
  for (const range of blobCovered) union = mergeCovered(union, range)
  const out: Array<[number, number | null]> = []
  let cursor = 0
  for (const [start, end] of union) {
    if (start > cursor) out.push([cursor, start - 1])
    if (end + 1 > cursor) cursor = end + 1
  }
  out.push([cursor, null])
  return out
}

/** Contiguous runs within an ascending height list, as inclusive ranges. */
export function runsOf(heights: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const h of heights) {
    const last = out[out.length - 1]
    if (last && h === last[1] + 1) last[1] = h
    else out.push([h, h])
  }
  return out
}

/**
 * Dedupe preference between two anchors for the same height. hasM is whether
 * the anchor event carried an M tag: a v3 anchor supplies the stop coordinate
 * exactly, a legacy one forces the landfall to be re-derived, so v3 wins.
 * On a tie the first seen wins, so ingestion order is stable.
 */
export interface StopRecordLike {
  hasM: boolean
}

export function pickBetter<T extends StopRecordLike>(first: T, incoming: T): T {
  return incoming.hasM && !first.hasM ? incoming : first
}

// ---------------------------------------------------------------------------
// Cache rows
// ---------------------------------------------------------------------------

/** A stop as it sits in the IndexedDB 'stops' store: plain JSON, hex coords. */
export interface StopRecord {
  height: number
  kind: StopKind
  merkleRoot: string
  blockHash: string | null
  coordApproxHex: string
}

const HEX64 = /^[0-9a-f]{64}$/

export function recordFromStop(stop: Stop): StopRecord {
  return {
    height: stop.height,
    kind: stop.kind,
    merkleRoot: stop.merkleRoot,
    blockHash: stop.blockHash,
    coordApproxHex: stop.coordApprox.toString(16).padStart(64, '0'),
  }
}

/**
 * Rebuild a Stop from a cached row, or null for anything corrupt: the cache
 * is a convenience, so a bad row is dropped and re-fetched, never trusted.
 * coordExact is not cached. A port's equals its coordApprox; a landfall's is
 * re-derived from the block hash on demand by stopCoordExact.
 */
export function stopFromRecord(row: StopRecord): Stop | null {
  if (!Number.isSafeInteger(row.height) || row.height < 0) return null
  if (row.kind !== 'port' && row.kind !== 'landfall') return null
  if (!HEX64.test(row.merkleRoot) || !HEX64.test(row.coordApproxHex)) return null
  if (row.blockHash !== null && !HEX64.test(row.blockHash)) return null
  const coordApprox = BigInt('0x' + row.coordApproxHex)
  return {
    height: row.height,
    kind: row.kind,
    merkleRoot: row.merkleRoot,
    blockHash: row.blockHash,
    coordExact: row.kind === 'port' ? coordApprox : null,
    coordApprox,
  }
}

// ---------------------------------------------------------------------------
// Singletons
// ---------------------------------------------------------------------------

/** The live, mutable stop index. Same object identity for the page's life;
 * rows append and the sorted view is swapped in place. */
export const anchorIndex: StopIndex = createStopIndex()

// ---------------------------------------------------------------------------
// Sync driver
// ---------------------------------------------------------------------------

export type SyncSource = 'blobs' | 'relay' | 'mixed'

export interface SyncCallbacks {
  onStatus: (status: 'loading-cache' | 'syncing' | 'ready' | 'error', error?: string) => void
  onSource: (source: SyncSource) => void
  onLoaded: (loaded: number) => void
  onTip: (tip: number) => void
  onIndexChanged: () => void
}

const BATCH_SIZE = 500
const CONCURRENCY = 3
/** Gap between relay batches while the panels are closed: the user is in the
 * scene, so frames outrank the backfill's finish line. */
const BACKGROUND_BATCH_GAP_MS = 600
const RETRY_MS = 30_000
/** indexVersion bump floor once the line is ready (the live tail). */
const BUMP_MS = 500
/** Bump floor while syncing: geometry rebuilds off ~1M points are the single
 * most expensive reaction to a bump, so during the bulk load they are rationed. */
const SYNC_BUMP_MS = 2500
/** Main-thread budget per merge slice; comfortably inside one frame. */
const MERGE_SLICE_MS = 12
/**
 * Stops read back from the cache per IndexedDB read. A read's rows are made on
 * this thread when its answer comes (structured clone), in one task, so a
 * page of 50,000 rows held the thread for all of them. A precaution against
 * the long IndexedDB answers on the owner's phone (229 to 1,896 ms, diag of
 * 2026-11-22), which no diag has yet tied to a store: a tenth per task, the
 * loop handed back between pages.
 */
export const CACHE_CHUNK = 5_000
const COVERED_KEY = 'covered'
const TIP_KEY = 'tip'
/** Tail re-snapshot gates: both must pass, so the ~130 MB put stays rare. */

let running = false
let db: IDBDatabase | null = null
let covered: Array<[number, number]> = []
/** Verified header-blob ranges, this session only (see the header comment). */
let blobCovered: Array<[number, number]> = []
/** What the adopted snapshot holds; its rows are in the index, not in IDB. */
let snapshotCovered: Array<[number, number]> = []

/**
 * How the last boot's header phase went, for the HUD and for tests. The last
 * four say which copy of the line this page keeps (lineStore): `headerCacheDropped`
 * when the raw blob cache was let go because a snapshot holds the line.
 */
export const syncStats = {
  blobsVerified: 0,
  blobsSkipped: 0,
  skippedHeights: 0,
  cacheCovered: [] as Array<[number, number]>,
  inMemory: false,
  snapshotAdopted: false,
  snapshotVerified: false,
  headerCacheDropped: false,
}

/** Let the raw blobs go: the snapshot holds every height they would give. */
async function releaseHeaderCache(): Promise<void> {
  await dropHeaderCache()
  syncStats.headerCacheDropped = true
}
/** Rows delivered by verified blobs, for the source label. */
let blobRows = 0
/** Index size and wall clock at the last snapshot write (or adoption), the
 * baselines for the tail's re-snapshot gates and the redundant-write skip. */
let snapshotSize = 0
let snapshotAt = 0
/** Writes failed in a row (snapshotStore tailSnapshotDue). */
let snapshotFailures = 0
let snapshotWriting = false
/** A preview host: no snapshot and no raw blob cache, the line in memory (lineStore). */
let inMemory = false
/** Whether this boot adopted a stored snapshot: then the raw blobs are read if kept, never cached again, and dropped after the header phase. */
let snapshotAdopted = false
let knownTip: number | null = null
let metaChain: Promise<void> = Promise.resolve()
let currentStatus: 'loading-cache' | 'syncing' | 'ready' | 'error' = 'loading-cache'
let lastBump = 0
let bumpTimer: ReturnType<typeof setTimeout> | null = null

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Idle-time scheduling where the platform offers it (with its deadline), macrotask elsewhere. */
function later(fn: (idle?: IdleDeadline) => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback((idle) => fn(idle), { timeout: 200 })
  else setTimeout(() => fn(), 0)
}

function setStatus(cb: SyncCallbacks, status: typeof currentStatus, error?: string): void {
  currentStatus = status
  cb.onStatus(status, error)
}

/** Bump indexVersion now, or trail into one bump per interval; the interval
 * widens while syncing (see SYNC_BUMP_MS). */
function scheduleBump(cb: SyncCallbacks): void {
  const interval = currentStatus === 'ready' ? BUMP_MS : SYNC_BUMP_MS
  const since = Date.now() - lastBump
  if (since >= interval) {
    lastBump = Date.now()
    cb.onIndexChanged()
    return
  }
  if (bumpTimer !== null) return
  bumpTimer = setTimeout(() => {
    bumpTimer = null
    lastBump = Date.now()
    cb.onIndexChanged()
  }, interval - since)
}

// ---------------------------------------------------------------------------
// Incremental merge pump
// ---------------------------------------------------------------------------

let mergePumping = false
/**
 * Set while READY waits on nothing but the merge (whenMerged, urgent). Then the
 * slices follow one another as tasks, not idle callbacks: a phone that is never
 * idle while it draws gave the pump one 12 ms slice per 200 ms idle timeout, and
 * the last merge before READY took about 15 s. Frames still come between slices.
 */
let mergeUrgent = false
/** Each scheduled slice's ticket: only the newest runs, so a slice moved up to a task is not run again by its idle callback. */
let sliceTicket = 0
/** The slice waiting for idle time, if one is. */
let idleSlice: ((idle?: IdleDeadline) => void) | null = null
/** The next slice: as a task while urgent, else when the browser is idle. */
function nextSlice(run: (idle?: IdleDeadline) => void): void {
  const ticket = ++sliceTicket
  const once = (idle?: IdleDeadline): void => {
    if (ticket !== sliceTicket) return
    idleSlice = null
    run(idle)
  }
  if (mergeUrgent) {
    void yieldTask('merge').then(() => once())
  } else {
    idleSlice = run
    later(once)
  }
}
let mergeWaiters: Array<() => void> = []

/** Fold pending rows into the sorted view in idle-time slices. Reentrant:
 * appends that land mid-merge just extend the run. */
function pumpMerge(cb: SyncCallbacks): void {
  if (mergePumping) return
  if (!hasPending(anchorIndex)) return
  mergePumping = true
  const run = (idle?: IdleDeadline): void => {
    let done = mergeStep(anchorIndex, MERGE_SLICE_MS)
    // Go on while the browser says it is idle: one slice per callback left a
    // phone whose frames are slow merging a 12 ms slice per frame, and the
    // last merge before READY took seconds. Never past the idle deadline, so a
    // frame is not delayed; a callback the timeout forced does one slice only.
    while (!done && idle && !idle.didTimeout && idle.timeRemaining() > 4) {
      done = mergeStep(anchorIndex, Math.min(MERGE_SLICE_MS, idle.timeRemaining() - 2))
    }
    if (!done) {
      nextSlice(run)
      return
    }
    mergePumping = false
    scheduleBump(cb)
    const waiters = mergeWaiters
    mergeWaiters = []
    for (const w of waiters) w()
  }
  nextSlice(run)
}

/**
 * Resolves once nothing is pending and no merge is in flight. `urgent` (the
 * READY gate) runs the rest of the merge as tasks until then (mergeUrgent).
 */
function whenMerged(urgent = false): Promise<void> {
  if (!mergePumping && !hasPending(anchorIndex)) return Promise.resolve()
  if (urgent) {
    mergeUrgent = true
    // A slice waiting for idle time could wait for its timeout: it goes now, as a task.
    if (idleSlice) nextSlice(idleSlice)
  }
  return new Promise((resolve) => mergeWaiters.push(resolve))
}

// ---------------------------------------------------------------------------
// Covered bookkeeping
// ---------------------------------------------------------------------------

function validCovered(v: unknown): v is Array<[number, number]> {
  return Array.isArray(v) && v.every((r) =>
    Array.isArray(r) && r.length === 2 &&
    Number.isSafeInteger(r[0]) && Number.isSafeInteger(r[1]) &&
    r[0] >= 0 && r[1] >= r[0])
}

/**
 * Persist the covered ranges through a promise chain so concurrent batches
 * cannot commit an older snapshot after a newer one: each link reads the
 * current `covered` when it runs, not when it was queued.
 */
function persistCovered(): void {
  if (!db) return
  const database = db
  metaChain = metaChain
    .then(() => putMeta(database, COVERED_KEY, covered))
    .catch(() => { /* cache write is best effort */ })
}

/** Remember the tip across reloads, riding the same write chain as covered,
 * so the next boot can report the cache replay as a real percentage. */
function persistTip(tip: number): void {
  if (!db) return
  const database = db
  metaChain = metaChain
    .then(() => putMeta(database, TIP_KEY, tip))
    .catch(() => { /* cache write is best effort */ })
}

/** covered plus the session's verified blob ranges: what the relay backfill
 * does NOT need to fetch. */
function effectiveCovered(): Array<[number, number]> {
  let out = covered
  for (const range of blobCovered) out = mergeCovered(out, range)
  // The snapshot's rows were pruned from IDB (they came from blobs), so
  // `covered` alone under-reports what the index holds; without this a warm
  // boot would ask the relay for every height the snapshot already has.
  for (const range of snapshotCovered) out = mergeCovered(out, range)
  return out
}

/** The stored 'indexSnapshot' meta shape. The snapshot itself stays unknown
 * here on purpose: adoptSnapshot owns its deep validation. */
function validSnapshotMeta(v: unknown): v is { snapshot: unknown; coveredAtSnapshot: Array<[number, number]> } {
  if (typeof v !== 'object' || v === null) return false
  const m = v as Record<string, unknown>
  return typeof m.snapshot === 'object' && m.snapshot !== null && validCovered(m.coveredAtSnapshot)
}

/**
 * Persist the built index wholesale so the next boot adopts it instead of
 * re-sorting a million replayed rows. coveredAtSnapshot rides along so that
 * boot's replay can skip every IDB row the snapshot already contains. About
 * 130 MB of ArrayBuffers, copied in slices and stored by a worker, a record per
 * column (snapshotStore, snapshotRecord), since one record that size took the main
 * thread 0.4 to 4 s and has since outgrown what Chromium stores. Best effort like
 * every other cache write. mergeAll first: serializeIndexSliced
 * refuses a half-merged index, and by the time this runs (ready, or the
 * quiescent tail) there is at most a sliver pending.
 */
async function persistSnapshot(): Promise<void> {
  if (!db || snapshotWriting || inMemory) return
  const database = db
  snapshotWriting = true
  try {
    mergeAll(anchorIndex)
    // In the tick the row count is taken, nothing between: heights that land
    // during the copy are not in this snapshot and must not be said to be, or
    // the next boot would skip them.
    const coveredAtSnapshot = effectiveCovered()
    const snapshot = await serializeIndexSliced(anchorIndex, copySliced)
    if (snapshot) {
      // Read now: the buffers leave with the worker.
      const expect = { version: snapshot.version, count: snapshot.count, maxHeight: snapshot.maxHeight }
      // Timed even if it fails: the tail asks again by this clock, and a write
      // that cannot land must not copy the whole index at every new block.
      snapshotAt = Date.now()
      await putSnapshot(database, { snapshot, coveredAtSnapshot })
      snapshotSize = expect.count
      snapshotFailures = 0
      // Only a snapshot read back lets the raw blobs go: until then they are
      // what the next boot rebuilds from without the network.
      if (await verifySnapshotRecord(database, expect)) {
        syncStats.snapshotVerified = true
        await releaseHeaderCache()
      } else {
        console.warn('[hyperspace] the stored stop index did not read back; keeping the header files')
      }
    }
  } catch (e) {
    // Best effort, not silent: this catch hid the record outgrowing a put.
    snapshotFailures++
    console.warn(`[hyperspace] the stop index was not stored (${snapshotFailures} in a row): ${errorLine(e)}`)
  } finally {
    snapshotWriting = false
  }
}

/** Where stops have come from so far, for the HUD. */
function announceSource(cb: SyncCallbacks): void {
  const source: SyncSource = blobRows === 0
    ? 'relay'
    : anchorIndex.size > blobRows ? 'mixed' : 'blobs'
  cb.onSource(source)
}

// ---------------------------------------------------------------------------
// Pipeline stages
// ---------------------------------------------------------------------------

async function loadCache(cb: SyncCallbacks): Promise<void> {
  if (!db) return
  const t0 = performance.now()
  const before = anchorIndex.size
  const stored = await getMeta(db, COVERED_KEY)
  if (validCovered(stored)) covered = stored
  // Adopt the persisted built index wholesale when possible: the same rows
  // the replay below would re-sort, in one bulk read. adoptSnapshot refuses
  // a non-empty index, so a session the header blobs already fed falls back
  // to the plain replay unchanged; so does any invalid or missing snapshot.
  let coveredAtSnapshot: Array<[number, number]> = []
  let adopted = 0
  if (inMemory) {
    // A preview keeps no big copy, and lets go of any an earlier build left.
    await deleteSnapshotRecord(db).catch(() => { /* best effort */ })
    await dropHeaderCache()
  } else {
    try {
      const snapMeta = await getSnapshot(db)
      if (validSnapshotMeta(snapMeta) && adoptSnapshot(anchorIndex, snapMeta.snapshot)) {
        adopted = anchorIndex.size - before
        coveredAtSnapshot = snapMeta.coveredAtSnapshot
        snapshotCovered = coveredAtSnapshot
        snapshotSize = anchorIndex.size
        snapshotAt = Date.now()
        snapshotAdopted = true
        syncStats.snapshotAdopted = true
        cb.onLoaded(anchorIndex.size)
        scheduleBump(cb)
      } else if (snapMeta !== undefined && before === 0) {
        // A snapshot this boot refused (corrupt, or an older shape) is only
        // weight and a wasted read at every boot: the line rebuilds from the
        // header files, and the next write stores a good one.
        console.warn('[hyperspace] the stored stop index was unusable; rebuilding it')
        await deleteSnapshotRecord(db).catch(() => { /* the next write replaces it */ })
      }
    } catch { /* snapshot read is best effort; the row replay below covers it */ }
  }
  // Only replay heights neither the snapshot nor the blobs delivered. With
  // neither this is one unbounded stretch, i.e. exactly the old full replay.
  for (const [start, end] of replayStretches(coveredAtSnapshot, blobCovered)) {
    await getRangePaged<StopRecord>(db, STOPS_STORE, start, end, CACHE_CHUNK, (row) => row.height, async (rows) => {
      const fresh: Stop[] = []
      for (const row of rows) {
        const stop = stopFromRecord(row)
        if (stop && rowByHeight(anchorIndex, stop.height) === -1) fresh.push(stop)
      }
      appendStops(anchorIndex, fresh)
      cb.onLoaded(anchorIndex.size)
      scheduleBump(cb)
      pumpMerge(cb)
      // A cold bulk load must not starve rendering: hand back the loop, as a
      // message to ourselves (a hidden tab holds timers to a second each, and
      // the replay is ten times as many pages as it was).
      await yieldTask()
    })
  }
  announceSource(cb)
  const restored = anchorIndex.size - before
  if (restored > 0) {
    const ms = Math.round(performance.now() - t0)
    console.info(adopted > 0
      ? `[hyperspace] resumed ${adopted} stops (snapshot) + ${restored - adopted} rows in ${ms} ms`
      : `[hyperspace] resumed ${restored} stops from cache in ${ms} ms`)
  }
}

/** The max B among the newest anchors; the NTH publisher tails the tip. */
async function discoverTip(): Promise<number | null> {
  const events = await query({ kinds: [321], limit: 20 })
  let tip: number | null = null
  for (const ev of events) {
    const stop = stopFromAnchor(ev)
    if (stop && (tip === null || stop.height > tip)) tip = stop.height
  }
  return tip
}

// The pace lever, driven by the hamburger menu: open panels mean the user is
// watching the sync numbers, so it runs full tilt; closed panels mean they
// are playing, so the backfill breathes between batches. Off until the app
// says otherwise, which errs toward smooth frames on first paint.
let syncHighPriority = false

export function setSyncPriority(high: boolean): void {
  syncHighPriority = high
}

async function processBatch(heights: number[], cb: SyncCallbacks): Promise<void> {
  const { events, trouble } = await queryChecked({ kinds: [321], '#B': heights.map(String), limit: 2000 })
  const best = new Map<number, { stop: Stop; hasM: boolean }>()
  // Parsed in slices with the loop handed back between them: a batch is up
  // to 2000 events, and rendering must not wait for all of them.
  for (let i = 0; i < events.length; i++) {
    if (i > 0 && i % 250 === 0) await delay(0)
    const ev = events[i]
    const stop = stopFromAnchor(ev)
    if (!stop || rowByHeight(anchorIndex, stop.height) !== -1) continue
    const candidate = { stop, hasM: ev.tags.some((t) => t.length >= 2 && t[0] === 'M') }
    const seen = best.get(stop.height)
    best.set(stop.height, seen ? pickBetter(seen, candidate) : candidate)
  }
  const fresh = [...best.values()].map((b) => b.stop)
  appendStops(anchorIndex, fresh)
  // The whole batch is covered even where no event came back: the relay may
  // genuinely lack a few heights, and re-querying them forever would pin the
  // sync just short of done. Not when the canonical relay refused the read
  // (no AUTH) or was not heard from: covered is kept across reloads, so those
  // heights were never asked for again (HIDDEN BAGS audit, 2026-11-04).
  if (!trouble) for (const run of runsOf(heights)) covered = mergeCovered(covered, run)
  cb.onLoaded(anchorIndex.size)
  scheduleBump(cb)
  pumpMerge(cb)
  announceSource(cb)
  if (db && fresh.length > 0) {
    try {
      await putMany(db, STOPS_STORE, fresh.map(recordFromStop))
    } catch { /* cache write is best effort */ }
  }
  persistCovered()
}

async function syncMissing(tip: number, cb: SyncCallbacks, assumed: Array<[number, number]> = []): Promise<void> {
  let done = effectiveCovered()
  // Heights another source is about to give (the header blobs, while they download).
  for (const range of assumed) done = mergeCovered(done, range)
  const batches = batchesOf(missingRanges(done, tip), BATCH_SIZE)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < batches.length) {
      const batch = batches[next]
      next += 1
      await processBatch(batch, cb)
      if (!syncHighPriority) await delay(BACKGROUND_BATCH_GAP_MS)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
}

/**
 * The relay backfill of the heights no header blob will give (the line past
 * the manifest, about 33,000 blocks today), run beside the header phase rather
 * than after it: on a first visit the two took turns, about 75 s of downloads
 * and then about 60 s of relay reads. Every blob range counts as coming, so
 * nothing here asks for a height a blob gives; a blob that then fails is the
 * main loop's, as before. Never throws: whatever this misses, that loop asks for.
 */
async function relayBesideBlobs(manifest: HeadersManifest, cb: SyncCallbacks): Promise<void> {
  try {
    const relayTip = await discoverTip()
    if (relayTip === null) return
    if (knownTip === null || relayTip > knownTip) {
      knownTip = relayTip
      cb.onTip(relayTip)
      persistTip(relayTip)
    }
    const blobs = manifest.blobs.map((b): [number, number] => [b.startHeight, b.startHeight + b.count - 1])
    await syncMissing(knownTip, cb, blobs)
  } catch { /* the main loop covers it */ }
}

/** Seconds since `t0`, one decimal, for the ready line. */
const since = (t0: number): string => ((performance.now() - t0) / 1000).toFixed(1)

/** Hold a subscription so new blocks land as the publisher anchors them. */
function startTail(cb: SyncCallbacks): void {
  const since = Math.floor(Date.now() / 1000) - 3600
  subscribe({ kinds: [321], since }, (ev) => {
    const stop = stopFromAnchor(ev)
    // The publisher re-announces the tip continuously; a height already in
    // the index is the common case here, not an error.
    if (!stop || rowByHeight(anchorIndex, stop.height) !== -1) return
    insertRow(anchorIndex, stop)
    // insertRow defers to the pending queue when a bulk merge is running.
    if (hasPending(anchorIndex)) pumpMerge(cb)
    covered = mergeCovered(covered, [stop.height, stop.height])
    if (db) {
      putMany(db, STOPS_STORE, [recordFromStop(stop)]).catch(() => { /* best effort */ })
      persistCovered()
      // Re-snapshot occasionally so a long-lived tab's accumulation is not
      // replayed row by row on the next boot; both gates must pass.
      if (tailSnapshotDue(Date.now(), snapshotAt, anchorIndex.size, snapshotSize, snapshotFailures)) {
        void persistSnapshot()
      }
    }
    if (knownTip === null || stop.height > knownTip) {
      knownTip = stop.height
      cb.onTip(stop.height)
      persistTip(stop.height)
    }
    cb.onLoaded(anchorIndex.size)
    scheduleBump(cb)
    announceSource(cb)
  })
}

/**
 * After a successful blob sync the IndexedDB rows inside blob ranges are
 * redundant weight (the blobs give those heights at every boot the snapshot
 * does not cover); drop them and shrink 'covered' to match, so the stops store holds
 * relay-sourced heights only. Idempotent, best effort, after ready.
 */
async function pruneBlobCovered(): Promise<void> {
  if (!db || blobCovered.length === 0) return
  const database = db
  try {
    for (const range of blobCovered) {
      await deleteRange(database, STOPS_STORE, range[0], range[1])
      covered = subtractCovered(covered, range)
    }
    persistCovered()
  } catch { /* cache cleanup is best effort */ }
}

/**
 * The whole pipeline: the cache first (the persisted snapshot, then the
 * IndexedDB replay of relay-cached rows), then verified header blobs for
 * only the heights the cache does not hold (when the manifest is reachable),
 * then the batched relay backfill of whatever is left with a 30 s retry,
 * then the live tail. Runs once per page; the store's startSync is the
 * idempotence gate, this flag is just belt and braces.
 *
 * Blobs used to run before the cache, so every boot re-verified two million
 * headers and the panel showed a full resync on each launch. The cache is a
 * cheaper, already-verified copy of the same rows: it goes first, and the
 * blob phase is told what it holds.
 */
export async function runAnchorSync(cb: SyncCallbacks): Promise<void> {
  if (running) return
  running = true

  setStatus(cb, 'loading-cache')
  inMemory = lineInMemory()
  syncStats.inMemory = inMemory
  try {
    db = await openDb()
  } catch {
    // Private mode or a broken IndexedDB: sync still works, it just cannot
    // resume across reloads.
    db = null
  }

  // The previous session's tip, so the loading phase can show a real
  // percentage: without it the total is unknown until the manifest or the
  // relay answers, and the whole cache replay reads LOADING 0%. Stale is
  // fine, the tip only grows, and every later onTip overwrites it.
  if (db) {
    try {
      const t = await getMeta(db, TIP_KEY)
      if (typeof t === 'number' && Number.isSafeInteger(t) && t >= 0) {
        knownTip = t
        cb.onTip(t)
      }
    } catch { /* cache read is best effort */ }
  }

  try {
    await loadCache(cb)
  } catch {
    // A corrupt cache is not fatal: whatever validated is in the index, and
    // the network stage re-fetches anything the cache failed to deliver.
  }
  // Everything the cache delivered, snapshot and rows: the blob phase skips
  // any blob touching it, and the relay phase treats it as done.
  syncStats.cacheCovered = effectiveCovered()

  // Header-blob phase. fetchManifest never throws; null means the relay owns
  // everything this session.
  const bootAt = performance.now()
  const mf = await fetchManifest()
  const manifestS = since(bootAt)
  let relayBeside: Promise<void> = Promise.resolve()
  let headersS = '-'
  if (mf) {
    cb.onSource('blobs')
    setStatus(cb, 'syncing')
    knownTip = Math.max(mf.manifest.generatedAtHeight, knownTip ?? 0)
    cb.onTip(knownTip)
    persistTip(knownTip)
    relayBeside = relayBesideBlobs(mf.manifest, cb)
    const result = await runHeaderSync(mf.manifest, mf.url, {
      onProgress: (_startHeight, verified) => cb.onLoaded(anchorIndex.size + verified),
      onColumns: (cols) => {
        blobRows += appendColumns(anchorIndex, cols)
        syncStats.blobsVerified += 1
        cb.onLoaded(anchorIndex.size)
        scheduleBump(cb)
        pumpMerge(cb)
      },
      onBlobFailed: (startHeight, count, reason) => {
        console.warn(
          `[hyperspace] header blob ${startHeight}..${startHeight + count - 1} discarded: ${reason}; falling back to relay sync for that range`,
        )
        // Progress counted the discarded blob's verified rows; none of them landed.
        cb.onLoaded(anchorIndex.size)
      },
    }, syncStats.cacheCovered, inMemory ? 'off' : snapshotAdopted ? 'read' : 'use')
    blobCovered = result.covered
    syncStats.blobsSkipped = result.skipped
    syncStats.skippedHeights = result.skippedHeights
    // Skipped blobs are blob-sourced rows the cache carried over; the source
    // label should not call a warm boot "relay" for holding them.
    blobRows += result.skippedHeights
    if (result.skipped > 0) {
      console.info(`[hyperspace] header phase: ${result.skipped} blobs (${result.skippedHeights} heights) already in the cache, ${result.covered.length} verified`)
    }
    announceSource(cb)
    headersS = since(bootAt)
  } else {
    cb.onSource('relay')
  }
  // Its heights are in `covered` once it ends: the loop below then asks only
  // for what is left (a failed blob's range, blocks found since).
  await relayBeside
  const relayBesideS = since(bootAt)
  // The adopted snapshot holds the line, so raw blobs kept beside it (every
  // player from before one copy) are a second copy. Dropped only now, so a blob
  // the snapshot did not reach was read from them rather than downloaded again.
  if (snapshotAdopted) void releaseHeaderCache()

  for (;;) {
    try {
      const relayTip = await discoverTip()
      const knownMax = anchorIndex.maxHeight >= 0 ? anchorIndex.maxHeight : null
      if (relayTip === null && knownMax === null) {
        setStatus(cb, 'error', 'no anchors from the relay and no cache to fall back on')
        await delay(RETRY_MS)
        continue
      }
      // Blobs or the cache can be ahead of a relay that lost data; trust the
      // max so loaded never exceeds total.
      const tip = Math.max(relayTip ?? 0, knownMax ?? 0)
      knownTip = tip
      cb.onTip(tip)
      persistTip(tip)
      setStatus(cb, 'syncing')
      await syncMissing(tip, cb)
      const relayS = since(bootAt)
      // Do not declare ready with rows still outside the sorted view; the
      // panel's nearest-stop answers should be over the full line.
      pumpMerge(cb)
      await whenMerged(true)
      mergeUrgent = false
      setStatus(cb, 'ready')
      cb.onIndexChanged()
      // Where a boot's time went, from the manifest request (seconds since).
      console.info(`[hyperspace] ready at ${since(bootAt)} s: manifest ${manifestS}, headers ${headersS}, relay beside ${relayBesideS}, relay ${relayS}, merged ${since(bootAt)}`)
      break
    } catch (e) {
      setStatus(cb, 'error', e instanceof Error ? e.message : String(e))
      await delay(RETRY_MS)
    }
  }

  startTail(cb)
  // Persist the built index for the next boot, behind the tail: the write can
  // take a while, and new blocks should not wait on it. Skipped when too little
  // has landed since the last write (a reload that adopted the snapshot and
  // backfilled a few rows), because rewriting 128 MB for one row buys nothing.
  if (bootSnapshotDue(anchorIndex.size, snapshotSize, snapshotFailures)) void persistSnapshot()
  void pruneBlobCovered()
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __anchors: { stats: typeof syncStats; size: () => number; status: () => string } }).__anchors = {
    stats: syncStats,
    size: () => anchorIndex.size,
    status: () => currentStatus,
  }
}
