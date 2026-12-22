/**
 * builderKey.ts - this device's builder key for an identity (DECK-0009 §4).
 *
 * A builder key is a keypair this device makes the first time an identity
 * opens TERRAIN, and keeps in IndexedDB under that identity (the terrain
 * database's meta store, as all local data is per npub: arkinox,
 * 2026-11-19; a switch of identity never deletes it). Its signature goes on
 * this device's block layers and nothing else, so building never asks the
 * player's signer for anything (owner, 2026-11-24). Its secret never leaves
 * the device; like the key this app makes for a new visitor it is kept as
 * it is, with nothing to ask.
 *
 * The player names it with a `builder` tag on the next movement action they
 * sign anyway (lib/terrain/builderTags.ts). Until an action carrying the tag
 * is found on the canonical relay, the tag rides on every movement action,
 * which is harmless (§4.2), and no layer is published. Every named key
 * stays valid until a `builder-retire` tag retires it, and a retired key
 * voids every layer it ever signed (the owner's Blocks design, 2026-11-25).
 *
 * Named once, a key's naming fell behind as the player moved on, and a
 * reader found it only by paging back through their moves (the relay
 * indexes no `builder` tag): the owner's phone key, named on 2026-11-25,
 * lay 37,000 moves back by 2026-12-10, past every page a reader reads, so
 * none of its Cyber City showed to anyone (bug #67). Every naming now carries
 * `["b", "<hex>"]` beside its `builder` tag (builderTags.ts namingTags;
 * cyberspace #142), so a reader finds it with one `#b` filter wherever it
 * lies. A key with no such naming on the relay (named before that tag) is
 * named again, once, on the next move (§4.2, "Naming again":
 * store/terrainShare.ts checkRename decides; here it is owed); a key that has
 * one is never named again for the moves since or a derez. §4.2 lets a
 * writer name a key on any number of actions, and §4.5 keeps the tag out of
 * the chain rules. A key retired here, or on the relay, is never named
 * again: a naming after an `all` would bring the key back (§4.4 rule 3).
 *
 * Retiring this device's key (the bag's RETIRE) owes a `builder-retire`
 * on the next action and makes a new key at once, named on that same action;
 * once named, this device publishes its blocks again under it
 * (store/terrainShare.ts). Beside the retirement rides `["R", "<hex>"]`,
 * the single-letter tag relays index, so a reader finds every retirement of
 * a key with one filter.
 */

import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { request } from '../idb'
import { META } from './terrainDb'
import { BUILDER_RETIRE_TAG, BUILDER_TAG, RETIRE_INDEX_TAG, namingTags, onActionSigned, owedBuilderTagsFrom } from './builderTags'

/** How many signed actions carrying a tag are remembered while waiting for one to reach the relay. */
export const CANDIDATES_KEPT = 32

/** A re-naming signed but not yet found on the relay is owed again only after this long (ms): at most one a period, never a loop. */
export const RENAME_RETRY_MS = 10 * 60_000
/**
 * How long after the relay last showed no retirement of the key (the two `#R`
 * filters, store/terrainShare.ts) the owed tag may still go on a move (ms).
 * Past it the tag waits for the next clear check, and never goes without one:
 * another device's RETIRE ALL since would be undone by it (§4.4 rule 3).
 */
export const RENAME_CLEAR_MS = 30_000
/** An owed naming again lapses when no move carries it within this long (ms), and on every load: it is decided afresh, retirements read again. */
export const RENAME_OWED_MS = 5 * 60_000

export interface BuilderKeyRow {
  pub: string
  sec: string
  created: number
  /** The movement action, found on the canonical relay, that names this key; null until one is. */
  named: string | null
  /** Actions signed carrying its `builder` tag, newest last, not yet found on the relay. */
  naming: string[]
  /** Retired, or being retired: owed on the next action until an action carrying it is found on the relay. */
  retire?: { signed: string[]; confirmed: string | null }
  /** When the newest action found on the relay naming this key was made (unix s); unknown for a key named before this was kept (it is read once by id). */
  namedAt?: number
  /** When each action signed carrying its `builder` tag was made (unix s), by id, while it waits to be found on the relay. */
  signedAt?: Record<string, number>
  /**
   * Named again (no naming of it with `b` on the relay, checkRename): `owed` on the next movement action, once;
   * `signed`, the actions that carried it, not yet found on the relay; `at`
   * (ms) when the last of them was signed, so it is owed again only after
   * RENAME_RETRY_MS if none reaches the relay; `owedAt` (ms) when it was
   * owed (it lapses RENAME_OWED_MS on); `clearedAt` (ms) when the relay last
   * showed no retirement of the key (the tag goes on a move only within
   * RENAME_CLEAR_MS of it); `lastSignedAt` (ms) when a move last carried a
   * naming again, kept once it is found, so there is one a RENAME_RETRY_MS
   * at most whatever the relay answers.
   */
  rename?: { owed: boolean; signed: string[]; at: number; owedAt?: number; clearedAt?: number; lastSignedAt?: number }
  /** The relay holds a retirement of this key (by name, or an `all` after its newest naming): its id. Never named again, and not asked about again. */
  voidOnRelay?: string
}

/** An owed naming again that has not lapsed (RENAME_OWED_MS). */
function owedLive(k: BuilderKeyRow, now: number): boolean {
  return !!k.rename?.owed && now - (k.rename.owedAt ?? k.rename.at) < RENAME_OWED_MS
}

export interface BuilderRecord {
  owner: string
  /** The key this device builds with now. */
  current: string | null
  keys: BuilderKeyRow[]
}

const records = new Map<string, BuilderRecord>()
const dbs = new Map<string, IDBDatabase>()
/** The identities whose record as kept has been read (one with none kept, too). Until then none is made, and none is stored. */
const read = new Set<string>()
const reading = new Map<string, Promise<boolean>>()
/** A key just made and not stored yet, by identity: named on a move made meanwhile, but it signs nothing before it is stored. */
const unstored = new Map<string, string>()
/** For tests: one more each time everything is forgotten, so what was still being stored brings nothing back. */
let forgotten = 0
const listeners = new Set<(owner: string) => void>()

const metaKey = (owner: string): string => `${owner}|builder`
const HEX64 = /^[0-9a-f]{64}$/

/** Be told when an identity's builder record changes (named, retired, a new key). */
export function onBuilderChange(fn: (owner: string) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function told(owner: string): void {
  for (const fn of listeners) { try { fn(owner) } catch { /* nothing */ } }
}

/** The record in memory changed: told, and stored. */
function changed(rec: BuilderRecord): void {
  told(rec.owner)
  void store(rec.owner)
}

function isRow(v: unknown): v is BuilderKeyRow {
  const r = v as BuilderKeyRow | null
  return !!r && typeof r.pub === 'string' && HEX64.test(r.pub) && typeof r.sec === 'string' && HEX64.test(r.sec) && Array.isArray(r.naming)
}

/** The builder tags an identity's next movement action carries (§4.2, §4.3). */
export function owedTags(rec: BuilderRecord | undefined, now: number = Date.now()): string[][] {
  if (!rec) return []
  const out: string[][] = []
  const cur = rec.keys.find((k) => k.pub === rec.current)
  if (cur && cur.named === null && !cur.retire) out.push(...namingTags(cur.pub))
  // Named again, once, when the relay holds no naming of it with `b` (checkRename): the same tags the first naming
  // carries. Only while owed and not lapsed, and only within RENAME_CLEAR_MS of the relay showing no retirement of it.
  else if (cur && cur.named !== null && !cur.retire && !cur.voidOnRelay && owedLive(cur, now) && now - (cur.rename?.clearedAt ?? -Infinity) < RENAME_CLEAR_MS) out.push(...namingTags(cur.pub))
  for (const k of rec.keys) {
    if (!k.retire || k.retire.confirmed !== null) continue
    out.push([BUILDER_RETIRE_TAG, k.pub])
    // Beside every retirement, the single-letter R tag relays index, so readers find it on any chain (§4.3).
    out.push([RETIRE_INDEX_TAG, k.pub])
  }
  return out
}

// signEvent asks here which tags an action carries, and tells here what it signed.
owedBuilderTagsFrom((signer) => owedTags(records.get(signer)))
onActionSigned((ev) => noteSigned(ev))

/** The record held for an identity, if any. */
export function builderRecord(owner: string): BuilderRecord | undefined {
  return records.get(owner)
}

const union = (a: readonly string[] = [], b: readonly string[] = []): string[] => [...new Set([...a, ...b])].slice(-CANDIDATES_KEPT)

/** One key as stored and as held in memory: what either learned of it. A retirement in either stands; the later naming is its naming. */
function bothOf(kept: BuilderKeyRow, held: BuilderKeyRow): BuilderKeyRow {
  const naming = !held.named || (kept.named && (kept.namedAt ?? 0) > (held.namedAt ?? 0)) ? kept : held
  const out: BuilderKeyRow = { ...kept, ...held, named: naming.named, namedAt: naming.namedAt, naming: naming.named ? [] : union(kept.naming, held.naming) }
  if (naming.named && naming.namedAt === undefined) out.namedAt = kept.namedAt ?? held.namedAt
  if (kept.retire || held.retire) {
    const confirmed = held.retire?.confirmed ?? kept.retire?.confirmed ?? null
    out.retire = { signed: confirmed ? [] : union(kept.retire?.signed, held.retire?.signed), confirmed }
  }
  const isVoid = held.voidOnRelay ?? kept.voidOnRelay
  if (isVoid) out.voidOnRelay = isVoid
  let rename = kept.rename && (!held.rename || kept.rename.at > held.rename.at) ? kept.rename : held.rename
  if (rename?.owed && isVoid) rename = { ...rename, owed: false, clearedAt: undefined }
  if (rename) out.rename = rename
  const waits = new Set([...out.naming, ...(rename?.signed ?? [])])
  const at = Object.entries({ ...kept.signedAt, ...held.signedAt }).filter(([id]) => waits.has(id))
  out.signedAt = at.length ? Object.fromEntries(at) : undefined
  return out
}

/** The record in a stored row, or undefined when it holds none. An owed naming again is never carried over: it is decided afresh, with the relay's retirements read again. */
function inRow(row: unknown, owner: string): BuilderRecord | undefined {
  const v = (row as { value?: BuilderRecord } | undefined)?.value
  if (!v || v.owner !== owner || !Array.isArray(v.keys)) return undefined
  return { ...v, keys: v.keys.filter(isRow).map((k) => (k.rename?.owed ? { ...k, rename: { ...k.rename, owed: false, clearedAt: undefined } } : k)) }
}

/** The key a record builds with, unless it is retired. */
const usable = (rec: BuilderRecord | undefined): string | null => (rec?.keys.some((k) => k.pub === rec.current && !k.retire) ? rec.current : null)

/** What is stored put together with what this page holds: every key of either, each with what either knows of it. Held from now on. */
function hold(owner: string, kept: BuilderRecord | undefined): BuilderRecord | undefined {
  const held = records.get(owner)
  if (!kept) return held
  const keys = [...kept.keys]
  // Another tab of this device made the first key: that one is used, and the one just made here is kept only if a move named it.
  const made = usable(kept) && unstored.get(owner)
  for (const k of held?.keys ?? []) {
    if (made && k.pub === made && !k.named && k.naming.length === 0) continue
    const i = keys.findIndex((x) => x.pub === k.pub)
    if (i < 0) keys.push(k)
    else keys[i] = bothOf(keys[i], k)
  }
  const at = (pub: string | null | undefined): string | null => usable({ owner, current: pub ?? null, keys })
  const rec: BuilderRecord = { owner, current: at(made ? null : held?.current) ?? at(kept.current) ?? held?.current ?? kept.current, keys }
  records.set(owner, rec)
  // Another tab of this device retired the key held here, or made the first.
  if (held && held.current !== rec.current) told(owner)
  return rec
}

/**
 * Store an identity's record. In one step, so that tabs never write over each other's keys: what is stored now is
 * read, what this page holds is put together with it, and the whole is stored. `also` changes it further (a retirement),
 * which this page holds only once it is stored. The record as stored, or null when nothing was: no
 * database, or what was kept has not been read before.
 */
function store(owner: string, also?: (rec: BuilderRecord | undefined) => BuilderRecord | null): Promise<BuilderRecord | null> {
  const db = dbs.get(owner)
  if (!db || !read.has(owner)) return Promise.resolve(null)
  const was = forgotten
  return new Promise((resolve) => {
    let tx: IDBTransaction | null = null
    let out: BuilderRecord | null = null
    const stop = (): void => { try { tx?.abort() } catch { /* over already */ } resolve(null) }
    try {
      tx = db.transaction([META], 'readwrite')
      const meta = tx.objectStore(META)
      const got = meta.get(metaKey(owner))
      got.onsuccess = () => {
        try {
          if (forgotten !== was) { stop(); return }
          const rec = hold(owner, inRow(got.result, owner))
          out = also ? also(rec) : rec ?? null
          if (out) meta.put({ key: metaKey(owner), value: out })
        } catch { stop() }
      }
      tx.oncomplete = () => {
        if (forgotten !== was) { resolve(null); return }
        // The key just made here is stored now, or another tab's is used in its place.
        const made = unstored.get(owner)
        if (made && (out?.keys.some((k) => k.pub === made) || (out && records.get(owner)?.current !== made))) unstored.delete(owner)
        if (out && also) { hold(owner, out); told(owner) }
        resolve(out)
      }
      tx.onerror = () => resolve(null)
      tx.onabort = () => resolve(null)
    } catch { stop() }
  })
}

/** Read an identity's record from the terrain database into memory (once a field opens it). Rejects when it cannot be read: readBuilder tries again. */
export async function loadBuilder(db: IDBDatabase, owner: string): Promise<BuilderRecord | undefined> {
  dbs.set(owner, db)
  const row = await request(db.transaction([META], 'readonly').objectStore(META).get(metaKey(owner)))
  read.add(owner)
  const held = records.has(owner)
  const rec = hold(owner, inRow(row, owner))
  if (held && rec) changed(rec)
  return rec
}

/** Whether an identity's record as kept has been read. */
export function builderKnown(owner: string): boolean {
  return read.has(owner)
}

/** Read an identity's record unless it has been: false when it still cannot be read. */
export function readBuilder(owner: string): Promise<boolean> {
  if (read.has(owner)) return Promise.resolve(true)
  const db = dbs.get(owner)
  if (!db) return Promise.resolve(false)
  let p = reading.get(owner)
  if (!p) {
    p = loadBuilder(db, owner).then(() => true, () => false).finally(() => { reading.delete(owner) })
    reading.set(owner, p)
  }
  return p
}

/** Read again what is stored, for what another tab of this device did since. A read that fails changes nothing. */
export async function rereadBuilder(owner: string): Promise<void> {
  const db = dbs.get(owner)
  if (!db || !read.has(owner)) return
  const was = forgotten
  try {
    const row = await request(db.transaction([META], 'readonly').objectStore(META).get(metaKey(owner)))
    if (forgotten === was) hold(owner, inRow(row, owner))
  } catch { /* as held */ }
}

/** Let go of an identity's database (its field closed). The record stays in memory. */
export function releaseBuilderDb(owner: string, db: IDBDatabase): void {
  if (dbs.get(owner) === db) dbs.delete(owner)
}

function newRow(now: number): BuilderKeyRow {
  const sk = generateSecretKey()
  const sec = Array.from(sk, (x) => x.toString(16).padStart(2, '0')).join('')
  return { pub: getPublicKey(sk), sec, created: now, named: null, naming: [] }
}

/**
 * This device's key for an identity, made when what is kept holds none (TERRAIN's first use). A new one is there at
 * once, so that the very next move names it, however late storage answers. It is stored in one step with a look for one
 * another tab of this device made since this page read: then that one is used. Null when it cannot be stored: tried again
 * by the caller. Nothing is made before what is kept has been read (readBuilder).
 */
export async function ensureBuilderKey(owner: string, now: number = Date.now()): Promise<BuilderRecord | null> {
  const held = records.get(owner)
  if (read.has(owner) && !usable(held)) {
    const row = newRow(now)
    unstored.set(owner, row.pub)
    records.set(owner, { owner, current: row.pub, keys: [...(held?.keys ?? []), row] })
    told(owner)
  }
  const got = await store(owner)
  return got && (records.get(owner) ?? null)
}

/** The key to sign layers with: the current one, once named on the relay; null before. */
export function namedKey(owner: string): BuilderKeyRow | null {
  const rec = records.get(owner)
  const k = rec?.keys.find((r) => r.pub === rec.current)
  return k && k.named && !k.retire && unstored.get(owner) !== k.pub ? k : null
}

/** Every key this device made for an identity (current, waiting and retired): their layers are this device's. */
export function deviceKeys(owner: string): BuilderKeyRow[] {
  return records.get(owner)?.keys ?? []
}

/** Keep when an action carrying a key's `builder` tag was made, for the ids still waiting (CANDIDATES_KEPT of them). */
function noteSignedAt(k: BuilderKeyRow, ids: string[], ev: { id: string; created_at?: number }): void {
  if (typeof ev.created_at !== 'number') return
  const keep = new Set(ids)
  const at: Record<string, number> = {}
  for (const [id, t] of Object.entries(k.signedAt ?? {})) if (keep.has(id)) at[id] = t
  at[ev.id] = ev.created_at
  k.signedAt = at
}

/** Learn, from an action just signed, which owed tags it carries. */
export function noteSigned(ev: { id: string; pubkey: string; tags: string[][]; created_at?: number }, now: number = Date.now()): void {
  const rec = records.get(ev.pubkey)
  if (!rec) return
  let touched = false
  for (const t of ev.tags) {
    const k = rec.keys.find((r) => r.pub === t[1])
    if (!k) continue
    if (t[0] === BUILDER_TAG && k.named === null && !k.naming.includes(ev.id)) {
      k.naming = [...k.naming, ev.id].slice(-CANDIDATES_KEPT)
      noteSignedAt(k, k.naming, ev)
      touched = true
    }
    // A naming again (owed, or one a WALK step proved before it was settled carries): no longer owed, waiting to be found.
    if (t[0] === BUILDER_TAG && k.named !== null && !k.retire && !(k.rename?.signed ?? []).includes(ev.id)) {
      const signed = [...(k.rename?.signed ?? []), ev.id].slice(-CANDIDATES_KEPT)
      k.rename = { owed: false, signed, at: now, lastSignedAt: now }
      noteSignedAt(k, signed, ev)
      touched = true
    }
    if (t[0] === BUILDER_RETIRE_TAG && k.retire && k.retire.confirmed === null && !k.retire.signed.includes(ev.id)) {
      k.retire = { ...k.retire, signed: [...k.retire.signed, ev.id].slice(-CANDIDATES_KEPT) }
      touched = true
    }
  }
  if (touched) changed(rec)
}

/** The actions signed with an owed tag that are not yet found on the relay. */
export function waitingIds(owner: string): string[] {
  const rec = records.get(owner)
  if (!rec) return []
  const out: string[] = []
  for (const k of rec.keys) {
    if (k.named === null && !k.retire) out.push(...k.naming)
    if (k.named !== null && !k.retire) out.push(...(k.rename?.signed ?? []))
    if (k.retire && k.retire.confirmed === null) out.push(...k.retire.signed)
  }
  return [...new Set(out)]
}

/**
 * Settle which owed tags reached the canonical relay: `found` is the ids,
 * of waitingIds, that the relay holds. A key's naming stops being owed once
 * one action naming it is there, and a retirement once one carrying it is.
 */
export function noteFound(owner: string, found: ReadonlySet<string>): boolean {
  const rec = records.get(owner)
  if (!rec || found.size === 0) return false
  let touched = false
  for (const k of rec.keys) {
    if (k.named === null && !k.retire) {
      const hit = [...k.naming].reverse().find((id) => found.has(id))
      if (hit) { k.named = hit; k.naming = []; k.namedAt = k.signedAt?.[hit]; k.signedAt = undefined; touched = true }
    } else if (k.named !== null && !k.retire && k.rename?.signed.length) {
      // Named again: its newest naming is now this one, and the moves behind it are counted from here.
      const hits = k.rename.signed.filter((id) => found.has(id))
      if (hits.length) {
        const newest = hits.reduce((a, b) => ((k.signedAt?.[b] ?? 0) >= (k.signedAt?.[a] ?? 0) ? b : a))
        const at = k.signedAt?.[newest]
        k.named = newest
        if (at !== undefined) k.namedAt = Math.max(k.namedAt ?? 0, at)
        k.rename = { ...k.rename, signed: [] }
        k.signedAt = undefined
        touched = true
      }
    }
    if (k.retire && k.retire.confirmed === null) {
      const hit = k.retire.signed.find((id) => found.has(id))
      if (hit) { k.retire = { ...k.retire, confirmed: hit, signed: [] }; touched = true }
    }
  }
  if (touched) changed(rec)
  return touched
}

/** A record with its current key retired and `row` in its place; null when it has none. */
function retiredFor(rec: BuilderRecord, row: BuilderKeyRow): BuilderRecord | null {
  if (!rec.keys.some((k) => k.pub === rec.current)) return null
  return { ...rec, current: row.pub, keys: [...rec.keys.map((k) => (k.pub === rec.current ? { ...k, retire: { signed: [], confirmed: null } } : k)), row] }
}

/** Retire this device's current key and make a new one, both carried by the next action. Null, with nothing changed, when what is kept cannot be read or stored. */
export async function retireStored(owner: string, now: number = Date.now()): Promise<BuilderRecord | null> {
  const got = await store(owner, (rec) => (rec ? retiredFor(rec, newRow(now)) : null))
  return got && (records.get(owner) ?? null)
}

/**
 * This device's current key for an identity when it may be named again now:
 * named on the relay, not retired here or there, not owed already (an owed one
 * that lapsed may be), and no naming again signed within RENAME_RETRY_MS,
 * whether the relay shows it yet or not. Whether readers can find its naming
 * with one filter, and whether the relay retired it, is
 * store/terrainShare.ts checkRename's to find out.
 */
export function renameCandidate(owner: string, now: number = Date.now()): BuilderKeyRow | null {
  const k = namedKey(owner)
  if (!k || k.voidOnRelay || owedLive(k, now)) return null
  if (k.rename && k.rename.signed.length > 0 && now - k.rename.at < RENAME_RETRY_MS) return null
  // Never more than one naming again a RENAME_RETRY_MS, found on the relay or not: one found by id that a `#b` question
  // does not answer for (a relay that indexes it late, or not at all) would otherwise be named again at every check.
  if (k.rename?.lastSignedAt !== undefined && now - k.rename.lastSignedAt < RENAME_RETRY_MS) return null
  return k
}

/** The current key while a naming again of it is owed and not yet on a move: its layers wait for that move, as for the first naming. */
export function renameOwed(owner: string, now: number = Date.now()): BuilderKeyRow | null {
  const k = namedKey(owner)
  return k && !k.voidOnRelay && owedLive(k, now) ? k : null
}

/** When the key's newest naming on the relay was made (unix s), read by id for a key named before it was kept. */
export function noteNamedAt(owner: string, pub: string, at: number): void {
  const rec = records.get(owner)
  const k = rec?.keys.find((r) => r.pub === pub)
  if (!rec || !k || (k.namedAt !== undefined && k.namedAt >= at)) return
  k.namedAt = at
  changed(rec)
}

/**
 * Owe a naming again of the current key on the next movement action (once:
 * noteSigned settles it), the relay having just shown no retirement of it
 * (`now` is that check's time). Never for a key not named, or retired.
 */
export function oweRename(owner: string, pub: string, now: number = Date.now()): boolean {
  const rec = records.get(owner)
  const k = rec?.keys.find((r) => r.pub === pub)
  if (!rec || !k || rec.current !== pub || k.named === null || k.retire || k.voidOnRelay || owedLive(k, now)) return false
  k.rename = { ...k.rename, owed: true, signed: k.rename?.signed ?? [], at: now, owedAt: now, clearedAt: now }
  changed(rec)
  return true
}

/** The relay showed no retirement of the key just now (`now`): the owed tag may go on a move for RENAME_CLEAR_MS more. Not saved: it never outlives the visit. */
export function noteRenameClear(owner: string, pub: string, now: number = Date.now()): void {
  const k = records.get(owner)?.keys.find((r) => r.pub === pub)
  if (k?.rename?.owed) k.rename = { ...k.rename, clearedAt: now }
}

/** The relay holds a retirement of the key (`id`): never named again, and nothing owed. Its layers are void to every reader already (§4.4). */
export function noteVoidOnRelay(owner: string, pub: string, id: string): void {
  const rec = records.get(owner)
  const k = rec?.keys.find((r) => r.pub === pub)
  if (!rec || !k || k.voidOnRelay) return
  k.voidOnRelay = id
  if (k.rename) k.rename = { ...k.rename, owed: false, clearedAt: undefined }
  changed(rec)
}

/** For tests: forget every record. */
export function forgetBuilderRecords(): void {
  forgotten++
  records.clear()
  dbs.clear()
  read.clear()
  unstored.clear()
  reading.clear()
}
