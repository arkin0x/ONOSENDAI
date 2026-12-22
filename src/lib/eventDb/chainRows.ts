/**
 * chainRows.ts - an identity's chain as rows: one row per action, plus one
 * small record that names the head. Plain functions on an open database, so
 * the event worker and the fallback on the main thread run the same code.
 *
 * A move is one row and one small record in one transaction, whatever the
 * chain's length. A fold that drops actions takes their place in the chain
 * away and leaves the rows, signed facts nothing reads as part of the chain.
 *
 * Two tabs cannot fork here. A commit that changes the chain names the head it
 * extends, and IndexedDB runs read-write transactions on a store one at a
 * time, across tabs too. So of two moves signed from one head the first to
 * commit wins and the second is told `lost`, in the transaction that would
 * have written it, before anything is sent to a relay. There is no window
 * and no expiry: a reader only ever sees what has committed, whole.
 */

import { getEventHash, verifyEvent, type VerifiedEvent } from 'nostr-tools/pure'
import { request } from '../idb'
import { actionLink, hopProofForm, parseAction, type NostrEvent } from '../events'
import { isSlim, slimOf } from '../slimEvent'
import { carried, countRow, inTransaction } from './store'
import { verdictOf, type ChainVerdict } from './chainVerdicts'
import { CHAIN_RULES_EPOCH } from '../chainRulesEpoch'
import { BUDGET_KEY, CHAINS, EMPTY_BUDGET, EVENTS, META, MOVEMENT_KIND, PARTED, eventOf, nip01Rank, rowOf, utf8Bytes, type BudgetTotals, type EventRow, type Nip01Flag } from './schema'

/** The small record of one identity's chain. */
export interface ChainRecord {
  pubkey: string
  own: boolean
  spawnId: string
  headId: string
  length: number
  /** Rises by one on every change of the chain's actions. */
  generation: number
  /** When the actions last changed (the #528 tiebreak): an acknowledgement keeps it. */
  savedAt: number
  held: boolean
  stats: Record<string, unknown>
  /** Where the chain's verdicts stand (chainVerdicts.ts): it names the head it was reached at, so a move leaves it honest. */
  verdict?: ChainVerdict
}

/**
 * One action as a commit or a copy hands it in. `seen`: a relay known to hold
 * it, written to the row with it (the canonical relay's mark, which a compact
 * row needs: lib/canonicalHeld.ts).
 */
export interface ChainRowIn { event: NostrEvent; nip01: Nip01Flag; acked: boolean; seen?: string }

export interface ChainCommit {
  pubkey: string
  /** The head this tab believes it extends; null when it believes there is no chain yet. */
  expectHead: string | null
  /** The places below this are as they were. */
  keep: number
  /** The actions from place `keep` on, in order. */
  rows: ChainRowIn[]
  /** Actions below `keep` that a relay has taken since. */
  acks: string[]
  length: number
  headId: string
  spawnId: string
  savedAt: number
  held: boolean
  stats: Record<string, unknown>
}

export type ChainCommitResult =
  /** `repeated`: this exact commit had landed already (a worker given up on after it finished, a retry). */
  | { status: 'ok'; changed: boolean; repeated: boolean; generation: number }
  /** Another tab's commit got there first. Nothing was written. */
  | { status: 'lost'; record: ChainRecord | null }

const placesFrom = (pubkey: string, n: number): IDBKeyRange => IDBKeyRange.bound([pubkey, n], [pubkey, Infinity])
/**
 * The places a chain's record covers, and no further. A long commit writes its
 * rows in batches before the record names them (commitInBatches): until then
 * they sit past the record's length, and nothing that reads the chain sees them.
 */
export const placesBelow = (pubkey: string, length: number): IDBKeyRange => IDBKeyRange.bound([pubkey, 0], [pubkey, Math.max(0, length - 1)])
/**
 * The places from `from` that a commit of `length` actions will cover, or null when it covers none past `from`.
 * A commit takes its places out of what held them before only here: places past its length are past the record's
 * length once it lands, where nothing that reads the chain looks (placesBelow), and a later commit that grows into
 * them takes them then, one place each. Never the whole old chain in one strict transaction: a respawn from
 * another device over a 12,314-action chain (2026-12-19) rewrote 12,314 rows a round trip at a time, past the
 * worker's patience on a phone, so the commit was given up and run again on the main thread, the store stopped
 * answering, and a reload cut it short: the old chain came back, and with it the respawn, at every load.
 */
const placesCovered = (pubkey: string, from: number, length: number): IDBKeyRange | null => (length > from ? IDBKeyRange.bound([pubkey, from], [pubkey, length - 1]) : null)

/** The most places past a commit's length that it takes out of the chain it cuts short, all of them (placesCleared). */
const CUT_CLEARED_MAX = 500

/**
 * The places a commit takes out of what held them, from `from`: every place it covers (placesCovered), and of the
 * places a shorter chain drops (from its length to the record's), the first always and all of them when they are
 * few. The first dropped place is where a chain is cut at an action that failed its check (a forged signature, a
 * damaged row): that row never keeps a place, however long the chain. A cut of up to CUT_CLEARED_MAX places is taken
 * out exactly. More than that is a respawn over a long chain, whose old places past the new length stay behind the
 * record's length, unread (placesCovered), so the commit stays as small as the new chain.
 */
const placesCleared = (pubkey: string, from: number, length: number, recordLength: number): IDBKeyRange | null => {
  const dropped = recordLength - length
  const end = dropped <= 0 ? length : dropped <= CUT_CLEARED_MAX ? recordLength : length + 1
  return end > from ? IDBKeyRange.bound([pubkey, from], [pubkey, end - 1]) : null
}

/**
 * A row taking its place in a chain: the row that is here when there is one.
 * A flag always describes the bytes beside it. When the row's bytes differ from
 * the event handed in (damaged on disk, or nobody had checked them) the event
 * replaces them, unless the row says more about its bytes than the hand does.
 */
function placed(had: EventRow | undefined, r: ChainRowIn, pubkey: string, n: number | undefined, now: number): EventRow {
  const fresh = rowOf(r.event, { nip01: r.nip01, pin: true }, now)
  let row: EventRow
  if (!had) row = fresh
  else if (JSON.stringify(eventOf(had)) === JSON.stringify(eventOf(r.event as EventRow))) row = { ...had, nip01: nip01Rank(r.nip01) > nip01Rank(had.nip01) ? r.nip01 : had.nip01 }
  else if (nip01Rank(r.nip01) >= nip01Rank(had.nip01)) row = { ...fresh, ...carried(had, false), nip01: r.nip01 }
  else row = had
  row = { ...row, pin: 1 }
  if (r.acked) row.acked = 1
  if (r.seen && !row.seen?.includes(r.seen)) row.seen = [...(row.seen ?? []), r.seen]
  if (n === undefined) { delete row.chainOf; delete row.chainN } else { row.chainOf = pubkey; row.chainN = n }
  return row
}

/** Keep the totals in step with a row that changed: its pin or its bytes. */
function budgetFor(row: EventRow | undefined, next: EventRow, totals: BudgetTotals): void {
  if (row && row.pin === next.pin && row.bytes === next.bytes) return
  if (row) countRow(totals, row, -1)
  countRow(totals, next, 1)
}

async function readBudget(meta: IDBObjectStore): Promise<BudgetTotals> {
  const stored = await request(meta.get(BUDGET_KEY)) as { value?: BudgetTotals } | undefined
  return { ...EMPTY_BUDGET, ...stored?.value }
}

/** How many rows one round trip of a transaction reads: a whole row is up to 8 KB, so about 4 MB in memory at a time. */
const READ_AT_ONCE = 500

/** These rows, READ_AT_ONCE a round trip rather than one each, handed to `use` in order. */
async function eachRow(events: IDBObjectStore, ids: string[], use: (row: EventRow | undefined, i: number) => void): Promise<void> {
  for (let i = 0; i < ids.length; i += READ_AT_ONCE) {
    const rows = await Promise.all(ids.slice(i, i + READ_AT_ONCE).map((id) => request(events.get(id)) as Promise<EventRow | undefined>))
    rows.forEach((row, k) => use(row, i + k))
  }
}

/** Take these rows out of any chain. They stay, signed facts nothing reads as part of one. */
function stripPlaces(events: IDBObjectStore, ids: string[]): Promise<void> {
  return eachRow(events, ids, (row) => {
    if (!row) return
    const { chainOf: _o, chainN: _n, ...out } = row
    void _o; void _n
    events.put(out)
  })
}

/**
 * Commit a change of one identity's chain, whole or not at all. Strict: the
 * action may be sent to a relay as soon as this answers, so it must be on disk,
 * not only in the browser's cache, by then.
 */
export async function commitChain(db: IDBDatabase, c: ChainCommit, now = Date.now()): Promise<ChainCommitResult> {
  if (c.rows.length > commitSizes.from) {
    const batched = await commitInBatches(db, c, now)
    if (batched !== null) return batched
  }
  const tx = db.transaction([EVENTS, CHAINS, META], 'readwrite', { durability: 'strict' })
  return inTransaction<ChainCommitResult>(tx, async () => {
    const events = tx.objectStore(EVENTS)
    const chains = tx.objectStore(CHAINS)
    const meta = tx.objectStore(META)
    const record = await request(chains.get(c.pubkey)) as ChainRecord | undefined
    const at = record?.headId ?? null
    const wantsChange = c.rows.length > 0 || c.length !== (record?.length ?? 0)
    // A commit that already landed, asked again: the worker was given up on
    // after it finished, or a retry. Only the acknowledgements are left to do.
    const already = record !== undefined && at === c.headId && record.length === c.length
    if (wantsChange && at !== c.expectHead && !already) return { status: 'lost', record: record ?? null }
    const totals = await readBudget(meta)
    let changed = false
    if (wantsChange && !already) {
      const stay = new Set(c.rows.map((r) => r.event.id))
      // From the first place that changes, to this commit's length, and what a cut drops (placesCleared). With no
      // record yet that is nothing, unless a move into rows was cut short before it switched; past the record's
      // length, rows of a batched commit that did not finish (commitInBatches), or of a longer chain this one replaced.
      const covered = placesCleared(c.pubkey, record ? c.keep : 0, c.length, record?.length ?? 0)
      const old = covered ? await request(events.index('byChain').getAllKeys(covered)) as string[] : []
      await stripPlaces(events, old.filter((id) => !stay.has(id)))
      for (let i = 0; i < c.rows.length; i++) {
        const had = await request(events.get(c.rows[i].event.id)) as EventRow | undefined
        const row = placed(had, c.rows[i], c.pubkey, c.keep + i, now)
        budgetFor(had, row, totals)
        events.put(row)
      }
      changed = true
    }
    for (const id of c.acks) {
      const row = await request(events.get(id)) as EventRow | undefined
      if (row && row.acked !== 1) events.put({ ...row, acked: 1 })
    }
    if (changed) meta.put({ key: BUDGET_KEY, value: totals })
    const generation = (record?.generation ?? 0) + (changed ? 1 : 0)
    // A commit with no change from a tab behind the head (its acknowledgement
    // arrived after another tab moved) leaves the record to the chain's own tab.
    if (changed || at === c.headId) {
      const next: ChainRecord = { ...record, pubkey: c.pubkey, own: true, spawnId: c.spawnId, headId: c.headId, length: c.length, generation, savedAt: c.savedAt, held: c.held, stats: c.stats }
      chains.put(next)
    }
    return { status: 'ok', changed, repeated: wantsChange && already, generation }
  })
}

/** The record alone: what a move compares before it signs, about a millisecond. */
export async function chainHead(db: IDBDatabase, pubkey: string): Promise<ChainRecord | null> {
  const os = db.transaction(CHAINS, 'readonly').objectStore(CHAINS)
  return (await request(os.get(pubkey)) as ChainRecord | undefined) ?? null
}

/** From this many rows, a commit that only adds to the chain is written in batches (commitInBatches). */
export const BATCH_FROM_ROWS = 500
/** How many rows one batch writes: a compact row is about a kilobyte, so a batch is about a megabyte. */
export const COMMIT_BATCH = 1_000
/** The two as a commit reads them: an object, so a test can make a long chain of a short one. */
export const commitSizes = { from: BATCH_FROM_ROWS, batch: COMMIT_BATCH }

/**
 * A long commit, in batches (2026-11-30: a fresh device taking in a 20,000-move
 * chain from the relays was one transaction of about 165 MB, 23 s on a desktop
 * and a minute in a private window; the worker was given up mid-write, and a
 * reload then found nothing under the marker). Null when the chain is not at
 * the head this commit extends, and the single transaction answers as before.
 *
 * It may add to the chain, or replace it from any place: another device's
 * respawn that lost, and the long chain before it taken back (12,000 rows and
 * more, whole, over the respawn's few). Either way a commit's places are of two
 * kinds:
 *
 * | Places | When |
 * |---|---|
 * | past the record's length | in batches of COMMIT_BATCH, each its own transaction: nothing that reads the chain looks there (placesBelow) |
 * | below it, which the chain on show holds until the switch | in the last transaction alone, with the record: never more of them than the chain replaced had |
 *
 * Each batch first checks that the record still names the head this commit
 * extends, so a tab that moved meanwhile makes this commit `lost`, as it would
 * the single transaction. It takes whatever else sits at its places out of them
 * (an earlier attempt, a longer chain before), so the last transaction has none
 * of that to do. A row already there as it should be is not written again, so a
 * commit cut short by a reload, asked again, picks up where it stopped. Then
 * one strict transaction checks the head once more, puts the rows of the places
 * below, checks that every place holds its row, and writes the record: from
 * that moment, and not before, the chain reads the new rows. Either every row
 * is the chain, or none is, and until then the chain on show is whole.
 */
async function commitInBatches(db: IDBDatabase, c: ChainCommit, now: number): Promise<ChainCommitResult | null> {
  const first = await chainHead(db, c.pubkey)
  const shown = first?.length ?? 0
  if ((first?.headId ?? null) !== c.expectHead || c.keep > shown || c.keep + c.rows.length !== c.length) return null
  const moved = (record: ChainRecord | undefined): boolean => (record?.headId ?? null) !== c.expectHead || (record?.length ?? 0) !== shown
  /** This very commit, landed already by another run of it (a worker given up on as it finished): the single transaction says so. */
  const landed = (record: ChainRecord | null): boolean => record?.headId === c.headId && record.length === c.length
  const ids = c.rows.map((r) => r.event.id)
  const stay = new Set(ids)
  /** Rows only the last transaction may write: their place is one the chain on show holds now, or they are a row of it. */
  const last: number[] = []
  const past = Math.min(shown - c.keep, c.rows.length)
  for (let k = 0; k < past; k++) last.push(k)
  for (let i = past; i < c.rows.length; i += commitSizes.batch) {
    const tx = db.transaction([EVENTS, CHAINS, META], 'readwrite')
    const lost = await inTransaction<ChainRecord | null | false>(tx, async () => {
      const record = await request(tx.objectStore(CHAINS).get(c.pubkey)) as ChainRecord | undefined
      if (moved(record)) return record ?? null
      const events = tx.objectStore(EVENTS)
      const meta = tx.objectStore(META)
      const totals = await readBudget(meta)
      let wrote = false
      const end = Math.min(i + commitSizes.batch, c.rows.length)
      const there = await request(events.index('byChain').getAllKeys(IDBKeyRange.bound([c.pubkey, c.keep + i], [c.pubkey, c.keep + end - 1]))) as string[]
      await stripPlaces(events, there.filter((id) => !stay.has(id)))
      // Every row's read asked at once: one round trip a batch, not one a row.
      const hads = await Promise.all(c.rows.slice(i, end).map((r) => request(events.get(r.event.id)) as Promise<EventRow | undefined>))
      for (let k = i; k < end; k++) {
        const had = hads[k - i]
        // A row of the chain on show, at another place in this one: moved now, that chain would be missing it.
        if (had?.chainOf === c.pubkey && had.chainN !== undefined && had.chainN < shown) { last.push(k); continue }
        const row = placed(had, c.rows[k], c.pubkey, c.keep + k, now)
        if (had && JSON.stringify(row) === JSON.stringify(had)) continue
        budgetFor(had, row, totals)
        events.put(row)
        wrote = true
      }
      if (wrote) meta.put({ key: BUDGET_KEY, value: totals })
      return false
    })
    if (lost !== false) return landed(lost) ? null : { status: 'lost', record: lost }
  }
  const tx = db.transaction([EVENTS, CHAINS, META], 'readwrite', { durability: 'strict' })
  return inTransaction<ChainCommitResult | null>(tx, async () => {
    const events = tx.objectStore(EVENTS)
    const chains = tx.objectStore(CHAINS)
    const meta = tx.objectStore(META)
    const record = await request(chains.get(c.pubkey)) as ChainRecord | undefined
    if (moved(record)) return landed(record ?? null) ? null : { status: 'lost', record: record ?? null }
    // The chain on show out of the places this one takes, and what a cut drops (placesCleared), as in the single transaction.
    const covered = placesCleared(c.pubkey, record ? c.keep : 0, c.length, shown)
    const old = covered ? await request(events.index('byChain').getAllKeys(covered)) as string[] : []
    await stripPlaces(events, old.filter((id) => !stay.has(id)))
    if (last.length > 0) {
      const totals = await readBudget(meta)
      await eachRow(events, last.map((k) => ids[k]), (had, i) => {
        const row = placed(had, c.rows[last[i]], c.pubkey, c.keep + last[i], now)
        budgetFor(had, row, totals)
        events.put(row)
      })
      meta.put({ key: BUDGET_KEY, value: totals })
    }
    // Each place its own row, and no other: a row another tab took out of its place meanwhile (a second long commit,
    // unpinRetired) stops the switch here, and the commit is asked again.
    const placedNow = await request(events.index('byChain').getAllKeys(placesCovered(c.pubkey, c.keep, c.length)!)) as string[]
    if (placedNow.length !== ids.length) throw new Error(`a batched commit holds ${placedNow.length} places for ${ids.length} rows`)
    for (let k = 0; k < ids.length; k++) if (placedNow[k] !== ids[k]) throw new Error(`a batched commit's row is not at its place: ${k}`)
    for (const id of c.acks) {
      const row = await request(events.get(id)) as EventRow | undefined
      if (row && row.acked !== 1) events.put({ ...row, acked: 1 })
    }
    const generation = (record?.generation ?? 0) + 1
    chains.put({ ...record, pubkey: c.pubkey, own: true, spawnId: c.spawnId, headId: c.headId, length: c.length, generation, savedAt: c.savedAt, held: c.held, stats: c.stats } satisfies ChainRecord)
    return { status: 'ok', changed: true, repeated: false, generation }
  })
}

/** The META entry naming the spawn whose earlier chains' rows were unpinned: that is done once for each chain. */
const retiredKey = (pubkey: string): string => `retired:${pubkey}`

/** The rows an identity's earlier chains may have left pinned (retiredRows). */
export interface RetiredRows {
  /** The current chain's spawn, which unpinRetired checks still stands. */
  spawnId: string
  /** Its length at the look: a row at a place below it stays as it is, whatever its links say. */
  length: number
  ids: string[]
}

/**
 * `pubkey`'s movement rows from before its current chain began: the ones
 * unpinRetired looks at. Null when there is no chain here, or they were looked
 * at already since it began. Read only, and only keys.
 *
 * The record is read on its own, never in one transaction with the rows: that
 * one waits its turn at the rows with the records in hand, and a move's look
 * (chainHead) then waits behind whoever writes a record next. A chain that
 * changes between the two is caught by unpinRetired.
 */
export async function retiredRows(db: IDBDatabase, pubkey: string): Promise<RetiredRows | null> {
  const record = await chainHead(db, pubkey)
  if (!record) return null
  const tx = db.transaction([EVENTS, META], 'readonly')
  const done = await request(tx.objectStore(META).get(retiredKey(pubkey))) as { value?: unknown } | undefined
  if (done?.value === record.spawnId) return null
  const spawn = await request(tx.objectStore(EVENTS).get(record.spawnId)) as EventRow | undefined
  if (!spawn) return null
  const before = IDBKeyRange.bound([pubkey, MOVEMENT_KIND, -Infinity], [pubkey, MOVEMENT_KIND, spawn.created_at], false, true)
  return { spawnId: record.spawnId, length: record.length, ids: await request(tx.objectStore(EVENTS).index('byAuthorKind').getAllKeys(before)) as string[] }
}

/** Whether a row must stay pinned though no chain holds it (unpinRetired). */
function keepsPin(row: EventRow, pubkey: string, now: Pick<RetiredRows, 'spawnId' | 'length'>, aside: ReadonlySet<string>): boolean {
  if (row.pubkey !== pubkey || row.kind !== MOVEMENT_KIND) return true
  // A row of the current chain, or of a stretch of it still being fetched (lib/ownBacklog.ts), whatever its date.
  if (row.id === now.spawnId || actionLink(row)?.genesisId === now.spawnId) return true
  if (row.chainOf !== undefined && (row.chainOf !== pubkey || (row.chainN ?? 0) < now.length)) return true
  // On no relay as far as this device knows: the only copy there is.
  if (row.acked !== 1 && row.seen.length === 0) return true
  // A branch set aside is read back by its ids (partedBranches).
  if (aside.has(row.id)) return true
  // A ride: what the CODEX finds an earlier chain's landmarks by (store/codexPast.ts), beside the relay's own copy.
  return row.tags.some((t) => t[0] === 'A' && t[1] === 'hyperjump')
}

/**
 * Unpin these rows of `pubkey`'s earlier chains (retiredRows), so their space
 * may be reclaimed: pinned, a row is never evicted, and a respawn over a chain
 * of 12,000 moves left all of them so for good. One transaction, with every
 * reason to keep a row (keepsPin) looked at in it. Nothing is deleted here.
 * Anything that ever evicts unpinned rows must first check that the main relay still holds them.
 *
 * A row's pin and its place go together. A long commit taking the old chain
 * back puts its rows at places past the record's length before it switches
 * (commitInBatches), and in another tab that may be now: a row unpinned then is
 * out of its place too, so that commit finds the place empty and is asked again,
 * rather than making a row that may be evicted part of the chain.
 *
 * Null when the chain changed since retiredRows (`now`). `last`: these were the
 * rest, and the current chain needs no other look.
 *
 * The chain records are not in the transaction, as in no background pass: a
 * write that waits its turn with them holds up a move's look (chainHead) behind
 * it. The row at the chain's first place says which chain is on show: a commit
 * writes the two together.
 */
export async function unpinRetired(db: IDBDatabase, pubkey: string, now: Pick<RetiredRows, 'spawnId' | 'length'>, ids: string[], last: boolean): Promise<number | null> {
  const tx = db.transaction([EVENTS, PARTED, META], 'readwrite')
  return inTransaction(tx, async () => {
    const events = tx.objectStore(EVENTS)
    if (await request(events.index('byChain').getKey([pubkey, 0])) !== now.spawnId) return null
    const meta = tx.objectStore(META)
    const branches = await request(tx.objectStore(PARTED).getAll(IDBKeyRange.bound([pubkey, -Infinity, ''], [pubkey, Infinity, '\uffff']))) as PartedBranch[]
    const aside = new Set(branches.flatMap((b) => b.ids))
    const totals = await readBudget(meta)
    const rows = await Promise.all(ids.map((id) => request(events.get(id)) as Promise<EventRow | undefined>))
    let n = 0
    for (const row of rows) {
      if (!row || row.pin !== 1 || keepsPin(row, pubkey, now, aside)) continue
      const { chainOf: _o, chainN: _n, ...rest } = row
      void _o; void _n
      const next: EventRow = { ...rest, pin: 0 }
      budgetFor(row, next, totals)
      events.put(next)
      n++
    }
    if (n > 0) meta.put({ key: BUDGET_KEY, value: totals })
    if (last) meta.put({ key: retiredKey(pubkey), value: now.spawnId })
    return n
  })
}

/** A chain as read back. */
export interface ChainRead {
  events: NostrEvent[]
  /** Ids a relay has taken. */
  published: string[]
  /** Ids whose NIP-01 check is on the row. */
  checked: string[]
  /**
   * Ids whose structural verdict under the running rules is valid on the row
   * (chainVerdicts.ts verdictOf): read as such without parsing their form
   * again (lib/events.ts rulesHeld). Absent from an older worker's answer.
   */
  ruled?: string[]
  /** Ids whose row says the relay named in the read holds it (`seen`): the canonical relay's evidence (lib/canonicalHeld.ts). */
  canonical?: string[]
  stats: Record<string, unknown>
  held: boolean
  savedAt: number
  generation: number
  headId: string
}

/** One identity's chain in order, or null when none is kept. Throws when the rows and the record disagree, which a commit cannot leave. */
export async function readChain(db: IDBDatabase, pubkey: string, canonical?: string): Promise<ChainRead | null> {
  const tx = db.transaction([CHAINS, EVENTS], 'readonly')
  const record = await request(tx.objectStore(CHAINS).get(pubkey)) as ChainRecord | undefined
  if (!record) return null
  const rows = await request(tx.objectStore(EVENTS).index('byChain').getAll(placesBelow(pubkey, record.length))) as EventRow[]
  if (rows.length !== record.length || rows[rows.length - 1]?.id !== record.headId) {
    throw new Error(`the rows of a chain do not match its record: ${rows.length} rows for ${record.length}`)
  }
  const published: string[] = []
  const checked: string[] = []
  const ruled: string[] = []
  const held: string[] = []
  for (const r of rows) {
    if (canonical && r.seen?.includes(canonical)) held.push(r.id)
    if (r.acked === 1) published.push(r.id)
    if (r.nip01 === 1) checked.push(r.id)
    if (verdictOf(r, CHAIN_RULES_EPOCH) === 1) ruled.push(r.id)
  }
  return { events: rows.map(eventOf), published, checked, ruled, canonical: held, stats: record.stats, held: record.held, savedAt: record.savedAt, generation: record.generation, headId: record.headId }
}

/** A row's flags in a ChainPage, one byte each: what readChain lists by id. */
export const PAGE_ACKED = 1
export const PAGE_CHECKED = 2
export const PAGE_RULED = 4
export const PAGE_CANONICAL = 8

/**
 * One stretch of a chain, places `from` up to `from + count - 1`, read in one
 * transaction beside its record, so the page can be told apart from a chain
 * that changed between pages (the record's generation, length and head).
 * What crosses to the page is the events and one flag byte per row
 * (PAGE_ACKED and the rest), not four lists of ids: on the owner's 20,000
 * moves those lists were a fifth of the copy.
 */
export interface ChainPage {
  from: number
  events: NostrEvent[]
  flags: Uint8Array
  length: number
  headId: string
  generation: number
  stats: Record<string, unknown>
  held: boolean
  savedAt: number
}

/**
 * A page of one identity's chain (ChainPage), or null when none is kept. A
 * page past the chain's end is empty. Throws when the rows and the record
 * disagree, which a commit cannot leave, as readChain does.
 */
export async function readChainPage(db: IDBDatabase, pubkey: string, from: number, count: number, canonical?: string): Promise<ChainPage | null> {
  const tx = db.transaction([CHAINS, EVENTS], 'readonly')
  const record = await request(tx.objectStore(CHAINS).get(pubkey)) as ChainRecord | undefined
  if (!record) return null
  const to = Math.min(from + count, record.length)
  const rows = to > from ? await request(tx.objectStore(EVENTS).index('byChain').getAll(IDBKeyRange.bound([pubkey, from], [pubkey, to - 1]))) as EventRow[] : []
  if (record.length < 1 || rows.length !== Math.max(0, to - from) || (to === record.length && to > from && rows[rows.length - 1]?.id !== record.headId)) {
    throw new Error(`the rows of a chain do not match its record: ${rows.length} rows from ${from} for ${record.length}`)
  }
  const flags = new Uint8Array(rows.length)
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    let f = 0
    if (r.acked === 1) f |= PAGE_ACKED
    if (r.nip01 === 1) f |= PAGE_CHECKED
    if (verdictOf(r, CHAIN_RULES_EPOCH) === 1) f |= PAGE_RULED
    if (canonical && r.seen?.includes(canonical)) f |= PAGE_CANONICAL
    flags[i] = f
  }
  return { from, events: rows.map(eventOf), flags, length: record.length, headId: record.headId, generation: record.generation, stats: record.stats, held: record.held, savedAt: record.savedAt }
}

/** How many rows one read of chainBuilderTags takes at a time: a compact row is about a kilobyte, so a couple of megabytes. */
const TAG_SCAN_BATCH = 2_000

/** The META entry naming the spawn found to begin an identity's history on the canonical relay (chainBuilderTags `spawnKnownFirst`). */
export const firstSpawnKey = (pubkey: string): string => `firstSpawn:${pubkey}`

/**
 * The actions of a chain that name or retire a builder key (DECK-0009 §4.4),
 * up to its newest action the canonical relay is known to hold: what
 * lib/terrain/builderStatus.ts reads of its own author's moves (OwnChain).
 * Only those actions leave the worker: the owner's 20,000 moves hold about 25
 * (2026-12-06).
 */
export interface ChainBuilderTags {
  /** Each action with a `builder` or `builder-retire` tag, up to the confirmed one, in chain order, as kept (a compact one keeps every tag but its openings); `checked`: its signature was checked (NIP-01 flag 1) or it is compact, which only this store vouches for. */
  tagged: Array<{ event: NostrEvent; checked: boolean }>
  /** How many actions from the spawn up to the confirmed one. */
  confirmedLength: number
  /** The newest action confirmed on the canonical relay (acked, and its `seen` names it), with no unconfirmed tagged action before it. */
  confirmedId: string
  confirmedAt: number
  spawnId: string
  spawnAt: number
  /** The spawn was found before to begin the identity's history on the relay (noteFirstSpawn). */
  spawnKnownFirst: boolean
}

/**
 * The chain's actions that name or retire a key, scanned here in batches, up to
 * its newest action confirmed on the canonical relay (`canonical`): a relay
 * acknowledged it and its `seen` names the canonical relay. A tagged action
 * not confirmed so (made while LOCAL, held, in conflict, or not sent yet) ends
 * what is taken before it: a naming or retirement only this device holds must
 * count for nobody here either, and the relay is asked for everything after.
 *
 * Null when the chain is not whole back to its spawn as rows (no record, rows
 * that do not match it, a first row that is no spawn, a link that does not
 * join, an action not the identity's own movement, a tagged one whose bytes no
 * longer hash to its id) or when nothing of it is confirmed. Read only.
 */
export async function chainBuilderTags(db: IDBDatabase, pubkey: string, canonical: string): Promise<ChainBuilderTags | null> {
  const first = db.transaction([CHAINS, META], 'readonly')
  const record0 = await request(first.objectStore(CHAINS).get(pubkey)) as ChainRecord | undefined
  if (!record0 || record0.length < 1) return null
  /** The chain's length and head as the latest batch's record says. */
  let length = record0.length
  let headId = record0.headId
  const firstNote = await request(first.objectStore(META).get(firstSpawnKey(pubkey))) as { value?: unknown } | undefined
  const tagged: Array<{ event: NostrEvent; checked: boolean; n: number }> = []
  let spawn: NostrEvent | null = null
  let prev: NostrEvent | null = null
  let seen = 0
  /** The newest confirmed action so far, while no unconfirmed tagged one came before it. */
  let confirmed: { n: number; e: NostrEvent } | null = null
  let blocked = false
  // Each batch its own short read-only transaction, with the record read again beside its rows: a WALK step's commit
  // (a read-write transaction) waits for none but the batch in hand, never the whole scan. A move committed meanwhile
  // only adds places, read in their turn; a take-back or a fold rewrites the chain from some place to its end, so the
  // first row read after it no longer names the last one read before it as its `previous`, and the scan is null.
  for (let from = 0; from < length; from += TAG_SCAN_BATCH) {
    const tx = db.transaction([CHAINS, EVENTS], 'readonly')
    const record = await request(tx.objectStore(CHAINS).get(pubkey)) as ChainRecord | undefined
    if (!record || record.length <= from || (spawn && record.spawnId !== spawn.id)) return null
    const to = Math.min(from + TAG_SCAN_BATCH, record.length) - 1
    const rows = await request(tx.objectStore(EVENTS).index('byChain').getAll(IDBKeyRange.bound([pubkey, from], [pubkey, to]))) as EventRow[]
    if (rows.length !== to - from + 1) return null
    length = record.length
    headId = record.headId
    for (const row of rows) {
      const e = eventOf(row)
      if (e.pubkey !== pubkey || e.kind !== 3333 || !Array.isArray(e.tags)) return null
      if (!spawn) {
        if (row.id !== record.spawnId || actionLink(e) !== null || !e.tags.some((t) => t[0] === 'A' && t[1] === 'spawn')) return null
        spawn = e
      } else {
        const link = actionLink(e)
        if (!link || link.previousId !== prev!.id || link.genesisId !== spawn.id) return null
      }
      prev = e
      const n = seen++
      const onRelay = row.acked === 1 && row.seen?.includes(canonical) === true
      const named = e.tags.some((t) => t[0] === 'builder' || t[0] === 'builder-retire')
      if (named && !onRelay) blocked = true
      if (onRelay && !blocked) confirmed = { n, e }
      if (!named || blocked) continue
      // A compact action vouches for its own bytes (isSlim); a whole one must still hash to its id.
      const slim = isSlim(e)
      if (!slim) {
        let sound = false
        try { sound = getEventHash(e) === e.id } catch { sound = false }
        if (!sound) return null
      }
      tagged.push({ event: e, checked: slim || row.nip01 === 1, n })
    }
  }
  if (!spawn || !prev || seen !== length || prev.id !== headId || !confirmed) return null
  const upTo = confirmed.n
  return {
    tagged: tagged.filter((t) => t.n <= upTo).map(({ event, checked }) => ({ event, checked })),
    confirmedLength: upTo + 1,
    confirmedId: confirmed.e.id,
    confirmedAt: confirmed.e.created_at,
    spawnId: spawn.id,
    spawnAt: spawn.created_at,
    spawnKnownFirst: firstNote?.value === spawn.id,
  }
}

/** Note that `spawnId` was found to begin `pubkey`'s history on the canonical relay: chainBuilderTags says so from then on. */
export async function noteFirstSpawn(db: IDBDatabase, pubkey: string, spawnId: string): Promise<void> {
  const tx = db.transaction(META, 'readwrite')
  await inTransaction(tx, async () => { tx.objectStore(META).put({ key: firstSpawnKey(pubkey), value: spawnId }) })
}

/** A branch of this device set aside: never written over, read by nothing that reads the chain. */
export interface PartedBranch { pubkey: string; at: number; headId: string; ids: string[]; published: string[]; stats: Record<string, unknown>; held: boolean; savedAt: number }

/** What a chain's old stores held. */
export interface ChainSource { events: NostrEvent[]; published: string[]; stats: Record<string, unknown>; held: boolean; savedAt: number }

const COPY_BATCH = 200

/**
 * Copy rows in one transaction, each with its place in the chain (or none, for
 * a branch: such a row keeps whatever place it has). False when another tab
 * has switched this chain meanwhile. Nothing reads these places until the
 * record exists. A row already here as it should be is not written again, so a
 * copy cut short by a reload picks up where it stopped.
 */
async function copyBatch(db: IDBDatabase, pubkey: string, rows: Array<ChainRowIn & { n?: number }>, now: number): Promise<boolean> {
  const tx = db.transaction([EVENTS, CHAINS, META], 'readwrite')
  return inTransaction(tx, async () => {
    const events = tx.objectStore(EVENTS)
    const meta = tx.objectStore(META)
    if (await request(tx.objectStore(CHAINS).get(pubkey))) return false
    const totals = await readBudget(meta)
    for (const r of rows) {
      const had = await request(events.get(r.event.id)) as EventRow | undefined
      const row = placed(had, r, pubkey, r.n ?? had?.chainN, now)
      if (had && JSON.stringify(row) === JSON.stringify(had)) continue
      budgetFor(had, row, totals)
      events.put(row)
    }
    meta.put({ key: BUDGET_KEY, value: totals })
    return true
  })
}

const asRows = (s: ChainSource): ChainRowIn[] => {
  const ok = new Set(s.published)
  // A compact action (lib/slimEvent.ts) cannot be checked from its bytes: it
  // comes only from this device's own stores, which trusted it (store
  // authenticStored), and keeps that trust here (review of #1033, F-b). What it
  // lacks (its relay marks) makes it a row that needs a whole copy, never a cut.
  return s.events.map((event) => ({ event, nip01: isSlim(event) ? 1 : 0, acked: ok.has(event.id) }))
}

/** A row reads back exactly as the old store held it. */
const sameEvent = (row: EventRow, source: NostrEvent): boolean => JSON.stringify(eventOf(row)) === JSON.stringify(eventOf(source as EventRow))

export type MigrationResult =
  /** Copied, read back, compared, and the chain now reads from its rows. */
  | { status: 'switched'; rows: number; headId: string }
  /** Another tab switched this identity first. Nothing here was switched. */
  | { status: 'exists' }
  /** A row read back differently, or was missing. Nothing was switched, and the old copies stand. */
  | { status: 'unverified'; id: string }

class Unverified extends Error { constructor(readonly id: string) { super('a copied row does not read back as its source') } }

export interface ChainMigration {
  pubkey: string
  source: ChainSource
  /** Other copies that hold actions the source does not: kept as branches set aside. */
  parted: ChainSource[]
  /** What was migrated from, for the record in `meta`. */
  from: string[]
}

/**
 * Move an identity's chain into rows: copy, read back, compare, switch. The
 * copy lands in small transactions, and nothing reads a chain's rows until its
 * record exists, so a crash or a full disk leaves nothing the chain reads. Then
 * every row is read back and compared with its source, in read-only batches
 * that hold nothing up. The switch is one small transaction: the places checked
 * by their keys, then the record that makes the chain readable from here, then
 * the mark. A row that reads back differently switches nothing. The old stores
 * are not touched, here or later (the removal is a separate PR the owner merges).
 */
export async function migrateChain(db: IDBDatabase, m: ChainMigration, now = Date.now()): Promise<MigrationResult> {
  const { pubkey, source } = m
  const sourceRows: Array<ChainRowIn & { n?: number }> = asRows(source).map((r, n) => ({ ...r, n }))
  const inChain = new Set(source.events.map((e) => e.id))
  const copies = [...sourceRows, ...m.parted.flatMap(asRows).filter((r) => !inChain.has(r.event.id))]
  for (let i = 0; i < copies.length; i += COPY_BATCH) {
    if (!await copyBatch(db, pubkey, copies.slice(i, i + COPY_BATCH), now)) return { status: 'exists' }
  }
  for (let i = 0; i < source.events.length; i += COPY_BATCH) {
    const batch = source.events.slice(i, i + COPY_BATCH)
    const os = db.transaction(EVENTS, 'readonly').objectStore(EVENTS)
    const rows = await Promise.all(batch.map((e) => request(os.get(e.id)) as Promise<EventRow | undefined>))
    for (let k = 0; k < batch.length; k++) {
      const row = rows[k]
      if (!row || !sameEvent(row, batch[k])) return { status: 'unverified', id: batch[k].id }
    }
  }
  const tx = db.transaction([EVENTS, CHAINS, PARTED, META], 'readwrite', { durability: 'strict' })
  try {
    return await inTransaction<MigrationResult>(tx, async () => {
      const chains = tx.objectStore(CHAINS)
      const events = tx.objectStore(EVENTS)
      if (await request(chains.get(pubkey))) return { status: 'exists' }
      // A copy cut short once, of a chain since changed, can have left places behind.
      const held = await request(events.index('byChain').getAllKeys(placesFrom(pubkey, 0))) as string[]
      await stripPlaces(events, held.filter((id) => !inChain.has(id)))
      const places = held.filter((id) => inChain.has(id))
      for (let n = 0; n < source.events.length; n++) {
        if (places[n] !== source.events[n].id) throw new Unverified(source.events[n].id)
      }
      for (let i = 0; i < m.parted.length; i++) {
        const p = m.parted[i]
        const at = (p.savedAt || now) + i
        tx.objectStore(PARTED).put({ pubkey, at, headId: p.events[p.events.length - 1]?.id ?? '', ids: p.events.map((e) => e.id), published: p.published, stats: p.stats, held: p.held, savedAt: p.savedAt } satisfies PartedBranch)
      }
      const headId = source.events[source.events.length - 1].id
      const record: ChainRecord = { pubkey, own: true, spawnId: source.events[0].id, headId, length: source.events.length, generation: 1, savedAt: source.savedAt, held: source.held, stats: source.stats }
      chains.put(record)
      tx.objectStore(META).put({ key: `migrated:chain:${pubkey}`, value: { at: now, rows: source.events.length, headId, from: m.from, parted: m.parted.length } })
      return { status: 'switched', rows: source.events.length, headId }
    })
  } catch (err) {
    if (err instanceof Unverified) return { status: 'unverified', id: err.id }
    throw err
  }
}

/** Keep a branch beside the chain, rows and all, under a key no save touches. */
export async function setAsideBranch(db: IDBDatabase, pubkey: string, branch: ChainSource, now = Date.now()): Promise<number> {
  const tx = db.transaction([EVENTS, PARTED, META], 'readwrite')
  return inTransaction(tx, async () => {
    const events = tx.objectStore(EVENTS)
    const meta = tx.objectStore(META)
    const totals = await readBudget(meta)
    for (const r of asRows(branch)) {
      const had = await request(events.get(r.event.id)) as EventRow | undefined
      // A row of the chain keeps its place: this only ever adds, and pins.
      const row = had ? { ...had, pin: 1 as const } : placed(undefined, r, pubkey, undefined, now)
      if (!had || had.pin !== 1) { budgetFor(had, row, totals); events.put(row) }
    }
    meta.put({ key: BUDGET_KEY, value: totals })
    tx.objectStore(PARTED).put({ pubkey, at: now, headId: branch.events[branch.events.length - 1]?.id ?? '', ids: branch.events.map((e) => e.id), published: branch.published, stats: branch.stats, held: branch.held, savedAt: branch.savedAt } satisfies PartedBranch)
    return now
  })
}

/** The branches set aside for `pubkey`, oldest first. */
export async function partedBranches(db: IDBDatabase, pubkey: string): Promise<ChainSource[]> {
  const tx = db.transaction([EVENTS, PARTED], 'readonly')
  const branches = await request(tx.objectStore(PARTED).getAll(IDBKeyRange.bound([pubkey, -Infinity, ''], [pubkey, Infinity, '\uffff']))) as PartedBranch[]
  const events = tx.objectStore(EVENTS)
  const out: ChainSource[] = []
  for (const b of branches) {
    const rows = await Promise.all(b.ids.map((id) => request(events.get(id)) as Promise<EventRow | undefined>))
    out.push({ events: rows.filter((r): r is EventRow => r !== undefined).map(eventOf), published: b.published, stats: b.stats, held: b.held, savedAt: b.savedAt })
  }
  return out
}

/** How many rows' flags go down in one transaction. */
const FLAG_BATCH = 100
/** How many ids are recomputed between two turns given back to the page, when this runs on the main thread. */
const REHASH_CHUNK = 200

/** One turn of the event loop, so a page this runs on can draw. */
const givePageATurn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** What a check of a chain's rows found. */
export interface ChainCheck {
  /** The ids that failed. Their flags are not raised, and the store cuts the chain at the first. */
  bad: string[]
  /** Rows whose signature was checked here, now flagged: once per row, ever. */
  signed: number
  /** Rows whose flag was trusted: only their id was recomputed. */
  rehashed: number
  /**
   * Rows not flagged yet whose signature was not checked here, because this ran
   * on the main thread (the event worker given up): the caller hands them to the
   * signature worker (lib/sigCheck.ts) and raises their flags (flagRows).
   */
  unchecked: NostrEvent[]
  /**
   * Compact rows (lib/slimEvent.ts) sound as slimmed but missing a mark a
   * compact row should carry (its flag, the relay's acknowledgement, the
   * canonical relay's evidence): a bookkeeping miss, never damage. They are
   * not cut: the store asks the canonical relay, or a relay, for them whole
   * (review of #1033, N1).
   */
  needsWhole: string[]
}

/**
 * Raise the NIP-01 flag of these rows, in batches: their signatures were
 * checked, as these exact events. A row is flagged only while it still holds
 * those bytes, compared in the same transaction that flags it: the check ran
 * before, and a row can be dropped and come back meanwhile under the same id
 * with another signature (a take-back, a damaged copy), which nobody checked.
 */
export async function flagRows(db: IDBDatabase, checked: NostrEvent[]): Promise<void> {
  for (let i = 0; i < checked.length; i += FLAG_BATCH) {
    const batch = checked.slice(i, i + FLAG_BATCH)
    const tx = db.transaction(EVENTS, 'readwrite')
    await inTransaction(tx, async () => {
      const events = tx.objectStore(EVENTS)
      for (const e of batch) {
        const row = await request(events.get(e.id)) as EventRow | undefined
        if (row && row.nip01 === 0 && sameEvent(row, e)) events.put({ ...row, nip01: 1 })
      }
    })
  }
}

/** How many rows one transaction of a diet rewrites. */
const SLIM_BATCH = 200

/** What a diet of a chain's rows did. */
export interface SlimRun {
  /** Rows written slim. */
  slimmed: number
  /** Rows left whole: not of this chain, not checked, not on a relay, slim already, or nothing to drop. */
  kept: number
  /** The first row that did not read back slim, which stopped the run; null when none. */
  unread: string | null
}

/** BigInts as text and the `mp` left out, for comparing what the rules read of an action. */
const ruleView = (v: unknown): string => JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? `${x}n` : k === 'mp' ? undefined : x))

/**
 * Whether the chain rules read `slim` exactly as they read `whole`: the same
 * action, links and proof form, every field but the openings the same.
 */
function readsTheSame(whole: NostrEvent, slim: NostrEvent): boolean {
  return ruleView(parseAction(whole)) === ruleView(parseAction(slim))
    && ruleView(actionLink(whole)) === ruleView(actionLink(slim))
    && hopProofForm(whole) === hopProofForm(slim)
}

/**
 * Drop the openings of these rows of `pubkey`'s chain (lib/slimEvent.ts),
 * the compact form a long chain is kept in (2026-11-30: the owner's 20,000
 * moves were 140 MB of rows, read whole on every load).
 *
 * A row is slimmed only when all of these hold, in the transaction that
 * writes it: it is a row of this chain; its signature was checked (NIP-01
 * flag 1); a relay has it (acked), so the whole action is never only here;
 * the canonical relay is known to hold it (its `seen` names it: markSeen,
 * lib/canonicalHeld.ts), so it can always be had whole again and never needs
 * sending from here; and it hashes to its id as it is, so the bytes slimmed are the bytes that
 * were checked. The slim form is made and checked before anything is written:
 * it names itself (isSlim), and the chain rules read it as they read the whole
 * (readsTheSame). Each batch is one transaction, so a row is whole or slim,
 * never between. Then every row written is read back, and one that does not
 * read back slim stops the run and is named. Nothing is deleted: the row keeps
 * its place, its flags and its verdict, which the rules reach the same way on
 * both forms.
 */
export async function slimChainRows(db: IDBDatabase, pubkey: string, ids: string[], canonical: string): Promise<SlimRun> {
  const run: SlimRun = { slimmed: 0, kept: 0, unread: null }
  for (let i = 0; i < ids.length; i += SLIM_BATCH) {
    const batch = ids.slice(i, i + SLIM_BATCH)
    const tx = db.transaction([EVENTS, META], 'readwrite')
    const written = await inTransaction(tx, async () => {
      const events = tx.objectStore(EVENTS)
      const meta = tx.objectStore(META)
      const totals = await readBudget(meta)
      const out: string[] = []
      const rows = await Promise.all(batch.map((id) => request(events.get(id)) as Promise<EventRow | undefined>))
      for (const row of rows) {
        const id = row?.id
        if (!row || !id || row.chainOf !== pubkey || row.nip01 !== 1 || row.acked !== 1 || !row.seen?.includes(canonical)) { run.kept++; continue }
        const whole = eventOf(row)
        let sound = false
        try { sound = getEventHash(whole) === row.id } catch { sound = false }
        const slim = sound ? slimOf(whole) : whole
        // A fresh copy, so the check reads the bytes, not a memo of them.
        if (slim === whole || !isSlim({ ...slim, tags: slim.tags.map((t) => t.slice()) }) || !readsTheSame(whole, slim)) { run.kept++; continue }
        const next: EventRow = { ...row, tags: slim.tags, bytes: utf8Bytes(eventOf(slim as EventRow)) }
        budgetFor(row, next, totals)
        events.put(next)
        out.push(id)
      }
      if (out.length > 0) meta.put({ key: BUDGET_KEY, value: totals })
      return out
    })
    const os = db.transaction(EVENTS, 'readonly').objectStore(EVENTS)
    const back = await Promise.all(written.map((id) => request(os.get(id)) as Promise<EventRow | undefined>))
    for (let k = 0; k < written.length; k++) {
      const row = back[k]
      if (!row || row.id !== written[k] || !isSlim(eventOf(row))) { run.unread = written[k]; return run }
    }
    run.slimmed += written.length
  }
  return run
}

/**
 * Note in these rows of `pubkey`'s that `relay` holds them (their `seen`): the
 * canonical relay's evidence, so the next page knows it too (lib/canonicalHeld.ts).
 * A row not there yet is left alone. Never removes a relay.
 */
export async function markSeen(db: IDBDatabase, pubkey: string, ids: string[], relay: string): Promise<{ marked: number; missing: string[] }> {
  let marked = 0
  const missing: string[] = []
  for (let i = 0; i < ids.length; i += SLIM_BATCH) {
    const batch = ids.slice(i, i + SLIM_BATCH)
    const tx = db.transaction(EVENTS, 'readwrite')
    marked += await inTransaction(tx, async () => {
      const events = tx.objectStore(EVENTS)
      const rows = await Promise.all(batch.map((id) => request(events.get(id)) as Promise<EventRow | undefined>))
      let n = 0
      for (let k = 0; k < rows.length; k++) {
        const row = rows[k]
        // No row yet (a catch-up not adopted yet): the caller keeps it to mark later (review of #1033, N1).
        if (!row) { missing.push(batch[k]); continue }
        if (row.pubkey !== pubkey || row.seen?.includes(relay)) continue
        events.put({ ...row, seen: [...(row.seen ?? []), relay] })
        n++
      }
      return n
    })
  }
  return { marked, missing }
}

/**
 * Put whole copies over compact rows of `pubkey`'s chain (lib/slimEvent.ts):
 * an action whose compact row lacked a mark (ChainCheck needsWhole), or every
 * compact row while compaction is off (review of #1033, N1 and F-c). Only a
 * copy that hashes to its id, over a row of that id that is compact; the
 * row's place, flags and marks are kept. Returns the ids written whole.
 */
export async function rehydrateRows(db: IDBDatabase, pubkey: string, whole: NostrEvent[]): Promise<string[]> {
  const done: string[] = []
  for (let i = 0; i < whole.length; i += SLIM_BATCH) {
    const batch = whole.slice(i, i + SLIM_BATCH).filter((e) => {
      try { return e.pubkey === pubkey && getEventHash(e) === e.id } catch { return false }
    })
    const tx = db.transaction([EVENTS, META], 'readwrite')
    done.push(...await inTransaction(tx, async () => {
      const events = tx.objectStore(EVENTS)
      const meta = tx.objectStore(META)
      const totals = await readBudget(meta)
      const rows = await Promise.all(batch.map((e) => request(events.get(e.id)) as Promise<EventRow | undefined>))
      const out: string[] = []
      for (let k = 0; k < batch.length; k++) {
        const row = rows[k]
        if (!row || !isSlim(eventOf(row))) continue
        const next: EventRow = { ...row, tags: batch[k].tags, bytes: utf8Bytes(eventOf(batch[k] as EventRow)) }
        budgetFor(row, next, totals)
        events.put(next)
        out.push(row.id)
      }
      if (out.length > 0) meta.put({ key: BUDGET_KEY, value: totals })
      return out
    }))
  }
  return done
}

/**
 * The trust boundary of the NIP-01 flag (onosendai/event-db-design.md, 3.4). A
 * row flagged 1 had its signature checked, and that Schnorr check is never run
 * again. Its id is still recomputed on every load, because that costs
 * microseconds and catches a damaged row: the id commits to every field. A row
 * flagged 0 (moved from the old stores, or signed elsewhere and not checked
 * yet) is checked in full, once, and flagged.
 *
 * What a flag cannot catch is a party that can rewrite this origin's storage on
 * purpose: it can plant a row flagged 1 under a forged signature, and this
 * device draws that action as yours without a Schnorr check. With a local key
 * that party already holds the key itself. With an extension or a bunker it
 * does not, so for them the flag is a real trade: a forged action can show on
 * this device. It goes no further: every relay and every other reader checks
 * signatures itself, and nothing this device signs on top of it verifies for
 * anyone else.
 *
 * `verify` false is the main thread (the event worker given up): no signature
 * is checked here, the rows not flagged yet come back as `unchecked` for the
 * signature worker, and ids are recomputed in chunks, with the page given a
 * turn between them.
 */
export async function checkChainRows(db: IDBDatabase, pubkey: string, opts: { verify: boolean; canonical?: string } = { verify: true }): Promise<ChainCheck> {
  const tx = db.transaction([CHAINS, EVENTS], 'readonly')
  const record = await request(tx.objectStore(CHAINS).get(pubkey)) as ChainRecord | undefined
  const rows = record ? await request(tx.objectStore(EVENTS).index('byChain').getAll(placesBelow(pubkey, record.length))) as EventRow[] : []
  const result: ChainCheck = { bad: [], signed: 0, rehashed: 0, unchecked: [], needsWhole: [] }
  let flips: NostrEvent[] = []
  let sinceTurn = 0
  for (const row of rows) {
    const event = eventOf(row)
    // A compact row is never checked from its bytes and never cut for a missing
    // mark: sound as slimmed, it is this device's own and only lacks bookkeeping.
    if (isSlim(event)) {
      result.rehashed++
      if (row.nip01 !== 1 || row.acked !== 1 || (opts.canonical !== undefined && !row.seen?.includes(opts.canonical))) result.needsWhole.push(row.id)
      continue
    }
    if (row.nip01 === 0) {
      if (!opts.verify) { result.unchecked.push(event); continue }
      if (verifyEvent(event as VerifiedEvent)) { result.signed++; flips.push(event) } else result.bad.push(row.id)
      if (flips.length >= FLAG_BATCH) { await flagRows(db, flips); flips = [] }
    } else {
      if (!opts.verify && ++sinceTurn >= REHASH_CHUNK) { sinceTurn = 0; await givePageATurn() }
      result.rehashed++
      // Damaged: neither its id nor, as a compact row, its placeholder holds.
      if (getEventHash(event) !== row.id) result.bad.push(row.id)
    }
  }
  await flagRows(db, flips)
  return result
}
