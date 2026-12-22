/**
 * shutLog.ts: what was changed in what you hid while the database was shut
 * (store/hiddenStorage.ts, local mode), and how it is played onto the database's rows
 * by the next load that opens it.
 *
 * Such a session shows the rows as they were when they moved, never as the database last
 * kept them, so a whole row from it can carry an old door and an old key. The log keeps
 * only the fields that changed, each with its time and a signature of what it was. A field
 * goes in where the database still has what the session saw; where both changed it, the
 * newest does. What does not go in is set aside in the database, never dropped.
 *
 *   situation                                      what wins               why
 *   a field only the shut session changed          its value               nothing else touched it
 *   a field both changed                           the newest              it is what you did last
 *   the same time, or a time in the future         the database's          a wrong clock proves nothing
 *   a bag's fields, the row in another bag by now  the database's          they are about the old bag
 *   moved to another bag there                     the whole place, or none a bag needs its own key
 *   taken off there, by you or unchanged since     the removal, if newest  you took it off
 *   taken off there by the app, changed since      the row                 it tidied an old copy
 *   changed there, taken off in the database       the removal             it was off already, unseen there
 *   hidden or put back there, not in the database  the row, if newest      it is what you did last
 *   taken off or put back, the database's in the future  what you did there  that clock was wrong
 *
 * In localStorage itself, not lib/kvStore.ts: another database can be shut too. It can hold
 * keys: never print it, never send it.
 */
import type { RowRecord } from './hiddenDb'

export const SHUT_KEY = 'onosendai:deployments-shut'

/** One field: when, a signature of its value before, and its value now, as JSON (absent: taken off). */
export interface FieldEdit { at: number; was: string; now?: string }
export interface RowEdits {
  bucket: string
  key: string
  seq: number
  /** The bag the session saw the row in. */
  lookupId?: string
  /** A row first kept in such a session, as it is now: the old lists hold it too, but they can be shut in with another database. */
  whole?: { at: number; json: string }
  set?: Record<string, FieldEdit>
  /** An older move, where the row has since been seen in a third bag: the database knows which of the two is newer (play). */
  over?: Record<string, FieldEdit>
  /** The row as it was first seen (rowSig). */
  was?: string
  /** Taken off, when, and as it was then, for one put back. */
  gone?: { at: number; json?: string }
}
export interface ShutLog {
  rows: Record<string, RowEdits>
  /** Doors closed or opened again, by `owner\0door id`: what they are now is in the copy closedDoors.ts keeps. */
  closed: Record<string, number>
  /** Door secrets learned or changed, the same way: the old list holds them. */
  secrets: Record<string, number>
}

type Fields = Record<string, unknown>

/** In a row's `times`: when the whole of it was put on the list, new or back. */
export const WHOLE = ''

/** What the app writes by itself when it publishes a bag again: no change of the player's to the row. */
const BY_ITSELF = ['bagId', 'bagAt', 'bag', 'relays', 'published', 'goneFrom']

/** Where a row stands and what opens it: these go together, or a row would name one bag and hold the key of another. */
const PLACE = ['at', 'plane', 'height', 'lookupId', 'keyHex', 'room', 'bagId', 'bagAt', 'bag', 'relays', 'published', 'goneFrom', 'rotating']

const text = (v: unknown): string => JSON.stringify(v) ?? ''

/** A row's signature, whatever order its fields are in. */
export function rowSig(json: string, sigOf: (s: string) => string): string {
  const row = JSON.parse(json) as Fields
  return sigOf(text(Object.keys(row).sort().map((k) => [k, row[k]])))
}

/** The fields two versions of a row differ in. */
export function changedFields(prev: object | null | undefined, next: object): string[] {
  const a = (prev ?? {}) as Fields
  const b = next as Fields
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f] && text(a[f]) !== text(b[f]))
}

/** Note in the log that a row, stored as `before`, is now `after` (both JSON). */
export function noteEdit(log: ShutLog, id: string, row: { bucket: string; key: string; seq: number }, before: string | null, after: string, at: number, sigOf: (s: string) => string): void {
  const r = (log.rows[id] ??= { ...row })
  // Older than the removal: a change that could not be written when it was made, after another tab's.
  if (r.gone && r.gone.at > at) return
  // Put back: only what differs from the row taken off is a change of its own.
  if (before === null || (r.whole && r.whole.at <= at)) r.whole = { at, json: after }
  before ??= r.gone?.json ?? null
  delete r.gone
  if (before === null) return
  const a = JSON.parse(before) as Fields
  const b = JSON.parse(after) as Fields
  const fields = changedFields(a, b)
  r.was ??= rowSig(before, sigOf)
  r.lookupId ??= a.lookupId as string | undefined
  // Moved to another bag: all of its place, so none of it is left from the old one.
  if (fields.includes('lookupId')) for (const f of PLACE) if (!fields.includes(f)) fields.push(f)
  const set = (r.set ??= {})
  // What stands is newer: this change could not be written when it was made, after another tab's. A bag's fields
  // go by the bag, not by their own times: a newer one about a bag the row has left says nothing of the new one.
  const moved = fields.includes('lookupId')
  let place: FieldEdit | undefined = set.lookupId
  // Seen in a third bag: moved again since, and the log, played meanwhile, no longer says so; or this tab has not heard of the move.
  if (place && !moved && place.at < at && fields.some((f) => PLACE.includes(f)) && text(a.lookupId) !== place.now && sigOf(text(a.lookupId)) !== place.was) {
    if ((r.over?.lookupId.at ?? 0) <= place.at) r.over = Object.fromEntries(PLACE.filter((f) => set[f]).map((f) => [f, set[f]]))
    for (const f of PLACE) delete set[f]
    r.lookupId = a.lookupId as string | undefined
    place = undefined
  }
  const stands = (f: string): boolean => (!PLACE.includes(f) || (!moved && !place) ? (set[f]?.at ?? 0) > at
    : moved ? (place?.at ?? 0) > at
      : place!.now !== text(b.lookupId) || (set[f]?.at ?? 0) > at)
  const goes = fields.filter((f) => !stands(f))
  for (const f of goes) set[f] = { at, was: set[f]?.was ?? sigOf(text(a[f])), ...(b[f] === undefined ? {} : { now: text(b[f]) }) }
  if (r.whole && r.whole.at > at) {
    const row = JSON.parse(r.whole.json) as Fields
    for (const f of goes) put(row, f, set[f])
    r.whole.json = JSON.stringify(row)
  }
}

export function noteGone(log: ShutLog, id: string, row: { bucket: string; key: string; seq: number }, before: string | null, at: number, sigOf: (s: string) => string): void {
  const r = (log.rows[id] ??= { ...row })
  if (before !== null) r.was ??= rowSig(before, sigOf)
  if ((r.whole?.at ?? 0) > at || Object.entries(r.set ?? {}).some(([f, e]) => e.at > at && !BY_ITSELF.includes(f))) return
  delete r.whole
  r.gone = { at, ...(before === null ? {} : { json: before }) }
}

function put(row: Fields, f: string, e: FieldEdit): void {
  if (e.now === undefined) delete row[f]
  else row[f] = JSON.parse(e.now)
}

/**
 * What a row's edits come to on the database's own row. `aside`: something of it did not
 * go in, or went in over a change of the database's own. A time in the future is a wrong
 * clock's: it wins nothing, and a removal with one takes nothing off. `removed`: when the
 * database took it off, if it did.
 */
export function play(rec: RowRecord | undefined, removed: number | undefined, r: RowEdits, now: number, sigOf: (s: string) => string, deletedByPlayer: boolean): { put?: RowRecord; del?: true; aside?: true } {
  if (!rec) {
    if (r.gone) return {}
    // Removed there: it stays off, whatever a session that could not see that did to it, unless put back since.
    if (!r.whole || (removed !== undefined && !(r.whole.at <= now && (r.whole.at > removed || removed > now)))) return { aside: true }
    return { put: { bucket: r.bucket, key: r.key, seq: r.seq, json: r.whole.json, times: { [WHOLE]: Math.min(r.whole.at, now) } }, ...(r.over ? { aside: true as const } : {}) }
  }
  const times = rec.times ?? {}
  if (r.gone) {
    // Taken off by the player, or a row nothing changed since: anything else may be the app's own tidying of an old copy.
    const all = Object.entries(times).filter(([f]) => !deletedByPlayer || !BY_ITSELF.includes(f)).map(([, t]) => t)
    // A time there that has not come yet is a wrong clock's too: it does not bring back what the player took off.
    const newest = Math.max(0, ...all.filter((t) => t <= now))
    const unsure = all.length > 0 && Math.max(...all) > now
    let same = deletedByPlayer
    try { same ||= rowSig(rec.json, sigOf) === r.was } catch { /* cannot be read: not the same */ }
    return same && r.gone.at <= now && r.gone.at > newest ? { del: true, ...(unsure ? { aside: true as const } : {}) } : { aside: true }
  }
  let row: Fields
  try { row = JSON.parse(rec.json) as Fields } catch { return r.whole ? { put: { ...rec, json: r.whole.json }, aside: true } : { aside: true } }
  const set = { ...r.set }
  // The move the log was not sure of is newer than any the database knows: it stands, whole.
  const over = r.over?.lookupId.at ?? 0
  if (over <= now && over > Math.max(times.lookupId ?? 0, times[WHOLE] ?? 0, set.lookupId?.at ?? 0)) {
    for (const f of PLACE) delete set[f]
    Object.assign(set, r.over)
  }
  const wins = (f: string): boolean => {
    const there = Math.max(times[f] ?? 0, times[WHOLE] ?? 0)
    // As the session saw it: not changed there since, or changed and changed back, which is newer.
    if (sigOf(text(row[f])) === set[f].was) return !(there <= now && there > set[f].at)
    return set[f].at <= now && set[f].at > there
  }
  // In that bag already: each of its fields by its own time, or a bag published again since would go back to an older one.
  const here = text(row.lookupId) === (set.lookupId ? set.lookupId.now ?? '' : text(r.lookupId))
  const moves = !here && !!set.lookupId && wins('lookupId')
  const next = { ...row }
  const at = { ...times }
  // Also of what is the same already: an older change noted late must not go over it.
  const newer = (f: string, t: number): void => { if (t <= now && t > (at[f] ?? 0)) at[f] = t }
  if (r.whole) newer(WHOLE, r.whole.at)
  let aside = !!r.over
  for (const [f, e] of Object.entries(set)) {
    const goes = PLACE.includes(f) ? moves || (here && wins(f)) : wins(f)
    if ((e.now ?? '') === text(row[f])) { if (goes) newer(f, e.at); continue }
    if (!goes || sigOf(text(row[f])) !== e.was) aside = true
    if (!goes) continue
    put(next, f, e)
    at[f] = Math.min(e.at, now)
  }
  const json = JSON.stringify(next)
  return { ...(json !== rec.json || text(at) !== text(times) ? { put: { ...rec, json, times: at } } : {}), ...(aside ? { aside: true as const } : {}) }
}
