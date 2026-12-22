/**
 * foundCache.ts: what makes a find survive a relay that stops answering.
 *
 * A scan opens a bag with a region key and draws what is inside. Until now
 * that lived only in memory, so after a reload the finds came back only if a
 * relay answered again: a relay that went quiet or started asking to sign in
 * took them off the screen (arkinox, 2026-10-13). Every bag that opens now
 * goes to IndexedDB (lib/foundDb.ts) as it came from the relay, signed, with
 * its region key and whatever its references resolved to, and on the next
 * load it is opened again from there, before any relay is asked.
 *
 * Opened again, not shown again: a stored row is held to the same standard
 * as a fresh find. The bag's signature is checked, its contents are
 * decrypted with the stored key and every item inside verified by unbag, and
 * a reference resolves only to the stored event it named, verified. A row
 * that fails any of it is dropped, never drawn.
 *
 * The pure half is here and tested on its own; store/useFound.ts owns the
 * database, the identity and the budget. The discovery paths call
 * unbagRemembered in place of unbag, and the store registers where a bag
 * that opened goes (setFoundSink), so this file imports no store.
 */

import { forgetSealedLooks } from './looks'
import { verifyOnce } from './verifiedSigs'
import { precheck } from './sigCheck'
import { forgetSealedItems } from './sealed'
import { BagLeftOut, BagUnreadable, HIDDEN_KIND, ciphertextOf, entryKey, forgetParsedObjects, genuine, likeBefore, newerOf, unbag, type Hidden, type Opening, type Reference, type RegionOrigin, type ResolveReference } from './hidden'
import { Arrivals } from './arrivals'
import { forgetPlaceRoom, giveBack, openHere, stillHeld, worthReading, type Turn } from './placeRoom'
import { signalRescan } from './rescanSignal'
import { bytesToHex, hexToBytes } from './events'
import type { NostrEvent } from './events'
import type { FoundBag, FoundOrigin } from './foundDb'
import { bytesOf } from './secrets/budget'

/**
 * The most the found bags of one identity may take. A bag is a few hundred
 * bytes to a few kilobytes, a referenced object up to the 64 KB a relay
 * takes, so this is thousands of finds; past it the oldest seen go first.
 */
export const FOUND_BUDGET_BYTES = 50 * 1024 * 1024

/**
 * The signature check on a fresh copy of the event's fields. nostr-tools
 * remembers a verification on the event object itself, under a symbol that an
 * object spread carries along, so an event edited after it was once verified
 * would pass on the memory alone. A row read back from IndexedDB has no
 * symbol, but nothing here should depend on how a row arrived.
 *
 * Through lib/verifiedSigs verifyOnce, which never trusts that symbol either
 * (a copy carries none): a signature this page already checked against this
 * id passes when the copy's fields are those that hashed to it, or hash to it
 * again, and any other is checked in full. So a row whose events openRow had
 * checked ahead in the worker (precheck) is compared here, not checked with
 * Schnorr on the main thread: every stored bag was, at every load, its outer
 * event and each reference twice (perf findings of 2026-12-06, yield:found).
 */
export function verifiedFresh(e: NostrEvent): boolean {
  if (!e || typeof e !== 'object') return false
  const { id, pubkey, created_at, kind, tags, content, sig } = e
  try { return verifyOnce({ id, pubkey, created_at, kind, tags, content, sig }) } catch { return false }
}

/** A bag's lookup id, its `d` tag. */
export function lookupOf(outer: Pick<NostrEvent, 'tags'>): string | null {
  return outer.tags.find((t) => t[0] === 'd')?.[1] ?? null
}

/** The row for a bag: one per bag address per identity, so a newer version replaces it. */
export function rowKeyOf(owner: string, outer: Pick<NostrEvent, 'pubkey' | 'tags'>): string | null {
  const d = lookupOf(outer)
  return d === null ? null : `${owner}/${outer.pubkey}:${d}`
}

/** Whether `a` is the version to keep over `b`: newer, and on a tie the larger id, so every device keeps the same one. */
export function keepsOver(a: Pick<NostrEvent, 'created_at' | 'id'>, b: Pick<NostrEvent, 'created_at' | 'id'>): boolean {
  return a.created_at !== b.created_at ? a.created_at > b.created_at : a.id > b.id
}

function originOut(o: RegionOrigin | undefined): FoundOrigin | undefined {
  return o ? { at: { x: String(o.at.x), y: String(o.at.y), z: String(o.at.z) }, plane: o.plane as 0 | 1 } : undefined
}

function originIn(o: FoundOrigin | undefined): RegionOrigin | undefined {
  if (!o) return undefined
  try { return { at: { x: BigInt(o.at.x), y: BigInt(o.at.y), z: BigInt(o.at.z) }, plane: o.plane } } catch { return undefined }
}

/** Where a row's bag was read, when it says. */
export const originOf = (row: Pick<FoundBag, 'origin'>): RegionOrigin | undefined => originIn(row.origin)

/** The row for a bag that opened to `items`. */
export function foundRow(owner: string, outer: NostrEvent, keyHex: string, items: Hidden[], refs: Record<string, NostrEvent>, height: number | undefined, origin: RegionOrigin | undefined, seenAt: number, watched = false): FoundBag | null {
  const rowKey = rowKeyOf(owner, outer)
  if (!rowKey) return null
  return { rowKey, owner, outer, keyHex, ...(height !== undefined ? { height } : {}), ...(origin ? { origin: originOut(origin) } : {}), refs, itemIds: items.map((h) => h.eventId), seenAt, ...(watched ? { watched: true as const } : {}) }
}

/**
 * Open a stored row again, as a fresh find is opened: null when it no longer
 * holds up (a bag that is not one, a signature that fails, a key that no
 * longer opens it, nothing inside that verifies), and the row is then dropped.
 * Throws BagLeftOut for one there is no room for in its place now: the row stays.
 */
export async function openRow(row: FoundBag, open: typeof unbag = unbag, turn?: Turn): Promise<Hidden[] | null> {
  const { outer } = row
  if (!outer || outer.kind !== HIDDEN_KIND) return null
  // The bag and the events stored for its references, checked ahead in the
  // kept worker: what holds is compared below, and what does not is checked
  // and refused below as before.
  await precheck([outer, ...new Set(Object.values(row.refs ?? {}))])
  if (!verifiedFresh(outer)) return null
  if (rowKeyOf(row.owner, outer) !== row.rowKey) return null
  if (!/^[0-9a-f]{64}$/.test(row.keyHex)) return null
  // A reference opens only to the event stored for it, which unbag checks
  // names the reference and opens with this bag's key; checked here too, so
  // a tampered object never reaches it.
  const resolve: ResolveReference = async (ref: Reference) => {
    const ev = row.refs[entryKey(ref)]
    return ev && verifiedFresh(ev) ? ev : null
  }
  let items: Hidden[]
  try {
    items = await open(outer, hexToBytes(row.keyHex), resolve, originOf(row), row.height, turn && { references: 0, turn })
  } catch (e) {
    if (e instanceof BagLeftOut) throw e
    return null
  }
  return items.length > 0 ? items : null
}

/** The deletion requests (kind 5, NIP-09) whose signatures hold: checked once, then matched against any number of bags (deletedAmong). */
export function validDeletions(deletions: readonly NostrEvent[]): NostrEvent[] {
  return deletions.filter((d) => d.kind === 5 && verifiedFresh(d))
}

/**
 * Whether one of these deletions (already through validDeletions) removes
 * this bag: signed by the bag's own author, naming it by id, or by its
 * address at a time no earlier than this version. Anyone else's deletion is
 * ignored. The one rule for the found cache and for a scan (bagVersions.ts).
 */
export function deletedAmong(outer: Pick<NostrEvent, 'id' | 'pubkey' | 'created_at' | 'tags'>, valid: readonly NostrEvent[]): boolean {
  const address = `${HIDDEN_KIND}:${outer.pubkey}:${lookupOf(outer) ?? ''}`
  return valid.some((d) => d.pubkey === outer.pubkey && d.tags.some((t) =>
    (t[0] === 'e' && t[1] === outer.id) || (t[0] === 'a' && t[1] === address && d.created_at >= outer.created_at)))
}

/**
 * The rows a set of deletion requests removes (deletedAmong). A relay that
 * simply does not send the bag removes nothing: silence removes nothing.
 */
export function deletedRows(rows: FoundBag[], deletions: NostrEvent[]): string[] {
  const valid = validDeletions(deletions)
  return rows.filter((row) => deletedAmong(row.outer, valid)).map((row) => row.rowKey)
}

/**
 * What a row takes in storage. An object placed many times is under each of
 * its entries (entryKey), as every version of the app reads it, and is one
 * event all the same: the database keeps it once, and it is counted once.
 */
export function rowBytes(row: FoundBag): number {
  let n = bytesOf({ ...row, refs: Object.keys(row.refs) })
  for (const ev of new Set(Object.values(row.refs))) n += bytesOf(ev)
  return n
}

/**
 * Which rows to evict to bring the total under `budget`: the oldest seen
 * first, never one `exempt` keeps (something starred, something held), and
 * your own bags after everyone else's.
 */
export function toEvict(rows: FoundBag[], budget: number, exempt: (row: FoundBag) => boolean): string[] {
  let total = 0
  for (const r of rows) total += rowBytes(r)
  if (total <= budget) return []
  const out: string[] = []
  for (const r of [...rows].filter((x) => !exempt(x)).sort((a, b) => Number(a.outer.pubkey === a.owner) - Number(b.outer.pubkey === b.owner) || a.seenAt - b.seenAt || (a.rowKey < b.rowKey ? -1 : 1))) {
    if (total <= budget) break
    total -= rowBytes(r)
    out.push(r.rowKey)
  }
  return out
}

/** Where a bag that opened goes (`partly`: something in it was left out for want of room, lib/placeRoom.ts): set by store/useFound.ts, and nothing until it is. */
export type FoundSink = (outer: NostrEvent, keyHex: string, items: Hidden[], refs: Record<string, NostrEvent>, height: number | undefined, origin: RegionOrigin | undefined, watched: boolean, partly: boolean) => void
let sink: FoundSink | null = null
export function setFoundSink(fn: FoundSink | null): void { sink = fn }

/**
 * Where deletions a scan was told of go: set by store/useFound.ts, which
 * takes out of storage every kept bag they confirm deleted (deletedAmong), so
 * a bag its author retracted is not opened again from storage and drawn for a
 * moment after the next load. Nothing else leaves: silence removes nothing.
 */
export type DeletionSink = (deletions: readonly NostrEvent[]) => void
let deletionSink: DeletionSink | null = null
export function setDeletionSink(fn: DeletionSink | null): void { deletionSink = fn }

/** Deletions (kind 5) a scan was told of, for the kept bags (setDeletionSink). */
export function heardDeletions(deletions: readonly NostrEvent[]): void {
  if (deletions.length === 0) return
  // What a deleted bag took in its place is free again (lib/placeRoom.ts).
  const valid = validDeletions(deletions)
  if (valid.length > 0) giveBack((b) => deletedAmong(b, valid))
  if (!deletionSink) return
  try { deletionSink(deletions) } catch { /* a cache that fails never fails a scan */ }
}

/**
 * unbag, with the events its references resolved to, those it took in, so
 * the row can be opened again later without asking anyone for them. Nothing
 * is kept yet: rememberBag does that.
 */
export async function unbagRecording(outer: NostrEvent, regionKey: Uint8Array, resolve?: ResolveReference, origin?: RegionOrigin, height?: number, seen?: Opening): Promise<{ items: Hidden[]; refs: Record<string, NostrEvent>; partly: boolean }> {
  const said: Opening = seen ?? { references: 0 }
  const items = await unbag(outer, regionKey, resolve, origin, height, said)
  const refs = said.taken ?? {}
  // Handed on, not held by whoever keeps `seen`.
  delete said.taken
  return { items, refs, partly: !!said.left }
}

/**
 * Keep a bag that opened to `items`: at once for a scan (unbagRemembered),
 * and for Cyberspace TV only once it shows the bag, since TV opens bags
 * ahead of the moment on tape that shows them (lib/tv/scan.ts).
 */
export function rememberBag(outer: NostrEvent, regionKey: Uint8Array, items: Hidden[], refs: Record<string, NostrEvent>, height: number | undefined, origin: RegionOrigin | undefined, watched = false, partly = false): void {
  if (items.length === 0 || !sink) return
  try { sink(outer, bytesToHex(regionKey), items, refs, height, origin, watched, partly) } catch { /* a cache that fails never fails a find */ }
}

/**
 * What a scan has already opened this session, so the same bag found again
 * is not opened again (arkinox, 2026-10-30: "Perf on windows brave is still
 * really bad", standing in the sewer under block 101's city). A scan runs at
 * every crossing of a cube, which at your head is every hop, every landed
 * WALK segment and every re-anchor of a view, and each one asks the relay
 * for all the bags in the thirteen cubes around you and gets the same ones
 * back. Every one of them was decrypted, every entry inside it verified
 * (a Schnorr check apiece), and every shard parsed again, only for
 * addDiscovered to keep the copy it already had: 300 to 800 ms of main
 * thread a scan among the city's 90 objects (measured on a production
 * build, block 101, 2026-10-30), and the garbage of a fresh parse of all of
 * them.
 *
 * Kept by the exact bag (its id and signature: the id commits to every
 * other field), the key it was opened with, and the height and place it was
 * read at, which are everything unbag reads besides its references. Those are
 * asked for again every time, since an `a` reference opens to the newest
 * version of an object, so a later scan may rightly see an edit (Shard EDIT),
 * and one that could not be fetched may be fetched next time: only when every
 * one comes to what it did before is the bag not opened again (sameAsBefore).
 * Handing back the same items also hands addDiscovered the copy it holds.
 *
 * Bounded by the bags' own size (their sealed contents, which the items are
 * parsed from, and never less than OPENED_MIN_CHARS a bag), least recently
 * opened first out, so this never holds more than a few cities' worth.
 */
export const OPENED_KEPT_CHARS = 8 * 1024 * 1024
let openedBudget = OPENED_KEPT_CHARS
/** `items` null: the bag did not open with that key (lib/hidden.ts BagUnreadable), which is kept too, so it is not decrypted again either. */
const openedBags = new Map<string, OpenedBag>()
interface OpenedBag { items: Hidden[] | null; size: number; from?: Opening }
let openedChars = 0
/** What one bag counts against the budget at least, so even one that opened to nothing is bounded in number. */
export const OPENED_MIN_CHARS = 1024

/** What a bag counts against the budget: its sealed contents and its content, at least OPENED_MIN_CHARS. */
export function openedSize(outer: NostrEvent): number {
  const sealed = ciphertextOf(outer)?.length ?? 0
  const content = typeof outer.content === 'string' ? outer.content.length : 0
  return Math.max(OPENED_MIN_CHARS, sealed + content)
}

function openedKey(outer: NostrEvent, regionKey: Uint8Array, origin: RegionOrigin | undefined, height: number | undefined): string | null {
  if (typeof outer.id !== 'string' || typeof outer.sig !== 'string') return null
  const place = origin ? `${origin.at.x},${origin.at.y},${origin.at.z},${origin.plane}` : '-'
  return `${outer.id}:${outer.sig}:${bytesToHex(regionKey)}:${height ?? '-'}:${place}`
}

function keepOpened(key: string, items: Hidden[] | null, size: number, from?: Opening): void {
  if (size > openedBudget) return
  // Kept again under the same key (two scans that overlapped): counted once.
  const was = openedBags.get(key)
  if (was) { openedBags.delete(key); openedChars -= was.size }
  openedBags.set(key, { items, size, ...(from ? { from } : {}) })
  openedChars += size
  for (const [k, v] of openedBags) {
    if (openedChars <= openedBudget) break
    openedBags.delete(k)
    openedChars -= v.size
  }
}

/**
 * Opens under way, by the same key: a second scan that finds a bag while the
 * first is still opening it (a superseded scan finishing its list, RESCAN ALL
 * beside a scan) waits for that opening instead of decrypting it again.
 */
const opening = new Map<string, { run: Promise<{ items: Hidden[]; refs: Record<string, NostrEvent> }>; seen: Opening }>()

/**
 * Forget every bag a scan opened, and say how many were kept: on a change of
 * identity (store/useFound.ts), and in tests, where `budget` sets the bound
 * (OPENED_KEPT_CHARS by default).
 */
export function forgetOpened(budget: number = OPENED_KEPT_CHARS): number {
  // What references opened to is plaintext of this identity's too, sealed entries' items with it.
  forgetParsedObjects()
  forgetPlaceRoom()
  forgetSealedItems()
  // A chest's sealed looks were opened with this identity's bag keys too (lib/looks.ts).
  forgetSealedLooks()
  const n = openedBags.size
  openedBags.clear()
  opening.clear()
  openedChars = 0
  openedBudget = budget
  return n
}

/**
 * Whether each reference a kept opening asked about comes to the same event
 * as then: the events by entry (entryKey) when so, else null, and the bag is opened again.
 * They may bring what they came to then, and an edit's worth more: past that they are not the same, and what is new is
 * weighed as any reading weighs it.
 */
async function sameAsBefore(from: Opening, resolve: ResolveReference, known: (name: string) => NostrEvent | null): Promise<Record<string, NostrEvent> | null> {
  const refs: Record<string, NostrEvent> = {}
  let same = true
  const arrivals = new Arrivals(likeBefore(from.size ?? 0, from.landed))
  await Promise.all([...(from.events ?? new Map()).entries()].map(async ([name, was]) => {
    const came = was.ask ? await resolve(was.ref, arrivals).catch(() => null) : was.ev
    // A relay that still has an older version says nothing new; another bag here may have met a newer one.
    let ev = came && was.ev ? (came.id !== was.ev.id && !genuine(came) ? was.ev : newerOf(was.ev, came)) : came
    const open = ev && known(name)
    if (ev && open) ev = newerOf(ev, open)
    if (ev?.id !== was.ev?.id || ev?.sig !== was.ev?.sig) same = false
    if (ev) for (const k of was.keys) refs[k] = ev
  }))
  from.landed = Math.max(from.landed ?? 0, arrivals.landed)
  return same && !arrivals.spent ? refs : null
}

/** A bag opened in part says so to the turn it is read in (lib/placeRoom.ts openInTurn), read now or answered from an earlier opening. */
function tellTurn(turn: Turn | undefined, from: Pick<Opening, 'left' | 'heldBack'> | undefined): void {
  if (!turn) return
  turn.partly = !!from?.left
  // A scan that ended before its second turn left the rest to the next one.
  if (from?.heldBack && !turn.again) turn.heldBack = true
}

/** unbag, and the bag kept when it opened. A bag opened before and unchanged, its references too, is not opened again. */
export async function unbagRemembered(outer: NostrEvent, regionKey: Uint8Array, resolve?: ResolveReference, origin?: RegionOrigin, height?: number, turn?: Turn): Promise<Hidden[]> {
  const key = openedKey(outer, regionKey, origin, height)
  const hit = key !== null ? openedBags.get(key) : undefined
  // Nothing it was opened from has changed: with no references, the bag itself says so.
  // One whose room was given to another, or that left something out worth reading for now, is (lib/placeRoom.ts).
  const stands = hit && (hit.items === null || (stillHeld(outer, origin, height) && !(hit.from?.left && (turn?.again || worthReading(outer, origin, height)))))
  const same = stands && (hit.from ? resolve ? await sameAsBefore(hit.from, resolve, openHere(outer, origin, height)) : null : {})
  if (key !== null && hit && same) {
    // The most recently opened goes last, so it is the last to go.
    if (openedBags.get(key) === hit) { openedBags.delete(key); openedBags.set(key, hit) }
    if (hit.items === null) throw new BagUnreadable(outer.id)
    // A part of an object still missing needs telling to ask again (lib/hidden.ts fromReference).
    if (hit.items.some((h) => h.ref && h.shard?.objects)) signalRescan()
    tellTurn(turn, hit.from)
    rememberBag(outer, regionKey, hit.items, same, height, origin, false, !!hit.from?.left)
    return hit.items
  }
  for (let under = key !== null ? opening.get(key) : undefined; under; under = opening.get(key!)) {
    // A second turn is a reading of its own: it waits for a first one, and never takes its answer.
    if (turn?.again && !under.seen.turn?.again) { await under.run.catch(() => undefined); continue }
    try {
      return (await under.run).items
    } finally {
      tellTurn(turn, { left: under.seen.left, heldBack: under.seen.turn?.heldBack })
    }
  }
  // Whether it holds a reference is read from its entries, not from whether
  // the resolver was asked: one opened with no resolver drops its references,
  // and that opening must not stand in for one that could fetch them.
  const seen: Opening = { references: 0, ...(turn ? { turn } : {}), ...(hit?.from?.landed ? { landed: hit.from.landed } : {}) }
  const run = unbagRecording(outer, regionKey, resolve, origin, height, seen)
  const mine = { run, seen }
  if (key !== null) opening.set(key, mine)
  let opened: { items: Hidden[]; refs: Record<string, NostrEvent> }
  try {
    opened = await run
  } catch (err) {
    if (key !== null && err instanceof BagUnreadable) keepOpened(key, null, openedSize(outer))
    throw err
  } finally {
    if (key !== null && opening.get(key) === mine) opening.delete(key)
  }
  const { items, refs } = opened
  if (key !== null && seen.references === 0) keepOpened(key, items, openedSize(outer))
  else if (key !== null && resolve) keepOpened(key, items, openedSize(outer) + (seen.size ?? 0), { ...seen, turn: undefined, heldBack: !!turn?.heldBack })
  rememberBag(outer, regionKey, items, refs, height, origin, false, !!seen.left)
  return items
}
