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
 * Named once, a key's naming falls behind as the player moves on, and a
 * reader finds it only by paging back through their moves (the relay
 * indexes no `builder` tag): the owner's phone key, named on 2026-11-25,
 * lay 37,000 moves back by 2026-12-10, past every page a reader reads, so
 * none of its Cyber City showed to anyone (bug #67). So while this device
 * builds, its key is named again whenever its newest naming has fallen more
 * than RENAME_AFTER_MOVES moves behind (store/terrainShare.ts checkRename
 * decides; here it is owed, once, on the next movement action). §4.2 lets a
 * writer name a key on any number of actions, and §4.5 keeps the tag out of
 * the chain rules. A key retired here, or on the relay, is never named
 * again: a naming after an `all` would bring the key back (§4.4 rule 3).
 * Once a naming again is on the relay, and none of the key's layers there
 * comes after it, the key signs a layer that changes nothing, its beacon
 * (layerAfterOwed; store/terrainShare.ts layerAfterRename): readers find a
 * naming back from the key's newest layer.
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

/**
 * How far (in the identity's moves on the canonical relay) a key's newest
 * naming may fall behind while this device builds before it is named again.
 * Readers look for a naming in the newest 10,000 moves (builderStatus.ts
 * NAMING_PAGES of NAMING_PAGE), in the 5,000 before the key's oldest layer
 * (NEAR_FAR_PAGES of HINT_PAGE) and in the 2,000 before its newest layer
 * (NEWEST_PAGES of HINT_PAGE). Every layer this device publishes then has a
 * naming at most about 1,000 moves before it (or on the move just after it),
 * so the read back from the newest layer finds it with 1,000 moves to spare
 * for the moves other devices make between a check and a publish (the owner
 * made 809 in his busiest ten minutes). About twice a day at the owner's pace
 * (37,500 moves in 17 days); each costs one tag on a move he makes anyway.
 */
export const RENAME_AFTER_MOVES = 1_000
/** When the relay cannot count the moves since a naming: named again once it is older than this (s). */
export const RENAME_FALLBACK_S = 60 * 60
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
  /** The naming (`named`) whose own date `namedAt` is: when it is not `named`, the current naming's date is not known here. */
  namedAtId?: string
  /** The dates (unix s) of the namings of this key found on the relay, oldest first (NAMINGS_KEPT): where readers can find one back from a layer. */
  namings?: number[]
  /** When each action signed carrying its `builder` tag was made (unix s), by id, while it waits to be found on the relay. */
  signedAt?: Record<string, number>
  /**
   * Named again (RENAME_AFTER_MOVES): `owed` on the next movement action, once;
   * `signed`, the actions that carried it, not yet found on the relay; `at`
   * (ms) when the last of them was signed, so it is owed again only after
   * RENAME_RETRY_MS if none reaches the relay; `owedAt` (ms) when it was
   * owed (it lapses RENAME_OWED_MS on); `clearedAt` (ms) when the relay last
   * showed no retirement of the key (the tag goes on a move only within
   * RENAME_CLEAR_MS of it).
   */
  rename?: { owed: boolean; signed: string[]; at: number; owedAt?: number; clearedAt?: number }
  /** The relay holds a retirement of this key (by name, or an `all` after its newest naming): its id. Never named again, and not asked about again. */
  voidOnRelay?: string
  /**
   * The naming (`named`, an action id) that a layer of this key on the relay is
   * known to come after, or to come within a reader's look back from it
   * (store/terrainShare.ts layerAfterRename): nothing more is owed for that
   * naming. A naming again since owes one more.
   */
  layerAfter?: string
}

/** The dates of a key's namings kept (BuilderKeyRow `namings`), the newest. */
export const NAMINGS_KEPT = 16

/** A naming of the key found on the relay, `id` made at `at` (unix s): its date kept, and `namedAt` set when it is the newest. */
function noteNamingDate(k: BuilderKeyRow, id: string, at: number): void {
  k.namings = [...new Set([...(k.namings ?? (k.namedAt !== undefined ? [k.namedAt] : [])), at])].sort((a, b) => a - b).slice(-NAMINGS_KEPT)
  if (k.namedAt === undefined || at >= k.namedAt) { k.namedAt = at; if (id === k.named) k.namedAtId = id }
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
  if (db) void putMany(db, META, [{ key: metaKey(rec.owner), value: rec }]).catch(() => { /* kept in memory for this visit */ })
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
  // Named again, once, when its newest naming fell too far behind (RENAME_AFTER_MOVES): the same tags the first naming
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

/** Read an identity's record from the terrain database into memory (once a field opens it). */
export async function loadBuilder(db: IDBDatabase, owner: string): Promise<BuilderRecord | undefined> {
  dbs.set(owner, db)
  const row = await request(db.transaction([META], 'readonly').objectStore(META).get(metaKey(owner))) as { value?: BuilderRecord } | undefined
  const v = row?.value
  if (v && v.owner === owner && Array.isArray(v.keys)) {
    // An owed naming again is never carried over a load: it is decided afresh, with the relay's retirements read again.
    const keys = v.keys.filter(isRow).map((k) => (k.rename?.owed ? { ...k, rename: { ...k.rename, owed: false, clearedAt: undefined } } : k))
    const held = records.get(owner)
    // A key made in memory before the database answered is kept beside what was stored.
    for (const k of held?.keys ?? []) if (!keys.some((s) => s.pub === k.pub)) keys.push(k)
    const rec: BuilderRecord = { owner, current: held?.current ?? (keys.some((k) => k.pub === v.current) ? v.current : null), keys }
    records.set(owner, rec)
    if (held) changed(rec)
  }
  return records.get(owner)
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

/** This device's key for an identity, made when there is none (TERRAIN's first use). */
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
      k.rename = { owed: false, signed, at: now }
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
      if (hit) {
        const at = k.signedAt?.[hit]
        k.named = hit; k.naming = []; k.namedAt = undefined; k.namedAtId = undefined; k.signedAt = undefined
        if (at !== undefined) noteNamingDate(k, hit, at)
        touched = true
      }
    } else if (k.named !== null && !k.retire && k.rename?.signed.length) {
      // Named again: its newest naming is now this one, and the moves behind it are counted from here.
      const hits = k.rename.signed.filter((id) => found.has(id))
      if (hits.length) {
        const newest = hits.reduce((a, b) => ((k.signedAt?.[b] ?? 0) >= (k.signedAt?.[a] ?? 0) ? b : a))
        const at = k.signedAt?.[newest]
        k.named = newest
        // Its date unknown (not kept as it was signed): `namedAtId` no longer names it, and it is read by id when asked for.
        if (at !== undefined) noteNamingDate(k, newest, at)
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

/** Retire this device's current key and make a new one, both carried by the next action. */
export function retireCurrent(owner: string, now: number = Date.now()): BuilderRecord | null {
  const rec = records.get(owner)
  const k = rec?.keys.find((r) => r.pub === rec.current)
  if (!rec || !k) return null
  k.retire = { signed: [], confirmed: null }
  const row = newRow(now)
  rec.keys = [...rec.keys, row]
  rec.current = row.pub
  changed(rec)
  return rec
}

/**
 * This device's current key for an identity when it may be named again now:
 * named on the relay, not retired here or there, not owed already (an owed one
 * that lapsed may be), and no naming again signed within RENAME_RETRY_MS that
 * the relay may still be about to show. Whether its naming has fallen behind,
 * and whether the relay retired it, is store/terrainShare.ts checkRename's to
 * find out.
 */
export function renameCandidate(owner: string, now: number = Date.now()): BuilderKeyRow | null {
  const k = namedKey(owner)
  if (!k || k.voidOnRelay || owedLive(k, now)) return null
  if (k.rename && k.rename.signed.length > 0 && now - k.rename.at < RENAME_RETRY_MS) return null
  return k
}

/** The current key while a naming again of it is owed and not yet on a move: its layers wait for that move, as for the first naming. */
export function renameOwed(owner: string, now: number = Date.now()): BuilderKeyRow | null {
  const k = namedKey(owner)
  return k && !k.voidOnRelay && owedLive(k, now) ? k : null
}

/** When the key's naming `id` (its current one, `named`) was made (unix s), read by id on the relay when it was not kept as it was signed. */
export function noteNamedAt(owner: string, pub: string, at: number, id?: string): void {
  const rec = records.get(owner)
  const k = rec?.keys.find((r) => r.pub === pub)
  if (!rec || !k) return
  const before = JSON.stringify([k.namedAt, k.namedAtId, k.namings])
  noteNamingDate(k, id ?? '', at)
  if (JSON.stringify([k.namedAt, k.namedAtId, k.namings]) !== before) changed(rec)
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
  k.rename = { owed: true, signed: k.rename?.signed ?? [], at: now, owedAt: now, clearedAt: now }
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

/**
 * The current key when a layer of it is owed after its newest naming
 * (store/terrainShare.ts layerAfterRename): named again at least once and
 * found on the relay, not retired here or there, and no naming again owed
 * now (whether a layer is needed at all is the relay's to say). Readers that cannot reach the naming in the
 * author's newest moves look for it back from the key's newest layer
 * (builderStatus.ts NEWEST_PAGES), so a naming again with no layer after it
 * is lost to them once it falls behind (review of #1236, M1).
 */
export function layerAfterOwed(owner: string, now: number = Date.now()): BuilderKeyRow | null {
  const k = namedKey(owner)
  if (!k || !k.named || !k.rename || k.voidOnRelay || owedLive(k, now)) return null
  return k.layerAfter === k.named ? null : k
}

/** A layer of the key on the relay is known to follow its naming `named` (layerAfterOwed): nothing owed for it any more. */
export function noteLayerAfter(owner: string, pub: string, named: string): void {
  const rec = records.get(owner)
  const k = rec?.keys.find((r) => r.pub === pub)
  if (!rec || !k || k.named !== named || k.layerAfter === named) return
  k.layerAfter = named
  changed(rec)
}

/** For tests: forget every record. */
export function forgetBuilderRecords(): void {
  records.clear()
  dbs.clear()
}
