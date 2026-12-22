/**
 * spareKey.ts - the moves no store has yet, in localStorage, until one does: a full disk, a private window that
 * refuses IndexedDB, a page closed with a write on its way (lib/chainStore.ts says when).
 *
 * Every move is a record of its own, under a key nothing else uses:
 *
 *   onosendai:chain-unsaved:<pubkey>:<tab>.<n>   a list of one move, as JSON
 *
 * (a whole chain on its first save is one record: ONE_EACH), and a record is never changed, only removed, and only
 * once every move in it is safe somewhere else, told by its id.
 * So no tab can take out a move another tab put there, however their writes and saves fall together: localStorage has
 * no way to read and write in one step across tabs, and here nothing needs one.
 *
 * Until 2026-12-22 all tabs of an identity shared one key, `onosendai:chain-unsaved:<pubkey>`. Each write replaced what
 * another tab had there, and any save that landed emptied it: a tab killed before its next try had then lost its move.
 * A tab still running such a build goes on doing that to that key, and knows nothing of these. Its key is read here
 * like any record, and goes like one; nothing is written to it.
 */

import { TAB_ID } from './eventDb/client'
import { actionLink, type NostrEvent } from './events'

const oldKey = (pubkey: string): string => `onosendai:chain-unsaved:${pubkey}`
const prefix = (pubkey: string): string => `${oldKey(pubkey)}:`

/** Up to this many moves in one write are a record each. More is a whole chain on its first save, and stays one record: a key apiece would be thousands. */
export const ONE_EACH = 50

/** The records this tab wrote and has not removed, with the ids in each. */
const written = new Map<string, Map<string, string[]>>()
let writes = 0

/**
 * The records other pages wrote, as this one last read them: a move in one is kept already, while it stands. Without
 * this every load on a full disk would keep every move once more, until localStorage was full too. The old key is
 * never one of them: a tab of an older build may empty it.
 */
const seen = new Map<string, Map<string, string[]>>()

function parse(raw: string | null): NostrEvent[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((e): e is NostrEvent => typeof (e as NostrEvent | null)?.id === 'string') : []
  } catch { return [] }
}

/** Every record of `pubkey` on this device, whichever tab wrote it. One pass over localStorage's keys: for a load, never for a move. */
function records(pubkey: string): Array<{ key: string; events: NostrEvent[] }> {
  const out: Array<{ key: string; events: NostrEvent[] }> = []
  try {
    const keys = [oldKey(pubkey)]
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(prefix(pubkey))) keys.push(key)
    }
    for (const key of keys) {
      const events = parse(localStorage.getItem(key))
      if (events.length > 0) out.push({ key, events })
    }
  } catch { /* no storage */ }
  return out
}

/** The moves in the spare key, each once, every one after the move it follows. */
export function readSpare(pubkey: string): NostrEvent[] {
  const byId = new Map<string, NostrEvent>()
  const theirs = new Map<string, string[]>()
  for (const r of records(pubkey)) {
    for (const e of r.events) byId.set(e.id, e)
    if (r.key !== oldKey(pubkey) && !written.get(pubkey)?.has(r.key)) theirs.set(r.key, r.events.map((e) => e.id))
  }
  seen.set(pubkey, theirs)
  if (byId.size < 2) return [...byId.values()]
  const after = new Map<string, NostrEvent[]>()
  const first: NostrEvent[] = []
  for (const e of [...byId.values()].sort(older)) {
    const prev = actionLink(e)?.previousId
    if (prev === undefined || !byId.has(prev)) first.push(e)
    else after.set(prev, [...(after.get(prev) ?? []), e])
  }
  const out: NostrEvent[] = []
  const next = first.reverse()
  while (next.length > 0) {
    const e = next.pop()!
    out.push(e)
    next.push(...(after.get(e.id) ?? []).reverse())
  }
  return out
}

/** Oldest first, and of two in one second the smaller id: the same order on every load. */
const older = (a: NostrEvent, b: NostrEvent): number => a.created_at - b.created_at || (a.id < b.id ? -1 : 1)

/**
 * Of moves that do not all follow one another, the longest run that goes on from `head`, and what is left. Two tabs
 * whose moves were both refused signed them from one head: one line can go on, and the other is a branch. Of two as
 * long, the one whose first move is older.
 */
export function lineFrom(head: string, moves: readonly NostrEvent[]): { line: NostrEvent[]; rest: NostrEvent[] } {
  const after = new Map<string, NostrEvent[]>()
  for (const e of [...moves].sort(older)) {
    const prev = actionLink(e)?.previousId
    if (prev !== undefined) after.set(prev, [...(after.get(prev) ?? []), e])
  }
  // Every run from the head, one step at a time; the last ones standing are the longest, in the order of their first moves.
  let ends: Array<{ e: NostrEvent; from: unknown }> = (after.get(head) ?? []).map((e) => ({ e, from: null }))
  let longest = ends[0]
  for (let step = 0; ends.length > 0 && step < moves.length; step++) {
    longest = ends[0]
    ends = ends.flatMap((end) => (after.get(end.e.id) ?? []).map((e) => ({ e, from: end })))
  }
  const line: NostrEvent[] = []
  for (let at = longest as typeof longest | undefined; at; at = at.from as typeof longest | undefined) line.unshift(at.e)
  const taken = new Set(line.map((e) => e.id))
  return { line, rest: moves.filter((e) => !taken.has(e.id)) }
}

/**
 * Keep these moves: each that is in no record yet, of this tab or of one it has read, goes in one. `inHand` says what this tab's
 * chain still holds: when there is no room, its own records of moves that are not (a respawn, a move that lost) make
 * some. False when localStorage has no room even so; what was kept before stays.
 */
export function keepSpare(pubkey: string, moves: readonly NostrEvent[], inHand: (id: string) => boolean): boolean {
  const mine = written.get(pubkey) ?? new Map<string, string[]>()
  try {
    const kept = new Set<string>()
    for (const some of [mine, seen.get(pubkey)]) for (const [key, ids] of some ?? []) {
      // Removed by a load of another tab that has the moves safe, or cleared by the browser.
      if (localStorage.getItem(key) === null) some!.delete(key)
      else for (const id of ids) kept.add(id)
    }
    const add = moves.filter((e) => !kept.has(e.id))
    if (add.length === 0) return true
    const lists = add.length > ONE_EACH ? [add] : add.map((e) => [e])
    if (!put(pubkey, lists, mine)) {
      const out: Array<[key: string, ids: string[], text: string]> = []
      for (const [old, ids] of mine) if (!ids.some(inHand)) { out.push([old, ids, localStorage.getItem(old) ?? '[]']); localStorage.removeItem(old); mine.delete(old) }
      if (out.length === 0) return false
      if (!put(pubkey, lists, mine)) {
        // Not enough: they go back where they were.
        for (const [old, ids, text] of out) { localStorage.setItem(old, text); mine.set(old, ids) }
        return false
      }
    }
    written.set(pubkey, mine)
    return true
  } catch { return false /* full, or no storage: the chain stays in this tab, and the toast has said so */ }
}

/** Write these records, all or none, and note them in `mine`. */
function put(pubkey: string, lists: NostrEvent[][], mine: Map<string, string[]>): boolean {
  const done: string[] = []
  try {
    for (const list of lists) {
      const key = `${prefix(pubkey)}${TAB_ID}.${++writes}`
      localStorage.setItem(key, JSON.stringify(list))
      done.push(key)
      mine.set(key, list.map((e) => e.id))
    }
    return true
  } catch {
    for (const key of done) { localStorage.removeItem(key); mine.delete(key) }
    return false
  }
}

/** A save landed: this tab's own records go whose every move is `safe`. No other tab's is looked at. */
export function clearWritten(pubkey: string, safe: (id: string) => boolean): void {
  const mine = written.get(pubkey)
  if (!mine) return
  for (const [key, ids] of mine) {
    if (!ids.every(safe)) continue
    try { localStorage.removeItem(key) } catch { /* private mode */ }
    mine.delete(key)
  }
  if (mine.size === 0) written.delete(pubkey)
}

/**
 * Every record goes whose every move is `safe`, a tab's that is gone too, and the old key like them: after a load has
 * read the rows, or set a branch aside. Of the old key it is all or nothing, never a shorter list written back: a tab
 * of the old build may be writing it.
 */
export function clearSafe(pubkey: string, safe: (id: string) => boolean): void {
  for (const r of records(pubkey)) {
    if (!r.events.every((e) => safe(e.id))) continue
    try { localStorage.removeItem(r.key) } catch { /* private mode */ }
    written.get(pubkey)?.delete(r.key)
  }
}
