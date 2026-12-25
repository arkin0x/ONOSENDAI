/**
 * chunkStore.ts - a chunk's changes kept on this device, however many tabs hold it.
 *
 * Two tabs of one device share the log, the layer and the share row of a chunk (terrainDb.ts, store/terrainShare.ts).
 * Each draws from a copy of its own, read when the chunk was loaded, so nothing here is ever written from that copy:
 * what is stored is read and written in ONE transaction, and what a tab brings is only what it changed.
 *
 * - writeEdits: a change goes in when the cell is still, as stored, what the tab took it for. Changed by another tab
 *   meanwhile, it is refused, and the tab puts its bag right.
 * - foldStored: the log as stored over the layer as stored, whichever tab wrote them.
 * - mergeRow: the share row, only what the tab changed in it.
 *
 * A note tells the other tabs which chunk to read again (onChunkNote). It may come late or never: nothing rests on it.
 */

import { request } from '../idb'
import { CELLS } from './coords'
import type { BaseGround } from './groundRevision'
import { applyLayer, encodeLayer, isLayer, layerRevision, rebaseBlocks, type Layer } from './layer'
import { LAYERS, META, OPS, SURVEYED, chunkRowKey, claimOf, developKey, opKey, type ChunkSurvey, type LayerRow, type OpRow } from './terrainDb'

const BY_OWNER_CHUNK = 'byOwnerChunk'

/** The share row as kept (store/terrainShare.ts ShareRow), and how many times the chunk was changed: `n`. */
export interface KeptShare {
  dirty: boolean
  explicit: number[]
  carried: number[]
  taken: Taken[]
  knew: Array<[cell: number, value: number]>
  n: number
}
export type Taken = [cell: number, value: number, at: number]
/** A block taken before the relay had answered: its cell, what was shown, and what the cell gives if that was not yours. */
export type Owed = [cell: number, shown: number, instead: number]
/** Kept from before this was noted: what was known of the cells waiting to go out cannot be told. */
export const KNEW_NOT: [number, number] = [-1, 0]
const numbers = <T extends number[]>(v: unknown, n: number): T[] => (Array.isArray(v) ? v.filter((t): t is T => Array.isArray(t) && t.length === n && t.every((x) => Number.isInteger(x))) : [])
export const owedList = (v: unknown): Owed[] => numbers<Owed>(v, 3)
export const owedRowKey = (owner: string, chunk: string): string => `${owner}|owed|${chunk}`
export const shareRowKey = (owner: string, chunk: string): string => `${owner}|share|${chunk}`

const cellList = (v: unknown): number[] => (Array.isArray(v) ? v.filter((c): c is number => Number.isInteger(c) && (c as number) >= 0 && (c as number) < CELLS) : [])
export function keptShare(v: unknown): KeptShare {
  const r = (v ?? {}) as Partial<KeptShare>
  return { dirty: r.dirty === true, explicit: cellList(r.explicit), carried: cellList(r.carried), taken: numbers<Taken>(r.taken, 3), knew: r.dirty === true && r.knew === undefined ? [KNEW_NOT] : numbers<[number, number]>(r.knew, 2), n: Number.isSafeInteger(r.n) ? r.n as number : 0 }
}

/** A layer row with its writer's mark, so a tab knows whether it is the one it read. */
type StampedLayer = LayerRow & { w?: string }
export const stampOf = (r: Pick<StampedLayer, 't' | 'w'> | undefined): string => (r ? `${r.w ?? ''}|${r.t}` : '')
const newMark = (): string => Math.random().toString(36).slice(2, 12)

/** One change of a cell, with what this tab took the cell for before it. */
export interface CellEdit {
  cell: number
  id: number
  /** The tab's own value there before (its ground where it had changed nothing). */
  before: number
  /** What stood there on screen, where what is kept had not been read: your own from a layer you shared, which the relay still has. */
  shown?: number
  /** Whether the tab had it as an explicit change at its ground; undefined when it does not know. */
  explicit?: boolean
  /** Whether it is one after the change, from whether it was before (terrainShare.ts explicitAfter); absent where nothing is shared. */
  explicitAfter?: (was: boolean) => boolean
  /** Owed for what it took, once your other devices were heard (terrainShare.ts settleOwed): written with it. */
  owe?: Owed
  /** What is remembered of the cell once it is stored, and never without it: what your other devices said of it (null: nothing), and what was taken out of it. */
  noted?: { theirs: number | null; taken: Taken | null; /** When they last said so (Unix seconds). */ at?: number }
  /** Asked as it is written: false refuses it, whatever is stored. */
  allowed?: () => boolean
  /** The group it is one of: one refused refuses all of it, in every chunk. */
  group?: number
  /** Written in the same step as the change, and only with it: nothing where it was refused. */
  also?: (meta: IDBObjectStore) => void
  /** Its batch's own rows for what is stored of it: `put` gets the places (`place`) of all this chunk's that were, in the same step. */
  rows?: { put: PutRows; place: number }
  /** The row its whole batch goes in with, the same object in each of its changes. */
  spends?: StepRow
}
/** Writes a batch's own rows. What it returns is done once they are stored, before anyone hears that they are: a listener of its own on the step would come after that in a browser. */
export type PutRows = (meta: IDBObjectStore, places: readonly number[]) => (() => void) | void
/**
 * A row spent in the very step that first stores something of a batch (a charge, by its blast). `take` is given what
 * the row holds then: what it holds after, or null when it is not there to spend, and nothing of the batch goes in.
 */
export interface StepRow {
  key: string
  take: (value: unknown) => { next: unknown } | null
  /** Spent, and stored so: what is left of its batch goes in without it. */
  spent?: boolean
}
/** What a stored change does to what is kept of its chunk for sharing: the same over the row in storage and over the one a tab holds. */
export function noteEdit(e: CellEdit, to: { explicit: Set<number>; carried: Set<number>; taken: Map<number, Taken>; knew: Map<number, number> }): void {
  if (!e.explicitAfter) return
  if (e.explicitAfter(to.explicit.has(e.cell))) to.explicit.add(e.cell)
  else to.explicit.delete(e.cell)
  to.carried.delete(e.cell)
  if (!e.noted) return
  if (e.noted.theirs !== null) to.knew.set(e.cell, e.noted.theirs)
  else to.knew.delete(e.cell)
  if (e.noted.taken && !keepsTaken(to.taken.get(e.cell), e.noted.taken, e.noted.theirs)) to.taken.set(e.cell, e.noted.taken)
}
/** Whether what was noted as taken from another device of yours outlives this change, which knew nothing of their word: forgotten, their block would stand again. */
export const keepsTaken = (had: Taken | undefined, taken: Taken, theirs: number | null): boolean => !!had && theirs === null && had[1] !== taken[1]
export interface ChunkEdits {
  chunk: string
  /** The chunk's ground as the tab drew it, at its revision; null when it is not known, and then nothing is refused. */
  ground: Uint8Array | null
  revision: BaseGround
  edits: CellEdit[]
}
export interface ChunkKept {
  ops: OpRow[]
  stamp: string
  share: KeptShare
}
export interface EditsKept {
  /** Per chunk, the places in `edits` of those refused. */
  refused: Map<string, Set<number>>
  /** Per chunk, what is stored after it. */
  chunks: Map<string, ChunkKept>
}

/**
 * The cells of a stored layer without its ground: null where it says nothing (the ground), else the block. Undefined
 * where that cannot be told: a whole chunk kept over another ground than the tab's. Null for a layer not read here.
 */
function layerCells(layer: Layer | undefined, over: BaseGround): ((cell: number) => number | null | undefined) | null {
  if (!layer) return () => null
  if (!isLayer(layer)) return null
  if (layer.form === 'whole') {
    const at = applyLayer(new Uint8Array(CELLS), layer, layerRevision(layer) ?? 2)
    return at && (layerRevision(layer) === over ? (c) => at[c] : () => undefined)
  }
  const revision = layerRevision(layer)
  if (revision === null) return null
  // Read over two grounds that never agree: a cell that differs between them is the ground's.
  const a = applyLayer(new Uint8Array(CELLS), layer, revision), b = applyLayer(new Uint8Array(CELLS).fill(1), layer, revision)
  return a && b && ((c) => (a[c] === b[c] ? a[c] : null))
}

/**
 * Changes in these chunks into the log, in one transaction with the check that each cell is still what the tab took it
 * for. The transaction is asked for before this returns, so a page going away has it queued. `changes` is asked once
 * its turn has come: every write before it has ended by then, and what one failed to store goes in with these.
 * `bag` is asked last, with the changes that go in, to write what they did to the bag in the same step.
 */
export function writeEdits(db: IDBDatabase, owner: string, chunks: readonly string[], changes: () => readonly ChunkEdits[], t: number, bag?: (meta: IDBObjectStore, stored: ReadonlySet<CellEdit>) => void): Promise<EditsKept> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([OPS, LAYERS, META], 'readwrite')
    const ops = tx.objectStore(OPS), layers = tx.objectStore(LAYERS), meta = tx.objectStore(META)
    const out: EditsKept = { refused: new Map(), chunks: new Map() }
    const last = ops.openCursor(IDBKeyRange.bound(`${owner}|`, `${owner}|~`), 'prev')
    const asked = chunks.map((chunk) => ({ owed: meta.get(owedRowKey(owner, chunk)), log: ops.index(BY_OWNER_CHUNK).getAll([owner, chunk]), layer: layers.get(chunkRowKey(owner, chunk)), share: meta.get(shareRowKey(owner, chunk)) }))
    const wrote = new Set<string>()
    const spending: StepRow[] = []
    const then: Array<() => void> = []
    const decide = (list: readonly ChunkEdits[], unspent: ReadonlySet<StepRow>): void => {
      const top = last.result?.value as OpRow | undefined
      let seq = Number.isInteger(top?.seq) ? (top as OpRow).seq : 0
      const plan = ({ chunk, ground, revision, edits }: ChunkEdits, i: number, not: ReadonlySet<number>) => {
        const log = (asked[i].log.result as OpRow[]).sort((a, b) => a.seq - b.seq)
        const row = asked[i].layer.result as StampedLayer | undefined
        const share = keptShare((asked[i].share.result as { value?: unknown } | undefined)?.value)
        const under = ground ? layerCells(row?.layer, revision) : null
        const now = new Map(log.map((o) => [o.cell, o.id]))
        const explicit = new Set(share.explicit), carried = new Set(share.carried)
        const taken = new Map(share.taken.map((t) => [t[0], t])), knew = new Map(share.knew)
        const no = new Set<number>(), rows: OpRow[] = [], owe: Owed[] = []
        let shared = false
        edits.forEach((e, k) => {
          if ((e.group !== undefined && not.has(e.group)) || (e.spends && unspent.has(e.spends))) { no.add(k); return }
          const said = now.has(e.cell) ? now.get(e.cell) : under?.(e.cell)
          const stored = said === undefined ? e.before : said ?? ground?.[e.cell]
          // A cell carried in from another key's layer (terrainShare.ts applyCarried) is yours without being in the layer.
          const same = !ground || !under || carried.has(e.cell) || ((stored === e.before || (e.shown !== undefined && stored === e.shown)) && (e.explicit === undefined || e.explicit === explicit.has(e.cell)))
          // A block of another device of yours this one had taken already, their word of it no newer than that: only drawn there still.
          const got = e.noted?.taken, had = got && got[1] === e.noted!.theirs && e.before !== got[1] ? taken.get(e.cell) : undefined
          const again = !!had && had[1] === got![1] && e.noted!.at !== undefined && had[2] >= e.noted!.at
          if (!same || again || e.allowed?.() === false) { no.add(k); return }
          now.set(e.cell, e.id)
          if (e.owe) owe.push(e.owe)
          if (e.explicitAfter) {
            shared = true
            noteEdit(e, { explicit, carried, taken, knew })
          }
          rows.push({ rowKey: '', owner, chunk, seq: 0, cell: e.cell, id: e.id, t })
        })
        return { chunk, log, row, share, no, rows, owe, next: shared ? { ...share, dirty: true, explicit: [...explicit], carried: [...carried], taken: [...taken.values()], knew: [...knew], n: share.n + 1 } : { ...share, n: share.n + 1 } }
      }
      const not = new Set<number>()
      let plans = list.map((l, i) => plan(l, i, not))
      for (;;) {
        const had = not.size
        plans.forEach((p, i) => { for (const k of p.no) { const g = list[i].edits[k].group; if (g !== undefined) not.add(g) } })
        if (not.size === had) break
        plans = list.map((l, i) => plan(l, i, not))
      }
      for (const [i, p] of plans.entries()) {
        for (const r of p.rows) { r.seq = ++seq; r.rowKey = opKey(owner, seq); ops.put(r) }
        list[i].edits.forEach((e, k) => { if (!p.no.has(k)) e.also?.(meta) })
        const batches = new Map<NonNullable<CellEdit['rows']>['put'], number[]>()
        list[i].edits.forEach((e, k) => { if (e.rows && !p.no.has(k)) { const l = batches.get(e.rows.put); if (l) l.push(e.rows.place); else batches.set(e.rows.put, [e.rows.place]) } })
        for (const [put, places] of batches) { const done = put(meta, places); if (done) then.push(done) }
        if (p.rows.length) { wrote.add(p.chunk); meta.put({ key: shareRowKey(owner, p.chunk), value: p.next }) }
        if (p.owe.length) meta.put({ key: owedRowKey(owner, p.chunk), value: [...owedList((asked[i].owed.result as { value?: unknown } | undefined)?.value), ...p.owe] })
        out.refused.set(p.chunk, p.no)
        out.chunks.set(p.chunk, { ops: [...p.log, ...p.rows], stamp: stampOf(p.row), share: p.rows.length ? p.next : p.share })
      }
      bag?.(meta, new Set(plans.flatMap((p, i) => list[i].edits.filter((_, k) => !p.no.has(k)))))
    }
    // What each batch goes in with is read first, once it is known which batches these are.
    const begin = (): void => {
      const list = changes()
      const asks = [...new Set(list.flatMap((c) => c.edits.flatMap((e) => (e.spends && !e.spends.spent ? [e.spends] : []))))]
      if (!asks.length) { decide(list, new Set()); return }
      const rows = new Map([...new Set(asks.map((a) => a.key))].map((key) => [key, meta.get(key)] as const))
      ;[...rows.values()][rows.size - 1].onsuccess = () => tried(() => {
        const now = new Map([...rows].map(([key, r]) => [key, (r.result as { value?: unknown } | undefined)?.value]))
        const none = new Set<StepRow>()
        for (const a of asks) {
          const got = a.take(now.get(a.key))
          if (!got) { none.add(a); continue }
          now.set(a.key, got.next)
          meta.put({ key: a.key, value: got.next })
          spending.push(a)
        }
        decide(list, none)
      })
    }
    const tried = (f: () => void): void => { try { f() } catch (e) { fault = e; tx.abort() } }
    // Requests answer in the order they were made: at the last one, all are read.
    const end = asked.length ? asked[asked.length - 1].share : last
    let fault: unknown = null
    end.onsuccess = () => tried(begin)
    tx.oncomplete = () => { for (const a of spending) a.spent = true; for (const f of then) f(); for (const chunk of out.refused.keys()) if (wrote.has(chunk)) postChunkNote(owner, chunk); resolve(out) }
    tx.onerror = tx.onabort = () => reject(fault ?? tx.error ?? new Error('IndexedDB write failed'))
  })
}

export interface FoldAsk {
  plane: 0 | 1
  /** The grounds at hand, by revision. */
  grounds: ReadonlyMap<BaseGround, Uint8Array>
  /** The revision to write a chunk with no layer yet at. */
  revision: BaseGround
  /** Cells taken in under the log (terrainShare.ts carryIn). */
  set?: ReadonlyMap<number, number>
  /** Every change moved onto another ground (terrainShare.ts rebaseTo): these cells keep their value besides. */
  onto?: { revision: BaseGround; changed: Iterable<number> }
}
/** `need`: the ground of this revision has to be at hand first. `unreadable`: a later build's layer, left as it is. */
export type Folded =
  | { need: BaseGround }
  | 'unreadable'
  | { layer: Layer | null; revision: BaseGround; ops: OpRow[]; stamp: string; share: KeptShare; /** The stamp of the layer it folded over. */ over: string }

/** The chunk's log folded into its layer, both as stored now, in one transaction. `ops`: the log it folded. */
export function foldStored(db: IDBDatabase, owner: string, chunk: string, ask: FoldAsk, t: number): Promise<Folded> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([OPS, LAYERS, META], 'readwrite')
    const ops = tx.objectStore(OPS), layers = tx.objectStore(LAYERS), meta = tx.objectStore(META)
    const log = ops.index(BY_OWNER_CHUNK).getAll([owner, chunk]), had = layers.get(chunkRowKey(owner, chunk)), kept = meta.get(shareRowKey(owner, chunk))
    let out: Folded = 'unreadable'
    let fault: unknown = null
    let changed = false
    const fold = (): Folded => {
      const list = (log.result as OpRow[]).sort((a, b) => a.seq - b.seq)
      const row = had.result as StampedLayer | undefined
      let share = keptShare((kept.result as { value?: unknown } | undefined)?.value)
      const named = row ? layerRevision(row.layer) : null
      if (row && (!isLayer(row.layer) || (named === null && row.layer.form !== 'whole'))) return 'unreadable'
      const from = named ?? ask.revision
      if (!list.length && !ask.set && (!ask.onto || ask.onto.revision === from)) return { layer: row?.layer ?? null, revision: from, ops: [], stamp: stampOf(row), share, over: stampOf(row) }
      const ground = ask.grounds.get(from)
      if (!ground) return { need: from }
      let own: Uint8Array | null = row ? applyLayer(ground, row.layer, from) : ground.slice()
      if (!own) return 'unreadable'
      for (const [c, v] of ask.set ?? []) own[c] = Math.min(v, 255)
      for (const o of list) own[o.cell] = o.id
      let to = from, over = ground
      if (ask.onto && ask.onto.revision !== from) {
        const next = ask.grounds.get(ask.onto.revision)
        if (!next) return { need: ask.onto.revision }
        const keep = new Set([...share.explicit, ...ask.onto.changed])
        const moved = rebaseBlocks(own, ground, next, keep)
        for (let c = 0; c < CELLS; c++) if (own[c] !== ground[c]) keep.add(c)
        // A change of yours that is now the ground's value stays a change (DECK-0009 §5.4).
        share = { ...share, explicit: [...new Set([...share.explicit, ...[...keep].filter((c) => moved[c] === next[c])])] }
        own = moved; over = next; to = ask.onto.revision
      }
      const next: StampedLayer = { rowKey: chunkRowKey(owner, chunk), owner, chunk, layer: encodeLayer(over, own, ask.plane, to), t, w: newMark() }
      layers.put(next)
      for (const o of list) ops.delete(o.rowKey)
      if (ask.set || to !== from) { changed = true; share = { ...share, n: share.n + 1 }; meta.put({ key: shareRowKey(owner, chunk), value: share }) }
      return { layer: next.layer, revision: to, ops: list, stamp: stampOf(next), share, over: stampOf(row) }
    }
    kept.onsuccess = () => { try { out = fold() } catch (e) { fault = e; tx.abort() } }
    tx.oncomplete = () => { if (changed) postChunkNote(owner, chunk); resolve(out) }
    tx.onerror = tx.onabort = () => reject(fault ?? tx.error ?? new Error('IndexedDB fold failed'))
  })
}

/** A chunk's log, layer, share row and claim (null for none) as stored now. */
export async function readChunk(db: IDBDatabase, owner: string, chunk: string): Promise<ChunkKept & { layer: Layer | null; claim: ChunkSurvey | null }> {
  const tx = db.transaction([OPS, LAYERS, SURVEYED, META], 'readonly')
  const [log, row, share, surveyed, develop] = await Promise.all([
    request(tx.objectStore(OPS).index(BY_OWNER_CHUNK).getAll([owner, chunk])) as Promise<OpRow[]>,
    request(tx.objectStore(LAYERS).get(chunkRowKey(owner, chunk))) as Promise<StampedLayer | undefined>,
    request(tx.objectStore(META).get(shareRowKey(owner, chunk))) as Promise<{ value?: unknown } | undefined>,
    request(tx.objectStore(SURVEYED).get(chunkRowKey(owner, chunk))),
    request(tx.objectStore(META).get(developKey(owner, chunk))) as Promise<{ value?: unknown } | undefined>,
  ])
  const ops = log.filter((o) => Number.isInteger(o.cell) && Number.isInteger(o.id) && Number.isInteger(o.seq)).sort((a, b) => a.seq - b.seq)
  return { ops, stamp: stampOf(row), layer: row && isLayer(row.layer) ? row.layer : null, share: keptShare(share?.value), claim: claimOf(surveyed, develop?.value) }
}

/** What was published of a chunk, as kept (terrainShare.ts PublishedRow). */
interface Published { createdAt: number }

/**
 * A tab's share row into the stored one: the cells it added to a list or took from it since `was`, nothing else.
 * `published`: a version of the layer went out with the chunk as it was at that `n`; what was changed since, or a
 * version another tab sent beside it, leaves the chunk waiting to go out again. Returns the row as it now stands.
 */
export function mergeRow<P extends Published>(
  db: IDBDatabase, owner: string, chunk: string, was: Omit<KeptShare, 'dirty' | 'n'>, row: Omit<KeptShare, 'n'>,
  pub: { key: string; row: P } | null, published?: number,
): Promise<{ share: KeptShare; pub: P | null; took: number[] }> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META], 'readwrite')
    const meta = tx.objectStore(META)
    const mine = meta.get(shareRowKey(owner, chunk)), theirs = pub ? meta.get(pub.key) : mine
    let out: { share: KeptShare; pub: P | null; took: number[] } = { share: keptShare(null), pub: null, took: [] }
    theirs.onsuccess = () => {
      const kept = keptShare((mine.result as { value?: unknown } | undefined)?.value)
      const list = (now: number[], a: number[], b: number[]): number[] => {
        const before = new Set(a), after = new Set(b), set = new Set(now)
        for (const c of after) if (!before.has(c)) set.add(c)
        for (const c of before) if (!after.has(c)) set.delete(c)
        return [...set]
      }
      const said = <T extends number[]>(now: T[], a: T[], b: T[]): T[] => {
        const before = new Map(a.map((t) => [t[0], String(t)])), after = new Set(b.map((t) => t[0])), map = new Map(now.map((t) => [t[0], t]))
        for (const t of b) if (before.get(t[0]) !== String(t)) map.set(t[0], t)
        // Only what this tab had itself: what another noted of the cell since stays.
        for (const [c, t] of before) if (!after.has(c) && String(map.get(c)) === t) map.delete(c)
        return [...map.values()]
      }
      const had = new Map(kept.taken.map((t) => [t[0], t[1]])), knewOf = new Map(was.taken.map((t) => [t[0], t[1]]))
      const took = row.taken.filter(([c, v]) => knewOf.get(c) !== v && had.get(c) !== v).map(([c]) => c)
      const sent = pub ? (theirs.result as { value?: P } | undefined)?.value ?? null : null
      const older = !!pub && !!sent && sent.createdAt >= pub.row.createdAt && published !== undefined
      const dirty = published === undefined ? row.dirty || kept.dirty : older || kept.n !== published
      const share: KeptShare = { dirty, explicit: list(kept.explicit, was.explicit, row.explicit), carried: list(kept.carried, was.carried, row.carried), taken: said(kept.taken, was.taken, row.taken), knew: said(kept.knew, was.knew, row.knew), n: kept.n }
      meta.put({ key: shareRowKey(owner, chunk), value: share })
      if (pub && !(sent && sent.createdAt > pub.row.createdAt) && !older) meta.put({ key: pub.key, value: pub.row })
      out = { share, took, pub: pub ? (older || (sent && sent.createdAt > pub.row.createdAt) ? sent : pub.row) : null }
    }
    tx.oncomplete = () => resolve(out)
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write failed'))
  })
}

// ---------------------------------------------------------------------------------------------------------------
// The note to the other tabs.

const CHANNEL = 'onosendai:terrain'
let channel: BroadcastChannel | null = null
const listeners = new Set<(owner: string, chunk: string) => void>()
function open(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel
  try {
    channel = new BroadcastChannel(CHANNEL)
    // Node's channel would otherwise hold a test process open; a browser's has no such thing.
    ;(channel as unknown as { unref?: () => void }).unref?.()
    channel.onmessage = (m: MessageEvent<{ owner?: unknown; chunk?: unknown }>) => {
      const { owner, chunk } = m.data ?? {}
      if (typeof owner === 'string' && typeof chunk === 'string') for (const l of listeners) l(owner, chunk)
    }
    return channel
  } catch { return null }
}
function postChunkNote(owner: string, chunk: string): void {
  try { open()?.postMessage({ owner, chunk }) } catch { /* the channel is closed */ }
}
/** Hear which chunks other tabs of this device changed: never this tab's own. */
export function onChunkNote(listen: (owner: string, chunk: string) => void): () => void {
  listeners.add(listen)
  open()
  return () => { listeners.delete(listen) }
}
