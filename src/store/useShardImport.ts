/**
 * useShardImport.ts - bulk import: one .zip dropped on the workshop, every
 * shard file in it one of your shards, published one at a time.
 *
 * arkinox, 2026-10-23: "i need to import every kit piece to the
 * workshop ... upload a zip of shards/PLY?" Each file comes in by the door
 * one object comes in by, never a new one: a .json SNO payload as PASTE reads
 * it (shardFromText, DECK-0003 §1), a 3D file as IMPORT reads it
 * (lib/meshImport's worker, its size cap and its clock, fitted to a new
 * shard's grid). Each shard is published as PUBLISH publishes one
 * (usePublished.send: the same kind 33331, the same ledger), so a kit is
 * nothing but a lot of single publishes.
 *
 * The steps, each the user's to stop: open (the zip's directory, checked
 * against lib/shardZip's limits before a byte is inflated), read (each file
 * into a shard, in order, so the list fills in), review (untick, choose what
 * a taken name means), run (add each shard to yours, put it in its folder,
 * publish it, a short gap between, a relay's rate limit waited out), and
 * retry (only what failed, on the shard already made: a retry never adds a
 * second shard, and publishes to the same address, so a send that timed out
 * but landed is replaced, never doubled; one the ledger already shows as
 * sent is not sent again).
 *
 * A signer that does not answer cannot hold the run: each send has a
 * deadline past the signer's own patience, STOP stops waiting at once (a
 * rate limit's wait too), and two sends in a row with no answer pause the
 * run with the rest left for RETRY. Storage that refuses a shard stops the
 * run before anything is published that would be gone on a reload: each
 * shard is published only once its write has committed.
 * A second zip waits until a run is over.
 *
 * A zip may hold every kit, each in its own top folder, about a thousand
 * shards (arkinox, 2026-11-28): files are read and shards added in batches
 * (IMPORT_BATCH, SLICE_MS), the list taking each batch's changes at once, so
 * a phone keeps painting; with PUBLISH on a run sends PUBLISH_MAX_RUN at
 * most, then pauses for the rest.
 *
 * A .json SNO object picked or dropped on its own (or with other files) comes
 * in the same way, as if it were the one file at the top of a zip named
 * LOOSE_ZIP (openFiles): the same naming, limits, review, SKIP/COPY/UPDATE and
 * publishing (arkinox, 2026-11-09: "I cant import a blue chicken json file by
 * itself"). routeImport says which door IMPORT's picked or dropped files take.
 *
 * UPDATE keeps your edits (arkinox, 2026-11-30: "I tweak things and would
 * like to keep those tweaks"): every shard an import makes is marked with
 * what it received, and UPDATE replaces only a shard as its last import left
 * it. One edited since is KEPT, its row offering the kit's version as a copy
 * beside it or over it (take); an import holding nothing new is UP TO DATE
 * (lib/importKeep.ts).
 */

import { create } from 'zustand'
import { GRID_HALF, fromPayload, neededExtent, uuid, type ShardModel } from 'sno-core/shards'
import { importFitFor } from 'sno-core/meshToShard'
import { mtlNames } from 'sno-core/obj'
import { BUILT_IN } from 'sno-core/snoPalette'
import { listZip, readEntry, ZipError, type ZipEntry } from '../lib/zipRead'
import {
  ZIP_MAX_BYTES, ZIP_MAX_ENTRIES, ZIP_MAX_ENTRY_BYTES, ZIP_MAX_SHARDS, ZIP_MAX_TOTAL_BYTES, companionsFor, copyName, dupAction, findDups, isJsonFile, isUnknownFile, isZipFile, planZip,
  blockedRows, hasPlaceholders, offlinePicture, refTargets, resolveRefs, withoutPlaceholderHints,
  type Companion, type Dup, type DupMode, type PlannedRow, type SkippedFile, type ZipPlan,
} from '../lib/shardZip'
import { folderApi, placeInFolders, refileLoose } from '../lib/importFolders'
import { importBytes, tooLarge } from '../lib/meshImport'
import { shardRefusal } from '../lib/hidden'
import { publishState, shardFingerprint } from '../lib/published'
import { importPrint, lastImportOf, updateVerdict } from '../lib/importKeep'
import { queryEach } from '../lib/relay'
import { isRateLimited } from '../lib/rateLimit'
import { SNO_KIND } from 'sno-core/feed'
import { shardFromText, updatedShard, useWorkshop } from './useWorkshop'
import { bulkWrites, saveFailure, storageMode } from './workshopStorage'
import { SAVE_BLOCKED_MESSAGE, maySave, savingBlocked } from '../lib/versionGate'
import { refreshFeed, usePublished, type SendOutcome } from './usePublished'
import { useCyberspace } from './useCyberspace'
import { withOrigin } from '../lib/shardOrigin'

/** The run's pace, in one object so a test can shorten it. */
export const timing = {
  /**
   * Between one publish and the next: a kit of fifty is not a burst. Shards
   * are addressable (kind 33331), which relay.onosendai.tech takes at 3 a
   * second on a connection; this, and the send itself, keep under it.
   */
  gapMs: 350,
  /** One send, sign and relays together: past the signer's patience (15 s, and once more after a reconnect) and two relay waits. */
  sendDeadlineMs: 90_000,
  /** A relay that said it was sent to too fast is asked again after this, times the attempt. */
  rateBackoffMs: 3000,
  /**
   * How long a shard may wait for storage to say it is saved before the run
   * pauses and says so, rather than waiting on a database that has stopped
   * answering (arkinox, 2026-11-22, on his tablet: "still stopping").
   */
  saveStallMs: 20_000,
  /** After STOP, how long the run waits for what it added to be saved before it ends anyway. */
  stopGraceMs: 1000,
}
/**
 * With PUBLISH off, shards are added without waiting for each one's save:
 * storage writes what changed in one transaction while the next shard comes
 * in (store/workshopStorage.ts). A row is DONE only once its save has
 * committed, and the run waits when this many are still unsaved.
 */
export const UNSAVED_MAX = 32
/** With PUBLISH off, and while files are read, how long the work goes on before it lets the page paint and hear STOP. */
export const SLICE_MS = 50
/**
 * Files read, or shards added, before the page paints, however fast they
 * go. Row changes wait and go to the list together at each breath, so a zip
 * of a thousand redraws the list once a breath, not once or more a file
 * (every kit in one zip, arkinox 2026-11-28).
 */
export const IMPORT_BATCH = 250
/**
 * Shards one run hands to your signer and sends with PUBLISH on: past this the run pauses
 * and IMPORT (or RETRY) sends the rest. Each is one request to your signer,
 * a gap apart; a zip was held to this many shards (ZIP_MAX_SHARDS) until
 * 2026-11-28, so a signer never got more in one go than it does now.
 */
export const PUBLISH_MAX_RUN = 500
/** What the run says when PUBLISH_MAX_RUN pauses it. */
export const PUBLISH_PAUSED = `Paused after ${PUBLISH_MAX_RUN} sends. Press again for the rest.`
/** What a row says when its save had not committed by the time the run ended: RETRY saves it. */
export const NOT_SAVED = 'Not saved yet'
/** What the run says when storage stops answering. */
export const STORAGE_SILENT = 'Your shards\' storage is not answering. What came in is kept in this tab and saved when it answers.'
/** Sends of one shard while a relay says rate-limited. */
export const RATE_TRIES = 3
/** Sends in a row with no answer before the run pauses. */
export const STALL_AFTER = 2

export type ReadState = 'waiting' | 'reading' | 'ok' | 'error'
export type RunState = 'idle' | 'working' | 'done' | 'failed' | 'skipped'
export type Phase = 'opening' | 'reading' | 'review' | 'running' | 'done'

export interface ImportRow extends PlannedRow {
  read: ReadState
  /** The shard the file became, before it is one of yours. */
  shard: ShardModel | null
  /** What its picture is drawn from: the shard without kit-internal parts, so drawing it reaches no relay about the kit (shardZip offlinePicture). */
  picture: ShardModel | null
  /** IMPORT's line for a 3D file: "Imported 12 faces". */
  note: string | null
  picked: boolean
  run: RunState
  /** Your shard made or updated from this row: set once, so a retry reuses it. */
  shardId: string | null
  /**
   * What the run did with it. UPDATE (lib/importKeep.ts updateVerdict):
   * 'current' when the import holds nothing new, 'kept' when your shard was
   * edited since its last import and was left as it is.
   */
  outcome: 'new' | 'copy' | 'update' | 'current' | 'kept' | null
  /** A 'kept' row: 'edited' since its last import (the kit changed too), or 'untracked' (imported before edits were tracked; the kit's version differs). */
  kept: 'edited' | 'untracked' | null
  /** A kept row's press: the kit's version as a copy beside yours, or over it. */
  take: 'copy' | 'overwrite' | null
  /** Why it failed or was skipped, short. */
  failure: string | null
  /** An UPDATE that lost some of the shard's groups says so: "Groups: 2 kept, 1 dropped". */
  groupsNote: string | null
}

export interface ShardImportState {
  open: boolean
  fileName: string
  phase: Phase
  /** What the list calls what is being imported: 'zip', or 'import' for loose files. */
  noun: Noun
  /** Why the zip as a whole cannot be read. */
  error: string | null
  rows: ImportRow[]
  skipped: SkippedFile[]
  dups: Record<string, Dup>
  dupMode: DupMode
  publish: boolean
  /** Whether the workshop has folders to put shards in (lib/importFolders). */
  foldersOn: boolean
  /** The kits the ids here are under (lib/shardZip kitIds): a zip's top folders, or its name. */
  kits: string[]
  /** Ids of this zip that your relays already hold an object of yours at. */
  published: string[]
  /**
   * Whether your relays were asked about those addresses: 'checked' when at
   * least one answered every question, 'unknown' when none could (or you are
   * not logged in). Nothing new is published over an unchecked address.
   */
  remote: 'idle' | 'checking' | 'checked' | 'unknown'
  /** The key `remote` was checked for: another key's addresses were never asked about. */
  checkedFor: string
  /** Whether a run has happened on this zip: the list then holds what it did. */
  ran: boolean
  stopAsked: boolean
  /** Why the run paused by itself. */
  stall: string | null
  /** Start on a zip picked or dropped; refused while a run is going. */
  openZip: (file: File) => Promise<void>
  /** Start on loose files picked or dropped (a .json SNO object among them), each as if at the top of a zip named LOOSE_ZIP. */
  openFiles: (files: File[]) => Promise<void>
  toggle: (key: string) => void
  pickAll: (on: boolean) => void
  setDupMode: (mode: DupMode) => void
  setPublish: (on: boolean) => void
  /** Add, and publish, every picked row not yet done. */
  start: () => Promise<void>
  stop: () => void
  /** Run again, over what failed. */
  retry: () => Promise<void>
  /** A row UPDATE kept (your edits): bring the kit's version in now, as a copy beside yours or over it. */
  take: (key: string, how: 'copy' | 'overwrite') => Promise<void>
  /** Every kept row still ticked: the kit's version over yours (the list's OVERWRITE n KEPT, once confirmed). */
  overwriteKept: () => Promise<void>
  close: () => void
}

/** What the list's words call what is being imported: a zip, or loose files picked or dropped. */
type Noun = 'zip' | 'import'

/** Each open or close: a loop from an earlier one sees a newer number and stops. */
let generation = 0
/** The open zip's reader, directory and companions, until every file has been read. */
let zip: { noun: Noun; read: (entry: ZipEntry, cap: number) => Uint8Array; entries: Map<string, ZipEntry>; companions: Record<string, Companion[]>; budget: number } | null = null
/** A kept row's press (take) or OVERWRITE n KEPT is starting or running: another waits for it to end. */
let pressing = false
/** The run going now, with what ends its waits when STOP is pressed. */
let current: { stopped: Promise<void>; stop: () => void } | null = null

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
/**
 * Why nothing can be imported now, or null: your shards have not loaded
 * (store/workshopStorage.ts), so what is yours is not known, and nothing
 * would be saved. Matched against an empty list, every piece would look new.
 */
export function notLoaded(): string | null {
  // A newer deploy refuses this tab's saves (lib/versionGate.ts): nothing would be kept.
  if (savingBlocked()) return SAVE_BLOCKED_MESSAGE
  const m = storageMode()
  return m === 'pending' || m === 'unavailable' ? 'Your shards have not loaded yet. Import works once they have.' : null
}

/** UTF-8, a leading BOM dropped (TextDecoder's default). */
const text = new TextDecoder('utf-8')
const baseName = (path: string): string => path.split('/').pop() ?? path

/**
 * The zip loose files are read as if they came in: so a lone blue-chicken.json
 * is the shard `import/blue-chicken` (lib/shardZip kitIds), the same address
 * each time it is imported, and UPDATE finds it again.
 */
export const LOOSE_ZIP = 'import.zip'
/** What IMPORT says of a .json that is neither. */
export const NOT_SNO_OR_GLTF = 'NOT AN SNO OR glTF FILE'

/** What a .json holds: an SNO object (as PASTE and a zip read one: fromPayload, through shardFromText), a glTF 2 file, or neither. Parsed once. */
export function jsonKind(json: string): 'sno' | 'gltf' | null {
  let raw: unknown
  try { raw = JSON.parse(json) } catch { return null }
  if (fromPayload(raw, 'probe')) return 'sno'
  const asset = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { asset?: unknown }).asset : undefined
  return asset && typeof asset === 'object' && typeof (asset as { version?: unknown }).version === 'string' ? 'gltf' : null
}

/**
 * A loose file's name as its entry in the zip it is read as. A browser saves
 * a second download as "blue-chicken (1).json" (a phone does it every time),
 * and that is the same file, so the " (N)" goes, as kitIds drops it from a
 * zip's name, and importing it again finds the same shard. A .json is named
 * for what it holds: a glTF as <stem>.gltf (one already called .gltf stays),
 * so it is read as a 3D file and its .bin is found beside it whatever the
 * .bin is called; an SNO object known only by its type as <name>.json.
 */
export function looseName(name: string, kind: 'sno' | 'gltf' | null): string {
  const plain = name.replace(/^(.*\S)\s+\(\d+\)(\.[^.]*)?$/, '$1$2')
  if (kind === 'gltf') return /\.gltf$/i.test(plain) ? plain : `${plain.replace(/\.json$/i, '')}.gltf`
  if (kind === 'sno' && !/\.json$/i.test(plain)) return `${plain}.json`
  return plain
}

/** Where IMPORT's picked or dropped files go: bulk import of a zip, bulk import of loose files, the 3D importer, or nowhere and why. */
export type ImportRoute =
  | { to: 'zip'; file: File }
  | { to: 'shards'; files: File[] }
  | { to: 'mesh'; files: File[] }
  | { to: 'none'; error: string }

/** A zip's first four bytes, "PK\x03\x04": a zip whatever it is called. */
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]
/** Whether these bytes, past any BOM and white space, start as a JSON object does. */
function opensLikeJson(head: Uint8Array): boolean {
  let i = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf ? 3 : 0
  while (i < head.length && (head[i] === 0x20 || head[i] === 0x09 || head[i] === 0x0a || head[i] === 0x0d)) i++
  return head[i] === 0x7b
}
/** How far into a file import looks to tell what it is. */
const SNIFF_BYTES = 256

/**
 * What a file import knows by neither name nor type holds, by its first
 * bytes: a zip, a JSON object (an SNO object or a glTF, told apart by
 * reading it), or something IMPORT's 3D reader will judge.
 */
async function sniff(f: File): Promise<'zip' | 'json' | null> {
  let head: Uint8Array
  try { head = new Uint8Array(await f.slice(0, SNIFF_BYTES).arrayBuffer()) } catch { return null }
  if (ZIP_MAGIC.every((b, i) => head[i] === b)) return 'zip'
  return opensLikeJson(head) ? 'json' : null
}

/**
 * Which door these files take. The picker takes any file
 * (lib/shardZip IMPORT_PICKER_ACCEPT), so each is known by its name, its
 * type, or failing both its first bytes: a phone often labels a .json
 * application/octet-stream or nothing, and may drop the extension. A zip
 * goes alone to bulk import. Every .json is read and sniffed: one that is
 * neither an SNO object nor a glTF stops them all with NOT_SNO_OR_GLTF; if
 * any is an SNO object, every file goes to bulk import (openFiles), as a zip
 * of them would; otherwise they are 3D files for IMPORT's reader, a glTF
 * .json among them, as before. Every way out that is not a door says why.
 */
export async function routeImport(files: File[]): Promise<ImportRoute> {
  const sniffed = new Map<File, 'zip' | 'json' | null>()
  for (const f of files.filter(isUnknownFile)) sniffed.set(f, await sniff(f))
  const zips = files.filter((f) => isZipFile(f) || sniffed.get(f) === 'zip')
  if (zips.length) return zips.length > 1 || files.length > 1 ? { to: 'none', error: 'Import one zip at a time, on its own.' } : { to: 'zip', file: zips[0] }
  let sno = false
  for (const f of files.filter((x) => isJsonFile(x) || sniffed.get(x) === 'json')) {
    const big = tooLarge([f])
    if (big) return { to: 'none', error: files.length > 1 ? `${f.name}: ${big}` : big }
    let kind: 'sno' | 'gltf' | null
    try { kind = jsonKind(await f.text()) } catch { return { to: 'none', error: files.length > 1 ? `${f.name} could not be opened.` : 'That file could not be opened.' } }
    if (!kind) return { to: 'none', error: files.length > 1 ? `${f.name}: ${NOT_SNO_OR_GLTF}` : NOT_SNO_OR_GLTF }
    if (kind === 'sno') sno = true
  }
  return sno ? { to: 'shards', files } : { to: 'mesh', files }
}

const blank = { open: false, fileName: '', noun: 'zip' as Noun, phase: 'opening' as Phase, error: null, rows: [], skipped: [], dups: {}, dupMode: 'skip' as DupMode, publish: false, foldersOn: false, kits: [] as string[], published: [] as string[], remote: 'idle' as const, checkedFor: '', ran: false, stopAsked: false, stall: null }

/** The ids of your shards, for what exists already (lib/shardZip blockedRows). */
export function mineIds(): string[] {
  return useWorkshop.getState().shards.map((x) => x.id)
}

/** Your shards as duplicate matching sees them. */
function mine(): Array<{ id: string; name: string; folder: string[] | null }> {
  const api = folderApi()
  return useWorkshop.getState().shards.map((s) => ({ id: s.id, name: s.name, folder: api?.folderPathOf ? api.folderPathOf(s.id) : null }))
}

function dupsFor(rows: readonly ImportRow[], kits: readonly string[], published: readonly string[]): Record<string, Dup> {
  const api = folderApi()
  return Object.fromEntries(findDups(rows.filter((r) => r.read !== 'error'), mine(), !!api?.folderPathOf, kits, new Set(published)))
}

/**
 * The rows that would not come in under these picks and this answer to a
 * taken name, because a piece they place would not exist; each with that
 * piece. The run leaves them out, and the list says so before it starts.
 */
export function plannedBlocks(rows: readonly ImportRow[], dups: Record<string, Dup>, mode: DupMode, published: readonly string[], mineIds: readonly string[]): Map<string, string> {
  const base = new Set([...mineIds, ...published])
  const live = rows.filter((r) => r.picked && r.read === 'ok' && r.run !== 'skipped')
  const act = (r: ImportRow) => dupAction(dups[r.key] ?? null, mode).act
  const coming = new Set(live.filter((r) => r.run === 'done' || act(r) === 'new' || act(r) === 'update').map((r) => r.id))
  // Every row that will come in is checked, a COPY under its fresh id too; one SKIP leaves out is not.
  const entering = live.filter((r) => r.run !== 'done' && (r.shardId !== null || act(r) !== 'skip'))
  return blockedRows(entering.map((r) => ({ key: r.key, id: r.id, refs: r.shard?.refs })), refTargets(rows), base, coming)
}

/** The rows UPDATE kept that are still ticked: what OVERWRITE n KEPT replaces. */
export function keptPicked(rows: readonly ImportRow[]): ImportRow[] {
  return rows.filter((r) => r.run === 'done' && r.outcome === 'kept' && r.picked)
}

/** Addresses asked about per relay question. */
const CHECK_CHUNK = 100

/**
 * Which of these ids your relays hold an object of yours at (kind 33331, any
 * version, sealed ones too), or null when no relay answered a question: then
 * nothing is known, and nothing new may go out over those addresses.
 */
async function publishedAt(me: string, ids: readonly string[]): Promise<Set<string> | null> {
  const found = new Set<string>()
  for (let i = 0; i < ids.length; i += CHECK_CHUNK) {
    const answers = await queryEach({ kinds: [SNO_KIND], authors: [me], '#d': ids.slice(i, i + CHECK_CHUNK) }, undefined, { written: true })
    if (!answers.some((a) => a.outcome === 'answered')) return null
    for (const a of answers) for (const ev of a.events) {
      if (ev.pubkey !== me || ev.kind !== SNO_KIND) continue
      const d = ev.tags.find((t) => t[0] === 'd')?.[1]
      if (d !== undefined) found.add(d)
    }
  }
  return found
}

/** The files a model names beside it: an OBJ's mtllib, a .gltf's buffer URIs (not data: ones). */
function namedFiles(file: string, bytes: Uint8Array): string[] {
  if (/\.obj$/i.test(file)) return mtlNames(text.decode(bytes.subarray(0, Math.min(bytes.length, 1 << 20))))
  if (/\.gltf$/i.test(file)) {
    try {
      const json = JSON.parse(text.decode(bytes)) as { buffers?: Array<{ uri?: unknown }> }
      return (json.buffers ?? []).map((b) => b?.uri).filter((u): u is string => typeof u === 'string' && !u.startsWith('data:'))
    } catch { return [] }
  }
  return []
}

/**
 * The shard a row makes when it comes in NEW (or as a COPY): a 3D file is a
 * new object, so it lines up with blocks, as NEW's does (DECK-0003 §1.20).
 * An SNO payload keeps what it says. Only here: an UPDATE never adds the
 * field (the bench shard's origin is kept, useWorkshop updatedShard), and
 * the import's fingerprint is taken without it.
 */
export function newShardOf(row: Pick<ImportRow, 'kind'>, model: ShardModel): ShardModel {
  return row.kind === 'sno' ? model : withOrigin(model, true)
}

/** One file of the zip as a shard named after it, through PASTE's or IMPORT's door. */
async function readRow(row: ImportRow): Promise<{ shard: ShardModel; picture: ShardModel; note: string | null } | { error: string }> {
  if (!zip) return { error: 'The import is closed.' }
  const entry = zip.entries.get(row.key)
  if (!entry) return { error: `Missing from the ${zip.noun}.` }
  let bytes: Uint8Array
  try {
    bytes = zip.read(entry, ZIP_MAX_ENTRY_BYTES)
  } catch (e) {
    return { error: e instanceof ZipError ? e.message : 'It could not be read.' }
  }
  let shard: ShardModel
  let note: string | null = null
  if (row.kind === 'sno') {
    const s = shardFromText(text.decode(bytes), uuid())
    if (!s) return { error: 'Not an SNO object.' }
    shard = s
  } else {
    const file = baseName(row.path)
    const files = [{ name: file, bytes }]
    // Only what the model names, within one file's ceiling and what is left of the zip's.
    let used = bytes.length
    for (const c of companionsFor(file, namedFiles(file, bytes), zip.companions[row.folder.join('/')] ?? [])) {
      const e = zip.entries.get(c.key)
      if (!e) continue
      if (used + e.size > ZIP_MAX_ENTRY_BYTES) return { error: `Over ${ZIP_MAX_ENTRY_BYTES / 1048576} MB with ${c.file}` }
      if (e.size > zip.budget) return { error: `Past ${ZIP_MAX_TOTAL_BYTES / 1048576} MB for the ${zip.noun}` }
      zip.budget -= e.size
      try { files.push({ name: c.file, bytes: zip.read(e, ZIP_MAX_ENTRY_BYTES - used) }) } catch { continue /* a model without its MTL still comes in */ }
      used += e.size
    }
    // A new shard's grid, as IMPORT fits a file into a new, empty shard.
    const res = await importBytes(files, { fit: importFitFor(GRID_HALF), unit: 0, palette: BUILT_IN, color: useWorkshop.getState().color })
    if (!res.ok) return { error: res.error }
    // No origin field here: the import's fingerprint stays what it was, so an UPDATE of an untouched piece is UP TO DATE.
    // A 3D file that comes in as a NEW shard lines up with blocks there (run, newShardOf).
    shard = { ...res.shard, extent: Math.max(GRID_HALF, neededExtent(res.shard)) }
    note = res.report.summary
  }
  // A kit's relay hint is never asked: not in review, not on import (resolveRefs drops it too).
  shard = { ...shard, name: row.name, ...(shard.refs ? { refs: withoutPlaceholderHints(shard.refs) } : {}) }
  // What PUBLISH would refuse is refused now, where it can be read.
  const refusal = shardRefusal(shard)
  if (refusal) return { error: refusal }
  return { shard, picture: offlinePicture(shard), note }
}

/** One send, or why not, never longer than timing.sendDeadlineMs, and over the moment this run's STOP is pressed. */
async function sendWithin(shard: ShardModel, stopped: Promise<void>): Promise<SendOutcome & { late?: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<SendOutcome & { late: true }>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, message: 'No answer in time.', detail: 'No answer in time', late: true }), timing.sendDeadlineMs)
  })
  const stop = stopped.then((): SendOutcome => ({ ok: false, message: 'Stopped.', detail: 'Stopped' }))
  try {
    return await Promise.race([usePublished.getState().send(shard), late, stop])
  } finally {
    clearTimeout(timer)
  }
}

export const useShardImport = create<ShardImportState>((set, get) => {
  /**
   * Row changes not in the list yet: they go in together, in one change,
   * when the work next lets the page paint (or sooner, flush), so a list of
   * a thousand is drawn once a breath rather than three times a row.
   */
  const pending = new Map<string, Partial<ImportRow>>()
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  const flush = (): void => {
    if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null }
    if (!pending.size) return
    const changes = new Map(pending)
    pending.clear()
    set({ rows: get().rows.map((r) => { const c = changes.get(r.key); return c ? { ...r, ...c } : r }) })
  }
  /** Changes of an import that was closed or replaced never reach the next one's rows (keys repeat between zips). */
  const forget = (): void => {
    if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null }
    pending.clear()
  }
  const patch = (key: string, change: Partial<ImportRow>): void => {
    pending.set(key, { ...pending.get(key), ...change })
    flushTimer ??= setTimeout(flush, 0)
  }
  const row = (key: string): ImportRow | undefined => {
    const r = get().rows.find((x) => x.key === key)
    const c = pending.get(key)
    return r && c ? { ...r, ...c } : r
  }
  /** A row left out for a piece it places: a candidate again once the picks change. */
  const unskip = (): void => { flush(); set({ rows: get().rows.map((r) => (r.run === 'skipped' && r.failure?.startsWith('Places ') ? { ...r, run: 'idle', failure: null } : r)) }) }

  /** Ask your relays about the zip's addresses not already in your workshop, for the key signed in now. */
  const checkRelays = async (): Promise<Pick<ShardImportState, 'published' | 'remote' | 'checkedFor'>> => {
    const me = useCyberspace.getState().identity.pubkey
    if (!me) return { published: [], remote: 'unknown', checkedFor: '' }
    const fresh = get().rows.filter((r) => r.read === 'ok' && !useWorkshop.getState().shards.some((x) => x.id === r.id)).map((r) => r.id)
    if (!fresh.length) return { published: [], remote: 'checked', checkedFor: me }
    set({ remote: 'checking' })
    const found = await publishedAt(me, fresh).catch(() => null)
    return found ? { published: [...found], remote: 'checked', checkedFor: me } : { published: [], remote: 'unknown', checkedFor: me }
  }

  /** Storage refused the shard in hand: it is not published, and the run stops. */
  const refused = (key: string): void => {
    const why = saveFailure() ?? 'Workshop storage is full'
    patch(key, { run: 'failed', failure: why })
    set({ stall: `${why}.` })
  }

  /** A run over the picked rows not yet done; with `only`, over those rows alone (a kept row's press, OVERWRITE n KEPT). */
  const run = async (only?: ReadonlySet<string>): Promise<void> => {
    const g = generation
    flush()
    // Checked for another key (an account switched while the list was open): ask again for this one.
    if (get().publish && useCyberspace.getState().identity.pubkey && get().checkedFor !== useCyberspace.getState().identity.pubkey) {
      set({ phase: 'running', ran: true, stall: null })
      const again = await checkRelays()
      if (g !== generation) return
      set(again)
      // STOP while asking: nothing has started, so the run ends here.
      if (get().stopAsked) { set({ phase: 'done', stopAsked: false }); return }
    }
    const me = useCyberspace.getState().identity.pubkey
    const publish = get().publish && !!me
    const mode = get().dupMode
    // This run's own STOP: a send from an earlier run that answers late can never take it away.
    let stop = (): void => {}
    const stopped = new Promise<void>((resolve) => { stop = resolve })
    const mineRun = { stopped, stop }
    current = mineRun
    // Matched again now: what is yours may have changed since the list was read.
    const dups = dupsFor(get().rows, get().kits, get().published)
    // Kit-internal references point at the importer's own pieces (lib/shardZip resolveRefs),
    // and only at pieces that will exist: yours, published by you, or coming in now at their own id.
    const targets = refTargets(get().rows)
    const blocked = plannedBlocks(get().rows, dups, mode, get().published, useWorkshop.getState().shards.map((x) => x.id))
    const remote = get().remote
    set({ phase: 'running', ran: true, stopAsked: false, stall: null, dups })
    const halted = (): boolean => g !== generation || get().stopAsked
    const pause = (ms: number): Promise<void> => Promise.race([sleep(ms), stopped])
    let inHand: string | null = null
    let sent = 0
    /** Shards handed to the signer this run (PUBLISH_MAX_RUN). */
    let asked = 0
    /** When STOP's grace runs out: the saves and the folders' filing share it. */
    let graceEnd: number | null = null
    /** When a save last settled, for what counts as storage gone silent. */
    let lastProgress = 0
    /** Rows added whose save has not committed yet, each with what settles it. */
    const unsaved = new Map<string, { since: number; settled: Promise<boolean> }>()
    /** Storage refused a save: nothing more comes in. */
    let refusedSave = false
    /** A row's save, followed: DONE once committed (unless it still has to be published), failed when storage refused it. */
    const track = (key: string, saved: Promise<boolean>, thenDone: boolean): Promise<boolean> => {
      const settled = saved.catch(() => false).then((ok) => {
        unsaved.delete(key)
        lastProgress = Date.now()
        // A save left from a run that ended says nothing about the run going now (a RETRY).
        if (g !== generation || (current !== null && current !== mineRun)) return ok
        const r = row(key)
        if (ok) {
          // A row the run gave up waiting on is DONE once its save lands after all.
          if (thenDone && r && (r.run === 'working' || (r.run === 'failed' && r.failure === NOT_SAVED))) patch(key, { run: 'done', failure: null })
        } else if (!refusedSave) {
          refusedSave = true
          refused(key)
        } else if (r && r.run === 'working') {
          patch(key, { run: 'failed', failure: saveFailure() ?? 'Workshop storage is full' })
        }
        return ok
      })
      unsaved.set(key, { since: Date.now(), settled })
      return settled
    }
    /**
     * Wait for saves: every one when `all`, otherwise until fewer than
     * UNSAVED_MAX are waiting. Never past STOP's grace, nor past
     * timing.saveStallMs from the oldest: 'silent' then, and the run pauses.
     */
    const waitSaves = async (all: boolean): Promise<'ok' | 'silent' | 'stopped'> => {
      while (unsaved.size > 0 && (all || unsaved.size >= UNSAVED_MAX)) {
        if (halted()) {
          // One grace for everything STOP waits on (graceEnd, set at the first wait after STOP).
          graceEnd ??= Date.now() + timing.stopGraceMs
          await Promise.race([Promise.all([...unsaved.values()].map((u) => u.settled)), sleep(Math.max(0, graceEnd - Date.now()))])
          return unsaved.size ? 'stopped' : 'ok'
        }
        // Silent: nothing settled for saveStallMs (a slow disk still settling one batch after another is not silent).
        const oldest = Math.min(...[...unsaved.values()].map((u) => u.since))
        const left = Math.max(oldest, lastProgress) + timing.saveStallMs - Date.now()
        if (left <= 0) return 'silent'
        await Promise.race([...[...unsaved.values()].map((u) => u.settled), sleep(left), stopped])
      }
      return 'ok'
    }
    // Broadcasts held either way; relaxed durability only when no save gates a publish.
    const endBulk = bulkWrites({ relaxed: !publish })
    let sliceFrom = performance.now()
    try {
      // The filing waits for the folders to be read: filed against a tree not
      // read yet, a shard could land beside folders it cannot see. Not read
      // at all, nothing is filed this run (a later import files what is still
      // at the top).
      let folders = folderApi()
      if (folders?.ready) {
        const ok = await Promise.race([folders.ready().catch(() => false), stopped.then(() => false)])
        if (g !== generation) return
        if (!ok) folders = null
      }
      const made = new Map<string, string | null>()
      let silent = 0
      let inBatch = 0
      for (const { key } of get().rows) {
        // A press on kept rows runs those rows alone: never a retry of others that failed or wait.
        if (only && !only.has(key)) continue
        if (halted() || refusedSave) break
        // Too many still unsaved: wait for storage before adding more.
        const waited = await waitSaves(false)
        if (g !== generation) return
        if (waited === 'silent') { set({ stall: STORAGE_SILENT }); break }
        // A breath every SLICE_MS of work, or IMPORT_BATCH rows, whatever the rows do: the list paints and STOP is heard.
        if (performance.now() - sliceFrom >= SLICE_MS || inBatch >= IMPORT_BATCH) { flush(); await sleep(0); sliceFrom = performance.now(); inBatch = 0; if (g !== generation) return }
        if (halted() || refusedSave) break
        const r = row(key)
        if (!r || !r.picked || r.read !== 'ok' || !r.shard || r.run === 'done' || r.run === 'skipped') continue
        inBatch++
        // Enough for one go of your signer: the rest waits for IMPORT (or RETRY), as it does after STOP.
        // Only a row that would really be sent pauses the run: one the run skips or blocks needs no press.
        if (publish && asked >= PUBLISH_MAX_RUN && (r.shardId !== null || (!blocked.has(key) && dupAction(dups[key] ?? null, mode).act !== 'skip'))) { set({ stall: PUBLISH_PAUSED }); break }
        inHand = key
        patch(key, { run: 'working', failure: null })
        // A key change mid-run would sign with one key what references name another.
        if (useCyberspace.getState().identity.pubkey !== me) { patch(key, { run: 'idle' }); set({ stall: 'Your key changed.' }); inHand = null; break }
        const ws = useWorkshop.getState()
        // Made once: a retry publishes the shard the first try made.
        let id = r.shardId && ws.shards.some((s) => s.id === r.shardId) ? r.shardId : null
        // Reused: it must be in storage before it goes out (a first try may have been refused).
        if (id) {
          const saved = await Promise.race([track(key, ws.saveNow(), !publish), stopped.then(() => null), sleep(timing.saveStallMs).then(() => undefined)])
          if (g !== generation) return
          if (saved === false) { inHand = null; break }
          if (saved !== true) { patch(key, { run: 'failed', failure: NOT_SAVED }); if (saved === undefined) set({ stall: STORAGE_SILENT }); inHand = null; break }
          if (!publish) { inHand = null; continue }
        }
        if (!id) {
          const missing = blocked.get(key)
          // Left out, not failed: a retry cannot help, a change of picks or answer can (setDupMode, toggle).
          if (missing) { patch(key, { run: 'skipped', failure: `Places ${missing}, which is not coming in` }); inHand = null; continue }
          // Only a piece placing others needs your key, to name yours.
          if (!me && hasPlaceholders(r.shard.refs)) { patch(key, { run: 'failed', failure: 'Log in first' }); inHand = null; continue }
          const model: ShardModel = r.shard.refs && me ? { ...r.shard, refs: resolveRefs(r.shard.refs, targets, me) } : r.shard
          const dup = dups[key] ?? null
          // A kept row's press: the kit's version as a copy, or over yours (take).
          const action = r.take === 'copy' ? { act: 'copy' as const } : r.take === 'overwrite' && dup?.in === 'same' ? { act: 'update' as const, id: dup.id } : dupAction(dup, mode)
          let outcome: ImportRow['outcome'] = action.act === 'new' ? (action.copyName ? 'copy' : 'new') : action.act === 'skip' ? null : action.act
          let keptWhy: ImportRow['kept'] = null
          /** Left as it is with your edits: nothing of it is sent. */
          let unsent = false
          if (action.act === 'skip') {
            // Yours already, at the top (its folder lost, or filed before folders): it goes in the kit's folder.
            if (dup?.in === 'same') refileLoose(folders, dup.id, r.folder, made)
            patch(key, { run: 'skipped', failure: dups[key]?.in === 'zip' ? `Same name in this ${get().noun}` : 'In your shards' }); inHand = null; continue
          }
          // What this import is, so the shard it makes knows what it last received (lib/importKeep.ts).
          const from = importPrint(model)
          let saved: Promise<boolean>
          if (action.act === 'update') {
            // Gone since the list was matched: replaceShard would say 'missing'.
            const local = ws.shards.find((s) => s.id === action.id)
            if (!local) { patch(key, { run: 'failed', failure: 'Its namesake is gone' }); inHand = null; continue }
            // Your edits since its last import are kept: only a shard as an import left it is replaced (arkinox, 2026-11-30). OVERWRITE is the press that says otherwise.
            const verdict = r.take === 'overwrite' ? { act: 'apply' as const } : updateVerdict(local, from, () => updatedShard(local, model).next)
            if (verdict.act === 'apply') {
              // Groups are local to this workshop: one the new version cannot hold goes, and the row says so.
              saved = ws.replaceShard(action.id, model, ({ kept, dropped }) => { if (dropped > 0) patch(key, { groupsNote: `Groups: ${kept} kept, ${dropped} dropped` }) }, from).then((res) => res === 'saved')
            } else {
              // Left as it is, and DONE once it is in storage. One imported before marks existed and found UP TO DATE gets its mark now, so the next UPDATE can tell.
              const mark = lastImportOf(local)
              saved = verdict.act === 'current' && !mark ? ws.markImported(action.id, from) : ws.saveNow()
              outcome = verdict.act
              keptWhy = verdict.act === 'kept' ? (verdict.tracked ? 'edited' : 'untracked') : null
              // PUBLISH sends the kit's version only: yours, edited, is yours to publish from the bench.
              unsent = verdict.act === 'kept' || (!!mark && importPrint(local) !== mark.local)
            }
            id = action.id
            // An update keeps the folder you put it in; one at the top goes in the kit's.
            refileLoose(folders, id, r.folder, made)
          } else {
            const fresh = action.act === 'copy'
            // A new address goes out only once your relays said nothing of yours is there.
            if (!fresh && publish && (remote !== 'checked' || get().checkedFor !== me)) { patch(key, { run: 'failed', failure: 'Could not check this address on your relays' }); inHand = null; continue }
            const added = ws.addShard(newShardOf(r, model), fresh || action.copyName ? copyName(r.name) : r.name, fresh ? undefined : r.id, from)
            if (!added) { patch(key, { run: 'failed', failure: 'Its id is taken' }); inHand = null; continue }
            id = added.id
            saved = added.saved
            // An update keeps the folder it is in; a new shard goes in its own. A kept row's COPY goes beside yours
            // when you filed yours in a folder, otherwise in the kit's.
            const yours = r.take === 'copy' && dup?.in === 'same' && folders?.folderPathOf ? folders.folderPathOf(dup.id) : []
            placeInFolders(folders, [{ shardId: id, folder: yours.length ? yours : r.folder }], made)
          }
          // A kept row keeps no shard of its own, so a press (take) later still decides afresh.
          patch(key, { shardId: outcome === 'kept' ? null : id, outcome, kept: keptWhy })
          const settled = track(key, saved, !publish || unsent)
          // PUBLISH off (or nothing to send): on to the next shard while this one is written (the
          // loop's top lets the page paint every SLICE_MS, not every shard).
          if (!publish || unsent) { inHand = null; continue }
          // Nothing goes out that a reload would lose here: saved means committed (store/workshopStorage.ts).
          const ok = await Promise.race([settled, stopped.then(() => null), sleep(timing.saveStallMs).then(() => undefined)])
          if (g !== generation) return
          if (ok === false) { inHand = null; break }
          if (ok !== true) { patch(key, { run: 'failed', failure: NOT_SAVED }); if (ok === undefined) set({ stall: STORAGE_SILENT }); inHand = null; break }
        }
        const shard = useWorkshop.getState().shards.find((s) => s.id === id)
        if (!shard) { patch(key, { run: 'failed', failure: 'Gone from your shards' }); inHand = null; continue }
        // Sent already, this very version (a send that timed out here and landed anyway).
        if (publishState(usePublished.getState().ledger[shard.id], shardFingerprint(shard), me) === 'published') { patch(key, { run: 'done' }); inHand = null; continue }
        asked++
        flush()
        let outcome = await sendWithin(shard, stopped)
        // In the relay's own words: relay.onosendai.tech says "Rate limit exceeded for category: ...", not NIP-01's "rate-limited:".
        for (let tries = 1; !outcome.ok && isRateLimited(outcome.detail) && tries < RATE_TRIES; tries++) {
          if (halted()) break
          await pause(timing.rateBackoffMs * tries)
          if (halted()) break
          outcome = await sendWithin(shard, stopped)
        }
        if (g !== generation) return
        inHand = null
        if (outcome.ok) { sent++; silent = 0; patch(key, { run: 'done' }) } else {
          patch(key, { run: 'failed', failure: outcome.detail })
          silent = 'late' in outcome && outcome.late ? silent + 1 : 0
          if (silent >= STALL_AFTER) { set({ stall: 'Your signer is not answering.' }); break }
        }
        await pause(timing.gapMs)
      }
    } catch (e) {
      // Whatever went wrong, the row in hand says so and the modal can be closed.
      if (inHand && g === generation) patch(inHand, { run: 'failed', failure: e instanceof Error ? e.message : String(e) })
    } finally {
      // What was added is saved before DONE shows: within STOP's grace when
      // stopped, or until storage has been silent too long. A row still
      // waiting says so, and turns DONE if its save lands after all.
      try {
        const waited = await waitSaves(true)
        if (g === generation) {
          if (waited === 'silent') set({ stall: STORAGE_SILENT })
          for (const key of unsaved.keys()) if (row(key)?.run === 'working') patch(key, { run: 'failed', failure: NOT_SAVED })
        }
      } catch { /* the rows say what they can */ }
      endBulk()
      if (g === generation) flush()
      if (current === mineRun) current = null
      // The folders' filing, saved before DONE shows; never waited on past a few seconds, nor past STOP's grace.
      try {
        const flush = folderApi()?.flush
        if (flush) await Promise.race([flush().catch(() => undefined), sleep(halted() ? Math.max(0, (graceEnd ??= Date.now() + timing.stopGraceMs) - Date.now()) : 5000)])
      } catch { /* the filing is the folders store's to report */ }
      if (g === generation) {
        if (sent > 0) refreshFeed()
        flush()
        set({ phase: 'done', stopAsked: false })
      }
    }
  }

  /** A zip's (or loose files') plan read row by row into shards, then checked against your relays and put up for review. */
  const readAll = async (g: number, plan: ZipPlan, entries: ZipEntry[], read: (entry: ZipEntry, cap: number) => Uint8Array): Promise<void> => {
    const noun = get().noun
    zip = { noun, read, entries: new Map(entries.map((e) => [String(e.index), e])), companions: plan.companions, budget: Math.max(0, ZIP_MAX_TOTAL_BYTES - plan.total) }
    const rows: ImportRow[] = plan.rows.map((p) => ({
      ...p, read: p.error ? 'error' : 'waiting', shard: null, picture: null, note: null, picked: !p.error, run: 'idle', shardId: null, outcome: null, kept: null, take: null, failure: null, groupsNote: null,
    }))
    // Past the limit: refused whole, since a part of a kit would place pieces left behind.
    if (plan.over > 0) {
      zip = null
      const n = plan.rows.length + plan.over
      set({ error: `${noun === 'zip' ? 'That zip holds' : 'Those files hold'} ${n.toLocaleString('en-US')} shards. Import reads up to ${ZIP_MAX_SHARDS.toLocaleString('en-US')}.`, skipped: plan.skipped, phase: 'review' })
      return
    }
    if (rows.length === 0) set({ error: `No shard files in that ${noun}.` })
    set({ rows, skipped: plan.skipped, kits: plan.kits, phase: 'reading' })
    let sliceFrom = performance.now()
    let inBatch = 0
    for (const { key } of rows) {
      if (g !== generation) return
      const r = row(key)
      if (!r || r.read !== 'waiting') continue
      patch(key, { read: 'reading' })
      const res = await readRow(r)
      if (g !== generation) return
      if ('error' in res) patch(key, { read: 'error', error: res.error, picked: false })
      else patch(key, { read: 'ok', shard: res.shard, picture: res.picture, note: res.note })
      // A breath every SLICE_MS, or IMPORT_BATCH files: the list paints as it fills, once a breath rather than once a file.
      if (++inBatch >= IMPORT_BATCH || performance.now() - sliceFrom >= SLICE_MS) {
        flush()
        await sleep(0)
        if (g !== generation) return
        sliceFrom = performance.now()
        inBatch = 0
      }
    }
    if (g !== generation) return
    flush()
    zip = null
    // What your relays already hold at these addresses (another device, or another kit with this folder name).
    const { published, remote, checkedFor } = await checkRelays()
    if (g !== generation) return
    // A reference to a piece of the kit that will not exist would draw as a placeholder.
    const targets = refTargets(get().rows)
    const ok = get().rows.filter((r) => r.read === 'ok')
    const blocked = blockedRows(ok.map((r) => ({ key: r.key, id: r.id, refs: r.shard?.refs })), targets, new Set([...useWorkshop.getState().shards.map((x) => x.id), ...published]), new Set(ok.map((r) => r.id)))
    for (const [key, missing] of blocked) patch(key, { read: 'error', error: `Places ${missing}, not in this ${noun}`, picked: false })
    flush()
    set({ phase: 'review', published, remote, checkedFor, dups: dupsFor(get().rows, get().kits, published) })
  }

  return {
    ...blank,

    openZip: async (file) => {
      if (get().phase === 'running') return
      const g = ++generation
      zip = null
      forget()
      // PUBLISH starts off on every import, whatever the last one used
      // (arkinox, 2026-10-24: "I accidentally published part of the kit
      // because the import has 'publish' ON by default").
      set({ ...blank, open: true, fileName: file.name, foldersOn: !!folderApi() })
      if (file.size > ZIP_MAX_BYTES) { set({ error: `That zip is ${Math.round(file.size / 1048576)} MB. Import reads zips of up to ${ZIP_MAX_BYTES / 1048576} MB.`, phase: 'review' }); return }
      const waiting = notLoaded()
      if (waiting) { set({ error: waiting, phase: 'review' }); return }
      let bytes: Uint8Array
      try { bytes = new Uint8Array(await file.arrayBuffer()) } catch { if (g === generation) set({ error: 'That zip could not be opened.', phase: 'review' }); return }
      if (g !== generation) return
      let entries: ZipEntry[]
      try { entries = listZip(bytes, ZIP_MAX_ENTRIES) } catch (e) {
        set({ error: e instanceof ZipError ? e.message : 'That zip could not be read.', phase: 'review' })
        return
      }
      const plan = planZip(entries, file.name)
      await readAll(g, plan, entries, (e, cap) => readEntry(bytes, e, cap))
    },

    openFiles: async (list) => {
      if (get().phase === 'running') return
      const g = ++generation
      zip = null
      forget()
      const files = [...list]
      set({ ...blank, open: true, noun: 'import', fileName: files.length === 1 ? files[0].name : `${files.length} files`, foldersOn: !!folderApi() })
      const waiting = notLoaded()
      if (waiting) { set({ error: waiting, phase: 'review' }); return }
      // Everything picked is read at once, so all of it under a zip's own ceiling.
      const total = files.reduce((t, f) => t + f.size, 0)
      if (total > ZIP_MAX_BYTES) { set({ error: `Those files are ${Math.round(total / 1048576)} MB. Import reads up to ${ZIP_MAX_BYTES / 1048576} MB at once.`, phase: 'review' }); return }
      let loose: Uint8Array[]
      try { loose = await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer()))) } catch { if (g === generation) set({ error: 'Those files could not be opened.', phase: 'review' }); return }
      if (g !== generation) return
      // Each a file at the top of the zip, named for what it holds before the zip's plan reads the names (looseName).
      const entries: ZipEntry[] = files.map((f, index) => ({
        index, name: looseName(f.name, isJsonFile(f) || (isUnknownFile(f) && opensLikeJson(loose[index].subarray(0, SNIFF_BYTES))) ? jsonKind(text.decode(loose[index])) : null), dir: false, method: 0, encrypted: false,
        compressedSize: f.size, size: loose[index].length, offset: 0, crc: 0,
      }))
      const plan = planZip(entries, LOOSE_ZIP)
      await readAll(g, plan, entries, (e, cap) => {
        if (e.size > cap) throw new ZipError('It is too large.')
        return loose[e.index]
      })
    },

    toggle: (key) => {
      if (get().phase === 'running') return
      const r = row(key)
      // A kept row can be unticked too: OVERWRITE n KEPT leaves it as it is.
      if (r && r.read !== 'error' && (r.run !== 'done' || r.outcome === 'kept')) patch(key, { picked: !r.picked })
      unskip()
    },

    pickAll: (on) => {
      if (get().phase === 'running') return
      flush()
      set({ rows: get().rows.map((r) => (r.read === 'error' || (r.run === 'done' && r.outcome !== 'kept') ? r : { ...r, picked: on })) })
      unskip()
    },

    setDupMode: (mode) => {
      if (get().phase === 'running' || mode === get().dupMode) return
      // A row a name left out is a candidate again under the new answer.
      flush()
      set({ dupMode: mode, rows: get().rows.map((r) => (r.run === 'skipped' ? { ...r, run: 'idle', failure: null } : r)) })
    },
    setPublish: (on) => { if (get().phase !== 'running') set({ publish: on }) },

    start: async () => {
      const { phase } = get()
      if (phase !== 'review' && phase !== 'done') return
      // The look a move takes, before the first shard is added: a deploy that refuses this tab's saves starts nothing.
      if (!(await maySave())) { set({ error: SAVE_BLOCKED_MESSAGE }); return }
      await run()
    },

    stop: () => {
      if (get().phase !== 'running') return
      set({ stopAsked: true })
      current?.stop()
    },

    retry: async () => {
      if (get().phase !== 'done') return
      if (!(await maySave())) { set({ error: SAVE_BLOCKED_MESSAGE }); return }
      // Only what failed, and anything the stop left untouched.
      flush()
      set({ rows: get().rows.map((r) => (r.run === 'failed' ? { ...r, run: 'idle', failure: null } : r)) })
      await run()
    },

    take: async (key, how) => {
      // One press at a time: taps while one is starting (maySave answers later) never start a second run of the row.
      if (pressing) return
      const { phase } = get()
      if (phase !== 'review' && phase !== 'done') return
      const r = row(key)
      if (!r || r.outcome !== 'kept' || r.run !== 'done') return
      pressing = true
      try {
        if (!(await maySave())) { set({ error: SAVE_BLOCKED_MESSAGE }); return }
        if (get().phase !== phase) return
        patch(key, { take: how, run: 'idle', picked: true, outcome: null, kept: null, failure: null, groupsNote: null })
        await run(new Set([key]))
      } finally { pressing = false }
    },

    overwriteKept: async () => {
      if (pressing || get().phase !== 'done') return
      flush()
      const keys = keptPicked(get().rows).map((r) => r.key)
      if (!keys.length) return
      pressing = true
      try {
        if (!(await maySave())) { set({ error: SAVE_BLOCKED_MESSAGE }); return }
        if (get().phase !== 'done') return
        for (const key of keys) patch(key, { take: 'overwrite', run: 'idle', outcome: null, kept: null, failure: null, groupsNote: null })
        await run(new Set(keys))
      } finally { pressing = false }
    },

    close: () => {
      if (get().phase === 'running') return
      generation++
      zip = null
      forget()
      set({ ...blank })
    },
  }
})
