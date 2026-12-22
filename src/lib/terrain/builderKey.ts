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
import { putMany, request } from '../idb'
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
const listeners = new Set<(owner: string) => void>()

const metaKey = (owner: string): string => `${owner}|builder`
const HEX64 = /^[0-9a-f]{64}$/

/** Be told when an identity's builder record changes (named, retired, a new key). */
export function onBuilderChange(fn: (owner: string) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function changed(rec: BuilderRecord): void {
  const db = dbs.get(rec.owner)
  if (db && read.has(rec.owner)) void putMany(db, META, [{ key: metaKey(rec.owner), value: rec }]).catch(() => { /* kept in memory for this visit */ })
  for (const fn of listeners) { try { fn(rec.owner) } catch { /* nothing */ } }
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

/** One key as stored and as held in memory: what either learned of it. A retirement in either stands. */
function bothOf(kept: BuilderKeyRow, held: BuilderKeyRow): BuilderKeyRow {
  const out: BuilderKeyRow = {
    ...kept, ...held, named: held.named ?? kept.named, namedAt: held.namedAt ?? kept.namedAt, naming: held.named ?? kept.named ? [] : union(kept.naming, held.naming),
  }
  if (kept.signedAt || held.signedAt) out.signedAt = { ...kept.signedAt, ...held.signedAt }
  if (kept.retire || held.retire) out.retire = { signed: union(kept.retire?.signed, held.retire?.signed), confirmed: held.retire?.confirmed ?? kept.retire?.confirmed ?? null }
  const isVoid = held.voidOnRelay ?? kept.voidOnRelay
  if (isVoid) out.voidOnRelay = isVoid
  const rename = held.rename ?? kept.rename
  if (rename) out.rename = rename
  return out
}

/** Read an identity's record from the terrain database into memory (once a field opens it). Rejects when it cannot be read: readBuilder tries again. */
export async function loadBuilder(db: IDBDatabase, owner: string): Promise<BuilderRecord | undefined> {
  dbs.set(owner, db)
  const row = await request(db.transaction([META], 'readonly').objectStore(META).get(metaKey(owner))) as { value?: BuilderRecord } | undefined
  read.add(owner)
  const v = row?.value
  if (v && v.owner === owner && Array.isArray(v.keys)) {
    // An owed naming again is never carried over a load: it is decided afresh, with the relay's retirements read again.
    const keys = v.keys.filter(isRow).map((k) => (k.rename?.owed ? { ...k, rename: { ...k.rename, owed: false, clearedAt: undefined } } : k))
    const held = records.get(owner)
    // A key in memory only is kept beside what was stored; one in both has what either knows of it.
    for (const k of held?.keys ?? []) {
      const i = keys.findIndex((s) => s.pub === k.pub)
      if (i < 0) keys.push(k)
      else keys[i] = bothOf(keys[i], k)
    }
    const usable = (pub: string | null | undefined): string | null => (keys.some((k) => k.pub === pub && !k.retire) ? pub! : null)
    const rec: BuilderRecord = { owner, current: usable(held?.current) ?? usable(v.current) ?? held?.current ?? (keys.some((k) => k.pub === v.current) ? v.current : null), keys }
    records.set(owner, rec)
    if (held) changed(rec)
  }
  return records.get(owner)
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

/** Let go of an identity's database (its field closed). The record stays in memory. */
export function releaseBuilderDb(owner: string, db: IDBDatabase): void {
  if (dbs.get(owner) === db) dbs.delete(owner)
}

function newRow(now: number): BuilderKeyRow {
  const sk = generateSecretKey()
  const sec = Array.from(sk, (x) => x.toString(16).padStart(2, '0')).join('')
  return { pub: getPublicKey(sk), sec, created: now, named: null, naming: [] }
}

/** This device's key for an identity, made when there is none (TERRAIN's first use): asked only once what was kept is read (readBuilder). */
export function ensureBuilderKey(owner: string, now: number = Date.now()): BuilderRecord {
  let rec = records.get(owner)
  if (rec && rec.current && rec.keys.some((k) => k.pub === rec!.current && !k.retire)) return rec
  const row = newRow(now)
  rec = { owner, current: row.pub, keys: [...(rec?.keys ?? []), row] }
  records.set(owner, rec)
  changed(rec)
  return rec
}

/** The key to sign layers with: the current one, once named on the relay; null before. */
export function namedKey(owner: string): BuilderKeyRow | null {
  const rec = records.get(owner)
  const k = rec?.keys.find((r) => r.pub === rec.current)
  return k && k.named && !k.retire ? k : null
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

/** Retire this device's current key and make a new one, both carried by the next action. */
export function retireCurrent(owner: string, now: number = Date.now()): BuilderRecord | null {
  const rec = records.get(owner)
  const next = rec && retiredFor(rec, newRow(now))
  if (!next) return null
  records.set(owner, next)
  changed(next)
  return next
}

/** retireCurrent, only once it is stored: null, with nothing changed, when the record is not read or cannot be stored. */
export async function retireStored(owner: string, now: number = Date.now()): Promise<BuilderRecord | null> {
  const db = dbs.get(owner), was = records.get(owner)
  if (!db || !was || !read.has(owner)) return null
  const row = newRow(now), stored = retiredFor(was, row)
  if (!stored) return null
  try { await putMany(db, META, [{ key: metaKey(owner), value: stored }]) } catch { return null }
  // What changed in it meanwhile (a naming found) stays: the same is done to the record as it is now.
  const at = records.get(owner)
  const next = at && at.current === was.current ? retiredFor(at, row) : null
  if (!next) return null
  records.set(owner, next)
  changed(next)
  return next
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
  records.clear()
  dbs.clear()
  read.clear()
  reading.clear()
}
