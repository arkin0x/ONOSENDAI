/**
 * chainStore.ts - the page's side of the chain's rows: what has committed,
 * what is on its way, and what a tab does when a write cannot land.
 *
 * Writes go one at a time per identity, newest wins: a save names the whole
 * chain as the store holds it, and what is sent is only what differs from what
 * has committed, usually one row. There is no pause, because there is nothing
 * to save up: a row costs a few kilobytes off the main thread.
 *
 * The publisher waits for an action to land before it sends it (chainLanded).
 * That is the moment a loser of a race between two tabs is found: its action
 * has never left this device, and the store takes it back (onChainLost). From
 * the answer on, that action and every action after it in hand can never be
 * sent or written from this tab, whatever asks and however long the take-back
 * takes: they were signed from a head that is gone, and sent they would fork
 * the chain.
 *
 * Nothing here can cost the chain in memory. A commit that fails leaves the
 * chain in hand where it is, and what has not landed is kept in localStorage
 * (the spare key, lib/spareKey.ts), the actions not yet in the rows that no
 * relay has either, until a later commit takes them: a full disk, a private
 * window that refuses IndexedDB, a page closed with a write on its way. It is
 * not a copy of the chain. It holds what no other store has, and only while
 * that is so.
 */

import { TAB_ID, WORKER_PATIENCE_MS, callEventDb, eventDbAvailable, probeWhereItRuns } from './eventDb/client'
import { PROBE_VERSION } from './eventDb/probe'
import { checkVersion, useVersionGate } from './versionGate'
import { BATCH_FROM_ROWS, PAGE_ACKED, PAGE_CANONICAL, PAGE_CHECKED, PAGE_RULED, type ChainCommit, type ChainPage, type ChainRead, type ChainSource, type MigrationResult, type SlimRun } from './eventDb/chainRows'
import type { ChainHeadAnswer } from './eventDb/ops'
import type { Nip01Flag } from './eventDb/schema'
import { CHAIN_ROWS_ON_WEBKIT, CHAIN_STORE_VERSION } from './chainStoreVersion'
import { CHAIN_COMPACT } from './chainCompactVersion'
import { previewHost } from './blueprint/devGrant'
import { checkSignatures, sigCheckDeadlineMs } from './sigCheck'
import { CANONICAL_URL, flushCanonicalNotes } from './canonicalHeld'
import { eventBytes } from './slimEvent'
import { rulesHeld, type NostrEvent } from './events'
import { laneNow, laneSince } from './walkLaneStats'
import { grownFrom } from './unsent'
import { answered, asideLanded, asideOf, choiceMade, clearNotes, confirmMoves, clearSafe, clearWritten, handedHere, handedRival, heardFromRelays, isAside, keepSpare, moveStates, noteHanded, readSpare, setAsideInSpare } from './spareKey'

/** The patience of a read: the same 3 s the old store's reads have (lib/chainDb.ts). */
let readPatienceMs = 3_000
/** How long a look before a move waits for this tab's own commit before it reads the record anyway (rowsHead). */
const ownWaitMs = (): number => readPatienceMs / 3
/** How long the publisher waits for an action to land before it goes on without knowing. */
let landPatienceMs = 3_000
/** How long an action that must land may wait on its commit before it goes out without it (releaseStuck). */
let stuckMs = 10_000
/** How often a write that was refused is tried again while nothing else asks. */
let retryMs = 30_000
/** The worker's patience for a migration, which is a once-per-identity copy of the whole chain. */
const MIGRATE_PATIENCE_MS = 120_000

/** How long a move into rows waits for the deploy's yes. No answer means not on this load. */
let deployPatienceMs = 3_000

const OFF_KEY = 'onosendai:chain-store-off'
const PROBE_KEY = 'onosendai:chain-store-probe'
const TRIAL_KEY = 'onosendai:chain-store-trial'
const markerKey = (pubkey: string): string => `onosendai:chain-rows:${pubkey}`

function offAtLoad(): boolean {
  try { return localStorage.getItem(OFF_KEY) !== null } catch { return false }
}

/**
 * The rows are off for this page: the deploy said so (now, or on an earlier
 * load), or the store failed its probe here. Off takes effect at once. On only
 * takes effect at the next load, so a tab never swaps stores back in mid-chain.
 */
let rowsOff = offAtLoad()

/** WebKit: Safari, and every browser on an iPhone, whatever it calls itself. Blink's user agents also say AppleWebKit, and Chrome/. */
export function onWebKit(): boolean {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent ?? ''
  return /AppleWebKit\//.test(ua) && !/(?:Chrome|Chromium)\//.test(ua)
}

/**
 * One device trying the rows before WebKit is let in. ?chainstore=trial only
 * asks: the device joins when the person says yes on screen (startTrial), so a
 * shared link alone never puts a phone on a store nobody has proven there.
 * ?chainstore=off ends it, which is always safe, so a link may do that.
 */
let trialAsked = false
function trialFromUrl(): void {
  try {
    const asked = new URLSearchParams(location.search).get('chainstore')
    if (asked === 'trial') trialAsked = localStorage.getItem(TRIAL_KEY) === null
    else if (asked === 'off') localStorage.removeItem(TRIAL_KEY)
  } catch { /* no location, or no storage: no trial */ }
}
trialFromUrl()

/**
 * Whether this load was opened with ?chainstore=trial on a WebKit device not on
 * the trial yet: the confirm shows (hud/ChainStoreTrial.tsx). Every other
 * browser keeps chains in rows already, so it is never asked there.
 */
export function trialAskedByLink(): boolean {
  return trialAsked && onWebKit() && !CHAIN_ROWS_ON_WEBKIT
}

/** The person said yes on screen. Takes effect from the next load, which the confirm starts. */
export function startTrial(): void {
  trialAsked = false
  try { localStorage.setItem(TRIAL_KEY, '1') } catch { /* no storage: no trial */ }
}

/** The person said no: nothing is kept. */
export function declineTrial(): void {
  trialAsked = false
}

/** Whether this device is running the trial: it then says what the store did (store/useCyberspace.ts). */
export function storeTrial(): boolean {
  try { return localStorage.getItem(TRIAL_KEY) !== null } catch { return false }
}

/** Whether this build keeps chains in rows, and this browser may try. Whether the store works here is storeWorksHere, asked before anything is written. */
export function rowsWanted(): boolean {
  return CHAIN_STORE_VERSION === 2 && eventDbAvailable() && !rowsOff && (!onWebKit() || CHAIN_ROWS_ON_WEBKIT || storeTrial())
}

/**
 * On WebKit every action stays in the spare key until a relay has it, committed
 * or not: nothing there has been proven on a real device for long, and Safari may
 * clear a site's storage on its own. Wherever else, the key only holds what no
 * store has.
 */
function keepsUnsentInTail(): boolean {
  return onWebKit()
}

/** Stop using the rows on this page. The next save goes whole to the old stores, which then hold everything again. */
export function turnRowsOff(): void {
  rowsOff = true
}

/** Whether the deploy says chains may be in rows. A file without the field is from before the rows. */
const deploySaysYes = (chainStore: number | undefined): boolean => chainStore === 2

/** The kill switch: what a running build does with each answer of the deploy's version file. */
useVersionGate.subscribe((s, prev) => {
  if (!s.deployed || s.deployed === prev.deployed) return
  try {
    if (deploySaysYes(s.deployed.chainStore)) localStorage.removeItem(OFF_KEY)
    else localStorage.setItem(OFF_KEY, String(s.deployed.chainStore ?? 'absent'))
  } catch { /* private mode: it holds for this page */ }
  if (!deploySaysYes(s.deployed.chainStore) && !rowsOff) {
    console.warn('[chain] the deploy turned the event database off: this tab goes back to the old stores')
    rowsOff = true
  }
})

const COMPACT_OFF_KEY = 'onosendai:chain-compact-off'
/** Compaction is off on this page: the deploy said so, now or on an earlier load (compactionAllowed). */
let compactOff = ((): boolean => { try { return localStorage.getItem(COMPACT_OFF_KEY) !== null } catch { return false } })()

/** The compaction switch, as the deploy's version file says it (lib/chainCompactVersion.ts CHAIN_COMPACT). */
useVersionGate.subscribe((s, prev) => {
  if (!s.deployed || s.deployed === prev.deployed) return
  const yes = s.deployed.chainCompact === 1
  try {
    if (yes) localStorage.removeItem(COMPACT_OFF_KEY)
    else localStorage.setItem(COMPACT_OFF_KEY, String(s.deployed.chainCompact ?? 'absent'))
  } catch { /* private mode: it holds for this page */ }
  if (!yes && !compactOff && !compactionForced()) console.warn('[chain] the deploy turned compaction off: nothing more is kept compact on this page')
  compactOff = !yes
})

/**
 * Whether checked actions may be kept compact now (lib/slimEvent.ts): this
 * build does it, the chain is in rows, and the deploy said yes (asked within
 * the last minute; no answer is no). Off, nothing more is compacted, and what is
 * compact already stays readable.
 */
export async function compactionAllowed(): Promise<boolean> {
  if (!rowsWanted()) return false
  if (compactionForced()) return true
  if (CHAIN_COMPACT !== 1 || compactOff) return false
  await checkVersion({ maxAgeMs: 60_000, timeoutMs: deployPatienceMs }).catch(() => null)
  return !compactOff && useVersionGate.getState().deployed?.chainCompact === 1
}

/** compactionAllowed as last known, without asking the deploy: for a decision that cannot wait (an adoption). */
export function compactionKnownAllowed(): boolean {
  if (!rowsWanted()) return false
  return compactionForced() || (CHAIN_COMPACT === 1 && !compactOff && useVersionGate.getState().deployed?.chainCompact === 1)
}

const FORCE_KEY = 'onosendai:chain-compact-force'

/**
 * ?compact=1 turns compaction on for this browser on a preview or a local
 * build, whatever the deploy says; ?compact=0 turns that off again. Only on a
 * preview host (lib/blueprint/devGrant.ts previewHost: a Vercel preview, a
 * local or dev build), so the flag is never even stored anywhere else.
 */
function forceFromUrl(): void {
  if (!previewHost()) return
  try {
    const asked = new URLSearchParams(location.search).get('compact')
    if (asked === '1') localStorage.setItem(FORCE_KEY, '1')
    else if (asked === '0') localStorage.removeItem(FORCE_KEY)
  } catch { /* no location, or no storage: nothing forced */ }
}
forceFromUrl()

/**
 * Whether compaction is forced on for this browser (?compact=1): for the
 * owner's test of it on a preview build with his real account, before the
 * deploy turns it on for everyone (lib/chainCompactVersion.ts). Only on a
 * preview host (previewHost), whatever is stored.
 */
export function compactionForced(): boolean {
  if (!previewHost()) return false
  try { return localStorage.getItem(FORCE_KEY) !== null } catch { return false }
}

/**
 * Whether a chain may be moved into rows now. Only on a yes from the deploy: no
 * answer (offline, a slow link) leaves the chain where it is until a later load,
 * which costs nothing, because the old stores keep working.
 */
export async function deployAllowsMove(): Promise<boolean> {
  await checkVersion({ maxAgeMs: 60_000, timeoutMs: deployPatienceMs })
  const { deployed } = useVersionGate.getState()
  return deployed !== null && deploySaysYes(deployed.chainStore) && !rowsOff
}

const probeMemo = (): string => `${PROBE_VERSION}:${typeof navigator === 'undefined' ? '' : navigator.userAgent}`

/** Whether this browser, at this version, has passed the probe. What lets a load read its rows without parsing the frozen copy first. */
export function probePassedBefore(): boolean {
  try { return localStorage.getItem(PROBE_KEY) === probeMemo() } catch { return false }
}

/**
 * Whether the store works on this browser (lib/eventDb/probe.ts). A pass is
 * remembered for this browser's version, so reading rows that are already there
 * does not pay for it on every load, and a browser update asks again. A chain is
 * only ever moved on a probe run now (`fresh`). A failure is never remembered, so
 * a fixed browser or a passing window is not held to it.
 */
export async function storeWorksHere(fresh: boolean): Promise<boolean> {
  if (!fresh && probePassedBefore()) return true
  let works = false
  try { works = await probeWhereItRuns() } catch { works = false }
  try { if (works) localStorage.setItem(PROBE_KEY, probeMemo()) } catch { /* asked again next load */ }
  return works
}

/**
 * Whether this device has moved `pubkey`'s chain to rows: readable at once,
 * which is what lets a load skip the frozen copy. Its value is the old stores'
 * mark as of then, so a tab of an older build writing them later can be told.
 */
export function rowsMarked(pubkey: string): boolean {
  try { return localStorage.getItem(markerKey(pubkey)) !== null } catch { return false }
}

export function markerValue(pubkey: string): string | null {
  try { return localStorage.getItem(markerKey(pubkey)) } catch { return null }
}

export function setMarker(pubkey: string, legacyMark: string | null): void {
  try { localStorage.setItem(markerKey(pubkey), legacyMark ?? '') } catch { /* private mode: the load reads the rows after the old copy, as a first load does */ }
}

/** The rows are gone and the old stores hold the chain again: this device no longer has it in rows. */
export function clearMarker(pubkey: string): void {
  try { localStorage.removeItem(markerKey(pubkey)) } catch { /* private mode */ }
}

/**
 * The worker's patience for a whole chain's read. The read's own answer comes
 * within readPatienceMs or late (onLate); this is only when the worker is given
 * up, and a worker still reading a long chain written whole (140 MB for the
 * owner's 20,000 moves before the compact form) is alive: given up at 30 s, the
 * read started again on the main thread, and every call after it ran there too.
 */
const READ_CHAIN_PATIENCE_MS = 120_000

/** What a read found. As with lib/chainDb.ts: `unreadable` and `timeout` are never "none". */
export type RowsRead = ChainRead | null | 'unreadable' | 'timeout'

/**
 * How many rows each page of a chain's read brings to the main thread
 * (readChainPaged): about two megabytes of compact rows, so each page's copy
 * is a short task of its own on a phone, where the whole chain in one answer
 * was one task of 2.5 s (owner's diag, 2026-12-06, 20,000 moves). An
 * object, so a test can make the pages small.
 */
export const readPaging = { rows: 2_000 }
/** How many times a paged read starts again when the chain changes between its pages (another tab moved) before it reads the chain whole. */
const PAGED_TRIES = 3

/** A macrotask's turn, so what runs next is a task of its own and the page may draw in between. */
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * The chain as readChain reads it (lib/eventDb/chainRows.ts), brought over a
 * page at a time (readChainPage), each page its own answer and so its own
 * task here. Every page names its record's generation, length and head: a
 * chain that changed between pages (a commit, a take-back or a fold of
 * another tab) is read again from its start, and after PAGED_TRIES the whole
 * chain is read in one answer, as before. Flags a background pass raises
 * between pages may be read on some pages and not others; each only ever
 * adds what is true (a check, a verdict, a relay's mark), so that is a read
 * a moment older, never a wrong one. A compact row read beside a whole one
 * is the same event either way.
 */
async function readChainPaged(pubkey: string): Promise<ChainRead | null> {
  const size = readPaging.rows
  for (let attempt = 0; attempt < PAGED_TRIES; attempt++) {
    const first = await callEventDb('readChainPage', [pubkey, 0, size, CANONICAL_URL], READ_CHAIN_PATIENCE_MS)
    if (!first) return null
    const pages: ChainPage[] = [first]
    let same = true
    for (let from = size; from < first.length; from += size) {
      const page = await callEventDb('readChainPage', [pubkey, from, size, CANONICAL_URL], READ_CHAIN_PATIENCE_MS)
      if (!page || page.generation !== first.generation || page.length !== first.length || page.headId !== first.headId) { same = false; break }
      pages.push(page)
    }
    if (same) return chainOfPages(pages)
  }
  return callEventDb('readChain', [pubkey, CANONICAL_URL], READ_CHAIN_PATIENCE_MS)
}

/** The pages of one read, as one ChainRead. Exported for the tests. */
export function chainOfPages(pages: readonly ChainPage[]): ChainRead {
  const first = pages[0]
  const events: NostrEvent[] = []
  const published: string[] = []
  const checked: string[] = []
  const ruled: string[] = []
  const canonical: string[] = []
  for (const p of pages) {
    for (let i = 0; i < p.events.length; i++) {
      const e = p.events[i]
      const f = p.flags[i]
      events.push(e)
      if (f & PAGE_ACKED) published.push(e.id)
      if (f & PAGE_CHECKED) checked.push(e.id)
      if (f & PAGE_RULED) ruled.push(e.id)
      if (f & PAGE_CANONICAL) canonical.push(e.id)
    }
  }
  return { events, published, checked, ruled, canonical, stats: first.stats, held: first.held, savedAt: first.savedAt, generation: first.generation, headId: first.headId }
}

/** The chain kept in rows for `pubkey`, in at most the read's patience; `onLate` is handed the real answer when that ran out. */
export function readRows(pubkey: string, onLate?: (late: ChainRead | null | 'unreadable') => void): Promise<RowsRead> {
  const read: Promise<ChainRead | null | 'unreadable'> = rowsSettled(pubkey)
    .then(() => readChainPaged(pubkey))
    // The chain's taking in (takeRows: its ids, its check, the chain built and drawn) is a task of its own, not the end of the last page's.
    // A chain of one page needs no turn of its own.
    .then(async (r) => { if (r && r.events.length > readPaging.rows) await nextTask(); if (r) heldByVerdict(r); return r })
    .catch(() => 'unreadable' as const)
  return new Promise<RowsRead>((resolve) => {
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; resolve('timeout') }, readPatienceMs)
    void read.then((r) => {
      if (timedOut) { onLate?.(r); return }
      clearTimeout(timer)
      resolve(r)
    })
  })
}

/** The rows read back whose verdict is valid under today's rules: their form is not parsed again (lib/events.ts rulesHeld). */
function heldByVerdict(read: ChainRead): void {
  if (!read.ruled?.length) return
  const ruled = new Set(read.ruled)
  rulesHeld(read.events.filter((e) => ruled.has(e.id)))
}

/**
 * The record alone, or 'unreadable'. Waits for this tab's own writes first, so
 * what it says is about other tabs. Within the read's patience, as readRows: a
 * database stuck on another call (one that never answers, behind which calls
 * on the main thread queue) must not hold a move; a look that does not answer
 * proves nothing, and the relays are asked as ever.
 */
export async function rowsHead(pubkey: string): Promise<ChainHeadAnswer | null | 'unreadable'> {
  // A store that stopped answering (releaseStuck) is not waited on before every move: unread, the relays decide, as
  // for any record that cannot be read, and the move goes out without its commit's answer. A look all the same, blind.
  const stuck = tracks.get(pubkey)
  if (stuck?.released === true) { stuck.lookBlind = true; return 'unreadable' }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'unreadable'>((resolve) => { timer = setTimeout(() => resolve('unreadable'), readPatienceMs) })
  const look = (async (): Promise<ChainHeadAnswer | null | 'unreadable'> => {
    try {
      // This tab's own commit first, but not for long: a long one (a whole
      // chain taken in from the relays, written in batches) must not leave
      // the look blind and every move held behind it (2026-11-30: CHAIN HELD,
      // "this device's store stopped answering", on a fresh device). Read
      // between its batches, the record names this tab's last committed head
      // when no other tab has moved: the commit in flight only extends it, and
      // a tab that moved meanwhile makes that commit lost. Compared with
      // committedHead as ever.
      await Promise.race([rowsSettled(pubkey), new Promise((resolve) => setTimeout(resolve, ownWaitMs()))])
      return await callEventDb('chainHead', [pubkey])
    } catch { return 'unreadable' }
  })()
  try {
    const answer = await Promise.race([look, late.then(() => 'late' as const)])
    const t = tracks.get(pubkey)
    if (t) t.lookBlind = answer === 'late'
    return answer === 'late' ? 'unreadable' : answer
  } finally { clearTimeout(timer) }
}

/** How many actions the rows hold for `pubkey`, from the head record alone, for the chip (null when unknown). No side effect on a move's look (rowsHead). */
export async function rowsLength(pubkey: string): Promise<number | null> {
  try { return (await callEventDb('chainHead', [pubkey]))?.length ?? null } catch { return null }
}

/** Copy, read back, compare, switch (lib/eventDb/chainRows.ts). Never rejects: 'failed' leaves the old copies in charge. */
export async function migrateToRows(pubkey: string, source: ChainSource, parted: ChainSource[], from: string[]): Promise<MigrationResult | { status: 'failed'; reason: string }> {
  try {
    return await callEventDb('migrateChain', [TAB_ID, { pubkey, source, parted, from }], MIGRATE_PATIENCE_MS)
  } catch (err) {
    return { status: 'failed', reason: (err as { name?: string }).name ?? 'Error' }
  }
}

/** How long the worker gets to check a chain's rows: the first time it may check every signature of a long chain. */
const CHECK_PATIENCE_MS = 180_000

/**
 * Check the chain's rows (lib/eventDb/chainRows.ts checkChainRows). Rejects
 * when the database will not do it, and the caller checks by other means. With
 * the event worker given up, the database runs on the main thread and checks no
 * signature there: the rows not flagged yet go to the signature worker
 * (lib/sigCheck.ts), and their flags are raised after. A flag that cannot be
 * raised now is raised by the next load's check.
 */
export async function checkRows(pubkey: string): Promise<string[]> {
  await rowsSettled(pubkey)
  const found = await callEventDb('checkChainRows', [pubkey, CANONICAL_URL], CHECK_PATIENCE_MS)
  if (found.needsWhole?.length) needsWholeFound.set(pubkey, found.needsWhole)
  if (found.unchecked.length === 0) return found.bad
  const forged = await checkSignatures(found.unchecked)
  const good = found.unchecked.filter((e) => !forged.has(e.id))
  if (good.length > 0) await callEventDb('flagRows', [good]).catch(() => { /* raised by the next check */ })
  return [...found.bad, ...forged]
}

/** Compact rows the last check found missing a mark, by identity (ChainCheck needsWhole): taken by the store, which asks for them whole. */
const needsWholeFound = new Map<string, string[]>()

/** The compact rows of `pubkey` the last rows check found missing a mark, once. */
export function takeNeedsWhole(pubkey: string): string[] {
  const ids = needsWholeFound.get(pubkey) ?? []
  needsWholeFound.delete(pubkey)
  return ids
}

/** Put these whole copies over `pubkey`'s compact rows (lib/eventDb/chainRows.ts rehydrateRows). Never rejects. */
export async function rehydrate(pubkey: string, whole: NostrEvent[]): Promise<string[]> {
  if (whole.length === 0) return []
  try {
    await rowsSettled(pubkey)
    return await callEventDb('rehydrateRows', [pubkey, whole], SLIM_PATIENCE_MS)
  } catch { return [] }
}

/** Bring the chain's verdict flags up to date, in the worker, in the background (lib/eventDb/chainVerdicts.ts). Never rejects: a verdict not written reads as not checked. */
export async function markVerdicts(pubkey: string, epoch: number): Promise<void> {
  try {
    await rowsSettled(pubkey)
    await callEventDb('markChainVerdicts', [pubkey, epoch], CHECK_PATIENCE_MS)
  } catch { /* the next load tries again */ }
}

/** For tests: the deadline a rows check gets, in place of the signature check's own. */
let checkDeadlineMs: number | null = null

/**
 * checkRows, given no longer than the signature check that needs no database
 * would take (lib/sigCheck.ts sigCheckDeadlineMs): a stuck worker or a database
 * that stops answering must not hold every move for minutes. Rejects on the
 * deadline, and the caller checks by other means. A check that answers late
 * still raises its flags.
 */
export function checkRowsInTime(pubkey: string, count: number): Promise<string[]> {
  const ms = checkDeadlineMs ?? sigCheckDeadlineMs(count)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the rows check ran out of time')), ms)
    checkRows(pubkey).then((bad) => { clearTimeout(timer); resolve(bad) }, (err) => { clearTimeout(timer); reject(err) })
  })
}

/** The worker's patience for one part of a diet of a chain's rows (SLIM_CALL_ROWS rows). */
const SLIM_PATIENCE_MS = 60_000
/** How many rows one call of a diet asks for. */
const SLIM_CALL_ROWS = 1_000

/**
 * Write these rows of `pubkey`'s chain in the compact form (lib/slimEvent.ts,
 * lib/eventDb/chainRows.ts slimChainRows), in the background, after this tab's
 * own writes. Never rejects: a diet that fails leaves the rows whole, which
 * reads exactly as before, and a later diet (this page's next batch, or the
 * next load's first) asks again.
 */
export async function slimRows(pubkey: string, ids: string[]): Promise<SlimRun | null> {
  if (ids.length === 0) return null
  const total: SlimRun = { slimmed: 0, kept: 0, unread: null }
  try {
    // The canonical relay's evidence first: a row is compacted only when its `seen` names it.
    await flushCanonicalNotes()
    // In parts, each its own call: a move's commit is never queued behind a
    // whole chain's diet, which matters most on the main thread (the worker
    // given up), where the database runs one call at a time.
    for (let i = 0; i < ids.length; i += SLIM_CALL_ROWS) {
      await rowsSettled(pubkey)
      const run = await callEventDb('slimChainRows', [pubkey, ids.slice(i, i + SLIM_CALL_ROWS), CANONICAL_URL], SLIM_PATIENCE_MS)
      total.slimmed += run.slimmed
      total.kept += run.kept
      if (run.unread) {
        total.unread = run.unread
        console.warn(`[chain] a row did not read back in its compact form (${run.unread.slice(0, 8)}…): the diet stopped there`)
        break
      }
    }
    return total
  } catch (err) {
    console.warn(`[chain] the chain's rows could not be made compact (${(err as { name?: string }).name ?? 'error'}): they stay whole`)
    return total
  }
}

const wentTo = (s: ReturnType<ReturnType<typeof moveStates>>): boolean => s === 'handed' || s === 'refused'

/** The word that no tab sends these or saves them as the chain, at once. Never on a move a relay has; on one that was handed to one, only when that was `decided`. */
export function markAside(pubkey: string, events: readonly NostrEvent[], decided = false): void {
  if (events.length === 0) return
  const state = whatWentOut(pubkey)
  setAsideInSpare(pubkey, events.filter((e) => state(e.id) !== 'confirmed' && (decided || !wentTo(state(e.id)))))
}

/**
 * Set a branch aside. Once it is, its actions come out of the spare key. A failure is said, and the branch's old copy
 * (if any) stands, in the spare key too, for a later load to set aside.
 */
export async function setAsideRows(pubkey: string, branch: ChainSource, decided = false, goOn: ReadonlySet<string> = new Set()): Promise<void> {
  // First the word that no tab sends them (isAside), for what is neither the chain in the rows nor on a relay. A move
  // that was handed to one is not to be decided about here: its record stays, and the next load has it (chooseLine).
  // `decided`: it was, by chooseLine or by the player. `goOn`: moves of the branch that stay on the chain too, and in
  // the spare key until the rows have them.
  const known = tracks.get(pubkey)?.committedIds
  const out = new Set(branch.published)
  const state = whatWentOut(pubkey)
  const sent = new Set(decided ? [] : branch.events.filter((e) => wentTo(state(e.id))).map((e) => e.id))
  markAside(pubkey, branch.events.filter((e) => !known?.has(e.id) && !out.has(e.id)), decided)
  try { await callEventDb('setAsideBranch', [pubkey, branch]) } catch (err) { console.warn('[chain] a branch could not be set aside', err); return }
  const aside = new Set(branch.events.map((e) => e.id).filter((id) => !sent.has(id) && !goOn.has(id)))
  const t = tracks.get(pubkey)
  asideLanded(pubkey, aside)
  clearSafe(pubkey, (id) => aside.has(id) || (t !== undefined && landed(t)(id)), t && unanswered(t))
}

/**
 * The player kept the relays' version: `events` are this device's moves it leaves out. They are set aside though some
 * may have been handed to a relay, since the player has chosen. `kept` is the relays' chain, no part of it aside.
 */
export function setAsideByChoice(pubkey: string, events: NostrEvent[], kept: readonly NostrEvent[]): void {
  confirmMoves(pubkey, kept)
  if (events.length === 0) return
  markAside(pubkey, events, true)
  void setAsideRows(pubkey, { events, published: [], stats: {}, held: false, savedAt: Date.now() }, true)
}

/** The branches set aside in rows for `pubkey`, oldest first. */
export async function rowsSetAside(pubkey: string): Promise<ChainSource[]> {
  await rowsSettled(pubkey)
  return callEventDb('partedBranches', [pubkey])
}

/** One save, as the store holds the chain. */
export interface ChainWant {
  events: NostrEvent[]
  isPublished: (id: string) => boolean
  nip01Of: (e: NostrEvent) => Nip01Flag
  held: boolean
  stats: Record<string, unknown>
  savedAt: number
  /** Run once this save's commit has landed: what waits for the rows to really hold the chain (the marker). */
  onCommitted?: () => void
  /** Whether the canonical relay is known to hold this action: its row is marked so as it is written (lib/canonicalHeld.ts). */
  canonicalHeld?: (id: string) => boolean
}

interface Track {
  /** The ids by place, as last committed or read. This track's own array: a commit that only adds rows adds their ids to it (run). */
  committed: string[]
  /**
   * The chain array whose ids `committed` is, exactly, when it is one: set as a commit lands, and cleared wherever
   * `committed` is set from anything else (a read). A save of that array plus new moves at its end then keeps all of
   * `committed` without comparing every id (commitFor): twice a WALK step, a pass over the owner's 30,000 and more.
   */
  committedFrom?: readonly NostrEvent[] | null
  committedIds: Set<string>
  acked: Set<string>
  /**
   * The committed ids not yet acked, each with its place in `committed`: what
   * a commit asks about for acks (commitFor), rather than every committed id.
   * Usually the few newest moves the relays have not taken yet.
   */
  unacked: Map<string, number>
  wanted: ChainWant | null
  running: Promise<void> | null
  /** The newest want handed to a commit in flight or waiting: what has not landed yet. */
  latest: ChainWant | null
  landers: Map<string, Array<(landed: boolean) => void>>
  retry: ReturnType<typeof setTimeout> | null
  refusedSaid: boolean
  /**
   * Actions of this tab whose commit lost to another tab's, and every action
   * after one in hand: signed from a head that is gone. Never sent, never
   * written to the rows or the spare key. Only rows that hold one take it out.
   */
  lost: Set<string>
  /**
   * A commit lost, and the store has not yet put the rows in hand
   * (tookBack): nothing that has not committed may go out meanwhile.
   */
  takingBack: boolean
  /** Actions let go before their commit answered: on a lost commit, they may already be on the relays. */
  blind: Set<string>
  /** Nothing at all goes out from this tab: a lost action may be on the relays beside the winner (holdChain). */
  held: boolean
  /** The last look before a move ran out of time (rowsHead): the next save's new actions must land before they go out. */
  lookBlind: boolean
  /**
   * Actions signed after a look that ran out of time: nobody compared them with
   * another tab's head, so only their commit can say they won. They wait for its
   * answer, stay signed and queued meanwhile, for stuckMs at most: past that the
   * store has stopped answering, and they go out blind (releaseStuck).
   */
  mustLand: Set<string>
  /** Armed for each save while an action waits on it (armStuck): past stuckMs the store has stopped answering (releaseStuck). Then, for a long save, until it is past its own patience, when the person is told. */
  stuckTimer: ReturnType<typeof setTimeout> | null
  /** The store stopped answering: moves go out without it, and the look before a move skips it, until a commit answers. */
  released: boolean
  /** The person has been told the store stopped answering (onChainStuck). */
  stuckSaid: boolean
  /** When the save in flight runs past its own patience, for a long one (a whole chain after a catch-up); 0 for an ordinary save. */
  longUntil: number
  /**
   * Commits that ran out of time since the last that landed: each may still land, and the next commit then finds its
   * head (run). Only the head and length, never the events: a long hang on a long chain would keep a copy of the whole
   * chain's list per try (review of #1369, N1). Kept through an error answer: a commit that timed out before it opened
   * its transaction may land after one (N3).
   */
  maybeLanded: Array<{ headId: string; length: number }>
  /** Two tabs' lines from one move, and it is not known yet which goes on (askingRelays): nothing goes out or is signed. */
  asking: boolean
  /** While `asking`: the line in hand is in no store, for neither had room, so it stays in hand and is not saved over the rows (keepInHand). */
  onlyHere: boolean
  /** A load put moves of the spare key in hand, whoever kept them there: they come out of it with the next commit that has them (tookTail). */
  tookTail: boolean
}

const tracks = new Map<string, Track>()

function trackOf(pubkey: string): Track {
  let t = tracks.get(pubkey)
  if (!t) {
    t = { committed: [], committedIds: new Set(), acked: new Set(), unacked: new Map(), wanted: null, running: null, latest: null, landers: new Map(), retry: null, refusedSaid: false, lost: new Set(), takingBack: false, blind: new Set(), held: false, lookBlind: false, mustLand: new Set(), stuckTimer: null, released: false, stuckSaid: false, longUntil: 0, maybeLanded: [], asking: false, onlyHere: false, tookTail: false }
    tracks.set(pubkey, t)
  }
  return t
}

/** Whether this tab writes `pubkey`'s chain to rows: a read of them, or a switch, has been taken in. */
export function inRows(pubkey: string): boolean {
  return tracks.has(pubkey)
}

/** The rows say this: what this tab now takes as committed, whatever it thought before. */
export function noteCommitted(pubkey: string, ids: string[], published: string[]): void {
  const t = trackOf(pubkey)
  // A copy: a later commit adds its ids to this array in place (run), never to the caller's.
  t.committed = ids.slice()
  t.committedFrom = null
  t.committedIds = new Set(ids)
  t.acked = new Set(published)
  t.unacked = unackedOf(t.committed, t.acked)
  for (const id of ids) t.lost.delete(id)
}

/**
 * The store has put the rows in hand after a lost commit: what it now holds
 * was read from them, and the actions that lost are out of it. Saves and sends
 * go on from here. The lost actions stay refused.
 */
export function tookBack(pubkey: string): void {
  const t = tracks.get(pubkey)
  if (t) t.takingBack = false
}

/**
 * Nothing more goes out from this tab for `pubkey`, committed or not, until a
 * load: an action that lost may be on the relays beside the one that won, and
 * what the relays hold decides that, not this tab.
 */
export function holdChain(pubkey: string): void {
  const t = tracks.get(pubkey)
  if (t) t.held = true
}

export function chainHeld(pubkey: string): boolean {
  return tracks.get(pubkey)?.held === true
}

/** The relays are being asked which of two lines went out, or have answered. While they are, nothing of `pubkey` is signed or sent. */
export function setAskingRelays(pubkey: string, asking: boolean): void {
  const t = trackOf(pubkey)
  t.asking = asking
  if (!asking) t.onlyHere = false
  if (!asking) releasedHandler?.()
}

/**
 * The line in hand is on this device in no other place while the relays are asked: it is not written over the rows, which
 * hold the other line, until they have answered (setAskingRelays).
 */
export function keepInHand(pubkey: string): void {
  trackOf(pubkey).onlyHere = true
}

export function askingRelays(pubkey: string): boolean {
  return tracks.get(pubkey)?.asking === true
}

/** Another tab's line in the rows was set aside for the one in hand: what is in hand did not lose, and is saved over it. */
export function winsOverRows(pubkey: string): void {
  const t = tracks.get(pubkey)
  if (!t) return
  t.lost.clear()
  t.takingBack = false
}

/** What this device knows of each move (lib/spareLines.ts), by the rows as last read and the spare key as it is now. */
export function whatWentOut(pubkey: string): ReturnType<typeof moveStates> {
  const t = tracks.get(pubkey)
  return moveStates(pubkey, (id) => t?.acked.has(id) === true)
}

/** The relays answered for these moves: which of them they hold. */
export function noteWentOut(pubkey: string, moves: readonly NostrEvent[], held: (id: string) => boolean): void {
  heardFromRelays(pubkey, moves, held)
}

/** The line was chosen (lib/spareKey.ts choiceMade). */
export const lineChosen = choiceMade

/**
 * A relay has these moves: it said OK, or brought them. A mark that one was set aside goes, and so does that it lost a
 * commit on this page: with that it would never be saved from here again, though it is part of the chain. Not while a
 * lost commit is being taken back, which that mark is for.
 */
export function relayHas(pubkey: string, events: readonly NostrEvent[]): void {
  confirmMoves(pubkey, events)
  const t = tracks.get(pubkey)
  if (t && t.lost.size > 0 && !t.takingBack) for (const e of events) t.lost.delete(e.id)
}

/** The rows as read say what the relays have: notes about those moves are done with. */
export function clearSentNotes(pubkey: string): void {
  const t = tracks.get(pubkey)
  if (t) clearNotes(pubkey, (id) => t.acked.has(id), (id) => t.committedIds.has(id))
}

/** Whether this move of the chain in hand was set aside, here or by another tab: it is taken back then, as one that lost. */
export function takenBackAsAside(pubkey: string, id: string): boolean {
  if (!isAside(pubkey, id)) return false
  const t = tracks.get(pubkey)
  if (t && !t.takingBack && !t.held) {
    console.warn(`[chain] ${id.slice(0, 8)}… was set aside by another tab: it is taken back, not sent`)
    if (!t.committedIds.has(id)) t.lost.add(id)
    t.takingBack = true
    lostHandler?.(pubkey, [])
  }
  return true
}

/** What the store does when another tab handed over a move from the same place as this tab's next one: it chooses again. Installed by the store. */
let rivalHandler: ((pubkey: string) => void) | null = null
export function onRival(handler: (pubkey: string) => void): void { rivalHandler = handler }

/**
 * The last word before a move is handed to a relay, in the same turn as the sending. False, and the move is taken back
 * as one that lost, when it was set aside, here or by another tab, since it came in hand. False too when another tab
 * handed over a move from the same place: then nothing goes out until the store has chosen again (onRival). True notes
 * that it is going.
 */
export function goingOut(event: NostrEvent): boolean {
  const pubkey = event.pubkey
  const t = tracks.get(pubkey)
  if (takenBackAsAside(pubkey, event.id)) return false
  if (!t) return true
  const rival = handedRival(pubkey, event)
  if (rival !== null) {
    console.warn(`[chain] another tab sent ${rival.slice(0, 8)}… from the same place as ${event.id.slice(0, 8)}…: this one is not sent`)
    if (!t.asking) { t.asking = true; rivalHandler?.(pubkey) }
    return false
  }
  if (!t.committedIds.has(event.id)) t.blind.add(event.id)
  noteHanded(pubkey, event, t.committedIds.has(event.id))
  return true
}

/** Whether a lost commit of `pubkey` is still waiting to be taken back. */
export function takingBack(pubkey: string): boolean {
  return tracks.get(pubkey)?.takingBack === true
}

/** Whether this action lost to another tab, or follows one that did. */
export function chainLost(pubkey: string, id: string): boolean {
  return tracks.get(pubkey)?.lost.has(id) === true
}

/** Every action of `events` from the first that lost: none of it may leave or be kept as the chain. */
function markAfterLost(t: Track, events: NostrEvent[]): boolean {
  // Nothing lost (all but always): no pass over the chain at every save.
  if (t.lost.size === 0) return false
  const from = events.findIndex((e) => t.lost.has(e.id))
  if (from < 0) return false
  for (let i = from; i < events.length; i++) if (!t.committedIds.has(events[i].id)) t.lost.add(events[i].id)
  return true
}

/** The committed ids not in `acked`, each with its place: Track.unacked built afresh. */
function unackedOf(committed: readonly string[], acked: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>()
  for (let i = 0; i < committed.length; i++) if (!acked.has(committed[i])) out.set(committed[i], i)
  return out
}

/** The head this tab last committed or read, or null. */
export function committedHead(pubkey: string): { headId: string | null; length: number } {
  const t = tracks.get(pubkey)
  return { headId: t?.committed[t.committed.length - 1] ?? null, length: t?.committed.length ?? 0 }
}

/**
 * What the store does when a commit lost to another tab. Installed by the
 * store. `out` names the lost actions that may already be on the relays: let
 * go before the answer came (a commit slower than landPatienceMs, or a write
 * refused earlier), or marked published. Empty, nothing of this has left.
 */
let lostHandler: ((pubkey: string, out: string[]) => void) | null = null
export function onChainLost(handler: (pubkey: string, out: string[]) => void): void { lostHandler = handler }

/**
 * What a retry saves: the chain as the store holds it now, installed by the
 * store. Never a want kept from before: a read may have replaced the chain in
 * hand since (another tab's move taken in), and that want would write what was
 * taken back over what won. False when the store has nothing to save for it.
 */
let resaveHandler: ((pubkey: string) => boolean) | null = null
export function onChainResave(handler: (pubkey: string) => boolean): void { resaveHandler = handler }

/**
 * What the store says when actions that must land have waited stuckMs for a
 * commit that does not answer (true: they have gone out without it, and the
 * moves after them go too), and when one does answer again (false).
 * Installed by the store.
 */
let stuckHandler: ((pubkey: string, stuck: boolean) => void) | null = null
export function onChainStuck(handler: (pubkey: string, stuck: boolean) => void): void { stuckHandler = handler }

/** A commit answered, whatever it said: no store is stuck for `pubkey` now. The next save arms its own timer (run). */
function commitAnswered(pubkey: string, t: Track): void {
  if (t.stuckTimer) { clearTimeout(t.stuckTimer); t.stuckTimer = null }
  t.released = false
  t.longUntil = 0
  if (t.stuckSaid) { t.stuckSaid = false; stuckHandler?.(pubkey, false) }
}

/**
 * Actions put in hand from the spare key while the rows could not be read:
 * nobody could compare them with another tab's commit. None goes out until a
 * commit or the relays have answered for the head (vouch). Per identity.
 */
const unvouched = new Map<string, Set<string>>()
/** What runs when actions held back are free to go: the publisher's drain. Installed by the publisher. */
let releasedHandler: (() => void) | null = null
export function onReleased(handler: () => void): void { releasedHandler = handler }

/** Hold these actions back until a commit or the relays answer for `pubkey`'s head. */
export function holdUntilVouched(pubkey: string, ids: string[]): void {
  if (ids.length === 0) return
  const held = unvouched.get(pubkey) ?? new Set<string>()
  for (const id of ids) held.add(id)
  unvouched.set(pubkey, held)
}

/** A commit or the relays answered for `pubkey`'s head: what was held back may go, and the drain is asked for. */
export function vouch(pubkey: string): void {
  if (!unvouched.delete(pubkey)) return
  releasedHandler?.()
}

/** Whether any action of `pubkey` waits for a commit or the relays to answer (holdUntilVouched). */
export function anyUnvouched(pubkey: string): boolean {
  return (unvouched.get(pubkey)?.size ?? 0) > 0
}

/** Whether `pubkey`'s store stopped answering, its moves go out without it, and the person has been told (onChainStuck). */
export function chainStuck(pubkey: string): boolean {
  return tracks.get(pubkey)?.stuckSaid === true
}

/** Whether this action waits for a commit or the relays to answer (holdUntilVouched). */
export function unvouchedAction(pubkey: string, id: string): boolean {
  return unvouched.get(pubkey)?.has(id) === true
}

/** Whether this tab's last save was refused, a full disk mostly: what it sent since is in no rows, and another tab's move may be there in its place. */
export function saveRefused(pubkey: string): boolean {
  return tracks.get(pubkey)?.refusedSaid === true
}

/** Whether this action was let go before it landed: it may be on the relays though no commit has it. */
export function wentOut(pubkey: string, id: string): boolean {
  return tracks.get(pubkey)?.blind.has(id) === true
}

/** An action chainLanded let go is not going yet, if it ever does: it may be on the relays only from goingOut on, or when it was handed over before. */
export function notYetOut(pubkey: string, id: string): void {
  if (!handedHere(id)) tracks.get(pubkey)?.blind.delete(id)
}

/** What the store does when a write was refused: once per identity per page, until one lands. */
let refusedHandler: ((pubkey: string, quota: boolean) => void) | null = null
export function onChainRefused(handler: (pubkey: string, quota: boolean) => void): void { refusedHandler = handler }

/** What differs from what has committed. */
export function commitFor(pubkey: string, t: Pick<Track, 'committed' | 'acked'> & Partial<Pick<Track, 'unacked' | 'committedFrom'>>, w: ChainWant): ChainCommit {
  let keep = 0
  const n = Math.min(t.committed.length, w.events.length)
  // The very events `committed` was made from, with moves added at the end: every committed id is kept, as the
  // comparison below would find (the same objects, so the same ids).
  if (t.committedFrom && t.committedFrom.length === t.committed.length && grownFrom(t.committedFrom, w.events)) keep = n
  else while (keep < n && t.committed[keep] === w.events[keep].id) keep++
  const acks: string[] = []
  if (t.unacked) {
    // Only what is committed and not acked can become an ack: the few newest
    // moves, not a look at every id of the chain twice a WALK step (a pass
    // over the owner's 39,000 ids each commit, 2026-12-03). In chain order.
    for (const [id, at] of t.unacked) if (at < keep && w.isPublished(id)) acks.push(id)
    if (acks.length > 1) acks.sort((a, b) => t.unacked!.get(a)! - t.unacked!.get(b)!)
  } else {
    for (let i = 0; i < keep; i++) {
      const id = w.events[i].id
      if (w.isPublished(id) && !t.acked.has(id)) acks.push(id)
    }
  }
  return {
    pubkey,
    expectHead: t.committed[t.committed.length - 1] ?? null,
    keep,
    // The canonical relay's mark goes on with the row (lib/canonicalHeld.ts): a
    // compact row needs it, and a note made before the row existed has nowhere
    // else to land (review of #1033, N1).
    rows: w.events.slice(keep).map((event) => ({ event, nip01: w.nip01Of(event), acked: w.isPublished(event.id), ...(w.canonicalHeld?.(event.id) ? { seen: CANONICAL_URL } : {}) })),
    acks,
    length: w.events.length,
    headId: w.events[w.events.length - 1].id,
    spawnId: w.events[0].id,
    savedAt: w.savedAt,
    held: w.held,
    stats: w.stats,
  }
}

function settleLanders(t: Track, answer: (id: string) => boolean | null): void {
  for (const [id, waiting] of t.landers) {
    const a = answer(id)
    if (a === null) continue
    t.landers.delete(id)
    for (const resolve of waiting) resolve(a)
  }
}

/** `w` was not to land: another tab's line is the chain. */
function loseCommit(pubkey: string, t: Track, w: ChainWant): void {
  // Nothing of this landed, and what waits behind it extends the same
  // lost head. All of it is refused from now, before anything is read:
  // the store reads what did land and takes it from there.
  const behind = t.wanted ?? w
  t.wanted = null
  t.latest = null
  if (t.retry) { clearTimeout(t.retry); t.retry = null }
  const lostNow = [...w.events, ...behind.events].filter((e) => !t.committedIds.has(e.id))
  for (const e of lostNow) t.lost.add(e.id)
  t.takingBack = true
  const out = [...new Set(lostNow.filter((e) => w.isPublished(e.id) || behind.isPublished(e.id) || t.blind.has(e.id)).map((e) => e.id))]
  settleLanders(t, (id) => (t.committedIds.has(id) ? true : false))
  lostHandler?.(pubkey, out)
}

async function run(pubkey: string, t: Track): Promise<void> {
  while (t.wanted) {
    const w = t.wanted
    t.wanted = null
    // A save made before the take-back (a retry armed earlier, a save while it
    // is under way) still holds what lost: never written, whatever head it names.
    // Nor is one that is only in hand while the relays are asked about it: the chain is saved once they have answered.
    if (t.takingBack || t.onlyHere || markAfterLost(t, w.events)) continue
    const commit = commitFor(pubkey, t, w)
    // Set aside by another tab since it came in hand: lost, as to a commit of that tab's.
    if (asideOf(pubkey, commit.rows.filter((r) => !r.acked).map((r) => r.event)).length > 0) { loseCommit(pubkey, t, w); return }
    const committedBefore = t.committed
    const commitFrom = laneNow()
    const patienceMs = commitPatienceMs(commit.rows.length)
    // Each save gets its own stuckMs while an action waits on it: a save before it that answered cleared the last
    // timer, and this one may be the one that hangs (gate review of #1369, B1).
    t.longUntil = commit.rows.length > BATCH_FROM_ROWS ? Date.now() + patienceMs : 0
    armStuck(pubkey, t)
    try {
      const result = await callEventDb('commitChain', [TAB_ID, commit], patienceMs)
      laneSince('commit', commitFrom)
      const late = result.status === 'lost' ? lateLanding(t, result.record, w.events) : null
      commitAnswered(pubkey, t)
      if (late) {
        // Not another tab: a commit of this tab that ran out of time landed after all, and this one was made from
        // before it. It is what has committed now, and the save is made again from there.
        t.maybeLanded = []
        t.committed = late.map((e) => e.id)
        t.committedIds = new Set(t.committed)
        t.committedFrom = late
        t.unacked = unackedOf(t.committed, t.acked)
        for (const id of t.blind) if (t.committedIds.has(id)) t.blind.delete(id)
        for (const id of t.mustLand) if (t.committedIds.has(id)) t.mustLand.delete(id)
        settleLanders(t, (id) => (t.committedIds.has(id) ? true : null))
        t.wanted ??= w
        continue
      }
      if (result.status === 'lost') {
        loseCommit(pubkey, t, w)
        return
      }
      // A WALK step's commit only adds its row (twice a step: as it lands, and as the relays take it): its ids are
      // added to what was committed. Built again from the whole chain each time, the list and the set of the
      // owner's 39,048 ids were about 1.6 MB and 7 ms a commit, held until the next one: a good part of the heap
      // that grew 45 MB/s while he walked, and of the ~2.7 GB collection that skipped a frame (2026-12-03). Built
      // again when the commit replaced anything, or when what was committed changed while it ran.
      const added = t.committed === committedBefore && commit.keep === committedBefore.length
      if (added) {
        for (const r of commit.rows) {
          if (!r.acked && !t.acked.has(r.event.id)) t.unacked.set(r.event.id, t.committed.length)
          t.committed.push(r.event.id)
          t.committedIds.add(r.event.id)
        }
      } else {
        t.committed = w.events.map((e) => e.id)
        t.committedIds = new Set(t.committed)
      }
      // Either way `committed` is now exactly the ids of this save's events (commitFor).
      t.committedFrom = w.events
      t.maybeLanded = []
      for (const r of commit.rows) if (r.acked) t.acked.add(r.event.id)
      for (const id of commit.acks) { t.acked.add(id); t.unacked.delete(id) }
      if (!added) t.unacked = unackedOf(t.committed, t.acked)
      t.refusedSaid = false
      if (t.retry) { clearTimeout(t.retry); t.retry = null }
      // The few let go early or held for their commit, not every id of the chain.
      for (const id of t.blind) if (t.committedIds.has(id)) t.blind.delete(id)
      for (const id of t.mustLand) if (t.committedIds.has(id)) t.mustLand.delete(id)
      // This tab's own moves, now in the rows. Never another tab's: its move may be nowhere else (2026-12-22).
      clearWritten(pubkey, landed(t), unanswered(t))
      answered(pubkey, commit.acks)
      if (commit.rows.length <= BATCH_FROM_ROWS) answered(pubkey, commit.rows.filter((r) => r.acked).map((r) => r.event.id))
      if (t.tookTail) { t.tookTail = false; clearTail(pubkey) }
      w.onCommitted?.()
      settleLanders(t, (id) => (t.committedIds.has(id) ? true : null))
    } catch (err) {
      // A full disk, or a database that will not answer. The chain in hand is
      // untouched. An action that cannot be saved may still go to the relays,
      // and there it is safe, so nothing waits on this.
      const name = (err as { name?: string }).name
      // Out of time (lib/eventDb/client.ts): the store did not answer, and the commit may still land. Its head is
      // noted for the next commit (above), and what waits goes out without it, as when it stops answering.
      const timedOut = name === 'TimeoutError'
      if (timedOut) {
        t.maybeLanded.push({ headId: commit.headId, length: commit.length })
        if (!t.released) releaseStuck(pubkey, t)
      } else commitAnswered(pubkey, t)
      console.warn(`[chain] a save could not be written (${name ?? 'error'}): the chain stays in this tab, and it is tried again`)
      writeTailOf(pubkey, t, t.wanted ?? w)
      if (t.held || t.takingBack) settleLanders(t, (id) => t.committedIds.has(id))
      else {
        for (const id of t.landers.keys()) t.blind.add(id)
        settleLanders(t, () => true)
      }
      if (!timedOut && !t.refusedSaid) { t.refusedSaid = true; refusedHandler?.(pubkey, name === 'QuotaExceededError') }
      // What waits is newer, and carries everything this one did: the next
      // try is the newest, a while from now. Not at once: a full disk stays full.
      const again = t.wanted ?? w
      t.wanted = null
      if (!t.retry) t.retry = setTimeout(() => { t.retry = null; if (!(resaveHandler?.(pubkey) ?? false)) saveRows(pubkey, t.latest ?? again) }, retryMs)
      return
    }
  }
  t.latest = null
}

/**
 * How long the worker is given for a commit of `rows` rows before it is given
 * up (lib/eventDb/client.ts). A move is one row, and the usual patience; a
 * whole chain adopted after a catch-up is every row in one transaction, and a
 * worker still writing it is alive. Given up after the usual 10 s, it was
 * terminated mid-write and the database ran on the main thread for the rest of
 * the page, every later commit, read and check with it (2026-11-30: a 20,000
 * move catch-up, then WALK steps of 6.8 s).
 */
export function commitPatienceMs(rows: number): number {
  return rows > BATCH_FROM_ROWS ? Math.max(120_000, WORKER_PATIENCE_MS + rows * 6) : WORKER_PATIENCE_MS + rows * 6
}

/** Keep the chain as `w` says, in rows. Returns at once. */
export function saveRows(pubkey: string, w: ChainWant): void {
  if (w.events.length === 0) return
  const t = trackOf(pubkey)
  // What follows an action that lost is refused at once, before any write.
  markAfterLost(t, w.events)
  // Signed after a look that ran out of time: these go out only once their commit has answered.
  if (t.lookBlind) {
    for (const e of w.events) if (!t.committedIds.has(e.id)) t.mustLand.add(e.id)
    t.lookBlind = false
  }
  t.wanted = w
  t.latest = w
  if (t.running) return
  const running = run(pubkey, t).finally(() => { if (t.running === running) t.running = null; if (t.wanted) saveRows(pubkey, t.wanted) })
  t.running = running
}

/** Resolves once every write asked for `pubkey` so far has been answered. */
export async function rowsSettled(pubkey: string): Promise<void> {
  const t = tracks.get(pubkey)
  while (t?.running) await t.running
}

/**
 * Whether the publisher may send this action. True once it has landed, or
 * when landing cannot be known (no rows here, a refused write, a database that
 * has not answered in time: the relays are then the safer place for it). False
 * when another tab's commit won, for the action that lost and every action
 * after it, at once and for good; and for anything not committed while a lost
 * commit waits to be taken back. Those must never leave this device.
 */
export function chainLanded(pubkey: string, id: string): Promise<boolean> {
  if (unvouchedAction(pubkey, id)) return Promise.resolve(false)
  const t = tracks.get(pubkey)
  if (!t) return Promise.resolve(true)
  if (t.held || t.asking || t.lost.has(id)) return Promise.resolve(false)
  if (t.committedIds.has(id)) return Promise.resolve(true)
  if (t.takingBack) return Promise.resolve(false)
  if (!t.running) { t.blind.add(id); return Promise.resolve(true) }
  // The store stopped answering (stuckMs past, no commit answered since): nothing waits on it any more. The relays
  // are the safer place for a move then, as for a refused write; a commit that answers later still says whether it lost.
  if (t.released) { t.blind.add(id); t.mustLand.delete(id); return Promise.resolve(true) }
  // Signed after a look that ran out of time: only the commit's answer lets it go, for stuckMs at most. Past that the
  // store has stopped answering: what waits goes out (releaseStuck), and the person is told, quietly, once, until a
  // commit answers. Never held for good: a device whose store hangs (2026-12-19, "CHAIN HELD ... Moves wait here,
  // unsent." until a reload) kept every move after it off the relays.
  const patient = !t.mustLand.has(id)
  if (!patient) armStuck(pubkey, t)
  return new Promise((resolve) => {
    const timer = !patient ? undefined : setTimeout(() => {
      const waiting = t.landers.get(id)
      if (waiting) { t.landers.set(id, waiting.filter((r) => r !== settle)); if (t.landers.get(id)?.length === 0) t.landers.delete(id) }
      // Its commit may still lose: then it is noted as out, and the store holds the chain and says so.
      console.warn('[chain] an action did not land in time: sending it anyway, as it was before rows')
      t.blind.add(id)
      resolve(true)
    }, landPatienceMs)
    const settle = (landed: boolean): void => { clearTimeout(timer); resolve(landed) }
    t.landers.set(id, [...(t.landers.get(id) ?? []), settle])
  })
}

/**
 * The events of this tab's own commit that ran out of time and landed after all, when the record a lost commit met is
 * its head: cut from the newest save (`events`), which carries it on. Null for anything else, another tab's win.
 */
function lateLanding(t: Track, record: { headId: string; length: number } | null, events: readonly NostrEvent[]): readonly NostrEvent[] | null {
  if (!record || record.length < 1 || record.length > events.length) return null
  if (!t.maybeLanded.some((m) => m.headId === record.headId && m.length === record.length)) return null
  if (events[record.length - 1].id !== record.headId) return null
  return events.slice(0, record.length)
}

/** Whether an action waits on the store: signed after a blind look, not committed, not lost (mustLand). */
function waitsOnStore(t: Track): boolean {
  for (const m of t.mustLand) if (!t.committedIds.has(m) && !t.lost.has(m)) return true
  return false
}

/** Start stuckMs for the save in flight while an action waits on it, unless one runs or the store is already let go. */
function armStuck(pubkey: string, t: Track): void {
  if (t.stuckTimer || t.released || !waitsOnStore(t)) return
  t.stuckTimer = setTimeout(() => {
    t.stuckTimer = null
    if (waitsOnStore(t)) releaseStuck(pubkey, t)
  }, stuckMs)
}

/**
 * The store has not answered a commit for stuckMs: every move waiting on it goes out now, let go as one that did not
 * land in time is (`blind`: a commit that answers later and loses still holds the chain and says so), and so does
 * every move after it until a commit answers (chainLanded). The chain in hand and the spare key are untouched. Not
 * while the chain is held or a lost commit is being taken back: then nothing goes out, as chainLanded says.
 */
function releaseStuck(pubkey: string, t: Track): void {
  if (t.stuckTimer) { clearTimeout(t.stuckTimer); t.stuckTimer = null }
  if (t.held || t.takingBack) {
    settleLanders(t, (id) => t.committedIds.has(id))
    return
  }
  t.released = true
  for (const id of t.mustLand) if (!t.committedIds.has(id) && !t.lost.has(id)) t.blind.add(id)
  t.mustLand.clear()
  console.warn('[chain] the store stopped answering: moves go out to the relays without it until it answers again')
  settleLanders(t, (id) => {
    if (t.committedIds.has(id)) return true
    if (t.lost.has(id)) return false
    t.blind.add(id)
    return true
  })
  // A long save (a whole chain after a catch-up) within its own patience is busy, not stuck: the moves go, and the
  // person is told only once it is past that.
  const wait = t.longUntil - Date.now()
  if (wait > 0) {
    t.stuckTimer = setTimeout(() => { t.stuckTimer = null; if (t.released) sayStuck(pubkey, t) }, wait)
    return
  }
  sayStuck(pubkey, t)
}

function sayStuck(pubkey: string, t: Track): void {
  if (t.stuckSaid) return
  t.stuckSaid = true
  stuckHandler?.(pubkey, true)
}

/** About as much as one localStorage key takes (browsers allow some 5 million characters a site): larger is never even serialized. */
const TAIL_TRY_CHARS = 4_500_000

/**
 * Keep in the spare key what a save not committed holds: every action of it
 * first (a small chain then has its published head offline too), and, when
 * that is too big to try or localStorage refuses it, only what no relay has.
 * A whole chain taken in from the relays and not yet committed is about
 * 150 MB, which the key always refused, and with it the unsent moves it was
 * there for (2026-11-30); the relays hold the rest. True when something kept.
 */
function writeTailOf(pubkey: string, t: Pick<Track, 'committedIds'>, w: ChainWant): boolean {
  const notCommitted = w.events.filter((e) => !t.committedIds.has(e.id))
  if (notCommitted.length === 0) return false
  let chars = 0
  for (const e of notCommitted) { chars += eventBytes(e); if (chars > TAIL_TRY_CHARS) break }
  if (chars <= TAIL_TRY_CHARS && writeTail(pubkey, notCommitted, w.events, w.isPublished)) return true
  return writeTail(pubkey, notCommitted.filter((e) => !w.isPublished(e.id)), w.events)
}

/**
 * Keep actions no store has yet in the spare key. `chain` is the whole chain in hand, when `events` is only part of it,
 * and `onRelay` says which of them a relay has.
 * False when localStorage refused them: it is full too, the chain stays in this tab, and the toast has said so.
 */
export function writeTail(pubkey: string, events: NostrEvent[], chain: readonly NostrEvent[] = events, onRelay?: (id: string) => boolean): boolean {
  // An action that lost is never kept to come back on a load.
  const lost = tracks.get(pubkey)?.lost
  const keep = lost && lost.size > 0 ? events.filter((e) => !lost.has(e?.id)) : events
  // Asked only when there is no room, so the ids are gathered then.
  let ids: Set<string> | null = null
  return keepSpare(pubkey, keep, (id) => !lost?.has(id) && (ids ??= new Set(chain.map((e) => e.id))).has(id), onRelay)
}

/** Whether an action needs the spare key no more: it is in the rows, and on WebKit a relay has it too. */
const landed = (t: Pick<Track, 'committedIds' | 'acked'>) => (id: string): boolean => t.committedIds.has(id) && (!keepsUnsentInTail() || t.acked.has(id))

/** In the rows, with no relay known to have it: a note that it was handed to one still matters. */
const unanswered = (t: Pick<Track, 'committedIds' | 'acked'>) => (id: string): boolean => t.committedIds.has(id) && !t.acked.has(id)

/** What has landed comes out of the spare key, whichever tab put it there: after a read of the rows, never on another tab's word. */
export function clearTail(pubkey: string): void {
  const t = tracks.get(pubkey)
  if (t) clearSafe(pubkey, landed(t), unanswered(t))
}

/** Moves of the spare key are in hand now: once they have landed they come out of it, though another tab kept them. */
export function tookTail(pubkey: string): void {
  trackOf(pubkey).tookTail = true
}

/** What a save does for the spare key: on WebKit, it always holds what no relay has yet. */
export function tailOnSave(pubkey: string, unsent: () => NostrEvent[]): void {
  if (keepsUnsentInTail()) writeTail(pubkey, unsent())
}

/** Every action in the spare key, whichever tab put it there, each after the one it follows. */
export function readTail(pubkey: string): NostrEvent[] {
  return readSpare(pubkey)
}

/**
 * The page is being hidden or left, and a worker's write may not outlive it:
 * what has not landed goes where a write is done before this returns. A commit
 * that does land makes what is kept redundant, and the next load clears it.
 */
export function flushRowsToTail(): void {
  for (const [pubkey, t] of tracks) {
    const w = t.latest ?? t.wanted
    if (!w) continue
    writeTailOf(pubkey, t, w)
  }
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('pagehide', flushRowsToTail)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushRowsToTail() })
}

/** For tests: wait for every queued write. */
export async function chainRowsSettled(): Promise<void> {
  for (const pubkey of [...tracks.keys()]) await rowsSettled(pubkey)
}

/** For tests. */
export function setRowsPatience(p: { read?: number; land?: number; retry?: number; deploy?: number; check?: number | null; stuck?: number }): void {
  if (p.stuck !== undefined) stuckMs = p.stuck
  if (p.check !== undefined) checkDeadlineMs = p.check
  if (p.deploy !== undefined) deployPatienceMs = p.deploy
  if (p.read !== undefined) readPatienceMs = p.read
  if (p.land !== undefined) landPatienceMs = p.land
  if (p.retry !== undefined) retryMs = p.retry
}
